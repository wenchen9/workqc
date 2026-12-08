// 内置规则库 + 规则引擎
// 字段名以国标维护表（69列）和逻辑错误汇总表（44列）的表头为准

const { readFileSync, existsSync } = require('fs');
const { join } = require('path');

const GROUPS = ['识别信息', '基本信息', '经营模式', '经营水平', '终端资源'];

// 省标对照文件（黄色错误汇总）中不参与校验的规则
const COMPARE_SKIP_RULES = new Set([
  '01-14l',
  '03-01e', '03-02e', '03-03e', '03-04e', '03-06e', '03-07e', '03-08e', '03-09e', '03-10e'
]);

// 常用枚举（实际数据为文本值，兼容编码数字）
const ENUM = {
  licenseStatus: ['初始申请', '正常经营', '暂停营业', '歇业', '注销', '责令停业', '收回', '1', '2', '3', '4', '5', '6', '7'],
  bizType: ['便利店', '烟草专业店', '超市', '商场', '娱乐服务类', '其他', '1', '2', '3', '4', '5', '6'],
  bizSubType: [
    '现代连锁便利店', '现代单体便利店', '传统便利店',
    '烟酒商店', '雪茄专业店', '电子烟专业店', '其他烟草专业店',
    '超市', '商场', '宾馆（酒店）', '餐馆', '休闲娱乐店', '其他',
    '11', '12', '13', '21', '22', '23', '24', '3', '4', '51', '52', '53', '6'
  ],
  circleType: ['商业娱乐区', '集贸区', '旅游景区', '交通枢纽区', '农林渔牧区', '工业区', '办公区', '居民区', '院校学区', '其他'],
  terminalType: ['现代终端', '普通终端', '1', '2'],
  modernTerminalSub: ['直营终端', '加盟终端', '合作终端', '一般现代终端', '普通终端', '1', '2', '3', '4'],
  marketType: ['城网', '农网', '1', '2'],
  townCode: ['主城区', '城乡结合区', '镇中心区', '镇乡结合区', '特殊区域', '乡中心区', '村庄', '111', '112', '121', '122', '123', '210', '220'],
  chainFlag: ['否', '是', '0', '1'],
  chainNature: ['非连锁', '直营', '加盟', '0', '1', '2'],
  chainScope: ['非连锁', '全国连锁', '省级连锁', '市级连锁', '县级连锁', '0', '1', '2', '3', '4'],
  systemFlag: ['否', '是', '0', '1'],
  orderMode: ['移动端订货', 'PC订货', '电话订货', '终端机订货', '其他', '1', '2', '3', '4', '5'],
  onlineFlag: ['否', '是', '0', '1'],
  orderCycle: ['一周一次', '两周一次', '一月一次', '其他', '1', '2', '3', '4'],
  payMode: ['批量代扣', '主动支付', '现金结算', '对公转账', '其他', '1', '2', '3', '4', '5'],
  allStore: ['否', '是', '0', '1'],
  // 国标系统里的真实下拉项是「行业外自有零售终端管理系统」，
  // 早期写成「行业外零售终端管理系统」会把这 6% 的正常数据判成枚举错误，
  // 两种写法都收，避免别的批次又冒出来
  manageSystem: [
    '否',
    '是，行业自有零售终端管理系统',
    '是，行业外自有零售终端管理系统',
    '是，行业外零售终端管理系统',
    '0', '1', '2'
  ],
  scanData: [
    '否',
    '是，由行业自有零售终端管理系统提供',
    '是，由行业外自有零售终端管理系统提供',
    '是，由行业外零售终端管理系统提供',
    '0', '1', '2'
  ],
  smokeArea: ['无', '有', '0', '1'],
  seasonType: ['非季节性客户', '景区', '渔区', '牧区', '高寒地区', '其他'],
  specialType: ['非特殊客户', '铁路', '监狱', '军队'],
  mutualGroup: ['非小组成员', '组长', '副组长', '组员'],
  businessHours: ['12小时以下/天', '12-16小时/天', '16-24小时/天', '全天营业', '1', '2', '3', '4'],
  creditLevel: ['AAA', 'AA', 'A', 'B', 'C', 'D']
};

function isEmpty(v) {
  return v === null || v === undefined || String(v).trim() === '';
}

function str(v) {
  return isEmpty(v) ? '' : String(v).trim();
}

function norm(v) {
  return str(v).replace(/[\s（）()]/g, '');
}

function actualField(row, names) {
  for (const n of names) {
    if (row[n] !== undefined) return n;
  }
  return names[names.length - 1];
}

// 日期兼容：yyyy-mm-dd / yyyymmdd / Excel 日期数字
function checkDate(v) {
  if (isEmpty(v)) return true;
  const s = str(v);
  if (/^\d{8}$/.test(s)) {
    const y = +s.slice(0, 4), m = +s.slice(4, 6), d = +s.slice(6, 8);
    return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  }
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    return y >= 1900 && m >= 1 && m <= 12 && d >= 1 && d <= 31;
  }
  if (typeof v === 'number') return true; // Excel 序列日期
  return false;
}

function inEnum(v, list) {
  if (isEmpty(v)) return true;
  const nv = norm(v);
  return list.some(x => norm(x) === nv);
}

// 多值字段：订货方式是「移动端订货,PC订货」这种逗号拼接，
// 逐个值都要在枚举内，整串也要能匹配（避免把拆错的值放过去）
function inEnumMulti(v, list, multi) {
  if (isEmpty(v)) return true;
  if (!multi) return inEnum(v, list);
  if (inEnum(v, list)) return true;
  const parts = String(v)
    .split(/[,，、;；]/)
    .map(s => s.trim())
    .filter(Boolean);
  if (!parts.length) return true;
  return parts.every(p => inEnum(p, list));
}

function makeRule(id, group, name, level, check, fields) {
  return { id, group, name, level, check, fields: fields || [], source: '内置规则' };
}

// 五张门店照片列（国标表 17-21 列），人工核对时就是把填「无」的格子标黄
const PHOTO_FIELDS = ['门头照片', '许可证照片', '卷烟经营照片', '店铺周边环境照片', '店铺内部环境照片'];
const PHOTO_NONE_VALUES = ['无', '沒有', '没有', '否', '空', '/', '暂无'];

// 同一字段在两类表里的两种列名：单表看国标原名，拼接后看「国标」前缀
// 规则的可执行判断和取值都要认这两种写法，否则拼好的表里这几条会静默失效
const FIELD_ALIASES = {
  是否使用零售终端管理系统: ['是否使用零售终端管理系统', '国标是否使用零售终端管理系统'],
  是否可获取终端扫码数据: ['是否可获取终端扫码数据', '国标是否可获取终端扫码数据'],
  // 同名不同义：省标「订货方式」是网上订货/移动订货（手机）的业务叫法，
  // 规范枚举在国标侧；「订货周期」省标是星期几，国标才是频次。
  // 拼接后必须优先查国标列，否则会把整批数据误判成枚举错误。
  订货方式: ['国标订货方式', '订货方式'],
  订货周期: ['国标订货周期', '订货周期']
};
const aliasesOf = f => FIELD_ALIASES[f] || [f];

// ---------- 内置规则 ----------
function builtinRules() {
  const R = [];

  // ===== 1）识别信息：必填 =====
  const req1 = [
    ['01-01', '统一社会信用代码', '统一社会信用代码'],
    ['01-02', '零售许可证号', '零售户许可证号'],
    ['01-03', '零售许可证状态', '零售户许可证状态'],
    ['01-04', '零售许可证有效期起', '零售户许可证有效期起'],
    ['01-05', '零售许可证有效期止', '零售户许可证有效期止'],
    ['01-06', '经营场所', '经营场所'],
    ['01-08', '企业（字号）名称', '客户名称'],
    ['01-09', '负责人（经营者）姓名', '负责人（经营者）姓名'],
    ['01-11', '实际经营者姓名', '实际经营者姓名'],
    ['01-13', '店铺门头名称', '店铺门头名称'],
    ['01-14', '店铺具体地址', '店铺具体地址'],
    ['01-15', '订货电话', '订货电话'],
  ];
  for (const [id, name, field] of req1) {
    R.push(makeRule(id, '识别信息', `${name}必填`, 'error', row => {
      const v = row[field];
      if (isEmpty(v)) {
        return { field, value: v, message: `${name}字段不得为空`, suggestion: '请补充填写' };
      }
      return null;
    }, [field]));
  }

  // 五张门店照片：不再只查「门店照片」这个不存在的虚拟列，
  // 逐列检查内容，填「无」的单独标出来提醒（对齐人工逐格标黄的做法）
  PHOTO_FIELDS.forEach((field, i) => {
    R.push(makeRule('01-16' + 'abcde'[i], '识别信息', `${field}填写为无`, 'warning', row => {
      const v = str(row[field]).trim();
      if (PHOTO_NONE_VALUES.includes(v)) {
        return {
          field,
          value: v,
          message: `${field}填写为“${v}”`,
          suggestion: '请核实该照片是否确实缺失，缺失的尽快补拍上传'
        };
      }
      return null;
    }, [field]));
  });

  // 五列全空才算一张都没有；填「无」的情况已由上面逐列提醒，不重复报错
  R.push(makeRule('01-17', '识别信息', '门店照片至少1张', 'error', row => {
    const present = PHOTO_FIELDS.filter(f => !isEmpty(row[f]));
    if (present.length === 0) {
      return { field: PHOTO_FIELDS[0], value: '', message: '五张门店照片列均未填写', suggestion: '请至少补充门头照片与许可证照片' };
    }
    return null;
  }, PHOTO_FIELDS));

  // ===== 1）识别信息：枚举/格式 =====
  R.push(makeRule('01-03e', '识别信息', '零售许可证状态枚举', 'error', row => {
    const v = row['零售户许可证状态'];
    if (!inEnum(v, ENUM.licenseStatus)) {
      return { field: '零售户许可证状态', value: v, message: `许可证状态“${v}”不在允许范围内（初始申请/正常经营/暂停营业/歇业/注销/责令停业/收回）`, suggestion: '请修正为规范枚举值' };
    }
    return null;
  }, ['零售户许可证状态']));

  for (const [id, name, field] of [['01-04f', '许可证有效期起日期格式', '零售户许可证有效期起'], ['01-05f', '许可证有效期止日期格式', '零售户许可证有效期止']]) {
    R.push(makeRule(id, '识别信息', name, 'error', row => {
      const v = row[field];
      if (!isEmpty(v) && !checkDate(v)) {
        return { field, value: v, message: `${field}日期格式应为yyyymmdd或yyyy-mm-dd`, suggestion: '请修正日期格式' };
      }
      return null;
    }, [field]));
  }

  // 01-07 许可范围
  R.push(makeRule('01-07', '识别信息', '许可范围包含卷烟本店零售、雪茄烟本店零售', 'warning', row => {
    const v = row['许可范围'];
    if (isEmpty(v)) return null;
    if (!str(v).includes('卷烟本店零售') || !str(v).includes('雪茄烟本店零售')) {
      return { field: '许可范围', value: v, message: '许可范围一般应包含“卷烟本店零售、雪茄烟本店零售”', suggestion: '请核实许可范围是否齐全', level: 'warning' };
    }
    return null;
  }, ['许可范围']));

  // 01-14 地址与市场类型匹配
  R.push(makeRule('01-14l', '识别信息', '店铺地址与城乡分类匹配', 'suspect', row => {
    const addr = row['店铺具体地址'] || row['经营地址'];
    const code = row['城乡分类代码'] || row['国标城乡分类代码'];
    if (isEmpty(addr) || isEmpty(code)) return null;
    if (str(addr).includes('村') && (norm(code) === norm('镇中心区') || str(row['市场类型']) === '城镇')) {
      return { field: actualField(row, ['店铺具体地址', '经营地址']), value: addr, message: '地址含“村”，但城乡分类为镇中心区/市场类型为城镇，疑似错误', suggestion: '请核实地址与城乡分类是否一致', level: 'suspect' };
    }
    return null;
  }, ['店铺具体地址', '经营地址', '城乡分类代码', '市场类型']));

  // ===== 2）基本信息 =====
  const req2 = [
    ['02-01', '入网日期', '入网日期'],
    ['02-09', '卷烟客户档位', '卷烟客户档位'],
    ['02-10', '雪茄烟客户档位', '雪茄烟客户档位'],
    ['02-11', '信用等级', '信用等级'],
    ['02-12', '季节性客户类型', '季节性客户类型'],
    ['02-13', '特殊客户类型', '特殊客户类型'],
    ['02-14', '诚信互助小组', '诚信互助小组'],
  ];
  for (const [id, name, field] of req2) {
    R.push(makeRule(id, '基本信息', `${name}必填`, 'error', row => {
      const v = row[field];
      if (isEmpty(v)) {
        return { field, value: v, message: `${name}字段不得为空`, suggestion: '请补充填写' };
      }
      return null;
    }, [field]));
  }

  R.push(makeRule('02-01f', '基本信息', '入网日期格式', 'error', row => {
    const v = row['入网日期'];
    if (!isEmpty(v) && !checkDate(v)) {
      return { field: '入网日期', value: v, message: '入网日期格式应为yyyymmdd或yyyy-mm-dd', suggestion: '请修正日期格式' };
    }
    return null;
  }, ['入网日期']));

  // 枚举校验（按国标字段，兼容"国标xxx"列）
  const enumRules = [
    ['02-02e', '业态类型枚举', '业态类型', ['国标业态类型'], ENUM.bizType],
    ['02-03e', '业态细分枚举', '业态细分', ['国标业态细分'], ENUM.bizSubType],
    ['02-04e', '商圈类型枚举', '商圈类型', ['国标商圈类型'], ENUM.circleType],
    ['02-05e', '终端类型枚举', '终端类型', ['国标终端类型'], ENUM.terminalType],
    ['02-06e', '现代终端细分枚举', '现代终端细分', ['国标现代终端细分'], ENUM.modernTerminalSub],
    ['02-07e', '市场类型枚举', '市场类型', ['国标市场类型'], ENUM.marketType],
    ['02-08e', '城乡分类代码枚举', '城乡分类代码', ['国标城乡分类代码'], ENUM.townCode],
    ['02-11e', '信用等级枚举', '信用等级', [], ['AAA', 'AA', 'A', 'B', 'C', 'D']],
    ['02-12e', '季节性客户类型枚举', '季节性客户类型', [], ENUM.seasonType],
    ['02-13e', '特殊客户类型枚举', '特殊客户类型', [], ENUM.specialType],
    ['02-14e', '诚信互助小组枚举', '诚信互助小组', [], ENUM.mutualGroup],
  ];
  for (const [id, name, field, aliases, list] of enumRules) {
    R.push(makeRule(id, '基本信息', name, 'error', row => {
      let v;
      for (const a of aliases) {
        if (v === undefined || v === null || v === '') v = row[a];
      }
      if (v === undefined || v === null || v === '') v = row[field];
      if (!inEnum(v, list)) {
        const reportField = row[field] !== undefined ? field : (aliases.find(a => row[a] !== undefined) || field);
        return { field: reportField, value: v, message: `${reportField}“${v}”不在允许范围内`, suggestion: '请修正为规范枚举值' };
      }
      return null;
    }, [field, ...aliases]));
  }

  // 档位枚举：卷烟 N档、雪茄 E/D/C/B/A 档
  R.push(makeRule('02-09e', '基本信息', '卷烟客户档位枚举', 'error', row => {
    const v = row['卷烟客户档位'];
    if (isEmpty(v)) return null;
    const m = /^(\d{1,2})档$/.exec(str(v));
    if (!m || +m[1] < 1 || +m[1] > 30) {
      return { field: '卷烟客户档位', value: v, message: '卷烟客户档位应为1-30档', suggestion: '请修正档位' };
    }
    return null;
  }, ['卷烟客户档位']));

  R.push(makeRule('02-10e', '基本信息', '雪茄烟客户档位枚举', 'error', row => {
    const v = row['雪茄烟客户档位'];
    if (isEmpty(v)) return null;
    if (!/^[EDCBA]档$/.test(str(v))) {
      return { field: '雪茄烟客户档位', value: v, message: '雪茄烟客户档位应为E/D/C/B/A档', suggestion: '请修正档位' };
    }
    return null;
  }, ['雪茄烟客户档位']));

  // 业态类型↔业态细分匹配
  R.push(makeRule('02-02l', '基本信息', '业态类型与业态细分匹配', 'error', row => {
    const type = row['业态类型'] || row['国标业态类型'];
    const sub = row['业态细分'] || row['国标业态细分'];
    const typeField = actualField(row, ['业态类型', '国标业态类型']);
    const subField = actualField(row, ['业态细分', '国标业态细分']);
    if (isEmpty(type) || isEmpty(sub)) return null;
    const t = norm(type), s = norm(sub);
    const map = {
      '便利店': ['现代连锁便利店', '现代单体便利店', '传统便利店'],
      '烟草专业店': ['烟酒商店', '雪茄专业店', '电子烟专业店', '其他烟草专业店'],
      '超市': ['超市'],
      '商场': ['商场'],
      '娱乐服务类': ['宾馆（酒店）', '餐馆', '休闲娱乐店'],
      '其他': ['其他'],
    };
    if (map[t] && !map[t].some(x => norm(x) === s)) {
      return { field: subField, value: sub, message: `业态类型“${type}”与业态细分“${sub}”不匹配`, suggestion: '请按国标对应关系修正业态细分', level: 'error' };
    }
    return null;
  }, ['业态类型', '国标业态类型', '业态细分', '国标业态细分']));

  // 经营业态不得为食杂店（针对省标对照列）
  R.push(makeRule('02-02s', '基本信息', '经营业态禁止食杂店', 'error', row => {
    const v = row['经营业态'];
    if (isEmpty(v)) return null;
    if (str(v).includes('食杂')) {
      return { field: '经营业态', value: v, message: '经营业态不得为食杂店', suggestion: '请按实际经营类型修正', level: 'error' };
    }
    return null;
  }, ['经营业态']));

  R.push(makeRule('02-02x', '基本信息', '经营业态(扩展)禁止食杂', 'error', row => {
    const v = row['经营业态(扩展)'];
    if (isEmpty(v)) return null;
    if (str(v).includes('食杂')) {
      return { field: '经营业态(扩展)', value: v, message: '经营业态(扩展)不得包含“食杂”字样', suggestion: '请修正经营业态扩展分类', level: 'error' };
    }
    return null;
  }, ['经营业态(扩展)']));

  // 商圈类型：省标↔国标映射（黄色文件常用商业（集贸）区）
  R.push(makeRule('02-04l', '基本信息', '商圈类型省标国标一致性', 'error', row => {
    const sheng = row['商圈类型'];
    const guo = row['国标商圈类型'];
    if (isEmpty(sheng) || isEmpty(guo)) return null;
    const map = {
      '商业（集贸）区': ['商业娱乐区', '集贸区'],
      '娱乐旅游区': ['旅游景区'],
      '旅客中转站': ['交通枢纽区'],
      '工业区/矿区': ['工业区'],
      '政务（商务）区': ['办公区'],
      '居民区': ['居民区'],
      '学区': ['院校学区'],
      '其它': ['其他'],
    };
    if (map[norm(sheng)] && !map[norm(sheng)].some(x => norm(x) === norm(guo))) {
      return { field: '国标商圈类型', value: guo, message: `商圈类型“${sheng}”与国标“${guo}”不一致`, suggestion: '请按省标国标映射表核实修正', level: 'error' };
    }
    return null;
  }, ['商圈类型', '国标商圈类型']));

  // 黄色文件常见：省标商圈类型为“商业（集贸）区”，要求细分核实
  R.push(makeRule('02-04s', '基本信息', '商圈类型需细分核实', 'suspect', row => {
    const sheng = row['商圈类型'];
    if (isEmpty(sheng)) return null;
    if (norm(sheng) === norm('商业（集贸）区')) {
      return { field: '商圈类型', value: sheng, message: '商圈类型“商业（集贸）区”需细分为具体商圈类型', suggestion: '请核实并细分为商业娱乐区/集贸区等具体类型', level: 'error' };
    }
    return null;
  }, ['商圈类型']));

  R.push(makeRule('02-04g', '基本信息', '国标商圈类型需核实', 'suspect', row => {
    const sheng = row['商圈类型'];
    const guo = row['国标商圈类型'];
    if (isEmpty(sheng) || isEmpty(guo)) return null;
    if (norm(sheng) === norm('商业（集贸）区') && (norm(guo) === norm('商业娱乐区') || norm(guo) === norm('集贸区'))) {
      return { field: '国标商圈类型', value: guo, message: '商圈类型省标为“商业（集贸）区”，国标取值需人工核实', suggestion: '请核实国标商圈类型是否准确', level: 'suspect' };
    }
    return null;
  }, ['商圈类型', '国标商圈类型']));

  // 市场类型↔城乡分类代码
  R.push(makeRule('02-07l', '基本信息', '市场类型与城乡分类代码匹配', 'error', row => {
    const marketField = actualField(row, ['国标市场类型', '市场类型']);
    const codeField = actualField(row, ['国标城乡分类代码', '城乡分类代码']);
    const market = row[marketField];
    const code = row[codeField];
    if (isEmpty(market) || isEmpty(code)) return null;
    const city = ['主城区', '城乡结合区', '镇中心区'];
    const rural = ['镇乡结合区', '乡中心区', '村庄'];
    const c = norm(code);
    if (city.some(x => norm(x) === c) && norm(market) !== norm('城网')) {
      return { field: marketField, value: market, message: `城乡分类代码为“${code}”时，市场类型应为“城网”`, suggestion: '请修正市场类型', level: 'error' };
    }
    if (rural.some(x => norm(x) === c) && norm(market) !== norm('农网')) {
      return { field: marketField, value: market, message: `城乡分类代码为“${code}”时，市场类型应为“农网”`, suggestion: '请修正市场类型', level: 'error' };
    }
    return null;
  }, ['市场类型', '国标市场类型', '城乡分类代码', '国标城乡分类代码']));

  // 省标市场类型/扩展与国标市场类型一致性（黄色文件对照）
  R.push(makeRule('02-07s', '基本信息', '省标市场类型与国标一致', 'suspect', row => {
    const guo = row['国标市场类型'];
    const sheng = row['市场类型'];
    if (isEmpty(guo)) return null;
    if (!isEmpty(sheng)) {
      if (norm(sheng) === norm('乡村') && norm(guo) === norm('城网')) {
        return { field: '市场类型', value: sheng, message: '省标市场类型为“乡村”时，国标应为“农网”', suggestion: '请核实省标市场类型', level: 'suspect' };
      }
      if (norm(sheng) === norm('城镇') && norm(guo) === norm('农网')) {
        return { field: '市场类型', value: sheng, message: '省标市场类型为“城镇”时，国标应为“城网”', suggestion: '请核实省标市场类型', level: 'suspect' };
      }
    }
    const ext = row['市场类型(扩展)'];
    if (!isEmpty(ext)) {
      if (str(ext).includes('乡村') && norm(guo) === norm('城网')) {
        return { field: '市场类型(扩展)', value: ext, message: '市场类型(扩展)含“乡村”时，国标应为“农网”', suggestion: '请核实市场类型(扩展)', level: 'suspect' };
      }
      if ((str(ext).includes('城区') || str(ext).includes('城郊') || str(ext).includes('城镇')) && norm(guo) === norm('农网')) {
        return { field: '市场类型(扩展)', value: ext, message: '市场类型(扩展)含“城区/城郊/城镇”时，国标应为“城网”', suggestion: '请核实市场类型(扩展)', level: 'suspect' };
      }
    }
    return null;
  }, ['市场类型', '市场类型(扩展)', '国标市场类型']));

  // 终端类型联动（普通终端/现代终端）
  R.push(makeRule('02-05l', '基本信息', '终端类型与零售终端管理系统联动', 'error', row => {
    const type = row['终端类型'] || row['国标终端类型'];
    if (isEmpty(type)) return null;
    const typeField = actualField(row, ['终端类型', '国标终端类型']);
    const systemField = actualField(row, ['是否使用零售终端管理系统', '国标是否使用零售终端管理系统']);
    const scanField = actualField(row, ['是否可获取终端扫码数据', '国标是否可获取终端扫码数据']);
    const subField = actualField(row, ['现代终端细分', '国标现代终端细分']);
    const system = row[systemField];
    const scan = row[scanField];
    const t = norm(type);
    if (t === norm('普通终端')) {
      if (!isEmpty(system) && norm(system) !== norm('否')) {
        return { field: systemField, value: system, message: '普通终端不应使用零售终端管理系统', suggestion: '请改为“否”', level: 'error' };
      }
      if (!isEmpty(scan) && norm(scan) !== norm('否')) {
        return { field: scanField, value: scan, message: '普通终端不应获取终端扫码数据', suggestion: '请改为“否”', level: 'error' };
      }
    }
    if (t === norm('现代终端')) {
      const sub = row[subField];
      if (!isEmpty(sub) && norm(sub) !== norm('一般现代终端') && !['直营终端', '加盟终端', '合作终端'].some(x => norm(x) === norm(sub))) {
        return { field: subField, value: sub, message: `现代终端的现代终端细分应为“一般现代终端”`, suggestion: '请修正现代终端细分', level: 'error' };
      }
      if (!isEmpty(system) && norm(system) === norm('否')) {
        return { field: systemField, value: system, message: '现代终端应使用零售终端管理系统', suggestion: '请选择行业自有或行业外系统', level: 'error' };
      }
      if (!isEmpty(scan) && norm(scan) === norm('否') && !isEmpty(system) && norm(system) !== norm('否')) {
        return { field: scanField, value: scan, message: '使用零售终端管理系统时，应可获取终端扫码数据', suggestion: '请选择行业自有或行业外提供扫码数据', level: 'error' };
      }
    }
    return null;
  }, ['终端类型', '国标终端类型', '现代终端细分', '国标现代终端细分', '是否使用零售终端管理系统', '国标是否使用零售终端管理系统', '是否可获取终端扫码数据', '国标是否可获取终端扫码数据']));

  // 终端层级大类联动（黄色文件专用）
  R.push(makeRule('02-05t', '基本信息', '终端层级大类与收银机/设备联动', 'error', row => {
    const layer = row['终端层级大类'];
    if (isEmpty(layer)) return null;
    const cash = row['是否收银机'];
    const device = row['终端设备'];
    const typeField = actualField(row, ['国标终端类型', '终端类型']);
    const type = row[typeField];
    if (norm(layer) === norm('普通终端')) {
      if (!isEmpty(cash) && norm(cash) !== norm('否')) {
        return { field: '是否收银机', value: cash, message: '普通终端的收银机应为“否”', suggestion: '请修正是否收银机', level: 'error' };
      }
      if (!isEmpty(device) && norm(device) !== norm('无')) {
        return { field: '终端设备', value: device, message: '普通终端的终端设备应为“无”', suggestion: '请修正终端设备', level: 'error' };
      }
      if (!isEmpty(type) && norm(type) !== norm('普通终端')) {
        return { field: typeField, value: type, message: '终端层级为普通终端时，国标终端类型应为“普通终端”', suggestion: '请修正终端类型', level: 'error' };
      }
    }
    if (norm(layer) === norm('现代终端')) {
      if (!isEmpty(cash) && norm(cash) !== norm('是')) {
        return { field: '是否收银机', value: cash, message: '现代终端的收银机应为“是”', suggestion: '请修正是否收银机', level: 'error' };
      }
      if (!isEmpty(device) && norm(device) === norm('无')) {
        return { field: '终端设备', value: device, message: '现代终端应配置具体终端设备', suggestion: '请填写具体设备类型', level: 'error' };
      }
    }
    return null;
  }, ['终端层级大类', '是否收银机', '终端设备', '国标终端类型']));

  // ===== 3）经营模式 =====
  const req3 = [
    ['03-01', '营业时间', '营业时间'],
    ['03-06', '是否行业自有流通品牌', '是否行业自有流通品牌'],
    ['03-07', '订货方式', '订货方式'],
    ['03-08', '是否商零网配', '是否商零网配'],
    ['03-09', '订货周期', '订货周期'],
    ['03-10', '结算方式', '结算方式'],
  ];
  for (const [id, name, field] of req3) {
    R.push(makeRule(id, '经营模式', `${name}必填`, 'error', row => {
      const v = row[field];
      if (isEmpty(v)) {
        return { field, value: v, message: `${name}字段不得为空`, suggestion: '请补充填写' };
      }
      return null;
    }, [field]));
  }

  // 第五个元素标记是否为多值字段（逗号拼接），逐个值校验
  const enum3 = [
    ['03-01e', '营业时间枚举', '营业时间', ENUM.businessHours, false],
    ['03-02e', '是否连锁枚举', '是否连锁', ENUM.chainFlag, false],
    ['03-03e', '连锁性质枚举', '连锁性质', ENUM.chainNature, false],
    ['03-04e', '连锁范围枚举', '连锁范围', ENUM.chainScope, false],
    ['03-06e', '是否行业自有流通品牌枚举', '是否行业自有流通品牌', ENUM.systemFlag, false],
    ['03-07e', '订货方式枚举', '订货方式', ENUM.orderMode, true],
    ['03-08e', '是否商零网配枚举', '是否商零网配', ENUM.onlineFlag, false],
    ['03-09e', '订货周期枚举', '订货周期', ENUM.orderCycle, false],
    ['03-10e', '结算方式枚举', '结算方式', ENUM.payMode, false],
  ];
  for (const [id, name, field, list, multi] of enum3) {
    const names = aliasesOf(field);
    R.push(makeRule(id, '经营模式', name, 'error', row => {
      const f = actualField(row, names);
      const v = row[f];
      if (!inEnumMulti(v, list, multi)) {
        return {
          field: f,
          value: v,
          message: `${name.replace(/枚举$/, '')}“${v}”不在允许范围内`,
          suggestion: '请修正为规范枚举值'
        };
      }
      return null;
    }, names));
  }

  // 连锁联动
  R.push(makeRule('03-02l', '经营模式', '是否连锁与连锁性质/范围/品牌联动', 'error', row => {
    const flag = row['是否连锁'];
    if (isEmpty(flag)) return null;
    const nature = row['连锁性质'];
    const scope = row['连锁范围'];
    const brand = row['连锁品牌名称'];
    if (norm(flag) === norm('否')) {
      if (!isEmpty(nature) && norm(nature) !== norm('非连锁')) {
        return { field: '连锁性质', value: nature, message: '非连锁时连锁性质应为“非连锁”', suggestion: '请修正连锁性质', level: 'error' };
      }
      if (!isEmpty(scope) && norm(scope) !== norm('非连锁')) {
        return { field: '连锁范围', value: scope, message: '非连锁时连锁范围应为“非连锁”', suggestion: '请修正连锁范围', level: 'error' };
      }
      if (!isEmpty(brand)) {
        return { field: '连锁品牌名称', value: brand, message: '非连锁时连锁品牌名称应为空', suggestion: '请清空连锁品牌名称', level: 'warning' };
      }
    }
    if (norm(flag) === norm('是')) {
      if (isEmpty(nature) || norm(nature) === norm('非连锁')) {
        return { field: '连锁性质', value: nature, message: '连锁时连锁性质应为“直营”或“加盟”', suggestion: '请填写连锁性质', level: 'error' };
      }
      if (isEmpty(scope) || norm(scope) === norm('非连锁')) {
        return { field: '连锁范围', value: scope, message: '连锁时连锁范围应为县级/市级/省级/全国连锁', suggestion: '请填写连锁范围', level: 'error' };
      }
      if (isEmpty(brand)) {
        return { field: '连锁品牌名称', value: brand, message: '连锁时应填写具体连锁品牌名称', suggestion: '请填写连锁品牌名称', level: 'error' };
      }
    }
    return null;
  }, ['是否连锁', '连锁性质', '连锁范围', '连锁品牌名称']));

  // ===== 4）经营水平 =====
  const req4 = [
    ['04-11', '是否三全门店', '是否三全门店'],
    ['04-12', '是否使用零售终端管理系统', '是否使用零售终端管理系统'],
    ['04-13', '是否可获取终端扫码数据', '是否可获取终端扫码数据'],
  ];
  for (const [id, name, field] of req4) {
    const names = aliasesOf(field);
    R.push(makeRule(id, '经营水平', `${name}必填`, 'error', row => {
      const f = actualField(row, names);
      const v = row[f];
      if (isEmpty(v)) {
        return { field: f, value: v, message: `${name}字段不得为空`, suggestion: '请补充填写' };
      }
      return null;
    }, names));
  }

  const enum4 = [
    ['04-11e', '是否三全门店枚举', '是否三全门店', ENUM.allStore],
    ['04-12e', '是否使用零售终端管理系统枚举', '是否使用零售终端管理系统', ENUM.manageSystem],
    ['04-13e', '是否可获取终端扫码数据枚举', '是否可获取终端扫码数据', ENUM.scanData],
  ];
  for (const [id, name, field, list] of enum4) {
    const names = aliasesOf(field);
    R.push(makeRule(id, '经营水平', name, 'error', row => {
      const f = actualField(row, names);
      const v = row[f];
      if (!inEnum(v, list)) {
        return { field: f, value: v, message: `${name.replace(/枚举$/, '')}“${v}”不在允许范围内`, suggestion: '请修正为规范枚举值' };
      }
      return null;
    }, names));
  }

  // 04-12/04-13 联动：行业外管理系统 ↔ 扫码数据
  const SYS_NAMES = aliasesOf('是否使用零售终端管理系统');
  const SCAN_NAMES = aliasesOf('是否可获取终端扫码数据');
  R.push(makeRule('04-12l', '经营水平', '零售终端管理系统与扫码数据联动', 'error', row => {
    const sysField = actualField(row, SYS_NAMES);
    const scanField = actualField(row, SCAN_NAMES);
    const system = row[sysField];
    const scan = row[scanField];
    if (isEmpty(system) || isEmpty(scan)) return null;
    const s = norm(system), c = norm(scan);
    if (s === norm('是，行业外零售终端管理系统') && c === norm('是，由行业自有零售终端管理系统提供')) {
      return { field: scanField, value: scan, message: '行业外系统不应获取行业自有扫码数据', suggestion: '请改为“否”或行业外提供', level: 'error' };
    }
    if (s === norm('是，行业自有零售终端管理系统') && c === norm('是，由行业外零售终端管理系统提供')) {
      return { field: scanField, value: scan, message: '行业自有系统不应获取行业外扫码数据', suggestion: '请改为行业自有提供', level: 'error' };
    }
    return null;
  }, [...SYS_NAMES, ...SCAN_NAMES]));

  // ===== 5）终端资源 =====
  const req5 = [
    ['05-01', '卷烟背柜数量', '卷烟背柜数量'],
    ['05-02', '卷烟前柜数量', '卷烟前柜数量'],
    ['05-03', '卷烟陈列面积', '卷烟陈列面积'],
    ['05-04', '卷烟品牌宣传位数量', '卷烟品牌宣传位数量'],
    ['05-05', '卷烟品牌宣传总面积', '卷烟品牌宣传总面积'],
    ['05-06', '卷烟品吸区', '卷烟品吸区'],
    ['05-07', '雪茄烟保湿房面积', '雪茄烟保湿房面积'],
    ['05-08', '雪茄烟保湿柜容积', '雪茄烟保湿柜容积'],
    ['05-09', '雪茄烟品鉴体验区面积', '雪茄烟品鉴体验区面积'],
    ['05-10', '雪茄烟专用陈列面积', '雪茄烟专用陈列面积'],
  ];
  for (const [id, name, field] of req5) {
    R.push(makeRule(id, '终端资源', `${name}必填`, 'error', row => {
      const v = row[field];
      if (isEmpty(v)) {
        return { field, value: v, message: `${name}字段不得为空`, suggestion: '请补充填写' };
      }
      return null;
    }, [field]));
  }

  R.push(makeRule('05-06e', '终端资源', '卷烟品吸区枚举', 'error', row => {
    const v = row['卷烟品吸区'];
    if (!inEnum(v, ENUM.smokeArea)) {
      return { field: '卷烟品吸区', value: v, message: '卷烟品吸区应为“无/有”', suggestion: '请修正为规范枚举值' };
    }
    return null;
  }, ['卷烟品吸区']));

  return R;
}

// ---------- 可配置规则（rules.json） ----------
function loadConfigRules(rulesPath) {
  if (!existsSync(rulesPath)) return [];
  let data;
  try {
    data = JSON.parse(readFileSync(rulesPath, 'utf8'));
  } catch {
    return [];
  }
  const rules = [];
  for (const cfg of data.rules || []) {
    if (!cfg.enabled && cfg.enabled !== undefined && !cfg.enabled) continue;
    if (cfg.type === 'required') {
      rules.push(makeRule(cfg.id, cfg.group || '自定义规则', cfg.name || `${cfg.field}必填`, cfg.level || 'error', row => {
        const v = row[cfg.field];
        if (isEmpty(v)) {
          return { field: cfg.field, value: v, message: cfg.message || `${cfg.field}字段不得为空`, suggestion: cfg.suggestion || '请补充填写' };
        }
        return null;
      }, [cfg.field]));
    } else if (cfg.type === 'enum') {
      rules.push(makeRule(cfg.id, cfg.group || '自定义规则', cfg.name || `${cfg.field}枚举`, cfg.level || 'error', row => {
        const v = row[cfg.field];
        if (!inEnum(v, cfg.allowed || [])) {
          return { field: cfg.field, value: v, message: cfg.message || `${cfg.field}“${v}”不在允许范围内`, suggestion: cfg.suggestion || '请修正枚举值' };
        }
        return null;
      }, [cfg.field]));
    } else if (cfg.type === 'format') {
      rules.push(makeRule(cfg.id, cfg.group || '自定义规则', cfg.name || `${cfg.field}格式`, cfg.level || 'error', row => {
        const v = row[cfg.field];
        if (isEmpty(v)) return null;
        if (cfg.format === 'date' && !checkDate(v)) {
          return { field: cfg.field, value: v, message: cfg.message || `${cfg.field}日期格式应为yyyymmdd或yyyy-mm-dd`, suggestion: cfg.suggestion || '请修正日期格式' };
        }
        if (cfg.format === 'number' && isNaN(Number(str(v)))) {
          return { field: cfg.field, value: v, message: cfg.message || `${cfg.field}应为数值`, suggestion: cfg.suggestion || '请填写数值' };
        }
        if (cfg.format === 'regex' && cfg.pattern && !new RegExp(cfg.pattern).test(str(v))) {
          return { field: cfg.field, value: v, message: cfg.message || `${cfg.field}不符合格式要求`, suggestion: cfg.suggestion || '请修正格式' };
        }
        return null;
      }, [cfg.field]));
    }
  }
  return rules;
}

// ---------- 引擎 ----------
function runRules(rows, options) {
  const opts = options || {};
  const headerSet = new Set([
    ...(opts.headers || []).map(n => String(n).trim()),
    ...(opts.rawHeaders || []).map(n => String(n).trim())
  ]);
  // 规则分三类：生效、因缺列跳过、按表类型不适用
  // 跳过的不只是不执行，还要回传给界面，避免把"没查"当成"查过了"
  const disabled = new Set(opts.disabledIds || []);
  const rules = [];
  const skipped = [];
  for (const r of opts.rules || builtinRules()) {
    if (disabled.has(r.id)) continue;
    if (opts.fileKind === 'compare' && COMPARE_SKIP_RULES.has(r.id)) continue;
    if (r.fields && r.fields.length && !r.fields.some(f => headerSet.has(String(f).trim()))) {
      skipped.push({
        id: r.id,
        name: r.name,
        group: r.group,
        level: r.level,
        missing: r.fields.filter(f => !headerSet.has(String(f).trim()))
      });
      continue;
    }
    rules.push(r);
  }
  const issues = [];
  const stats = { total: rows.length, passed: 0, problemRows: 0, issues: 0, byLevel: { error: 0, warning: 0, suspect: 0 }, byRule: {} };

  rows.forEach((row, idx) => {
    let rowIssues = [];
    for (const rule of rules) {
      let result;
      try {
        result = rule.check(row);
      } catch {
        continue;
      }
      if (!result) continue;
      const level = result.level || rule.level || 'error';
      const issue = {
        row: row.__rowNo || idx + 2,
        rowData: row,
        ruleId: rule.id,
        ruleName: rule.name,
        group: rule.group,
        field: result.field || '',
        value: result.value,
        level,
        message: result.message || '',
        suggestion: result.suggestion || '',
        basis: result.basis || rule.source
      };
      rowIssues.push(issue);
      stats.issues++;
      stats.byLevel[level] = (stats.byLevel[level] || 0) + 1;
      stats.byRule[rule.id] = (stats.byRule[rule.id] || 0) + 1;
    }
    if (rowIssues.length) {
      stats.problemRows++;
      issues.push(...rowIssues);
    } else {
      stats.passed++;
    }
  });

  return { issues, stats, rules, skipped };
}

module.exports = { builtinRules, loadConfigRules, runRules, ENUM };
