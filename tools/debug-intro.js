(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(300);
  click(document.querySelector('.case-card')); await wait(120);
  click($('btn-case-next')); await wait(300);
  click(document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *')); await wait(120);
  click($('btn-role-next')); await wait(300);
  click($('btn-enter-court')); await wait(900);

  var el = $('intro');
  var cs = getComputedStyle(el);
  var card = document.querySelector('.mcard');
  var ccs = card ? getComputedStyle(card) : null;
  var r = el.getBoundingClientRect();
  var top = document.elementFromPoint(800, 400);
  return {
    parent: el.parentElement.id || el.parentElement.className,
    hidden: el.hidden,
    display: cs.display, zIndex: cs.zIndex, position: cs.position,
    opacity: cs.opacity, visibility: cs.visibility,
    rect: { x: r.x, y: r.y, w: r.width, h: r.height },
    cardRect: card ? (function(){var b=card.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height};})() : null,
    cardDisplay: ccs ? ccs.display : null,
    cardBg: ccs ? ccs.backgroundColor : null,
    topEl: top ? (top.id || top.className || top.tagName) : null,
    activeScreens: Array.prototype.map.call(document.querySelectorAll('.screen.active'), function (s) { return s.id; }),
    appDisplay: getComputedStyle($('app')).display,
    appZ: getComputedStyle($('app')).zIndex
  };
})()
