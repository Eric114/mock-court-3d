/* ============================================================
   closings.js — 学生发言的「收束句」
   ------------------------------------------------------------
   学生在输入框里打的字是自由文本，没法事先录成语音；用浏览器合成音
   去念，音色和语速都不对，而且一句长话要念十几秒——学生早点了「继续」，
   它还在响，就会压到下一环节的语音上。

   所以改成：卡片上原样显示学生写的原文（以文字为准，记录在案），
   耳朵里听到的是这个角色本人预录的一句收束句。18 个当事人 × 3 类场景
   = 54 条音轨，见 scripts/closing-lines.json。
   ============================================================ */

window.CourtData = window.CourtData || {};

window.CourtData.closings = {
  /* 陈述 / 回答发问 */
  say: '审判长，我方陈述完毕，请法庭记录。',
  /* 举证 */
  evidence: '以上是我方出示的证据，请法庭审查。',
  /* 质证、辩论、最后陈述 */
  debate: '审判长，以上是我方意见，请合议庭充分考虑。'
};

/* 环节 → 用哪一类收束句 */
window.CourtData.closingOf = function (stageId) {
  var k = 'say';
  if (stageId === 'evidence') k = 'evidence';
  else if (/^(cross|debate|final)/.test(String(stageId || ''))) k = 'debate';
  return { kind: k, text: window.CourtData.closings[k] };
};
