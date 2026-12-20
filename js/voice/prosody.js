/* ============================================================
   prosody.js — 让旁白像人在说话
   ------------------------------------------------------------
   浏览器的 speechSynthesis 只能调 rate / pitch / volume，
   不支持 SSML。一口气读完整段话必然平板生硬，原因是：
     ① 整段只有一个语调曲线，没有任何换气与停顿；
     ② 各个身份用同一个音色、同一档语速，法官和书记员
        听起来是同一个人在念稿；
     ③ 长句被 engine 的超时上限掐断，句子还没读完就跳下一句。

   这里用三个手段还原"人在法庭上说话"：
     ① 按标点切成小句，逐句朗读，句间插入不同长度的停顿；
     ② 每个身份（审判长 / 书记员 / 当事人 / 证人）一套语气档案：
        音高、语速、停顿时长、句尾放缓幅度都不同；
     ③ 小句内部再做微小的语速起伏，避免节拍器式的匀速。
   ============================================================ */

window.CourtVoice = (function () {

  var synth = window.speechSynthesis || null;
  var voices = [];
  var gen = 0;                 // 每次朗读递增，用于取消尚未播放的小句
  var lastProfile = null;

  /* ---------------- 音色库 ---------------- */
  var MALE = /kangkang|yunjian|yunxi|yunyang|yunfeng|yunhao|yunze|liang|male|男/i;
  var FEMALE = /xiaoxiao|xiaoyi|xiaomo|xiaoqiu|huihui|yaoyao|tingting|meijia|female|女/i;
  var NATURAL = /natural|online|neural|premium/i;

  function refresh() {
    if (!synth) return voices;
    var all = synth.getVoices() || [];
    voices = all.filter(function (v) {
      return /^zh|chinese|中文|普通话|國語|国语/i.test(v.lang + ' ' + v.name);
    });
    return voices;
  }
  if (synth) {
    refresh();
    /* 音色列表在部分浏览器是异步加载的 */
    synth.onvoiceschanged = refresh;
  }

  /* 优先挑"自然音"（Edge 的 Natural 系列），其次按性别偏好，最后退回第一个中文音色 */
  function pickVoice(want) {
    if (!voices.length) refresh();
    if (!voices.length) return null;
    var pool = voices;
    var byGender = pool.filter(function (v) {
      return want === 'M' ? MALE.test(v.name) : (want === 'F' ? FEMALE.test(v.name) : true);
    });
    var nat = function (list) {
      return list.filter(function (v) { return NATURAL.test(v.name); });
    };
    var order = [nat(byGender), byGender, nat(pool), pool];
    for (var i = 0; i < order.length; i++) {
      if (order[i] && order[i].length) return order[i][0];
    }
    return pool[0];
  }

  /* ---------------- 语气档案 ---------------- */
  /* rate 语速 / pitch 音高 / pause 停顿倍数 / drop 句尾放缓 / vol 音量 */
  var PROFILES = {
    judge:     { rate: 1.00, pitch: 0.78, pause: 1.35, drop: 0.07, vol: 0.98, tag: 'M' }, // 审判长：低沉、慢、停顿长
    assessor:  { rate: 1.04, pitch: 0.88, pause: 1.15, drop: 0.05, vol: 0.95, tag: 'F' }, // 审判员 / 陪审员
    clerk:     { rate: 1.16, pitch: 1.06, pause: 0.85, drop: 0.03, vol: 1.00, tag: 'F' }, // 书记员：清脆、快、程式化
    party:     { rate: 1.08, pitch: 1.00, pause: 1.00, drop: 0.04, vol: 1.00, tag: 'M' }, // 当事人
    witness:   { rate: 1.06, pitch: 1.10, pause: 1.05, drop: 0.04, vol: 1.00, tag: 'F' }, // 证人：略紧张、偏亮
    narrator:  { rate: 1.02, pitch: 0.94, pause: 1.20, drop: 0.05, vol: 0.96, tag: 'M' }
  };

  /* 同一身份在不同环节的情绪：最后陈述放慢放低，辩论略快略高，
     质证沉稳克制。只做小幅调整，避免听起来像在演话剧。 */
  var MOOD = {
    statement: { rate: 0.02, pitch: 0.00 },   // 本方陈述：主动、清楚
    response:  { rate: 0.02, pitch: 0.00 },   // 对方陈述：应答、稍收
    evidence:  { rate: -0.01, pitch: -0.02 }, // 举证质证：沉稳克制
    inquiry:   { rate: 0.00, pitch: 0.01 },   // 法庭询问：就事论事
    debate:    { rate: 0.05, pitch: 0.03 },   // 辩论：略快、有锋芒
    final:     { rate: -0.07, pitch: -0.05 }, // 最后陈述：放慢放低，显诚恳
    judgment:  { rate: -0.05, pitch: -0.02 }  // 宣判：庄重
  };

  function profileFor(who, mood) {
    var w = String(who || '');
    var key = 'narrator';
    if (/审判长/.test(w)) key = 'judge';
    else if (/审判员|陪审员|合议庭/.test(w)) key = 'assessor';
    else if (/书记员/.test(w)) key = 'clerk';
    else if (/证人|鉴定人/.test(w)) key = 'witness';
    else if (/原告|被告|当事人|被害人|被告人|上诉人|代理人|辩护人/.test(w)) key = 'party';

    var base = PROFILES[key];
    var m = MOOD[mood];
    if (!m) return { key: key, p: base };
    return {
      key: key,
      p: {
        rate: Math.max(0.7, base.rate + m.rate),
        pitch: Math.max(0.5, base.pitch + m.pitch),
        pause: base.pause,
        drop: base.drop,
        vol: base.vol,
        tag: base.tag
      }
    };
  }

  /* ---------------- 断句 ---------------- */
  /* 标点 → 基础停顿时长（毫秒）。句末最长，逗号最短。
     顿号不切分：它连接的是词组内部成分，切开会让"审判长、审判员"读成两截。 */
  var PAUSE = { '。': 340, '！': 340, '？': 330, '；': 280, '：': 210, '，': 165 };
  var SOFT = { '，': 1, '：': 1 };

  function clean(text) {
    return String(text || '')
      .replace(/[「」『』""'']/g, '')       // 引号不读出来，但保留停顿
      .replace(/…+/g, '，')
      .replace(/——+/g, '，')
      .replace(/\s+/g, '')
      .replace(/（[^）]*）/g, '，')          // 括注旁白不读
      .replace(/\([^)]*\)/g, '，');
  }

  function chunk(text) {
    var s = clean(text);
    var out = [];
    var buf = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      buf += ch;
      if (PAUSE[ch]) {
        out.push({ t: buf, pause: PAUSE[ch], soft: !!SOFT[ch] });
        buf = '';
      }
    }
    if (buf.trim()) out.push({ t: buf, pause: 300, soft: false });

    /* 太碎的小句（"现在开庭。"）单独读会一顿一顿的，并到前一句里 */
    var merged = [];
    out.forEach(function (c) {
      var prev = merged[merged.length - 1];
      if (prev && c.soft && prev.t.replace(/[，、：]/g, '').length < 5) {
        prev.t += c.t;
        prev.pause = c.pause;
      } else {
        merged.push(c);
      }
    });
    /* 全句末尾不需要停顿 */
    if (merged.length) merged[merged.length - 1].pause = 0;
    return merged;
  }

  /* 估算一段话的朗读时长（用于超时判断，宁可估长一点） */
  function estimateMs(text, rate) {
    var n = clean(text).length;
    var r = rate || 1;
    return Math.round(n / (4.2 * r) * 1000) + 700;
  }

  /* ---------------- 朗读 ---------------- */
  /* speak(text, who, onEnd) —— onEnd 保证只调用一次 */
  function speak(text, who, onEnd, mood) {
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      if (typeof onEnd === 'function') onEnd();
    };
    if (!synth || !text) { finish(); return; }

    var pf = profileFor(who, mood);
    lastProfile = pf.key;
    var base = pf.p;
    var parts = chunk(text);
    if (!parts.length) { finish(); return; }

    var my = ++gen;
    var total = clean(text).length;
    /* 长段宣读（判决书、权利告知）适当提速，避免一节课被朗读吃掉 */
    var speedUp = total > 130 ? 0.16 : (total > 70 ? 0.09 : 0);
    var rate = base.rate + speedUp;

    var voice = pickVoice(base.tag);
    var i = 0;
    var started = false;

    /* 引擎没反应时的兜底：1200ms 内没有 onstart 就认为朗读不可用，直接放行 */
    var startGuard = setTimeout(function () {
      if (my !== gen || started) return;
      try { synth.cancel(); } catch (e) {}
      finish();
    }, 1200);

    function next() {
      if (my !== gen) { finish(); return; }
      if (i >= parts.length) { clearTimeout(startGuard); finish(); return; }

      var c = parts[i];
      var k = i / Math.max(1, parts.length - 1);

      /* 句内微起伏：首句略慢进入，中间正常，末句放缓收束 */
      var r = rate;
      if (parts.length > 1) {
        if (i === 0) r -= 0.05;
        if (i === parts.length - 1) r -= base.drop;
        if (i === 1 && parts.length > 3) r += 0.02;   // 第二句稍提，制造推进感
      }
      r = Math.max(0.6, Math.min(1.6, r));

      var u = new SpeechSynthesisUtterance(c.t);
      u.lang = 'zh-CN';
      u.rate = r;
      u.pitch = Math.max(0.1, Math.min(2, base.pitch + (i % 2 === 0 ? 0.012 : -0.012)));
      u.volume = base.vol;
      if (voice) u.voice = voice;

      var advanced = false;
      var goNext = function (extra) {
        if (advanced) return;
        advanced = true;
        clearTimeout(watch);
        var wait = Math.max(0, Math.round(c.pause * base.pause) + (extra || 0));
        if (i >= parts.length) wait = 0;
        if (wait <= 0) next();
        else setTimeout(function () { if (my === gen) next(); }, wait);
      };

      u.onstart = function () { started = true; clearTimeout(startGuard); };
      u.onend = function () { goNext(0); };
      u.onerror = function () { goNext(-40); };

      /* 单句看门狗：引擎卡住也要继续往下走 */
      var watch = setTimeout(function () {
        if (advanced) return;
        try { synth.cancel(); } catch (e) {}
        goNext(0);
      }, estimateMs(c.t, r) + 1000);

      i++;
      try { synth.speak(u); } catch (e) { goNext(0); }
    }

    try { synth.cancel(); } catch (e) {}
    next();
  }

  function stop() {
    gen++;
    if (synth) { try { synth.cancel(); } catch (e) {} }
  }

  return {
    supported: function () { return !!synth; },
    voices: function () { return refresh(); },
    profileFor: profileFor,
    chunk: chunk,
    estimateMs: estimateMs,
    speak: speak,
    stop: stop,
    lastProfile: function () { return lastProfile; },
    stats: function () {
      return {
        supported: !!synth,
        zhVoices: voices.length,
        names: voices.map(function (v) { return v.name; }).slice(0, 8)
      };
    }
  };
})();
