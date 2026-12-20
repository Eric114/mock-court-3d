(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(350);
  click(document.querySelector('.case-card')); await wait(150);
  click($('btn-case-next')); await wait(350);
  click(document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *')); await wait(150);
  click($('btn-role-next')); await wait(350);
  click($('btn-enter-court')); await wait(600);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(1600);

  function r(sel) {
    var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
  }
  function overlap(a, b) {
    if (!a || !b) return false;
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
  }
  var dlg = r('#dlg'), rl = r('#rail-left'), rr = r('#rail-right');
  var bar = r('#scenebar'), dock = r('#camera-dock'), sub = r('#stage-sub');

  return {
    vw: innerWidth, vh: innerHeight,
    dlg: dlg, railLeft: rl, railRight: rr,
    scenebar: bar, dock: dock, stageSub: sub,
    dlgVsLeft: overlap(dlg, rl),
    dlgVsRight: overlap(dlg, rr),
    barVsDock: overlap(bar, dock),
    subVsDock: overlap(sub, dock),
    dlgState: $('dlg').getAttribute('data-s'),
    sayH: r('#dlg-say'),
    hasConsole: !!document.querySelector('.console'),
    scrollW: document.documentElement.scrollWidth
  };
})()
