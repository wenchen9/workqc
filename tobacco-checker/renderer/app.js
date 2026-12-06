const state = {
  filePath: null,
  result: null,
  previewRows: [],
  headers: [],
  checked: false
};

const $ = id => document.getElementById(id);

// 表格内容来自 Excel，统一转义避免破坏结构
const esc = v => {
  if (v === null || v === undefined) return '';
  return String(v)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
};

const num = n => (typeof n === 'number' ? n.toLocaleString('zh-CN') : String(n == null ? '' : n));

const shortNum = n => (n > 9999 ? Math.round(n / 1000) + 'k' : String(n));

let toastTimer = null;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove('hide');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('hide');
    setTimeout(() => { if (t.classList.contains('hide')) t.hidden = true; }, 200);
  }, 3800);
}

function setLoading(on) {
  const runBtn = $('runCheck');
  const pickBtn = $('pickFile');
  runBtn.disabled = on;
  pickBtn.disabled = on;
  runBtn.classList.toggle('loading', on);
  const label = runBtn.querySelector('.btn-label');
  if (label) label.textContent = on ? '校验中…' : '开始校验';
}

// ---------- 导航 ----------
const navTitles = {
  import: ['导入与校验', '选择国标维护 Excel，解析后一键执行校验规则'],
  result: ['结果与报告', '查看校验统计与问题明细，可导出 Excel 报告'],
  rules: ['规则库', '查看内置规则与可配置规则']
};

document.querySelectorAll('.nav-item').forEach(item => {
  item.addEventListener('click', () => switchView(item.dataset.view));
});

function switchView(view) {
  document.querySelectorAll('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $('pageTitle').textContent = navTitles[view][0];
  $('pageSubtitle').textContent = navTitles[view][1];
  document.querySelector('.main').scrollTop = 0;
}

// ---------- 导入与校验 ----------
async function pickFile() {
  const p = await window.api.selectFile();
  if (!p) return;
  state.filePath = p;
  await loadFile(p);
}

async function loadFile(filePath) {
  setLoading(true);
  try {
    const data = await window.api.validateFile(filePath);
    state.result = data;
    state.headers = data.headers;
    state.previewRows = data.preview;
    renderFileInfo(data);
    renderPreview(data);
    $('dropzone').hidden = true;
    $('importIntro').hidden = true;
    $('filePanel').hidden = false;
    $('previewPanel').hidden = false;
    $('checkStats').hidden = true;
    $('fileChip').hidden = false;
    $('fileName').textContent = data.fileName;
    $('fileName').title = data.fileName;
    showToast('文件解析完成：' + num(data.totalRows) + ' 行，确认无误后可开始校验');
    switchView('import');
  } catch (e) {
    showToast('读取失败：' + e.message);
  } finally {
    setLoading(false);
  }
}

function renderFileInfo(data) {
  $('infoName').textContent = data.fileName;
  $('infoName').title = data.fileName;
  $('infoRows').textContent = num(data.totalRows) + ' 行';
  $('infoCols').textContent = data.headers.length + ' 列';
  const isCompare = data.fileKind === 'compare';
  $('infoType').textContent = isCompare ? '省标国标对照表' : '国标维护表';
  $('fileKindBadge').textContent = isCompare ? '对照校验' : '国标校验';
}

function renderPreview(data) {
  const table = $('previewTable');
  const headers = data.headers;
  const headHtml = '<thead><tr><th class="num-col">行号</th>' + headers.map(h => '<th>' + esc(h) + '</th>').join('') + '</tr></thead>';
  const rowsHtml = data.preview.map((row, i) => {
    const lineNo = row.__rowNo || (i + 2);
    const tds = headers.map(h => '<td title="' + esc(row[h]) + '">' + esc(row[h]) + '</td>').join('');
    return '<tr><td class="num-col">' + lineNo + '</td>' + tds + '</tr>';
  }).join('');
  table.innerHTML = headHtml + '<tbody>' + rowsHtml + '</tbody>';
}

// 校验：文件导入时已完整解析并试算一次，这里直接渲染结果，不再重复计算
async function runCheck() {
  if (!state.filePath) {
    showToast('请先选择 Excel 文件');
    return;
  }
  if (!state.result) {
    await loadFile(state.filePath);
    if (!state.result) return;
  }
  setLoading(true);
  try {
    const data = state.result;
    renderStats(data.stats);
    renderIssueTable(data);
    $('resultEmpty').hidden = true;
    $('resultBody').hidden = false;
    $('checkStats').hidden = false;
    state.checked = true;
    const badge = $('navIssueCount');
    badge.textContent = shortNum(data.stats.issues);
    badge.hidden = !data.stats.issues;
    showToast('校验完成：共 ' + num(data.stats.total) + ' 户，发现问题 ' + num(data.stats.issues) + ' 条');
    switchView('result');
  } catch (e) {
    showToast('校验失败：' + e.message);
  } finally {
    setLoading(false);
  }
}

// ---------- KPI ----------
function kpiCard(opts) {
  const cls = opts.cls ? ' ' + opts.cls : '';
  return '<div class="kpi-card' + cls + '">' +
    '<div class="kpi-label">' + esc(opts.label) + '</div>' +
    '<div class="kpi-value">' + num(opts.value) + (opts.unit ? '<small>' + esc(opts.unit) + '</small>' : '') + '</div>' +
    (opts.foot ? '<div class="kpi-foot">' + opts.foot + '</div>' : '') +
    '</div>';
}

function renderStats(s) {
  const total = s.total || 0;
  const err = s.byLevel.error || 0;
  const warn = s.byLevel.warning || 0;
  const sus = s.byLevel.suspect || 0;
  const sum = err + warn + sus || 1;
  const pct = n => (n / sum * 100).toFixed(2) + '%';
  const passRate = total ? (s.passed / total * 100).toFixed(1) : '0.0';
  const problemRate = total ? (s.problemRows / total * 100).toFixed(1) : '0.0';

  const main =
    '<div class="kpi-card is-main">' +
      '<div class="kpi-label">问题总数</div>' +
      '<div class="kpi-value">' + num(s.issues) + '<small>条</small></div>' +
      '<div class="dist">' +
        '<div class="dist-bar">' +
          '<i style="width:' + pct(err) + ';background:#e2594b"></i>' +
          '<i style="width:' + pct(warn) + ';background:#e0a63c"></i>' +
          '<i style="width:' + pct(sus) + ';background:#cf8352"></i>' +
        '</div>' +
        '<div class="dist-legend">' +
          '<span><i class="dot error"></i>错误<b>' + num(err) + '</b></span>' +
          '<span><i class="dot warning"></i>提醒<b>' + num(warn) + '</b></span>' +
          '<span><i class="dot suspect"></i>疑似<b>' + num(sus) + '</b></span>' +
        '</div>' +
      '</div>' +
    '</div>';

  const cards = main +
    kpiCard({
      label: '总商户数',
      value: total,
      unit: '户',
      foot: '数据行数 ' + num(total)
    }) +
    kpiCard({
      label: '通过商户',
      value: s.passed,
      unit: '户',
      cls: 'accent-ok',
      foot: '通过率 <b style="color:#2a8259">' + passRate + '%</b>'
    }) +
    kpiCard({
      label: '问题商户',
      value: s.problemRows,
      unit: '户',
      foot: '占比 ' + problemRate + '%'
    }) +
    kpiCard({
      label: '错误条数',
      value: err,
      unit: '条',
      cls: 'accent-error',
      foot: '需优先整改'
    });

  $('checkStats').innerHTML = cards;
  $('resultStats').innerHTML = cards;
}

// ---------- 问题明细 ----------
function levelName(level) {
  return level === 'error' ? '错误' : level === 'warning' ? '提醒' : '疑似错误';
}

const ISSUE_HEAD =
  '<colgroup>' +
  '<col style="width:54px">' +
  '<col style="width:124px">' +
  '<col style="width:178px">' +
  '<col style="width:104px">' +
  '<col style="width:100px">' +
  '<col style="width:74px">' +
  '<col>' +
  '<col style="width:142px">' +
  '</colgroup>' +
  '<thead><tr>' +
  '<th class="num-col">行号</th>' +
  '<th>许可证号</th>' +
  '<th>客户名称</th>' +
  '<th>问题字段</th>' +
  '<th>当前值</th>' +
  '<th>类型</th>' +
  '<th>问题描述</th>' +
  '<th>修改建议</th>' +
  '</tr></thead>';

function renderIssueTable(data) {
  renderFilteredIssues(data.issues);
}

function renderFilteredIssues(issues) {
  const level = $('filterLevel').value;
  const kw = $('filterKeyword').value.trim().toLowerCase();
  const filtered = issues.filter(it => {
    if (level && it.level !== level) return false;
    if (kw) {
      const text = (it.field + ' ' + esc(it.customer) + ' ' + it.message + ' ' + it.suggestion).toLowerCase();
      if (!text.includes(kw)) return false;
    }
    return true;
  });

  const rows = filtered.map(it => {
    const cls = it.level === 'error' ? 'error' : it.level === 'warning' ? 'warning' : 'suspect';
    return '<tr>' +
      '<td class="num-col">' + it.row + '</td>' +
      '<td class="col-mono">' + esc(it.license) + '</td>' +
      '<td><span class="clamp2" title="' + esc(it.customer) + '">' + esc(it.customer) + '</span></td>' +
      '<td class="col-field">' + esc(it.field) + '</td>' +
      '<td class="col-value"><span class="clamp2">' + esc(it.value) + '</span></td>' +
      '<td><span class="level-tag ' + cls + '">' + levelName(it.level) + '</span></td>' +
      '<td><span class="clamp2">' + esc(it.message) + '</span><span class="rule-note">' + esc(it.ruleName) + ' · ' + esc(it.ruleId) + '</span></td>' +
      '<td class="col-value"><span class="clamp2">' + esc(it.suggestion) + '</span></td>' +
      '</tr>';
  }).join('');

  $('issueTable').innerHTML = ISSUE_HEAD +
    '<tbody>' + (rows || '<tr class="empty-row"><td colspan="8">没有符合当前筛选条件的问题</td></tr>') + '</tbody>';

  const meta = $('issueMeta');
  if (meta) {
    meta.innerHTML =
      '共 <b>' + num(issues.length) + '</b> 条问题' +
      (filtered.length !== issues.length
        ? '<span class="sep">·</span>当前筛选 <b>' + num(filtered.length) + '</b> 条'
        : '');
  }
}

async function exportReport() {
  if (!state.result || !state.checked) {
    showToast('暂无可导出的校验结果，请先执行校验');
    return;
  }
  const p = await window.api.exportReport({
    result: {
      issues: state.result.issues,
      stats: state.result.stats,
      rules: state.result.rules
    }
  });
  if (p) showToast('报告已导出：' + p);
}

// ---------- 规则库 ----------
async function loadRulesPage() {
  const data = await window.api.listRules();
  const builtins = data.builtins;
  const custom = data.custom;

  const groups = {};
  builtins.forEach(r => { groups[r.group] = (groups[r.group] || 0) + 1; });
  const groupNames = Object.keys(groups);

  // 导入页的概览角标
  const summary = $('scopeSummary');
  if (summary) summary.textContent = '内置 ' + builtins.length + ' 条 · ' + groupNames.length + ' 组';

  $('ruleStats').innerHTML =
    kpiCard({ label: '内置规则', value: builtins.length, unit: '条', foot: '随版本内置、只读', cls: 'accent-ok' }) +
    kpiCard({ label: '可配置规则', value: custom.length, unit: '条', foot: '由 data/rules.json 追加' }) +
    kpiCard({ label: '覆盖分组', value: groupNames.length, unit: '组', foot: groupNames.join(' · ') });

  $('ruleGroups').innerHTML = groupNames.map(g =>
    '<span class="group-chip">' + esc(g) + ' <i>' + groups[g] + ' 条</i></span>'
  ).join('');

  const rows = builtins.map(r =>
    '<tr>' +
    '<td class="col-mono">' + esc(r.id) + '</td>' +
    '<td>' + esc(r.name) + '</td>' +
    '<td class="col-group">' + esc(r.group) + '</td>' +
    '<td><span class="level-tag ' + (r.level === 'error' ? 'error' : r.level === 'warning' ? 'warning' : 'suspect') + '">' +
      levelName(r.level) + '</span></td>' +
    '</tr>'
  ).join('');

  $('ruleTable').innerHTML =
    '<colgroup><col style="width:100px"><col><col style="width:158px"><col style="width:104px"></colgroup>' +
    '<thead><tr><th class="num-col">编号</th><th>规则名称</th><th>分组</th><th>级别</th></tr></thead>' +
    '<tbody>' + rows + '</tbody>';

  const cfg = await window.api.loadRules();
  const cfgDesc = cfg.description || '';
  const cfgCount = (cfg.rules || []).length;
  $('customRulesHint').innerHTML = cfgCount > 0
    ? '当前已启用 <b>' + cfgCount + '</b> 条可配置规则。' + esc(cfgDesc)
    : '当前未配置额外规则。' + esc(cfgDesc) + '<br>新增规则后重启应用生效，规则文件位置：<code>data/rules.json</code>';
}

// ---------- 事件绑定 ----------
$('pickFile').addEventListener('click', pickFile);
$('runCheck').addEventListener('click', runCheck);
$('exportReport').addEventListener('click', exportReport);
$('goImport').addEventListener('click', () => switchView('import'));
$('filterLevel').addEventListener('change', () => { if (state.result && state.checked) renderFilteredIssues(state.result.issues); });
$('filterKeyword').addEventListener('input', () => { if (state.result && state.checked) renderFilteredIssues(state.result.issues); });

$('clearFile').addEventListener('click', () => {
  state.filePath = null;
  state.result = null;
  state.checked = false;
  $('fileChip').hidden = true;
  $('dropzone').hidden = false;
  $('importIntro').hidden = false;
  $('filePanel').hidden = true;
  $('previewPanel').hidden = true;
  $('checkStats').hidden = true;
  $('resultEmpty').hidden = false;
  $('resultBody').hidden = true;
  $('navIssueCount').hidden = true;
  $('filterKeyword').value = '';
  $('filterLevel').value = '';
  switchView('import');
});

const dz = $('dropzone');
dz.addEventListener('dragover', e => { e.preventDefault(); dz.classList.add('dragover'); });
dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
dz.addEventListener('drop', async e => {
  e.preventDefault();
  dz.classList.remove('dragover');
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  if (!/\.(xlsx|xls)$/i.test(file.name)) {
    showToast('仅支持 xlsx / xls 文件');
    return;
  }
  const p = window.api.getPathForFile(file);
  state.filePath = p;
  await loadFile(p);
});

loadRulesPage();
