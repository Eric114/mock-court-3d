(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(400);
  var card = document.querySelector('.case-card');
  click(card); await wait(200);
  click($('btn-case-next')); await wait(400);
  var role = document.querySelector('#role-grid .role-card') || document.querySelector('#role-grid > *');
  click(role); await wait(200);
  click($('btn-role-next')); await wait(400);
  click($('btn-enter-court')); await wait(700);
  if ($('intro') && !$('intro').hidden) { click($('btn-intro-go')); }
  await wait(3200);

  return {
    screen: window.CourtUI && window.CourtUI.state.screen,
    caseId: window.CourtUI && window.CourtUI.state.caseId,
    role: window.CourtUI && window.CourtUI.state.role,
    dlg: document.getElementById('dlg') ? document.getElementById('dlg').getAttribute('data-s') : 'NO-DLG'
  };
})()
