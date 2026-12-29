import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { 规范化日报详情 } from './appDayReportDetails.js';

const 默认失败提示 = '外部日报数据暂时不可用，请稍后重试';
const 请求超时毫秒 = 2_500;
const 中国时区偏移毫秒 = 8 * 60 * 60 * 1000;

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

function 解析日报日期(原值) {
  const 文本 = String(原值 ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(文本)) {
    throw new Error('外部日报契约包含无效 reportDate');
  }
  const [年, 月, 日] = 文本.split('-').map(Number);
  const 日期 = new Date(Date.UTC(年, 月 - 1, 日));
  if (
    日期.getUTCFullYear() !== 年 ||
    日期.getUTCMonth() !== 月 - 1 ||
    日期.getUTCDate() !== 日
  ) {
    throw new Error('外部日报契约包含无效 reportDate');
  }
  return 文本;
}

function 解析评分(原值) {
  const 候选 =
    原值 && typeof 原值 === 'object' && !Array.isArray(原值)
      ? 原值.score ?? 原值.sleepScore ?? 原值.value
      : 原值;
  const 数值 = Number(候选);
  if (候选 === null || 候选 === undefined || 候选 === '' || !Number.isFinite(数值)) {
    throw new Error('外部日报契约包含无效评分');
  }
  if (数值 < 0 || 数值 > 100) {
    throw new Error('外部日报契约评分必须在 0～100 之间');
  }
  return 数值;
}

async function 读取契约原文(来源) {
  if (/^https?:\/\//i.test(来源)) {
    const response = await fetch(来源, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(请求超时毫秒),
    });
    if (!response.ok) throw new Error(`外部日报服务返回 HTTP ${response.status}`);
    return await response.text();
  }
  return await readFile(来源, 'utf8');
}

function 解析契约(原文) {
  let 契约;
  try {
    契约 = JSON.parse(原文);
  } catch {
    throw new Error('外部日报契约不是合法 JSON');
  }
  if (!契约 || typeof 契约 !== 'object' || Array.isArray(契约)) {
    throw new Error('外部日报契约根节点必须为对象');
  }

  const 版本原值 = 契约.schemaVersion ?? 契约.contractVersion ?? 契约.version;
  if (Number(版本原值) !== 1 || !Number.isInteger(Number(版本原值))) {
    throw new Error('外部日报契约版本不受支持');
  }
  const 原始记录 = 契约.reports ?? 契约.app_day_report ?? 契约.dayReports;
  if (!Array.isArray(原始记录)) {
    throw new Error('外部日报契约缺少 reports 数组');
  }

  const 按日报键去重 = new Map();
  for (const 记录 of 原始记录) {
    if (!记录 || typeof 记录 !== 'object' || Array.isArray(记录)) {
      throw new Error('外部日报契约包含无效记录');
    }
    const mac = String(记录.mac ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{12}$/.test(mac)) {
      throw new Error('外部日报契约包含无效 MAC');
    }
    if (解析布尔值(记录.deleted, false)) continue;

    const 日期 = 解析日报日期(记录.reportDate ?? 记录.report_date ?? 记录.date);
    const 编号 = Number(记录.id ?? 0);
    const 评分 = 解析评分(
      记录.score ?? 记录.sleepScore ?? 记录.sleep_score ?? 记录.evaluation,
    );
    const 基础日报 = {
      id: Number.isFinite(编号) ? 编号 : 0,
      mac,
      userId: 记录.userId ?? 记录.user_id ?? null,
      date: 日期,
      score: 评分,
    };
    const 日报 = 规范化日报详情(记录, 基础日报);
    const 键 = `${mac}|${日期}`;
    const 已有 = 按日报键去重.get(键);
    if (!已有 || 日报.id >= 已有.id) 按日报键去重.set(键, 日报);
  }

  const 按MAC分组 = new Map();
  for (const 日报 of 按日报键去重.values()) {
    const 列表 = 按MAC分组.get(日报.mac) ?? [];
    列表.push(日报);
    按MAC分组.set(日报.mac, 列表);
  }
  return 按MAC分组;
}

export function 转换上海日期(时间) {
  if (!时间) return null;
  const 毫秒 = Date.parse(时间);
  if (!Number.isFinite(毫秒)) return null;
  return new Date(毫秒 + 中国时区偏移毫秒).toISOString().slice(0, 10);
}

export function 选择绑定后最新日报(日报列表 = [], 绑定日期) {
  if (!绑定日期) return null;
  const 候选 = 日报列表.filter((日报) => 日报.date >= 绑定日期);
  if (!候选.length) return null;
  return [...候选].sort((左, 右) => {
    const 日期比较 = 右.date.localeCompare(左.date);
    return 日期比较 || 右.id - 左.id;
  })[0];
}

export async function 读取日报契约({ 来源 = '', 默认文件 = '' } = {}) {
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
    const 日报 = 解析契约(原文);
    return {
      status: 'ok',
      contractVersion: 1,
      checkedAt: 当前时间(),
      message: null,
      detail: null,
      reportsByMac: 日报,
    };
  } catch (错误) {
    return {
      status: 'unavailable',
      contractVersion: null,
      checkedAt: 当前时间(),
      message: 默认失败提示,
      detail: 错误 instanceof Error ? 错误.message : '外部日报数据读取失败',
      reportsByMac: new Map(),
    };
  }
}
