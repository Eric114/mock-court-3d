/* 有声流程测试：保持旁白开启，看真实台词是否走预录 mp3 而不是合成音 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  /* 记录每次朗读走的是哪条路 */
  window.__played = [];
  var origPlay = window.CourtClips.play;
  window.CourtClips.play = function (text, who, end) {
    var ok = origPlay.call(window.CourtClips, text, who, end);
    window.__played.push({ who: who, hit: ok, t: (text || '').slice(0, 14) });
    return ok;
  };
  window.__speaks = [];
  var origSpeak = window.CourtASR.speak;
  window.CourtASR.speak = function (text, onEnd, who, mood) {
    window.__speaks.push({ who: who, t: (text || '').slice(0, 14) });
    return origSpeak.call(window.CourtASR, text, onEnd, who, mood);
  };
  /* 再包一层 UI.speak：能看到"这一刻旁白开没开"，以及引擎到底调了几次 */
  window.__ui = [];
  var origUi = window.CourtUI.speak;
  window.CourtUI.speak = function (o) {
    window.__ui.push({ who: o && o.who, tts: window.CourtASR.ttsEnabled(), me: !!(o && o.me) });
    return origUi.call(window.CourtUI, o);
  };

  click($('btn-start')); await wait(300);
  /* 旁白保持开启（默认就是开） */
  click(document.querySelector('.case-card')); await wait(120);
  click($('btn-case-next')); await wait(300);
  click(document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *')); await wait(120);
  click($('btn-role-next')); await wait(300);
  click($('btn-enter-court')); await wait(500);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));

  /* 让它自然播放一阵，中间不打断，看 mp3 是否被逐句用上 */
  await wait(22000);

  var p = window.__played || [];
  return {
    ttsOn: window.CourtASR.ttsEnabled(),
    speakCalls: (window.__speaks || []).length,
    speaks: (window.__speaks || []).slice(0, 8),
    clipHits: p.filter(function (x) { return x.hit; }).length,
    misses: p.filter(function (x) { return !x.hit; }).map(function (x) { return x.who + ':' + x.t; }).slice(0, 6),
    ui: (window.__ui||[]).slice(0,10),
    uiCount: (window.__ui||[]).length,
    state: $('dlg') ? $('dlg').getAttribute('data-s') : null,
    errs: (window.__errs || []).slice(0, 6)
  };
})()
