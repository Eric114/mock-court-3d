/* build-clips.js — 把配音清单编译成页面可直接加载的索引
 *  读 assets/audio/manifest.json（tts_gen.py 产出）+ scripts/lines-uniq.json
 *  写 assets/audio/clips.js  →  window.COURT_CLIPS
 *
 * 用 .js 而不是 .json 是刻意的：课件以 file:// 方式打开时，
 * fetch/XHR 读本地 json 会被 CORS 拦掉，而 <script src> 不受影响。
 */
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const audioDir = path.join(ROOT, 'assets', 'audio');
const mf = path.join(audioDir, 'manifest.json');

if (!fs.existsSync(mf)) {
  console.error('缺少', mf, '——先跑 python tools/tts_gen.py --mode lines --out assets/audio');
  process.exit(1);
}

const manifest = JSON.parse(fs.readFileSync(mf, 'utf8'));
const uniq = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'lines-uniq.json'), 'utf8'));
const whoOf = {};
uniq.forEach(u => { whoOf[u.id] = u.who; });
/* 学生发言的收束句（T***）不在 lines-uniq 里，单独补一次说话人 */
const closingFile = path.join(ROOT, 'scripts', 'closing-lines.json');
if (fs.existsSync(closingFile)) {
  JSON.parse(fs.readFileSync(closingFile, 'utf8')).forEach(c => { whoOf[c.id] = c.who; });
}

const SEP = '\u0001';
const index = {};
let missing = [], ok = 0;

Object.keys(manifest).forEach(id => {
  const m = manifest[id];
  if (!m || !m.file) return;
  const f = path.join(audioDir, m.file);
  if (!fs.existsSync(f) || fs.statSync(f).size < 2000) { missing.push(id); return; }
  const who = whoOf[id];
  if (!who) { missing.push(id + '(无说话人)'); return; }
  index[who + SEP + String(m.text).trim()] = m.file;
  ok++;
});

const js = '/* 由 tools/build-clips.js 生成，勿手改。' + ok + ' 条预录台词 */\n' +
  'window.COURT_CLIPS = ' + JSON.stringify({ base: 'assets/audio/', index: index }, null, 0) + ';\n';

fs.writeFileSync(path.join(audioDir, 'clips.js'), js, 'utf8');

console.log('clips.js 已生成：' + ok + ' 条索引 · ' + (js.length / 1024).toFixed(1) + 'KB');
if (missing.length) {
  console.log('缺音频 ' + missing.length + ' 条：' + missing.slice(0, 12).join(', ') + (missing.length > 12 ? ' …' : ''));
}
