/* verify-live.js — 线上地址实测：资源自检 + 查看案情 + 回避小提示 + 示范音频走角色配音
 * 用法：node tools/shot.js "<url>" out.png --script=tools/verify-live.js --wait=3000
 */
(async function () {
  /* 无头环境没有音频设备，play 事件不触发；
     直接包住 play() 记录 src，就能确认「听一遍」到底加载了哪个文件 */
  window.__played = [];
  window.__ssUsed = [];
  var _play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    try { window.__played.push(this.src); } catch (e) { }
    return _play.apply(this, arguments);
  };
  /* 同时盯住系统合成音：只要走过 speechSynthesis，就是「还在用系统音」 */
  if (window.speechSynthesis) {
    var _ss = window.speechSynthesis.speak.bind(window.speechSynthesis);
    window.speechSynthesis.speak = function (u) {
      try { window.__ssUsed.push(String(u && u.text || '').slice(0, 40)); } catch (e) { }
      return _ss(u);
    };
  }

  var $ = function (id) { return document.getElementById(id); };
  var wait = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };
  var click = function (el) { if (el) el.click(); };

  var R = {};
  R.assets = {
    CourtData: !!window.CourtData,
    CourtUI: !!window.CourtUI,
    THREE: !!window.THREE,
    bg: (getComputedStyle(document.documentElement).getPropertyValue('--bg') || '').trim(),
    sheets: document.styleSheets.length,
    /* 索引挂在 window.COURT_CLIPS 下（不是 CourtClips） */
    clips: (window.COURT_CLIPS && COURT_CLIPS.index) ? Object.keys(COURT_CLIPS.index).length : 0,
    clipsBase: (window.COURT_CLIPS && COURT_CLIPS.base) || '',
    demos: (window.CourtData && CourtData.hintDemos) ? Object.keys(CourtData.hintDemos).length : 0,
    missingMask: !!document.getElementById('missing-assets')
  };

  /* ---- 进法庭：案 1 · 立场 A ---- */
  click($('btn-start')); await wait(400);
  if ($('btn-sound') && $('btn-sound').textContent.indexOf('开') !== -1) click($('btn-sound'));
  var cards = document.querySelectorAll('.case-card');
  click(cards[0]); await wait(150);
  click($('btn-case-next')); await wait(400);
  var roles = document.querySelectorAll('#role-grid .role-card, #role-grid > *');
  click(roles[0]); await wait(150);
  click($('btn-role-next')); await wait(400);
  click($('btn-enter-court')); await wait(700);
  if ($('intro') && !$('intro').hidden) click($('btn-intro-go'));
  await wait(900);

  /* ---- 查看案情（开案即用）---- */
  var cf = $('btn-casefile');
  R.casefileBtn = cf ? {
    exists: true,
    pointerEvents: getComputedStyle(cf).pointerEvents,
    hitIsBtn: (function () {
      var b = cf.getBoundingClientRect();
      var el = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      return el === cf || (el && cf.contains(el));
    })(),
    text: cf.textContent.trim()
  } : { exists: false };
  if (cf) {
    click(cf); await wait(250);
    R.casefile = {
      open: !$('modal-law').hidden,
      title: $('law-modal-title').textContent,
      len: $('law-modal-body').textContent.trim().length,
      hasRoleBlock: $('law-modal-body').innerHTML.indexOf('你扮演') !== -1
    };
    click($('btn-law-close')); await wait(200);
    R.casefileClosed = $('modal-law').hidden;
  }

  /* ---- 主循环：抓回避小提示 + 提示3 示范音频 ---- */
  var answer = '审判长，我方陈述如下：第一，对本案事实没有争议的部分予以确认，有争议的部分以证据为准。'
    + '第二，我方提交的证据包括诊断证明、医疗费票据与在场同学的证言，可以证明损害事实与因果关系。'
    + '第三，依据民法典关于过错责任与自甘风险的规定，对方的行为超出了合理范围，应当承担相应责任。综上，请求法庭支持我方主张。';

  var asks = 0, guideChecked = false, audioChecked = false, midCasefileChecked = false;

  for (var i = 0; i < 400; i++) {
    if (window.CourtUI.state.screen === 'report') break;
    var st = $('dlg') ? $('dlg').getAttribute('data-s') : null;

    /* 中途再开一次「查看案情」，证明不是只有开头能用 */
    if (!midCasefileChecked && asks >= 3 && window.CourtUI.state.screen === 'court') {
      midCasefileChecked = true;
      click($('btn-casefile')); await wait(220);
      R.casefileMid = { open: !$('modal-law').hidden, title: $('law-modal-title').textContent };
      click($('btn-law-close')); await wait(180);
    }

    if (st === 'choice') {
      var gb = $('btn-guide');
      if (gb && !guideChecked) {
        guideChecked = true;
        R.guideBtn = { text: gb.textContent.trim().replace(/\s+/g, ' '), prompt: ($('dlg-prompt') || {}).textContent || '' };
        click(gb); await wait(250);
        R.guide = {
          open: !$('modal-law').hidden,
          title: $('law-modal-title').textContent,
          len: $('law-modal-body').textContent.trim().length,
          items: $('law-modal-body').querySelectorAll('li').length
        };
        click($('btn-law-close')); await wait(200);
        R.guideClosed = $('modal-law').hidden;
        R.guideStateKept = $('dlg').getAttribute('data-s');
      }
      var opt = document.querySelector('#dlg-opts .opt');
      if (opt) { click(opt); await wait(120); }
      click($('btn-cont')); await wait(400);
      continue;
    }

    /* 提示3 的「听一遍」：需要 ttsOn 打开，否则 speak() 直接 return。
       按「环节 + 示范句」去重，整场庭审抓多组样本，避免只验证到第一处 */
    var sp = document.querySelector('#assist-panel [data-act="speak"]');
    if (sp) {
      /* 面板里有两个 .assist-quote：前一个是「句式」（本来就带 …… 占位），
         必须按标签文字定位到「听一句示范」那一块，否则会误判成占位符没填 */
      var demoText = (function () {
        var blocks = document.querySelectorAll('#assist-panel .assist-block');
        for (var bi = 0; bi < blocks.length; bi++) {
          var lab = blocks[bi].querySelector('.assist-label');
          if (lab && lab.textContent.indexOf('示范') !== -1) {
            var q2 = blocks[bi].querySelector('.assist-quote');
            return q2 ? q2.textContent.replace(/^\s*示范[:：]?/, '').trim().replace(/\s+/g, ' ') : '';
          }
        }
        return '';
      })();
      var key = (($('stage-name') || {}).textContent || '') + '|' + demoText.slice(0, 40);
      R.samples = R.samples || [];
      if (R.samples.length < 5 && !R.samples.some(function (s) { return s.key === key; })) {
        if (window.CourtASR && !window.CourtASR.ttsEnabled()) window.CourtASR.toggleTTS();
        var personName = (function () {
          var c = window.CourtUI.state.caseObj, r = window.CourtUI.state.role;
          return c && c.parties && c.parties[r] ? c.parties[r].name : '';
        })();
        window.__played.length = 0;
        window.__ssUsed.length = 0;
        click(sp); await wait(1100);
        R.samples.push({
          key: key,
          stage: (($('stage-name') || {}).textContent || ''),
          personName: personName,
          demo: demoText.slice(0, 60),
          demoLen: demoText.length,
          placeholder: /…|\.\.\.|×|某某/.test(demoText),
          played: window.__played.slice(),
          ss: window.__ssUsed.slice()
        });
        R.ttsOnAfter = window.CourtASR ? window.CourtASR.ttsEnabled() : null;
        await wait(200);
      }
    }

    if (st === 'ask') {
      var ta = $('utterance');
      ta.value = answer;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(120);
      click($('btn-submit'));
      asks++;
      await wait(400);
      continue;
    }
    if (st === 'pick') {
      var evs = document.querySelectorAll('#ev-grid .ev-card');
      for (var k = 0; k < Math.min(2, evs.length); k++) { click(evs[k]); await wait(90); }
      if ($('btn-ev-submit') && !$('btn-ev-submit').disabled) click($('btn-ev-submit'));
      await wait(450);
      continue;
    }
    if (st === 'fb') {
      click($('btn-cont')); await wait(400);
      continue;
    }
    var skip = $('btn-skip'), c = $('btn-cont');
    if (skip && !skip.hidden) { click(skip); await wait(160); continue; }
    if (c && !c.hidden) { click(c); await wait(220); continue; }
    await wait(180);
  }

  R.final = {
    screen: window.CourtUI.state.screen,
    asks: asks,
    stage: $('stage-name') ? $('stage-name').textContent : '',
    errs: (window.__errs || []).slice(0, 8)
  };
  return R;
})()
