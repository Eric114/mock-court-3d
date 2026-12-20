#!/usr/bin/env node
/* run-e2e.js — 逐组合跑 6 案 × 2 立场，汇总结果 */
const { execFileSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
/* 入口文件曾被改名，两个名字都兼容，避免回归脚本静默跑在 chrome-error 页上 */
const ENTRY = fs.existsSync(path.join(ROOT, 'index.html'))
  ? 'index.html' : '模拟法庭3D互动课件.html';
const url = 'file:///' + path.join(ROOT, ENTRY).replace(/\\/g, '/');

let pass = 0, fail = 0;
for (let c = 0; c < 6; c++) {
  for (let r = 0; r < 2; r++) {
    const hash = '#' + c + '-' + r;
    let out = '';
    try {
      out = execFileSync(process.execPath, [
        path.join(__dirname, 'shot.js'),
        url + hash, path.join(ROOT, '.tmp_e2e_' + c + r + '.png'),
        '--w=1600', '--h=900',
        '--inject=' + path.join(__dirname, 'collect-errors.js'),
        '--script=' + path.join(__dirname, 'e2e-full.js'),
        '--wait=1100', '--after=500'
      ], { encoding: 'utf8', timeout: 180000 });
    } catch (e) { out = String(e.stdout || '') + String(e.message || ''); }
    const m = out.match(/script -> (\{.*?\})\n/s);
    let res = null;
    try { res = m ? JSON.parse(m[1]) : null; } catch (e) { }
    const ok = res && res.screen === 'report' && !res.errCount;
    if (ok) pass++; else fail++;
    console.log(
      (ok ? 'PASS' : 'FAIL') + '  案' + (c + 1) + ' 立场' + (r === 0 ? 'A' : 'B') +
      '  ' + (res ? ('发言 ' + res.asks + ' 次 · 末态 ' + res.lastState + ' · 错误 ' + res.errCount) : '无输出') +
      (res && res.errs && res.errs.length ? '\n        ' + res.errs.join('\n        ') : '')
    );
  }
}
console.log('\n合计 ' + (pass + fail) + ' 组 · 通过 ' + pass + ' · 失败 ' + fail);
process.exit(fail ? 1 : 0);
