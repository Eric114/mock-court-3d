(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(300);
  click(document.querySelector('.case-card')); await wait(120);
  click($('btn-case-next')); await wait(300);
  click(document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *')); await wait(120);
  click($('btn-role-next')); await wait(300);
  click($('btn-enter-court')); await wait(500);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(1400);

  function r(sel) {
    var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height), b: Math.round(b.bottom) };
  }
  var chips = Array.prototype.map.call(document.querySelectorAll('.scenebar .chip'), function (c) {
    return {
      t: c.textContent.trim().slice(0, 20),
      clipped: c.scrollWidth > c.clientWidth + 1,
      box: (function () { var b = c.getBoundingClientRect(); return { x: Math.round(b.left), w: Math.round(b.width) }; })()
    };
  });
  return {
    chips: chips,
    bar: r('#scenebar'),
    dock: r('#camera-dock'),
    sub: r('#stage-sub'),
    dlg: r('#dlg'),
    toast: getComputedStyle(document.querySelector('.toast-layer')).top
  };
})()
