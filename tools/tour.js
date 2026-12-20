/* tour.js — 单步截图驱动：按 hash 指定「第几案-第几立场:停在哪一屏」推进，停在目标屏供 shot.js 截图
 * 用法：node tools/shot.js "<入口>#7-0:assist" docs/shots/06-assist.png --script=tools/tour.js --wait=700 --after=500
 * 目标屏：home | cases | role | brief | court | casefile | ask | assist | pick | fb | report
 *   第 0 段为案例序号（与选案页顺序一致），第 1 段为立场序号 0=原告/控方 1=被告/辩方
 *   不写 hash 段时按 0-0:home 处理；仅 home / cases 不需要进法庭
 */
(async function () {
  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };
  var dlgState = function () { return $('dlg') ? $('dlg').getAttribute('data-s') : null; };
  var screen = function () { return (window.CourtUI && window.CourtUI.state.screen) || ''; };

  var h = (location.hash || '').replace(/^#/, '');
  var seg = h.split(':');
  var target = seg[1] || 'home';
  var combo = (seg[0] || '0-0').split('-');
  var CI = parseInt(combo[0], 10) || 0;
  var RI = parseInt(combo[1], 10) || 0;

  var out = { target: target, caseIdx: CI, roleIdx: RI };

  if (target === 'home') return out;

  click($('btn-start')); await wait(600);

  if (target === 'cases') {
    var sc = document.querySelector('#screen-cases .scroll');
    if (sc) sc.scrollTop = 0;
    window.scrollTo(0, 0);
    out.cards = document.querySelectorAll('.case-card').length;
    return out;
  }

  /* 关旁白，流程不靠语音推进 */
  if ($('btn-sound') && $('btn-sound').textContent.indexOf('开') !== -1) click($('btn-sound'));

  var cards = document.querySelectorAll('.case-card');
  var card = cards[CI] || cards[0];
  card.scrollIntoView({ block: 'center' }); await wait(300);
  click(card); await wait(250);
  out.caseId = card.getAttribute('data-id');
  click($('btn-case-next')); await wait(600);

  if (target === 'role') {
    out.roles = document.querySelectorAll('#role-grid .role-card, #role-grid > *').length;
    return out;
  }

  var roles = document.querySelectorAll('#role-grid .role-card, #role-grid > *');
  var role = roles[RI] || roles[0];
  role.scrollIntoView({ block: 'center' }); await wait(250);
  click(role); await wait(250);
  click($('btn-role-next')); await wait(600);

  if (target === 'brief') {
    var sb = document.querySelector('#screen-briefing .scroll');
    if (sb) sb.scrollTop = 0;
    return out;
  }

  click($('btn-enter-court')); await wait(1000);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(2600);

  if (target === 'court') return out;

  if (target === 'casefile') {
    click($('btn-casefile')); await wait(700);
    return out;
  }

  /* 走流程时用来提交的完整发言（与 e2e-full.js 同一段） */
  var longAnswer = '审判长，我方陈述如下：第一，对本案事实没有争议的部分予以确认，有争议的部分以证据为准。'
    + '第二，我方提交的证据包括诊断证明、医疗费票据与在场同学的证言，可以证明损害事实与因果关系。'
    + '第三，依据民法典关于过错责任的规定，对方的行为超出了合理范围，应当承担相应责任。综上，请求法庭支持我方主张。';
  /* 故意很短，用来触发「再试一次」的低分反馈卡 */
  var shortAnswer = '没有意见。';

  var answer = (target === 'fb') ? shortAnswer : longAnswer;
  var picked = false, retried = false;

  for (var i = 0; i < 500; i++) {
    if (screen() === 'report') break;
    var st = dlgState();

    if (st === 'ask') {
      if (target === 'ask' || target === 'assist') {
        if (target === 'assist') {
          /* 非挑战难度下要点面板在轮到你时已自动展开，这里只勾一个要点；
             只有面板被收起时才需要点按钮展开 */
          if ($('assist-panel').hidden) { click($('btn-assist')); await wait(600); }
          var pt = document.querySelector('#assist-panel [data-point]');
          if (pt) { click(pt); await wait(300); }
        }
        out.dlg = st;
        return out;
      }
      var ta = $('utterance');
      ta.value = answer;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(150);
      click($('btn-submit'));
      await wait(500);
      continue;
    }

    if (st === 'choice') {
      var opt = document.querySelector('#dlg-opts .opt');
      if (opt) { click(opt); await wait(120); }
      click($('btn-cont'));
      await wait(450);
      continue;
    }

    if (st === 'pick') {
      if (target === 'pick') {
        var evs = document.querySelectorAll('#ev-grid .ev-card');
        var max = parseInt((($('ev-count') || {}).textContent || '0 / 2').split('/')[1], 10) || 2;
        for (var k = 0; k < Math.min(max, evs.length); k++) { click(evs[k]); await wait(160); }
        out.dlg = st;
        out.picked = (($('ev-count') || {}).textContent || '').trim();
        return out;
      }
      var list = document.querySelectorAll('#ev-grid .ev-card');
      var lim = parseInt((($('ev-count') || {}).textContent || '0 / 2').split('/')[1], 10) || 2;
      for (var j = 0; j < Math.min(lim, list.length); j++) { click(list[j]); await wait(100); }
      if ($('btn-ev-submit') && !$('btn-ev-submit').disabled) click($('btn-ev-submit'));
      await wait(550);
      continue;
    }

    if (st === 'fb') {
      if (target === 'fb' && $('btn-retry') && !$('btn-retry').hidden) { out.dlg = st; return out; }
      if ($('btn-retry') && !$('btn-retry').hidden && !retried && target !== 'fb') {
        retried = true; click($('btn-retry')); await wait(650); continue;
      }
      click($('btn-cont')); await wait(450);
      continue;
    }

    var skip = $('btn-skip');
    var c = $('btn-cont');
    if (i % 2 === 0 && c && !c.hidden) { click(c); await wait(240); continue; }
    if (skip && !skip.hidden) { click(skip); await wait(180); continue; }
    if (c && !c.hidden) { click(c); await wait(240); continue; }
    await wait(200);
  }

  out.screen = screen();
  out.dlg = dlgState();
  if (target === 'report') await wait(1200);
  return out;
})();
