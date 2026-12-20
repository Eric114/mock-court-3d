/* build-single-file.js — 生成「一个文件就能发」的离线版课件
 *
 * 用法：node tools/build-single-file.js
 * 输出：稿本/分享包/模拟法庭3D互动课件_单文件版.html
 *
 * 主 html 依赖 4 个 CSS、15 个 JS 和 218 条 mp3，全部是相对路径。
 * 只把 html 发给别人时这些资源全部 404，页面就只剩文字。
 * 这里把 CSS / JS 内联进 <style> / <script>，把每条 mp3 编成 data URI
 * 写进语音索引，得到一个不依赖任何目录结构的 HTML。
 *
 * 注意：内联会去掉 script 的 src，但保持原来的加载顺序；
 * 资源自检脚本也会一起内联，资源齐全时不会显示。
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
const ENTRY = fs.existsSync(path.join(ROOT, 'index.html'))
  ? 'index.html' : '模拟法庭3D互动课件.html';
const OUT_DIR = path.join(ROOT, '稿本', '分享包');
const OUT = path.join(OUT_DIR, '模拟法庭3D互动课件_单文件版.html');

let html = fs.readFileSync(path.join(ROOT, ENTRY), 'utf8');
let nCss = 0, nJs = 0;

/* ---- CSS → <style> ---- */
html = html.replace(/<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>/g, function (m, href) {
  const code = fs.readFileSync(path.join(ROOT, href), 'utf8');
  nCss++;
  return '<style data-inlined="' + href + '">\n' + code + '\n</style>';
});

/* ---- 语音索引：文件名 → data URI ---- */
const sandbox = { window: {} };
vm.runInNewContext(
  fs.readFileSync(path.join(ROOT, 'assets', 'audio', 'clips.js'), 'utf8'), sandbox);
const srcIndex = sandbox.window.COURT_CLIPS.index;
const b64 = {};
let bytes = 0;
Object.keys(srcIndex).forEach(function (k) {
  const f = srcIndex[k];
  if (!b64[f]) {
    const buf = fs.readFileSync(path.join(ROOT, 'assets', 'audio', f));
    bytes += buf.length;
    b64[f] = 'data:audio/mpeg;base64,' + buf.toString('base64');
  }
});
const dataIndex = {};
Object.keys(srcIndex).forEach(function (k) { dataIndex[k] = b64[srcIndex[k]]; });
const audioScript = '<script data-inlined="assets/audio/clips.js">\n' +
  'window.COURT_CLIPS = ' + JSON.stringify({ base: '', index: dataIndex }) + ';\n</script>';

/* ---- 普通 JS → <script> ---- */
html = html.replace(/<script\s+src="([^"]+)"\s*><\/script>/g, function (m, src) {
  if (src === 'assets/audio/clips.js') return audioScript;
  const code = fs.readFileSync(path.join(ROOT, src), 'utf8')
    .replace(/<\/script/gi, '<\\/script');
  nJs++;
  return '<script data-inlined="' + src + '">\n' + code + '\n</script>';
});

/* ---- 兜底检查：不能留下任何相对资源引用 ---- */
const leftovers = (html.match(/(?:src|href)="(?!data:|#|https?:)([^"]+)"/g) || [])
  .filter(s => !/data-inlined/.test(s));
if (leftovers.length) {
  console.error('仍有未内联的外部引用：', leftovers.slice(0, 10));
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, html, 'utf8');
console.log('已生成', path.relative(ROOT, OUT));
console.log('  内联 CSS ' + nCss + ' 个 / JS ' + nJs + ' 个 / 音频 ' +
  Object.keys(dataIndex).length + ' 条（' + (bytes / 1048576).toFixed(1) + ' MB）');
console.log('  单文件体积 ' + (fs.statSync(OUT).size / 1048576).toFixed(1) + ' MB');
