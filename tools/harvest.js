/* harvest.js — 抽取全量庭审台词
   用法：node tools/harvest.js
   产出：
     scripts/lines.json        全部台词（按 案例×立场×环节）
     scripts/lines-uniq.json   去重后的待配音清单（who+text）
*/
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
global.window = global;
require(path.join(ROOT, 'js/data/cases.js'));
/* 提示3 的示范句要先于 stages.js 加载：stages 在 make 时就会去查这张表 */
require(path.join(ROOT, 'js/data/hint-demos.js'));
require(path.join(ROOT, 'js/data/stages.js'));

const OUT = path.join(ROOT, 'scripts');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

const all = [];
const uniqMap = new Map();

/* id 必须稳定：assets/audio 里的 mp3 是按 L*** 命名的，
   如果每次抽取都按插入顺序重新编号，改一句台词就会把后面全部 id 顶掉，
   已配好的音频会集体错位。所以先读回上一次的清单，按 who+text 复用旧 id。 */
const UNIQ_FILE = path.join(OUT, 'lines-uniq.json');
const oldById = new Map();
let nextId = 0;
if (fs.existsSync(UNIQ_FILE)) {
  try {
    JSON.parse(fs.readFileSync(UNIQ_FILE, 'utf8')).forEach(u => {
      oldById.set(u.who + '\u0001' + u.text, u.id);
      const n = parseInt(String(u.id).replace(/\D/g, ''), 10) || 0;
      if (n > nextId) nextId = n;
    });
  } catch (e) { /* 旧文件坏了就当没有 */ }
}
const freshId = function () {
  nextId += 1;
  return 'L' + String(nextId).padStart(3, '0');
};

function push(rec) {
  all.push(rec);
  if (!rec.text) return;
  const key = rec.who + '\u0001' + rec.text;
  if (!uniqMap.has(key)) {
    uniqMap.set(key, {
      id: oldById.get(key) || freshId(),
      who: rec.who,
      roleKey: rec.roleKey,
      text: rec.text,
      chars: rec.text.length,
      cases: [rec.caseId],
      count: 1
    });
  } else {
    const u = uniqMap.get(key);
    u.count++;
    if (u.cases.indexOf(rec.caseId) === -1) u.cases.push(rec.caseId);
  }
}

/* 说话人 → 声音角色键 */
function roleKeyOf(who, c, role) {
  const w = String(who || '');
  if (/^系统$/.test(w)) return 'system';
  if (/审判长/.test(w)) return 'judge';
  if (/书记员/.test(w)) return 'clerk';
  if (/审判员|陪审员|合议庭/.test(w)) return 'assessor';
  /* 当事人：取姓名匹配 a/b */
  if (c) {
    if (c.parties.a && w.indexOf(CourtData.shortName(c.parties.a.name)) > -1) return 'party-' + c.id + '-a';
    if (c.parties.b && w.indexOf(CourtData.shortName(c.parties.b.name)) > -1) return 'party-' + c.id + '-b';
  }
  /* 代理人排在当事人之后判断：「游戏平台代理人」本身就是当事人姓名，
     不能被当成"代理人"这个职业角色，否则音色会被换成律师。 */
  if (/辩护人|诉讼代理人|委托诉讼代理人|代理人/.test(w)) return 'attorney';
  if (role) return 'party-' + c.id + '-' + role;
  return 'narrator';
}

CourtData.cases.forEach(function (c) {
  ['a', 'b'].forEach(function (role) {
    const otherRole = role === 'a' ? 'b' : 'a';
    const ctx = {
      c: c,
      role: role,
      otherRole: otherRole,
      me: c.parties[role],
      other: c.parties[otherRole],
      T: function (side) { return CourtData.titleOf(c, side); }
    };
    CourtData.stages.forEach(function (stage, si) {
      let lines = [];
      try { lines = stage.make(ctx) || []; } catch (e) { return; }
      lines.forEach(function (ln, li) {
        const rec = {
          caseId: c.id,
          caseTitle: c.title,
          grade: c.grade,
          type: c.type,
          role: role,
          roleLabel: CourtData.nameOf(c, role),
          stageId: stage.id,
          stageName: stage.name,
          stageIndex: si + 1,
          seq: li + 1,
          who: ln.who || '旁白',
          text: (ln.text || '').trim(),
          isAsk: !!ln.ask,
          askKey: ln.ask || '',
          isChoice: !!ln.choice,
          isAI: !!ln.ai,
          choices: ln.choice ? ln.choice.map(function (o) { return { label: o.label, reply: String(o.reply || '').replace(/^审判长：/, '') }; }) : null
        };
        rec.roleKey = roleKeyOf(rec.who, c, role);
        push(rec);

        /* 「提示3 · 听一句示范」同样要按角色配音：
           示范句是学生本人要说的话，who 用该立场的当事人姓名，
           roleKey 自然落到 party-<case>-<side>，和他自己的台词共用一条音轨，
           这样点「听一遍」出来的是角色本音，而不是浏览器合成音。 */
        if (ln.hint && ln.hint.l3) {
          const hw = c.parties[role].name;
          push({
            caseId: c.id, caseTitle: c.title, grade: c.grade, type: c.type,
            role: role, roleLabel: CourtData.nameOf(c, role),
            stageId: stage.id, stageName: stage.name, stageIndex: si + 1,
            seq: li + 1, who: hw,
            text: String(ln.hint.l3).replace(/^（示范）/, '').trim(),
            isAsk: true, askKey: ln.ask || '', isChoice: false, isAI: false,
            choices: null, fromHint: true,
            roleKey: roleKeyOf(hw, c, role)
          });
        }

        /* 选择题的每个回应也是台词 */
        if (ln.choice) {
          ln.choice.forEach(function (o) {
            const r = String(o.reply || '').replace(/^审判长：/, '').trim();
            if (r) {
              push({
                caseId: c.id, caseTitle: c.title, grade: c.grade, type: c.type,
                role: role, roleLabel: CourtData.nameOf(c, role),
                stageId: stage.id, stageName: stage.name, stageIndex: si + 1,
                seq: li + 1, who: '审判长', text: r, isAsk: false, askKey: ln.ask,
                isChoice: false, isAI: false, choices: null, fromChoice: true,
                roleKey: 'judge'
              });
            }
          });
        }
      });
    });
  });
});

const uniq = Array.from(uniqMap.values());
const totalChars = uniq.reduce(function (s, u) { return s + u.chars; }, 0);

fs.writeFileSync(path.join(OUT, 'lines.json'), JSON.stringify(all, null, 1), 'utf8');
fs.writeFileSync(path.join(OUT, 'lines-uniq.json'), JSON.stringify(uniq, null, 1), 'utf8');

console.log('台词条目 total =', all.length);
console.log('去重后 uniq =', uniq.length, '| 总字数 =', totalChars);
const byRole = {};
uniq.forEach(function (u) { byRole[u.roleKey] = (byRole[u.roleKey] || 0) + 1; });
Object.keys(byRole).sort().forEach(function (k) { console.log('  ', k, byRole[k]); });
