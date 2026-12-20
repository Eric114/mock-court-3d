/* e2e-full.js — 跑完一整场庭审，检查是否顺利抵达学习报告
 * 用 --inject=tools/collect-errors.js 收集脚本错误
 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };
  var log = [];

  /* 用 hash 指定组合，形如 #2-1 表示第 3 案、立场 B */
  var combo = (location.hash || '#0-0').replace('#', '').split('-');
  var CASE_I = parseInt(combo[0], 10) || 0;
  var ROLE_I = parseInt(combo[1], 10) || 0;

  click($('btn-start')); await wait(300);
  /* 关掉旁白：流程靠跳过推进，不等语音 */
  if ($('btn-sound').textContent.indexOf('开') !== -1) click($('btn-sound'));
  var cards = document.querySelectorAll('.case-card');
  click(cards[CASE_I] || cards[0]); await wait(120);
  click($('btn-case-next')); await wait(300);
  var roles = document.querySelectorAll('#role-grid .role-card, #role-grid > *');
  click(roles[ROLE_I] || roles[0]); await wait(120);
  click($('btn-role-next')); await wait(300);
  click($('btn-enter-court')); await wait(500);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(800);

  var answer = '审判长，我方陈述如下：第一，对本案事实没有争议的部分予以确认，有争议的部分以证据为准。'
    + '第二，我方提交的证据包括诊断证明、医疗费票据与在场同学的证言，可以证明损害事实与因果关系。'
    + '第三，依据民法典关于过错责任与自甘风险的规定，对方的行为超出了合理范围，应当承担相应责任。综上，请求法庭支持我方主张。';

  var asks = 0, turns = 0, picks = 0, retries = 0, retried = false, maxIter = 400;
  for (var i = 0; i < maxIter; i++) {
    if (window.CourtUI.state.screen === 'report') break;
    var st = $('dlg') ? $('dlg').getAttribute('data-s') : null;

    if (st === 'ask') {
      var ta = $('utterance');
      ta.value = answer;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(120);
      click($('btn-submit'));
      asks++; turns++;
      await wait(420);
      continue;
    }
    if (st === 'choice') {
      var opt = document.querySelector('#dlg-opts .opt');
      if (opt) { click(opt); await wait(100); }
      click($('btn-cont'));
      await wait(420);
      continue;
    }
    /* 证据袋：点满上限、看计数、再提交。两个按钮的联动也要走一遍 */
    if (st === 'pick') {
      var evs = document.querySelectorAll('#ev-grid .ev-card');
      var max = parseInt((($('ev-count') || {}).textContent || '0 / 2').split('/')[1], 10) || 2;
      for (var k = 0; k < Math.min(max, evs.length); k++) {
        click(evs[k]);
        await wait(90);
      }
      if ($('btn-ev-submit') && !$('btn-ev-submit').disabled) click($('btn-ev-submit'));
      picks++;
      await wait(500);
      continue;
    }
    if (st === 'fb') {
      /* 第一次遇到低分反馈时走一遍「再试一次」，验证重答链路；
         之后一律「继续」，不然会一直在同一句上打转 */
      var rt = $('btn-retry');
      if (rt && !rt.hidden && !retried) { retried = true; retries++; click(rt); await wait(600); continue; }
      click($('btn-cont'));
      await wait(420);
      continue;
    }
    /* 系统台词：偶数轮点「继续」，奇数轮点「跳过这句」，两条推进路径都要走到 */
    var skip = $('btn-skip');
    var c = $('btn-cont');
    if (i % 2 === 0 && c && !c.hidden) { click(c); await wait(220); continue; }
    if (skip && !skip.hidden) { click(skip); await wait(160); continue; }
    if (c && !c.hidden) { click(c); await wait(220); continue; }
    await wait(200);
  }

  return {
    screen: window.CourtUI.state.screen,
    asks: asks,
    picks: picks,
    retries: retries,
    lastState: $('dlg') ? $('dlg').getAttribute('data-s') : null,
    stage: $('stage-name') ? $('stage-name').textContent : '',
    errs: (window.__errs || []).slice(0, 20),
    errCount: (window.__errs || []).length
  };
})()
