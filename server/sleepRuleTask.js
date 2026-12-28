import { 查询异常规则定义 } from './abnormalRules.js';
import {
  规范化MAC,
  规范化睡眠报告,
  读取睡眠报告契约,
  解析时间毫秒,
} from './appSleepReports.js';

export { 规范化MAC, 规范化睡眠报告 } from './appSleepReports.js';

const 上海时区偏移毫秒 = 8 * 60 * 60 * 1000;
const 最少有效历史夜晚 = 14;
const 规则批次编号 = Array.from({ length: 4 }, (_, 索引) => `H${String(索引 + 1).padStart(2, '0')}`);
const 全部规则编号 = Array.from({ length: 14 }, (_, 索引) => `H${String(索引 + 1).padStart(2, '0')}`);
const 默认批次大小 = 400;
const 判断容差 = 1e-9;

function 转毫秒(时间) {
  if (时间 instanceof Date) return 时间.getTime();
  if (typeof 时间 === 'number') return 时间;
  return Date.parse(String(时间 ?? ''));
}

export function 解析规则任务批次(现在 = new Date()) {
  const 毫秒 = 转毫秒(现在);
  if (!Number.isFinite(毫秒)) {
    return { 应执行: false, 批次: null, 规则编码: [] };
  }
  const 上海时间 = new Date(毫秒 + 上海时区偏移毫秒);
  const 小时 = 上海时间.getUTCHours();
  const 分钟 = 上海时间.getUTCMinutes();
  const 秒 = 上海时间.getUTCSeconds();
  const 毫秒部分 = 上海时间.getUTCMilliseconds();
  if (分钟 !== 0 || 秒 !== 0 || 毫秒部分 !== 0 || 小时 < 6 || 小时 > 18) {
    return { 应执行: false, 批次: null, 规则编码: [] };
  }
  if (小时 <= 11) {
    return { 应执行: true, 批次: 'H01-H04', 规则编码: [...规则批次编号] };
  }
  return { 应执行: true, 批次: '全部', 规则编码: [...全部规则编号] };
}

function 格式化上海时间(毫秒) {
  return `${new Date(毫秒 + 上海时区偏移毫秒).toISOString().slice(0, 23)}+08:00`;
}

function 转换上海日期(时间) {
  const 毫秒 = 转毫秒(时间);
  if (!Number.isFinite(毫秒)) return null;
  return new Date(毫秒 + 上海时区偏移毫秒).toISOString().slice(0, 10);
}

function 偏移日期(日期文本, 天数) {
  const 日期 = new Date(`${日期文本}T00:00:00.000Z`);
  日期.setUTCDate(日期.getUTCDate() + 天数);
  return 日期.toISOString().slice(0, 10);
}

function 中位数(数值列表) {
  if (!数值列表.length) return null;
  const 排序后 = [...数值列表].sort((左, 右) => 左 - 右);
  const 中间 = Math.floor(排序后.length / 2);
  if (排序后.length % 2 === 1) return 排序后[中间];
  return (排序后[中间 - 1] + 排序后[中间]) / 2;
}

export function 计算基线门槛(历史值列表, 最低变化量, 窗口晚数 = 1) {
  const 历史值 = (Array.isArray(历史值列表) ? 历史值列表 : [])
    .map(Number)
    .filter((数值) => Number.isFinite(数值));
  if (历史值.length < 最少有效历史夜晚) {
    return {
      baselineCount: 历史值.length,
      baseline: null,
      scale: null,
      limit: null,
      reason: 'baseline',
    };
  }
  const 基线 = 中位数(历史值);
  const 绝对偏差 = 历史值.map((数值) => Math.abs(数值 - 基线));
  const 中位绝对偏差 = 中位数(绝对偏差);
  const 波动值 = 1.4826 * 中位绝对偏差;
  const 倍数 = Number(窗口晚数) === 1 ? 2 : 1.5;
  const 最低值 = Number.isFinite(Number(最低变化量)) ? Number(最低变化量) : 0;
  return {
    baselineCount: 历史值.length,
    baseline: 基线,
    scale: 波动值,
    limit: Math.max(最低值, 倍数 * 波动值),
    reason: null,
  };
}

function 评估方向分支({
  指标编码,
  指标名称,
  方向,
  最低变化量,
  窗口晚数,
  最近值列表,
  历史值列表,
  最低命中晚数 = null,
}) {
  const 门槛 = 计算基线门槛(历史值列表, 最低变化量, 窗口晚数);
  const 最近值 = Array.from({ length: 窗口晚数 }, (_, 索引) => {
    const 原值 = 最近值列表?.[索引];
    if (原值 === null || 原值 === undefined || 原值 === '') return null;
    const 数值 = Number(原值);
    return Number.isFinite(数值) ? 数值 : null;
  });
  const 方向数 = 方向 === 'DOWN' ? -1 : 1;
  const 最近差值 = 最近值.map((数值) =>
    数值 === null || 门槛.baseline === null ? null : 数值 - 门槛.baseline,
  );
  const 需要晚数 =
    最低命中晚数 ?? (窗口晚数 === 7 ? 5 : 窗口晚数);
  const 证据 = {
    tag: `${指标编码}:${方向数}:${Number(最低变化量)}:${窗口晚数}`,
    indicatorCode: 指标编码,
    indicatorName: 指标名称,
    direction: 方向,
    windowNights: 窗口晚数,
    baselineCount: 门槛.baselineCount,
    needed: 需要晚数,
    recent: 最近值,
    baseline: 门槛.baseline,
    scale: 门槛.scale,
    limit: 门槛.limit,
    delta: 最近差值,
    reason: 门槛.reason,
    met: null,
  };

  if (门槛.reason === 'baseline') return 证据;
  const 非空差值 = 最近差值.filter((差值) => 差值 !== null);
  if (最近差值[0] === null || 非空差值.length < 需要晚数) {
    return { ...证据, reason: 'coverage' };
  }
  const 达到门槛数 = 非空差值.filter(
    (差值) => 方向数 * 差值 >= 门槛.limit - 判断容差,
  ).length;
  const 当前晚命中 = 方向数 * 最近差值[0] >= 门槛.limit - 判断容差;
  return {
    ...证据,
    reason: null,
    met: 当前晚命中 && 达到门槛数 >= 需要晚数,
  };
}

function 是规范化报告(报告) {
  if (!报告 || typeof 报告 !== 'object' || Array.isArray(报告)) return false;
  if (!Object.hasOwn(报告, 'mac') || !Object.hasOwn(报告, 'day')) return false;
  if (
    Object.hasOwn(报告, 'turn_count') ||
    Object.hasOwn(报告, 'go_bed') ||
    Object.hasOwn(报告, 'sleep_start')
  ) {
    return false;
  }
  return [
    'heartRate',
    'respiratoryRate',
    'durationMinutes',
    'sleepMinutes',
    'tibMinutes',
    'turnCount',
    'sleepStartMs',
    'goBedMinute',
    'leaveBedMinute',
    'wakeMinutes',
    'deepMinutes',
    'lightMinutes',
    'remMinutes',
  ].some((键) => Object.hasOwn(报告, 键));
}

function 取得规范报告(报告) {
  return 是规范化报告(报告) ? 报告 : 规范化睡眠报告(报告);
}

function 取有限数(原值) {
  if (原值 === null || 原值 === undefined || 原值 === '') return null;
  const 数值 = Number(原值);
  return Number.isFinite(数值) ? 数值 : null;
}

function 取得睡眠窗口分钟(报告) {
  if (Object.hasOwn(报告, 'durationMinutes')) {
    return 取有限数(报告.durationMinutes);
  }
  const 入睡毫秒 = 取有限数(报告.sleepStartMs);
  const 睡醒毫秒 = 取有限数(报告.sleepEndMs);
  if (入睡毫秒 !== null && 睡醒毫秒 !== null && 睡醒毫秒 > 入睡毫秒) {
    return (睡醒毫秒 - 入睡毫秒) / 60_000;
  }
  if (Object.hasOwn(报告, 'duration')) return 取有限数(报告.duration);
  return null;
}

function 取得睡眠分钟(报告) {
  if (Object.hasOwn(报告, 'sleepMinutes')) return 取有限数(报告.sleepMinutes);
  if (Object.hasOwn(报告, 'sleep')) return 取有限数(报告.sleep);
  return 取得睡眠窗口分钟(报告);
}

function 取得在床分钟(报告) {
  if (Object.hasOwn(报告, 'tibMinutes')) return 取有限数(报告.tibMinutes);
  if (Object.hasOwn(报告, 'tib')) return 取有限数(报告.tib);
  const 上床毫秒 = 取有限数(报告.goBedMs);
  const 离床毫秒 = 取有限数(报告.leaveBedMs);
  if (上床毫秒 !== null && 离床毫秒 !== null && 离床毫秒 > 上床毫秒) {
    return (离床毫秒 - 上床毫秒) / 60_000;
  }
  return null;
}

function 取得翻身次数(报告) {
  if (!Object.hasOwn(报告, 'turnCount')) return null;
  const 值 = 报告.turnCount;
  if (typeof 值 !== 'number') return null;
  if (!Number.isSafeInteger(值) || 值 < 0) return null;
  return 值;
}

function 取得结构时长分钟(报告, 候选键) {
  for (const 键 of 候选键) {
    if (!Object.hasOwn(报告, 键)) continue;
    const 数值 = 取有限数(报告[键]);
    if (数值 === null || 数值 < 0 || 数值 > 1440) return null;
    return 数值;
  }
  return null;
}

function 计算睡眠结构占比(报告) {
  const 睡眠分钟 = 取得有效睡眠分钟(报告);
  if (睡眠分钟 === null || 睡眠分钟 < 240 - 判断容差) return null;
  const 觉醒分钟 = 取得结构时长分钟(报告, ['wakeMinutes', 'wake']);
  const 深睡分钟 = 取得结构时长分钟(报告, ['deepMinutes', 'deep', 'deepSleepMinutes']);
  const 浅睡分钟 = 取得结构时长分钟(报告, ['lightMinutes', 'light', 'lightSleepMinutes']);
  const 快速眼动分钟 = 取得结构时长分钟(报告, ['remMinutes', 'rem', 'remSleepMinutes']);
  if (
    觉醒分钟 === null ||
    深睡分钟 === null ||
    浅睡分钟 === null ||
    快速眼动分钟 === null
  ) {
    return null;
  }
  if (
    觉醒分钟 > 睡眠分钟 + 判断容差 ||
    深睡分钟 > 睡眠分钟 + 判断容差 ||
    浅睡分钟 > 睡眠分钟 + 判断容差 ||
    快速眼动分钟 > 睡眠分钟 + 判断容差
  ) {
    return null;
  }
  const 分期合计 = 深睡分钟 + 浅睡分钟 + 快速眼动分钟;
  if (Math.abs(分期合计 - (睡眠分钟 - 觉醒分钟)) > 2 / 60 + 判断容差) {
    return null;
  }
  return {
    deepQuality: (深睡分钟 / 睡眠分钟) * 100,
    lightQuality: (浅睡分钟 / 睡眠分钟) * 100,
    remQuality: (快速眼动分钟 / 睡眠分钟) * 100,
  };
}

function 计算在床中点分钟(报告) {
  const 上床分钟 = 取得有效时间分钟(报告.goBedMinute);
  const 离床分钟 = 取得有效时间分钟(报告.leaveBedMinute);
  if (上床分钟 === null || 离床分钟 === null) return null;
  let 在床跨度 = (离床分钟 - 上床分钟 + 一日分钟数) % 一日分钟数;
  if (在床跨度 === 0) {
    const 在床分钟 = 取有限数(报告.tibMinutes);
    if (在床分钟 !== 1440) return null;
    在床跨度 = 1440;
  }
  return (上床分钟 + 在床跨度 / 2) % 一日分钟数;
}

function 取得有效睡眠分钟(报告) {
  const 睡眠分钟 = 取得睡眠分钟(报告);
  if (睡眠分钟 === null || 睡眠分钟 < 0 || 睡眠分钟 > 1440) return null;
  if (
    Object.hasOwn(报告, 'durationMinutes') ||
    Object.hasOwn(报告, 'duration')
  ) {
    const 窗口分钟 = Object.hasOwn(报告, 'durationMinutes')
      ? 取有限数(报告.durationMinutes)
      : 取有限数(报告.duration);
    if (
      窗口分钟 === null ||
      窗口分钟 < 1 ||
      窗口分钟 > 1440 ||
      睡眠分钟 > 窗口分钟 + 判断容差
    ) {
      return null;
    }
  }
  if (Object.hasOwn(报告, 'tibMinutes') || Object.hasOwn(报告, 'tib')) {
    const 在床分钟 = Object.hasOwn(报告, 'tibMinutes')
      ? 取有限数(报告.tibMinutes)
      : 取有限数(报告.tib);
    if (
      在床分钟 === null ||
      在床分钟 < 1 ||
      在床分钟 > 1440 ||
      睡眠分钟 > 在床分钟 + 判断容差
    ) {
      return null;
    }
  }
  return 睡眠分钟;
}

function 计算翻身频率(报告) {
  const 窗口分钟 = 取得睡眠窗口分钟(报告);
  if (
    窗口分钟 === null ||
    窗口分钟 < 180 - 判断容差 ||
    窗口分钟 > 1440 + 判断容差
  ) {
    return null;
  }
  const 翻身次数 = 取得翻身次数(报告);
  if (翻身次数 === null) return null;
  return 翻身次数 / (窗口分钟 / 60);
}

function 计算睡眠效率(报告) {
  const 睡眠分钟 = 取得有效睡眠分钟(报告);
  if (睡眠分钟 === null) return null;
  const 在床分钟 = 取得在床分钟(报告);
  if (
    在床分钟 === null ||
    在床分钟 < 1 ||
    在床分钟 > 1440 ||
    睡眠分钟 > 在床分钟 + 判断容差
  ) {
    return null;
  }
  return (睡眠分钟 / 在床分钟) * 100;
}

function 取得指标均值(报告, 指标键) {
  if (!报告) return null;
  if (指标键 === 'turnFrequency') return 计算翻身频率(报告);
  if (指标键 === 'sleepDuration') return 取得有效睡眠分钟(报告);
  if (指标键 === 'sleepEfficiency') return 计算睡眠效率(报告);
  if (指标键 === 'goBedMinute') return 取得有效时间分钟(报告.goBedMinute);
  if (指标键 === 'leaveBedMinute') return 取得有效时间分钟(报告.leaveBedMinute);
  if (指标键 === 'inBedMidpoint') return 计算在床中点分钟(报告);
  if (
    指标键 === 'deepSleepRatio' ||
    指标键 === 'lightSleepRatio' ||
    指标键 === 'remSleepRatio'
  ) {
    const 占比 = 计算睡眠结构占比(报告);
    if (!占比) return null;
    if (指标键 === 'deepSleepRatio') return 占比.deepQuality;
    if (指标键 === 'lightSleepRatio') return 占比.lightQuality;
    return 占比.remQuality;
  }
  const 指标 = 报告[指标键];
  const 数值 = Number(指标?.mean);
  return 指标 && Number.isFinite(数值) ? 数值 : null;
}

function 建立按日报告映射(报告列表 = []) {
  const 按日 = new Map();
  for (const 原始报告 of Array.isArray(报告列表) ? 报告列表 : []) {
    const 报告 = 取得规范报告(原始报告);
    if (!报告) continue;
    const 已有 = 按日.get(报告.day);
    if (!已有) {
      按日.set(报告.day, 报告);
      continue;
    }
    const 新离床 = Number.isFinite(报告.leaveBedMs)
      ? 报告.leaveBedMs
      : Number.POSITIVE_INFINITY;
    const 旧离床 = Number.isFinite(已有.leaveBedMs)
      ? 已有.leaveBedMs
      : Number.POSITIVE_INFINITY;
    if (新离床 < 旧离床 || (新离床 === 旧离床 && 报告.id < 已有.id)) {
      按日.set(报告.day, 报告);
    }
  }
  return 按日;
}

function 取得最近窗口指标值(按日, 计算日, 指标键, 窗口晚数) {
  return Array.from({ length: 窗口晚数 }, (_, 索引) =>
    取得指标均值(按日.get(偏移日期(计算日, -索引)), 指标键),
  );
}

function 取得基线窗口指标值(按日, 计算日, 指标键, 窗口晚数) {
  const 值列表 = [];
  for (let 偏移 = 窗口晚数; 偏移 < 窗口晚数 + 28; 偏移 += 1) {
    const 数值 = 取得指标均值(按日.get(偏移日期(计算日, -偏移)), 指标键);
    if (数值 !== null) 值列表.push(数值);
  }
  return 值列表;
}

function 评估指标分支集合({
  按日,
  计算日,
  指标键,
  指标编码,
  指标名称,
  分支配置,
}) {
  return 分支配置.map((配置) =>
    评估方向分支({
      指标编码,
      指标名称,
      方向: 配置.方向,
      最低变化量: 配置.最低变化量,
      窗口晚数: 配置.窗口晚数,
      最近值列表: 取得最近窗口指标值(按日, 计算日, 指标键, 配置.窗口晚数),
      历史值列表: 取得基线窗口指标值(按日, 计算日, 指标键, 配置.窗口晚数),
    }),
  );
}

function 构建越界证据(证据列表) {
  return 证据列表
    .filter((分支) => 分支.met === true)
    .map((分支) => ({
      indicatorCode: 分支.indicatorCode,
      indicatorName: 分支.indicatorName,
      windowNights: 分支.windowNights,
      needed: 分支.needed,
      actualValue: 分支.recent[0],
      recent: [...分支.recent],
      baseline: 分支.baseline,
      limit: 分支.limit,
      delta: 分支.delta[0],
      deltaSeries: [...分支.delta],
      exceededBy: 分支.delta[0] - 分支.limit,
    }));
}

function 汇总任一命中分支(证据列表) {
  if (证据列表.some((分支) => 分支.met === true)) {
    return { result: true, state: 'HIT' };
  }
  if (证据列表.some((分支) => 分支.met === null)) {
    return { result: null, state: 'UNKNOWN' };
  }
  return { result: false, state: 'MISS' };
}

const 一日分钟数 = 1440;
const 半日分钟数 = 720;
const 圆周率二倍 = Math.PI * 2;

function 取得有效时间分钟(原值) {
  const 数值 = 取有限数(原值);
  if (数值 === null || 数值 < 0 || 数值 > 1439) return null;
  return 数值;
}

function 环形差(目标分钟, 基准分钟) {
  let 差值 = (目标分钟 - 基准分钟) % 一日分钟数;
  if (差值 > 半日分钟数) 差值 -= 一日分钟数;
  if (差值 <= -半日分钟数) 差值 += 一日分钟数;
  return 差值;
}

function 环形中位数(分钟列表) {
  if (!分钟列表.length) return null;
  let 正弦和 = 0;
  let 余弦和 = 0;
  for (const 分钟 of 分钟列表) {
    const 角度 = (分钟 / 一日分钟数) * 圆周率二倍;
    正弦和 += Math.sin(角度);
    余弦和 += Math.cos(角度);
  }
  const 参考角 =
    Math.hypot(正弦和, 余弦和) < 1e-12
      ? (分钟列表[0] / 一日分钟数) * 圆周率二倍
      : Math.atan2(正弦和, 余弦和);
  const 参考分钟 = ((参考角 / 圆周率二倍) * 一日分钟数 + 一日分钟数) % 一日分钟数;
  const 展开值 = 分钟列表.map((分钟) => 参考分钟 + 环形差(分钟, 参考分钟));
  const 中位分钟 = 中位数(展开值);
  return ((中位分钟 % 一日分钟数) + 一日分钟数) % 一日分钟数;
}

function 计算环形基线门槛(历史值列表, 最低变化量, 窗口晚数 = 1) {
  const 历史值 = (Array.isArray(历史值列表) ? 历史值列表 : [])
    .map(取得有效时间分钟)
    .filter((数值) => 数值 !== null);
  if (历史值.length < 最少有效历史夜晚) {
    return {
      baselineCount: 历史值.length,
      baseline: null,
      scale: null,
      limit: null,
      reason: 'baseline',
    };
  }
  const 基线 = 环形中位数(历史值);
  const 绝对偏差 = 历史值.map((数值) => Math.abs(环形差(数值, 基线)));
  const 波动值 = 1.4826 * 中位数(绝对偏差);
  const 最低值 = Number.isFinite(Number(最低变化量)) ? Number(最低变化量) : 0;
  const 倍数 = Number(窗口晚数) === 1 ? 2 : 1.5;
  return {
    baselineCount: 历史值.length,
    baseline: 基线,
    scale: 波动值,
    limit: Math.max(最低值, 倍数 * 波动值),
    reason: null,
  };
}

function 评估环形方向分支({
  指标编码,
  指标名称,
  方向,
  最低变化量,
  窗口晚数 = 1,
  最近值列表,
  历史值列表,
}) {
  const 实际窗口 = Number.isInteger(Number(窗口晚数)) && Number(窗口晚数) > 0
    ? Number(窗口晚数)
    : 1;
  const 门槛 = 计算环形基线门槛(历史值列表, 最低变化量, 实际窗口);
  const 最近值 = Array.from({ length: 实际窗口 }, (_, 索引) =>
    取得有效时间分钟(最近值列表?.[索引]),
  );
  const 方向数 = 方向 === 'DOWN' ? -1 : 1;
  const 最近差值 = 最近值.map((数值) =>
    数值 === null || 门槛.baseline === null ? null : 环形差(数值, 门槛.baseline),
  );
  const 需要晚数 = 实际窗口 === 7 ? 5 : 实际窗口;
  const 证据 = {
    tag: `${指标编码}:${方向数}:${Number(最低变化量)}:${实际窗口}`,
    indicatorCode: 指标编码,
    indicatorName: 指标名称,
    direction: 方向,
    windowNights: 实际窗口,
    baselineCount: 门槛.baselineCount,
    needed: 需要晚数,
    recent: 最近值,
    baseline: 门槛.baseline,
    scale: 门槛.scale,
    limit: 门槛.limit,
    delta: 最近差值,
    reason: 门槛.reason,
    met: null,
  };
  if (门槛.reason === 'baseline') return 证据;
  const 非空差值 = 最近差值.filter((差值) => 差值 !== null);
  if (最近差值[0] === null || 非空差值.length < 需要晚数) {
    return { ...证据, reason: 'coverage' };
  }
  const 达到门槛数 = 非空差值.filter(
    (差值) => 方向数 * 差值 >= 门槛.limit - 判断容差,
  ).length;
  const 当前晚命中 = 方向数 * 最近差值[0] >= 门槛.limit - 判断容差;
  return {
    ...证据,
    reason: null,
    met: 当前晚命中 && 达到门槛数 >= 需要晚数,
  };
}

function 评估环形分支集合({
  按日,
  计算日,
  指标键,
  指标编码,
  指标名称,
  分支配置,
}) {
  return 分支配置.map((配置) => {
    const 窗口晚数 =
      Number.isInteger(Number(配置.窗口晚数)) && Number(配置.窗口晚数) > 0
        ? Number(配置.窗口晚数)
        : 1;
    return 评估环形方向分支({
      指标编码,
      指标名称,
      方向: 配置.方向,
      最低变化量: 配置.最低变化量,
      窗口晚数,
      最近值列表: 取得最近窗口指标值(按日, 计算日, 指标键, 窗口晚数),
      历史值列表: 取得基线窗口指标值(按日, 计算日, 指标键, 窗口晚数),
    });
  });
}

function 按MAC日期去重(报告列表) {
  const 去重 = new Map();
  for (const 原始报告 of Array.isArray(报告列表) ? 报告列表 : []) {
    const 报告 = 取得规范报告(原始报告);
    if (!报告) continue;
    const 键 = `${报告.mac}|${报告.day}`;
    const 已有 = 去重.get(键);
    if (!已有) {
      去重.set(键, 报告);
      continue;
    }
    const 新离床 = Number.isFinite(报告.leaveBedMs)
      ? 报告.leaveBedMs
      : Number.POSITIVE_INFINITY;
    const 旧离床 = Number.isFinite(已有.leaveBedMs)
      ? 已有.leaveBedMs
      : Number.POSITIVE_INFINITY;
    if (新离床 < 旧离床 || (新离床 === 旧离床 && 报告.id < 已有.id)) {
      去重.set(键, 报告);
    }
  }
  return [...去重.values()].sort((左, 右) => 右.day.localeCompare(左.day));
}

export function 评估H01({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'heartRate',
    指标编码: 'H',
    指标名称: '夜间平均心率',
    分支配置: [{ 方向: 'UP', 最低变化量: 5, 窗口晚数: 1 }],
  });
  证据.push(
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'respiratoryRate',
      指标编码: 'R',
      指标名称: '夜间平均呼吸频率',
      分支配置: [{ 方向: 'UP', 最低变化量: 2, 窗口晚数: 1 }],
    }),
  );
  let 结果 = null;
  if (证据[0].met !== null && 证据[1].met !== null) {
    结果 = Boolean(证据[0].met && 证据[1].met);
  }
  return {
    result: 结果,
    state: 结果 === true ? 'HIT' : 结果 === false ? 'MISS' : 'UNKNOWN',
    evidence: 证据,
    breaches: 结果 === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H02({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'respiratoryRate',
    指标编码: 'R',
    指标名称: '夜间平均呼吸频率',
    分支配置: [
      { 方向: 'UP', 最低变化量: 3, 窗口晚数: 1 },
      { 方向: 'DOWN', 最低变化量: 3, 窗口晚数: 1 },
      { 方向: 'UP', 最低变化量: 2, 窗口晚数: 2 },
      { 方向: 'DOWN', 最低变化量: 2, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H03({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'heartRate',
    指标编码: 'H',
    指标名称: '夜间平均心率',
    分支配置: [
      { 方向: 'UP', 最低变化量: 10, 窗口晚数: 1 },
      { 方向: 'UP', 最低变化量: 6, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H04({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'heartRate',
    指标编码: 'H',
    指标名称: '夜间平均心率',
    分支配置: [
      { 方向: 'DOWN', 最低变化量: 10, 窗口晚数: 1 },
      { 方向: 'DOWN', 最低变化量: 6, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H05({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 翻身证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'turnFrequency',
    指标编码: 'T',
    指标名称: '翻身频率',
    分支配置: [{ 方向: 'UP', 最低变化量: 0.5, 窗口晚数: 1 }],
  });
  const 睡眠证据 = [
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'sleepDuration',
      指标编码: 'S',
      指标名称: '睡眠时长',
      分支配置: [{ 方向: 'DOWN', 最低变化量: 60, 窗口晚数: 1 }],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'sleepEfficiency',
      指标编码: 'E',
      指标名称: '睡眠效率',
      分支配置: [{ 方向: 'DOWN', 最低变化量: 8, 窗口晚数: 1 }],
    }),
  ];
  const 睡眠汇总 = 汇总任一命中分支(睡眠证据);
  const 翻身分支 = 翻身证据[0];
  let 结果 = null;
  if (翻身分支.met !== null && 睡眠汇总.result !== null) {
    结果 = Boolean(翻身分支.met && 睡眠汇总.result);
  }
  const 证据 = [翻身分支, ...睡眠证据];
  return {
    result: 结果,
    state: 结果 === true ? 'HIT' : 结果 === false ? 'MISS' : 'UNKNOWN',
    evidence: 证据,
    breaches: 结果 === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H08({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = [
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'turnFrequency',
      指标编码: 'T',
      指标名称: '翻身频率',
      分支配置: [{ 方向: 'UP', 最低变化量: 0.5, 窗口晚数: 1 }],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'heartRate',
      指标编码: 'H',
      指标名称: '夜间平均心率',
      分支配置: [{ 方向: 'UP', 最低变化量: 5, 窗口晚数: 1 }],
    }),
  ];
  let 结果 = null;
  if (证据.every((分支) => 分支.met !== null)) {
    结果 = 证据.every((分支) => 分支.met === true);
  }
  return {
    result: 结果,
    state: 结果 === true ? 'HIT' : 结果 === false ? 'MISS' : 'UNKNOWN',
    evidence: 证据,
    breaches: 结果 === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H12({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'turnFrequency',
    指标编码: 'T',
    指标名称: '翻身频率',
    分支配置: [
      { 方向: 'DOWN', 最低变化量: 0.3, 窗口晚数: 1 },
      { 方向: 'DOWN', 最低变化量: 0.2, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H06({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'sleepDuration',
    指标编码: 'S',
    指标名称: '睡眠时长',
    分支配置: [
      { 方向: 'UP', 最低变化量: 120, 窗口晚数: 1 },
      { 方向: 'UP', 最低变化量: 90, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H07({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'sleepDuration',
    指标编码: 'S',
    指标名称: '睡眠时长',
    分支配置: [
      { 方向: 'DOWN', 最低变化量: 120, 窗口晚数: 1 },
      { 方向: 'DOWN', 最低变化量: 90, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H09({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估指标分支集合({
    按日,
    计算日,
    指标键: 'sleepEfficiency',
    指标编码: 'E',
    指标名称: '睡眠效率',
    分支配置: [
      { 方向: 'DOWN', 最低变化量: 12, 窗口晚数: 1 },
      { 方向: 'DOWN', 最低变化量: 8, 窗口晚数: 2 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H10({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = [
    ...评估环形分支集合({
      按日,
      计算日,
      指标键: 'goBedMinute',
      指标编码: 'B',
      指标名称: '上床时间',
      分支配置: [
        { 方向: 'UP', 最低变化量: 90 },
        { 方向: 'DOWN', 最低变化量: 90 },
      ],
    }),
    ...评估环形分支集合({
      按日,
      计算日,
      指标键: 'leaveBedMinute',
      指标编码: 'W',
      指标名称: '离床时间',
      分支配置: [
        { 方向: 'UP', 最低变化量: 90 },
        { 方向: 'DOWN', 最低变化量: 90 },
      ],
    }),
  ];
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H11({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = [
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'heartRate',
      指标编码: 'H',
      指标名称: '夜间平均心率',
      分支配置: [
        { 方向: 'UP', 最低变化量: 4, 窗口晚数: 3 },
        { 方向: 'DOWN', 最低变化量: 4, 窗口晚数: 3 },
      ],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'respiratoryRate',
      指标编码: 'R',
      指标名称: '夜间平均呼吸频率',
      分支配置: [
        { 方向: 'UP', 最低变化量: 1.5, 窗口晚数: 3 },
        { 方向: 'DOWN', 最低变化量: 1.5, 窗口晚数: 3 },
      ],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'sleepDuration',
      指标编码: 'S',
      指标名称: '睡眠时长',
      分支配置: [
        { 方向: 'UP', 最低变化量: 60, 窗口晚数: 3 },
        { 方向: 'DOWN', 最低变化量: 60, 窗口晚数: 3 },
      ],
    }),
  ];
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H13({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = 评估环形分支集合({
    按日,
    计算日,
    指标键: 'inBedMidpoint',
    指标编码: 'M',
    指标名称: '在床中点',
    分支配置: [
      { 方向: 'UP', 最低变化量: 60, 窗口晚数: 7 },
      { 方向: 'DOWN', 最低变化量: 60, 窗口晚数: 7 },
    ],
  });
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

export function 评估H14({ 计算日, 报告列表 = [] } = {}) {
  const 按日 = 建立按日报告映射(报告列表);
  const 当前报告 = 按日.get(计算日) ?? null;
  const 证据 = [
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'deepSleepRatio',
      指标编码: 'D',
      指标名称: '深睡占比',
      分支配置: [
        { 方向: 'UP', 最低变化量: 8, 窗口晚数: 7 },
        { 方向: 'DOWN', 最低变化量: 8, 窗口晚数: 7 },
      ],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'lightSleepRatio',
      指标编码: 'L',
      指标名称: '浅睡占比',
      分支配置: [
        { 方向: 'UP', 最低变化量: 12, 窗口晚数: 7 },
        { 方向: 'DOWN', 最低变化量: 12, 窗口晚数: 7 },
      ],
    }),
    ...评估指标分支集合({
      按日,
      计算日,
      指标键: 'remSleepRatio',
      指标编码: 'R',
      指标名称: 'REM占比',
      分支配置: [
        { 方向: 'UP', 最低变化量: 8, 窗口晚数: 7 },
        { 方向: 'DOWN', 最低变化量: 8, 窗口晚数: 7 },
      ],
    }),
  ];
  const 汇总 = 汇总任一命中分支(证据);
  return {
    ...汇总,
    evidence: 证据,
    breaches: 汇总.result === true ? 构建越界证据(证据) : [],
    currentReportId: 当前报告?.id ?? null,
  };
}

const 默认规则评估器 = {
  H01: 评估H01,
  H02: 评估H02,
  H03: 评估H03,
  H04: 评估H04,
  H05: 评估H05,
  H06: 评估H06,
  H07: 评估H07,
  H08: 评估H08,
  H09: 评估H09,
  H10: 评估H10,
  H11: 评估H11,
  H12: 评估H12,
  H13: 评估H13,
  H14: 评估H14,
};

function 标准化评估结果(原始结果) {
  if (typeof 原始结果 === 'boolean' || 原始结果 === null) {
    return {
      result: 原始结果,
      state: 原始结果 === true ? 'HIT' : 原始结果 === false ? 'MISS' : 'UNKNOWN',
      evidence: [],
      breaches: [],
      currentReportId: null,
    };
  }
  if (!原始结果 || typeof 原始结果 !== 'object') {
    throw new Error('规则评估器返回了无效结果');
  }
  const 结果 =
    原始结果.result === true || 原始结果.result === false ? 原始结果.result : null;
  const 状态 =
    原始结果.state ??
    (结果 === true ? 'HIT' : 结果 === false ? 'MISS' : 'UNKNOWN');
  return {
    result: 结果,
    state: 状态,
    evidence: Array.isArray(原始结果.evidence) ? 原始结果.evidence : [],
    breaches: Array.isArray(原始结果.breaches) ? 原始结果.breaches : [],
    currentReportId: 原始结果.currentReportId ?? null,
  };
}

function 分组设备(记录列表) {
  const 分组 = new Map();
  for (const 记录 of 记录列表) {
    const 编号 = Number(记录.tenant_device_id);
    if (!Number.isInteger(编号)) continue;
    let 设备 = 分组.get(编号);
    if (!设备) {
      设备 = {
        机构设备编号: 编号,
        全局设备编号: Number(记录.device_id),
        租户编号: Number(记录.tenant_id),
        原始设备MAC: 记录.device_mac ?? '',
        设备名称: 记录.device_name ?? '',
        患者列表: [],
      };
      分组.set(编号, 设备);
    }
    if (记录.patient_id === null || 记录.patient_id === undefined) continue;
    const 绑定时间 = 记录.patient_bound_at ?? null;
    设备.患者列表.push({
      id: Number(记录.patient_id),
      姓名: 记录.patient_name ?? '',
      手机号: 记录.patient_mobile ?? null,
      是否占位: Boolean(记录.patient_is_placeholder),
      绑定时间,
      绑定毫秒: 解析时间毫秒(绑定时间),
      绑定日期: 转换上海日期(绑定时间),
    });
  }
  return [...分组.values()];
}

function 选择当前患者(设备, 计算日) {
  return (
    设备.患者列表
      .filter(
        (患者) =>
          !患者.是否占位 &&
          患者.绑定时间 &&
          Number.isFinite(患者.绑定毫秒) &&
          Number.isFinite(解析时间毫秒(患者.绑定时间)) &&
          患者.绑定日期 &&
          患者.绑定日期 <= 计算日,
      )
      .sort((左, 右) => {
        if (左.绑定毫秒 !== 右.绑定毫秒) return 右.绑定毫秒 - 左.绑定毫秒;
        return 右.id - 左.id;
      })[0] ?? null
  );
}

function 获取启用规则编码(候选规则编码, 配置列表) {
  const 配置映射 = new Map(
    (Array.isArray(配置列表) ? 配置列表 : []).map((配置) => [
      配置.rule_code,
      Boolean(配置.enabled),
    ]),
  );
  return 候选规则编码.filter((规则编号) =>
    配置映射.has(规则编号) ? 配置映射.get(规则编号) : true,
  );
}

function 格式化数值(数值) {
  if (!Number.isFinite(Number(数值))) return '--';
  return Number(数值).toFixed(2).replace(/\.?0+$/, '');
}

function 构建事件描述(规则定义, 越界证据) {
  const 依据 = 越界证据
    .map(
      (项) =>
        `${项.indicatorName} ${格式化数值(项.actualValue)}（基线 ${格式化数值(项.baseline)}，门槛 ${格式化数值(项.limit)}，变化 ${格式化数值(项.delta)}）`,
    )
    .join('；');
  return `${规则定义.code} ${规则定义.name}：${依据}`;
}

function 错误文本(错误) {
  return 错误 instanceof Error ? 错误.message : String(错误);
}

export async function 运行规则任务({
  数据存储,
  现在 = new Date(),
  报告来源 = '',
  默认报告文件 = '',
  读取睡眠报告 = 读取睡眠报告契约,
  规则评估器 = 默认规则评估器,
  批次大小 = 默认批次大小,
  记录失败 = () => {},
} = {}) {
  const 毫秒 = 转毫秒(现在);
  const 批次信息 = 解析规则任务批次(毫秒);
  if (!批次信息.应执行) {
    return {
      status: 'skipped',
      reason: 'outside-schedule',
      runAt: Number.isFinite(毫秒) ? 格式化上海时间(毫秒) : null,
      calculationDate: Number.isFinite(毫秒) ? 转换上海日期(毫秒) : null,
      batch: null,
      createdEvents: 0,
      duplicateEvents: 0,
      evaluations: [],
      failures: [],
    };
  }

  const 已实现规则 = 批次信息.规则编码.filter(
    (规则编号) => typeof 规则评估器?.[规则编号] === 'function',
  );
  if (!已实现规则.length) {
    return {
      status: 'skipped',
      reason: 'no-executable-rules',
      runAt: 格式化上海时间(毫秒),
      calculationDate: 转换上海日期(毫秒),
      batch: 批次信息.批次,
      createdEvents: 0,
      duplicateEvents: 0,
      evaluations: [],
      failures: [],
    };
  }

  const 运行时间 = 格式化上海时间(毫秒);
  const 计算日 = 转换上海日期(毫秒);
  const 写入时间 = new Date(毫秒).toISOString();
  const 统计 = {
    status: 'completed',
    reason: null,
    runAt: 运行时间,
    calculationDate: 计算日,
    batch: 批次信息.批次,
    eligibleDevices: 0,
    evaluatedDevices: 0,
    createdEvents: 0,
    duplicateEvents: 0,
    evaluations: [],
    failures: [],
  };
  const 失败列表 = 统计.failures;
  const 添加失败 = (失败) => {
    失败列表.push(失败);
    try {
      记录失败(失败);
    } catch {
      // 失败记录回调不得中断任务。
    }
  };

  let 租户列表;
  try {
    租户列表 = 数据存储.机构列表().filter((租户) => 租户.status === 'enabled');
  } catch (错误) {
    添加失败({ scope: 'tenant-list', message: 错误文本(错误) });
    统计.status = 'failed';
    return 统计;
  }

  const 实际批次大小 =
    Number.isInteger(Number(批次大小)) && Number(批次大小) > 0
      ? Number(批次大小)
      : 默认批次大小;

  for (const 租户 of 租户列表) {
    const 租户编号 = Number(租户.id);
    let 启用规则;
    let 设备列表;
    try {
      const 配置列表 = 数据存储.机构异常规则配置列表(租户编号);
      启用规则 = 获取启用规则编码(已实现规则, 配置列表);
      if (!启用规则.length) continue;
      设备列表 = 分组设备(数据存储.规则任务设备患者列表(租户编号));
    } catch (错误) {
      添加失败({
        scope: 'tenant',
        tenantId: 租户编号,
        message: 错误文本(错误),
      });
      continue;
    }

    const 可计算设备 = [];
    for (const 设备 of 设备列表) {
      try {
        const mac = 规范化MAC(设备.原始设备MAC);
        if (!mac) continue;
        const 当前患者 = 选择当前患者(设备, 计算日);
        if (!当前患者) continue;
        可计算设备.push({ ...设备, mac, 当前患者 });
      } catch (错误) {
        添加失败({
          scope: 'device',
          tenantId: 租户编号,
          tenantDeviceId: 设备.机构设备编号,
          message: 错误文本(错误),
        });
      }
    }
    统计.eligibleDevices += 可计算设备.length;

    for (let 批次起点 = 0; 批次起点 < 可计算设备.length; 批次起点 += 实际批次大小) {
      const 当前批次 = 可计算设备.slice(批次起点, 批次起点 + 实际批次大小);
      const 批次序号 = Math.floor(批次起点 / 实际批次大小) + 1;
      try {
        const mac列表 = [...new Set(当前批次.map((设备) => 设备.mac))];
        const 契约 = await 读取睡眠报告({
          来源: 报告来源,
          默认文件: 默认报告文件,
          mac列表,
          开始日期: 偏移日期(计算日, -34),
          结束日期: 计算日,
        });
        if (!契约 || 契约.status !== 'ok') {
          throw new Error(契约?.detail || 契约?.message || '外部睡眠报告读取失败');
        }
        const 报告映射 =
          契约.reportsByMac instanceof Map
            ? 契约.reportsByMac
            : new Map(Object.entries(契约.reportsByMac ?? {}));

        for (const 设备 of 当前批次) {
          try {
            const 原始报告列表 = 报告映射.get(设备.mac) ?? [];
            const 绑定后报告 = 按MAC日期去重(
              原始报告列表.filter(
                (报告) =>
                  报告.day >= 设备.当前患者.绑定日期 &&
                  报告.day >= 偏移日期(计算日, -34) &&
                  报告.day <= 计算日,
              ),
            );
            const 当前报告 = 绑定后报告.find((报告) => 报告.day === 计算日);
            if (!当前报告) continue;
            统计.evaluatedDevices += 1;

            for (const 规则编号 of 启用规则) {
              try {
                const 评估器 = 规则评估器[规则编号];
                const 原始评估 = await 评估器({
                  计算日,
                  报告列表: 绑定后报告,
                  当前报告,
                  设备,
                  患者: 设备.当前患者,
                  运行时间,
                });
                const 评估 = 标准化评估结果(原始评估);
                统计.evaluations.push({
                  tenantId: 租户编号,
                  tenantDeviceId: 设备.机构设备编号,
                  patientId: 设备.当前患者.id,
                  ruleCode: 规则编号,
                  result: 评估.result,
                  state: 评估.state,
                });
                if (评估.result !== true) continue;

                const 规则定义 = 查询异常规则定义(规则编号);
                if (!规则定义) throw new Error(`规则目录缺少 ${规则编号}`);
                const 幂等键 = `RULE:${设备.当前患者.id}:${设备.机构设备编号}:${计算日.replaceAll('-', '')}:${规则编号}`;
                const 证据对象 = {
                  ruleCode: 规则定义.code,
                  eventCode: 规则定义.eventCode,
                  ruleName: 规则定义.name,
                  evaluationDate: 计算日,
                  currentReportId: 评估.currentReportId ?? 当前报告.id,
                  branches: 评估.evidence,
                  breaches: 评估.breaches,
                };
                const 保存结果 = 数据存储.创建异常事件({
                  租户编号,
                  患者编号: 设备.当前患者.id,
                  机构设备编号: 设备.机构设备编号,
                  全局设备编号: 设备.全局设备编号,
                  设备MAC: 设备.mac,
                  规则编号,
                  事件编码: 规则定义.eventCode,
                  规则名称: 规则定义.name,
                  命中状态: 'HIT',
                  评估日期: 计算日,
                  来源报告编号: 当前报告.id,
                  发生时间: 运行时间,
                  幂等键,
                  证据JSON: JSON.stringify(证据对象),
                  描述: 构建事件描述(规则定义, 评估.breaches),
                  创建时间: 写入时间,
                  更新时间: 写入时间,
                });
                if (保存结果?.created) {
                  统计.createdEvents += 1;
                } else {
                  统计.duplicateEvents += 1;
                }
              } catch (错误) {
                添加失败({
                  scope: 'rule',
                  tenantId: 租户编号,
                  tenantDeviceId: 设备.机构设备编号,
                  patientId: 设备.当前患者.id,
                  ruleCode: 规则编号,
                  message: 错误文本(错误),
                });
              }
            }
          } catch (错误) {
            添加失败({
              scope: 'device',
              tenantId: 租户编号,
              tenantDeviceId: 设备.机构设备编号,
              message: 错误文本(错误),
            });
          }
        }
      } catch (错误) {
        添加失败({
          scope: 'batch',
          tenantId: 租户编号,
          batchIndex: 批次序号,
          tenantDeviceIds: 当前批次.map((设备) => 设备.机构设备编号),
          message: 错误文本(错误),
        });
      }
    }
  }

  return 统计;
}

export function 启动规则任务调度器({
  数据存储,
  报告来源 = '',
  默认报告文件 = '',
  错误日志 = (错误) => console.error('规则任务执行失败', 错误),
} = {}) {
  let 已停止 = false;
  let 定时器 = null;

  const 安排下一次 = () => {
    if (已停止) return;
    const 当前毫秒 = Date.now();
    const 下一整点 = Math.floor(当前毫秒 / 3_600_000) * 3_600_000 + 3_600_000;
    定时器 = setTimeout(async () => {
      if (已停止) return;
      try {
        const 结果 = await 运行规则任务({
          数据存储,
          现在: new Date(),
          报告来源,
          默认报告文件,
        });
        if (结果.failures.length) {
          错误日志(结果.failures);
        }
      } catch (错误) {
        错误日志(错误);
      } finally {
        安排下一次();
      }
    }, Math.max(1, 下一整点 - 当前毫秒));
  };

  安排下一次();
  return () => {
    已停止 = true;
    if (定时器) clearTimeout(定时器);
  };
}
