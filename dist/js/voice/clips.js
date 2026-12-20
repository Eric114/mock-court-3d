/* ============================================================
   clips.js — 预录语音包播放层
   ------------------------------------------------------------
   assets/audio/ 里是按台词切好的 mp3（MiniMax 生成），
   assets/audio/clips.js 是由构建脚本生成的索引：
        window.COURT_CLIPS = { base:'assets/audio/', index:{ "审判长\u0001台词":"L001.mp3" } }

   命中索引就播 mp3，没命中就让调用方回落浏览器合成音。
   之所以用「谁是说话人 + 说了什么」做键：同一句话由不同角色说出来，
   语气和音色都不一样，不能共用一条音轨。
   ============================================================ */
window.CourtClips = (function () {

  var KEY_SEP = '\u0001';
  var cur = null;         /* 正在播的 Audio */
  var curToken = 0;       /* 防止旧音频的 ended 回调误伤新一句 */
  var loaded = {};        /* 预热过的元素，避免每句都新建 */

  function idx() {
    var c = window.COURT_CLIPS;
    return (c && c.index) ? c.index : null;
  }

  function supported() { return !!idx(); }

  function norm(s) {
    return String(s == null ? '' : s).trim();
  }

  function fileFor(text, who) {
    var map = idx();
    if (!map) return null;
    var t = norm(text), w = norm(who);
    return map[w + KEY_SEP + t] || map['*' + KEY_SEP + t] || null;
  }

  function base() {
    var c = window.COURT_CLIPS;
    return (c && c.base) ? c.base : 'assets/audio/';
  }

  /* 播放一句。返回 true 表示"这一句我接管了"，调用方不要再走合成音。 */
  function play(text, who, onEnd) {
    var file = fileFor(text, who);
    if (!file) return false;

    stop();
    var token = ++curToken;
    var done = false;
    var finish = function () {
      if (done) return;
      done = true;
      if (token === curToken && typeof onEnd === 'function') onEnd();
    };

    var a = loaded[file] || new Audio();
    if (!loaded[file]) {
      a.preload = 'auto';
      /* 单文件离线版把 mp3 内联成 data URI，此时不能再拼目录前缀 */
      a.src = /^data:/.test(file) ? file : base() + file;
      loaded[file] = a;
    }
    cur = a;
    a.currentTime = 0;

    a.onended = finish;
    a.onerror = function () { finish(); };   /* 文件缺失/解码失败：当作读完，别把流程卡住 */
    a.onpause = function () { /* 手动停止不算读完 */ };

    var p = a.play();
    if (p && typeof p.catch === 'function') p.catch(function () { finish(); });

    /* 兜底：极端情况下既没有 ended 也没有 error（比如被浏览器挂起），
       按字数估一个上限，到点强制放行，避免庭审卡死在这里。 */
    var est = Math.max(1500, norm(text).length * 190 + 900);
    setTimeout(finish, est + 4000);
    return true;
  }

  function stop() {
    curToken++;
    if (cur) {
      try { cur.onended = null; cur.onerror = null; cur.pause(); } catch (e) { }
      cur = null;
    }
  }

  /* 预热：进入法庭前把常用角色头几条载进来，减少首次播放的等待 */
  function warm(max) {
    var map = idx();
    if (!map) return 0;
    var n = 0, lim = max || 40;
    for (var k in map) {
      if (n >= lim) break;
      var f = map[k];
      if (!loaded[f]) {
        var a = new Audio();
        a.preload = 'auto';
        a.src = base() + f;
        loaded[f] = a;
        n++;
      }
    }
    return n;
  }

  return {
    supported: supported,
    play: play,
    stop: stop,
    warm: warm,
    count: function () { var m = idx(); return m ? Object.keys(m).length : 0; }
  };
})();
