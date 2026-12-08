/* 渲染层：三区工作台（筛选轨 / 列表 / 详情） */

const state = {
  mainPath: null, // 省标《客户档案维护》
  refPath: null, // 国标《维护情况查询》
  result: null,
  mode: 'issue', // issue | shop
  level: '',
  group: '',
  keyword: '',
  selected: null, // issueKey 或商户许可证号
  layout: 'narrow', // 底稿版式：narrow 业务版 / full 全量版
  checked: false
};

const $ = id => document.getElementById(id);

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

const levelName = l => (l === 'error' ? '错误' : l === 'warning' ? '提醒' : '疑似错误');
const levelClass = l => (l === 'error' ? 'error' : l === 'warning' ? 'warning' : 'suspect');

const issueKey = it => it.row + '|' + it.ruleId + '|' + it.field;

let toastTimer = null;
function showToast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  t.classList.remove('hide');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.add('hide');
    setTimeout(() => {
      if (t.classList.contains('hide')) t.hidden = true;
    }, 200);
  }, 3600);
}

function setLoading(on) {
  const runBtn = $('runCheck');
  if (runBtn) {
    runBtn.disabled = on;
    runBtn.classList.toggle('loading', on);
    const label = runBtn.querySelector('.btn-label');
    if (label) label.textContent = on ? '校验中…' : '开始校验';
  }
  ['slotMain', 'slotRef', 'srcMain', 'srcRef'].forEach(id => {
    const el = $(id);
    if (el) el.disabled = on;
  });
  $('dropzone').classList.toggle('busy', on);
}

/* ---------- 导航 ---------- */

const VIEW_TITLE = {
  import: '导入与校验',
  result: '结果与报告',
  rules: '规则库'
};

document.querySelectorAll('.rail-item').forEach(item => {
  item.addEventListener('click', () => switchView(item.dataset.view));
});

function switchView(view) {
  document.querySelectorAll('.rail-item').forEach(n => n.classList.toggle('active', n.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + view));
  $('pageTitle').textContent = VIEW_TITLE[view] || '';

  const hasFile = !!state.result;
  const hasIssues = hasFile && state.checked;

  $('runCheck').hidden = !(view === 'import' && hasFile && !state.checked);
  $('exportReport').hidden = !(view === 'result' && hasIssues);
  $('layoutWrap').hidden = !(view === 'result' && hasIssues);
  $('searchWrap').hidden = !(view === 'result' && hasIssues);
}

/* ---------- 导入 ---------- */

const SLOT_LABEL = { main: '主表', ref: '参照表' };

// 同一份选择在「首页大投放位」与「导入后常驻投放条」两处同步显示
const SLOT_UI = {
  main: {
    hero: 'slotMain',
    heroFile: 'slotMainFile',
    bar: 'srcMain',
    barName: 'srcMainName',
    barAct: 'srcMainAct',
    empty: '放入省标《客户档案维护》'
  },
  ref: {
    hero: 'slotRef',
    heroFile: 'slotRefFile',
    bar: 'srcRef',
    barName: 'srcRefName',
    barAct: 'srcRefAct',
    empty: '放入国标《维护情况查询》'
  }
};

function updateSrcHint() {
  const hint = $('srcHint');
  if (!hint) return;
  const n = (state.mainPath ? 1 : 0) + (state.refPath ? 1 : 0);
  if (hint.dataset.busy === '1') return;
  hint.textContent =
    n === 2
      ? '两份已齐，按许可证号拼成一张'
      : n === 1
        ? '还差一份；只放一个已拼好的成品表也能直接校验'
        : '两份都放好后自动按许可证号拼接';
  hint.classList.toggle('warn', n === 1);
}

function markSlot(which, filePath) {
  const ui = SLOT_UI[which];
  if (!ui) return;
  const name = filePath ? String(filePath).split(/[\\/]/).pop() : '';

  const heroFile = $(ui.heroFile);
  if (heroFile) {
    heroFile.hidden = !name;
    heroFile.textContent = name;
    if (name) heroFile.title = filePath;
    else heroFile.removeAttribute('title');
  }
  const hero = $(ui.hero);
  if (hero) hero.classList.toggle('filled', !!name);

  const bar = $(ui.bar);
  if (bar) bar.classList.toggle('filled', !!name);
  const barName = $(ui.barName);
  if (barName) {
    barName.textContent = name || ui.empty;
    barName.title = name ? filePath : '';
  }
  const barAct = $(ui.barAct);
  if (barAct) barAct.textContent = name ? '更换' : '选择';

  updateSrcHint();
}

function applyPath(which, p) {
  if (which === 'main') state.mainPath = p;
  else state.refPath = p;
  markSlot(which, p);
}

async function pickSlot(which) {
  if ($('dropzone').classList.contains('busy')) return;
  const title =
    which === 'main'
      ? '选择省标《客户档案维护》导出表'
      : '选择国标《维护情况查询》导出表';
  const p = await window.api.selectFile({ title });
  if (!p) return;
  applyPath(which, p);
  await refreshMerge();
}

// 两个文件齐了就走拼接校验，只有一个就走单表校验（兼容已拼好的成品表）
async function refreshMerge() {
  if (!state.mainPath && !state.refPath) return;
  setLoading(true);
  const hint = $('srcHint');
  if (hint) {
    hint.dataset.busy = '1';
    hint.textContent = '正在解析…';
    hint.classList.remove('warn');
  }
  try {
    const data =
      state.mainPath && state.refPath
        ? await window.api.validateFiles({ mainPath: state.mainPath, refPath: state.refPath })
        : await window.api.validateFile(state.mainPath || state.refPath);

    state.result = data;
    state.checked = false;

    // 主进程认出来放反了并已对调：前端把两份路径也换回来，
    // 否则常驻投放条会一直把角色标反，之后替换文件还会再换一次
    if (data.mode === 'merged' && data.swapped) {
      const t = state.mainPath;
      state.mainPath = state.refPath;
      state.refPath = t;
      markSlot('main', state.mainPath);
      markSlot('ref', state.refPath);
    }

    state.selected = null;
    state.level = '';
    state.group = '';
    state.keyword = '';
    $('filterKeyword').value = '';

    renderImport(data);
    $('importIntro').hidden = true;
    $('importBody').hidden = false;
    $('fileChip').hidden = false;
    $('fileName').textContent = data.fileName;
    $('fileName').title = data.fileName;

    switchView('import');
    showToast(
      data.mode === 'merged'
        ? '拼接完成：' + num(data.merge.mergedRows) + ' 户，可开始校验'
        : (state.mainPath && state.refPath
            ? '解析完成：' + num(data.totalRows) + ' 行，可开始校验'
            : '已解析：' + num(data.totalRows) + ' 行；再放入另一份表可拼接')
    );
  } catch (e) {
    showToast('读取失败：' + (e.message || e));
  } finally {
    if (hint) delete hint.dataset.busy;
    updateSrcHint();
    setLoading(false);
  }
}

function renderImport(data) {
  const merged = data.mode === 'merged';
  $('infoName').textContent = merged ? '双表拼接结果' : data.fileName;
  $('infoName').title = data.fileName;
  $('fileKindBadge').textContent = merged ? '双表拼接' : data.fileKind === 'compare' ? '成品表' : '国标单表';
  $('fileKindBadge').className = 'tag' + (merged ? ' tag-merge' : '');

  const facts = $('metaFacts');
  const sep = '<span class="meta-sep"></span>';
  if (merged) {
    const m = data.merge;
    facts.innerHTML = [
      '<span><b>' + num(m.mainRows) + '</b> 主表行</span>',
      '<span><b>' + num(m.refRows) + '</b> 国标行</span>',
      sep,
      '<span><b>' + num(m.mergedRows) + '</b> 合并户数</span>',
      '<span class="ok-text"><b>' + num(m.matched) + '</b> 户匹配</span>',
      sep,
      '<span><b>' + num(m.totalColumns) + '</b> 列全量 · 底稿业务版 <b>' + num(m.narrowColumns) + '</b> 列</span>'
    ].join('');
  } else {
    facts.innerHTML = [
      '<span><b>' + num(data.totalRows) + '</b> 数据行</span>',
      sep,
      '<span><b>' + num(data.headers.length) + '</b> 列</span>',
      sep,
      '<span>表头在第 ' + data.headerRow + ' 行</span>'
    ].join('');
  }

  // 两侧对不上的户单独提示，不能悄悄吞掉
  const diff = $('mergeDiff');
  if (merged) {
    const m = data.merge;
    const parts = [];
    if (m.onlyMainCount) parts.push('仅主表有 <b>' + num(m.onlyMainCount) + '</b> 户（国标缺对应记录，国标侧字段为空）');
    if (m.onlyRefCount) parts.push('仅国标有 <b>' + num(m.onlyRefCount) + '</b> 户（不在本次主表范围）');
    if (m.mainNoKeyRows) parts.push('主表有 <b>' + num(m.mainNoKeyRows) + '</b> 行许可证号为空，未能参与匹配');
    if (m.refNoKeyRows) parts.push('国标有 <b>' + num(m.refNoKeyRows) + '</b> 行许可证号为空，未能参与匹配');
    if (m.dupMainKeys && m.dupMainKeys.length) parts.push('主表重复许可证号 <b>' + num(m.dupMainKeys.length) + '</b> 个');
    if (m.dupRefKeys && m.dupRefKeys.length) parts.push('国标重复许可证号 <b>' + num(m.dupRefKeys.length) + '</b> 个');
    const sw = data.swapped ? '<span class="diff-note">两个文件放反了，已按表头自动对调</span>' : '';
    if (parts.length || sw) {
      diff.innerHTML = sw + (parts.length ? '<span>' + parts.join('；') + '</span>' : '');
      diff.hidden = false;
    } else {
      diff.hidden = true;
    }
  } else {
    diff.hidden = true;
  }

  // 规则适用范围：因缺列而不执行的规则
  const note = $('ruleScopeNote');
  const skipped = data.skippedRules || [];
  const applied = (data.rules || []).length;
  if (skipped.length) {
    note.innerHTML =
      '本次适用 <b>' + applied + '</b> 条规则；另有 <b class="warn-text">' + skipped.length +
      '</b> 条因表中缺少对应列未执行：' + esc(skipped.slice(0, 4).map(r => r.name).join('、')) +
      (skipped.length > 4 ? ' 等' : '');
  } else {
    note.innerHTML = '本次适用 <b>' + applied + '</b> 条规则，表头列完整，无规则被跳过。';
  }

  renderPreview(data);
}

function renderPreview(data) {
  const headers = data.headers;
  $('previewTable').innerHTML =
    '<thead><tr><th class="num-col">行号</th>' +
    headers.map(h => '<th>' + esc(h) + '</th>').join('') +
    '</tr></thead><tbody>' +
    data.preview
      .map((row, i) => {
        const lineNo = row.__rowNo || i + 2;
        const tds = headers.map(h => '<td title="' + esc(row[h]) + '">' + esc(row[h]) + '</td>').join('');
        return '<tr><td class="num-col">' + lineNo + '</td>' + tds + '</tr>';
      })
      .join('') +
    '</tbody>';
}

/* ---------- 校验 ---------- */

async function runCheck() {
  if (!state.mainPath && !state.refPath) {
    showToast('请先放入省标客户档案表与国标维护表');
    return;
  }
  if (!state.result) {
    await refreshMerge();
    if (!state.result) return;
  }
  setLoading(true);
  try {
    const data = state.result;
    state.checked = true;
    state.selected = null;

    $('resultEmpty').hidden = true;
    $('resultBody').hidden = false;
    $('railBadge').hidden = !data.stats.issues;
    $('railBadge').textContent = shortNum(data.stats.issues);

    renderBench();
    switchView('result');
    showToast('校验完成：共 ' + num(data.stats.total) + ' 户，发现问题 ' + num(data.stats.issues) + ' 条');
  } catch (e) {
    showToast('校验失败：' + e.message);
  } finally {
    setLoading(false);
  }
}

/* ---------- 筛选与列表 ---------- */

function issueList() {
  return (state.result && state.result.issues) || [];
}

function countBy(list, key) {
  const m = {};
  list.forEach(it => {
    const k = key(it);
    m[k] = (m[k] || 0) + 1;
  });
  return m;
}

function getFiltered() {
  const kw = state.keyword.trim().toLowerCase();
  return issueList().filter(it => {
    if (state.level && it.level !== state.level) return false;
    if (state.group && it.group !== state.group) return false;
    if (kw) {
      const text = (it.field + ' ' + it.customer + ' ' + it.license + ' ' + it.message + ' ' + it.suggestion).toLowerCase();
      if (!text.includes(kw)) return false;
    }
    return true;
  });
}

function shopMap(list) {
  const map = new Map();
  list.forEach(it => {
    const key = it.license || it.customer || '未知';
    if (!map.has(key)) {
      map.set(key, { license: it.license, customer: it.customer, issues: [] });
    }
    map.get(key).issues.push(it);
  });
  return map;
}

function renderBench() {
  ensureSelection();
  renderFilters();
  renderList();
  renderDetail();
}

// 当前视图下的条目 key，顺序必须与列表渲染一致
function currentKeys(list) {
  if (state.mode === 'shop') {
    return [...shopMap(list).entries()]
      .sort((a, b) => b[1].issues.length - a[1].issues.length)
      .map(([k]) => k);
  }
  return list.map(issueKey);
}

// 保证右侧详情永远有内容：选中项被筛掉时自动落到第一条
function ensureSelection() {
  const keys = currentKeys(getFiltered());
  if (!keys.length) {
    state.selected = null;
    return;
  }
  if (!state.selected || !keys.includes(state.selected)) state.selected = keys[0];
}

function renderFilters() {
  const all = issueList();
  $('fTotal').textContent = num(all.length);

  const lv = countBy(all, it => it.level);
  const levels = [
    ['', '全部级别', all.length, ''],
    ['error', '错误', lv.error || 0, 'error'],
    ['warning', '提醒', lv.warning || 0, 'warning'],
    ['suspect', '疑似错误', lv.suspect || 0, 'suspect']
  ];
  $('filterLevels').innerHTML = levels
    .map(([val, name, n, cls]) =>
      '<button class="filter-item' + (state.level === val ? ' active' : '') + '" data-level="' + val + '">' +
      (cls ? '<i class="fi-dot ' + cls + '"></i>' : '<i class="fi-dot"></i>') +
      '<span class="fi-name">' + name + '</span>' +
      '<span class="fi-count' + (n ? '' : ' zero') + '">' + num(n) + '</span>' +
      '</button>'
    )
    .join('');

  // 分组计数基于当前级别
  const forGroup = all.filter(it => !state.level || it.level === state.level);
  const gp = countBy(forGroup, it => it.group);
  const groups = Object.keys(gp).sort((a, b) => gp[b] - gp[a]);
  $('filterGroups').innerHTML =
    '<button class="filter-item' + (state.group === '' ? ' active' : '') + '" data-group="">' +
    '<span class="fi-name">全部</span><span class="fi-count">' + num(forGroup.length) + '</span></button>' +
    groups
      .map(g =>
        '<button class="filter-item' + (state.group === g ? ' active' : '') + '" data-group="' + esc(g) + '">' +
        '<span class="fi-name">' + esc(g) + '</span>' +
        '<span class="fi-count">' + num(gp[g]) + '</span></button>'
      )
      .join('');

  $('filterLevels').querySelectorAll('.filter-item').forEach(b =>
    b.addEventListener('click', () => {
      state.level = b.dataset.level;
      state.selected = null;
      renderBench();
    })
  );
  $('filterGroups').querySelectorAll('.filter-item').forEach(b =>
    b.addEventListener('click', () => {
      state.group = b.dataset.group;
      state.selected = null;
      renderBench();
    })
  );
}

const LIST_HEAD =
  '<span>行号</span><span>客户名称</span><span>问题字段</span><span>问题描述</span><span>级别</span>';

function renderList() {
  const filtered = getFiltered();

  if (state.mode === 'shop') {
    $('listHead').innerHTML = '<span>商户（按问题数降序）</span>';
    $('listHead').style.gridTemplateColumns = 'minmax(0, 1fr)';
    renderShopList(filtered);
  } else {
    $('listHead').style.gridTemplateColumns = '';
    $('listHead').innerHTML = LIST_HEAD;
    renderIssueList(filtered);
  }

  $('issueMeta').innerHTML =
    '共 <b>' + num(issueList().length) + '</b> 条' +
    (filtered.length !== issueList().length ? '<span> · 当前筛选 <b>' + num(filtered.length) + '</b> 条</span>' : '') +
    '<span> · 上下键切换</span>';
}

function renderIssueList(filtered) {
  const box = $('issueList');
  if (!filtered.length) {
    box.innerHTML = '<div class="list-empty">没有符合当前筛选条件的问题</div>';
    return;
  }
  box.innerHTML = filtered
    .map((it, i) => {
      const key = issueKey(it);
      const prev = i > 0 ? filtered[i - 1] : null;
      // 同一户连续出现时不重复客户名，用短横标记续行，避免 27 行同名
      const sameShop = prev && it.license && prev.license === it.license;
      const shopCell = sameShop
        ? '<span class="lr-shop same"><i class="same-mark"></i></span>'
        : '<span class="lr-shop" title="' + esc(it.customer) + '">' + esc(it.customer) + '</span>';
      return (
        '<div class="list-row' + (state.selected === key ? ' selected' : '') + '" data-key="' + esc(key) + '">' +
        '<span class="lr-no">' + it.row + '</span>' +
        shopCell +
        '<span class="lr-field" title="' + esc(it.field) + '">' + esc(it.field) + '</span>' +
        '<span class="lr-msg" title="' + esc(it.message) + '">' + esc(it.message) + '</span>' +
        '<span class="lr-level"><span class="level-tag ' + levelClass(it.level) + '">' + levelName(it.level) + '</span></span>' +
        '</div>'
      );
    })
    .join('');

  box.querySelectorAll('.list-row').forEach(row =>
    row.addEventListener('click', () => select(row.dataset.key))
  );
}

function renderShopList(filtered) {
  const box = $('issueList');
  if (!filtered.length) {
    box.innerHTML = '<div class="list-empty">没有符合当前筛选条件的问题</div>';
    return;
  }
  const shops = [...shopMap(filtered).entries()].sort((a, b) => b[1].issues.length - a[1].issues.length);

  box.innerHTML = shops
    .map(([key, s]) => {
      const fields = [...new Set(s.issues.map(i => i.field))].slice(0, 3);
      return (
        '<button class="shop-card' + (state.selected === key ? ' selected' : '') + '" data-key="' + esc(key) + '">' +
        '<div class="shop-top">' +
        '<span class="shop-name">' + esc(s.customer || '（无客户名称）') + '</span>' +
        '<span class="shop-lic">' + esc(s.license) + '</span>' +
        '<span class="shop-count">' + s.issues.length + ' 条</span>' +
        '</div>' +
        '<div class="shop-sub">' +
        fields.map(f => '<span>' + esc(f) + '</span>').join('<span>·</span>') +
        (s.issues.length > 3 ? '<span>…</span>' : '') +
        '</div>' +
        '</button>'
      );
    })
    .join('');

  box.querySelectorAll('.shop-card').forEach(card =>
    card.addEventListener('click', () => select(card.dataset.key))
  );
}

/* ---------- 选中与详情 ---------- */

function select(key) {
  state.selected = key;
  renderList();
  renderDetail();

  const bench = $('resultBody');
  if (bench) bench.classList.add('detail-open');

  const el = $('issueList').querySelector('[data-key="' + CSS.escape(key) + '"]');
  if (el) el.scrollIntoView({ block: 'nearest' });
}

function findIssue(key) {
  return issueList().find(it => issueKey(it) === key);
}

const DETAIL_CLOSE =
  '<button class="detail-close" id="closeDetail" aria-label="关闭详情" title="关闭详情">' +
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg></button>';

function renderDetail() {
  const pane = $('detailPane');
  if (!state.selected) {
    pane.innerHTML =
      '<div class="detail-idle">' +
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 7h11M8 12h11M8 17h7"/><circle cx="4.2" cy="7" r="1.1" fill="currentColor" stroke="none"/><circle cx="4.2" cy="12" r="1.1" fill="currentColor" stroke="none"/></svg>' +
      '选中左侧任意一条问题<br>这里会展开完整字段与修改建议' +
      '</div>';
    return;
  }

  if (state.mode === 'shop') {
    renderShopDetail(pane, state.selected);
    return;
  }

  const it = findIssue(state.selected);
  if (!it) {
    state.selected = null;
    renderDetail();
    return;
  }

  pane.innerHTML =
    '<div class="detail-head">' + DETAIL_CLOSE +
    '<div class="detail-title">' + esc(it.customer || '（无客户名称）') + '</div>' +
    '<div class="detail-meta">' +
    '<span class="mono">' + esc(it.license) + '</span>' +
    '<span>Excel 第 ' + it.row + ' 行</span>' +
    '<span class="level-tag ' + levelClass(it.level) + '">' + levelName(it.level) + '</span>' +
    '</div>' +
    '</div>' +
    '<div class="detail-body">' +
    '<div class="d-row"><div class="d-label">问题字段</div><div class="d-value">' + esc(it.field) + '</div></div>' +
    '<div class="d-row"><div class="d-label">当前值</div><div class="d-value ' + (it.value === '' || it.value == null ? 'is-empty' : 'mono') + '">' +
    (it.value === '' || it.value == null ? '（空）' : esc(it.value)) + '</div></div>' +
    '<div class="d-row"><div class="d-label">问题描述</div><div class="d-value">' + esc(it.message) + '</div></div>' +
    '<div class="d-row"><div class="d-label">修改建议</div><div class="d-suggest">' + esc(it.suggestion || '—') + '</div></div>' +
    '<div class="d-row"><div class="d-label">触发规则</div><div class="d-value"><span class="d-rule">' + esc(it.ruleId) + '</span> ' + esc(it.ruleName) + '</div></div>' +
    '</div>' +
    '<div class="detail-actions">' +
    '<button class="btn" id="copyCell">复制当前值</button>' +
    '<button class="btn" id="jumpShop">查看该户全部</button>' +
    '</div>';

  const copyBtn = $('copyCell');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard.writeText(it.value == null ? '' : String(it.value)).then(
        () => showToast('已复制：' + (it.value === '' ? '（空）' : it.value)),
        () => showToast('复制失败')
      );
    });
  }

  const jumpBtn = $('jumpShop');
  if (jumpBtn) {
    jumpBtn.addEventListener('click', () => {
      state.mode = 'shop';
      document.querySelectorAll('#viewSeg .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'shop'));
      state.selected = it.license || it.customer;
      renderList();
      renderDetail();
    });
  }
}

function renderShopDetail(pane, licenseKey) {
  const shops = shopMap(getFiltered());
  const s = shops.get(licenseKey);
  if (!s) {
    state.selected = null;
    renderDetail();
    return;
  }

  const items = s.issues
    .map(
      it =>
        '<div class="list-row" data-key="' + esc(issueKey(it)) + '" style="grid-template-columns:46px minmax(0,1fr) auto">' +
        '<span class="lr-no">' + it.row + '</span>' +
        '<span class="lr-field" title="' + esc(it.message) + '">' + esc(it.field) + ' · ' + esc(it.message) + '</span>' +
        '<span class="lr-level"><span class="level-tag ' + levelClass(it.level) + '">' + levelName(it.level) + '</span></span>' +
        '</div>'
    )
    .join('');

  pane.innerHTML =
    '<div class="detail-head">' + DETAIL_CLOSE +
    '<div class="detail-title">' + esc(s.customer || '（无客户名称）') + '</div>' +
    '<div class="detail-meta"><span class="mono">' + esc(s.license) + '</span><span>' + s.issues.length + ' 条问题</span></div>' +
    '</div>' +
    '<div class="detail-body">' +
    '<div class="d-label" style="margin-bottom:8px">该户全部问题</div>' +
    '<div style="margin:0 -18px">' + items + '</div>' +
    '</div>';
}

/* ---------- 视图切换 ---------- */

document.querySelectorAll('#viewSeg .seg-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    state.mode = btn.dataset.mode;
    state.selected = null;
    document.querySelectorAll('#viewSeg .seg-btn').forEach(b => b.classList.toggle('active', b === btn));
    renderBench();
  });
});

/* ---------- 键盘 ---------- */

document.addEventListener('keydown', e => {
  const tag = (e.target.tagName || '').toLowerCase();
  const typing = tag === 'input' || tag === 'textarea';

  if (e.key === '/' && !typing) {
    e.preventDefault();
    $('filterKeyword').focus();
    return;
  }
  if (e.key === 'Escape') {
    if (typing) {
      $('filterKeyword').blur();
      return;
    }
    const bench = $('resultBody');
    if (bench && bench.classList.contains('detail-open')) {
      bench.classList.remove('detail-open');
      return;
    }
  }
  if (typing) return;

  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!state.checked || !$('view-result').classList.contains('active')) return;
    e.preventDefault();
    const keys = currentKeys(getFiltered());
    if (!keys.length) return;
    const cur = keys.indexOf(state.selected);
    let next;
    if (cur === -1) next = 0;
    else next = e.key === 'ArrowDown' ? Math.min(cur + 1, keys.length - 1) : Math.max(cur - 1, 0);
    select(keys[next]);
  }
});

/* ---------- 导出 ---------- */

async function exportReport() {
  if (!state.result || !state.checked) {
    showToast('暂无可导出的校验结果，请先执行校验');
    return;
  }
  const layout = $('exportLayout').value || state.layout;
  const info = await window.api.exportReport({ layout });
  if (!info) return;
  const name = info.layout === 'full' ? '全量版' : '业务版';
  showToast(
    name + '底稿已导出：' + info.columns + ' 列，标黄 ' + num(info.marked) + ' 格' +
      (info.missed ? '（另有 ' + num(info.missed) + ' 条问题字段不在本版列内）' : '')
  );
}

/* ---------- 规则库 ---------- */

async function loadRulesPage() {
  const data = await window.api.listRules();
  const builtins = data.builtins || [];
  const custom = data.custom || [];

  const groups = {};
  builtins.forEach(r => {
    groups[r.group] = (groups[r.group] || 0) + 1;
  });
  const groupNames = Object.keys(groups);

  const summary = $('scopeSummary');
  if (summary) summary.textContent = '内置 ' + builtins.length + ' 条 · ' + groupNames.length + ' 组';

  $('ruleTotal').textContent = builtins.length;
  $('ruleGroupCount').textContent = groupNames.length;
  $('ruleCustom').textContent = custom.length;
  $('ruleGroups').innerHTML = groupNames
    .map(g => '<span class="group-chip">' + esc(g) + '<i>' + groups[g] + '</i></span>')
    .join('');

  // 导入页右侧的每组条数，避免面板空荡
  document.querySelectorAll('.scope-list li').forEach(li => {
    const em = li.querySelector('.scope-num');
    if (!em) return;
    const n = groups[li.dataset.group] || 0;
    em.textContent = n ? n + ' 条' : '—';
  });

  $('ruleTable').innerHTML =
    '<colgroup><col style="width:8%"><col style="width:33%"><col style="width:32%"><col style="width:14%"><col style="width:13%"></colgroup>' +
    '<thead><tr><th>编号</th><th>规则名称</th><th>校验字段</th><th>分组</th><th>级别</th></tr></thead>' +
    '<tbody>' +
    builtins
      .map(r => {
        const fields = (r.fields || []).join(' / ');
        return (
          '<tr>' +
          '<td class="col-mono">' + esc(r.id) + '</td>' +
          '<td>' + esc(r.name) + '</td>' +
          '<td class="col-fields" title="' + esc(fields) + '">' + esc(fields || '—') + '</td>' +
          '<td>' + esc(r.group) + '</td>' +
          '<td><span class="level-tag ' + levelClass(r.level) + '">' + levelName(r.level) + '</span></td>' +
          '</tr>'
        );
      })
      .join('') +
    '</tbody>';

  const cfg = await window.api.loadRules();
  const cfgDesc = cfg.description || '';
  const cfgCount = (cfg.rules || []).length;
  $('customRulesHint').innerHTML =
    cfgCount > 0
      ? '当前已启用 <b>' + cfgCount + '</b> 条可配置规则。' + esc(cfgDesc)
      : '当前未配置额外规则。' + esc(cfgDesc) + '，文件位置 <code>data/rules.json</code>';
}

/* ---------- 事件绑定 ---------- */

$('runCheck').addEventListener('click', runCheck);
$('exportReport').addEventListener('click', exportReport);
$('goImport').addEventListener('click', () => switchView('import'));

$('exportLayout').addEventListener('change', () => {
  state.layout = $('exportLayout').value;
});

$('detailPane').addEventListener('click', e => {
  if (e.target.closest('#closeDetail')) {
    $('resultBody').classList.remove('detail-open');
  }
});

$('filterKeyword').addEventListener('input', () => {
  state.keyword = $('filterKeyword').value;
  if (state.checked) renderBench();
});

$('clearFile').addEventListener('click', resetAll);
$('srcReset').addEventListener('click', resetAll);

function resetAll() {
  state.mainPath = null;
  state.refPath = null;
  state.result = null;
  state.checked = false;
  state.selected = null;
  state.keyword = '';
  state.level = '';
  state.group = '';

  markSlot('main', null);
  markSlot('ref', null);

  $('fileChip').hidden = true;
  $('importIntro').hidden = false;
  $('importBody').hidden = true;
  $('resultEmpty').hidden = false;
  $('resultBody').hidden = true;
  $('railBadge').hidden = true;
  $('filterKeyword').value = '';
  switchView('import');
}

// 点击 / 拖拽：大投放位与常驻投放条行为一致，落到哪个位就填哪个位
['main', 'ref'].forEach(which => {
  const ui = SLOT_UI[which];
  [ui.hero, ui.bar].forEach(id => {
    const el = $(id);
    if (!el) return;

    el.addEventListener('click', () => pickSlot(which));

    el.addEventListener('dragover', e => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.add('dragover');
    });
    el.addEventListener('dragleave', () => el.classList.remove('dragover'));
    el.addEventListener('drop', async e => {
      e.preventDefault();
      e.stopPropagation();
      el.classList.remove('dragover');
      if ($('dropzone').classList.contains('busy')) {
        showToast('正在解析上一份，稍等一下再放');
        return;
      }
      const file = e.dataTransfer.files && e.dataTransfer.files[0];
      if (!file) return;
      if (!/\.(xlsx|xls)$/i.test(file.name)) {
        showToast('仅支持 xlsx / xls 文件');
        return;
      }
      const p = window.api.getPathForFile(file);
      if (!p) return;
      applyPath(which, p);
      await refreshMerge();
    });
  });
});

// 整页都能接收拖拽：有空的投放位就补进去；两位都满了就提示落到指定位，避免悄悄替换
document.addEventListener('dragover', e => e.preventDefault());
document.addEventListener('drop', async e => {
  if (e.target.closest && e.target.closest('.slot, .src-slot')) return;
  e.preventDefault();
  if ($('dropzone').classList.contains('busy')) {
    showToast('正在解析上一份，稍等一下再放');
    return;
  }
  const file = e.dataTransfer.files && e.dataTransfer.files[0];
  if (!file) return;
  if (!/\.(xlsx|xls)$/i.test(file.name)) {
    showToast('仅支持 xlsx / xls 文件');
    return;
  }
  if (state.mainPath && state.refPath) {
    showToast('两份表都在了，要换哪一份请直接拖到对应的投放位');
    return;
  }
  const which = !state.mainPath ? 'main' : 'ref';
  const p = window.api.getPathForFile(file);
  if (!p) return;
  applyPath(which, p);
  await refreshMerge();
});

loadRulesPage();
switchView('import');
