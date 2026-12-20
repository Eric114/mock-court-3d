/* build-voice-map.js — 由 voice-cast.json 生成 scripts/role-voice-map.json
   角色键（judge / clerk / party-c7-basketball-a）→ 音色配置。
   审判长默认取 judge-r2b，用户选定后改 DEFAULT_JUDGE 再重跑即可。
*/
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_JUDGE = 'judge-r2a';

const cast = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'voice-cast.json'), 'utf8'));
const byKey = {};
cast.roles.forEach(r => { byKey[r.key] = r; });

const map = {};
function put(roleKey, castKey) {
  const r = byKey[castKey];
  if (!r) { console.warn('!! 缺少音色', castKey, '→', roleKey); return; }
  map[roleKey] = {
    voice: r.voice,
    voiceName: r.voiceName,
    speed: r.speed,
    pitch: r.pitch || 0,
    castKey
  };
}

put('judge', DEFAULT_JUDGE);
put('clerk', 'clerk');

/* party-c7-basketball-a → p-basketball-a */
Object.keys(byKey).forEach(k => {
  const m = /^p-(.+)-([ab])$/.exec(k);
  if (!m) return;
  const suffix = m[1], side = m[2];
  const roleKey = 'party-c' + '??-' + suffix + '-' + side;
  /* 案例前缀从 lines-uniq.json 实际出现的键里找，避免写死 c7/c8/c9 */
  map['__suffix_' + suffix + '_' + side] = { castKey: k };
});

/* 从真实台词清单里取得完整角色键，再按后缀对上音色 */
const uniq = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'lines-uniq.json'), 'utf8'));
const realKeys = Array.from(new Set(uniq.map(u => u.roleKey)));
Object.keys(map).forEach(k => { if (k.indexOf('__suffix_') === 0) delete map[k]; });

realKeys.forEach(rk => {
  if (map[rk]) return;
  const m = /^party-(?:c\d+-)?(.+)-([ab])$/.exec(rk);
  if (!m) { console.warn('!! 无法识别的角色键', rk); return; }
  put(rk, 'p-' + m[1] + '-' + m[2]);
});

/* 兜底音色：清单里出现未映射的键时用它，不要让整批任务中断 */
map._default = {
  voice: 'Chinese (Mandarin)_Gentleman',
  voiceName: '温润男声（兜底）',
  speed: 1.0,
  pitch: 0
};

const out = path.join(ROOT, 'scripts', 'role-voice-map.json');
fs.writeFileSync(out, JSON.stringify(map, null, 2), 'utf8');
console.log('written', out, Object.keys(map).length - 1, '个角色 →', DEFAULT_JUDGE, '（审判长）');
Object.keys(map).forEach(k => {
  if (k === '_default') return;
  console.log('  ' + k.padEnd(26) + map[k].castKey.padEnd(20) + map[k].voiceName);
});
