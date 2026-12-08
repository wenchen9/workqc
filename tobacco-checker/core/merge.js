// 双表拼接：省标《客户档案维护》为主表 + 国标《维护情况查询》为参照表
//
// 真实业务流程：两张导出表按许可证号拼成一张，再对拼好的表跑规则、标黄。
// 之前把人工纠错后的成品当成输入，判断对象就错了一环。
//
// 两条设计原则：
// 1. 按列名映射，不按列号搬运。各批次导出的列数会变（31 / 34 / 44 列都见过），
//    列号一旦错位整表就废了。
// 2. 主表一个字段都不丢。国标列只补不覆盖：与主表同名的加「国标」前缀，
//    规则库里写死了前缀的 9 个字段也一律加前缀，其余国标列保持原名，
//    这样规则既能按原名（统一社会信用代码、门头照片…）取到值，
//    也能按带前缀的名字（国标商圈类型、国标城乡分类代码…）取到值。
const { normKey } = require('./excel');

// 规则库里以「国标XXX」形式引用的字段，无论主表有没有同名列都必须加前缀
const GUOBIAO_PREFIX_FIELDS = [
  '终端类型',
  '现代终端细分',
  '是否使用零售终端管理系统',
  '是否可获取终端扫码数据',
  '业态类型',
  '业态细分',
  '市场类型',
  '城乡分类代码',
  '商圈类型'
];
const GUOBIAO_PREFIX_NORM = new Set(GUOBIAO_PREFIX_FIELDS.map(normKey));

// 派生列：主表没有、两张源表都没有，靠终端类型算出来
// 普通终端 → 否，现代终端 → 是
const COL_SLOT = '是否收银机';
const COL_NONG = '是否农网示范终端'; // 目前无规则，列保留、值留空
const SLOT_ANCHOR = '终端层级大类'; // 紧跟在终端层级大类后面，与业务习惯一致
const NONG_ANCHOR = '业态细分';

// 业务版底稿的列序（人工成品的排列习惯）。源表缺的列自动跳过，
// 源表多出来的列追加到末尾，保证两种版式都不丢数据。
const MERGED_ORDER = [
  '许可证号', '客户名称', '助记码', '客户编码', '店招名称', '负责人',
  '客户分档', '订货周期', '订货周次', '订货周期类型', '支付方式', '电访线路',
  '订货方式', '营销线路', '经营状态', '终端层级大类', '是否收银机', '终端设备',
  '国标终端类型', '国标现代终端细分', '国标是否使用零售终端管理系统',
  '国标是否可获取终端扫码数据',
  '经营业态', '经营业态(扩展)', '国标业态类型', '国标业态细分', '是否农网示范终端',
  '市场类型', '经营地址', '市场部', '经营者', '市场类型(扩展)', '国标市场类型',
  '连锁范围', '国标城乡分类代码', '文旅终端',
  '商圈类型', '国家局编码', '是否网配户', '雪茄档位', 'GIS经度', 'GIS纬度',
  '订货电话', '国标商圈类型'
];

const MAIN_KEY_CANDIDATES = ['许可证号', '客户编码'];
const REF_KEY_CANDIDATES = ['零售户许可证号', '客户编码'];

const MAIN_MARKERS = ['许可证号', '客户名称', '助记码', '客户分档', '终端层级大类'];
const REF_MARKERS = ['零售户许可证号', '零售户许可证状态', '许可范围', '统一社会信用代码'];

function pickKey(headerNorm, candidates) {
  for (const c of candidates) {
    if (headerNorm.includes(normKey(c))) return c;
  }
  return null;
}

// 用列名特征判断一份表是主表还是国标表
function detectRole(headerNorm) {
  const set = headerNorm || [];
  const mainHit = MAIN_MARKERS.filter(m => set.includes(normKey(m))).length;
  const refHit = REF_MARKERS.filter(m => set.includes(normKey(m))).length;
  if (refHit > mainHit) return 'ref';
  if (mainHit > 0) return 'main';
  return 'unknown';
}

// 许可证号可能被 Excel 读成数字、带小数点或前后有空格，统一成字符串再比
function keyOf(v) {
  if (v == null) return '';
  let s = String(v).trim();
  if (/^\d+\.0+$/.test(s)) s = s.replace(/\.0+$/, '');
  return s.replace(/\s+/g, '').toUpperCase();
}

function readCell(row, name) {
  if (!row) return '';
  const n = normKey(name);
  if (row[n] !== undefined) return row[n];
  if (row[name] !== undefined) return row[name];
  return '';
}

function indexByKey(rows, keyName) {
  const map = new Map();
  const dups = new Map();
  for (const row of rows) {
    const k = keyOf(readCell(row, keyName));
    if (!k) continue;
    if (map.has(k)) dups.set(k, (dups.get(k) || 1) + 1);
    else map.set(k, row);
  }
  return { map, dups };
}

function derivedValue(colName, refRow) {
  if (colName === COL_SLOT) {
    const t = String(readCell(refRow, '终端类型') || '').trim();
    if (!t) return refRow ? '否' : '';
    if (t.includes('现代')) return '是';
    if (t.includes('普通')) return '否';
    return '';
  }
  if (colName === COL_NONG) return ''; // 暂时无规则，不臆造取值
  return '';
}

// 生成拼接后的列计划：{ name, norm, src, from }
// src: main=主表原列 / ref=国标列 / derived=派生列
function buildColumns(mainParsed, refParsed) {
  const mainCols = mainParsed.rawHeaders
    .map((raw, i) => ({ raw: String(raw || '').trim(), norm: mainParsed.headerNorm[i] }))
    .filter(c => c.raw && c.norm);
  const refCols = refParsed.rawHeaders
    .map((raw, i) => ({ raw: String(raw || '').trim(), norm: refParsed.headerNorm[i] }))
    .filter(c => c.raw && c.norm);

  const mainNorm = new Set(mainCols.map(c => c.norm));
  const used = new Set();
  const cols = [];

  const push = (name, src, from) => {
    const n = normKey(name);
    if (!n || used.has(n)) return false;
    used.add(n);
    cols.push({ name, norm: n, src, from });
    return true;
  };

  // 主表：全部保留原名，在锚点列后面插入派生列
  for (const c of mainCols) {
    push(c.raw, 'main', c.raw);
    if (c.norm === normKey(SLOT_ANCHOR)) push(COL_SLOT, 'derived');
  }
  if (!used.has(normKey(COL_SLOT))) push(COL_SLOT, 'derived');

  // 国标：规则固定的 9 个字段 + 与主表同名的字段加前缀，其余保持原名
  for (const c of refCols) {
    const needPrefix = GUOBIAO_PREFIX_NORM.has(c.norm) || mainNorm.has(c.norm);
    const name = needPrefix && !c.raw.startsWith('国标') ? '国标' + c.raw : c.raw;
    push(name, 'ref', c.raw);
    if (c.norm === normKey(NONG_ANCHOR)) push(COL_NONG, 'derived');
  }
  if (!used.has(normKey(COL_NONG))) push(COL_NONG, 'derived');

  return { cols, mainCols, refCols };
}

// 业务版底稿列：按人工成品的习惯排序并收窄到那 44 列。
// 主表自身多出来的列（如「雪茄终端」）追加在末尾，避免版式收窄变成丢数据；
// 国标侧那些没进业务版的列不追加 —— 这正是「业务版」与「全量版」的区别。
function narrowOrder(headers, mainHeaders) {
  const set = new Map(headers.map(h => [normKey(h), h]));
  const order = [];
  const used = new Set();
  for (const name of MERGED_ORDER) {
    const n = normKey(name);
    if (set.has(n) && !used.has(n)) {
      used.add(n);
      order.push(set.get(n));
    }
  }
  const mainSet = new Set((mainHeaders || []).map(normKey));
  for (const h of headers) {
    const n = normKey(h);
    if (!used.has(n) && mainSet.has(n)) {
      used.add(n);
      order.push(h);
    }
  }
  return order;
}

/**
 * @param {object} mainParsed parseExcel 结果：主表（客户档案维护）
 * @param {object} refParsed  parseExcel 结果：国标表
 */
function mergeTables(mainParsed, refParsed) {
  const mainKey = pickKey(mainParsed.headerNorm || [], MAIN_KEY_CANDIDATES);
  const refKey = pickKey(refParsed.headerNorm || [], REF_KEY_CANDIDATES);
  if (!mainKey) throw new Error('主表找不到「许可证号」列，无法拼接');
  if (!refKey) throw new Error('国标表找不到「零售户许可证号」列，无法拼接');

  const { cols } = buildColumns(mainParsed, refParsed);
  const { map: refIndex, dups: refDups } = indexByKey(refParsed.rows, refKey);
  const { dups: mainDups } = indexByKey(mainParsed.rows, mainKey);

  const rows = [];
  const matchedKeys = new Set();
  const onlyMain = [];
  let mainNoKey = 0;

  for (const row of mainParsed.rows) {
    const k = keyOf(readCell(row, mainKey));
    const ref = k ? refIndex.get(k) || null : null;
    if (!k) mainNoKey++;
    if (k && ref) matchedKeys.add(k);
    else if (k) {
      onlyMain.push({
        key: k,
        customer: readCell(row, '客户名称') || readCell(row, '店招名称') || ''
      });
    }

    const out = {};
    for (const c of cols) {
      let v;
      if (c.src === 'main') v = readCell(row, c.from);
      else if (c.src === 'ref') v = ref ? readCell(ref, c.from) : '';
      else v = derivedValue(c.name, ref);
      if (v == null) v = '';
      out[c.name] = v;
      out[c.norm] = v; // 规则按无空格名取值的兜底
    }
    out.__rowNo = row.__rowNo;
    out.__key = k;
    out.__refMissing = !ref;
    rows.push(out);
  }

  const onlyRef = [];
  let refNoKey = 0;
  for (const [k, ref] of refIndex) {
    if (!matchedKeys.has(k)) {
      onlyRef.push({
        key: k,
        customer: readCell(ref, '客户名称') || readCell(ref, '零售户名称') || ''
      });
    }
  }
  // 许可证号为空的行进不了索引，但也必须报出来，否则等于悄悄丢行
  refNoKey = refParsed.rows.length - refIndex.size - [...refDups.values()].reduce((a, n) => a + (n - 1), 0);

  const headers = cols.map(c => c.name);
  const narrowHeaders = narrowOrder(
    headers,
    mainParsed.rawHeaders.map(h => String(h || '').trim()).filter(Boolean)
  );

  return {
    headers,
    headerNorm: cols.map(c => c.norm),
    narrowHeaders,
    rows,
    colPlan: cols,
    stats: {
      mainKey,
      refKey,
      mainRows: mainParsed.rows.length,
      refRows: refParsed.rows.length,
      mergedRows: rows.length,
      matched: matchedKeys.size,
      onlyMainCount: onlyMain.length,
      onlyRefCount: onlyRef.length,
      mainNoKeyRows: mainNoKey,
      refNoKeyRows: Math.max(refNoKey, 0),
      onlyMain: onlyMain.slice(0, 200),
      onlyRef: onlyRef.slice(0, 200),
      dupMainKeys: [...mainDups.entries()].slice(0, 50),
      dupRefKeys: [...refDups.entries()].slice(0, 50),
      totalColumns: headers.length,
      narrowColumns: narrowHeaders.length,
      mainColumns: mainParsed.rawHeaders.filter(Boolean).length,
      refColumns: refParsed.rawHeaders.filter(Boolean).length,
      hasSlotColumn: headers.includes(COL_SLOT),
      hasNongColumn: headers.includes(COL_NONG),
      refMissingRows: rows.filter(r => r.__refMissing).length
    }
  };
}

module.exports = {
  mergeTables,
  detectRole,
  keyOf,
  narrowOrder,
  MERGED_ORDER,
  GUOBIAO_PREFIX_FIELDS,
  COL_SLOT,
  COL_NONG
};
