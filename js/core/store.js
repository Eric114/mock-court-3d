/* ============================================================
   store.js — 会话状态与本地记录
   ============================================================ */

window.CourtStore = (function () {

  var KEY = 'court3d.records.v1';
  var MAX = 200;

  var session = {
    grade: null,
    type: null,
    caseId: null,
    role: null,
    level: 2,
    startedAt: null,
    endedAt: null,
    turns: [],
    hintsUsed: 0,
    choiceLog: []
  };

  function readAll() {
    try {
      var raw = localStorage.getItem(KEY);
      return raw ? JSON.parse(raw) : [];
    } catch (e) {
      return [];
    }
  }

  function writeAll(list) {
    try {
      localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX)));
      return true;
    } catch (e) {
      return false;
    }
  }

  return {
    session: session,

    reset: function () {
      session.grade = null;
      session.type = null;
      session.caseId = null;
      session.role = null;
      session.level = 2;
      session.startedAt = null;
      session.endedAt = null;
      session.turns = [];
      session.hintsUsed = 0;
      session.choiceLog = [];
    },

    save: function (record) {
      var list = readAll();
      list.push(record);
      return writeAll(list);
    },

    all: function () {
      return readAll();
    },

    removeAll: function () {
      try { localStorage.removeItem(KEY); return true; } catch (e) { return false; }
    },

    /* 导出为 CSV（Excel 可直接打开） */
    toCSV: function (record) {
      var rows = [];
      rows.push(['项目', '内容']);
      rows.push(['案例', record.caseTitle]);
      rows.push(['类型', record.caseType === 'civil' ? '民事' : '刑事']);
      rows.push(['年级', record.grade + ' 年级']);
      rows.push(['角色', record.roleName]);
      rows.push(['难度', record.levelName]);
      rows.push(['开始时间', record.startedAt]);
      rows.push(['用时（秒）', record.duration]);
      rows.push(['综合得分', record.total]);
      rows.push(['提示使用次数', record.hintsUsed]);
      rows.push([]);
      rows.push(['维度', '得分']);
      var dims = record.dims || {};
      Object.keys(dims).forEach(function (k) {
        rows.push([dims[k].name, dims[k].value]);
      });
      rows.push([]);
      rows.push(['环节', '发言', '得分', '命中要点', '遗漏要点', '用时（秒）']);
      (record.turns || []).forEach(function (t) {
        rows.push([
          t.stageName,
          (t.text || '').replace(/"/g, '""'),
          t.score,
          (t.hitLabels || []).join('；'),
          (t.missLabels || []).join('；'),
          t.duration
        ]);
      });

      var csv = rows.map(function (r) {
        return r.map(function (c) {
          var s = String(c === undefined || c === null ? '' : c);
          return /[",\n]/.test(s) ? '"' + s + '"' : s;
        }).join(',');
      }).join('\r\n');

      /* 加 BOM，保证 Excel 正确识别 UTF-8 中文 */
      return '\uFEFF' + csv;
    },

    download: function (filename, content) {
      var blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    }
  };
})();
