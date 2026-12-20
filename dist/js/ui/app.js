/* ============================================================
   app.js — 界面控制层
   ------------------------------------------------------------
   负责：屏幕切换、案例/角色/庭前页面渲染、控制台输入、
         知识推送、以及实现引擎回调（CourtUI）
   ============================================================ */

window.CourtUI = (function () {

  var $ = function (id) { return document.getElementById(id); };
  var D = window.CourtData;

  var S = {
    screen: 'welcome',
    caseId: null,
    caseObj: null,
    role: null,
    level: 2,
    filterGrade: 'all',
    filterType: 'all',
    stageIdx: 0,
    pending: null,
    draft: '',
    picked: [],          /* 证据袋里已选中的下标 */
    pickMax: 2,
    lastPicks: [],       /* 上一回合已出示的证据，供发言卡回看 */
    hintLevel: 0,
    elapsed: 0,
    timerId: null,
    started: false
  };

  /* ================= 工具 ================= */
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* 阵营的规范化表述：界面统一显示"原告方 / 被告方"，
     刑事案件按法定叫法显示"被害人 / 被告人"，全站只用这一套措辞 */
  function sideLabel(caseObj, side) {
    if (!caseObj) return side === 'a' ? '原告方' : '被告方';
    if (caseObj.type === 'criminal') return side === 'a' ? '被害人' : '被告人';
    return side === 'a' ? '原告方' : '被告方';
  }

  /* 座位 → 机位：镜头跟随发言人时使用 */
  var SEAT_CAM = {
    judge: 'bench', judge1: 'bench', judge2: 'bench', clerk: 'bench',
    plaintiff: 'plaintiff', defendant: 'defendant', witness: 'witness'
  };

  var followCam = { on: true, last: null };

  function syncCamBtn(name) {
    Array.prototype.forEach.call(document.querySelectorAll('.cam-btn'), function (b) {
      b.classList.toggle('active', b.getAttribute('data-cam') === name);
    });
  }

  /* 统一入口：切机位 + 同步按钮高亮 */
  function goCam(name) {
    if (!window.Court3D || !window.Court3D.isReady()) return;
    window.Court3D.setCamera(name);
    syncCamBtn(name);
  }

  /* 镜头跟随发言人：同一个人连续说话时不反复移动 */
  function followSpeaker(seat) {
    if (!followCam.on || !seat) return;
    var cam = SEAT_CAM[seat];
    if (!cam || cam === followCam.last) return;
    followCam.last = cam;
    goCam(cam);
  }

  function setFollow(on) {
    followCam.on = !!on;
    followCam.last = null;
    var b = $('btn-follow');
    if (b) {
      b.textContent = '镜头：' + (followCam.on ? '跟随' : '固定');
      b.classList.toggle('off', !followCam.on);
    }
  }

  /* ================= 场景内对话卡 =================
     六态共用一张卡：say / ask / choice / pick / fb / idle。
     原来分散在页面上的横幅、字幕、助手面板、反馈层、
     底部控制台，现在都收进这一块，位置始终不变。 */

  var DLG_FACE = {
    judge: { cls: '', txt: '审', sub: '合议庭 · 审判席' },
    clerk: { cls: 'clerk', txt: '书', sub: 'AI · 法庭记录' },
    you: { cls: 'you', txt: '你', sub: '' },
    other: { cls: 'other', txt: '对', sub: '对方当事人' },
    ok: { cls: 'ok', txt: '评', sub: '' }
  };

  var dlgState = 'idle';
  var chosen = null;           /* 当前选择题选中项 */
  var feedbackNext = null;     /* 反馈卡「继续」要触发的回调 */
  var feedbackRetry = null;    /* 反馈卡「再试一次」要触发的回调 */
  var retryOk = false;         /* 本张反馈卡是否给重答入口 */

  function mmss(sec) {
    var m = String(Math.floor(sec / 60)).padStart(2, '0');
    var s = String(sec % 60).padStart(2, '0');
    return m + ':' + s;
  }

  /* 说话人 → 头像样式 */
  function faceOf(who, me) {
    if (me) return 'you';
    if (/书记员/.test(who)) return 'clerk';
    if (/审判长|审判员/.test(who)) return 'judge';
    return 'other';
  }

  function dlgHead(kind, name, sub) {
    var f = DLG_FACE[kind] || DLG_FACE.judge;
    var ava = $('dlg-ava');
    ava.className = 'ava' + (f.cls ? ' ' + f.cls : '');
    ava.textContent = f.txt;
    $('dlg-who').textContent = name;
    $('dlg-sub').textContent = sub || f.sub;
  }

  /* 统一切换：只在这里决定哪几块露出来 */
  function dlgShow(state, o) {
    var d = $('dlg');
    if (!d) return;
    o = o || {};
    dlgState = state;
    d.hidden = state === 'idle';
    d.setAttribute('data-s', state);

    $('dlg-say').hidden = !(state === 'say' || state === 'choice' || state === 'ask' || state === 'pick');
    $('dlg-opts').hidden = state !== 'choice';
    $('dlg-evidence').hidden = state !== 'pick';
    var pk = $('dlg-picked');
    if (pk) pk.hidden = state !== 'ask' || !S.lastPicks.length;
    $('feedback-layer').hidden = state !== 'fb';
    $('dlg-input').hidden = state !== 'ask';
    var ba = $('btn-assist');
    if (ba) ba.hidden = state !== 'ask';
    syncAssist();

    /* 「继续」：每处交互都给一个明确的下一步，不给学生猜。
       pick 态不挂「继续」——提交走证据袋自己的按钮，
       两个按钮指向同一件事只会让人犹豫点哪个。 */
    var cont = $('btn-cont');
    if (state === 'say') {
      cont.hidden = false;
      cont.textContent = '继续';
      cont.disabled = false;
    } else if (state === 'choice') {
      cont.hidden = false;
      cont.textContent = '继续';
      cont.disabled = !o.chosen;
    } else if (state === 'fb') {
      cont.hidden = false;
      cont.textContent = '继续庭审';
      cont.disabled = false;
    } else {
      cont.hidden = true;
    }

    /* 「再试一次」只跟评分反馈一起出现，且只在还有提升空间时给 */
    var rb = $('btn-retry');
    if (rb) rb.hidden = !(state === 'fb' && retryOk);
  }

  function setDlgHint(html) {
    var el = $('dlg-hint');
    if (el) el.innerHTML = html || '';
  }

  /* 证据袋的即时状态：计数、还差几件、提交按钮能不能点 */
  function syncPick() {
    var n = S.picked.length, max = S.pickMax || 2;
    var full = n === max;
    var c = $('ev-count');
    if (c) c.innerHTML = '已选 <b>' + n + '</b> / ' + max;
    var sub = $('btn-ev-submit');
    if (sub) sub.disabled = !full;
    var note = $('ev-note');
    if (note) {
      note.innerHTML = full
        ? '选好了就出示——下一步要逐份说明它们各自证明什么'
        : '还差 <b>' + (max - n) + '</b> 件，点卡片选上，再点一次取消';
    }
    setDlgHint(full ? '已选满，点「出示证据」提交' : '在证据袋里选满 ' + max + ' 件才能出示');
  }

  /* 轮到你发言：卡片整体浮起并呼吸，取代原来的浮空横幅 */
  function showTurnBanner(title, sub) {
    var d = $('dlg');
    if (!d) return;
    setDlgHint(esc(sub || ''));
    d.classList.remove('your-turn');
    void d.offsetWidth;
    d.classList.add('your-turn');
    $('app').classList.add('your-turn');
  }

  function hideTurnBanner() {
    var d = $('dlg');
    if (d) d.classList.remove('your-turn');
    $('app').classList.remove('your-turn');
  }

  /* 供 resize 等旧调用点兼容 */
  function positionTurnBanner() { }

  function toast(msg, kind, ms) {
    var layer = $('toast-layer');
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' ' + kind : '');
    el.textContent = msg;
    layer.appendChild(el);
    setTimeout(function () {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
    }, ms || 2400);
  }

  function showScreen(name) {
    S.screen = name;
    ['welcome', 'cases', 'role', 'briefing', 'report'].forEach(function (n) {
      var el = $('screen-' + n);
      if (el) el.classList.toggle('active', n === name);
    });
    $('app').style.display = (name === 'court') ? 'grid' : 'none';
    updateStepper();
  }

  var STEP_OF = { welcome: 0, cases: 1, role: 2, briefing: 3, court: 4, report: 5 };
  function updateStepper() {
    var cur = STEP_OF[S.screen] || 0;
    Array.prototype.forEach.call(document.querySelectorAll('#stepper .step'), function (el) {
      var n = parseInt(el.getAttribute('data-step'), 10);
      el.classList.toggle('on', n === cur);
      el.classList.toggle('done', n < cur);
    });
  }

  function findCase(id) {
    for (var i = 0; i < D.cases.length; i++) if (D.cases[i].id === id) return D.cases[i];
    return null;
  }

  /* ================= 选案例 ================= */
  function renderCases() {
    var grid = $('case-grid');
    var list = D.cases.filter(function (c) {
      var g = S.filterGrade === 'all' || String(c.grade) === S.filterGrade;
      var t = S.filterType === 'all' || c.type === S.filterType;
      return g && t;
    });

    grid.innerHTML = list.map(function (c) {
      return '<article class="case-card' + (c.id === S.caseId ? ' on' : '') + '" data-id="' + c.id + '">' +
        '<div class="case-top">' +
        '<span class="badge ' + c.type + '">' + (c.type === 'civil' ? '民事' : '刑事') + '</span>' +
        '<span class="badge grade">' + c.grade + ' 年级</span>' +
        (c.textbook ? '<span class="badge book">' + esc(c.textbook) + '</span>' : '') +
        '</div>' +
        '<h3>' + esc(c.title) + '</h3>' +
        '<p class="case-sub">' + esc(c.tagline || '') + '</p>' +
        '<p class="case-brief">' + esc(c.brief) + '</p>' +
        '<div class="case-foot">' +
        c.keywords.map(function (k) { return '<span class="kw">' + esc(k) + '</span>'; }).join('') +
        '</div>' +
        '</article>';
    }).join('');

    Array.prototype.forEach.call(grid.querySelectorAll('.case-card'), function (el) {
      el.addEventListener('click', function () {
        S.caseId = el.getAttribute('data-id');
        S.caseObj = findCase(S.caseId);
        S.role = null;
        renderCases();
      });
    });

    $('btn-case-next').disabled = !S.caseId;
    $('hint-cases').hidden = !!S.caseId;
  }

  /* ================= 选角色 ================= */
  function renderRoles() {
    var c = S.caseObj;
    if (!c) return;
    var grid = $('role-grid');
    var order = ['a', 'b'];

    grid.innerHTML = order.map(function (k) {
      var p = c.parties[k];
      var on = S.role === k;
      return '<button class="role-card' + (on ? ' on' : '') + '" data-role="' + k + '">' +
        '<span class="rc-check">✓</span>' +
        '<div class="rc-head"><h3>' + esc(sideLabel(c, k)) + '</h3><span class="rc-name">' + esc(D.shortName(p.name)) + '</span></div>' +
        '<div class="rc-sub">' + esc(p.sub) + '</div>' +
        '<div class="rc-desc">' + esc(p.desc) + '</div>' +
        '<div class="rc-duty"><b>本环节你要做的事</b>' + p.task.map(function (t) { return '· ' + esc(t); }).join('<br>') + '</div>' +
        '<div class="rc-burden">举证责任：' + esc(p.burden) + '</div>' +
        '</button>';
    }).join('');

    Array.prototype.forEach.call(grid.querySelectorAll('.role-card'), function (el) {
      el.addEventListener('click', function () {
        S.role = el.getAttribute('data-role');
        renderRoles();
      });
    });

    $('btn-role-next').disabled = !S.role;
    $('hint-role').hidden = !!S.role;
    $('role-subtitle').textContent = c.title + '｜同一宗案件，站在不同位置，看到的事实与要承担的举证责任并不相同。';
  }

  function renderLevels() {
    Array.prototype.forEach.call(document.querySelectorAll('#level-grid .level-item'), function (el) {
      el.classList.toggle('on', parseInt(el.getAttribute('data-level'), 10) === S.level);
    });
  }

  /* ================= 庭前准备 ================= */
  function renderBriefing() {
    var c = S.caseObj, me = c.parties[S.role];

    $('brief-facts').innerHTML = c.facts.map(function (p) { return '<p>' + esc(p) + '</p>'; }).join('');
    $('brief-issues').innerHTML = c.issues.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');

    $('brief-task').innerHTML =
      '<b>你扮演：' + esc(me.role) + '·' + esc(D.shortName(me.name)) + '（' + esc(me.age) + '）</b><br>' +
      me.task.map(function (t) { return '· ' + esc(t); }).join('<br>') +
      '<br><br><b>举证责任</b><br>' + esc(me.burden);

    $('brief-evidence').innerHTML = c.evidence.map(function (e) {
      var mine = e.side === S.role;
      return '<li><b>' + esc(e.no) + '　' + esc(e.name) + (mine ? '　<em style="color:var(--brand);font-style:normal;font-size:11px">本方</em>' : '') +
        '</b><span>' + esc(e.from) + '　·　证明：' + esc(e.prove) + '</span></li>';
    }).join('');

    $('brief-laws').innerHTML = c.laws.slice(0, 5).map(function (id) {
      var L = D.laws[id];
      if (!L) return '';
      return '<div data-law="' + id + '" class="law-item" style="cursor:pointer">' +
        '<span class="ll-src">' + esc(L.code.replace('《中华人民共和国', '').replace('》', '')) + ' ' + esc(L.article) + '</span>' +
        '<span class="ll-text">' + esc(L.text) + '</span></div>';
    }).join('');

    Array.prototype.forEach.call($('brief-laws').querySelectorAll('[data-law]'), function (el) {
      el.addEventListener('click', function () { openLaw(el.getAttribute('data-law')); });
    });
  }

  /* ================= 知识窗 ================= */
  function pushKnowledge(items) {
    var body = $('knowledge-body');
    if (!items || !items.length) return;
    body.querySelectorAll('.placeholder').forEach(function (p) { p.remove(); });

    items.forEach(function (key) {
      var html = '';
      if (key.indexOf('tip:') === 0) {
        var t = D.stageTips[key.slice(4)];
        if (!t) return;
        html = '<div class="k-item"><span class="k-tag ' + t.type + '">提示</span>' +
          '<h4>' + esc(t.title) + '</h4><div class="k-plain">' + t.body + '</div></div>';
      } else {
        var L = D.laws[key];
        if (!L) return;
        html = '<div class="k-item"><span class="k-tag law">法条</span>' +
          '<div class="k-src">' + esc(L.code) + ' ' + esc(L.article) + '</div>' +
          '<blockquote>' + esc(L.text) + '</blockquote>' +
          '<div class="k-plain"><b>通俗讲：</b>' + esc(L.plain) + '</div>' +
          '<div class="k-plain" style="margin-top:6px;color:var(--warn)"><b>本案关键：</b>' + esc(L.point) + '</div></div>';
      }
      if (html) body.insertAdjacentHTML('afterbegin', html);
    });

    body.scrollTop = 0;

    /* 最多保留 8 条，避免臃肿 */
    var kids = body.querySelectorAll('.k-item');
    for (var i = 8; i < kids.length; i++) kids[i].remove();
  }

  function openLaw(id) {
    var L = D.laws[id];
    if (!L) return;
    $('law-modal-title').textContent = L.code.replace('《', '').replace('》', '') + ' ' + L.article;
    $('law-modal-body').innerHTML =
      '<blockquote style="margin:0 0 14px;padding:12px 14px;background:var(--surface-2);border-left:3px solid var(--info);border-radius:0 6px 6px 0;font-size:13px;line-height:1.9;color:var(--ink)">' + esc(L.text) + '</blockquote>' +
      '<h4>通俗解读</h4><p>' + esc(L.plain) + '</p>' +
      '<h4>在庭审中怎么用</h4><p>' + esc(L.point) + '</p>';
    $('modal-law').hidden = false;
  }

  /* 通用说明弹层：复用法条弹层的容器与样式，只换标题和内容。
     回避「小提示」与全局「查看案情」都走这里，不再各建一套弹窗。 */
  function openCard(title, html) {
    $('law-modal-title').textContent = title || '说明';
    $('law-modal-body').innerHTML = html;
    $('modal-law').hidden = false;
    if (window.CourtAudio) window.CourtAudio.blip();
  }

  /* 回避制度的「小提示」：讲清是什么、对谁提、怎么提、本案怎么办 */
  function showGuide(g) {
    if (!g) return;
    var html = '<p class="gc-intro">' + esc(g.intro) + '</p>' +
      '<ul class="gc-list">' + (g.items || []).map(function (t) {
        return '<li>' + esc(t) + '</li>';
      }).join('') + '</ul>' +
      (g.tip ? '<p class="gc-tip">' + esc(g.tip) + '</p>' : '');
    openCard(g.title || '小提示', html);
  }

  /* 查看案情：庭审任意环节都能打开，内容取当前所选案例 */
  function showCaseFile() {
    var c = S.caseObj;
    if (!c) return;
    var html =
      '<p class="cf-brief">' + esc(c.brief) + '</p>' +
      '<h4>事实经过</h4><ol class="cf-list">' +
      (c.facts || []).map(function (f) { return '<li>' + esc(f) + '</li>'; }).join('') + '</ol>' +
      '<h4>争议焦点</h4><ol class="cf-list">' +
      (c.issues || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>' +
      '<h4>你扮演的角色</h4><p class="cf-role">' +
      esc(D.nameOf(c, S.role)) + '：' + esc(c.parties[S.role] ? c.parties[S.role].desc : '') + '</p>';
    openCard(c.title + ' · 案情', html);
  }

  /* ================= 术语 ================= */
  function renderGlossaryMini() {
    var picks = ['审判长', '举证', '质证', '证据三性', '争议焦点', '最后陈述', '举证责任', '正当防卫'];
    var box = $('glossary-mini');
    box.innerHTML = picks.map(function (t) {
      return '<button data-term="' + esc(t) + '">' + esc(t) + '</button>';
    }).join('');
    Array.prototype.forEach.call(box.querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () { showTerm(b.getAttribute('data-term')); });
    });
  }

  function showTerm(term) {
    var item = null;
    D.glossary.forEach(function (g) { if (g.t === term) item = g; });
    if (!item) return;
    $('law-modal-title').textContent = '术语 · ' + item.t;
    $('law-modal-body').innerHTML =
      '<p style="font-size:14px;line-height:2;color:var(--ink)">' + esc(item.d) + '</p>' +
      '<p class="hint-text" style="margin-top:12px">分类：' + esc(item.g) + '</p>';
    $('modal-law').hidden = false;
  }

  function renderGlossaryFull() {
    var box = $('glossary-full');
    box.innerHTML = D.glossaryGroups.map(function (g) {
      var items = D.glossary.filter(function (x) { return x.g === g; });
      return '<div class="glossary-group"><h4>' + esc(g) + '（' + items.length + '）</h4>' +
        items.map(function (x) {
          return '<dl class="glossary-item"><dt>' + esc(x.t) + '</dt><dd>' + esc(x.d) + '</dd></dl>';
        }).join('') + '</div>';
    }).join('');
  }

  /* ================= 庭审界面 ================= */
  function renderFlow() {
    var ol = $('flow-list');
    ol.innerHTML = D.stages.map(function (s, i) {
      return '<li class="flow-item" data-i="' + i + '"><span class="fi-no">' + (i + 1) + '</span>' +
        '<span class="fi-name">' + esc(s.name) + '<span class="fi-who">' + esc(s.who) + '</span></span></li>';
    }).join('');
  }

  function markFlow(idx, done) {
    var items = $('flow-list').querySelectorAll('.flow-item');
    Array.prototype.forEach.call(items, function (el, i) {
      el.classList.toggle('current', i === idx);
      /* 第二个参数必须显式转成布尔值：classList.toggle(name, undefined)
         会退化成"切换"，把没走到的环节也打上完成标记。 */
      el.classList.toggle('done', !!(i < idx || (done && i === idx)));
    });
    var cur = items[idx];
    if (cur) cur.scrollIntoView({ block: 'nearest' });
  }

  function renderSeats() {
    var c = S.caseObj;
    var rows = [
      { k: 'judge', n: '审判长' },
      { k: 'judge1', n: '审判员' },
      { k: 'judge2', n: '人民陪审员' },
      { k: 'clerk', n: '书记员' },
      { k: 'plaintiff', n: sideLabel(c, 'a') + ' · ' + D.shortName(c.parties.a.name), mine: S.role === 'a' },
      { k: 'defendant', n: sideLabel(c, 'b') + ' · ' + D.shortName(c.parties.b.name), mine: S.role === 'b' },
      { k: 'witness', n: '证人' },
      { k: 'agentA', n: '代理人甲' },
      { k: 'agentB', n: '代理人乙' }
    ];
    $('seat-list').innerHTML = rows.map(function (r) {
      return '<div class="seat-item' + (r.mine ? ' me' : '') + '" data-seat="' + r.k + '">' +
        '<span class="si-dot"></span>' + esc(r.n) + (r.mine ? '<span class="si-tag">你</span>' : '') + '</div>';
    }).join('');
  }

  function highlightSeat(key) {
    var items = $('seat-list').querySelectorAll('.seat-item');
    Array.prototype.forEach.call(items, function (el) {
      el.classList.toggle('speaking', el.getAttribute('data-seat') === key);
    });
  }

  var SPEAKER_SEAT = {
    '审判长': 'judge', '审判员': 'judge1', '人民陪审员': 'judge2', '书记员': 'clerk',
    '证人': 'witness'
  };

  function seatOf(who) {
    if (SPEAKER_SEAT[who]) return SPEAKER_SEAT[who];
    var c = S.caseObj;
    if (!c) return null;
    if (who.indexOf(c.parties.a.name) !== -1) return 'plaintiff';
    if (who.indexOf(c.parties.b.name) !== -1) return 'defendant';
    if (who.indexOf('原告') === 0 || who.indexOf('被害人') === 0) return 'plaintiff';
    if (who.indexOf('被告') === 0) return 'defendant';
    return null;
  }

  /* 台词现在直接显示在对话卡的正文区，不再单独出一条字幕 */
  function setSubtitle(who, text) {
    var el = $('dlg-say');
    if (!el) return;
    el.textContent = text || '';
    el.scrollTop = 0;
  }

  /* ================= 对话卡输入区 ================= */
  function renderUtterance(interim) {
    var ta = $('utterance');
    if (!ta) return;
    if (ta.value !== S.draft) ta.value = S.draft;
    ta.classList.toggle('interim', !!interim);
    ta.placeholder = S.pending
      ? '先说结论，再给理由；可以点左边说话，也可以直接打字'
      : '等待法庭推进……';
    var hint = $('utterance-hint');
    if (hint) hint.textContent = (S.draft ? S.draft.length : 0) + ' 字';
    $('btn-submit').disabled = !S.draft.trim();
  }

  function insertText(t) {
    S.draft = (S.draft ? S.draft.replace(/[，。、]?$/, '，') : '') + t;
    renderUtterance(false);
  }

  /* ================= 发言助手 ================= */
  var assistState = { open: false, picked: [], p: null, idleId: null };

  function openAssist(p) {
    if (!p) p = S.pending;
    if (!p) return;
    /* 同一个问题上重复打开（比如超时自动弹出）不要把学生已经勾好的要点清掉 */
    var same = assistState.p === p;
    assistState.p = p;
    if (!same) assistState.picked = [];
    assistState.open = true;
    renderAssist();
    syncAssist();
    $('btn-assist').classList.remove('off');
  }

  function closeAssist() {
    assistState.open = false;
    syncAssist();
  }

  /* 助手面板只在"轮到你发言"这一态里露出来 */
  function syncAssist() {
    var ap = $('assist-panel');
    if (ap) ap.hidden = !(assistState.open && dlgState === 'ask');
    var b = $('btn-assist');
    if (b) b.classList.toggle('off', !assistState.open);
  }

  function toggleAssist() {
    if (!S.pending || S.pending.options) {
      toast('现在不是你的发言时间，等轮到你时这里会给出示范', 'warn', 2600);
      return;
    }
    if (assistState.open) closeAssist();
    else { openAssist(S.pending); if (window.CourtEngine) window.CourtEngine.useHint(); countHint(); }
  }

  function countHint() {
    var n = (window.CourtStore && window.CourtStore.session.hintsUsed) || 0;
    var el = $('assist-hint-count');
    if (el) el.textContent = n;
  }

  /* 当前学生角色的说话人。必须用 c.parties[r].name 的完整名：
     预录语音包的索引键就是"完整姓名 + 台词"，去掉括注会查不到；
     而且「王某（小宇之母）」与另一个案子的「王某」同名，去括注还会串音色。 */
  function roleVoice() {
    var c = S.caseObj, r = S.role;
    if (!c || !r || !c.parties || !c.parties[r]) return '';
    return c.parties[r].name;
  }

  function renderAssist() {
    var p = assistState.p;
    if (!p) return;
    var h = p.hint || {};
    var lv = D.levels[S.level] || {};

    var head =
      '<div class="assist-head">' +
      '<span class="ah-badge">助手</span>' +
      '<h4>这一步怎么说</h4>' +
      '<button class="ah-close" id="assist-close" title="收起">✕</button>' +
      '</div>';

    /* ① 任务：已由对话卡正文承担，这里不再重复 */
    /* 「照着这个句式说」整块下线：句式仍是带 …… 的空模板，和下面的具体示范
       说的是同一件事，学生只会照着示范走，留着反而多一层选择成本。
       数据层的 h.l2 仍保留（稿本导出仍在用），只是不再进面板。 */

    /* ② 示范：一句话直接可用 */
    var demo = h.l3
      ? '<div class="assist-block"><div class="assist-label"><i>N</i>听一句示范</div>' +
        '<div class="assist-quote"><em>示范：</em>' + esc(h.l3.replace(/^（示范）/, '').replace(/^可以这样说[:：]/, '')) + '</div>' +
        '<div class="assist-acts">' +
        '<button class="mini-btn solid" data-act="demo">用这句，我自己改</button>' +
        '<button class="mini-btn" data-act="speak">听一遍</button>' +
        '</div></div>'
      : '';

    /* 要点不足两项（如法官追问）时，用关键词块补位；否则用后面的要点清单 */
    var pts0 = p.points || [];
    var words = [];
    if (pts0.length < 2 && lv.showKeywords !== false) {
      pts0.forEach(function (pt) {
        (pt.kw || []).slice(0, 3).forEach(function (k) { if (k && words.indexOf(k) === -1) words.push(k); });
      });
    }

    /* 可操作的"选题要点"排第一位——面板高度有限，先让学生看到能直接点的东西 */
    var blocks = [];
    if (pts0.length >= 2) {
      blocks.push({
        html: '<div class="assist-block"><div class="assist-label"><i>N</i>我要说这几点（可多选，点完连成提纲）</div>' +
          '<div class="assist-points">' +
          pts0.map(function (pt, i) {
            var on = assistState.picked.indexOf(i) !== -1 ? ' on' : '';
            return '<button class="ap' + on + '" data-point="' + i + '"><b>✓</b><span>' + esc(pt.label) + '</span></button>';
          }).join('') +
          '</div>' +
          '<div class="assist-acts"><button class="mini-btn solid" data-act="outline">把我选的连成提纲</button></div></div>'
      });
    }
    if (words.length) {
      blocks.push({
        html: '<div class="assist-block"><div class="assist-label"><i>N</i>可以用这些词（点一下就进输入框）</div>' +
          '<div class="assist-words">' +
          words.slice(0, 8).map(function (k) { return '<button class="aw" data-word="' + esc(k) + '">' + esc(k) + '</button>'; }).join('') +
          '</div></div>'
      });
    }
    if (demo) blocks.push({ html: demo });

    /* 编号跟随实际显示顺序，避免出现跳号 */
    var blocksHtml = blocks.map(function (b, i) {
      return b.html.replace('<i>N</i>', '<i>' + (i + 1) + '</i>');
    }).join('');

    var tip = '<div class="assist-tip">说完点右下角<b>「提交发言」</b>，审判长就会继续往下走。' +
      '本场已用提示 <b id="assist-hint-count">' + ((window.CourtStore && window.CourtStore.session.hintsUsed) || 0) + '</b> 次。</div>';

    $('assist-panel').innerHTML = head + blocksHtml + tip;

    $('assist-close').addEventListener('click', function () { closeAssist(); });

    /* 内容超过面板高度时给一个渐隐提示，避免看起来像被"切断" */
    var panel = $('assist-panel');
    var syncFade = function () {
      panel.classList.toggle('has-more', panel.scrollHeight - panel.scrollTop - panel.clientHeight > 8);
    };
    panel.onscroll = syncFade;
    if (window.requestAnimationFrame) window.requestAnimationFrame(syncFade); else syncFade();

    Array.prototype.forEach.call($('assist-panel').querySelectorAll('[data-act]'), function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-act');
        if (act === 'demo') { S.draft = ''; insertText(h.l3.replace(/^（示范）/, '').replace(/^可以这样说[:：]/, '')); }
        if (act === 'speak') {
          /* 示范句用「你扮演的那个人」的音色，不再走系统合成音 */
          if (window.CourtASR) {
            window.CourtASR.speak(h.l3.replace(/^（示范）/, ''), null, roleVoice(), (S.pending && S.pending.mood) || '');
          }
          if (window.CourtAudio) window.CourtAudio.blip();
        }
        if (act === 'outline') applyOutline();
      });
    });

    Array.prototype.forEach.call($('assist-panel').querySelectorAll('[data-word]'), function (b) {
      b.addEventListener('click', function () {
        insertText(b.getAttribute('data-word'));
        if (window.CourtAudio) window.CourtAudio.blip();
      });
    });

    Array.prototype.forEach.call($('assist-panel').querySelectorAll('[data-point]'), function (b) {
      b.addEventListener('click', function () {
        var i = parseInt(b.getAttribute('data-point'), 10);
        var at = assistState.picked.indexOf(i);
        if (at === -1) assistState.picked.push(i);
        else assistState.picked.splice(at, 1);
        b.classList.toggle('on', assistState.picked.indexOf(i) !== -1);
        if (window.CourtAudio) window.CourtAudio.blip();
      });
    });
  }

  function applyOutline() {
    var p = assistState.p;
    if (!p || !p.points) return;
    var picked = assistState.picked.slice().sort(function (a, b) { return a - b; });
    if (!picked.length) {
      toast('先点上至少一个要点，我再帮你连成话', 'warn', 2600);
      return;
    }
    var seq = ['第一', '第二', '第三', '第四', '第五'];
    var body = picked.map(function (i, k) {
      var label = p.points[i].label;
      return seq[k] + '，' + label;
    }).join('；');
    S.draft = '';
    insertText('审判长，我说明以下几点：' + body + '。');
    if (window.CourtAudio) window.CourtAudio.chime('ok');
    toast('已连成提纲，请补上具体事实和理由再提交', 'ok', 3000);
    openTyping();
  }

  /* 轮到你之后长时间没动作，自动把助手推出来 */
  function armIdleTimer() {
    clearIdleTimer();
    var delay = S.level === 1 ? 2500 : (S.level === 2 ? 9000 : 15000);
    assistState.idleId = setTimeout(function () {
      if (!S.pending || S.draft.trim()) return;
      openAssist(S.pending);
      if (window.CourtAudio) window.CourtAudio.chime('warn');
    }, delay);
  }
  function clearIdleTimer() {
    if (assistState.idleId) { clearTimeout(assistState.idleId); assistState.idleId = null; }
  }

  function showSkip(on) {
    var b = $('btn-skip');
    if (!b) return;
    b.hidden = !on;
  }

  function setTurn(kind, text) {
    var chip = $('turn-chip');
    if (!chip) return;
    chip.className = 'turn-chip ' + kind;
    $('turn-label').textContent = text;
  }

  function startTimer() {
    if (S.timerId) clearInterval(S.timerId);
    S.elapsed = 0;
    S.timerId = setInterval(function () {
      S.elapsed++;
      var m = String(Math.floor(S.elapsed / 60)).padStart(2, '0');
      var s = String(S.elapsed % 60).padStart(2, '0');
      $('timer').textContent = m + ':' + s;
    }, 1000);
  }

  /* ================= 反馈 / 面板（都渲染进对话卡） ================= */
  function openPanel(inner) {
    var layer = $('feedback-layer');
    layer.innerHTML = inner;
  }
  function closePanel() {
    var layer = $('feedback-layer');
    layer.innerHTML = '';
  }

  /* ================= 引擎回调 ================= */
  var API = {

    onStart: function (o) {
      S.caseObj = o.caseObj;
      S.role = o.role;
      S.level = o.level;
      showScreen('court');
      $('meta-case').textContent = o.caseObj.title;
      $('meta-type').textContent = (o.caseObj.type === 'civil' ? '民事 · ' : '刑事 · ') + o.caseObj.cause;
      $('meta-role').textContent = sideLabel(o.caseObj, o.role) + ' · ' + D.shortName(o.caseObj.parties[o.role].name);
      $('meta-level').textContent = (D.levels[o.level] || {}).name + ' · ' + (D.levels[o.level] || {}).grade;
      /* 机位按钮的阵营名与全站表述保持一致 */
      $('cam-btn-a').textContent = sideLabel(o.caseObj, 'a');
      $('cam-btn-b').textContent = sideLabel(o.caseObj, 'b');
      /* 场景内信息条：案例 / 席位 */
      $('chip-case').textContent = o.caseObj.title + ' · ' + (o.caseObj.type === 'civil' ? '民事' : '刑事');
      $('chip-seat-name').textContent = sideLabel(o.caseObj, o.role) + ' · ' + D.shortName(o.caseObj.parties[o.role].name);
      setFollow(true);
      dlgShow('idle');
      setTurn('system', '等待开庭');
      renderFlow();
      renderSeats();
      startTimer();
      if (window.Court3D) { window.Court3D.setCase(o.caseObj, o.role); window.Court3D.setRole(o.role); }
    },

    onStage: function (o) {
      var s = o.stage;
      hideTurnBanner();
      /* 换了环节，上一环节准备好的语音先掐掉：新环节第一句由它自己开口 */
      if (window.CourtASR) window.CourtASR.stopSpeak();
      followCam.last = null;
      $('stage-no').textContent = '第 ' + (o.index + 1) + ' 环节 / 共 ' + o.total;
      $('stage-name').textContent = s.name;
      $('stage-goal').textContent = '目标：' + s.goal;
      var nx = $('stage-next');
      if (o.nextName) {
        nx.hidden = false;
        nx.textContent = '接下来：' + o.nextName;
      } else {
        nx.hidden = false;
        nx.textContent = '接下来：评议与宣判';
      }
      markFlow(o.index);
      goCam(o.cam);
      pushKnowledge(o.knowledge);
      S.hintLevel = 0;
      S.lastPicks = [];   /* 已出示证据的提示只在本环节有效 */
      window.CourtEngine.resetHint();
      setTurn('system', '法庭进行中');
      closeAssist();
      if (s.id === 'judgment' && window.CourtAudio) window.CourtAudio.gavel(2);
      else if (window.CourtAudio) window.CourtAudio.chime('stage');
      renderUtterance(false);
      clearHintLine();
    },

    onStageEnd: function (o) {
      markFlow(o.index, true);
    },

    speak: function (o) {
      var who = o.who || '审判长';
      var kind = faceOf(who, o.me);
      var seat = o.me ? (S.role === 'a' ? 'plaintiff' : 'defendant') : seatOf(who);
      /* 对话卡：谁在说、说了什么。
         学生自己的发言卡面主文是学生写的原文，下面附一句"角色真正念出来的"
         收束句——听到的和看到的是两行，但都摆在明面上，不是偷偷替换。 */
      var body = o.say || o.text || '';
      var tail = o.say ? (o.text || '') : '';
      var myName = S.caseObj && S.role ? D.shortName(S.caseObj.parties[S.role].name) : '';
      dlgHead(kind, o.label || who, o.me
        ? (sideLabel(S.caseObj, S.role) + ' · ' + D.shortName(S.caseObj.parties[S.role].name))
        : '');
      var say = $('dlg-say');
      /* 学生原文在上（以文字为准、记录在案），
         下面一行标明"耳朵里听到的是谁来念的"，两行都摆出来，不偷换 */
      say.innerHTML = esc(body) +
        (tail ? '<span class="say-tail"><b>' + esc(myName || '本方') + '的声音</b>「' + esc(tail) + '」</span>' : '') +
        '<span class="caret"></span>';
      say.scrollTop = 0;
      dlgShow('say');
      setDlgHint(o.me ? '已记录你的发言 · 点「继续」随时可以进入下一步' : '正在宣读 · 读完后自动继续');

      if (seat) highlightSeat(seat);
      if (window.Court3D && window.Court3D.isReady()) {
        window.Court3D.setSpeaker(o.me ? 'self' : (seat || 'judge'));
      }
      /* 镜头自动跟随当前发言人；轮到自己时不打断（已对着自己机位） */
      if (o.me) {
        followCam.last = null;
        followSpeaker(seat || (S.role === 'a' ? 'plaintiff' : 'defendant'));
      } else {
        hideTurnBanner();
        followSpeaker(seat || 'judge');
      }
      /* 返回 Promise，让引擎按"这句话真的读完了"推进而不是按字数猜 */
      var spoken = null;
      var dropCaret = function () {
        var c = say.querySelector('.caret');
        if (c) c.parentNode.removeChild(c);
      };
      if (window.CourtASR && window.CourtASR.ttsEnabled() && o.text) {
        spoken = new Promise(function (res) {
          window.CourtASR.speak(o.text, res, who, o.mood);
        });
        spoken.then(dropCaret);
      } else {
        setTimeout(dropCaret, 700);
      }
      if (o.me) {
        setTurn('mine', '你的发言');
      } else {
        /* 系统台词播放期间给一个"跳过这句"，学生不想听长段宣示可以直接推进。
           回合结束时由 askInput / askChoice / showFeedback 统一收起。 */
        showSkip(true);
        /* 明确的等待预期：还有几句才轮到自己，比无期限等待好判断得多 */
        var left = (o.total && o.seq) ? (o.total - o.seq) : 0;
        setTurn('system', left <= 1 ? '下一句就轮到你' : '法庭宣读中 · 还有 ' + left + ' 句轮到你');
      }
      return spoken;
    },

    askInput: function (p) {
      S.pending = p;
      S.draft = '';
      showSkip(false);
      setTurn('mine', '轮到你发言');
      dlgHead('you', '轮到你发言',
        sideLabel(S.caseObj, S.role) + ' · ' + D.shortName(S.caseObj.parties[S.role].name));
      /* 卡片正文留住"法庭这一步想听什么"，学生关掉要点提示也不至于忘了要说什么 */
      $('dlg-say').textContent = (p.hint && p.hint.l1) ? p.hint.l1 : (p.prompt || '');
      $('dlg-say').scrollTop = 0;
      /* 刚出示过证据的话，把这几件带到卡片上，学生不用回头翻自己选了什么 */
      var pk = $('dlg-picked');
      if (pk) {
        pk.innerHTML = S.lastPicks.map(function (s) { return '<span>' + esc(s) + '</span>'; }).join('');
        pk.hidden = !S.lastPicks.length;
      }
      dlgShow('ask');
      /* 提问的是审判长，镜头与高亮都落在他身上，学生才知道该回答谁 */
      highlightSeat('judge');
      if (window.Court3D && window.Court3D.isReady()) window.Court3D.setSpeaker('judge');
      /* 明确把镜头交给学生自己的席位：看清"现在是我在说" */
      followCam.last = null;
      followSpeaker(S.role === 'a' ? 'plaintiff' : 'defendant');
      $('btn-mic').disabled = false;
      if (window.CourtASR) window.CourtASR.abort();
      if (window.CourtAudio) window.CourtAudio.chime('turn');
      clearHintLine();
      renderUtterance(false);
      if (S.level !== 3) openAssist(p);
      /* 卡片自己就是"轮到你"的信号：整体浮起 + 呼吸光晕 */
      showTurnBanner('轮到你发言啦', '点左边麦克风说话，或直接在右边打字；先说结论，再给理由');
      armIdleTimer();
      $('btn-submit').disabled = true;
    },

    askChoice: function (p) {
      S.pending = p;
      S.draft = '';
      clearIdleTimer();
      closeAssist();
      showSkip(false);
      setTurn('mine', '请选择');
      if (window.CourtAudio) window.CourtAudio.chime('turn');

      /* 选项直接长在对话卡里，选中的一项描金，点「继续」才记录在案 */
      dlgHead('judge', '审判长', '合议庭 · 审判席');
      $('dlg-say').textContent = p.prompt || '';
      $('dlg-say').scrollTop = 0;
      var opts = p.options.map(function (o, i) {
        return '<button class="opt" data-i="' + i + '"><i>' + 'ABCDEF'[i] + '</i>' +
          '<span>' + esc(o.label) + '</span></button>';
      }).join('');
      /* 带 guide 的题目（如"是否申请回避"）多给一个「小提示」入口：
         只解释制度，不替学生作答，选项与继续逻辑一个都不动 */
      if (p.guide) {
        opts += '<button class="opt-guide" id="btn-guide">' +
          '<b>小提示</b><span>' + esc(p.guide.title || '先看看这条制度') + '</span></button>';
      }
      $('dlg-opts').innerHTML = opts;
      chosen = null;
      dlgShow('choice', { chosen: false });

      var gbtn = $('btn-guide');
      if (gbtn) gbtn.addEventListener('click', function () { showGuide(p.guide); });
      setDlgHint('选一个最符合你判断的答案，点「继续」记录在案');
      showTurnBanner('轮到你选择', '在下面的选项里选一个，然后点「继续」');

      Array.prototype.forEach.call($('dlg-opts').querySelectorAll('.opt'), function (b) {
        b.addEventListener('click', function () {
          Array.prototype.forEach.call($('dlg-opts').querySelectorAll('.opt'), function (x) { x.classList.remove('sel'); });
          b.classList.add('sel');
          chosen = parseInt(b.getAttribute('data-i'), 10);
          var cont = $('btn-cont');
          cont.disabled = false;
          setDlgHint('已选 <b>' + 'ABCDEF'[chosen] + '</b> · 点「继续」记录在案');
          if (window.CourtAudio) window.CourtAudio.blip();
        });
      });
    },

    /* 证据袋：参照参考课件的交互——证据平铺成卡片、点选、实时计数、
       选满才能提交。卡片只写"客观形式"（种类 + 内容摘要），
       不写"能证明什么"，证明目的留到下一步学生自己说。 */
    askEvidence: function (p) {
      S.pending = p;
      S.draft = '';
      S.picked = [];
      S.pickMax = p.max || 2;
      clearIdleTimer();
      closeAssist();
      showSkip(false);
      setTurn('mine', '请选择要出示的证据');
      if (window.CourtAudio) window.CourtAudio.chime('turn');

      dlgHead('judge', '审判长', '合议庭 · 审判席');
      $('dlg-say').textContent = (p.prompt || '现在由你方出示证据。') +
        '请从证据袋里选出 ' + S.pickMax + ' 件向法庭出示。';
      $('dlg-say').scrollTop = 0;

      var list = p.evidence || [];
      $('ev-grid').innerHTML = list.map(function (e, i) {
        return '<button class="ev-card" data-i="' + i + '">' +
          '<span class="ev-no">' + esc(e.no || ('证 ' + (i + 1))) + '</span>' +
          '<b class="ev-name">' + esc(e.name) + '</b>' +
          '<span class="ev-meta">' + esc(e.kind) + '</span>' +
          '<span class="ev-sum">' + esc(e.summary) + '</span>' +
          '<span class="ev-chk">✓</span>' +
          '</button>';
      }).join('');

      Array.prototype.forEach.call($('ev-grid').querySelectorAll('.ev-card'), function (b) {
        b.addEventListener('click', function () {
          var i = parseInt(b.getAttribute('data-i'), 10);
          var at = S.picked.indexOf(i);
          if (at >= 0) {
            S.picked.splice(at, 1);
          } else if (S.picked.length >= S.pickMax) {
            /* 参考课件的做法：满了不再静默忽略，明确告诉学生先取消一件 */
            toast('最多出示 ' + S.pickMax + ' 件，先点一下取消，再选新的', 'warn', 2200);
            return;
          } else {
            S.picked.push(i);
          }
          b.classList.toggle('sel', S.picked.indexOf(i) >= 0);
          syncPick();
          if (window.CourtAudio) window.CourtAudio.blip();
        });
      });

      syncPick();
      dlgShow('pick');
      highlightSeat('judge');
      if (window.Court3D && window.Court3D.isReady()) window.Court3D.setSpeaker('judge');
      followCam.last = null;
      followSpeaker(S.role === 'a' ? 'plaintiff' : 'defendant');
      showTurnBanner('轮到你举证', '从证据袋里挑出最能证明你方主张的那 ' + S.pickMax + ' 件');
      clearHintLine();
      renderUtterance(false);
    },

    /* 出示后的评估：逐件给出"挑得准 / 关联较弱"，再给一句为什么 */
    evidenceResult: function (o) {
      closeAssist();
      hideTurnBanner();
      clearIdleTimer();
      showSkip(false);
      highlightSeat(S.role === 'a' ? 'plaintiff' : 'defendant');
      if (window.Court3D && window.Court3D.isReady()) window.Court3D.setSpeaker('self');

      var rows = (o.picks || []).map(function (e) {
        return '<div class="ev-res ' + (e.good ? 'good' : 'bad') + '">' +
          '<i>' + (e.good ? '✓' : '!') + '</i>' +
          '<div><b>' + esc(e.no) + '　' + esc(e.name) + '</b>' +
          '<p>' + esc(e.good ? e.point : e.why) + '</p></div>' +
          '</div>';
      }).join('');

      dlgHead('ok', '举证评估', '合议庭 · 证据审查');
      openPanel(
        '<div class="fb-head"><span class="fb-kicker">你方出示的证据</span>' +
        '<span class="fb-score ' + (o.score >= 80 ? 'high' : (o.score >= 50 ? 'mid' : 'low')) + '">' +
        o.score + '<small>分</small></span></div>' +
        '<div class="ev-res-list">' + rows + '</div>' +
        '<div class="fb-advice"><p>' + esc(o.explain) + '</p></div>'
      );
      dlgShow('fb');
      setDlgHint('下一步：逐份说明它们的证明目的');
      feedbackNext = o.onContinue;

      /* 记住这批证据，下一条发言卡上带出来，学生不用往回翻 */
      S.lastPicks = (o.picks || []).map(function (e) { return e.no + '　' + e.name; });
    },

    showFeedback: function (o) {
      var r = o.result;
      closeAssist();
      hideTurnBanner();
      clearIdleTimer();
      showSkip(false);
      highlightSeat(S.role === 'a' ? 'plaintiff' : 'defendant');
      if (window.Court3D && window.Court3D.isReady()) window.Court3D.setSpeaker('self');
      var hitHtml = r.hits.length
        ? r.hits.map(function (h) { return '<span class="fb-good">✓ ' + esc(h) + '</span>'; }).join('')
        : '<span class="fb-none">本次没有命中预设要点</span>';
      var missHtml = r.miss.length
        ? r.miss.map(function (m) { return '<span class="fb-miss">· ' + esc(m) + '</span>'; }).join('')
        : '<span class="fb-good">本次要点已全部覆盖</span>';

      var scoreClass = r.score >= 75 ? 'high' : (r.score >= 55 ? 'mid' : 'low');
      var nTurn = ((window.CourtStore && window.CourtStore.session.turns) || []).length;

      dlgHead('ok', '本环节反馈', '第 ' + nTurn + ' 回合 · 本场已进行 ' + mmss(S.elapsed));
      openPanel(
        '<div class="fb-head"><span class="fb-kicker">本次发言评估</span>' +
        '<span class="fb-score ' + scoreClass + '">' + r.score + '<small>分</small></span></div>' +
        '<div class="fb-grid">' +
        '<div><h5>已说到的</h5>' + hitHtml + '</div>' +
        '<div><h5>还可以补充</h5>' + missHtml + '</div>' +
        '</div>' +
        '<div class="fb-advice">' + r.advice.map(function (a) { return '<p>· ' + esc(a) + '</p>'; }).join('') + '</div>'
      );
      feedbackNext = o.onContinue;
      feedbackRetry = o.onRetry || null;
      retryOk = !!o.onRetry;
      dlgShow('fb');
      /* 有重答入口时提示文案要说清两条路，不然学生不知道还能再来一次 */
      setDlgHint(o.onRetry
        ? '要点没说完可以「再试一次」；也可以直接「继续庭审」'
        : '对方陈述即将开始 · 镜头会自动跟随发言人');
    },

    showReport: function (record) {
      if (S.timerId) clearInterval(S.timerId);
      clearIdleTimer();
      closeAssist();
      showSkip(false);
      if (window.CourtAudio) window.CourtAudio.gavel(1);
      if (window.CourtReport) window.CourtReport.render(record);
      showScreen('report');
    }
  };

  /* ================= 提示 ================= */
  function clearHintLine() {
    var el = $('hint-line');
    if (el) { el.innerHTML = ''; el.hidden = true; }
  }

  /* ================= 事件绑定 ================= */
  function bind() {
    $('btn-start').addEventListener('click', function () {
      renderCases();
      showScreen('cases');
    });
    $('btn-guide').addEventListener('click', function () { $('modal-help').hidden = false; });

    /* 筛选 */
    Array.prototype.forEach.call($('filter-grade').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call($('filter-grade').querySelectorAll('button'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        S.filterGrade = b.getAttribute('data-grade');
        renderCases();
      });
    });
    Array.prototype.forEach.call($('filter-type').querySelectorAll('button'), function (b) {
      b.addEventListener('click', function () {
        Array.prototype.forEach.call($('filter-type').querySelectorAll('button'), function (x) { x.classList.remove('on'); });
        b.classList.add('on');
        S.filterType = b.getAttribute('data-type');
        renderCases();
      });
    });

    $('btn-case-next').addEventListener('click', function () {
      if (!S.caseId) return;
      renderRoles();
      renderLevels();
      showScreen('role');
    });

    Array.prototype.forEach.call(document.querySelectorAll('[data-back]'), function (b) {
      b.addEventListener('click', function () {
        var to = b.getAttribute('data-back');
        if (to === 'cases') renderCases();
        showScreen(to);
      });
    });

    $('btn-role-next').addEventListener('click', function () {
      if (!S.role) return;
      renderBriefing();
      showScreen('briefing');
    });

    $('btn-brief-back').addEventListener('click', function () {
      renderRoles();
      showScreen('role');
    });

    $('btn-enter-court').addEventListener('click', function () {
      if (!window.Court3D) return;
      /* 先让主界面可见，画布才有真实尺寸；否则渲染缓冲区会退化为 1×1 */
      $('app').style.display = 'grid';

      /* 用户手势里初始化音频：环境音与开庭法槌 */
      if (window.CourtAudio) {
        var audioOk = window.CourtAudio.init();
        /* 不再铺持续环境底噪：安静就是法庭的氛围，宁可无音也不要电流声 */
        window.CourtAudio.gavel(2);
        $('btn-audio').textContent = '音效：' + (window.CourtAudio.enabled() ? '开' : '关');
        /* 部分浏览器会把 AudioContext 冻结在 suspended，这时说"已开启"是骗人的，
           如实提示学生随便点一下页面即可解锁声音。 */
        var ast = window.CourtAudio.stats ? window.CourtAudio.stats() : null;
        if (!audioOk) {
          toast('这个浏览器不支持网页音效，庭审将静音进行（图文提示不受影响）', 'warn', 4200);
        } else if (ast && ast.ctx !== 'running') {
          toast('浏览器暂缓了声音播放，在页面上点一下即可开启庭审音效', 'warn', 4200);
        }
      }

      var begin = function () {
        window.CourtEngine.start({ caseId: S.caseId, role: S.role, level: S.level });
      };

      var go = function () {
        if (window.Court3D && window.Court3D.isReady()) window.Court3D.enterCourt();
        S.started = true;
        begin();
      };

      /* 第一次上庭先看提示窗；勾过「下次不再显示」就直接进 */
      if (introSeen()) go();
      else showIntro(go);
    });

    /* 难度 */
    Array.prototype.forEach.call(document.querySelectorAll('#level-grid .level-item'), function (el) {
      el.addEventListener('click', function () {
        S.level = parseInt(el.getAttribute('data-level'), 10);
        renderLevels();
      });
    });

    /* 机位：手动选择即暂时接管镜头，避免被"跟随"立刻改回去 */
    Array.prototype.forEach.call(document.querySelectorAll('.cam-btn'), function (b) {
      b.addEventListener('click', function () {
        setFollow(false);
        goCam(b.getAttribute('data-cam'));
      });
    });

    /* 镜头跟随开关 */
    $('btn-follow').addEventListener('click', function () {
      setFollow(!followCam.on);
      toast(followCam.on ? '镜头会跟着发言人走' : '镜头已固定，可自己选机位', 'ok', 2000);
      if (followCam.on) {
        var seat = S.role === 'a' ? 'plaintiff' : 'defendant';
        followCam.last = null;
        followSpeaker(seat);
      }
    });

    /* 麦克风 */
    $('btn-mic').addEventListener('click', function () {
      if (!window.CourtASR.supported()) {
        toast('当前浏览器不支持语音识别，请直接在下方的输入框打字', 'warn', 3000);
        openTyping();
        return;
      }
      if (window.CourtASR.isListening()) {
        window.CourtASR.stop();
      } else {
        S.draft = '';
        renderUtterance(false);
        window.CourtASR.start();
      }
    });

    /* 提交 */
    $('btn-submit').addEventListener('click', submitDraft);

    /* 出示证据（证据袋自带的提交按钮） */
    var evSub = $('btn-ev-submit');
    if (evSub) evSub.addEventListener('click', submitEvidence);

    /* 发言助手 */
    $('btn-assist').addEventListener('click', toggleAssist);

    /* 跳过当前系统台词 */
    $('btn-skip').addEventListener('click', function () {
      if (window.CourtASR) window.CourtASR.stopSpeak();
      var ok = window.CourtEngine.skipLine();
      showSkip(false);
      if (ok && window.CourtAudio) window.CourtAudio.blip();
    });

    /* 卡尾「继续」：一处按钮，按当前状态决定推进方式。
       离开这一屏之前先把正在播的语音掐掉——否则上一条还在响，
       下一条已经开口，两个人同时说话。
       掐断后由新环节自己的 speak() 接替，中间不留空档。 */
    $('btn-cont').addEventListener('click', function () {
      if (dlgState === 'choice' && chosen != null) {
        var i = chosen;
        chosen = null;
        closePanel();
        dlgShow('idle');
        if (window.CourtASR) window.CourtASR.stopSpeak();
        window.CourtEngine.choose(i);
        return;
      }
      if (dlgState === 'fb') {
        var fn = feedbackNext;
        feedbackNext = null;
        feedbackRetry = null;
        retryOk = false;
        closePanel();
        dlgShow('idle');
        if (window.CourtASR) window.CourtASR.stopSpeak();
        if (fn) fn();
        return;
      }
      if (dlgState === 'say') {
        if (window.CourtASR) window.CourtASR.stopSpeak();
        var ok = window.CourtEngine.skipLine();
        showSkip(false);
        if (ok && window.CourtAudio) window.CourtAudio.blip();
      }
    });

    /* 「再试一次」：回到同一处发言，重写一遍，不推进环节 */
    var retryBtn = $('btn-retry');
    if (retryBtn) retryBtn.addEventListener('click', function () {
      var fn = feedbackRetry;
      feedbackRetry = null;
      feedbackNext = null;
      retryOk = false;
      closePanel();
      dlgShow('idle');
      if (window.CourtASR) window.CourtASR.stopSpeak();
      if (fn) fn();
    });

    /* 音效开关 */
    $('btn-audio').addEventListener('click', function () {
      var on = window.CourtAudio ? window.CourtAudio.setEnabled(!window.CourtAudio.enabled()) : false;
      $('btn-audio').textContent = '音效：' + (on ? '开' : '关');
      $('btn-audio').classList.toggle('off', !on);
    });

    /* 输入框：语音识别结果与手打都写进这一个 textarea */
    $('utterance').addEventListener('input', function () {
      S.draft = $('utterance').value;
      $('btn-submit').disabled = !S.draft.trim();
      $('utterance-hint').textContent = (S.draft ? S.draft.length : 0) + ' 字';
    });
    $('utterance').addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitDraft(); }
    });

    /* 语音识别回调 */
    if (window.CourtASR) {
      window.CourtASR.setHandlers({
        partial: function (text, hasInterim) {
          S.draft = text;
          renderUtterance(hasInterim);
        },
        final: function (text) {
          if (text) S.draft = text;
          renderUtterance(false);
          if (!S.draft.trim()) toast('没有识别到内容，可以再说一次或改用键盘输入', 'warn', 2800);
        },
        error: function (msg) {
          toast(msg, 'warn', 3200);
          if (/权限|不支持|未检测/.test(msg)) openTyping();
        },
        state: function (on) {
          $('btn-mic').classList.toggle('recording', on);
          var ms = $('mic-state');
          if (ms) {
            ms.textContent = on ? '正在聆听……' : '语音识别就绪';
            ms.classList.toggle('live', !!on);
          }
          if (on) setTurn('mine', '正在聆听……');
          else if (S.pending) setTurn('mine', '轮到你发言');
        }
      });
    }

    /* 顶栏 */
    $('btn-help').addEventListener('click', function () { $('modal-help').hidden = false; });
    $('btn-help-close').addEventListener('click', function () { $('modal-help').hidden = true; });

    /* 开始前提示窗 */
    $('btn-intro-go').addEventListener('click', function () { closeIntro(true); });
    $('btn-intro-close').addEventListener('click', function () { closeIntro(true); });
    $('btn-glossary').addEventListener('click', function () { renderGlossaryFull(); $('modal-glossary').hidden = false; });
    $('btn-glossary-close').addEventListener('click', function () { $('modal-glossary').hidden = true; });
    $('btn-law-close').addEventListener('click', function () { $('modal-law').hidden = true; });
    /* 全局「查看案情」：庭审任意环节都能开，选案前没有案例对象，点了不响应 */
    var cf = $('btn-casefile');
    if (cf) cf.addEventListener('click', showCaseFile);
    $('btn-knowledge-close').addEventListener('click', function () {
      $('knowledge-card').classList.toggle('collapsed');
    });
    $('btn-sound').addEventListener('click', function () {
      var on = window.CourtASR.toggleTTS();
      $('btn-sound').textContent = '旁白：' + (on ? '开' : '关');
      $('btn-sound').classList.toggle('off', !on);
    });
    $('btn-exit').addEventListener('click', function () {
      if (S.screen === 'court' && !confirm('退出后本次庭审记录不会计入报告，确定退出？')) return;
      if (S.timerId) clearInterval(S.timerId);
      clearIdleTimer();
      closeAssist();
      closePanel();
      dlgShow('idle');
      if ($('intro')) $('intro').hidden = true;
      window.CourtASR && window.CourtASR.stopSpeak();
      renderCases();
      showScreen('cases');
    });

    /* 报告页 */
    $('btn-report-home').addEventListener('click', function () {
      renderCases();
      showScreen('cases');
    });
    $('btn-report-again').addEventListener('click', function () {
      S.started = false;
      renderRoles();
      renderLevels();
      showScreen('role');
    });

    /* 弹层关闭 */
    Array.prototype.forEach.call(document.querySelectorAll('.modal'), function (m) {
      m.addEventListener('click', function (e) {
        if (e.target === m) m.hidden = true;
      });
    });

    /* 键盘 */
    document.addEventListener('keydown', function (e) {
      var tag = (e.target.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      var camKeys = { '1': 'wide', '2': 'bench', '3': 'plaintiff', '4': 'defendant', '5': 'witness', '6': 'audience' };
      if (camKeys[e.key] && S.screen === 'court' && window.Court3D) {
        setFollow(false);
        goCam(camKeys[e.key]);
      }
      if (e.key === 'h' || e.key === 'H') $('modal-help').hidden = false;
      if ((e.key === 't' || e.key === 'T') && S.screen === 'court') {
        if (dlgState === 'ask') { e.preventDefault(); openTyping(); }
      }
      if (e.key === 'Escape') {
        /* 提示窗按 Esc 等同于"开始庭审"，否则会卡在没开庭的空场景里 */
        if ($('intro') && !$('intro').hidden) { closeIntro(true); return; }
        ['modal-help', 'modal-glossary', 'modal-law'].forEach(function (id) {
          var el = $(id);
          if (el) el.hidden = true;
        });
      }
    });

    window.addEventListener('resize', function () {
      if (window.Court3D && window.Court3D.isReady()) window.Court3D.resize();
      positionTurnBanner();
    });
  }

  function openTyping() {
    var ta = $('utterance');
    if (!ta) return;
    renderUtterance(false);
    setTimeout(function () {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    }, 60);
  }

  function submitDraft() {
    /* 只有"轮到你发言"这一态才接受文字提交。
       举证选证据时键盘上的 T / 回车不该把输入框叫出来——那会把待提交的
       证据清单顶掉，学生点「出示证据」就没有反应。 */
    if (dlgState !== 'ask' || !S.pending) return;
    var text = S.draft.trim();
    if (!text) { toast('还没有内容可以提交', 'warn'); return; }
    if (window.CourtASR) window.CourtASR.abort();
    if (window.CourtAudio) window.CourtAudio.chime('ok');
    S.pending = null;
    S.draft = '';
    clearIdleTimer();
    closeAssist();
    clearHintLine();
    renderUtterance(false);
    window.CourtEngine.submit(text);
  }

  /* 出示证据：只做校验与收集，评分和串场交给引擎 */
  function submitEvidence() {
    var p = S.pending;
    if (!p || p.kind !== 'evidence') return;
    if (S.picked.length !== (p.max || 2)) {
      toast('先选满 ' + (p.max || 2) + ' 件证据', 'warn', 2200);
      return;
    }
    if (window.CourtAudio) window.CourtAudio.chime('ok');
    var idx = S.picked.slice();
    S.pending = null;
    clearIdleTimer();
    clearHintLine();
    /* 定格：提交后卡片不能再改，避免"我已经交了但还能点"的错觉 */
    Array.prototype.forEach.call($('ev-grid').querySelectorAll('.ev-card'), function (b) {
      b.classList.add('lock');
      b.disabled = true;
    });
    $('btn-ev-submit').disabled = true;
    window.CourtEngine.submitPick(idx);
  }

  /* ================= 开始前提示窗 ================= */
  var INTRO_KEY = 'fachui.intro.seen';
  var introNext = null;

  function introSeen() {
    try { return localStorage.getItem(INTRO_KEY) === '1'; } catch (e) { return false; }
  }
  function markIntroSeen() {
    try { localStorage.setItem(INTRO_KEY, '1'); } catch (e) { }
  }

  function showIntro(next) {
    introNext = next;
    var box = $('intro');
    if (!box) { if (next) next(); return; }
    /* 提示窗要浮在法庭画面上，而不是浮在庭前准备页上 */
    ['welcome', 'cases', 'role', 'briefing', 'report'].forEach(function (n) {
      var el = $('screen-' + n);
      if (el) el.classList.remove('active');
    });
    $('intro-never').checked = false;
    box.hidden = false;
  }

  function closeIntro(run) {
    var never = $('intro-never') && $('intro-never').checked;
    if (never) markIntroSeen();
    $('intro').hidden = true;
    var fn = introNext;
    introNext = null;
    if (run && fn) fn();
  }

  /* ================= 启动 ================= */
  function boot() {
    renderGlossaryMini();
    renderCases();
    bind();
    showScreen('welcome');
    /* 场景在启动时就渲染：开始页背后是一间缓缓环绕的法庭，
       进入法庭时再切到全景机位（Court3D 内部已做去重） */
    if (window.Court3D) {
      requestAnimationFrame(function () {
        if (!window.Court3D.init()) {
          $('viewport-fallback').hidden = false;
          $('scene').style.display = 'none';
        }
      });
    }
    /* 旁白默认开启：课堂上先有声音，学生才知道"现在在开庭" */
    if (window.CourtASR && !window.CourtASR.ttsEnabled()) window.CourtASR.toggleTTS();
    $('btn-sound').textContent = '旁白：开';
    $('btn-sound').classList.remove('off');
    $('btn-audio').classList.remove('off');
    if (!window.CourtASR || !window.CourtASR.supported()) {
      $('btn-mic').title = '当前浏览器不支持语音识别，可点击改用键盘输入';
    }
  }

  return Object.assign(API, {
    boot: boot,
    state: S,
    toast: toast,
    showScreen: showScreen,
    openLaw: openLaw
  });
})();

document.addEventListener('DOMContentLoaded', function () {
  window.CourtUI.boot();
});
