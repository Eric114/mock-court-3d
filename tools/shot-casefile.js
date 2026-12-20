/* shot-casefile.js — 线上截「查看案情」弹层 */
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
  await wait(1200);

  click($('btn-casefile')); await wait(600);
  return { open: !$('modal-law').hidden, title: $('law-modal-title').textContent, len: $('law-modal-body').textContent.trim().length };
})()
