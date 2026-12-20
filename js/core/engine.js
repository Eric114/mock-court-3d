/* ============================================================
   engine.js — 庭审流程引擎
   ------------------------------------------------------------
   负责：组装脚本 → 逐行播放 → 等待学生发言 → 评分 → 推进环节
         → 汇总会话 → 交给界面出报告
   界面通过 window.CourtUI 提供渲染与输入，引擎不直接操作 DOM。
   ============================================================ */

window.CourtEngine = (function () {

  var ASK_POINTS_FALLBACK = {
    opening: [
      { label: '报明身份信息', kw: ['我叫', '我是', '学校', '年级', '岁'] },
      { label: '确认法定代理人到庭', kw: ['父亲', '母亲', '法定代理人', '陪同', '家长', '到庭'] }
    ]
  };

  var WEIGHT = {
    opening: 0.6, statement: 1.3, evidence: 1.6, cross: 1.3,
    inquiry: 0.9, debate: 1.6, debate2: 1.3, final: 1.3
  };

  var st = {
    c: null,
    role: 'a',
    level: 2,
    stageIdx: 0,
    lines: [],
    li: 0,
    awaiting: false,
    resolveAsk: null,
    resolvePick: null,
    currentAsk: null,
    stageStart: 0,
    startedAt: 0,
    hintLevelUsed: 0,
    hintUsedThisTurn: false,
    picking: null,       /* 上一回合从证据袋里出示的证据 */
    running: false
  };

  function UI() { return window.CourtUI || {}; }
  function call(name, a, b, c) {
    var ui = UI();
    if (typeof ui[name] === 'function') return ui[name](a, b, c);
    return null;
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* 可被"跳过这句"打断的等待：系统台词播放时学生不想听可以直接跳过 */
  var skipFn = null;
  function skippable(ms) {
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        if (skipFn === finish) skipFn = null;
        resolve();
      };
      skipFn = finish;
      setTimeout(finish, ms);
    });
  }
  function skipLine() {
    if (typeof skipFn === 'function') { skipFn(); return true; }
    return false;
  }
  function canSkip() { return typeof skipFn === 'function'; }

  /* 等待"朗读真正结束"：不低于 minMs（保证字幕看得清），不超过 maxMs（防止卡住），随时可跳过 */
  function waitSpoken(promise, minMs, maxMs) {
    return new Promise(function (resolve) {
      var done = false;
      var minDone = false;
      var spokenDone = false;
      var finish = function () {
        if (done) return;
        done = true;
        if (skipFn === finish) skipFn = null;
        resolve();
      };
      skipFn = finish;
      setTimeout(function () {
        minDone = true;
        if (spokenDone) finish();
      }, Math.max(0, minMs));
      setTimeout(finish, Math.max(minMs, maxMs));
      Promise.resolve(promise).then(function () {
        spokenDone = true;
        if (minDone) finish();
      }, function () {
        spokenDone = true;
        if (minDone) finish();
      });
    });
  }

  /* ---------------- 上下文 ---------------- */
  function ctxOf() {
    var c = st.c;
    return {
      c: c,
      role: st.role,
      otherRole: st.role === 'a' ? 'b' : 'a',
      me: c.parties[st.role],
      other: c.parties[st.role === 'a' ? 'b' : 'a'],
      T: function (side) { return window.CourtData.titleOf(c, side); }
    };
  }

  function camOf(cam) {
    if (cam === 'self') return st.role === 'a' ? 'plaintiff' : 'defendant';
    if (cam === 'other') return st.role === 'a' ? 'defendant' : 'plaintiff';
    return cam || 'wide';
  }

  /* ---------------- 启动 ---------------- */
  function start(opt) {
    var c = window.CourtData.cases.filter(function (x) { return x.id === opt.caseId; })[0];
    if (!c) return false;

    st.c = c;
    st.role = opt.role;
    st.level = opt.level || 2;
    retried.length = 0;
    st.stageIdx = 0;
    st.startedAt = Date.now();
    st.stageStart = Date.now();
    st.running = true;

    var s = window.CourtStore.session;
    s.caseId = c.id;
    s.role = opt.role;
    s.level = st.level;
    s.startedAt = new Date().toISOString();
    s.turns = [];
    s.hintsUsed = 0;
    s.choiceLog = [];

    call('onStart', { caseObj: c, role: st.role, level: st.level });
    runStage(0);
    return true;
  }

  /* ---------------- 环节循环 ---------------- */
  async function runStage(i) {
    if (!st.running) return;
    var stage = window.CourtData.stages[i];
    if (!stage) { finish(); return; }

    st.stageIdx = i;
    st.stageStart = Date.now();
    st.picking = null;
    var ctx = ctxOf();
    st.lines = stage.make(ctx);
    st.li = 0;

    var kn = typeof stage.knowledge === 'function' ? stage.knowledge(ctx) : (stage.knowledge || []);
    var nxt = window.CourtData.stages[i + 1];

    call('onStage', {
      stage: stage,
      index: i,
      total: window.CourtData.stages.length,
      cam: camOf(stage.cam),
      knowledge: kn,
      nextName: nxt ? nxt.name : ''
    });

    await sleep(420);

    while (st.li < st.lines.length && st.running) {
      var line = st.lines[st.li++];
      if (line.pick) {
        await pickTurn(line, stage);
      } else if (line.ask) {
        await studentTurn(line, stage);
      } else {
        await systemTurn(line, stage, st.li, st.lines.length);
      }
    }

    if (!st.running) return;
    call('onStageEnd', { stage: stage, index: i });
    await sleep(300);
    runStage(i + 1);
  }

  async function systemTurn(line, stage, seq, total) {
    var spoken = call('speak', {
      who: line.who,
      text: line.text,
      ai: !!line.ai,
      mood: stage ? stage.id : '',
      seq: seq || 0,
      total: total || 0,
      stageName: stage ? stage.name : ''
    });
    var len = (line.text || '').length;

    /* 有朗读时跟着朗读走：最短 0.8 秒（字幕要看得到），上限只作看门狗，
       不再按 9.5 秒硬切——那样长句会读到一半就跳到下一句。 */
    if (spoken && typeof spoken.then === 'function') {
      await waitSpoken(spoken, Math.min(1600, 600 + len * 16), Math.min(38000, 3000 + len * 280));
      return;
    }
    /* 没有朗读时按"默读这段字需要多久"推进，比按字数匀速更接近真实阅读 */
    await skippable(Math.min(9000, 800 + len * 55));
  }

  /* 允许"再试一次"的台词：同一句只给一次机会，避免反复重答刷分 */
  var retried = [];

  /* ---------------- 学生回合 ---------------- */
  function pointsOf(key) {
    var c = st.c;
    if (key === 'opening') return ASK_POINTS_FALLBACK.opening;
    if (key === 'debate2') return (c.points[st.role].debate || []);
    if (key.indexOf('inquiry') === 0) {
      var idx = parseInt(key.replace('inquiry', ''), 10) || 0;
      var q = (c.inquiry || [])[idx];
      if (q) return [{ label: q.hint, kw: q.kw || [] }];
      return [];
    }
    var bag = c.points[st.role] || {};
    return bag[key] || [];
  }

  /* ---------------- 举证回合：从证据袋里挑证据 ----------------
     评分只看一件事：挑中的证据是不是指向你方主张的核心事实。
     全案卷宗都摊在桌上（对方提交的也在），"挑"本身就是一次判断——
     把不属于自己证明链的材料递上去，只会给对方留下质证空间。 */
  async function pickTurn(line, stage) {
    var c = st.c;
    var all = c.evidence.map(function (e) {
      var info = window.CourtData.evidenceInfo ? window.CourtData.evidenceInfo(c, e)
        : { kind: '书证', summary: e.prove || '' };
      return {
        no: e.no, name: e.name, kind: info.kind, summary: info.summary,
        good: e.side === st.role,
        point: e.prove,
        why: '它证明的不是你方主张的核心事实，递上去等于把质证的空间让给对方。'
      };
    });

    call('askEvidence', {
      kind: 'evidence',
      prompt: line.prompt || '现在由你方出示证据。',
      max: line.max || 2,
      evidence: all
    });

    var idx = await new Promise(function (res) { st.resolvePick = res; });
    st.resolvePick = null;
    if (!idx || !idx.length || !st.running) return;

    var items = idx.map(function (i) { return all[i]; }).filter(Boolean);
    var good = items.filter(function (e) { return e.good; }).length;
    var bad = items.length - good;
    var score = Math.max(20, Math.min(100, good * 50 - bad * 15));

    var goodNames = items.filter(function (e) { return e.good; })
      .map(function (e) { return e.name; }).join('、');
    var badNames = items.filter(function (e) { return !e.good; })
      .map(function (e) { return e.name; }).join('、');

    var explain;
    if (!bad) {
      explain = '两件都挑在点上：' + goodNames + '。它们直接指向你要证明的事实，' +
        '来源、形式也站得住，对方很难从关联性上做文章。';
    } else if (good) {
      explain = goodNames + ' 挑得准；' + badNames + ' 虽然也说明了一些情况，' +
        '但它证明的不是你方主张的核心事实——递上去反而给了对方质证的角度。' +
        '举证不是把材料都交出去，而是挑出能直接支撑自己主张的那几件。';
    } else {
      explain = badNames + ' 说的都是另一回事，和你方要证明的事实对不上。' +
        '举证的第一步是先想清楚"我要证明什么"，再回去找能证明它的材料。';
    }

    window.CourtStore.session.turns.push({
      stageId: stage.id,
      stageName: stage.name,
      key: 'evidence-pick',
      text: '［出示］' + items.map(function (e) { return e.no + ' ' + e.name; }).join('；'),
      score: score,
      hitLabels: items.filter(function (e) { return e.good; }).map(function (e) { return e.name; }),
      missLabels: items.filter(function (e) { return !e.good; }).map(function (e) { return e.name; }),
      dims: { express: 50, law: 50, procedure: 65, evidence: score, literacy: 60 },
      duration: Math.round((Date.now() - st.stageStart) / 1000),
      hintUsed: st.hintUsedThisTurn
    });

    await new Promise(function (res) {
      call('evidenceResult', {
        picks: items, score: score, explain: explain,
        onContinue: function () { res(); }
      });
    });
    /* 留一份给下一句的提示示范用：学生问"怎么说"时，
       示范句要引用他自己刚挑的那件证据，不能随手给个例子 */
    st.picking = items;
  }

  async function studentTurn(line, stage) {
    st.currentAsk = line;
    st.hintUsedThisTurn = false;
    st.hintLevelUsed = 0;

    if (line.choice) {
      call('askChoice', {
        prompt: line.text,
        hint: line.hint,
        guide: line.guide || null,
        options: line.choice,
        points: []
      });
    } else {
      call('askInput', {
        prompt: line.text,
        hint: line.hint,
        points: pointsOf(line.ask),
        level: st.level,
        askKey: line.ask
      });
    }

    var answer = await new Promise(function (res) { st.resolveAsk = res; });
    st.resolveAsk = null;
    st.awaiting = false;

    if (!answer || answer.type === 'skip') return;

    /* 选择题 */
    if (answer.type === 'choice') {
      var opt = line.choice[answer.index];
      window.CourtStore.session.choiceLog.push({ stage: stage.id, label: opt.label });
      window.CourtStore.session.turns.push({
        stageId: stage.id,
        stageName: stage.name,
        key: line.ask,
        text: '［选择］' + opt.label,
        score: opt.score,
        hitLabels: [], missLabels: [],
        dims: { express: 60, law: 40, procedure: opt.score, evidence: 50, literacy: 60 },
        duration: Math.round((Date.now() - st.stageStart) / 1000),
        hintUsed: st.hintUsedThisTurn
      });

      /* 不再用系统音念一遍"你的选择：……"——选中的那一项已经在卡片上高亮了，
         再念一遍只是把人从回应里拽出来。直接接审判长的回应。 */
      var rep = String(opt.reply || '').replace(/^审判长：/, '');
      var back = call('speak', { who: '审判长', text: rep });
      if (back && typeof back.then === 'function') {
        await waitSpoken(back, 700, 14000);
      } else {
        await skippable(Math.min(5200, 900 + rep.length * 60));
      }
      return;
    }

    /* 文本发言 */
    var pts = pointsOf(line.ask);
    var res = window.CourtEvaluator.evaluate(answer.text, pts, { stageId: line.ask, level: st.level });

    window.CourtStore.session.turns.push({
      stageId: stage.id,
      stageName: stage.name,
      key: line.ask,
      text: answer.text,
      score: res.score,
      hitLabels: res.hits,
      missLabels: res.miss,
      dims: res.dims,
      advice: res.advice,
      duration: Math.round((Date.now() - st.stageStart) / 1000),
      hintUsed: st.hintUsedThisTurn
    });

    /* 学生发言：卡片上原样展示学生写的原文，耳朵里听到的是这个角色
       预录的一句收束句。原来是把整段原文交给系统合成音去念——音色不对、
       语速不对，一句话十几秒，学生点了「继续」它还在响，会压到下一环节。 */
    var tail = window.CourtData.closingOf ? window.CourtData.closingOf(stage.id)
      : { kind: 'say', text: '' };
    var spoken = call('speak', {
      who: st.c.parties[st.role].name,   /* 用角色本人音色，不是系统音 */
      label: window.CourtData.nameOf(st.c, st.role) + '（你）',
      text: tail.text,
      say: answer.text,
      me: true,
      mood: stage.id
    });
    /* 收束句很短，等它读完（学生随时点「继续」可以打断，它会立刻停） */
    if (spoken && typeof spoken.then === 'function') {
      await waitSpoken(spoken, 500, 9000);
    } else {
      await sleep(700);
    }

    /* 低分给一次重答的机会：同一处发言可以重写一遍，不推进环节。
       每句台词只放开一次，否则学生可以一直重答刷分。 */
    var canRetry = retried.indexOf(line) < 0 && res.score < 75;

    var act = await new Promise(function (res2) {
      call('showFeedback', {
        result: res,
        points: pts,
        text: answer.text,
        onContinue: function () { res2('next'); },
        onRetry: canRetry ? function () { res2('retry'); } : null
      });
    });

    if (act === 'retry') {
      /* 刚才那一回合的记录与评分一并撤销，重答后按新答案计分 */
      retried.push(line);
      window.CourtStore.session.turns.pop();
      return studentTurn(line, stage);
    }
  }

  /* ---------------- 对外操作 ---------------- */
  function submit(text) {
    if (!st.resolveAsk) return false;
    var t = String(text || '').trim();
    if (!t) return false;
    st.resolveAsk({ type: 'text', text: t });
    st.awaiting = false;
    return true;
  }

  function choose(index) {
    if (!st.resolveAsk) return false;
    st.resolveAsk({ type: 'choice', index: index });
    st.awaiting = false;
    return true;
  }

  /* 证据袋提交：只把选中的下标交回引擎，评分在这里做 */
  function submitPick(idx) {
    if (!st.resolvePick) return false;
    st.resolvePick((idx || []).slice());
    return true;
  }

  function drop() {
    if (!st.resolveAsk) return false;
    st.resolveAsk({ type: 'skip' });
    st.awaiting = false;
    return true;
  }

  /* 提示：逐级递进，记录使用次数 */
  function useHint() {
    var line = st.currentAsk;
    if (!line || !line.hint) return null;
    var idx = Math.min(2, st.hintLevelUsed);
    var text = line.hint[['l1', 'l2', 'l3'][idx]] || line.hint.l3 || '';
    if (!line.choice) st.hintLevelUsed++;
    window.CourtStore.session.hintsUsed++;
    st.hintUsedThisTurn = true;
    return {
      level: Math.min(3, st.hintLevelUsed),
      text: fillPick(text),
      max: 3
    };
  }

  /* {PICK} → 学生刚才真正选中的那件证据。
     示范句如果给的是别的证据，学生照着念反而对不上自己已出示的材料。 */
  function fillPick(text) {
    if (!text || text.indexOf('{PICK}') < 0) return text;
    var e = (st.picking || [])[0];
    if (!e) return text.replace(/\{PICK\}/g, '证一，……（名称），由本方提交，证明……');
    return text.replace(/\{PICK\}/g,
      e.no + '，' + e.name + '，由本方提交，证明' + String(e.point || '……').replace(/（[^）]*）/g, '').trim() + '。');
  }

  function resetHint() { st.hintLevelUsed = 0; }

  /* ---------------- 收尾 ---------------- */
  function finish() {
    st.running = false;
    var s = window.CourtStore.session;
    s.endedAt = new Date().toISOString();

    var turns = s.turns || [];
    var wSum = 0, sSum = 0;
    var dimAcc = { express: 0, law: 0, procedure: 0, evidence: 0, literacy: 0 };
    var dSum = 0;

    turns.forEach(function (t) {
      var w = WEIGHT[t.stageId] || 1;
      wSum += w;
      sSum += t.score * w;
      dSum += w;
      Object.keys(dimAcc).forEach(function (k) {
        dimAcc[k] += (t.dims && t.dims[k] ? t.dims[k] : 50) * w;
      });
    });

    var total = wSum ? Math.round(sSum / wSum) : 0;

    var DIM_NAME = {
      express: '语言表达',
      law: '法律知识',
      procedure: '程序理解',
      evidence: '证据意识',
      literacy: '法治素养'
    };

    var dims = {};
    Object.keys(dimAcc).forEach(function (k) {
      dims[k] = { name: DIM_NAME[k], value: dSum ? Math.round(dimAcc[k] / dSum) : 0 };
    });

    var duration = Math.round((Date.now() - st.startedAt) / 1000);

    var record = {
      id: 'R' + Date.now(),
      caseId: st.c.id,
      caseTitle: st.c.title,
      caseType: st.c.type,
      grade: st.c.grade,
      roleName: window.CourtData.nameOf(st.c, st.role),
      role: st.role,
      level: st.level,
      levelName: (window.CourtData.levels[st.level] || {}).name,
      startedAt: s.startedAt,
      endedAt: s.endedAt,
      duration: duration,
      total: total,
      dims: dims,
      hintsUsed: s.hintsUsed,
      turns: turns,
      judgment: st.c.judgment,
      learn: st.c.learn,
      recommendation: recommend(total, dims, s.hintsUsed)
    };

    window.CourtStore.save(record);
    call('showReport', record);
    return record;
  }

  function recommend(total, dims, hints) {
    var arr = [];
    var sorted = Object.keys(dims).map(function (k) { return { k: k, v: dims[k].value }; })
      .sort(function (x, y) { return x.v - y.v; });

    var weak = sorted[0], strong = sorted[sorted.length - 1];
    if (strong && strong.v >= 70) arr.push('优势维度：' + dims[strong.k].name + '（' + strong.v + '），可以尝试更高难度或换一个角色再练一次。');
    if (weak && weak.v < 60) arr.push('待提升：' + dims[weak.k].name + '（' + weak.v + '）。建议对照本次"遗漏要点"逐条补写一遍陈述稿。');
    if (hints >= 4) arr.push('本次使用提示 ' + hints + ' 次，说明独立思考的空间还很大。下次先自己写要点，再看提示。');
    if (total >= 75) arr.push('整体表现良好：要点、法条、结构三者基本齐备。');
    else if (total >= 60) arr.push('整体表现合格：事实说清了，法律依据和论证结构还可以更紧。');
    else arr.push('建议先读一遍"法律知识窗"里的三条核心法条，再来一次。庭审表达是可以练出来的。');
    return arr;
  }

  return {
    start: start,
    submit: submit,
    choose: choose,
    submitPick: submitPick,
    drop: drop,
    useHint: useHint,
    resetHint: resetHint,
    finish: finish,
    state: st,
    skipLine: skipLine,
    canSkip: canSkip,
    isAwaiting: function () { return !!st.resolveAsk; }
  };
})();
