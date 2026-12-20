/* ============================================================
   stages.js — 庭审流程引擎的数据定义
   ------------------------------------------------------------
   八个环节固定：开庭准备 → 本方陈述 → 对方陈述 → 举证质证
   → 法庭询问 → 法庭辩论 → 最后陈述 → 评议宣判
   每个环节由若干"脚本行"组成：
     { who, text }        系统人物台词
     { ask: 'key' }       轮到学生发言，key 对应案例 points 中的要点组
     { ask:'key', choice } 学生做选择，选项带回应
   ============================================================ */

window.CourtData = window.CourtData || {};

/* ---------------- 称谓工具 ---------------- */
CourtData.titleOf = function (caseObj, side) {
  if (caseObj.type === 'criminal') return side === 'a' ? '被害人' : '被告人';
  return side === 'a' ? '原告' : '被告';
};

/* 姓名本身可能已带括注（如「李某（文具店店主）」），再套括号会变成双重括号 */
CourtData.shortName = function (s) {
  return String(s == null ? '' : s).replace(/（[^）]*）|\([^)]*\)/g, '').trim();
};

/* 「被害人·李某」这种统一写法，避免各处自行拼接出括号套括号 */
CourtData.nameOf = function (caseObj, side) {
  var p = caseObj.parties[side];
  if (!p) return CourtData.titleOf(caseObj, side);
  var sn = CourtData.shortName(p.name);
  return CourtData.titleOf(caseObj, side) + (sn ? '·' + sn : '');
};

/* ---------------- 难度分级 ---------------- */
CourtData.levels = {
  1: {
    key: 1, name: '入门', grade: '七年级',
    desc: '具体示范 + 要点清单，可反复修改后提交',
    showChecklist: true,  // 直接显示要点清单
    showKeywords: true,   // 显示关键词胶囊
    passScore: 45         // 本档达到即视为合格
  },
  2: {
    key: 2, name: '进阶', grade: '八年级',
    desc: '给出要点方向与关键词提示，需自行组织语言',
    showChecklist: false,
    showKeywords: true,
    passScore: 55
  },
  3: {
    key: 3, name: '挑战', grade: '九年级',
    desc: '仅给任务目标，需完整论证并应对法官追问',
    showChecklist: false,
    showKeywords: false,
    passScore: 65
  }
};

/* ---------------- 提示3 的示范句 ---------------- */
/* 示范句集中在 js/data/hint-demos.js，按「案例|立场|点位」查表；
   查不到时返回空串，由各环节回落原来的通用模板，缺文件也不会崩。 */
function demoOf(ctx, point) {
  return (window.CourtData.demoOf && window.CourtData.demoOf(ctx.c, ctx.role, point)) || '';
}

/* ---------------- 环节定义 ---------------- */
/* 每个 make 函数接收 ctx：{ c, me, other, role, otherRole, T(role) } */
CourtData.stages = [

  /* ===== 1 开庭准备 ===== */
  {
    id: 'opening',
    name: '开庭准备',
    short: '开庭',
    who: '书记员 · 审判长',
    cam: 'wide',
    goal: '核对身份、宣布合议庭组成，回答是否申请回避',
    knowledge: function (ctx) {
      return ctx.c.type === 'criminal'
        ? ['pro-285', 'min-110', 'tip:opening']
        : ['pro-civ-67', 'civ-19', 'tip:opening'];
    },
    make: function (ctx) {
      var c = ctx.c;
      var sn = window.CourtData.shortName;
      var brief = c.type === 'civil'
        ? '原告' + sn(c.parties.a.name) + '与被告' + sn(c.parties.b.name) + c.cause
        : '被告人' + sn(c.parties.b.name) + c.cause;
      /* 顺序对齐真实庭审（也是参考课件的顺序）：书记员宣读纪律并请审判长入庭
         → 审判长宣布开庭、核对到庭情况（播报，不要求学生报身份）
         → 询问是否申请回避（学生第一次作答）
         → 进入法庭调查。
         原先把"核对身份"做成一整段发言任务，书记员刚说完入庭就弹出输入框，
         学生还没听到开庭宣告就被要求说话，顺序是反的。 */
      return [
        {
          who: '书记员',
          text: '请旁听人员保持安静、关闭通讯工具。庭审期间未经法庭许可，不得录音、录像、摄影，不得随意走动或发言。全体起立，请审判长、审判员入庭。'
        },
        {
          who: '审判长',
          text: '请坐。现在开庭。'
        },
        {
          who: '审判长',
          text: '本庭今天依法' + (c.type === 'civil' ? '公开' : '不公开') +
            '审理' + brief + '一案。合议庭由三人组成，书记员担任记录，' +
            '双方当事人及其法定代理人均已到庭核对身份，诉讼权利已书面告知。'
        },
        /* 有第三人参加诉讼的案件（如校园欺凌案中的学校）：由审判长宣告第三人到庭。
           引擎只有 a/b 两个可扮演席位，第三人的答辩意见与证据以书面形式在卷、
           由审判长一并说明，学生在举证质证与辩论中照样可以对其发表意见。 */
        ...(c.parties.c ? [{
          who: '审判长',
          text: '本案第三人' + sn(c.parties.c.name) + '经法庭通知到庭，其答辩意见与证据已提交法庭并记录在卷，本案一并审理。'
        }] : []),
        {
          who: '审判长',
          text: '当事人对合议庭组成人员、书记员是否申请回避？',
          ask: 'opening',
          choice: [
            {
              label: '不申请回避',
              reply: '不申请回避，记录在案。',
              score: 100
            },
            {
              label: '申请回避',
              reply: '请说明申请回避的理由。……经审查，你提出的理由不属于法定回避情形，本庭决定驳回回避申请，庭审继续进行。如对决定不服，可以申请复议一次。',
              score: 70
            }
          ],
          /* 「小提示」弹层：只讲制度，不改动选择流程 */
          guide: {
            title: '回避制度 · 30 秒看懂',
            intro: '回避就是：办案的人如果跟这个案子或者某一方有关系，可以请他退出本案，换人来办。目的是让审理不带偏向。',
            items: [
              '能对谁提：合议庭成员（审判长、审判员）、书记员，以及鉴定人、翻译人员。',
              '什么情况下提：他是本案当事人或当事人的近亲属；本案的处理结果与他有利害关系；他与当事人有其他关系，可能影响公正审理。',
              '怎么提：要说出具体理由，由法庭审查；对驳回的决定不服，可以申请复议一次。',
              '不提也没关系：不影响你后面陈述、举证、质证、辩论和最后陈述的权利。'
            ],
            tip: '本案合议庭成员与双方都没有利害关系，也没有人提出具体理由，所以规范回答是「不申请回避」。'
          },
          hint: {
            l1: '回避是指认为审判人员与案件有利害关系、可能影响公正审理时，申请其退出本案。没有具体理由的，选"不申请回避"。',
            l3: demoOf(ctx, 'opening') || '本案没有需要回避的情形，规范表述是：「不申请回避。」'
          }
        },
        { who: '审判长', text: '现在进入法庭调查。' }
      ];
    }
  },

  /* ===== 2 本方陈述 ===== */
  {
    id: 'statement',
    name: '本方陈述',
    short: '陈述',
    who: '审判长 · 当事人',
    cam: 'self',
    goal: '把"要什么"和"为什么"说清楚：请求 + 事实 + 理由',
    knowledge: function (ctx) {
      return ctx.role === 'a' ? ['pro-civ-67', 'tip:claim'] : ['civ-1165', 'tip:defense'];
    },
    make: function (ctx) {
      var isCrim = ctx.c.type === 'criminal';
      var lead = isCrim
        ? (ctx.role === 'b'
          ? '被告人' + ctx.me.name + '，现在由你就起诉书指控的事实进行陈述。你可以承认，也可以提出异议，但必须如实陈述。'
          : '现在由被害人' + ctx.me.name + '就案件事实进行陈述。')
        : (ctx.role === 'a'
          ? '现在由原告' + ctx.me.name + '陈述诉讼请求及事实理由。'
          : '现在由被告' + ctx.me.name + '进行答辩。你可以承认、部分承认或者否认原告的诉讼请求。');
      var askTip = ctx.role === 'a'
        ? (isCrim ? '请围绕案件经过、你的损失与请求展开。' : '请围绕请求的内容、事实依据与法律依据展开。')
        : (isCrim ? '请就起诉书指控的事实作出说明，可以承认、否认或提出异议。' : '请针对原告的请求作出承认、部分承认或否认，并说明理由。');
      return [
        { who: '审判长', text: lead },
        {
          who: '审判长',
          text: askTip,
          ask: 'claim',
          hint: {
            l1: isCrim
              ? '先说清事实经过（时间、地点、行为、结果），再表明你对指控的态度。'
              : (ctx.role === 'a'
                ? '先说"要什么"（诉讼请求），再说"为什么"（事实与理由），最后说"依据什么"（法律）。'
                : '先表明对原告请求的态度（承认、部分承认或否认），再说明理由与依据。'),
            l3: demoOf(ctx, 'claim') || ('（示范）' + (ctx.c.type === 'civil'
              ? (ctx.role === 'a'
                ? '「我方请求判令' + ctx.other.name + '……，并承担本案诉讼费用。事实与理由是：……。依据民法典的相关规定，请求法庭依法支持我方诉请。」'
                : '「对原告的诉讼请求，我方部分承认。事故确实发生，但……。依据民法典的相关规定，赔偿数额应按……计算。」')
              : '「对起诉书指控的事实，我……。事情经过是……。我认识到……，请求法庭依法处理。」'))
          }
        }
      ];
    }
  },

  /* ===== 3 对方陈述 ===== */
  {
    id: 'response',
    name: '对方陈述',
    short: '答辩',
    who: '对方当事人',
    cam: 'other',
    goal: '听清对方的主张与理由，找出可以反驳的薄弱点',
    knowledge: ['tip:defense'],
    make: function (ctx) {
      var isCrim = ctx.c.type === 'criminal';
      var lead = isCrim
        ? (ctx.role === 'b'
          ? '现在由被害人' + ctx.other.name + '就案件事实陈述意见。'
          : '现在由被告人' + ctx.other.name + '就起诉书指控的事实进行陈述。')
        : (ctx.role === 'a'
          ? '现在由被告' + ctx.other.name + '进行答辩。'
          : '现在由原告' + ctx.other.name + '陈述诉讼请求及事实理由。');
      var aiKey = ctx.role === 'a' ? 'b' : 'a';
      /* 民事是"委托诉讼代理人"，刑事被告人委托的是"辩护人"、被害人委托的是"诉讼代理人" */
      var agentTitle = isCrim
        ? (ctx.otherRole === 'b' ? '辩护人' : '诉讼代理人')
        : '委托诉讼代理人';
      /* 原来这一行写的是"（由系统代为陈述）"——舞台提示被当成台词念了出来，
         而且配音用的是学生自己的音色，听起来像是自己在替对方说话。
         改成本人身份报到的正式发言。 */
      var agentSay = isCrim
        ? (ctx.otherRole === 'b'
          ? '审判长，我是被告人' + ctx.other.name + '的辩护人，现发表辩护意见。'
          : '审判长，我是被害人' + ctx.other.name + '的诉讼代理人，现发表代理意见。')
        : '审判长，我是' + ctx.T(ctx.otherRole) + ctx.other.name + '的委托诉讼代理人，现就本案发表' +
          (ctx.otherRole === 'b' ? '答辩' : '代理') + '意见。';
      return [
        { who: '审判长', text: lead },
        { who: agentTitle, text: agentSay },
        { who: ctx.other.name, text: ctx.c.ai[aiKey].claim, ai: true },
        { who: '审判长', text: '本庭归纳本案争议焦点如下：' + ctx.c.issues.map(function (s, i) { return '（' + '一二三四五'[i] + '）' + s; }).join('') + '法庭调查和辩论将围绕上述焦点进行。' }
      ];
    }
  },

  /* ===== 4 举证质证 ===== */
  {
    id: 'evidence',
    name: '举证质证',
    short: '举证',
    who: '双方当事人 · 审判长',
    cam: 'wide',
    goal: '出示自己的证据，并对对方的证据从真实性、合法性、关联性提出意见',
    knowledge: function (ctx) {
      /* 民事讲民诉法证据种类，刑事讲刑诉法证据种类，不能互相串用 */
      return ctx.c.type === 'criminal'
        ? ['pro-50', 'tip:evidence']
        : ['pro-civ-66', 'pro-civ-67', 'tip:evidence'];
    },
    make: function (ctx) {
      var theirs = ctx.c.evidence.filter(function (e) { return e.side !== ctx.role; });
      var aiKey = ctx.role === 'a' ? 'b' : 'a';
      return [
        { who: '审判长', text: '现在进行举证质证。' + ctx.T(ctx.role) + '方，请出示你方的证据。' },
        /* 先让学生自己从证据袋里挑出要出示的（对应参考课件的证据选择交互），
           再就挑出来的这几件说明证明目的——选证据本身就是一次判断。 */
        {
          pick: 'evidence',
          max: 2,
          prompt: '现在由你方出示证据。'
        },
        {
          who: '审判长',
          text: '请就你方出示的证据，逐份说明名称、来源和所要证明的事实。',
          ask: 'evidence',
          hint: {
            l1: '每份证据说三句话：叫什么、从哪来、证明什么。不要只说"我有证据"。',
            /* 示范句按案例写死（含具体证据编号），便于逐条配音；
               {PICK} 仍保留在旧模板里作为兜底 */
            l3: demoOf(ctx, 'evidence') || '（示范）「{PICK}」'
          }
        },
        /* 一方举证后，对方当场质证——这才叫"举证质证"，否则只有举证没有质证 */
        { who: '审判长', text: '下面由' + ctx.T(ctx.otherRole) + '方对你方提交的证据发表质证意见。' },
        { who: ctx.other.name, text: ctx.c.ai[aiKey].cross, ai: true },
        { who: '审判长', text: '下面由' + ctx.T(ctx.otherRole) + '方出示证据。' },
        { who: ctx.other.name, text: ctx.c.ai[aiKey].evidence, ai: true },
        {
          who: '审判长',
          text: '现在由你方对对方证据发表质证意见。请围绕真实性、合法性、关联性三点进行。',
          ask: 'cross',
          hint: {
            l1: '可说的有四类：不认可真实性、不认可合法性、不认可关联性、认可但对证明目的有异议。至少要针对一份证据表态。',
            l3: demoOf(ctx, 'cross') || ('（示范）「对' + (theirs[0] ? theirs[0].no + '（' + theirs[0].name + '）' : '对方证据') + '，我方对其关联性有异议：该证据只能证明……，不能证明本案争议的……，请求法庭不予采信。」')
          }
        },
        { who: '审判长', text: '双方提交的证据，本庭将结合庭审情况综合认定。' }
      ];
    }
  },

  /* ===== 5 法庭询问 ===== */
  {
    id: 'inquiry',
    name: '法庭询问',
    short: '询问',
    who: '审判长 · 当事人',
    cam: 'bench',
    goal: '如实回答法官的提问，补足此前陈述中遗漏或含糊的部分',
    knowledge: function (ctx) {
      return ctx.c.type === 'criminal' ? ['pro-12'] : ['pro-civ-67'];
    },
    make: function (ctx) {
      var qs = ctx.c.inquiry || [];
      var out = [{ who: '审判长', text: '下面本庭就有关事实向当事人发问，请如实回答。' }];
      qs.forEach(function (q, i) {
        out.push({
          who: '审判长',
          text: '第' + (i + 1) + '问：' + q.q,
          ask: 'inquiry' + i,
          hint: {
            l1: q.hint,
            l3: demoOf(ctx, 'inquiry' + i) || ('（作答要点）' + q.hint)
          }
        });
      });
      out.push({ who: '审判长', text: '当事人对法庭询问的回答，已记入笔录。' });
      return out;
    }
  },

  /* ===== 6 法庭辩论 ===== */
  {
    id: 'debate',
    name: '法庭辩论',
    short: '辩论',
    who: '双方当事人',
    cam: 'self',
    goal: '亮观点、摆事实、讲法律、作结论，正面回应对方的漏洞',
    knowledge: function (ctx) {
      return ctx.c.type === 'criminal' ? ['pro-198', 'tip:debate'] : ['pro-civ-141', 'tip:debate'];
    },
    make: function (ctx) {
      return [
        { who: '审判长', text: '法庭调查结束，现在进行法庭辩论。' + ctx.T(ctx.role) + '方先发表辩论意见。' },
        {
          who: '审判长',
          text: '请围绕争议焦点，就行为定性、责任划分、法律适用发表意见。',
          ask: 'debate',
          hint: {
            l1: '三段式：先亮明结论，再用证据编号支撑，最后落到法条上。不要重复陈述阶段说过的话。',
            l3: demoOf(ctx, 'debate') || ('（示范）「我方认为，' + ctx.c.issues[0] + '——答案是肯定的。第一，证据×已经证明……；第二，对方未能举证证明……；第三，依据……的规定，应当……。请求法庭支持我方意见。」')
          }
        },
        { who: '审判长', text: '下面由' + ctx.T(ctx.otherRole) + '方发表辩论意见。' },
        { who: ctx.other.name, text: ctx.c.ai[ctx.role === 'a' ? 'b' : 'a'].debate, ai: true },
        {
          who: '审判长',
          text: '双方可以互相辩论。你方是否还有补充意见？',
          ask: 'debate2',
          hint: {
            l1: '这一轮只做一件事：针对对方刚才最薄弱的那句话，做一次精准反驳。不要重复己方全部观点。',
            l3: demoOf(ctx, 'debate2') || '（示范）「对方提出……，但我方认为这一主张缺乏证据支撑：……。请求法庭注意这一关键差异。」'
          }
        },
        { who: '审判长', text: '辩论终结。' }
      ];
    }
  },

  /* ===== 7 最后陈述 ===== */
  {
    id: 'final',
    name: '最后陈述',
    short: '陈述',
    who: '当事人',
    cam: 'self',
    goal: '表达对事实的态度、对行为的认识、对处理的请求',
    knowledge: function (ctx) {
      return ctx.c.type === 'criminal' ? ['pro-198', 'tip:final'] : ['pro-civ-141', 'tip:final'];
    },
    make: function (ctx) {
      var isCrim = ctx.c.type === 'criminal';
      return [
        {
          who: '审判长',
          text: isCrim && ctx.role === 'b'
            ? '被告人' + ctx.me.name + '，依照法律规定，你有最后陈述的权利。你可以就案件事实、自己的认识以及对处理的请求作最后陈述。'
            : ctx.T(ctx.role) + ctx.me.name + '，请作最后陈述。'
        },
        {
          who: '审判长',
          text: '本庭提醒：最后陈述不是再次辩论，请简要表达你的态度。',
          ask: 'final',
          hint: {
            l1: '三句话结构：我对事实的态度 → 我对行为的认识 → 我对处理的请求。',
            l3: demoOf(ctx, 'final') || '（示范）「通过今天的庭审，我认识到……。我愿意承担相应的责任，也希望能有机会改正。请求法庭依法公正处理。」'
          }
        },
        /* 最后陈述也是双向的：你说了，对方也要说，之后才休庭评议 */
        { who: '审判长', text: '现在由' + ctx.T(ctx.otherRole) + '方作最后陈述。' },
        { who: ctx.other.name, text: ctx.c.ai[ctx.role === 'a' ? 'b' : 'a'].final, ai: true },
        { who: '审判长', text: '最后陈述结束。现在休庭，合议庭进行评议。' }
      ];
    }
  },

  /* ===== 8 评议宣判 ===== */
  {
    id: 'judgment',
    name: '评议与宣判',
    short: '宣判',
    who: '审判长',
    cam: 'bench',
    goal: '听懂判决结果与说理过程，对照自己的判断找出差距',
    knowledge: ['tip:judgment'],
    make: function (ctx) {
      return [
        { who: '书记员', text: '全体起立。' },
        {
          who: '审判长',
          text: '现在宣判。本院认为：' + ctx.c.judgment.reasoning.join(' ') + '依照相关法律规定，判决如下——' + ctx.c.judgment.result
        },
        {
          who: '审判长',
          text: ctx.c.type === 'civil'
            ? '如不服本判决，可在判决书送达之日起十五日内向本院递交上诉状，上诉于上一级人民法院。现在闭庭。'
            : '如不服本判决，可在接到判决书的第二日起十日内提出上诉。现在闭庭。'
        }
      ];
    }
  }
];

/* ---------------- 流程与提示 ---------------- */
CourtData.stageIndex = function (id) {
  for (var i = 0; i < CourtData.stages.length; i++) {
    if (CourtData.stages[i].id === id) return i;
  }
  return -1;
};
