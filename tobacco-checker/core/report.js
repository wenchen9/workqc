// 报告导出：底稿（标黄）+ 问题清单 + 校验统计 + 规则命中（+ 拼接差异）
//
// 业务上的实际做法是「把错误格子涂成黄色再下发分局整改」，所以底稿不是附赠品，
// 是主产物。底稿有两种列版式：
//   业务版 —— 按人工成品的 44 列习惯排列，表窄、好核对
//   全量版 —— 主表 + 国标全部列，宽但一眼能看到国标原始取值
// 两个版式共用同一份问题清单，标黄位置一致。
const XLSX = require('xlsx-js-style');

const YELLOW = 'FFFF00';
const HEADER_FILL = 'F1F4F8';

const LEVEL_TEXT = { error: '错误', warning: '提醒', suspect: '疑似错误' };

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

function fillStyle() {
  return { fill: { patternType: 'solid', fgColor: { rgb: YELLOW } } };
}

// 表头：加粗 + 浅底，让黄色错误格更跳出来
function headerStyle() {
  return {
    font: { bold: true, color: { rgb: '1B2A3A' } },
    fill: { patternType: 'solid', fgColor: { rgb: HEADER_FILL } },
    alignment: { vertical: 'center', horizontal: 'center', wrapText: true },
    border: { bottom: { style: 'thin', color: { rgb: 'C8D2DE' } } }
  };
}

function buildDraftSheet(dataset, issues, headers) {
  const rows = dataset.rows || [];
  const aoa = [headers.slice()];
  for (const row of rows) aoa.push(headers.map(h => cellValue(row[h])));

  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // 表头样式
  for (let c = 0; c < headers.length; c++) {
    const cell = ws[XLSX.utils.encode_cell({ r: 0, c })];
    if (cell) cell.s = headerStyle();
  }

  // 行号 → 输出行下标（表头占第 1 行）
  const rowIndex = new Map();
  rows.forEach((row, i) => {
    if (row.__rowNo !== undefined) rowIndex.set(row.__rowNo, i + 1);
  });

  // 列名 → 列下标，兼顾全角/半角与空格差异
  const colIndex = new Map();
  headers.forEach((h, c) => colIndex.set(String(h).trim(), c));
  const norm = s => String(s == null ? '' : s).trim().replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
  if (colIndex.size !== headers.length) {
    headers.forEach((h, c) => {
      const n = norm(h);
      if (!colIndex.has(n)) colIndex.set(n, c);
    });
  }

  let marked = 0;
  let missed = 0;
  for (const it of issues) {
    const r = rowIndex.get(it.row);
    let c = colIndex.has(it.field) ? colIndex.get(it.field) : colIndex.get(norm(it.field));
    if (r === undefined || c === undefined) {
      missed++;
      continue;
    }
    const addr = XLSX.utils.encode_cell({ r, c });
    const cell = ws[addr] || (ws[addr] = { t: 's', v: '' });
    cell.s = fillStyle();
    marked++;
  }

  // 列宽：中文按 2 个字符宽度估，长文本列封顶，避免整表挤成一条
  ws['!cols'] = headers.map(h => {
    const len = String(h).length;
    const wide = /地址|描述|名称|经营范围|照片|建议/.test(String(h));
    return { wch: Math.min(Math.max(len * 1.8 + 2, 10), wide ? 34 : 22) };
  });
  ws['!autofilter'] = {
    ref: XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: Math.max(rows.length, 1), c: headers.length - 1 } })
  };

  return { ws, marked, missed };
}

function buildIssueSheet(issues) {
  const aoa = [
    ['序号', 'Excel行号', '许可证号', '客户名称', '问题字段', '当前值', '问题类型', '问题描述', '修改建议', '规则编号', '规则依据']
  ];
  issues.forEach((it, i) => {
    aoa.push([
      i + 1,
      it.row,
      cellValue(it.license !== undefined ? it.license : it.rowData && (it.rowData['零售户许可证号'] || it.rowData['许可证号'])),
      cellValue(it.customer !== undefined ? it.customer : it.rowData && it.rowData['客户名称']),
      it.field,
      cellValue(it.value),
      LEVEL_TEXT[it.level] || '疑似错误',
      it.message,
      it.suggestion,
      it.ruleId,
      it.basis || ''
    ]);
  });
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [6, 9, 16, 24, 18, 20, 9, 40, 30, 12, 12].map(wch => ({ wch }));
  ws['!autofilter'] = { ref: `A1:K${Math.max(aoa.length, 1)}` };
  return ws;
}

function buildStatSheet(stats, extra) {
  const aoa = [
    ['统计项', '数量'],
    ['总商户数', stats.total],
    ['通过商户数', stats.passed],
    ['问题商户数', stats.problemRows],
    ['问题总数', stats.issues],
    ['错误数', stats.byLevel.error || 0],
    ['提醒数', stats.byLevel.warning || 0],
    ['疑似错误数', stats.byLevel.suspect || 0]
  ];
  if (extra) {
    aoa.push(['', '']);
    for (const [k, v] of extra) aoa.push([k, v]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 30 }, { wch: 22 }];
  return ws;
}

function buildRuleSheet(rules, stats) {
  const aoa = [['规则编号', '规则名称', '分组', '级别', '命中数']];
  for (const rule of rules || []) {
    aoa.push([rule.id, rule.name, rule.group, LEVEL_TEXT[rule.level] || rule.level, stats.byRule[rule.id] || 0]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 12 }, { wch: 34 }, { wch: 12 }, { wch: 10 }, { wch: 8 }];
  return ws;
}

function buildMergeSheet(merge) {
  const aoa = [['拼接情况', '说明']];
  aoa.push(['主表行数', merge.mainRows]);
  aoa.push(['国标表行数', merge.refRows]);
  aoa.push(['合并后户数', merge.mergedRows]);
  aoa.push(['成功匹配户数', merge.matched]);
  aoa.push(['仅主表有（国标缺）', merge.onlyMainCount]);
  aoa.push(['仅国标有（主表缺）', merge.onlyRefCount]);
  aoa.push(['主键', `${merge.mainKey} ↔ ${merge.refKey}`]);
  aoa.push([]);

  const pushList = (title, list) => {
    if (!list || !list.length) return;
    aoa.push([title, '客户名称']);
    for (const it of list) aoa.push([it.key, it.customer || '']);
    aoa.push([]);
  };
  pushList('仅主表有的许可证号', merge.onlyMain);
  pushList('仅国标有的许可证号', merge.onlyRef);

  if (merge.dupMainKeys && merge.dupMainKeys.length) {
    aoa.push(['主表重复许可证号', '出现次数']);
    for (const [k, n] of merge.dupMainKeys) aoa.push([k, n]);
  }
  if (merge.dupRefKeys && merge.dupRefKeys.length) {
    aoa.push(['国标重复许可证号', '出现次数']);
    for (const [k, n] of merge.dupRefKeys) aoa.push([k, n]);
  }
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = [{ wch: 22 }, { wch: 40 }];
  return ws;
}

/**
 * @param {object} payload { issues, stats, rules, dataset, merge, layout }
 * @param {string} filePath
 * @param {object} [options] { layout: 'narrow' | 'full' }
 */
function exportReport(payload, filePath, options) {
  const { issues = [], stats, rules, dataset, merge } = payload;
  const layout = (options && options.layout) || payload.layout || 'narrow';

  const headers =
    layout === 'full' || !dataset.narrowHeaders || !dataset.narrowHeaders.length
      ? dataset.headers
      : dataset.narrowHeaders;

  const wb = XLSX.utils.book_new();
  let draftInfo = { marked: 0, missed: 0 };

  if (dataset && dataset.rows) {
    const draft = buildDraftSheet(dataset, issues, headers);
    draftInfo = draft;
    XLSX.utils.book_append_sheet(wb, draft.ws, layout === 'full' ? '底稿(全量)' : '底稿(业务版)');
  }

  XLSX.utils.book_append_sheet(wb, buildIssueSheet(issues), '问题清单');

  const extra = [
    ['底稿版式', layout === 'full' ? '全量版' : '业务版'],
    ['底稿列数', headers.length],
    ['底稿标黄格数', draftInfo.marked],
    ['未标黄的问题数（字段不在本版列内）', draftInfo.missed]
  ];
  if (merge) {
    extra.push(['拼接：主表行数', merge.mainRows]);
    extra.push(['拼接：国标表行数', merge.refRows]);
    extra.push(['拼接：成功匹配户数', merge.matched]);
    extra.push(['拼接：仅主表有', merge.onlyMainCount]);
    extra.push(['拼接：仅国标有', merge.onlyRefCount]);
  }
  XLSX.utils.book_append_sheet(wb, buildStatSheet(stats, extra), '校验统计');
  XLSX.utils.book_append_sheet(wb, buildRuleSheet(rules, stats), '规则命中');
  if (merge) XLSX.utils.book_append_sheet(wb, buildMergeSheet(merge), '拼接差异');

  // bookSST + 压缩：底稿动辄上千行上百列，默认内联字符串会让文件大两三倍
  XLSX.writeFile(wb, filePath, { bookSST: true, compression: true });
  return { filePath, columns: headers.length, marked: draftInfo.marked, missed: draftInfo.missed };
}

module.exports = { exportReport };
