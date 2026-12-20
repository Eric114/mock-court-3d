/* shot-guide.js — 线上截「回避小提示」弹层 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(400);
  if ($('btn-sound') && $('btn-sound').textContent.indexOf('开') !== -1) click($('btn-sound'));
  var cards = document.querySelectorAll('.case-card');
  click(cards[0]); await wait(150);
  click($('btn-case-next')); await wait(400);
  var roles = document.querySelectorAll('#role-grid .role-card, #role-grid > *');
  click(roles[0]); await wait(150);
  click($('btn-role-next')); await wait(400);
  click($('btn-enter-court')); await wait(700);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(900);

  for (var i = 0; i < 40; i++) {
    if ($('dlg') && $('dlg').getAttribute('data-s') === 'choice' && $('btn-guide')) break;
    var skip = $('btn-skip'), c = $('btn-cont');
    if (skip && !skip.hidden) { click(skip); await wait(200); }
    else if (c && !c.hidden) { click(c); await wait(250); }
    else await wait(200);
  }
  await wait(300);
  click($('btn-guide')); await wait(600);
  return { open: !$('modal-law').hidden, title: $('law-modal-title').textContent };
})()
