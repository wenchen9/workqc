// 校验管线：解析 → （拼接）→ 跑规则
// 主进程与截图脚本共用这一条，避免两处各自拼装导致口径漂移
const path = require('path');
const { parseExcel } = require('./excel');
const { mergeTables, detectRole } = require('./merge');
const { builtinRules, loadConfigRules, runRules } = require('./rules');

function allRules(root) {
  return builtinRules().concat(loadConfigRules(path.join(root, 'data', 'rules.json')));
}

function slimIssues(issues) {
  return issues.map(i => ({
    row: i.row,
    ruleId: i.ruleId,
    ruleName: i.ruleName,
    group: i.group,
    field: i.field,
    value: i.value,
    level: i.level,
    message: i.message,
    suggestion: i.suggestion,
    basis: i.basis,
    license: i.rowData['零售户许可证号'] || i.rowData['许可证号'] || '',
    customer: i.rowData['客户名称'] || i.rowData['店招名称'] || ''
  }));
}

function pack(parsed, merged, result, extra) {
  const internal = {
    issues: result.issues,
    stats: result.stats,
    rules: result.rules.map(r => ({ id: r.id, name: r.name, group: r.group, level: r.level }))
  };
  const dataset = merged
    ? { headers: merged.headers, narrowHeaders: merged.narrowHeaders, rows: merged.rows }
    : {
        headers: parsed.rawHeaders.filter(Boolean),
        narrowHeaders: parsed.rawHeaders.filter(Boolean),
        rows: parsed.rows
      };

  return {
    internal: { ...internal, dataset, merge: merged ? merged.stats : null },
    payload: {
      ...extra,
      headers: dataset.headers,
      totalRows: merged ? merged.rows.length : parsed.totalRows,
      preview: (merged ? merged.rows : parsed.rows).slice(0, 20),
      issues: slimIssues(result.issues),
      stats: result.stats,
      rules: internal.rules,
      skippedRules: result.skipped,
      merge: merged ? merged.stats : null
    }
  };
}

// 单表：直接校验（已拼好的成品表、或只看国标/省标某一侧）
function analyzeSingle(filePath, root) {
  const parsed = parseExcel(filePath);
  const result = runRules(parsed.rows, {
    rules: allRules(root),
    headers: parsed.headerNorm,
    rawHeaders: parsed.rawHeaders,
    fileKind: parsed.fileKind
  });
  return pack(parsed, null, result, {
    mode: 'single',
    fileName: path.basename(filePath),
    files: [path.basename(filePath)],
    fileKind: parsed.fileKind,
    headerRow: parsed.headerRow
  });
}

// 双表：省标《客户档案维护》+ 国标《维护情况查询》→ 按许可证号拼接 → 校验
function analyzePair(mainPath, refPath, root) {
  if (!mainPath || !refPath) throw new Error('需要同时指定主表与国标表');

  const a = parseExcel(mainPath);
  const b = parseExcel(refPath);

  // 放反了自动对调，不让人去猜哪个是主表
  let mainParsed = a;
  let refParsed = b;
  let swapped = false;
  if (detectRole(a.headerNorm) === 'ref' && detectRole(b.headerNorm) !== 'ref') {
    mainParsed = b;
    refParsed = a;
    swapped = true;
  }

  const merged = mergeTables(mainParsed, refParsed);
  const result = runRules(merged.rows, {
    rules: allRules(root),
    headers: merged.headerNorm,
    rawHeaders: merged.headers,
    // 拼接表是完整表，不能按「省标国标对照表」跳过规则
    fileKind: 'merged'
  });

  const mainName = path.basename(swapped ? refPath : mainPath);
  const refName = path.basename(swapped ? mainPath : refPath);

  return pack(parsedFor(mainParsed), merged, result, {
    mode: 'merged',
    fileName: mainName + ' + ' + refName,
    files: [mainName, refName],
    swapped,
    fileKind: 'merged',
    headerRow: mainParsed.headerRow
  });
}

// pack 在无 merged 时只用到 totalRows / rawHeaders，这里包一层最小对象
function parsedFor(parsed) {
  return { rawHeaders: parsed.rawHeaders, rows: parsed.rows, totalRows: parsed.totalRows, headerRow: parsed.headerRow };
}

module.exports = { analyzeSingle, analyzePair, allRules };
