/* check-retry.js — 低分反馈是否给出「再试一次」，点下去是否回到同一处发言 */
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
  if ($('btn-sound').textContent.indexOf('开') !== -1) click($('btn-sound'));

  for (var i = 0; i < 80; i++) {
    var st = $('dlg').getAttribute('data-s');
    if (st === 'ask') break;
    if (st === 'choice') { click(document.querySelector('#dlg-opts .opt')); await wait(100); click($('btn-cont')); await wait(500); continue; }
    var skip = $('btn-skip');
    if (skip && !skip.hidden) click(skip); else { var c = $('btn-cont'); if (c && !c.hidden) click(c); }
    await wait(300);
  }

  var before = $('dlg-say').textContent.slice(0, 18);
  var ta = $('utterance');
  ta.value = '我不清楚。';                 /* 故意答得很空，拿低分触发重答 */
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(120);
  click($('btn-submit'));
  await wait(1600);

  var st2 = $('dlg').getAttribute('data-s');
  var rt = $('btn-retry');
  var visible = rt && !rt.hidden;
  var score = (document.querySelector('#feedback-layer .fb-score') || {}).textContent || '';
  var hint = $('dlg-hint').textContent;

  /* #stop 只截"两个按钮同时在"的那一屏，不继续第二次作答 */
  if (location.hash === '#stop') {
    return { fbState: st2, score: score.trim(), retryVisible: visible, hint: hint };
  }

  if (visible) { click(rt); await wait(900); }

  var ta2 = $('utterance');
  var backToAsk = $('dlg').getAttribute('data-s') === 'ask';
  var sameQuestion = backToAsk && $('dlg-say').textContent.slice(0, 18) === before;
  var emptied = backToAsk && !ta2.value;

  if (backToAsk) {
    ta2.value = '审判长，我方认为对方从侧后方冲撞，超出篮球运动应有的合理对抗范围，医疗费有诊断证明与票据为证。';
    ta2.dispatchEvent(new Event('input', { bubbles: true }));
    await wait(150);
    click($('btn-submit'));
    await wait(1600);
  }

  return {
    fbState: st2,
    score: score.trim(),
    retryVisible: visible,
    hint: hint,
    backToAsk: backToAsk,
    sameQuestion: sameQuestion,
    inputCleared: emptied,
    secondScore: (document.querySelector('#feedback-layer .fb-score') || {}).textContent || '',
    retryAfterSecond: $('btn-retry') ? !$('btn-retry').hidden : null,
    turnsRecorded: (window.CourtStore.session.turns || []).length,
    errs: (window.__errs || []).slice(0, 6)
  };
})()
