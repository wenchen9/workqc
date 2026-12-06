const XLSX = require('xlsx');

function cellValue(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'object') {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return v;
}

function exportReport(result, filePath) {
  const { issues, stats } = result;

  const listRows = [
    ['序号', 'Excel行号', '许可证号', '客户名称', '问题字段', '当前值', '问题类型', '问题描述', '修改建议', '规则依据', '规则编号']
  ];
  issues.forEach((it, i) => {
    listRows.push([
      i + 1,
      it.row,
      cellValue(it.license !== undefined ? it.license : (it.rowData && (it.rowData['零售户许可证号'] || it.rowData['许可证号']))),
      cellValue(it.customer !== undefined ? it.customer : (it.rowData && it.rowData['客户名称'])),
      it.field,
      cellValue(it.value),
      it.level === 'error' ? '错误' : it.level === 'warning' ? '提醒' : '疑似错误',
      it.message,
      it.suggestion,
      it.basis,
      it.ruleId
    ]);
  });

  const statRows = [
    ['统计项', '数量'],
    ['总商户数', stats.total],
    ['通过商户数', stats.passed],
    ['问题商户数', stats.problemRows],
    ['问题总数', stats.issues],
    ['错误数', stats.byLevel.error || 0],
    ['提醒数', stats.byLevel.warning || 0],
    ['疑似错误数', stats.byLevel.suspect || 0]
  ];

  const ruleRows = [
    ['规则编号', '规则名称', '命中数']
  ];
  for (const rule of result.rules || []) {
    const n = stats.byRule[rule.id] || 0;
    ruleRows.push([rule.id, rule.name, n]);
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(listRows), '问题清单');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(statRows), '校验统计');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ruleRows), '规则命中');
  XLSX.writeFile(wb, filePath);
  return filePath;
}

module.exports = { exportReport };
