/* audit-bar.js — 量场景栏每个子元素的矩形，找出重叠 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };
  var box = function (el) {
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
  };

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

  var items = [];
  var kids = document.querySelectorAll('#scenebar .srow > *');
  for (var i = 0; i < kids.length; i++) {
    var k = kids[i];
    items.push({
      tag: k.tagName.toLowerCase(),
      id: k.id || '',
      cls: k.className,
      text: k.textContent.trim().replace(/\s+/g, ' ').slice(0, 22),
      r: box(k)
    });
  }
  /* 两两求交，只报真正重叠的 */
  var hits = [];
  for (var a = 0; a < items.length; a++) {
    for (var b = a + 1; b < items.length; b++) {
      var A = items[a].r, B = items[b].r;
      var ox = Math.min(A.x + A.w, B.x + B.w) - Math.max(A.x, B.x);
      var oy = Math.min(A.y + A.h, B.y + B.h) - Math.max(A.y, B.y);
      if (ox > 1 && oy > 1) {
        hits.push({ a: items[a].id || items[a].text, b: items[b].id || items[b].text, ox: ox, oy: oy });
      }
    }
  }
  var row = document.querySelector('#scenebar .srow');
  return {
    viewport: { w: innerWidth, h: innerHeight },
    srowH: Math.round(row.getBoundingClientRect().height),
    rowY: Math.round(row.getBoundingClientRect().top),
    items: items,
    overlaps: hits
  };
})()
