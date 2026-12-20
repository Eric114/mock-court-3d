/* ============================================================
   court3d.js — 三维法庭场景（Three.js）
   ------------------------------------------------------------
   全部几何体程序化生成，不依赖任何外部模型或贴图。
   布局参照我国基层法院审判庭的常见布置：审判台居中靠后、
   书记员席位于台下、原被告席分列两侧、证人席居中、
   旁听席以栏杆与审判区隔开。
   ============================================================ */

window.Court3D = (function () {

  var scene, camera, renderer, canvasEl, clock;
  var ready = false, running = false;
  var seats = {};        // 席位 -> { group, halo, baseY }
  var seatPlates = {};   // 席位 -> 铭牌（setCase 时更新文字）
  var plates = [];       // 全部铭牌，用于显隐开关
  var currentSpeaker = null;
  var t0 = 0;
  var dragging = false, lastX = 0, lastY = 0;

  var cam = { theta: 0, phi: 1.18, radius: 10.3, tx: 0, ty: 1.2, tz: -3 };
  var goal = { theta: 0, phi: 1.18, radius: 10.3, tx: 0, ty: 1.2, tz: -3 };
  var tmpV = null;

  var PRESETS = {
    wide:      { theta: 0, phi: 1.17, radius: 11.8, tx: 0, ty: 1.2, tz: -3 },
    bench:     { theta: 0, phi: 1.30, radius: 6.6, tx: 0, ty: 2.35, tz: -6.6 },
    plaintiff: { theta: -0.9, phi: 1.30, radius: 5.2, tx: -4.2, ty: 1.2, tz: -0.6 },
    defendant: { theta: 0.9, phi: 1.30, radius: 5.2, tx: 4.2, ty: 1.2, tz: -0.6 },
    witness:   { theta: 0, phi: 1.36, radius: 4.6, tx: 0, ty: 1.3, tz: -2.9 },
    audience:  { theta: Math.PI, phi: 1.2, radius: 7.0, tx: 0, ty: 1.5, tz: 2.0 }
  };

  var MAT = {};

  /* ============ 材质 ============ */
  function initMaterials() {
    MAT.wall = new THREE.MeshLambertMaterial({ color: 0xe6e0d4 });
    MAT.wallDark = new THREE.MeshLambertMaterial({ color: 0xd8d0c0 });
    MAT.floor = new THREE.MeshLambertMaterial({ color: 0x5e4a38 });
    MAT.ceiling = new THREE.MeshLambertMaterial({ color: 0xdedad2 });
    MAT.wood = new THREE.MeshLambertMaterial({ color: 0x6b4630 });
    MAT.woodDark = new THREE.MeshLambertMaterial({ color: 0x4e3222 });
    MAT.woodLight = new THREE.MeshLambertMaterial({ color: 0x8a6244 });
    MAT.fabric = new THREE.MeshLambertMaterial({ color: 0x2a2f3a });
    MAT.robe = new THREE.MeshLambertMaterial({ color: 0x191c24 });
    MAT.robeTrim = new THREE.MeshLambertMaterial({ color: 0x8d2733 });
    MAT.skin = new THREE.MeshLambertMaterial({ color: 0xe2c0a0 });
    MAT.metal = new THREE.MeshLambertMaterial({ color: 0xb99b5e });
    MAT.carpet = new THREE.MeshLambertMaterial({ color: 0x8a4038 });
    MAT.paper = new THREE.MeshLambertMaterial({ color: 0xe8e2d2 });
    MAT.mic = new THREE.MeshLambertMaterial({ color: 0x2b2b2e });
  }

  /* ============ 工具 ============ */
  function box(w, h, d, mat, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function cyl(rt, rb, h, mat, x, y, z, seg) {
    var m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg || 16), mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    return m;
  }

  /* 文字铭牌：canvas 贴图 + 实体牌面，立在桌面/支架上，不再悬空漂浮 */
  function drawPlate(text, opt) {
    opt = opt || {};
    var padX = 24, padY = 18, fs = 60;
    var c = document.createElement('canvas');
    var g = c.getContext('2d');
    var font = '600 ' + fs + 'px "Songti SC","STSong","SimSun","Microsoft YaHei",serif';
    g.font = font;
    var tw = Math.ceil(g.measureText(text).width);
    /* 要盖防伪标记时，右侧多留一条空白给它，主文字仍在牌面居中，两者不打架 */
    var extra = opt.mark ? Math.round(fs * 0.95) : 0;
    var w = tw + padX * 2 + extra;
    c.width = w; c.height = fs + padY * 2;
    g = c.getContext('2d');
    g.fillStyle = opt.bg || '#171310';
    roundRect(g, 0, 0, c.width, c.height, 10);
    g.fill();
    /* 描金边框：法庭标牌的常见样式 */
    g.strokeStyle = opt.border || 'rgba(201,164,92,0.55)';
    g.lineWidth = 3;
    roundRect(g, 4, 4, c.width - 8, c.height - 8, 8);
    g.stroke();
    g.font = font;
    g.fillStyle = opt.fg || '#f0e4c8';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, (c.width - extra) / 2, c.height / 2 + 3);

    /* 防伪标记：只在需要的那块牌（审判长席）右侧空白条里压一个极小的「知新」。
       字号约牌高的 1/6、半透明，正常视角看不见，镜头推近或放大截图才辨得出。 */
    if (opt.mark) {
      g.font = '600 ' + Math.round(fs * 0.26) + 'px "Songti SC","STSong","SimSun","Microsoft YaHei",serif';
      g.fillStyle = 'rgba(201,164,92,0.55)';
      g.textAlign = 'right';
      g.textBaseline = 'middle';
      g.fillText(opt.mark, c.width - padX + 6, c.height / 2 + 3);
    }

    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return { canvas: c, tex: tex, font: font, fg: opt.fg || '#f0e4c8', bg: opt.bg || '#171310', border: opt.border || 'rgba(201,164,92,0.55)' };
  }

  /* 一块实体铭牌：深色底板 + 正面贴图，微微后仰立在桌面上 */
  function makePlate(text, opt) {
    opt = opt || {};
    var info = drawPlate(text, opt);
    var h = opt.h || 0.16;                    /* 牌面目标高度（米） */
    var w = info.canvas.width / info.canvas.height * h;

    var grp = new THREE.Group();

    var backing = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.02, h + 0.02, 0.022),
      new THREE.MeshLambertMaterial({ color: 0x241d15 })
    );
    backing.castShadow = true;
    grp.add(backing);

    var faceMat = new THREE.MeshBasicMaterial({ map: info.tex, transparent: true });
    var face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), faceMat);
    face.position.z = 0.013;
    grp.add(face);

    /* 底座小托架 */
    var foot = new THREE.Mesh(
      new THREE.BoxGeometry(Math.min(w * 0.5, 0.3), 0.018, 0.07),
      new THREE.MeshLambertMaterial({ color: 0x241d15 })
    );
    foot.position.set(0, -h / 2 - 0.009, -0.02);
    grp.add(foot);

    grp.rotation.x = -0.09;                   /* 轻微后仰，方便看清 */
    grp.userData.h = h;
    grp.userData.w = w;
    grp.userData.mark = opt.mark || '';        /* 重绘时要原样带回去，否则水印会掉 */
    plates.push(grp);
    return grp;
  }

  /* 重绘铭牌文字（setCase 更新当事人口时用） */
  function setPlateText(grp, text) {
    var face = null;
    grp.children.forEach(function (m) {
      if (m.material && m.material.map) face = m;
    });
    if (!face) return;
    var info = drawPlate(text, { mark: grp.userData.mark || '' });
    var h = grp.userData.h || 0.16;
    var w = info.canvas.width / info.canvas.height * h;
    face.geometry.dispose();
    face.geometry = new THREE.PlaneGeometry(w, h);
    face.material.map.dispose();
    face.material.map = info.tex;
    face.material.needsUpdate = true;
    grp.userData.w = w;
  }

  /* 落地立式指示牌：底座 + 立柱 + 牌面 */
  function makeSign(text, x, y, z, opt) {
    opt = opt || {};
    var grp = new THREE.Group();
    var base = cyl(0.16, 0.19, 0.035, MAT.woodDark, 0, 0.017, 0, 12);
    grp.add(base);
    var postH = opt.postH || 0.95;
    grp.add(cyl(0.02, 0.02, postH, MAT.woodDark, 0, postH / 2 + 0.03, 0, 8));
    var plate = makePlate(text, { h: opt.h || 0.18 });
    plate.position.set(0, postH + 0.03 + (plate.userData.h || 0.18) / 2 + 0.02, 0);
    grp.add(plate);
    grp.position.set(x, y, z);
    scene.add(grp);
    return grp;
  }

  function roundRect(g, x, y, w, h, r) {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  }

  /* 光晕 */
  function makeHalo() {
    var c = document.createElement('canvas');
    c.width = c.height = 128;
    var g = c.getContext('2d');
    var grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
    grd.addColorStop(0, 'rgba(232,197,110,0.95)');
    grd.addColorStop(0.45, 'rgba(232,197,110,0.35)');
    grd.addColorStop(1, 'rgba(232,197,110,0)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 128, 128);
    var tex = new THREE.CanvasTexture(c);
    var sp = new THREE.Sprite(new THREE.SpriteMaterial({
      map: tex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    sp.scale.set(1.5, 1.5, 1);
    return sp;
  }

  /* ============ 人物 ============ */
  function makePerson(opt) {
    var g = new THREE.Group();
    var bodyMat = opt.bodyMat || MAT.fabric;

    var torso = cyl(0.20, 0.26, opt.sitting ? 0.62 : 0.86, bodyMat, 0, opt.sitting ? 0.52 : 0.72, 0, 12);
    g.add(torso);

    /* 肩线：让背影也能看出人的轮廓 */
    var shoulder = new THREE.Mesh(
      new THREE.BoxGeometry(0.46, 0.10, 0.24),
      bodyMat
    );
    shoulder.position.y = opt.sitting ? 0.79 : 1.13;
    shoulder.castShadow = true;
    g.add(shoulder);

    if (opt.robe) {
      var trim = new THREE.Mesh(new THREE.BoxGeometry(0.055, opt.sitting ? 0.56 : 0.78, 0.02), MAT.robeTrim);
      trim.position.set(0, opt.sitting ? 0.52 : 0.72, 0.205);
      g.add(trim);
    }

    var head = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), MAT.skin);
    head.position.y = opt.sitting ? 0.98 : 1.30;
    head.castShadow = true;
    g.add(head);

    /* 头发（简单半球） */
    var hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
      new THREE.MeshLambertMaterial({ color: opt.hair || 0x22201e })
    );
    hair.position.y = opt.sitting ? 0.985 : 1.305;
    g.add(hair);

    g.position.set(opt.x, 0, opt.z);
    if (opt.rotY) g.rotation.y = opt.rotY;

    return { group: g, baseY: 0, head: head };
  }

  function placeSeat(key, person, labelText, plateY, plateZ) {
    var halo = makeHalo();
    /* halo 挂在人物组内，用局部坐标，避免与 baseY 重复叠加 */
    halo.position.set(0, 1.62, 0.1);
    person.group.add(halo);

    if (labelText) {
      /* 铭牌放在桌面上（世界坐标），牌面朝向旁听席方向（+z） */
      var plate = makePlate(labelText, { h: 0.16, mark: key === 'judge' ? '知新' : '' });
      plate.position.set(person.group.position.x, plateY, plateZ);
      scene.add(plate);
      seatPlates[key] = plate;
    }

    scene.add(person.group);
    seats[key] = { group: person.group, halo: halo, baseY: person.baseY };
  }

  /* ============ 场景搭建 ============ */
  function buildRoom() {
    var W = 22, D = 19, H = 6.5; // 宽 深 高
    var zFront = 10, zBack = -9;

    /* 地面 */
    var floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), MAT.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, (zFront + zBack) / 2);
    floor.receiveShadow = true;
    scene.add(floor);

    /* 审判区地毯 */
    var carpet = new THREE.Mesh(new THREE.PlaneGeometry(16, 11), MAT.carpet);
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0.012, -3.2);
    carpet.receiveShadow = true;
    scene.add(carpet);

    /* 天花板 */
    var ceil = new THREE.Mesh(new THREE.PlaneGeometry(W, D), MAT.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.set(0, H, (zFront + zBack) / 2);
    scene.add(ceil);

    /* 后墙 */
    var back = new THREE.Mesh(new THREE.PlaneGeometry(W, H), MAT.wall);
    back.position.set(0, H / 2, zBack);
    back.receiveShadow = true;
    scene.add(back);

    /* 侧墙 */
    var left = new THREE.Mesh(new THREE.PlaneGeometry(D, H), MAT.wallDark);
    left.rotation.y = Math.PI / 2;
    left.position.set(-W / 2, H / 2, (zFront + zBack) / 2);
    scene.add(left);

    var right = new THREE.Mesh(new THREE.PlaneGeometry(D, H), MAT.wallDark);
    right.rotation.y = -Math.PI / 2;
    right.position.set(W / 2, H / 2, (zFront + zBack) / 2);
    scene.add(right);

    /* 前墙（仅上部，避免遮挡俯视角） */
    var front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), MAT.wall);
    front.rotation.y = Math.PI;
    front.position.set(0, H / 2, zFront);
    scene.add(front);

    /* 墙裙 */
    scene.add(box(W, 0.9, 0.06, MAT.woodDark, 0, 0.45, zBack + 0.04));
    scene.add(box(0.06, 0.9, D, MAT.woodDark, -W / 2 + 0.04, 0.45, (zFront + zBack) / 2));
    scene.add(box(0.06, 0.9, D, MAT.woodDark, W / 2 - 0.04, 0.45, (zFront + zBack) / 2));

    /* 天花板灯带 */
    for (var i = 0; i < 3; i++) {
      var strip = new THREE.Mesh(
        new THREE.BoxGeometry(1.6, 0.08, 0.2),
        new THREE.MeshBasicMaterial({ color: 0xfff2da })
      );
      strip.position.set(0, H - 0.12, -6 + i * 5);
      scene.add(strip);
    }
  }

  /* 国徽位置（简化的教学示意图形） */
  function buildEmblem() {
    var c = document.createElement('canvas');
    c.width = c.height = 512;
    var g = c.getContext('2d');

    var grd = g.createRadialGradient(256, 220, 30, 256, 256, 250);
    grd.addColorStop(0, '#b8261f');
    grd.addColorStop(1, '#7d1512');
    g.fillStyle = grd;
    g.beginPath();
    g.arc(256, 256, 250, 0, Math.PI * 2);
    g.fill();

    g.strokeStyle = '#dcb968';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(256, 256, 236, 0, Math.PI * 2);
    g.stroke();

    /* 五角星 */
    function star(cx, cy, R, r, color) {
      g.beginPath();
      for (var i = 0; i < 10; i++) {
        var ang = -Math.PI / 2 + i * Math.PI / 5;
        var rad = i % 2 === 0 ? R : r;
        var px = cx + Math.cos(ang) * rad;
        var py = cy + Math.sin(ang) * rad;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
    }
    star(256, 152, 56, 23, '#e8c56e');

    /* 四颗小星 */
    [[176, 208], [212, 178], [300, 178], [336, 208]].forEach(function (q) {
      star(q[0], q[1], 20, 8, '#e8c56e');
    });

    /* 麦穗：左右对称的茎与麦粒 */
    g.strokeStyle = '#dcb968';
    g.lineWidth = 6;
    g.lineCap = 'round';
    [1, -1].forEach(function (s) {
      g.beginPath();
      g.moveTo(256 + s * 34, 430);
      g.quadraticCurveTo(256 + s * 150, 400, 256 + s * 148, 214);
      g.stroke();
      for (var m = 1; m <= 6; m++) {
        var tt = m / 7;
        var px = 256 + s * (34 + 118 * Math.sin(tt * 1.45));
        var py = 430 - 208 * tt;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + s * 26, py - 16);
        g.stroke();
      }
    });

    /* 齿轮 */
    g.lineWidth = 5;
    g.beginPath();
    g.arc(256, 336, 36, 0, Math.PI * 2);
    g.stroke();
    for (var k2 = 0; k2 < 12; k2++) {
      var aa = k2 * Math.PI / 6;
      g.beginPath();
      g.moveTo(256 + Math.cos(aa) * 37, 336 + Math.sin(aa) * 37);
      g.lineTo(256 + Math.cos(aa) * 48, 336 + Math.sin(aa) * 48);
      g.stroke();
    }

    var tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    var mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true });
    var mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 2.3), mat);
    mesh.position.set(0, 3.6, -8.93);
    scene.add(mesh);

    /* 绒布底衬 */
    var cloth = box(3.1, 3.1, 0.05, new THREE.MeshLambertMaterial({ color: 0x7d1512 }), 0, 3.6, -8.97);
    scene.add(cloth);
  }

  /* 审判台 */
  function buildBench() {
    /* 基座 */
    scene.add(box(11.5, 0.55, 3.0, MAT.woodDark, 0, 0.275, -6.9));
    scene.add(box(11.5, 0.1, 3.2, MAT.wood, 0, 0.6, -6.9));

    /* 台面（与基座贴合，避免出现横向缝隙） */
    scene.add(box(11.2, 0.95, 1.5, MAT.wood, 0, 1.025, -6.4));
    scene.add(box(11.4, 0.08, 1.7, MAT.woodLight, 0, 1.53, -6.4));

    /* 前排挡板雕饰 */
    scene.add(box(11.0, 0.06, 0.04, MAT.metal, 0, 1.42, -5.64));

    /* 阶梯 */
    scene.add(box(3.0, 0.18, 0.5, MAT.woodDark, 0, 0.09, -5.15));
    scene.add(box(2.6, 0.18, 0.5, MAT.woodDark, 0, 0.27, -5.5));

    /* 座椅 */
    [-1.7, 0, 1.7].forEach(function (x) {
      scene.add(box(0.72, 0.1, 0.66, MAT.fabric, x, 1.02, -7.25));
      scene.add(box(0.72, 0.95, 0.1, MAT.fabric, x, 1.5, -7.58));
    });

    /* 审判人员 */
    var specs = [
      { x: 0, name: '审判长' },
      { x: -1.7, name: '审判员' },
      { x: 1.7, name: '人民陪审员' }
    ];
    specs.forEach(function (s, i) {
      /* z 必须落在台面箱体后侧（台面 z 区间 -7.15~-5.65），否则躯干会被实体挡住只露出头 */
      var p = makePerson({ x: s.x, z: -7.45, bodyMat: MAT.robe, robe: true, sitting: true, hair: 0x1a1a1a });
      p.group.position.y = 1.12;
      p.baseY = 1.12;
      placeSeat(i === 0 ? 'judge' : 'judge' + i, p, s.name, 1.68, -5.95);
    });

    /* 法槌 */
    var gavel = new THREE.Group();
    var handle = cyl(0.022, 0.022, 0.34, MAT.woodLight, 0, 0, 0, 8);
    handle.rotation.z = Math.PI / 2.4;
    var headG = box(0.13, 0.09, 0.09, MAT.woodLight, 0.9, 0, 0.28);
    gavel.add(handle, headG);
    gavel.position.set(0.62, 1.62, -6.35);
    scene.add(gavel);

    /* 台面陈设：话筒与卷宗，近景机位下才不会只剩一块平板 */
    [-1.7, 0, 1.7].forEach(function (x) {
      scene.add(cyl(0.012, 0.012, 0.40, MAT.mic, x + 0.26, 1.77, -6.5, 8));
      var micHead = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), MAT.mic);
      micHead.position.set(x + 0.26, 1.98, -6.5);
      scene.add(micHead);
      scene.add(box(0.30, 0.028, 0.22, MAT.paper, x - 0.36, 1.586, -6.45));
      scene.add(box(0.26, 0.026, 0.19, MAT.paper, x - 0.34, 1.612, -6.44));
    });
  }

  /* 书记员席 */
  function buildClerk() {
    scene.add(box(2.4, 0.75, 1.1, MAT.wood, -5.6, 0.375, -4.2));
    scene.add(box(2.6, 0.07, 1.3, MAT.woodLight, -5.6, 0.78, -4.2));

    /* 显示器 */
    scene.add(box(0.6, 0.4, 0.05, new THREE.MeshLambertMaterial({ color: 0x2a3038 }), -5.6, 1.02, -4.35));

    var p = makePerson({
      x: -5.6, z: -4.9, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x394a60 }), sitting: true
    });
    p.group.position.y = 0.42;
    p.baseY = 0.42;
    placeSeat('clerk', p, '书记员', 0.88, -3.85);
  }

  /* 当事人席：桌子在当事人与审判台之间，当事人面向审判台 */
  function buildParties() {
    /* 原告席 */
    scene.add(box(3.0, 0.74, 1.1, MAT.wood, -4.4, 0.37, -0.9));
    scene.add(box(3.2, 0.07, 1.3, MAT.woodLight, -4.4, 0.775, -0.9));

    var a = makePerson({
      x: -4.4, z: -0.1, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x44536b }), sitting: true
    });
    a.group.position.y = 0.42;
    a.baseY = 0.42;
    placeSeat('plaintiff', a, '原告席', 0.87, -0.5);

    /* 被告席 */
    scene.add(box(3.0, 0.74, 1.1, MAT.wood, 4.4, 0.37, -0.9));
    scene.add(box(3.2, 0.07, 1.3, MAT.woodLight, 4.4, 0.775, -0.9));

    var b = makePerson({
      x: 4.4, z: -0.1, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x6b5a48 }), sitting: true
    });
    b.group.position.y = 0.42;
    b.baseY = 0.42;
    placeSeat('defendant', b, '被告席', 0.87, -0.5);

    /* 代理人席（原告侧、被告侧外列） */
    var agA = makePerson({
      x: -7.2, z: -0.6, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x3d4450 }), sitting: true
    });
    agA.group.position.y = 0.42;
    agA.baseY = 0.42;
    /* 代理人席没有桌子：铭牌立在落地指示牌上 */
    var signA = makeSign('诉讼代理人', -7.2, 0, -0.25);
    seatPlates.agentA = signA;

    var agB = makePerson({
      x: 7.2, z: -0.6, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x4a4238 }), sitting: true
    });
    agB.group.position.y = 0.42;
    agB.baseY = 0.42;
    var signB = makeSign('诉讼代理人', 7.2, 0, -0.25);
    seatPlates.agentB = signB;
  }

  /* 证人席 */
  function buildWitness() {
    scene.add(box(1.5, 0.7, 0.9, MAT.woodDark, 0, 0.35, -3.4));
    scene.add(box(1.7, 0.06, 1.1, MAT.woodLight, 0, 0.73, -3.4));

    var w = makePerson({
      x: 0, z: -2.75, rotY: Math.PI,
      bodyMat: new THREE.MeshLambertMaterial({ color: 0x5f6b5c })
    });
    w.baseY = 0;
    placeSeat('witness', w, '证人席', 0.84, -3.02);
  }

  /* 栏杆 */
  function buildRailing() {
    var mat = MAT.woodDark;
    var z = 1.9;
    scene.add(box(7.0, 0.09, 0.12, mat, -4.6, 1.02, z));
    scene.add(box(7.0, 0.09, 0.12, mat, 4.6, 1.02, z));

    for (var x = -8.0; x <= 8.0; x += 0.8) {
      if (Math.abs(x) < 1.3) continue;
      scene.add(cyl(0.045, 0.045, 1.02, mat, x, 0.51, z, 10));
    }
    /* 中间通道口立柱 */
    scene.add(cyl(0.07, 0.07, 1.15, MAT.metal, -1.35, 0.575, z, 12));
    scene.add(cyl(0.07, 0.07, 1.15, MAT.metal, 1.35, 0.575, z, 12));
  }

  /* 旁听席 */
  function buildAudience() {
    var colors = [0x4a5568, 0x556b5f, 0x6b5a4a, 0x4f5a6b, 0x5d5466, 0x6b6355];
    var rows = [3.4, 4.9, 6.4];
    rows.forEach(function (z, ri) {
      scene.add(box(12.5, 0.42, 0.62, MAT.woodDark, 0, 0.21, z));
      scene.add(box(12.5, 0.5, 0.1, MAT.woodDark, 0, 0.65, z + 0.28));

      for (var i = 0; i < 8; i++) {
        var x = -5.25 + i * 1.5;
        var mat = new THREE.MeshLambertMaterial({ color: colors[(i + ri) % colors.length] });
        var p = makePerson({
          x: x, z: z - 0.08, rotY: Math.PI,
          bodyMat: mat, sitting: true, hair: 0x1f1d1b
        });
        p.group.position.y = 0.34;
        scene.add(p.group);
      }
    });

    /* 旁听席指示牌：立在栏杆旁的落地牌 */
    makeSign('旁听席', -7.3, 0, 2.6, { h: 0.2 });
  }

  /* 法警 */
  function buildBailiff() {
    [-8.9, 8.9].forEach(function (x) {
      var p = makePerson({
        x: x, z: 0.6, rotY: Math.PI,
        bodyMat: new THREE.MeshLambertMaterial({ color: 0x2b3446 }),
        hair: 0x141414
      });
      scene.add(p.group);
      makeSign('法警', x, 0, 1.1, { h: 0.15, postH: 0.8 });
    });
  }

  /* ============ 光照 ============ */
  /* 法堂的照明逻辑是"审判席亮、旁听区暗"：
     整体环境压暗，靠一盏顶光把审判台打成画面重心，
     两侧补光只负责把原被告席从暗处托起来，不做均匀照亮。 */
  function buildLights() {
    /* 明亮庄重：环境光与补光拉满到"明亮教室"级别，
       严肃感来自建筑与秩序感，而不是昏暗的灯光 */
    scene.add(new THREE.AmbientLight(0xfff0dc, 0.55));

    var hemi = new THREE.HemisphereLight(0xfff2dc, 0x6a5638, 0.5);
    scene.add(hemi);

    var key = new THREE.DirectionalLight(0xffe7c4, 0.95);
    key.position.set(4, 12, 8);
    key.castShadow = true;
    key.shadow.mapSize.width = 1024;
    key.shadow.mapSize.height = 1024;
    key.shadow.camera.left = -14;
    key.shadow.camera.right = 14;
    key.shadow.camera.top = 14;
    key.shadow.camera.bottom = -14;
    key.shadow.camera.far = 40;
    scene.add(key);

    /* 审判席顶光：整场最亮的一束，落在国徽下的审判台上 */
    var benchLight = new THREE.SpotLight(0xffe8bc, 1.9, 20, Math.PI / 6.6, 0.58, 1.05);
    benchLight.position.set(0, 5.8, -4.3);
    benchLight.target.position.set(0, 1.2, -6.6);
    scene.add(benchLight, benchLight.target);

    /* 证人席顶光：把人从背景里"切"出来，景深更明显 */
    var witLight = new THREE.SpotLight(0xffeccd, 1.05, 14, Math.PI / 6, 0.55, 1.3);
    witLight.position.set(0, 5.2, -1.2);
    witLight.target.position.set(0, 0.9, -3.4);
    scene.add(witLight, witLight.target);

    var fillA = new THREE.PointLight(0xffeed4, 0.55, 12);
    fillA.position.set(-6, 3.6, 1.5);
    scene.add(fillA);

    var fillB = new THREE.PointLight(0xffeed4, 0.62, 13);
    fillB.position.set(6, 3.6, 1.5);
    scene.add(fillB);
  }

  /* ============ 相机 ============ */
  function applyCamera() {
    var sp = Math.sin(cam.phi), cp = Math.cos(cam.phi);
    camera.position.set(
      cam.tx + cam.radius * sp * Math.sin(cam.theta),
      cam.ty + cam.radius * cp,
      cam.tz + cam.radius * sp * Math.cos(cam.theta)
    );
    camera.lookAt(cam.tx, cam.ty, cam.tz);
  }

  function setCamera(name) {
    var p = PRESETS[name];
    if (!p) return;
    Object.keys(p).forEach(function (k) { goal[k] = p[k]; });
  }

  function bindControls() {
    canvasEl.addEventListener('pointerdown', function (e) {
      dragging = true;
      lastX = e.clientX; lastY = e.clientY;
      canvasEl.setPointerCapture(e.pointerId);
    });
    canvasEl.addEventListener('pointermove', function (e) {
      if (!dragging) return;
      var dx = e.clientX - lastX;
      var dy = e.clientY - lastY;
      lastX = e.clientX; lastY = e.clientY;
      goal.theta -= dx * 0.005;
      goal.phi = Math.max(0.55, Math.min(1.48, goal.phi - dy * 0.004));
    });
    function up(e) {
      dragging = false;
      try { canvasEl.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    }
    canvasEl.addEventListener('pointerup', up);
    canvasEl.addEventListener('pointercancel', up);
    canvasEl.addEventListener('wheel', function (e) {
      e.preventDefault();
      goal.radius = Math.max(3.2, Math.min(14, goal.radius + e.deltaY * 0.006));
    }, { passive: false });
  }

  /* ============ 主循环 ============ */
  var lastCW = -1, lastCH = -1;
  function animate() {
    if (!running) return;
    requestAnimationFrame(animate);
    var t = clock.getElapsedTime();

    /* 画布尺寸自愈：#app 从 display:none 变为可见时（进入法庭），
       clientWidth 才从 0 变为真实值，此时自动校准渲染缓冲区 */
    if (canvasEl && (canvasEl.clientWidth !== lastCW || canvasEl.clientHeight !== lastCH)) {
      lastCW = canvasEl.clientWidth;
      lastCH = canvasEl.clientHeight;
      if (lastCW && lastCH) resize();
    }

    /* 相机缓动 */
    ['theta', 'phi', 'radius', 'tx', 'ty', 'tz'].forEach(function (k) {
      cam[k] += (goal[k] - cam[k]) * 0.12;
    });
    applyCamera();

    /* 发言人起伏 */
    Object.keys(seats).forEach(function (key) {
      var s = seats[key];
      var isOn = key === currentSpeaker;
      s.halo.material.opacity += ((isOn ? 0.85 : 0) - s.halo.material.opacity) * 0.12;
      var targetY = s.baseY + (isOn ? Math.sin(t * 3.2) * 0.012 + 0.01 : 0);
      s.group.position.y += (targetY - s.group.position.y) * 0.15;
    });

    /* 铭牌是实体物件，全程可见，不做距离淡出 */

    renderer.render(scene, camera);
  }

  /* ============ 初始化 ============ */
  function init(canvas) {
    if (typeof THREE === 'undefined') return false;
    canvasEl = canvas || document.getElementById('scene');

    try {
      /* 注意：boot() 不传参数调用 init()，必须用解析后的 canvasEl（#scene），
         若传入 undefined，Three.js 会自建一块游离画布，页面画布永远黑屏 */
      renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true });
    } catch (e) {
      return false;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    if ('useLegacyLights' in renderer) renderer.useLegacyLights = true;

    scene = new THREE.Scene();
    /* 背景与雾统一成极暖的墨色，远景自然沉下去，画面集中在审判席 */
    scene.background = new THREE.Color(0x332b22);
    scene.fog = new THREE.Fog(0x332b22, 15, 32);

    camera = new THREE.PerspectiveCamera(48, 1, 0.1, 120);
    clock = new THREE.Clock();
    tmpV = new THREE.Vector3();

    initMaterials();
    buildRoom();
    buildEmblem();
    buildBench();
    buildClerk();
    buildParties();
    buildWitness();
    buildRailing();
    buildAudience();
    buildBailiff();
    buildLights();

    resize();
    applyCamera();
    bindControls();

    /* 样式表可能晚于首次 rAF 就绪：在 load 与窗口变化时再校准一次画布尺寸 */
    window.addEventListener('load', resize);
    window.addEventListener('resize', resize);
    setTimeout(resize, 200);
    setTimeout(resize, 800);

    ready = true;
    running = true;
    animate();
    requestAnimationFrame(resize);
    return true;
  }

  function resize() {
    if (!renderer || !canvasEl) return;
    var w = canvasEl.clientWidth;
    var h = canvasEl.clientHeight;
    /* 容器尚未完成布局时退回父元素尺寸，避免渲染缓冲区退化为 1×1 */
    if (!w || !h) {
      var p = canvasEl.parentElement;
      w = (p && p.clientWidth) || 800;
      h = (p && p.clientHeight) || 450;
    }
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  /* 高亮当前发言人：key 为席位名，或 'self' / 'other' */
  function setSpeaker(key) {
    if (key === 'self') key = window.Court3D.selfSeat || 'plaintiff';
    if (key === 'other') key = window.Court3D.otherSeat || 'defendant';
    currentSpeaker = key;
  }

  function setRole(role) {
    window.Court3D.selfSeat = role === 'a' ? 'plaintiff' : 'defendant';
    window.Court3D.otherSeat = role === 'a' ? 'defendant' : 'plaintiff';
    /* 当事人姓名牌 */
  }

  /* 注入案件信息：更新原告/被告铭牌为「角色·姓名」 */
  function setCase(caseObj, role) {
    if (!caseObj || !caseObj.parties) return;
    function short(t) { t = String(t || ''); return t.length > 7 ? t.slice(0, 7) : t; }
    var a = caseObj.parties.a || {};
    var b = caseObj.parties.b || {};
    /* 与界面统一措辞：民事用"原告方 / 被告方"，刑事用"被害人 / 被告人" */
    var la = caseObj.type === 'criminal' ? '被害人' : '原告方';
    var lb = caseObj.type === 'criminal' ? '被告人' : '被告方';
    if (seatPlates.plaintiff) setPlateText(seatPlates.plaintiff, short(la + '·' + a.name));
    if (seatPlates.defendant) setPlateText(seatPlates.defendant, short(lb + '·' + b.name));
  }

  /* 进入法庭：切到全景机位 */
  function enterCourt() { setCamera('wide'); }
  /* 回到首页待机：同样是全景 */
  function goHome() { setCamera('wide'); }
  /* 法槌的视觉反馈由 CSS 层完成，这里保持场景不动 */
  function gavel() { /* no-op */ }
  /* 显隐全部铭牌（默认可见） */
  function showLabels(v) {
    plates.forEach(function (p) { p.visible = !!v; });
    Object.keys(seatPlates).forEach(function (k) {
      var sp = seatPlates[k];
      if (sp && plates.indexOf(sp) === -1) sp.visible = !!v;
    });
  }

  return {
    init: init,
    resize: resize,
    setCamera: setCamera,
    setSpeaker: setSpeaker,
    setRole: setRole,
    setCase: setCase,
    enterCourt: enterCourt,
    goHome: goHome,
    gavel: gavel,
    showLabels: showLabels,
    isReady: function () { return ready; },
    _dbg: function () {
      return {
        hasRenderer: !!renderer,
        canvasEl: canvasEl ? canvasEl.id : null,
        clientW: canvasEl ? canvasEl.clientWidth : -1,
        clientH: canvasEl ? canvasEl.clientHeight : -1,
        bufW: canvasEl ? canvasEl.width : -1,
        bufH: canvasEl ? canvasEl.height : -1,
        dpr: window.devicePixelRatio
      };
    },
    selfSeat: 'plaintiff',
    otherSeat: 'defendant'
  };
})();
