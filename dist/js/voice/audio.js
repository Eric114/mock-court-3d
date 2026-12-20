/* ============================================================
   audio.js — 程序化音效与环境音
   ------------------------------------------------------------
   不加载任何外部音频文件：法槌、回合提示音、阶段切换音
   全部用 Web Audio API 实时合成。

   注意：这里**不提供持续播放的环境底噪**。曾经铺过一层低通粉噪
   模拟"法庭的空间感"，实际听感是空旷的电流声——只要没人说话就一直响，
   课堂上很干扰。现在只在需要提示的时刻发出短促音效。
   浏览器要求用户手势后才能播放，所以 init() 在用户第一次
   点击时调用（开始 / 进入法庭），之前所有调用静默返回。
   ============================================================ */

window.CourtAudio = (function () {

  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null;
  var master = null;
  var noiseBuf = null;
  var on = true;              // 音效总开关
  var ambientWanted = false;  // 仅用于兼容旧调用，恒为 false
  var ducking = false;
  var resumeBound = false;

  function ensure() {
    if (ctx) { resume(); return ctx; }
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      master.connect(ctx.destination);
    } catch (e) {
      ctx = null;
      return null;
    }
    bindResume();
    return ctx;
  }

  /* 有些浏览器（尤其是从 file:// 打开、或页面内是脚本触发的点击）
     建出来的 AudioContext 会停在 suspended，此时所有音效都是哑的。
     这里持续在用户手势上重试 resume，直到 state 变成 running。 */
  function resume() {
    if (!ctx || ctx.state !== 'suspended') return;
    try {
      var p = ctx.resume();
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }

  function bindResume() {
    if (resumeBound) return;
    resumeBound = true;
    var kick = function () {
      if (!ctx) return;
      resume();
      if (ctx.state === 'running') {
        document.removeEventListener('pointerdown', kick, true);
        document.removeEventListener('keydown', kick, true);
        document.removeEventListener('click', kick, true);
      }
    };
    document.addEventListener('pointerdown', kick, true);
    document.addEventListener('keydown', kick, true);
    document.addEventListener('click', kick, true);
  }

  function init() { return !!ensure(); }

  /* 噪声源：低通后接近粉噪声，用来铺环境底噪与法槌的木质冲击 */
  function noise() {
    if (noiseBuf) return noiseBuf;
    var len = Math.floor(ctx.sampleRate * 2);
    var b = ctx.createBuffer(1, len, ctx.sampleRate);
    var d = b.getChannelData(0);
    var last = 0;
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      d[i] = last * 3.2;
    }
    noiseBuf = b;
    return b;
  }

  function tone(freq, dur, delay, vol, type) {
    var t = ctx.currentTime + (delay || 0);
    var o = ctx.createOscillator();
    o.type = type || 'sine';
    o.frequency.setValueAtTime(freq, t);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol || 0.07, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(master);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  /* ---------------- 环境音（已关闭） ----------------
     保留同名接口，避免调用方报错：任何"开启底噪"的请求都直接忽略。
     法庭的安静本身就是氛围，不需要用噪声去填。 */
  function ambience() { ambientWanted = false; }
  function fadeAmbience() { }
  function duck() { ducking = false; }
  function stopAmbience() { ambientWanted = false; }

  /* ---------------- 法槌 ---------------- */
  function gavelHit() {
    var t = ctx.currentTime;

    var src = ctx.createBufferSource();
    src.buffer = noise();
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1700;
    bp.Q.value = 1.1;
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.45, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
    src.connect(bp);
    bp.connect(g);
    g.connect(master);
    src.start(t);
    src.stop(t + 0.18);

    var o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(170, t);
    o.frequency.exponentialRampToValueAtTime(68, t + 0.13);
    var og = ctx.createGain();
    og.gain.setValueAtTime(0.30, t);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    o.connect(og);
    og.connect(master);
    o.start(t);
    o.stop(t + 0.22);
  }

  function gavel(n) {
    if (!on) return;
    if (!ensure()) return;
    var times = Math.max(1, Math.min(3, n || 1));
    for (var i = 0; i < times; i++) {
      (function (k) { setTimeout(gavelHit, k * 240); })(i);
    }
  }

  /* ---------------- 提示音 ---------------- */
  /* turn 轮到你 / stage 环节切换 / ok 提交成功 / warn 注意 */
  function chime(kind) {
    if (!on) return;
    if (!ensure()) return;
    if (kind === 'turn') {
      tone(587, 0.16, 0, 0.07);
      tone(880, 0.22, 0.10, 0.06);
    } else if (kind === 'stage') {
      tone(440, 0.14, 0, 0.05, 'triangle');
      tone(554, 0.20, 0.09, 0.045, 'triangle');
    } else if (kind === 'ok') {
      tone(784, 0.12, 0, 0.06);
      tone(1046, 0.18, 0.08, 0.05);
    } else if (kind === 'warn') {
      tone(330, 0.18, 0, 0.06, 'square');
    }
  }

  function blip() {
    if (!on) return;
    if (!ensure()) return;
    tone(880, 0.06, 0, 0.035, 'triangle');
  }

  /* ---------------- 开关 ---------------- */
  function setEnabled(v) {
    on = !!v;
    if (!on) {
      if (ctx) { try { ctx.suspend(); } catch (e) {} }
    } else {
      if (ctx) resume();
    }
    return on;
  }

  function enabled() { return on; }

  /* 供自检 / 排查用：确认 AudioContext 真的在跑、环境音轨真的建起来了 */
  function stats() {
    return {
      supported: !!AC,
      ctx: ctx ? ctx.state : 'none',
      enabled: on,
      master: master ? +master.gain.value.toFixed(2) : null
    };
  }

  return {
    init: init,
    setEnabled: setEnabled,
    enabled: enabled,
    ambience: ambience,
    stopAmbience: stopAmbience,
    duck: duck,
    gavel: gavel,
    chime: chime,
    blip: blip,
    stats: stats
  };
})();
