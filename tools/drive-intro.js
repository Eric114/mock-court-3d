(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(350);
  click(document.querySelector('.case-card')); await wait(150);
  click($('btn-case-next')); await wait(350);
  click(document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *')); await wait(150);
  click($('btn-role-next')); await wait(350);
  click($('btn-enter-court')); await wait(900);

  var b = $('intro').getBoundingClientRect();
  return { introHidden: $('intro').hidden, box: { w: Math.round(b.width), h: Math.round(b.height) } };
})()
