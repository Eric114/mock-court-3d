(async function () {
  var log = [];
  log.push('COURT_CLIPS 存在: ' + !!window.COURT_CLIPS);
  log.push('CourtClips.supported: ' + (window.CourtClips && window.CourtClips.supported()));
  log.push('索引条数: ' + (window.CourtClips ? window.CourtClips.count() : 0));

  /* 取一条真实台词：书记员的开场词 */
  var who = '书记员';
  var text = '请旁听人员保持安静、关闭通讯工具。全体起立，请审判长、审判员入庭。';
  var hit = window.CourtClips && window.CourtClips.play(text, who, null);
  log.push('书记员开场词命中: ' + hit);

  /* 未收录的文本必须回落 */
  var miss = window.CourtClips && window.CourtClips.play('这是一句没有预录的自由文本', who, null);
  log.push('未收录文本命中(应为 false): ' + miss);

  /* 实际测一次加载：拿到 mp3 的时长 */
  var file = window.COURT_CLIPS.index[who + '\u0001' + text];
  var dur = await new Promise(function (res) {
    if (!file) return res(-1);
    var a = new Audio('assets/audio/' + file);
    a.addEventListener('loadedmetadata', function () { res(a.duration); });
    a.addEventListener('error', function () { res(-2); });
    setTimeout(function () { res(-3); }, 6000);
  });
  log.push('文件 ' + file + ' 时长: ' + dur + 's');

  window.CourtClips.stop();
  return log;
})()
