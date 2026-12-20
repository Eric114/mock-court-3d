/* ============================================================
   report.js — 学习报告渲染
   ============================================================ */

window.CourtReport = (function () {

  var $ = function (id) { return document.getElementById(id); };
  var current = null;

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function fmtTime(sec) {
    var m = Math.floor(sec / 60), s = sec % 60;
    return m > 0 ? m + ' 分 ' + s + ' 秒' : s + ' 秒';
  }

  function levelOf(score) {
    if (score >= 85) return '优秀';
    if (score >= 70) return '良好';
    if (score >= 55) return '合格';
    return '待提升';
  }

  function render(record) {
    current = record;
    var dims = record.dims || {};
    var keys = ['express', 'law', 'procedure', 'evidence', 'literacy'];
    var cls = { express: 'c1', law: 'c2', procedure: 'c3', evidence: 'c4', literacy: 'c5' };

    $('report-subtitle').textContent =
      record.caseTitle + '｜' + record.roleName + '｜' + record.levelName + '｜用时 ' + fmtTime(record.duration);

    var dimHtml = keys.map(function (k) {
      var d = dims[k] || { name: k, value: 0 };
      return '<div class="dim-row">' +
        '<div class="dr-head"><span class="dr-name">' + esc(d.name) + '</span>' +
        '<span class="dr-val">' + d.value + '</span></div>' +
        '<div class="bar"><i class="' + cls[k] + '" style="width:' + d.value + '%"></i></div>' +
        '</div>';
    }).join('');

    var turns = record.turns || [];
    var scored = turns.filter(function (t) { return t.score !== undefined && t.score !== null; });
    var avgCover = 0;
    if (scored.length) {
      var totalHit = 0, totalPt = 0;
      scored.forEach(function (t) {
        var h = (t.hitLabels || []).length, m = (t.missLabels || []).length;
        totalHit += h; totalPt += h + m;
      });
      avgCover = totalPt ? Math.round(totalHit / totalPt * 100) : 0;
    }

    /* 环节内的"这一步在做什么"。开庭准备的第一处作答现在是回避，
       不再是核对身份（核对已改为审判长播报，见 stages.js）。 */
    var SUB = {
      opening: '回避申请', opening2: '回避', claim: '陈述／答辩', evidence: '举证说明',
      'evidence-pick': '举证选证',
      cross: '质证', inquiry0: '法官询问一', inquiry1: '法官询问二',
      debate: '辩论', debate2: '补充辩论', final: '最后陈述'
    };

    var logHtml = turns.map(function (t) {
      var hit = (t.hitLabels || []).map(function (x) { return '<span class="hit">✓ ' + esc(x) + '</span>'; }).join('');
      var miss = (t.missLabels || []).map(function (x) { return '<span class="miss">· ' + esc(x) + '</span>'; }).join('');
      var fb = '';
      if (hit || miss) {
        fb = '<div class="li-fb">' +
          (hit ? '<div class="li-hit">' + hit + '</div>' : '') +
          (miss ? '<div class="li-miss">' + miss + '</div>' : '') +
          '</div>';
      }
      var sub = SUB[t.key] ? ' · ' + SUB[t.key] : '';
      return '<div class="log-item ' + (t.score !== undefined ? 'scored' : '') + '">' +
        '<div class="li-head"><b>' + esc(t.stageName) + sub + '</b>' +
        '<span>得分 ' + (t.score === undefined ? '—' : t.score) + '</span>' +
        '<span>用时 ' + t.duration + ' 秒</span>' +
        (t.hintUsed ? '<span>使用了提示</span>' : '') + '</div>' +
        '<div class="li-text">' + esc(t.text) + '</div>' + fb + '</div>';
    }).join('');

    var learnHtml = (record.learn || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');
    var recHtml = (record.recommendation || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');

    var j = record.judgment || {};
    var reasonHtml = (j.reasoning || []).map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('');

    var history = window.CourtStore.all().slice(-6).reverse();
    var pass = (window.CourtData.levels[record.level] || {}).passScore || 60;
    var passText = record.total >= pass
      ? '<b style="color:var(--ok)">已达本档要求（≥' + pass + '）</b>'
      : '<b style="color:var(--warn)">未达本档要求（<' + pass + '）</b>';

    $('report-grid').innerHTML =
      /* 综合得分 */
      '<div class="report-card">' +
      '<h3>综合表现</h3>' +
      '<div class="score-hero">' +
      '<div class="score-num">' + record.total + '<small>/100</small></div>' +
      '<div class="score-meta">' +
      '等级：<b>' + levelOf(record.total) + '</b><br>' +
      '要点覆盖：<b>' + avgCover + '%</b><br>' +
      '提示使用：<b>' + record.hintsUsed + ' 次</b><br>' +
      '发言回合：<b>' + scored.length + ' 次</b><br>' +
      passText +
      '</div></div>' +
      '<p class="hint-text" style="margin-top:14px;line-height:1.8">评分用于课堂形成性评价，反映本次陈述的要点完整度、法律依据与表达结构，不用于排名或甄别。</p>' +
      '</div>' +

      /* 五维 */
      '<div class="report-card">' +
      '<h3>五维素养</h3>' +
      '<div class="dim-list">' + dimHtml + '</div>' +
      '</div>' +

      /* 与判决对照 */
      '<div class="report-card full">' +
      '<h3>判决结果与说理（示范）</h3>' +
      '<div class="task-box" style="margin-bottom:14px"><b>判决主文　</b>' + esc(j.result || '') + '</div>' +
      '<ol class="knowledge-summary" style="padding-left:1.2em">' + reasonHtml + '</ol>' +
      '<p class="hint-text" style="margin-top:12px">本案为教学改编案例，判决结论为示范性教学结论，仅用于理解法律规则，不代表任何真实裁判。</p>' +
      '</div>' +

      /* 环节记录 */
      '<div class="report-card full">' +
      '<h3>逐环节记录</h3>' +
      '<div class="turn-log">' + (logHtml || '<p class="placeholder">本次没有留下发言记录。</p>') + '</div>' +
      '</div>' +

      /* 知识点 */
      '<div class="report-card">' +
      '<h3>本案知识点</h3>' +
      '<ul class="knowledge-summary">' + learnHtml + '</ul>' +
      '</div>' +

      /* 建议 */
      '<div class="report-card">' +
      '<h3>下一步建议</h3>' +
      '<ul class="knowledge-summary">' + recHtml + '</ul>' +
      '</div>' +

      /* 历史 */
      '<div class="report-card full">' +
      '<h3>练习记录（本机保存）</h3>' +
      '<div class="tag-row">' +
      (history.length
        ? history.map(function (h) {
          return '<span class="kw">' + esc(h.caseTitle) + '｜' + esc(h.roleName) + '｜' + h.total + ' 分</span>';
        }).join('')
        : '<span class="placeholder">暂无历史记录</span>') +
      '</div>' +
      '</div>';
  }

  /* 导出 */
  document.addEventListener('click', function (e) {
    if (e.target && e.target.id === 'btn-report-export') {
      if (!current) return;
      var csv = window.CourtStore.toCSV(current);
      var name = '模拟法庭学习记录_' + current.caseTitle + '_' +
        new Date().toISOString().slice(0, 10) + '.csv';
      window.CourtStore.download(name, csv);
      window.CourtUI.toast('记录已导出，可用 Excel 打开', 'ok');
    }
  });

  return { render: render };
})();
