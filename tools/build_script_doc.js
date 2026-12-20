/* build_script_doc.js — 生成《庭审语音文字稿》
   读 scripts/lines.json（harvest 产出）→ 稿本/庭审文字稿.html
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const lines = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'lines.json'), 'utf8'));
const cases = {};

global.window = global;
require(path.join(ROOT, 'js/data/cases.js'));
require(path.join(ROOT, 'js/data/stages.js'));

const meta = {};
CourtData.cases.forEach(c => {
  meta[c.id] = {
    title: c.title, type: c.type, grade: c.grade, tagline: c.tagline,
    cause: c.cause, issues: c.issues,
    a: c.parties.a, b: c.parties.b,
    aTitle: CourtData.titleOf(c, 'a'), bTitle: CourtData.titleOf(c, 'b')
  };
  cases[c.id] = [];
});
lines.forEach(l => cases[l.caseId].push(l));

/* 声音归属：judge / clerk / you / other / sys */
function voiceOf(l) {
  if (/^系统$/.test(l.who)) return 'sys';
  if (/审判长/.test(l.who)) return 'judge';
  if (/书记员/.test(l.who)) return 'clerk';
  if (/委托代理人/.test(l.who)) return 'sys';
  return l.who === l.roleLabel || /（你）/.test(l.who) ? 'you' : 'other';
}

const VOICE_NAME = { judge: '预录音色', clerk: '预录音色', you: '即席发言', other: '预录音色', sys: '旁注' };
const BADGE = { judge: '审', clerk: '书', you: '我', other: '对', sys: '注' };

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/* ---------- 统计 ---------- */
let allChars = 0, allCount = 0;
CourtData.cases.forEach(c => {
  cases[c.id].forEach(l => { if (l.text && !/^（由系统代为陈述）$/.test(l.text)) { allChars += l.text.length; allCount++; } }
  );
});

/* ---------- 正文 ---------- */
let body = '';
CourtData.cases.forEach((c, ci) => {
  const m = meta[c.id];
  const list = cases[c.id];
  const sides = ['a', 'b'];
  let sideHtml = '';

  sides.forEach(side => {
    const rows = list.filter(l => l.role === side);
    /* 按环节分组 */
    const byStage = [];
    rows.forEach(l => {
      let g = byStage.find(x => x.id === l.stageId);
      if (!g) { g = { id: l.stageId, name: l.stageName, idx: l.stageIndex, items: [] }; byStage.push(g); }
      g.items.push(l);
    });

    let stageHtml = '';
    byStage.forEach(g => {
      let inner = '';
      g.items.forEach(l => {
        /* 提示3 的示范句是给学生「听/照着说」用的，不是庭审台词，
           混进逐句文字稿会和"轮到你发言"重复，这里直接跳过 */
        if (l.fromHint) return;
        const isPlaceholder = /^（由系统代为陈述）$/.test(l.text);
        if (l.isAsk) {
          inner += `<div class="turn">
            <span class="turn-dot"></span>
            <div><b>轮到你发言</b><span>${esc(l.text)}</span></div>
          </div>`;
          if (l.choices) {
            inner += `<div class="choices">` + l.choices.map((o, i) => `
              <div class="choice"><i>${'ABC'[i]}</i><div><b>${esc(o.label)}</b><p>${esc(o.reply)}</p></div></div>`).join('') + `</div>`;
          }
          return;
        }
        if (isPlaceholder) return;
        if (l.fromChoice) return;   /* 选择题回应已经显示在选项卡里，避免重复 */
        const v = voiceOf(l);
        inner += `<div class="line v-${v}">
          <span class="badge">${BADGE[v]}</span>
          <div class="body">
            <div class="who">${esc(l.who)}<em>${VOICE_NAME[v]}</em></div>
            <p class="txt">${esc(l.text)}</p>
          </div>
        </div>`;
      });
      const chars = g.items.filter(l => l.text && !l.isAsk).reduce((s, l) => s + l.text.length, 0);
      stageHtml += `<div class="stage">
        <div class="st-head"><span class="no">${String(g.idx).padStart(2, '0')}</span><h4>${esc(g.name)}</h4><span class="ch">${chars} 字</span></div>
        ${inner}
      </div>`;
    });

    const role = m[side];
    sideHtml += `<div class="side">
      <div class="side-head">
        <span class="side-tag">${side === 'a' ? '立场 A' : '立场 B'}</span>
        <h3>你演 <em>${esc(m[side + 'Title'])}方 · ${esc(String(role.name).replace(/（.*?）/g, ''))}</em></h3>
        <p>${esc(role.age)} · ${esc(role.sub)}</p>
      </div>
      ${stageHtml}
    </div>`;
  });

  body += `<section class="case" id="case-${c.id}">
    <div class="case-head">
      <div class="case-no">CASE ${String(ci + 1).padStart(2, '0')}</div>
      <h2>${esc(m.title)}</h2>
      <p class="case-sub">${esc(m.tagline)} · ${c.type === 'civil' ? '民事' : '刑事'} · ${esc(c.cause)}</p>
      <div class="case-meta">
        <span>${esc(m.grade)} 年级</span>
        <span>${list.filter(l => l.role === 'a' && l.text && !l.isAsk).length} + ${list.filter(l => l.role === 'b' && l.text && !l.isAsk).length} 句系统台词</span>
        <span>争议焦点：${esc(m.issues[0])}</span>
      </div>
    </div>
    ${sideHtml}
  </section>`;
});

const toc = CourtData.cases.map((c, i) =>
  `<a href="#case-${c.id}"><i>${String(i + 1).padStart(2, '0')}</i>${esc(c.title)}</a>`).join('');

/* ---------- 附录 A：按角色归类的配音清单 ---------- */
const uniq = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'lines-uniq.json'), 'utf8'));
let castMap = {};
try {
  const cast = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'voice-cast.json'), 'utf8'));
  cast.roles.forEach(r => { castMap[r.key] = r; });
} catch (e) { }

/* 直接读音色映射，避免换音色后文字稿对不上 */
const CAST_OF_ROLE = {};
try {
  const rmap = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'role-voice-map.json'), 'utf8'));
  Object.keys(rmap).forEach(k => { if (k !== '_default' && rmap[k].castKey) CAST_OF_ROLE[k] = rmap[k].castKey; });
} catch (e) {
  console.warn('!! 未找到 role-voice-map.json，音色标注将省略');
}

function roleName(k) {
  if (k === 'judge') return '审判长';
  if (k === 'clerk') return '书记员';
  const m = k.match(/^party-(.+)-([ab])$/);
  if (m) {
    const c = meta[m[1]];
    if (c) return String(c[m[2]].name).replace(/（.*?）/g, '') + '（' + c.title + ' · ' + (m[2] === 'a' ? c.aTitle : c.bTitle) + '）';
  }
  return k;
}

const groups = {};
uniq.forEach(u => { (groups[u.roleKey] = groups[u.roleKey] || []).push(u); });

let appendix = '';
Object.keys(groups).sort((x, y) => {
  const rank = k => k === 'judge' ? 0 : k === 'clerk' ? 1 : 2;
  return rank(x) - rank(y) || x.localeCompare(y);
}).forEach(k => {
  const items = groups[k];
  const chars = items.reduce((s, u) => s + u.chars, 0);
  const cast = castMap[CAST_OF_ROLE[k]];
  const voiceLine = cast
    ? `<span class="cast">${cast.voiceName} · <code>${cast.voice}</code> · 语速 ${cast.speed}</span>`
    : '';
  appendix += `<div class="rblock">
    <div class="rb-head">
      <h4>${esc(roleName(k))}</h4>
      <span class="cnt">${items.length} 条 · ${chars} 字</span>
      ${voiceLine}
    </div>
    <ol class="rlist">
      ${items.map((u, i) => `<li><i>${String(i + 1).padStart(2, '0')}</i><p>${esc(u.text)}</p>${u.cases.length > 1 ? '<em class="mul">' + u.cases.length + ' 案共用</em>' : ''}</li>`).join('')}
    </ol>
  </div>`;
});

const uniqChars = uniq.reduce((s, u) => s + u.chars, 0);

/* ---- 附录 B：学生发言的收束句（12 个当事人 × 3 类场景）----
   学生自己在输入框里写的字没法预录，但"我发言结束了"这句可以。
   卡片上显示学生原文，耳朵里听到的是这一句，所以也要进文字稿。 */
const closingFile = path.join(ROOT, 'scripts', 'closing-lines.json');
let appendixB = '';
if (fs.existsSync(closingFile)) {
  const cl = JSON.parse(fs.readFileSync(closingFile, 'utf8'));
  const rmapB = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'role-voice-map.json'), 'utf8'));
  const KIND_NAME = { say: '陈述 / 回答发问', evidence: '出示证据', debate: '质证与辩论' };
  const byWho = {};
  cl.forEach(c => { (byWho[c.who] = byWho[c.who] || []).push(c); });
  appendixB = Object.keys(byWho).map(who => {
    const rows = byWho[who];
    const rk = rows[0].roleKey;
    const cfg = rmapB[rk] || {};
    return `<div class="rblock">
    <div class="rb-head">
      <h4>${esc(who)}</h4>
      <span class="cnt">${rows.length} 条</span>
      ${cfg.voiceName ? `<span class="cast">${cfg.voiceName} · <code>${cfg.voice}</code></span>` : ''}
    </div>
    <ol class="rlist">
      ${rows.map((r, i) => `<li><i>${String(i + 1).padStart(2, '0')}</i><p>${esc(r.text)}<em class="mul">${KIND_NAME[r.kind] || r.kind}</em></p></li>`).join('')}
    </ol>
  </div>`;
  }).join('');
}

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>庭审语音文字稿 · 法槌之下</title>
<style>
  :root{
    --bg:#0f0c08; --ink:#f2e8d5; --ink-2:rgba(242,232,213,.74); --ink-3:rgba(242,232,213,.46);
    --gold:#c9a45c; --gold-2:#e6c47e; --line:rgba(201,164,92,.2); --line-2:rgba(201,164,92,.4);
    --judge:#e6c47e; --clerk:#8fbad2; --you:#e0806f; --other:#a99ad6; --sys:#7f7361;
    --font-serif:"Songti SC","STSong","Noto Serif SC","Source Han Serif SC",serif;
  }
  *{box-sizing:border-box;margin:0;padding:0}
  body{background:radial-gradient(1200px 700px at 50% -10%,rgba(201,164,92,.09),transparent 60%),linear-gradient(180deg,#14100a,#0c0a06 70%);
    color:var(--ink);font-family:-apple-system,"PingFang SC","Microsoft YaHei",sans-serif;-webkit-font-smoothing:antialiased}
  .wrap{max-width:1080px;margin:0 auto;padding:56px 30px 100px}
  .kicker{font-size:11px;letter-spacing:.34em;color:var(--gold);text-transform:uppercase}
  h1{font-family:var(--font-serif);font-size:38px;font-weight:400;letter-spacing:.06em;margin:14px 0 12px}
  h1 em{font-style:normal;color:var(--gold-2)}
  .lead{color:var(--ink-2);font-size:14px;line-height:1.95;max-width:790px}
  .stats{display:flex;gap:38px;margin:24px 0 8px;padding:18px 24px;border:1px solid var(--line);border-radius:12px;background:rgba(27,22,16,.55)}
  .stats div{display:flex;flex-direction:column;gap:5px}
  .stats b{font-family:var(--font-serif);font-size:22px;color:var(--gold-2);font-weight:400}
  .stats span{font-size:11px;color:var(--ink-3);letter-spacing:.1em}

  .toc{display:flex;flex-wrap:wrap;gap:9px;margin:26px 0 10px}
  .toc a{display:inline-flex;align-items:center;gap:8px;padding:8px 14px;border:1px solid var(--line);
    border-radius:999px;color:var(--ink-2);text-decoration:none;font-size:12.5px;transition:.18s}
  .toc a:hover{border-color:var(--line-2);color:var(--gold-2);background:rgba(201,164,92,.08)}
  .toc a i{font-style:normal;color:var(--gold);font-size:10.5px;letter-spacing:.1em}

  .legend{display:flex;flex-wrap:wrap;gap:20px;margin:22px 0 8px;font-size:12px;color:var(--ink-3)}
  .legend span{display:inline-flex;align-items:center;gap:7px}
  .legend i{width:9px;height:9px;border-radius:50%;display:inline-block}

  .case{margin-top:58px;padding-top:30px;border-top:1px solid var(--line)}
  .case-no{font-size:10.5px;letter-spacing:.3em;color:var(--gold)}
  .case h2{font-family:var(--font-serif);font-size:27px;font-weight:400;letter-spacing:.05em;margin:9px 0 6px}
  .case-sub{font-size:12.5px;color:var(--ink-3)}
  .case-meta{display:flex;flex-wrap:wrap;gap:8px;margin-top:13px}
  .case-meta span{font-size:11.5px;color:var(--ink-2);border:1px solid var(--line);border-radius:999px;padding:4px 11px}

  .side{margin-top:30px;border:1px solid var(--line);border-radius:13px;overflow:hidden;
    background:linear-gradient(165deg,rgba(30,24,16,.6),rgba(17,14,9,.75))}
  .side-head{padding:15px 20px;border-bottom:1px solid var(--line);background:rgba(201,164,92,.05)}
  .side-tag{display:inline-block;font-size:10px;letter-spacing:.22em;color:var(--gold);border:1px solid var(--line-2);
    border-radius:3px;padding:3px 8px;margin-bottom:9px}
  .side-head h3{font-family:var(--font-serif);font-size:17px;font-weight:400;letter-spacing:.05em}
  .side-head h3 em{font-style:normal;color:var(--gold-2)}
  .side-head p{font-size:11.5px;color:var(--ink-3);margin-top:6px}

  .stage{padding:6px 20px 16px}
  .st-head{display:flex;align-items:center;gap:11px;padding:14px 0 10px;border-bottom:1px dashed rgba(201,164,92,.16);margin-bottom:12px}
  .st-head .no{font-family:var(--font-serif);font-size:13px;color:var(--gold);letter-spacing:.1em}
  .st-head h4{font-family:var(--font-serif);font-size:14.5px;font-weight:400;letter-spacing:.1em;color:var(--ink)}
  .st-head .ch{margin-left:auto;font-size:10.5px;color:var(--ink-3);letter-spacing:.08em}

  .line{display:flex;gap:11px;padding:9px 0}
  .badge{width:23px;height:23px;flex:0 0 auto;border-radius:50%;display:grid;place-items:center;
    font-family:var(--font-serif);font-size:11.5px;margin-top:2px;border:1px solid currentColor;opacity:.95}
  .who{font-size:11.5px;letter-spacing:.06em;color:var(--ink-2);margin-bottom:3px}
  .who em{font-style:normal;margin-left:8px;font-size:10px;letter-spacing:.12em;color:var(--ink-3)}
  .txt{font-family:var(--font-serif);font-size:14.5px;line-height:1.95;color:#efe3cb;letter-spacing:.015em}
  .v-judge .badge{color:var(--judge)} .v-judge .who{color:var(--judge)}
  .v-clerk .badge{color:var(--clerk)} .v-clerk .who{color:var(--clerk)}
  .v-you .badge{color:var(--you)} .v-you .who{color:var(--you)}
  .v-other .badge{color:var(--other)} .v-other .who{color:var(--other)}
  .v-sys .badge{color:var(--sys)} .v-sys .who{color:var(--sys)}
  .v-judge .txt{border-left:2px solid rgba(230,196,126,.22);padding-left:12px;margin-left:-1px}
  .v-other .txt{border-left:2px solid rgba(169,154,214,.22);padding-left:12px}

  .turn{margin:12px 0;padding:11px 15px;border:1px solid rgba(224,128,111,.34);border-radius:9px;
    background:rgba(224,128,111,.07);display:flex;gap:11px;align-items:flex-start}
  .turn-dot{width:7px;height:7px;border-radius:50%;background:var(--you);margin-top:7px;flex:0 0 auto;
    box-shadow:0 0 0 4px rgba(224,128,111,.16)}
  .turn b{display:block;color:var(--you);font-size:12px;letter-spacing:.1em;font-weight:500;margin-bottom:5px}
  .turn span{font-size:13px;line-height:1.85;color:var(--ink-2)}

  .choices{margin:6px 0 14px;display:grid;gap:8px}
  .choice{display:flex;gap:11px;padding:10px 14px;border:1px solid var(--line);border-radius:8px;background:rgba(255,255,255,.015)}
  .choice i{font-style:normal;width:18px;height:18px;border-radius:50%;border:1px solid var(--line-2);color:var(--gold-2);
    display:grid;place-items:center;font-size:10px;flex:0 0 auto;margin-top:1px}
  .choice b{font-size:12.5px;color:var(--ink);font-weight:500}
  .choice p{font-size:12.5px;line-height:1.8;color:var(--ink-3);margin-top:4px;font-family:var(--font-serif)}

  .appendix{margin-top:64px;padding-top:34px;border-top:1px solid var(--line)}
  .ap-head .kicker{font-size:10.5px}
  .ap-head h2{font-family:var(--font-serif);font-size:24px;font-weight:400;letter-spacing:.05em;margin:9px 0 8px}
  .ap-sub{font-size:12.8px;line-height:1.9;color:var(--ink-2);max-width:790px}
  .rblock{margin-top:26px;border:1px solid var(--line);border-radius:12px;overflow:hidden;background:rgba(255,255,255,.014)}
  .rb-head{display:flex;align-items:baseline;gap:14px;flex-wrap:wrap;padding:13px 18px;border-bottom:1px solid var(--line);
    background:rgba(201,164,92,.05)}
  .rb-head h4{font-family:var(--font-serif);font-size:15px;font-weight:400;letter-spacing:.06em;color:var(--gold-2)}
  .rb-head .cnt{font-size:11px;color:var(--ink-3);letter-spacing:.08em}
  .rb-head .cast{margin-left:auto;font-size:11px;color:var(--ink-3)}
  .rb-head .cast code{font-family:ui-monospace,Menlo,monospace;color:rgba(201,164,92,.85);font-size:10.5px}
  .rlist{list-style:none;padding:8px 18px 14px}
  .rlist li{display:flex;gap:11px;align-items:flex-start;padding:7px 0;border-bottom:1px dashed rgba(201,164,92,.1)}
  .rlist li:last-child{border-bottom:none}
  .rlist i{font-style:normal;font-size:10.5px;color:var(--gold);letter-spacing:.06em;flex:0 0 auto;padding-top:3px;opacity:.75}
  .rlist p{font-family:var(--font-serif);font-size:13.6px;line-height:1.85;color:#e8ddc6;flex:1}
  .rlist .mul{font-style:normal;font-size:10px;color:var(--ink-3);border:1px solid var(--line);border-radius:999px;
    padding:2px 7px;flex:0 0 auto;margin-top:3px}

  .note{margin-top:52px;border:1px solid var(--line);border-radius:13px;padding:22px 24px;
    background:linear-gradient(150deg,rgba(38,30,20,.6),rgba(20,16,11,.6))}
  .note h2{font-family:var(--font-serif);font-size:17px;font-weight:400;letter-spacing:.1em;margin-bottom:13px}
  .note p,.note li{font-size:12.8px;line-height:1.9;color:var(--ink-2)}
  .note ol{margin-left:17px;display:grid;gap:8px}
  .note code{font-family:ui-monospace,Menlo,monospace;font-size:11.5px;color:var(--gold-2)}
  table{width:100%;border-collapse:collapse;margin-top:12px;font-size:12.5px}
  th,td{text-align:left;padding:9px 10px;border-bottom:1px solid var(--line)}
  th{font-size:11px;letter-spacing:.14em;color:var(--ink-3);font-weight:400}
  td b{font-weight:500;color:var(--gold-2)}
  .foot{margin-top:38px;text-align:center;font-size:11.5px;color:var(--ink-3);letter-spacing:.08em}
  @media print{body{background:#fff;color:#111}.wrap{max-width:none;padding:0}}
</style>
</head>
<body>
<div class="wrap">
  <div class="kicker">COURT SCRIPT · 语音文字稿</div>
  <h1><em>法槌之下</em> · 庭审语音全文</h1>
  <p class="lead">这是从流程引擎里真实抽取出来的台词：把 6 宗案例 × 2 种立场各跑一遍，逐环节记录每一句会被朗读的话。
     每一句都标了案例、立场、环节、说话人；学生的发言是现场即席，稿中只保留「轮到你发言」的位置与提示问题，不计入配音。</p>

  <div class="stats">
    <div><b>6</b><span>案例 × 2 立场</span></div>
    <div><b>${allCount}</b><span>条系统台词</span></div>
    <div><b>${allChars.toLocaleString()}</b><span>待配音字数</span></div>
    <div><b>${Math.round(allChars / 8.5 / 60)}</b><span>分钟（12 遍合计）</span></div>
  </div>

  <div class="toc">${toc}</div>
  <div class="legend">
    <span><i style="background:var(--judge)"></i>审判长</span>
    <span><i style="background:var(--clerk)"></i>书记员</span>
    <span><i style="background:var(--other)"></i>对方当事人（预录）</span>
    <span><i style="background:var(--you)"></i>你（学生，即席发言）</span>
  </div>

  ${body}

  <section class="appendix" id="appendix">
    <div class="ap-head">
      <div class="kicker">APPENDIX A · 按角色归类</div>
      <h2>配音清单（去重后 ${uniq.length} 条）</h2>
      <p class="ap-sub">这是真正要送进 TTS 的清单：6 宗案例 × 2 种立场逐句跑完后，把一模一样的话合并。
        审判长的程序性台词在 12 遍流程里反复出现，合并后只留一份；每个角色一段，右侧标注该用的音色。</p>
    </div>
    ${appendix}
  </section>

  ${appendixB ? `<section class="appendix">
    <div class="ap-head">
      <div class="kicker">APPENDIX B · 由角色本人念出</div>
      <h2>学生发言的收束句（${(JSON.parse(fs.readFileSync(closingFile, 'utf8')) || []).length} 条）</h2>
      <p class="ap-sub">学生在输入框里写的话是自由文本，没法事先录成语音。做法是：卡片上原样显示学生写的原文（以文字为准、记录在案），
        耳朵里听到的是这个角色本人预录的一句收束句——这样既不会用系统合成音去念学生的长句，
        也不会出现"点了继续，上一条还在响"的重叠。</p>
    </div>
    ${appendixB}
  </section>` : ''}

  <section class="note">
    <h2>说明</h2>
    <ol>
      <li><b>发言归属</b>：每句前的圆形标记是说话人，「你」只出现在提示问题与选择题里，你的回答由麦克风现场采集，不预录。</li>
      <li><b>原稿的两处程序缺口已补上</b>：<code>ai.cross</code>（对方对己方证据的质证意见）与 <code>ai.final</code>（对方最后陈述）此前数据里写好但流程从未读取，现已排进「举证质证」与「最后陈述」两个环节——否则质证只有你一方在质证、最后陈述也只有你一方在说，不符合庭审程序。</li>
      <li><b>法条引用按案件类型分线</b>：民事案件引《民事诉讼法》与《民法典》，刑事案件引《刑事诉讼法》与《刑法》，不串用；未成年人刑事案件另引《刑事诉讼法》第二百八十五条不公开审理。代理人称谓按立场自动切换为「辩护人 / 诉讼代理人 / 委托诉讼代理人」。</li>
      <li><b>金额已口播化</b>：稿中的「一万二千元」「三千二百元」是为朗读改写的口语形式，与页面显示的阿拉伯数字并存，学生看屏幕、听语音不冲突。</li>
      <li><b>共同台词去重</b>：审判长在 6 宗案例里的程序性台词大量重复，去重后共 ${uniq.length} 条、约 ${uniqChars.toLocaleString()} 字，一次配音可全案例复用。</li>
    </ol>
  </section>

  <p class="foot">法槌之下 · 初中模拟法庭 3D 交互课件 · 语音文字稿 v2</p>
</div>
</body>
</html>`;

fs.writeFileSync(path.join(ROOT, '稿本', '庭审文字稿.html'), html, 'utf8');
console.log('written 庭审文字稿.html', (html.length / 1024).toFixed(1) + 'KB', '| lines:', allCount, '| chars:', allChars);
