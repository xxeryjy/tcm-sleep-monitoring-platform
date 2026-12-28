import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';

const 默认失败提示 = '外部设备数据暂时不可用，在线状态暂显示为未知';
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

function 解析在线状态(原值) {
  if (原值 === 1 || 原值 === '1' || 原值 === true) return 'online';
  if (原值 === 0 || 原值 === '0' || 原值 === false) return 'offline';
  const 文本 = String(原值 ?? '').trim().toLowerCase();
  if (['online', '在线'].includes(文本)) return 'online';
  if (['offline', '离线'].includes(文本)) return 'offline';
  return 'unknown';
}

function 规范化在线时间(原值) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  let 毫秒;
  if (typeof 原值 === 'number') {
    毫秒 = 原值 < 1_000_000_000_000 ? 原值 * 1000 : 原值;
  } else {
    const 文本 = String(原值).trim();
    if (/^\d+$/.test(文本)) {
      const 数字 = Number(文本);
      毫秒 = 数字 < 1_000_000_000_000 ? 数字 * 1000 : 数字;
    } else {
      毫秒 = Date.parse(文本);
    }
  }
  if (!Number.isFinite(毫秒)) return null;
  return new Date(毫秒).toISOString();
}

function 解析手机号(记录) {
  const 原值 = 记录.mobile ?? 记录.phone ?? 记录.user?.mobile ?? null;
  if (原值 === undefined || 原值 === null) return null;
  const 文本 = String(原值).trim();
  return 文本 || null;
}

async function 读取契约原文(来源) {
  if (/^https?:\/\//i.test(来源)) {
    const response = await fetch(来源, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(请求超时毫秒),
    });
    if (!response.ok) throw new Error(`外部绑定服务返回 HTTP ${response.status}`);
    return await response.text();
  }
  return await readFile(来源, 'utf8');
}

function 解析契约(原文) {
  let 契约;
  try {
    契约 = JSON.parse(原文);
  } catch {
    throw new Error('外部绑定契约不是合法 JSON');
  }
  if (!契约 || typeof 契约 !== 'object' || Array.isArray(契约)) {
    throw new Error('外部绑定契约根节点必须为对象');
  }

  const 版本原值 = 契约.schemaVersion ?? 契约.contractVersion ?? 契约.version;
  if (Number(版本原值) !== 1 || !Number.isInteger(Number(版本原值))) {
    throw new Error('外部绑定契约版本不受支持');
  }
  const 原始记录 = 契约.devices ?? 契约.bindings;
  if (!Array.isArray(原始记录)) {
    throw new Error('外部绑定契约缺少 devices 数组');
  }

  const 有效绑定 = new Map();
  for (const 记录 of 原始记录) {
    if (!记录 || typeof 记录 !== 'object' || Array.isArray(记录)) {
      throw new Error('外部绑定契约包含无效记录');
    }
    const mac = String(记录.mac ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{12}$/.test(mac)) {
      throw new Error('外部绑定契约包含无效 MAC');
    }
    const 启用 = 解析布尔值(记录.enabled ?? 记录.enable, true);
    const 已删除 = 解析布尔值(记录.deleted, false);
    if (!启用 || 已删除) continue;

    const 编号 = Number(记录.id ?? 0);
    const 绑定 = {
      id: Number.isFinite(编号) ? 编号 : 0,
      mac,
      userId: 记录.userId ?? 记录.user_id ?? null,
      mobile: 解析手机号(记录),
      onlineStatus: 解析在线状态(记录.onlineStatus ?? 记录.online_status),
      lastOnlineAt: 规范化在线时间(记录.lastOnlineTime ?? 记录.last_online_time),
    };
    const 已有 = 有效绑定.get(mac);
    if (!已有 || 绑定.id >= 已有.id) 有效绑定.set(mac, 绑定);
  }

  return 有效绑定;
}

export function 转换最后在线时间(iso时间) {
  if (!iso时间) return null;
  const 毫秒 = Date.parse(iso时间);
  if (!Number.isFinite(毫秒)) return null;
  return new Date(毫秒 + 中国时区偏移毫秒).toISOString().slice(0, 19).replace('T', ' ');
}

export async function 读取外部绑定契约({ 来源 = '', 默认文件 = '' } = {}) {
  const 已配置来源 = String(来源).trim();
  const 实际来源 = 已配置来源 || 默认文件;
  if (!已配置来源 && (!实际来源 || !existsSync(实际来源))) {
    return {
      status: 'ok',
      contractVersion: 1,
      checkedAt: 当前时间(),
      message: null,
      detail: null,
      bindings: new Map(),
    };
  }

  try {
    const 原文 = await 读取契约原文(实际来源);
    const 绑定 = 解析契约(原文);
    return {
      status: 'ok',
      contractVersion: 1,
      checkedAt: 当前时间(),
      message: null,
      detail: null,
      bindings: 绑定,
    };
  } catch (错误) {
    return {
      status: 'unavailable',
      contractVersion: null,
      checkedAt: 当前时间(),
      message: 默认失败提示,
      detail: 错误 instanceof Error ? 错误.message : '外部绑定数据读取失败',
      bindings: new Map(),
    };
  }
}
