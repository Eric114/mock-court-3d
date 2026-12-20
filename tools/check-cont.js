/* check-cont.js — 验证"点继续 → 原语音立即停 → 下一环节接替"
   路径：走到第一张发言卡 → 提交 → say 态念收束句 → 立刻点「继续」
   断言：stopSpeak 被调用、waitSpoken 立刻放行、状态推进到下一句
*/
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  click($('btn-start')); await wait(320);
  click(document.querySelector('.case-card')); await wait(140);
  click($('btn-case-next')); await wait(320);
  click(document.querySelector('#role-grid .role-card')); await wait(140);
  click($('btn-role-next')); await wait(320);
  click($('btn-enter-court')); await wait(560);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(900);
  if (!window.CourtASR.ttsEnabled()) click($('btn-sound'));   /* 旁白开着才有语音要停 */

  var stopCalls = 0;
  var origStop = window.CourtASR.stopSpeak;
  window.CourtASR.stopSpeak = function () { stopCalls++; return origStop.apply(this, arguments); };

  /* 推进到第一张发言卡 */
  for (var i = 0; i < 80; i++) {
    var st = $('dlg').getAttribute('data-s');
    if (st === 'ask') break;
    if (st === 'choice') { click(document.querySelector('#dlg-opts .opt')); await wait(100); click($('btn-cont')); await wait(500); continue; }
    var skip = $('btn-skip');
    if (skip && !skip.hidden) click(skip); else { var c = $('btn-cont'); if (c && !c.hidden) click(c); }
    await wait(300);
  }

  var ta = $('utterance');
  ta.value = '审判长，我方认为对方从侧后方冲撞，超出合理对抗范围，请求判令赔偿医疗费一万二千三百六十元。';
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  await wait(120);
  click($('btn-submit'));

  /* 提交后应立即进入 say 态并开始念收束句 */
  await wait(900);
  var stateAfterSubmit = $('dlg').getAttribute('data-s');
  var tailShown = !!$('dlg-say').querySelector('.say-tail');
  var stopBefore = stopCalls;

  /* 语音还在念的时候点「继续」 */
  click($('btn-cont'));
  await wait(600);

  return {
    stateAfterSubmit: stateAfterSubmit,
    tailShown: tailShown,
    stopBeforeClick: stopBefore,
    stopAfterClick: stopCalls,
    stoppedOnContinue: stopCalls > stopBefore,
    stateAfterContinue: $('dlg').getAttribute('data-s'),
    advanced: $('dlg').getAttribute('data-s') !== 'say',
    errs: (window.__errs || []).slice(0, 8)
  };
})()
