/* 页面加载前注入：收集所有脚本错误与未捕获的 Promise 拒绝 */
window.__errs = [];
window.addEventListener('error', function (e) {
  window.__errs.push('ERROR ' + (e.message || '') + ' @' + (e.filename || '').split('/').pop() + ':' + (e.lineno || 0));
});
window.addEventListener('unhandledrejection', function (e) {
  window.__errs.push('REJECT ' + (e.reason && (e.reason.message || e.reason)));
});
