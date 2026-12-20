/* drive-state.js — 推进到指定状态后停下，用于截图与量尺寸
 * 用 URL 的 hash 指定目标状态：入口.html#pick / #choice / #fb / #ask / #say
 * （不带 hash 默认停在评分反馈）
 */
(async function () {
  var TARGET = (location.hash || '#fb').replace('#', '') || 'fb';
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

  var ANSWER = '审判长，我方认为对方在争抢篮板时从侧后方冲撞，超出了篮球运动应有的合理对抗范围，导致我失去平衡落地受伤。我方提交了诊断证明、医疗费票据和同学证言，足以证明损害与因果关系，请求法庭支持赔偿请求。';

  var st = 'idle', picks = 0;
  /* evres = 举证选完后的评估卡；evask = 紧接着"说明证明目的"的发言卡 */
  var want = (TARGET === 'evres') ? 'fb' : (TARGET === 'evask' ? 'ask' : TARGET);
  var needPick = (TARGET === 'evres' || TARGET === 'evask');
  for (var i = 0; i < 160; i++) {
    st = $('dlg').getAttribute('data-s');
    if (st === want && !(needPick && picks === 0)) break;

    if (st === 'choice') {
      click(document.querySelector('#dlg-opts .opt')); await wait(120);
      click($('btn-cont')); await wait(600);
      continue;
    }
    if (st === 'pick') {
      if (TARGET === 'pick') break;
      var evs = document.querySelectorAll('#ev-grid .ev-card');
      for (var k = 0; k < Math.min(2, evs.length); k++) { click(evs[k]); await wait(80); }
      click($('btn-ev-submit')); picks++;
      await wait(600);
      continue;
    }
    if (st === 'fb') { click($('btn-cont')); await wait(600); continue; }
    if (st === 'ask') {
      /* evask 要停在"举证之后"的那一张，之前所有发言卡都要正常作答 */
      if (TARGET === 'ask' || (TARGET === 'evask' && picks > 0)) break;
      var ta = $('utterance');
      ta.value = ANSWER;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(150);
      click($('btn-submit'));
      await wait(900);
      continue;
    }
    var skip = $('btn-skip');
    if (skip && !skip.hidden) click(skip);
    else { var c = $('btn-cont'); if (c && !c.hidden) click(c); }
    await wait(360);
  }

  function r(sel) {
    var el = typeof sel === 'string' ? document.querySelector(sel) : sel;
    if (!el || el.hidden) return null;
    var b = el.getBoundingClientRect();
    return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
  }
  var cards = document.querySelectorAll('#ev-grid .ev-card');
  return {
    want: TARGET,
    state: $('dlg').getAttribute('data-s'),
    picks: picks,
    dlg: r('#dlg'),
    evGrid: r('#ev-grid'),
    evCards: cards.length,
    evCount: ($('ev-count') || {}).textContent,
    evSubmit: $('btn-ev-submit') ? { txt: $('btn-ev-submit').textContent, off: $('btn-ev-submit').disabled } : null,
    cont: r('#btn-cont'),
    contTxt: $('btn-cont').textContent,
    contHidden: $('btn-cont').hidden,
    hint: $('dlg-hint').textContent,
    say: ($('dlg-say').textContent || '').slice(0, 50),
    picked: ($('dlg-picked') || {}).textContent,
    /* 布局量尺：上方内容区 / 下方输入区各自占多少 */
    box: {
      say: r('#dlg-say'),
      inner: r('#assist-panel'),
      inputrow: r('#dlg-input'),
      mic: r('#btn-mic'),
      field: r('#utterance'),
      submit: r('#btn-submit'),
      foot: r('.dfoot'),
      viewport: window.innerHeight
    }
  };
})()
