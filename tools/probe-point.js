/* probe-point.js — 在场景栏那一带的几个坐标上做命中测试，看看究竟有哪些元素叠在这里 */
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

  var pts = [[790, 100], [810, 100], [830, 100], [850, 100], [880, 100]];
  var out = [];
  pts.forEach(function (p) {
    var els = document.elementsFromPoint(p[0], p[1]) || [];
    out.push({
      pt: p,
      stack: els.slice(0, 6).map(function (e) {
        return e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + '.' + String(e.className || '').slice(0, 24)
          + ' [' + (e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 16) + ']';
      })
    });
  });
  return { stacks: out };
})()
