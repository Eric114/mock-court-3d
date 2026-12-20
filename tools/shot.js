/* shot.js — 最小 CDP 截图工具（无第三方依赖，Node 22 自带 WebSocket）
 * 用法:
 *   node tools/shot.js <url> <out.png> [--w=1600] [--h=900] [--script=file.js] [--wait=800]
 * --script 指定的 JS 会在页面 load 之后、截图之前执行（可在里面点击按钮推进流程）
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const CHROME = 'C:/Users/Administrator/AppData/Local/ms-playwright/chromium-1248/chrome-win64/chrome.exe';
const PORT = 9333 + (parseInt(process.env.SHOT_PORT_OFFSET || '0', 10));

function arg(name, def) {
  const p = process.argv.find(s => s.startsWith('--' + name + '='));
  return p ? p.slice(name.length + 3) : def;
}

const url = process.argv[2];
const out = process.argv[3];
if (!url || !out) { console.error('usage: node tools/shot.js <url> <out.png>'); process.exit(2); }
const W = parseInt(arg('w', '1600'), 10);
const H = parseInt(arg('h', '900'), 10);
const WAIT = parseInt(arg('wait', '900'), 10);
const scriptFile = arg('script', '');
const dsf = parseFloat(arg('dsf', '1'));

const sleep = ms => new Promise(r => setTimeout(r, ms));

(async () => {
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
    '--remote-debugging-port=' + PORT,
    '--window-size=' + W + ',' + H,
    '--force-device-scale-factor=' + dsf,
    '--autoplay-policy=no-user-gesture-required', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--user-data-dir=' + path.join(require('os').tmpdir(), 'shot-profile-' + PORT + '-' + Date.now()),
    'about:blank'
  ], { stdio: 'ignore' });

  let ws, id = 0;
  const pending = new Map();
  try {
    // 等调试端口就绪
    for (let i = 0; i < 60; i++) {
      try {
        const r = await fetch('http://127.0.0.1:' + PORT + '/json/version');
        if (r.ok) break;
      } catch (e) { }
      await sleep(120);
    }
    const t = await (await fetch('http://127.0.0.1:' + PORT + '/json/new?' + encodeURIComponent(url), { method: 'PUT' })).json();
    const wsUrl = t.webSocketDebuggerUrl;

    ws = new WebSocket(wsUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

    ws.onmessage = ev => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    };
    const send = (method, params) => new Promise(res => {
      const mid = ++id;
      pending.set(mid, res);
      ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
    });

    await send('Page.enable');
    await send('Runtime.enable');

    /* 页面加载前注入：用来装错误收集器，任何脚本报错都留痕 */
    const injectFile = arg('inject', '');
    if (injectFile) {
      const code = fs.readFileSync(path.resolve(injectFile), 'utf8');
      await send('Page.addScriptToEvaluateOnNewDocument', { source: code });
    }
    await send('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: dsf, mobile: false });
    await sleep(WAIT);

    if (scriptFile) {
      const code = fs.readFileSync(path.resolve(scriptFile), 'utf8');
      const r = await send('Runtime.evaluate', { expression: code, awaitPromise: true, returnByValue: true });
      const v = r.result && r.result.result;
      if (v && v.value !== undefined) {
        /* 诊断脚本常常要回一大坨结构（资源清单、多组音频样本），
           默认 600 字符会被截断，脚本里可以直接指定 --jsonlen 放宽 */
        const lim = parseInt(arg('jsonlen', '6000'), 10);
        console.log('script ->', JSON.stringify(v.value).slice(0, lim));
      }
      if (r.result && r.result.exceptionDetails) console.log('script ERROR', JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      await sleep(parseInt(arg('after', '700'), 10));
    }

    const shot = await send('Page.captureScreenshot', { format: 'png' });
    if (!shot.result || !shot.result.data) { console.error('截图失败', JSON.stringify(shot).slice(0, 300)); process.exit(1); }
    fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
    console.log('saved', out, fs.statSync(out).size + ' bytes');
  } catch (e) {
    console.error('ERR', e.message);
    process.exitCode = 1;
  } finally {
    try { ws && ws.close(); } catch (e) { }
    chrome.kill();
  }
})();
