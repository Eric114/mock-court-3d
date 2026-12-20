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
  await wait(1200);

  // 一路「继续」/「跳过」推进到轮到自己发言
  var st = 'idle';
  for (var i = 0; i < 90; i++) {
    st = $('dlg').getAttribute('data-s');
    if (st === 'choice') { click(document.querySelector('#dlg-opts .opt')); await wait(120); click($('btn-cont')); await wait(500); continue; }
    if (st === 'ask') break;
    if (st === 'fb') { click($('btn-cont')); await wait(500); continue; }
    var skip = $('btn-skip');
    if (skip && !skip.hidden) { click(skip); }
    else { var c = $('btn-cont'); if (c && !c.hidden) click(c); }
    await wait(420);
  }

  function r(sel) {
    var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el) return null;
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
  }
  return {
    state: $('dlg').getAttribute('data-s'),
    dlg: r('#dlg'),
    inner: r('#assist-panel'),
    input: r('#dlg-input'),
    hint: r('#dlg-hint'),
    cont: r('#btn-cont'),
    railLeft: r('#rail-left'),
    railRight: r('#rail-right'),
    sayH: r('#dlg-say'),
    stage: document.getElementById('stage-name').textContent
  };
})()
