/* ============================================================
   evaluator.js — 发言评分与即时反馈
   ------------------------------------------------------------
   评分维度：要点覆盖 60 + 法条运用 15 + 表达结构 15 + 表达规范 10
   评分用于形成性评价，不用于甄别或排名。
   ============================================================ */

window.CourtEvaluator = (function () {

  var NEG = /[不没无未非别勿]/;

  function norm(s) {
    return String(s || '')
      .replace(/[\s\u3000]/g, '')
      .replace(/[，。、；：""''「」（）()《》!！?？.,;:~—-]/g, '');
  }

  /* 关键词命中（带否定前缀过滤，降低"我不认可赔偿"误判"赔偿"的概率） */
  function hitKw(text, kw) {
    var t = norm(text);
    var k = norm(kw);
    if (!k || !t) return false;
    if (NEG.test(k)) return t.indexOf(k) !== -1;
    var from = 0, idx;
    while ((idx = t.indexOf(k, from)) !== -1) {
      var pre = t.slice(Math.max(0, idx - 3), idx);
      if (!NEG.test(pre)) return true;
      from = idx + k.length;
    }
    return false;
  }

  /* 结构连接词 */
  var STRUCT = ['第一', '第二', '第三', '首先', '其次', '再次', '最后', '综上', '因此', '所以', '据此', '一方面', '另一方面', '总之', '综上所'];
  /* 礼貌与法庭用语 */
  var POLITE = ['审判长', '法庭', '请', '谢谢', '对不起', '抱歉', '尊重', '理解', '愿意', '恳请', '请法庭'];
  /* 法律术语（加分项） */
  var TERMS = ['过错', '过失', '故意', '因果关系', '举证责任', '证明责任', '证据', '真实性', '合法性', '关联性',
    '抗辩', '免责', '补偿', '赔偿', '侵权', '名誉权', '正当防卫', '防卫过当', '刑事责任年龄', '未成年',
    '从轻', '减轻', '缓刑', '自首', '退赔', '谅解', '诉讼请求', '争议焦点', '社会评价', '安全保障义务',
    '保管义务', '注意义务', '非法占有', '暴力', '胁迫', '当场', '数额较大', '多次'];
  /* 责任与认识（法治素养） */
  var LITERACY = ['责任', '认识到', '悔', '改正', '承担', '依法', '权利', '义务', '尊重', '公平', '规则', '教育'];

  function countOf(text, arr) {
    var n = 0;
    arr.forEach(function (w) { if (text.indexOf(w) !== -1) n++; });
    return n;
  }

  function lawRefCount(text) {
    var m = text.match(/第[一二三四五六七八九十百千零〇0-9]{1,6}条/g);
    var c = m ? m.length : 0;
    if (/民法典|刑法|刑事诉讼法|民事诉讼法|未成年人保护法|预防未成年人犯罪法/.test(text)) c += 1;
    return c;
  }

  function evidenceRefCount(text) {
    var m = text.match(/证\s?[一二三四五六七八九十\d]{1,3}/g);
    var c = m ? m.length : 0;
    if (/证据/.test(text)) c += 1;
    return c;
  }

  /* 要点覆盖判定：
     「元」「证明」「原因」这类一到二字的通用词命中不能单独算覆盖，
     否则只要提到「元」就会被判为「说明了具体金额」，反馈会失真。
     规则：命中一个 3 字及以上的关键词，或同时命中两个短关键词，才算覆盖。 */
  function pointCovered(raw, p) {
    var kws = p.kw || [];
    var hitN = 0, strongN = 0;
    for (var i = 0; i < kws.length; i++) {
      if (hitKw(raw, kws[i])) {
        hitN++;
        if (norm(kws[i]).length >= 3) strongN++;
      }
    }
    return strongN >= 1 || hitN >= 2;
  }

  /* 主评分函数 */
  function evaluate(text, points, opts) {
    opts = opts || {};
    var raw = String(text || '').trim();
    var len = norm(raw).length;
    var pts = points || [];

    var hits = [], miss = [];
    pts.forEach(function (p) {
      if (pointCovered(raw, p)) hits.push(p.label); else miss.push(p.label);
    });

    var coverRate = pts.length ? hits.length / pts.length : 0.5;

    /* 字数得分：60 字以上视为充分 */
    var lenScore = Math.min(1, len / 60);

    var lawN = lawRefCount(raw);
    var termN = countOf(raw, TERMS);
    var structN = countOf(raw, STRUCT);
    var politeN = countOf(raw, POLITE);
    var litN = countOf(raw, LITERACY);
    var evN = evidenceRefCount(raw);

    var base = coverRate * 60;
    var lawBonus = Math.min(15, lawN * 6 + Math.min(9, termN * 1.5));
    var expressBonus = Math.min(15, lenScore * 9 + Math.min(8, structN * 2.5));
    var politeBonus = Math.min(10, politeN * 2.5 + Math.min(4, litN));

    var score = Math.round(base + lawBonus + expressBonus + politeBonus);

    /* 过短惩罚 */
    if (len < 12) score = Math.round(score * 0.5);
    if (len === 0) score = 0;
    score = Math.max(0, Math.min(100, score));

    /* 维度（0-100） */
    var dims = {
      express: Math.round(Math.min(100, 35 + lenScore * 45 + Math.min(20, structN * 5))),
      law: Math.round(Math.min(100, 25 + lawN * 18 + Math.min(40, termN * 5))),
      procedure: Math.round(Math.min(100, 40 + coverRate * 50 + (politeN ? 8 : 0))),
      evidence: Math.round(Math.min(100, 30 + evN * 16 + (coverRate * 30))),
      literacy: Math.round(Math.min(100, 35 + Math.min(45, litN * 9) + (politeN ? 12 : 0)))
    };

    /* 环节侧重：不同环节对维度的说明力不同 */
    if (opts.stageId === 'evidence') { dims.evidence = Math.min(100, dims.evidence + 12); }
    if (opts.stageId === 'debate') { dims.law = Math.min(100, dims.law + 8); }
    if (opts.stageId === 'final') { dims.literacy = Math.min(100, dims.literacy + 10); }

    /* 反馈语 */
    var advice = [];
    if (len === 0) {
      advice.push('本次没有形成发言。可以先点"提示"，看看这一环节法庭想听什么。');
    } else if (len < 15) {
      advice.push('发言只有 ' + len + ' 字，太短了。法庭需要听到具体事实或明确理由，建议展开到 40 字以上。');
    } else if (coverRate >= 0.85) {
      advice.push('要点覆盖完整，表达有条理——这正是法庭上有效的陈述方式。');
    } else if (coverRate >= 0.5) {
      advice.push('已覆盖大部分要点，还差一些细节。');
    } else {
      advice.push('这次只覆盖了 ' + hits.length + ' / ' + pts.length + ' 个要点，关键内容有遗漏。');
    }
    if (miss.length && len > 0) {
      advice.push('还可以补充：' + miss.join('；') + '。');
    }
    if (len > 20 && lawN === 0 && (opts.stageId === 'debate' || opts.stageId === 'statement')) {
      advice.push('没有引用法律依据。试着说出条文编号（如"民法典第一千一百六十五条"），论证会更有分量。');
    }
    if (opts.stageId === 'cross' && evN === 0) {
      advice.push('质证时最好指明具体是哪一份证据，并落到真实性、合法性、关联性中的一点。');
    }
    if (len > 240) {
      advice.push('发言较长，法庭上建议更精炼：一个观点一句话，重点先行。');
    }

    return {
      score: score,
      len: len,
      coverRate: coverRate,
      hits: hits,
      miss: miss,
      dims: dims,
      advice: advice,
      lawN: lawN,
      termN: termN
    };
  }

  return {
    evaluate: evaluate,
    hitKw: hitKw,
    /* 供界面做要点高亮用 */
    checkPoint: function (text, point) {
      return (point.kw || []).some(function (k) { return hitKw(text, k); });
    }
  };
})();
