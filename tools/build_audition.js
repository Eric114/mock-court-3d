/* build_audition.js — 生成《语音试听》页面
   读 scripts/voice-cast.json + 稿本/samples/*.mp3 → 稿本/语音试听.html
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const castFile = path.join(ROOT, 'scripts', 'voice-cast.json');
const sampleDir = path.join(ROOT, '稿本', 'samples');
const outFile = path.join(ROOT, '稿本', '语音试听.html');

const cast = JSON.parse(fs.readFileSync(castFile, 'utf8'));
const acFile = path.join(ROOT, 'scripts', 'acoustics.json');
const ac = fs.existsSync(acFile) ? JSON.parse(fs.readFileSync(acFile, 'utf8')) : {};

function exists(k) {
  const f = path.join(sampleDir, k + '.mp3');
  return fs.existsSync(f) && fs.statSync(f).size > 2000;
}

const JUDGE = ['judge-r2a', 'judge-r2b', 'judge-r2c', 'judge-r2d', 'judge-r2e', 'judge-r2f'];
const RECOMMEND = 'judge-r2a';   /* 用户敲定：A */
const DEFAULT_KEY = 'judge-r2a';
const fixedKeys = JUDGE.concat(['clerk']);
const groups = [
  { id: 'judge', title: '一、审判长 · 已定 A', sub: '同一句真实台词，只动音色与音高；其余五版留作对照', keys: JUDGE },
  { id: 'fixed', title: '二、其他法庭固定角色', sub: '六宗案例共用', keys: ['clerk'] },
  { id: 'party', title: '三、当事人', sub: '每个角色一套音色，年龄、性格、身份各不相同', keys: cast.roles.filter(r => !fixedKeys.includes(r.key) && !r.candidate).map(r => r.key) },
  { id: 'cand', title: '附、周子航音色候选（已选 6）', sub: '为「童声太小」试的七版，留档备查', keys: cast.roles.filter(r => r.candidate).map(r => r.key) }
];

function initial(name) {
  const s = String(name).replace(/（.*?）/g, '');
  return s.slice(0, 1);
}
// 审判长各候选共用「审」字会分不清，头像直接显示候选序号
function avaOf(r) {
  const m = /^judge-r2([a-f])$/.exec(r.key);
  return m ? m[1].toUpperCase() : initial(r.name);
}

/* ---- 审判长声学对比表：用实测数据代替「我感觉」 ---- */
function judgeTable() {
  const rows = JUDGE.map(k => {
    const r = cast.roles.find(x => x.key === k) || {};
    return { key: k, r: r, a: ac[k] };
  }).filter(x => x.a).sort((x, y) => x.a.f0 - y.a.f0);   // 由低到高：越靠前越沉
  if (!rows.length) return '';
  const f0s = rows.map(x => x.a.f0);
  const lo = Math.min.apply(null, f0s), hi = Math.max.apply(null, f0s);
  const body = rows.map(x => {
    // 条形越长越沉（基频越低），与「越低越沉」的读法一致
    const pct = 10 + (hi - x.a.f0) / ((hi - lo) || 1) * 90;
    const pick = x.key === RECOMMEND;
    return `<tr class="${pick ? 'pick' : ''}">
        <td class="c">${x.key.slice(-1).toUpperCase()}${pick ? '<i>已定</i>' : ''}</td>
        <td>${(x.r.voiceName || '').replace(/ · .*/, '')}</td>
        <td class="n"><b>${x.a.f0.toFixed(1)}</b> Hz<span class="mini"><i style="width:${pct}%"></i></span></td>
        <td class="n">${x.a.rate.toFixed(2)} 字/秒</td>
        <td class="n">${x.a.sd.toFixed(2)} 半音</td>
        <td class="n">${x.a.dur.toFixed(1)} s</td>
      </tr>`;
  }).join('');
  return `<div class="ac">
      <table>
        <thead><tr><th>候选</th><th>音色</th><th>基频中位（条形越长越沉）</th><th>语速</th><th>语调起伏</th><th>这一句时长</th></tr></thead>
        <tbody>${body}</tbody>
      </table>
      <p class="ac-note">同一句话（45 字）的实测值，按基频由低到高排列。成年男声通常在 110–130 Hz，<b>100 Hz 以下已属低音区</b>；语调起伏 3–4 个半音是「念公文」式的克制，超过 5 个半音就会显得情绪化——审判席不需要情绪。</p>
    </div>`;
}

let cards = '';
cast.roles.forEach(r => {
  r._has = exists(r.key);
});

groups.forEach(g => {
  const items = g.keys.map(k => cast.roles.find(r => r.key === k)).filter(Boolean);
  const rows = items.map(r => {
    const a = ac[r.key];
    const isJudge = JUDGE.indexOf(r.key) >= 0;
    const badge = r.candidate ? '<span class="badge def">候选</span>' : r.key === RECOMMEND
      ? `<span class="badge rec">${r.key === DEFAULT_KEY ? '已定稿' : '推荐'}</span>`
      : (r.candidate ? '' : (r.key === DEFAULT_KEY ? '<span class="badge def">默认</span>' : ''));
    const meters = (isJudge && a) ? `<div class="meters">
            <span><i>基频</i><b>${a.f0.toFixed(1)}</b> Hz</span>
            <span><i>语速</i><b>${a.rate.toFixed(2)}</b> 字/秒</span>
            <span><i>起伏</i><b>${a.sd.toFixed(2)}</b> 半音</span>
          </div>` : '';
    return `
      <article class="vcard${r._has ? '' : ' missing'}${isJudge ? ' judge' : ''}" data-key="${r.key}" data-group="${g.id}">
        <div class="vc-head">
          <div class="ava">${avaOf(r)}</div>
          <div class="vc-id">
            <h3>${r.name}${badge}</h3>
            <p class="vc-meta">${r.meta}</p>
          </div>
          <button class="play" type="button" aria-label="播放">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path class="i-play" fill="currentColor" d="M8 5v14l11-7z"/><path class="i-pause" fill="currentColor" d="M6 5h4v14H6zM14 5h4v14h-4z"/></svg>
          </button>
        </div>
        <div class="vc-line">${r.text}</div>
        ${meters}
        <div class="vc-foot">
          <span class="tag">${r.case}</span>
          <span class="voice">${r.voiceName} · <code>${r.voice}</code> · 语速 ${r.speed}</span>
        </div>
        <p class="vc-why">${r.why}</p>
        <div class="bar"><i></i></div>
        <audio preload="none" src="samples/${r.key}.mp3"></audio>
      </article>`;
  }).join('');
  cards += `
    <section class="group" id="g-${g.id}">
      <div class="g-head"><h2>${g.title}</h2><span>${g.sub}</span></div>
      ${g.id === 'judge' ? judgeTable() : ''}
      <div class="grid${g.id === 'judge' ? ' grid-judge' : ''}">${rows}</div>
    </section>`;
});

const total = cast.roles.filter(r => r._has).length;

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>角色音色试听 · 法槌之下</title>
<style>
  :root{
    --bg:#100d09; --bg-2:#171309; --card:#1b1610; --card-2:#221b12;
    --ink:#f2e8d5; --ink-2:rgba(242,232,213,.72); --ink-3:rgba(242,232,213,.48);
    --gold:#c9a45c; --gold-2:#e6c47e; --line:rgba(201,164,92,.22); --line-2:rgba(201,164,92,.4);
    --font-serif:"Songti SC","STSong","Noto Serif SC","Source Han Serif SC",serif;
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{
    background:
      radial-gradient(1200px 600px at 50% -10%, rgba(201,164,92,.10), transparent 60%),
      linear-gradient(180deg,#15110b,#0d0b07 60%);
    color:var(--ink);font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;
    -webkit-font-smoothing:antialiased;padding:52px 28px 90px;min-height:100vh;
  }
  .wrap{max-width:1180px;margin:0 auto}
  .kicker{font-size:11px;letter-spacing:.34em;color:var(--gold);text-transform:uppercase}
  h1{font-family:var(--font-serif);font-size:40px;font-weight:400;letter-spacing:.06em;margin:14px 0 10px}
  h1 em{font-style:normal;color:var(--gold-2)}
  .lead{color:var(--ink-2);font-size:14px;line-height:1.9;max-width:760px}
  .stats{display:flex;gap:34px;margin:26px 0 6px;padding:18px 22px;border:1px solid var(--line);
    border-radius:12px;background:rgba(27,22,16,.6)}
  .stats div{display:flex;flex-direction:column;gap:5px}
  .stats b{font-family:var(--font-serif);font-size:22px;color:var(--gold-2);font-weight:400}
  .stats span{font-size:11px;color:var(--ink-3);letter-spacing:.12em}

  .group{margin-top:46px}
  .g-head{display:flex;align-items:baseline;gap:14px;border-bottom:1px solid var(--line);padding-bottom:10px;margin-bottom:20px}
  .g-head h2{font-family:var(--font-serif);font-size:19px;font-weight:400;letter-spacing:.1em}
  .g-head span{font-size:12px;color:var(--ink-3)}
  .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:14px}
  .grid-judge{grid-template-columns:repeat(auto-fill,minmax(366px,1fr))}

  /* 声学对比表 */
  .ac{border:1px solid var(--line);border-radius:12px;background:rgba(24,19,13,.66);padding:6px 16px 14px;margin-bottom:18px}
  .ac table{width:100%;border-collapse:collapse;font-size:12.6px}
  .ac th{text-align:left;font-weight:400;font-size:11px;letter-spacing:.1em;color:var(--ink-3);
    padding:12px 8px 9px;border-bottom:1px solid var(--line)}
  .ac td{padding:11px 8px;border-bottom:1px solid rgba(201,164,92,.1);color:var(--ink-2);vertical-align:middle}
  .ac tr:last-child td{border-bottom:0}
  .ac td.c{font-family:var(--font-serif);color:var(--gold-2);font-size:15px;width:82px;white-space:nowrap}
  .ac td.c i{font-style:normal;font-size:9.5px;letter-spacing:.08em;color:#0f0c07;
    background:var(--gold-2);border-radius:3px;padding:1px 4px;margin-left:6px;vertical-align:2px}
  .ac td.n{white-space:nowrap;font-variant-numeric:tabular-nums}
  .ac td.n b{color:var(--ink);font-weight:500;font-size:13.5px}
  .ac tr.pick td{background:rgba(201,164,92,.055)}
  .ac tr.pick td.n b{color:var(--gold-2)}
  .mini{display:block;height:4px;background:rgba(255,255,255,.08);border-radius:3px;margin-top:7px;width:110px}
  .mini i{display:block;height:100%;border-radius:3px;background:#c9a45c}
  .ac tr.pick .mini i{background:var(--gold-2)}
  .ac-note{margin-top:12px;font-size:11.6px;line-height:1.85;color:var(--ink-3)}
  .ac-note b{color:var(--ink-2);font-weight:500}

  .meters{display:flex;gap:16px;margin-top:11px;padding-top:10px;border-top:1px dashed rgba(201,164,92,.16)}
  .meters span{font-size:11px;color:var(--ink-3);letter-spacing:.02em}
  .meters i{font-style:normal;margin-right:4px;opacity:.75}
  .meters b{color:var(--gold-2);font-weight:500;font-size:12.5px;font-variant-numeric:tabular-nums}
  .badge{display:inline-block;white-space:nowrap;font-size:9.5px;letter-spacing:.08em;
    border-radius:3px;padding:1.5px 5px;margin-left:7px;vertical-align:2.5px}
  .badge.rec{background:var(--gold-2);color:#0f0c07}
  .badge.def{border:1px solid var(--line-2);color:var(--gold-2)}

  .vcard{position:relative;border:1px solid var(--line);border-radius:13px;padding:16px 17px 14px;
    background:linear-gradient(160deg,rgba(34,27,18,.92),rgba(21,17,11,.94));
    transition:border-color .2s,box-shadow .2s,transform .2s}
  .vcard:hover{border-color:var(--line-2);box-shadow:0 14px 34px rgba(0,0,0,.4)}
  .vcard.playing{border-color:rgba(230,196,126,.62);box-shadow:0 0 0 1px rgba(230,196,126,.2),0 16px 38px rgba(0,0,0,.45)}
  .vc-head{display:flex;align-items:center;gap:11px}
  .ava{width:42px;height:42px;border-radius:50%;flex:0 0 auto;display:grid;place-items:center;
    font-family:var(--font-serif);font-size:18px;color:var(--gold-2);
    background:radial-gradient(circle at 35% 30%,#3a2d1b,#221a10);border:1px solid var(--line-2)}
  .vc-id h3{font-family:var(--font-serif);font-size:16px;font-weight:400;letter-spacing:.05em;
    display:flex;flex-wrap:wrap;align-items:center;gap:0}
  .vc-meta{font-size:11px;color:var(--ink-3);margin-top:3px;letter-spacing:.04em}
  .play{margin-left:auto;width:38px;height:38px;border-radius:50%;cursor:pointer;
    border:1px solid var(--line-2);background:rgba(201,164,92,.1);color:var(--gold-2);
    display:grid;place-items:center;transition:.18s}
  .play:hover{background:rgba(201,164,92,.22);transform:scale(1.06)}
  .play .i-pause{display:none}
  .vcard.playing .play .i-play{display:none}
  .vcard.playing .play .i-pause{display:block}
  .vc-line{margin:12px 0 11px;font-family:var(--font-serif);font-size:14.5px;line-height:1.85;
    color:#efe3cb;letter-spacing:.02em}
  .vc-foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:11px;color:var(--ink-3)}
  .tag{border:1px solid var(--line);padding:2px 8px;border-radius:999px;color:var(--ink-2)}
  .voice code{font-family:ui-monospace,Menlo,monospace;color:rgba(201,164,92,.9);font-size:10.5px}
  .vc-why{margin-top:10px;font-size:12.2px;line-height:1.8;color:var(--ink-3);
    padding-left:9px;border-left:2px solid rgba(201,164,92,.28)}
  .bar{height:2px;background:rgba(255,255,255,.07);border-radius:2px;margin-top:13px;overflow:hidden}
  .bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,var(--gold),var(--gold-2));transition:width .12s linear}
  .vcard.missing{opacity:.35}

  .ask{margin-top:54px;border:1px solid var(--line);border-radius:13px;padding:24px 26px;
    background:linear-gradient(150deg,rgba(38,30,20,.7),rgba(20,16,11,.7))}
  .ask h2{font-family:var(--font-serif);font-size:18px;font-weight:400;letter-spacing:.1em;margin-bottom:14px}
  .ask ol{margin-left:18px;display:grid;gap:11px;font-size:13.4px;line-height:1.85;color:var(--ink-2)}
  .ask b{color:var(--gold-2);font-weight:500}
  .foot{margin-top:34px;font-size:11.5px;color:var(--ink-3);letter-spacing:.06em;text-align:center}
  @media (max-width:720px){h1{font-size:30px}.stats{flex-wrap:wrap;gap:20px}}
</style>
</head>
<body>
<div class="wrap">
  <div class="kicker">VOICE CASTING · 定稿</div>
  <h1><em>法槌之下</em> · 角色音色试听</h1>
  <p class="lead">审判长已按你的选择定为 <b>A · 电台男主播（原调）</b>，另外五版留在这里做记录，随时可以换。
     其余角色此前已定：书记员新闻女声、林小满聪明男童、周子航可爱男童（语速 1.14 消除童声拖沓）。
     另有一处连带调整：审判长曾试过播报男声，会与「游戏平台代理人」撞同一音色，那个角色已换成「可靠高管」。
     周子航原本的可爱男童是 302 Hz，比 14 岁的苏禾还高，听着像小学生；现已压到 258 Hz，与林小满（250 Hz）同一年龄段。七版试听留档在页末。</p>

  <div class="stats">
    <div><b>14</b><span>角色</span></div>
    <div><b>${total}</b><span>试听样例</span></div>
    <div><b>A</b><span>审判长已定稿</span></div>
    <div><b>188</b><span>已生成的全量语音包</span></div>
  </div>

  ${cards}

  <section class="ask">
    <h2>定稿记录</h2>
    <ol>
      <li><b>审判长 = A · 电台男主播（原调）。</b>140.4 Hz、4.05 字/秒。这一版好在<b>语气是「说」而不是「念」</b>：句尾自然下沉，不靠压调制造威严，问学生话时不僵。压到 90–104 Hz 的几版确实更沉，但离「一个人在说话」也越来越远。</li>
      <li><b>已按这个音色重生成：</b>审判长 123 条台词 → 语音包索引重建 → 12 组端到端回归。</li>
      <li><b>以后想换：</b>改 <code>tools/build-voice-map.js</code> 里一行 <code>DEFAULT_JUDGE</code>，再跑 <code>build-voice-map.js</code>、<code>tts_gen.py --role judge --force</code>、<code>build-clips.js</code> 三条命令，其他部分不用动。</li>
      <li><b>其余角色未变：</b>书记员新闻女声、林小满聪明男童、周子航可爱男童、平台代理人可靠高管，14 个角色 14 个独立音色。</li>
    </ol>
  </section>

  <p class="foot">MiniMax speech-2.8-hd · 共 ${total} 条 · 全部为真实台词片段 · 声学参数由 ffmpeg 实测</p>
</div>

<script>
(function(){
  var cards = Array.prototype.slice.call(document.querySelectorAll('.vcard'));
  var cur = null;
  cards.forEach(function(card){
    var audio = card.querySelector('audio');
    var bar = card.querySelector('.bar i');
    var btn = card.querySelector('.play');
    btn.addEventListener('click', function(){
      if (cur && cur !== card) { cur.audio.pause(); }
      if (audio.paused) {
        cards.forEach(function(c){ c.classList.remove('playing'); });
        audio.play();
        card.classList.add('playing');
        cur = { card: card, audio: audio };
      } else {
        audio.pause();
        card.classList.remove('playing');
      }
    });
    audio.addEventListener('timeupdate', function(){
      if (audio.duration) bar.style.width = (audio.currentTime / audio.duration * 100) + '%';
    });
    audio.addEventListener('ended', function(){
      card.classList.remove('playing');
      bar.style.width = '0%';
    });
  });
})();
</script>
</body>
</html>`;

fs.writeFileSync(outFile, html, 'utf8');
console.log('written:', outFile, (html.length / 1024).toFixed(1) + 'KB', '| clips:', total);
