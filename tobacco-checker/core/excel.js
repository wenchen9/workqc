const XLSX = require('xlsx');

function normKey(s) {
  return String(s).trim().replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')');
}

function detectHeaderRow(aoa) {
  const markers = ['许可证号', '客户名称', '客户编码', '统一社会信用代码', '经营业态', '业态类型', '客户经理', '店铺具体地址', '终端类型'];
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(aoa.length, 8); i++) {
    const row = aoa[i] || [];
    let score = 0;
    for (const cell of row) {
      const s = normKey(cell == null ? '' : String(cell));
      if (!s) continue;
      if (markers.some(m => s.includes(m))) score += 2;
      else if (/号$|名称$|类型$|状态$|代码$|等级$/.test(s)) score += 0.3;
    }
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function parseExcel(filePath) {
  const wb = XLSX.readFile(filePath, { cellDates: false });
  const sheetName = wb.SheetNames[0];
  const ws = wb.Sheets[sheetName];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: true });

  const headerIdx = detectHeaderRow(aoa);
  const headerRow = aoa[headerIdx] || [];
  const used = {};
  const columns = [];
  for (let ci = 0; ci < headerRow.length; ci++) {
    const raw = headerRow[ci] == null ? '' : String(headerRow[ci]).trim();
    const norm = normKey(raw);
    let key = norm || 'col' + ci;
    if (used[key]) {
      key = key + '_' + (++used[key]);
    } else {
      used[key] = 1;
    }
    columns.push({ key, norm, raw, idx: ci });
  }

  const rows = [];
  const isCompare = columns.some(c => c.norm === '经营业态' || c.norm === '国标市场类型' || c.norm === '国标商圈类型');
  for (let i = headerIdx + 1; i < aoa.length; i++) {
    const line = aoa[i] || [];
    if (line.every(c => c == null || String(c).trim() === '')) continue;
    const row = {};
    const normSeen = {};
    const rawSeen = {};
    columns.forEach(col => {
      const v = line[col.idx];
      row[col.key] = v;
      if (!normSeen[col.norm] && col.norm) {
        row[col.norm] = v;
        normSeen[col.norm] = true;
      }
      if (col.raw && col.raw !== col.norm && !rawSeen[col.raw]) {
        row[col.raw] = v;
        rawSeen[col.raw] = true;
      }
    });
    row.__rowNo = i + 1;
    row.__fileKind = isCompare ? 'compare' : 'guobiao';
    rows.push(row);
  }

  return {
    sheetName,
    headers: columns.map(c => c.key),
    headerNorm: columns.map(c => c.norm),
    rawHeaders: columns.map(c => c.raw),
    rows,
    totalRows: rows.length,
    headerRow: headerIdx + 1,
    fileKind: isCompare ? 'compare' : 'guobiao'
  };
}

module.exports = { parseExcel, normKey };
