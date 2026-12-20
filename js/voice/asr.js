/* ============================================================
   asr.js — 语音识别与旁白朗读
   ------------------------------------------------------------
   语音识别基于浏览器 Web Speech API（Chrome / Edge 支持较好）。
   不支持或授权失败时返回 false，界面自动降级为键盘输入，
   评分规则完全一致。
   ============================================================ */

window.CourtASR = (function () {

  var SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  var rec = null;
  var listening = false;
  var finalText = '';
  var interimText = '';
  var silenceTimer = null;
  var handlers = { partial: null, final: null, error: null, state: null };
  var ttsOn = false;
  var zhVoice = null;

  function supported() { return !!SR; }

  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var list = window.speechSynthesis.getVoices() || [];
    for (var i = 0; i < list.length; i++) {
      var v = list[i];
      if (/zh[-_]CN|zh[-_]Hans|Chinese|中文|普通话/i.test(v.lang + ' ' + v.name)) { zhVoice = v; return; }
    }
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    window.speechSynthesis.onvoiceschanged = pickVoice;
  }

  function emitState() {
    if (typeof handlers.state === 'function') handlers.state(listening);
  }

  function build() {
    rec = new SR();
    rec.lang = 'zh-CN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;

    rec.onstart = function () {
      listening = true;
      emitState();
    };

    rec.onresult = function (e) {
      interimText = '';
      for (var i = e.resultIndex; i < e.results.length; i++) {
        var r = e.results[i];
        if (r.isFinal) finalText += r[0].transcript;
        else interimText += r[0].transcript;
      }
      if (typeof handlers.partial === 'function') {
        handlers.partial((finalText + interimText).trim(), interimText.length > 0);
      }
      resetSilence();
    };

    rec.onerror = function (e) {
      var msg = '语音识别出错';
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') msg = '麦克风权限被拒绝，已切换为键盘输入';
      else if (e.error === 'no-speech') msg = '没有听到声音，请再试一次';
      else if (e.error === 'network') msg = '语音服务网络异常，请改用键盘输入';
      else if (e.error === 'audio-capture') msg = '未检测到麦克风设备';
      listening = false;
      emitState();
      if (typeof handlers.error === 'function') handlers.error(msg, e.error);
    };

    rec.onend = function () {
      listening = false;
      emitState();
      if (typeof handlers.final === 'function') {
        handlers.final((finalText + interimText).trim());
      }
    };
  }

  function resetSilence() {
    clearTimeout(silenceTimer);
    silenceTimer = setTimeout(function () {
      if (listening) stop();
    }, 6000);
  }

  function start() {
    if (!supported()) {
      if (typeof handlers.error === 'function') handlers.error('当前浏览器不支持语音识别，请使用键盘输入', 'unsupported');
      return false;
    }
    if (listening) return true;
    finalText = '';
    interimText = '';
    if (!rec) build();
    try {
      rec.start();
      resetSilence();
      return true;
    } catch (e) {
      /* 已启动时重复 start 会抛错，忽略 */
      return false;
    }
  }

  function stop() {
    clearTimeout(silenceTimer);
    if (!rec || !listening) return;
    try { rec.stop(); } catch (e) { /* ignore */ }
  }

  function abort() {
    clearTimeout(silenceTimer);
    finalText = '';
    interimText = '';
    if (rec) { try { rec.abort(); } catch (e) { /* ignore */ } }
    listening = false;
    emitState();
  }

  function current() {
    return (finalText + interimText).trim();
  }

  function setHandlers(h) {
    handlers = h || {};
  }

  /* ---------------- 旁白朗读 ---------------- */
  /* speak(text, onEnd, who)：who 决定语气档案（法官低沉、书记员清脆……），
     具体断句与停顿交给 prosody.js，这里只负责开关判断与降级。 */
  function speak(text, onEnd, who, mood) {
    var end = function () { if (typeof onEnd === 'function') onEnd(); };
    if (!ttsOn || !text) { end(); return; }
    /* 有预录语音包就直接播 mp3：音色是挑选过的，比合成音稳定得多。
       没命中（比如学生点「听一遍示范」的自由文本）再回落到合成音。 */
    if (window.CourtClips && window.CourtClips.supported() &&
        window.CourtClips.play(text, who, end)) return;
    if (window.CourtVoice && window.CourtVoice.supported()) {
      window.CourtVoice.speak(text, who, end, mood);
      return;
    }
    if (!('speechSynthesis' in window)) { end(); return; }
    try {
      window.speechSynthesis.cancel();
      var u = new SpeechSynthesisUtterance(String(text).replace(/[「」""]/g, ''));
      u.lang = 'zh-CN';
      u.rate = Math.min(1.45, 1.05 + text.length / 300);
      u.pitch = 1.0;
      if (zhVoice) u.voice = zhVoice;
      u.onend = end;
      u.onerror = end;
      window.speechSynthesis.speak(u);
    } catch (e) {
      end();
    }
  }

  function stopSpeak() {
    if (window.CourtClips) window.CourtClips.stop();
    if (window.CourtVoice) window.CourtVoice.stop();
    if ('speechSynthesis' in window) { try { window.speechSynthesis.cancel(); } catch (e) {} }
  }

  function toggleTTS() {
    ttsOn = !ttsOn;
    if (!ttsOn) stopSpeak();
    return ttsOn;
  }

  function ttsEnabled() { return ttsOn; }

  return {
    supported: supported,
    start: start,
    stop: stop,
    abort: abort,
    current: current,
    setHandlers: setHandlers,
    isListening: function () { return listening; },
    speak: speak,
    stopSpeak: stopSpeak,
    toggleTTS: toggleTTS,
    ttsEnabled: ttsEnabled
  };
})();
