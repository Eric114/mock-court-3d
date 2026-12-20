/* check-say.js — 检查"学生发言"这一屏：角色语音是否命中、两行文字是否都在 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(320);
  click(document.querySelector('.case-card')); await wait(140);
  click($('btn-case-next')); await wait(320);
  click(document.querySelector('#role-grid .role-card')); await wait(140);
  click($('btn-role-next')); await wait(320);
  click($('btn-enter-court')); await wait(560);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(900);

  /* 旁白开着，才能验证"命中的是预录音轨而不是合成音" */
  var ttsBefore = window.CourtASR.ttsEnabled();
  if (!ttsBefore) click($('btn-sound'));

  var name = window.CourtUI.state.caseObj.parties[window.CourtUI.state.role].name;
  var tail = window.CourtData.closingOf('statement').text;
  var hit = window.CourtClips ? window.CourtClips.play(tail, name, function () { }) : 'no-clips';
  window.CourtClips && window.CourtClips.stop();

  var p = window.CourtUI.speak({
    who: name,
    label: '原告方 · ' + window.CourtData.shortName(name) + '（你）',
    text: tail,
    say: '我方认为，被告在争抢篮板时从侧后方冲撞，超出篮球运动应有的合理对抗范围。',
    me: true,
    mood: 'statement'
  });
  await wait(700);

  var say = $('dlg-say');
  return {
    who: name,
    clipHit: hit,
    clipCount: window.CourtClips ? window.CourtClips.count() : 0,
    state: $('dlg').getAttribute('data-s'),
    headName: $('dlg-who').textContent,
    body: (say.querySelector('.say-tail') ? say.textContent.replace(say.querySelector('.say-tail').textContent, '') : say.textContent).slice(0, 46),
    tail: say.querySelector('.say-tail') ? say.querySelector('.say-tail').textContent : '(缺失)',
    contTxt: $('btn-cont').textContent,
    contVisible: !$('btn-cont').hidden,
    tailBox: (function () {
      var el = say.querySelector('.say-tail');
      if (!el) return null;
      var b = el.getBoundingClientRect();
      return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width) };
    })()
  };
})()
