import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const 默认失败提示 = '外部睡眠报告数据暂时不可用，请稍后重试';
const 请求超时毫秒 = 2_500;

function 当前时间() {
  return new Date().toISOString();
}

function 解析布尔值(原值, 默认值) {
  if (原值 === undefined || 原值 === null) return 默认值;
  if (typeof 原值 === 'boolean') return 原值;
  if (typeof 原值 === 'number') return 原值 === 1;
  const 文本 = String(原值).trim().toLowerCase();
  if (['1', 'true', 'enabled', 'yes'].includes(文本)) return true;
  if (['0', 'false', 'disabled', 'no'].includes(文本)) return false;
  return 默认值;
}

export function 规范化MAC(原值) {
  return String(原值 ?? '').replace(/\s+/g, '').toUpperCase();
}

function 解析日期(原值) {
  const 文本 = String(原值 ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(文本)) return null;
  const [年, 月, 日] = 文本.split('-').map(Number);
  const 日期 = new Date(Date.UTC(年, 月 - 1, 日));
  if (
    日期.getUTCFullYear() !== 年 ||
    日期.getUTCMonth() !== 月 - 1 ||
    日期.getUTCDate() !== 日
  ) {
    return null;
  }
  return 文本;
}

export function 解析时间毫秒(原值) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  const 数值 = Number(原值);
  if (Number.isFinite(数值)) {
    if (数值 === 0) return null;
    return Math.abs(数值) < 100_000_000_000 ? 数值 * 1000 : 数值;
  }
  const 毫秒 = Date.parse(String(原值));
  return Number.isFinite(毫秒) ? 毫秒 : null;
}

function 解析详情(原值) {
  if (原值 && typeof 原值 === 'object' && !Array.isArray(原值)) return 原值;
  if (typeof 原值 !== 'string' || !原值.trim()) return null;
  try {
    const 详情 = JSON.parse(原值);
    return 详情 && typeof 详情 === 'object' && !Array.isArray(详情) ? 详情 : null;
  } catch {
    return null;
  }
}

function 解析秒时长分钟(原值) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  const 数值 = Number(原值);
  if (!Number.isFinite(数值) || 数值 < 0) return null;
  return 数值 / 60;
}

function 解析翻身次数(原值) {
  if (typeof 原值 !== 'number') return null;
  if (!Number.isSafeInteger(原值) || 原值 < 0) return null;
  return 原值;
}

function 转换本地分钟(毫秒, 时区) {
  if (!Number.isFinite(毫秒)) return null;
  const 时区文本 =
    typeof 时区 === 'string' && 时区.trim() ? 时区.trim() : 'Asia/Shanghai';
  try {
    const 格式器 = new Intl.DateTimeFormat('en-GB', {
      timeZone: 时区文本,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    const 片段 = 格式器.formatToParts(new Date(毫秒));
    const 小时 = Number(片段.find((项) => 项.type === 'hour')?.value);
    const 分钟 = Number(片段.find((项) => 项.type === 'minute')?.value);
    if (!Number.isInteger(小时) || !Number.isInteger(分钟)) return null;
    const 当日分钟 = 小时 * 60 + 分钟;
    return 当日分钟 >= 0 && 当日分钟 <= 1439 ? 当日分钟 : null;
  } catch {
    return null;
  }
}

function 计算时间差分钟(开始毫秒, 结束毫秒) {
  if (!Number.isFinite(开始毫秒) || !Number.isFinite(结束毫秒) || 结束毫秒 <= 开始毫秒) {
    return null;
  }
  return (结束毫秒 - 开始毫秒) / 60_000;
}

function 计算指标统计(数组, 起始毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒) {
  if (
    !Array.isArray(数组) ||
    !Number.isFinite(起始毫秒) ||
    !Number.isFinite(入睡毫秒) ||
    !Number.isFinite(睡醒毫秒) ||
    !Number.isFinite(采样间隔秒) ||
    采样间隔秒 <= 0 ||
    睡醒毫秒 <= 入睡毫秒
  ) {
    return null;
  }

  const 睡眠分钟 = (睡醒毫秒 - 入睡毫秒) / 60_000;
  if (睡眠分钟 <= 0) return null;
  const 采样间隔毫秒 = 采样间隔秒 * 1000;
  let 有效点数 = 0;
  let 合计 = 0;
  for (let 索引 = 0; 索引 < 数组.length; 索引 += 1) {
    const 采样时间 = 起始毫秒 + 索引 * 采样间隔毫秒;
    if (采样时间 < 入睡毫秒 || 采样时间 >= 睡醒毫秒) continue;
    const 原值 = 数组[索引];
    if (原值 === null || 原值 === undefined || 原值 === '') continue;
    const 数值 = Number(原值);
    if (!Number.isFinite(数值) || 数值 <= 0) continue;
    有效点数 += 1;
    合计 += 数值;
  }

  const 有效分钟 = Math.min(睡眠分钟, (有效点数 * 采样间隔秒) / 60);
  const 覆盖率 = 有效分钟 / 睡眠分钟;
  if (有效分钟 < 180 - 1e-9 || 覆盖率 < 0.7 - 1e-9 || 有效点数 === 0) return null;
  return {
    mean: 合计 / 有效点数,
    validMinutes: 有效分钟,
    coverage: 覆盖率,
  };
}

export function 规范化睡眠报告(原始报告) {
  if (!原始报告 || typeof 原始报告 !== 'object' || Array.isArray(原始报告)) return null;
  const mac = 规范化MAC(原始报告.mac);
  const day = 解析日期(
    原始报告.day ?? 原始报告.reportDate ?? 原始报告.report_date ?? 原始报告.date,
  );
  if (!mac || !day) return null;

  const 详情 = 解析详情(
    原始报告.detail ?? 原始报告.sleepDetail ?? 原始报告.sleep_detail ?? null,
  );
  const 入睡毫秒 = 解析时间毫秒(
    原始报告.sleep_start ?? 原始报告.sleepStart ?? 详情?.sleepStart ?? 详情?.sleep_start,
  );
  const 睡醒毫秒 = 解析时间毫秒(
    原始报告.sleep_end ?? 原始报告.sleepEnd ?? 详情?.sleepEnd ?? 详情?.sleep_end,
  );
  const 上床毫秒 = 解析时间毫秒(
    原始报告.go_bed ?? 原始报告.goBed ?? 详情?.goBed ?? 详情?.go_bed ?? 入睡毫秒,
  );
  const 离床毫秒 = 解析时间毫秒(
    原始报告.leave_bed ?? 原始报告.leaveBed ?? 详情?.leaveBed ?? 详情?.leave_bed ?? 睡醒毫秒,
  );
  const 采样间隔秒 = Number(详情?.sep ?? 详情?.sampleIntervalSeconds ?? NaN);
  const 心率数组 = 详情?.heartRate ?? 详情?.heart_rate ?? 详情?.heartRates ?? null;
  const 呼吸数组 =
    详情?.respiratory ??
    详情?.respiratoryRate ??
    详情?.respiratory_rate ??
    详情?.respiratoryRates ??
    null;

  const 原始翻身次数 =
    原始报告.turn_count ??
    原始报告.turnCount ??
    详情?.turn_count ??
    详情?.turnCount;
  const 睡眠窗口分钟 =
    计算时间差分钟(入睡毫秒, 睡醒毫秒) ??
    解析秒时长分钟(原始报告.duration ?? 详情?.duration);
  const 睡眠分钟 =
    计算时间差分钟(入睡毫秒, 睡醒毫秒) ??
    解析秒时长分钟(原始报告.sleep ?? 详情?.sleep);
  const 在床分钟 =
    计算时间差分钟(上床毫秒, 离床毫秒) ??
    解析秒时长分钟(原始报告.tib ?? 详情?.tib);
  const 觉醒分钟 = 解析秒时长分钟(
    原始报告.wake ?? 详情?.wake ?? 详情?.wakeMinutes ?? 详情?.wake_minutes,
  );
  const 深睡分钟 = 解析秒时长分钟(
    原始报告.deep ??
      原始报告.deepSleep ??
      原始报告.deep_sleep ??
      详情?.deep ??
      详情?.deepSleep ??
      详情?.deep_sleep,
  );
  const 浅睡分钟 = 解析秒时长分钟(
    原始报告.light ??
      原始报告.lightSleep ??
      原始报告.light_sleep ??
      详情?.light ??
      详情?.lightSleep ??
      详情?.light_sleep,
  );
  const 快速眼动分钟 = 解析秒时长分钟(
    原始报告.rem ??
      原始报告.remSleep ??
      原始报告.rem_sleep ??
      详情?.rem ??
      详情?.remSleep ??
      详情?.rem_sleep,
  );
  const 编号 = Number(原始报告.id ?? 0);
  const 时区 = 原始报告.time_zone ?? 原始报告.timeZone ?? null;
  return {
    id: Number.isFinite(编号) ? 编号 : 0,
    day,
    mac,
    timeZone: 时区,
    externalDeviceId: Number(原始报告.device_id ?? 原始报告.deviceId ?? 0) || null,
    externalUserId: Number(原始报告.user_id ?? 原始报告.userId ?? 0) || null,
    goBedMs: 上床毫秒,
    leaveBedMs: 离床毫秒,
    sleepStartMs: 入睡毫秒,
    sleepEndMs: 睡醒毫秒,
    goBedMinute: 转换本地分钟(上床毫秒, 时区),
    leaveBedMinute: 转换本地分钟(离床毫秒, 时区),
    durationMinutes: 睡眠窗口分钟,
    sleepMinutes: 睡眠分钟,
    tibMinutes: 在床分钟,
    wakeMinutes: 觉醒分钟,
    deepMinutes: 深睡分钟,
    lightMinutes: 浅睡分钟,
    remMinutes: 快速眼动分钟,
    turnCount: 解析翻身次数(原始翻身次数),
    heartRate: 计算指标统计(心率数组, 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒),
    respiratoryRate: 计算指标统计(
      呼吸数组,
      上床毫秒,
      入睡毫秒,
      睡醒毫秒,
      采样间隔秒,
    ),
  };
}

async function 读取契约原文(来源) {
  if (/^https?:\/\//i.test(来源)) {
    const response = await fetch(来源, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(请求超时毫秒),
    });
    if (!response.ok) throw new Error(`外部睡眠报告服务返回 HTTP ${response.status}`);
    return await response.text();
  }
  return await readFile(来源, 'utf8');
}

function 比较报告优先级(左, 右) {
  const 左离床 = Number.isFinite(左.leaveBedMs) ? 左.leaveBedMs : Number.POSITIVE_INFINITY;
  const 右离床 = Number.isFinite(右.leaveBedMs) ? 右.leaveBedMs : Number.POSITIVE_INFINITY;
  if (左离床 !== 右离床) return 左离床 - 右离床;
  return 左.id - 右.id;
}

function 解析契约(原文, { mac集合, 开始日期, 结束日期 }) {
  let 契约;
  try {
    契约 = JSON.parse(原文);
  } catch {
    throw new Error('外部睡眠报告契约不是合法 JSON');
  }
  if (!契约 || typeof 契约 !== 'object' || Array.isArray(契约)) {
    throw new Error('外部睡眠报告契约根节点必须为对象');
  }
  const 版本 = Number(
    契约.schemaVersion ?? 契约.contractVersion ?? 契约.version ?? NaN,
  );
  if (!Number.isInteger(版本) || 版本 !== 1) {
    throw new Error('外部睡眠报告契约版本不受支持');
  }
  const 原始记录 = 契约.reports ?? 契约.app_sleep_report ?? 契约.sleepReports;
  if (!Array.isArray(原始记录)) {
    throw new Error('外部睡眠报告契约缺少 reports 数组');
  }

  const 去重结果 = new Map();
  for (const 记录 of 原始记录) {
    if (!记录 || typeof 记录 !== 'object' || Array.isArray(记录)) continue;
    if (解析布尔值(记录.deleted, false)) continue;
    const 报告 = 规范化睡眠报告(记录);
    if (!报告) continue;
    if (mac集合 && !mac集合.has(报告.mac)) continue;
    if (开始日期 && 报告.day < 开始日期) continue;
    if (结束日期 && 报告.day > 结束日期) continue;
    const 键 = `${报告.mac}|${报告.day}`;
    const 已有 = 去重结果.get(键);
    if (!已有 || 比较报告优先级(报告, 已有) < 0) 去重结果.set(键, 报告);
  }

  const 按MAC分组 = new Map();
  for (const 报告 of 去重结果.values()) {
    const 列表 = 按MAC分组.get(报告.mac) ?? [];
    列表.push(报告);
    按MAC分组.set(报告.mac, 列表);
  }
  for (const 列表 of 按MAC分组.values()) {
    列表.sort((左, 右) => {
      const 日期比较 = 右.day.localeCompare(左.day);
      return 日期比较 || 右.id - 左.id;
    });
  }
  return 按MAC分组;
}

export async function 读取睡眠报告契约({
  来源 = '',
  默认文件 = '',
  mac列表 = null,
  开始日期 = '',
  结束日期 = '',
} = {}) {
  const 已配置来源 = String(来源).trim();
  const 实际来源 = 已配置来源 || 默认文件;
  if (!已配置来源 && (!实际来源 || !existsSync(实际来源))) {
    return {
      status: 'ok',
      contractVersion: 1,
      checkedAt: 当前时间(),
      message: null,
      detail: null,
      reportsByMac: new Map(),
    };
  }

  try {
    const 原文 = await 读取契约原文(实际来源);
    const mac集合 = Array.isArray(mac列表)
      ? new Set(mac列表.map(规范化MAC).filter(Boolean))
      : null;
    const 报告 = 解析契约(原文, {
      mac集合,
      开始日期: 解析日期(开始日期),
      结束日期: 解析日期(结束日期),
    });
    return {
      status: 'ok',
      contractVersion: 1,
      checkedAt: 当前时间(),
      message: null,
      detail: null,
      reportsByMac: 报告,
    };
  } catch (错误) {
    return {
      status: 'unavailable',
      contractVersion: null,
      checkedAt: 当前时间(),
      message: 默认失败提示,
      detail: 错误 instanceof Error ? 错误.message : '外部睡眠报告读取失败',
      reportsByMac: new Map(),
    };
  }
}
