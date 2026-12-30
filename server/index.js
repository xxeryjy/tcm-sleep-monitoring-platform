import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { 创建数据存储, 校验密码 } from './database.js';
import { 异常规则目录, 查询异常规则定义 } from './abnormalRules.js';
import { 读取外部绑定契约, 转换最后在线时间 } from './externalBindings.js';
import { 读取日报契约, 转换上海日期, 选择绑定后最新日报 } from './appDayReports.js';
import { 解析自然日, 计算周期区间, 构建周期汇总 } from './appDayReportDetails.js';
import { 启动规则任务调度器 } from './sleepRuleTask.js';

const 项目根目录 = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const 客户端目录 = path.join(项目根目录, 'dist', 'client');
const 数据目录 = path.resolve(process.env.DATA_DIR || path.join(项目根目录, 'data'));
const 外部绑定来源 =
  process.env.TCM_EXTERNAL_BINDING_SOURCE || process.env.EXTERNAL_DEVICE_BINDING_SOURCE || '';
const 默认外部绑定文件 = path.join(数据目录, 'external-device-bindings.json');
const 日报来源 = process.env.TCM_APP_DAY_REPORT_SOURCE || process.env.APP_DAY_REPORT_SOURCE || '';
const 默认日报文件 = path.join(数据目录, 'app-day-reports.json');
const 睡眠报告来源 =
  process.env.TCM_APP_SLEEP_REPORT_SOURCE || process.env.APP_SLEEP_REPORT_SOURCE || '';
const 默认睡眠报告文件 = path.join(数据目录, 'app-sleep-reports.json');
const 服务端口 = Number(process.env.PORT || 3000);
const 服务地址 = process.env.HOST || '127.0.0.1';
const 最大Logo字节数 = 5 * 1024 * 1024;
const 允许的平台角色 = ['super_admin', 'platform_operator'];
const 允许的账号状态 = ['enabled', 'disabled'];

const 存储 = 创建数据存储(数据目录);
const app = Fastify({ logger: false });

await app.register(cookie);
await app.register(multipart, {
  limits: {
    fileSize: 最大Logo字节数,
    files: 2,
    fields: 20,
    fieldSize: 100 * 1024,
  },
});

await app.register(fastifyStatic, {
  root: 存储.Logo目录,
  prefix: '/uploads/logos/',
  decorateReply: false,
  cacheControl: true,
  maxAge: '1h',
});

if (existsSync(客户端目录)) {
  await app.register(fastifyStatic, {
    root: 客户端目录,
    prefix: '/',
    wildcard: false,
  });
}

class 业务错误 extends Error {
  constructor(statusCode, code, message, fieldErrors) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

function 转换为当前用户(记录) {
  return {
    id: 记录.id,
    username: 记录.username,
    mobile: 记录.mobile ?? null,
    role: 记录.role,
    mustChangePassword: Boolean(记录.must_change_password),
  };
}

function 转换为机构当前用户(记录) {
  return {
    id: 记录.id,
    username: 记录.mobile,
    mobile: 记录.mobile,
    role: 记录.role,
    mustChangePassword: Boolean(记录.must_change_password),
    tenantId: 记录.tenant_id,
  };
}

function 转换为预设标签(记录) {
  if (!记录) return null;
  return {
    id: 记录.id,
    tenantId: 记录.tenant_id ?? null,
    name: 记录.name,
    color: 记录.color,
    sortOrder: Number(记录.sort_order),
    enabled: Boolean(记录.enabled),
    used: Boolean(记录.used_at),
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 构建机构异常规则视图(机构编号) {
  const 配置映射 = new Map(
    存储.机构异常规则配置列表(机构编号).map((配置) => [配置.rule_code, 配置]),
  );
  const items = 异常规则目录.map((定义) => {
    const 配置 = 配置映射.get(定义.code) ?? null;
    return {
      ...定义,
      metrics: [...定义.metrics],
      enabled: 配置 ? Boolean(配置.enabled) : true,
      configured: Boolean(配置),
    };
  });
  const enabled = items.filter((规则) => 规则.enabled).length;
  return {
    items,
    summary: {
      total: items.length,
      enabled,
      disabled: items.length - enabled,
    },
  };
}

function 转换为患者预设标签(记录) {
  return {
    id: 记录.id,
    name: 记录.name,
    color: 记录.color,
    sortOrder: Number(记录.sort_order),
  };
}

function 构建机构患者标签视图(机构编号) {
  const 预设标签映射 = new Map();
  for (const 记录 of 存储.机构患者可见预设标签(机构编号)) {
    const 标签列表 = 预设标签映射.get(记录.patient_id) ?? [];
    标签列表.push(转换为患者预设标签(记录));
    预设标签映射.set(记录.patient_id, 标签列表);
  }
  const 自定义标签映射 = new Map();
  for (const 记录 of 存储.机构患者自定义标签列表(机构编号)) {
    const 标签列表 = 自定义标签映射.get(记录.patient_id) ?? [];
    标签列表.push(记录.name);
    自定义标签映射.set(记录.patient_id, 标签列表);
  }
  return (患者编号) => ({
    presetTags: 预设标签映射.get(患者编号) ?? [],
    customTags: 自定义标签映射.get(患者编号) ?? [],
  });
}

function 获取机构患者标签选项(机构编号) {
  return 存储
    .机构预设标签列表(机构编号)
    .filter((记录) => Boolean(记录.enabled))
    .map(转换为患者预设标签);
}

function 转换为机构账号(记录) {
  if (!记录) return null;
  return {
    id: 记录.id,
    tenantId: 记录.tenant_id,
    mobile: 记录.mobile,
    name: 记录.name,
    role: 记录.role,
    status: 记录.status,
    platformDisabled: Boolean(记录.platform_disabled),
    mustChangePassword: Boolean(记录.must_change_password),
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 转换为设备(记录) {
  if (!记录) return null;
  return {
    id: 记录.id,
    mac: 记录.mac,
    model: 记录.model,
    name: 记录.name,
    tenantId: 记录.tenant_id ?? null,
    tenantName: 记录.tenant_full_name ?? null,
    importedTenant: 记录.tenant_id
      ? {
          id: 记录.tenant_id,
          fullName: 记录.tenant_full_name,
          shortName: 记录.tenant_short_name,
        }
      : null,
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 转换为机构设备(记录, 外部绑定 = null) {
  if (!记录) return null;
  const 外部 = 外部绑定?.bindings?.get(记录.mac) ?? null;
  return {
    id: 记录.id,
    deviceId: 记录.device_id,
    mac: 记录.mac,
    model: 记录.model,
    name: 记录.name,
    patient:
      记录.patient_id != null
        ? {
            id: 记录.patient_id,
            name: 记录.patient_name ?? '',
            mobile: 记录.patient_mobile ?? null,
            isPlaceholder: Boolean(记录.patient_is_placeholder),
          }
        : null,
    onlineStatus: 外部?.onlineStatus ?? 'unknown',
    lastOnlineAt: 外部?.lastOnlineAt ?? null,
    lastOnlineTime: 转换最后在线时间(外部?.lastOnlineAt),
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 转换外部数据状态(契约) {
  return {
    status: 契约.status,
    contractVersion: 契约.contractVersion,
    checkedAt: 契约.checkedAt,
    message: 契约.message,
  };
}

function 附加患者日报状态(患者, 日报契约, 指定日期 = null) {
  const 绑定日期 = 转换上海日期(患者.boundAt);
  const 具备读取条件 =
    患者.deviceLinked &&
    !患者.isPlaceholder &&
    Boolean(患者.mobile) &&
    Boolean(患者.deviceMac) &&
    Boolean(绑定日期);
  const 最新日报 =
    日报契约.status === 'ok' && 具备读取条件
      ? 选择绑定后最新日报(
          指定日期
            ? (日报契约.reportsByMac.get(患者.deviceMac) ?? []).filter((日报) => 日报.date === 指定日期)
            : 日报契约.reportsByMac.get(患者.deviceMac),
          绑定日期,
        )
      : null;
  const 最新报告 = 最新日报
    ? { id: 最新日报.id, date: 最新日报.date, score: 最新日报.score }
    : null;
  let 报告提示 = null;
  if (日报契约.status !== 'ok') 报告提示 = '日报数据暂不可用';
  else if (!具备读取条件) 报告提示 = '患者未绑定设备，无法查看睡眠报告';
  else if (!最新报告) 报告提示 = '暂无日报';
  return {
    ...患者,
    latestReport: 最新报告,
    reportAvailable: Boolean(最新报告),
    reportMessage: 报告提示,
    recentScore: 最新报告?.score ?? 患者.recentScore,
  };
}

function 转换为机构患者(记录, 契约 = null, 标签 = null) {
  const 已关联设备 = 记录.linked_tenant_device_id != null;
  const 设备MAC = 已关联设备 ? 记录.linked_device_mac : null;
  const 外部绑定 = 设备MAC ? 契约?.bindings?.get(设备MAC) ?? null : null;
  return {
    id: 记录.id,
    name: 记录.name ?? '',
    mobile: 记录.mobile ?? null,
    remark: 记录.remark ?? '',
    isPlaceholder: Boolean(记录.is_placeholder),
    presetTags: 标签?.presetTags ?? [],
    customTags: 标签?.customTags ?? [],
    deviceLinked: 已关联设备,
    deviceMac: 设备MAC,
    onlineStatus: 外部绑定?.onlineStatus ?? 'unknown',
    lastOnlineAt: 外部绑定?.lastOnlineAt ?? null,
    lastOnlineTime: 转换最后在线时间(外部绑定?.lastOnlineAt),
    recentScore: 记录.recent_score === null || 记录.recent_score === undefined
      ? null
      : Number(记录.recent_score),
    boundAt: 记录.bound_at ?? null,
    device: 已关联设备
      ? {
          id: 记录.linked_tenant_device_id,
          deviceId: 记录.linked_device_id,
          mac: 记录.linked_device_mac,
          model: 记录.linked_device_model,
          name: 记录.linked_device_name,
        }
      : null,
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 解析异常事件证据(原文) {
  try {
    const 证据 = JSON.parse(原文);
    return 证据 && typeof 证据 === 'object' ? 证据 : null;
  } catch {
    return null;
  }
}

function 转换为机构异常事件(记录) {
  if (!记录) return null;
  return {
    id: Number(记录.id),
    tenantId: Number(记录.tenant_id),
    patientId: 记录.patient_id === null || 记录.patient_id === undefined
      ? null
      : Number(记录.patient_id),
    patientName: 记录.patient_name || '历史患者',
    patientMobile: 记录.patient_mobile ?? null,
    patientBoundAt: 记录.patient_bound_at ?? null,
    deviceId: 记录.device_id === null || 记录.device_id === undefined
      ? null
      : Number(记录.device_id),
    tenantDeviceId: 记录.tenant_device_id === null || 记录.tenant_device_id === undefined
      ? null
      : Number(记录.tenant_device_id),
    deviceName: 记录.device_name || 记录.device_mac || '未知设备',
    deviceMac: 记录.device_mac ?? '',
    ruleCode: 记录.rule_code,
    eventCode: 记录.event_code,
    ruleName: 记录.rule_name,
    hitStatus: 记录.hit_status,
    isRead: Boolean(记录.is_read),
    evalDate: 记录.eval_date,
    occurTime: 记录.occur_time,
    detail: 记录.detail ?? '',
    evidence: 解析异常事件证据(记录.evidence_json),
    source: 'RULE_TASK',
    readByUserId: 记录.reader_user_id === null || 记录.reader_user_id === undefined
      ? null
      : Number(记录.reader_user_id),
    readByAccount: 记录.reader_account ?? null,
    readByName: 记录.reader_name || 记录.reader_account || null,
    readAt: 记录.read_at ?? null,
    remark: 记录.remark ?? '',
    remarkAuthor: 记录.remark_author_account ?? null,
    remarkUpdatedAt: 记录.remark_updated_at ?? null,
  };
}

function 解析查询日期(原值, 字段名) {
  const 文本 = String(原值 ?? '').trim();
  if (!文本) return '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(文本)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '日期筛选格式不正确', {
      [字段名]: '日期格式必须为 YYYY-MM-DD',
    });
  }
  const [年, 月, 日] = 文本.split('-').map(Number);
  const 日期 = new Date(Date.UTC(年, 月 - 1, 日));
  if (
    日期.getUTCFullYear() !== 年 ||
    日期.getUTCMonth() !== 月 - 1 ||
    日期.getUTCDate() !== 日
  ) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '日期筛选格式不正确', {
      [字段名]: '请输入有效日期',
    });
  }
  return 文本;
}

function 校验异常事件查询(查询 = {}) {
  const 状态 = String(查询.status ?? 'unread').trim() || 'unread';
  if (!['unread', 'read'].includes(状态)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '异常事件状态筛选不正确', {
      status: '状态只能为未读或已读',
    });
  }
  const 关键词 = String(查询.keyword ?? '').trim();
  if (关键词.length > 100) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '关键词不能超过 100 个字符', {
      keyword: '关键词不能超过 100 个字符',
    });
  }
  let 规则编号 = String(查询.ruleCode ?? '').trim().toUpperCase();
  if (规则编号) {
    const 定义 =
      查询异常规则定义(规则编号) ||
      异常规则目录.find((规则) => 规则.eventCode === 规则编号);
    if (!定义) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '异常类型筛选不正确', {
        ruleCode: '请选择 H01～H14 或对应 5101～5114 事件编码',
      });
    }
    规则编号 = 定义.code;
  }
  const 开始日期 = 解析查询日期(查询.startDate, 'startDate');
  const 结束日期 = 解析查询日期(查询.endDate, 'endDate');
  if (开始日期 && 结束日期 && 开始日期 > 结束日期) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '开始日期不能晚于结束日期', {
      endDate: '结束日期不能早于开始日期',
    });
  }
  const 排序 = String(查询.sort ?? 'latest').trim() || 'latest';
  if (!['latest', 'earliest'].includes(排序)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '异常事件排序不正确', {
      sort: '排序只能为最新或最早',
    });
  }
  const 页码 = 查询.page === undefined || 查询.page === '' ? 1 : Number(查询.page);
  if (!Number.isInteger(页码) || 页码 < 1) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '页码必须为正整数', {
      page: '页码必须为正整数',
    });
  }
  const 每页数量 =
    查询.pageSize === undefined || 查询.pageSize === '' ? 10 : Number(查询.pageSize);
  if (!Number.isInteger(每页数量) || 每页数量 < 1 || 每页数量 > 100) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '每页数量必须为 1～100 的整数', {
      pageSize: '每页数量必须为 1～100 的整数',
    });
  }
  return { 状态, 关键词, 规则编号, 开始日期, 结束日期, 排序, 页码, 每页数量 };
}

function 获取机构异常事件分页(机构编号, 查询 = {}) {
  const 筛选 = 校验异常事件查询(查询);
  const 全部事件 = 存储.机构异常事件列表(机构编号).map(转换为机构异常事件);
  const 汇总 = {
    total: 全部事件.length,
    unread: 全部事件.filter((事件) => !事件.isRead).length,
    read: 全部事件.filter((事件) => 事件.isRead).length,
  };
  const 关键词 = 筛选.关键词.toLocaleLowerCase();
  const 过滤后 = 全部事件.filter((事件) => {
    if (筛选.状态 === 'unread' && 事件.isRead) return false;
    if (筛选.状态 === 'read' && !事件.isRead) return false;
    if (筛选.规则编号 && 事件.ruleCode !== 筛选.规则编号) return false;
    if (筛选.开始日期 && 事件.evalDate < 筛选.开始日期) return false;
    if (筛选.结束日期 && 事件.evalDate > 筛选.结束日期) return false;
    if (关键词) {
      const 文本 = [
        事件.patientName,
        事件.patientMobile ?? '',
        事件.deviceMac,
        事件.deviceName,
        事件.ruleCode,
        事件.eventCode,
        事件.ruleName,
        事件.detail,
      ]
        .join(' ')
        .toLocaleLowerCase();
      if (!文本.includes(关键词)) return false;
    }
    return true;
  });
  过滤后.sort((左, 右) => {
    const 比较 = 左.occurTime.localeCompare(右.occurTime);
    if (比较 !== 0) return 筛选.排序 === 'earliest' ? 比较 : -比较;
    return 筛选.排序 === 'earliest' ? 左.id - 右.id : 右.id - 左.id;
  });
  const 起始位置 = (筛选.页码 - 1) * 筛选.每页数量;
  const 总数 = 过滤后.length;
  return {
    items: 过滤后.slice(起始位置, 起始位置 + 筛选.每页数量),
    summary: 汇总,
    ruleOptions: 异常规则目录.map((规则) => ({
      code: 规则.code,
      eventCode: 规则.eventCode,
      name: 规则.name,
    })),
    total: 总数,
    page: 筛选.页码,
    pageSize: 筛选.每页数量,
    totalPages: Math.max(1, Math.ceil(总数 / 筛选.每页数量)),
  };
}

function 校验异常事件编号(原值) {
  const 编号 = Number(原值);
  if (!Number.isInteger(编号) || 编号 <= 0) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '异常事件编号不正确');
  }
  return 编号;
}

function 校验异常事件编号列表(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请选择要标为已读的异常事件');
  }
  if (!Array.isArray(请求体.ids) || 请求体.ids.length === 0) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少选择一条异常事件', {
      ids: '请至少选择一条异常事件',
    });
  }
  const 编号列表 = [];
  for (const 原值 of 请求体.ids) {
    const 编号 = Number(原值);
    if (!Number.isInteger(编号) || 编号 <= 0) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '异常事件编号不正确', {
        ids: '异常事件编号必须为正整数',
      });
    }
    if (!编号列表.includes(编号)) 编号列表.push(编号);
  }
  return 编号列表;
}

function 校验异常事件备注输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交事件备注');
  }
  if (typeof 请求体.remark !== 'string') {
    throw new 业务错误(400, 'VALIDATION_ERROR', '事件备注必须为文本', {
      remark: '事件备注必须为文本',
    });
  }
  const 备注 = 请求体.remark.trim();
  if (备注.length > 500) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '事件备注不能超过 500 个字', {
      remark: '事件备注不能超过 500 个字',
    });
  }
  return 备注;
}

function 当前阅读人(request) {
  const 账号 = request.当前用户.mobile || request.当前用户.username;
  return {
    id: request.当前用户.id,
    account: 账号,
    name: 账号,
    role: request.当前用户.role,
  };
}

function 写入异常事件审计(request, action, 事件, details) {
  存储.写入审计记录({
    actorUserId: request.当前用户.id,
    actorAccount: request.当前用户.mobile || request.当前用户.username,
    actorRole: request.当前用户.role,
    action,
    targetType: 'abnormal_event',
    targetId: 事件?.id ?? null,
    targetAccount: 事件?.patient_mobile ?? null,
    details,
  });
}

function 同步机构设备(机构编号, 契约) {
  if (契约.status === 'ok') {
    for (const 记录 of 存储.机构设备列表(机构编号)) {
      const 绑定 = 契约.bindings.get(记录.mac);
      const 目标手机号 = 绑定?.mobile ?? null;

      if (目标手机号) {
        if (记录.patient_id == null) {
          const 占位患者 = 存储.创建机构设备占位患者(机构编号, 记录.id, 记录.mac);
          存储.更新患者外部手机号(占位患者.id, 目标手机号);
        } else if (记录.patient_is_placeholder) {
          存储.更新患者外部手机号(记录.patient_id, 目标手机号);
        } else if (记录.patient_mobile !== 目标手机号) {
          const 新占位患者 = 存储.解绑机构设备患者并建立占位(
            机构编号,
            记录.id,
            记录.patient_id,
            记录.mac,
          );
          存储.更新患者外部手机号(新占位患者.id, 目标手机号);
        }
        continue;
      }

      if (记录.patient_id == null) {
        存储.创建机构设备占位患者(机构编号, 记录.id, 记录.mac);
      } else if (!记录.patient_is_placeholder) {
        存储.解绑机构设备患者并建立占位(机构编号, 记录.id, 记录.patient_id, 记录.mac);
      }
    }
  }
  return 存储.机构设备列表(机构编号);
}

async function 读取并同步机构设备(机构编号) {
  const 契约 = await 读取外部绑定契约({
    来源: 外部绑定来源,
    默认文件: 默认外部绑定文件,
  });
  return { 契约, 记录列表: 同步机构设备(机构编号, 契约) };
}

function 转换为平台账号(记录) {
  if (!记录) return null;
  return {
    id: 记录.id,
    username: 记录.username,
    mobile: 记录.mobile ?? null,
    role: 记录.role,
    status: 记录.status,
    mustChangePassword: Boolean(记录.must_change_password),
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 转换为机构返回值(记录) {
  if (!记录) return null;
  return {
    id: 记录.id,
    fullName: 记录.full_name,
    shortName: 记录.short_name,
    logoUrl: `/uploads/logos/${encodeURIComponent(记录.logo_file)}`,
    contactName: 记录.contact_name,
    contactMobile: 记录.contact_mobile,
    status: 记录.status,
    remark: 记录.remark,
    createdAt: 记录.created_at,
    updatedAt: 记录.updated_at,
  };
}

function 转换为审计记录(记录) {
  let details;
  try {
    details = JSON.parse(记录.details_json);
  } catch {
    details = {};
  }
  return {
    id: 记录.id,
    actorUserId: 记录.actor_user_id,
    actorAccount: 记录.actor_account,
    actorRole: 记录.actor_role,
    action: 记录.action,
    targetType: 记录.target_type,
    targetId: 记录.target_id,
    targetAccount: 记录.target_account,
    details,
    createdAt: 记录.created_at,
  };
}

function 读取当前用户(request) {
  const 会话令牌 = request.cookies.tcm_session;
  const 平台会话 = 存储.查询有效会话(会话令牌);
  if (平台会话) return 转换为当前用户(平台会话);
  const 机构会话 = 存储.查询有效机构用户会话(会话令牌);
  if (机构会话) return 转换为机构当前用户(机构会话);
  return null;
}

function 设置会话Cookie(reply, 会话) {
  reply.setCookie('tcm_session', 会话.令牌, {
    path: '/',
    httpOnly: true,
    sameSite: 'strict',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 会话.最大有效期秒,
  });
}

async function 要求已登录(request, reply) {
  const 用户 = 读取当前用户(request);
  if (!用户) {
    return reply.code(401).send({ code: 'UNAUTHENTICATED', message: '请先登录后再继续操作' });
  }
  request.当前用户 = 用户;
}

async function 要求可操作(request, reply) {
  const 登录结果 = await 要求已登录(request, reply);
  if (reply.sent) return 登录结果;
  if (request.当前用户.mustChangePassword) {
    return reply.code(403).send({
      code: 'PASSWORD_CHANGE_REQUIRED',
      message: '请先修改初始密码后再继续操作',
    });
  }
}

function 要求角色(...允许角色) {
  return async (request, reply) => {
    const 登录结果 = await 要求可操作(request, reply);
    if (reply.sent) return 登录结果;
    if (!允许角色.includes(request.当前用户.role)) {
      return reply.code(403).send({ code: 'FORBIDDEN', message: '没有该操作权限' });
    }
  };
}

function 识别Logo格式(缓冲区) {
  if (!Buffer.isBuffer(缓冲区) || 缓冲区.length < 4) return null;
  if (
    缓冲区.length >= 8 &&
    缓冲区[0] === 0x89 &&
    缓冲区[1] === 0x50 &&
    缓冲区[2] === 0x4e &&
    缓冲区[3] === 0x47 &&
    缓冲区[4] === 0x0d &&
    缓冲区[5] === 0x0a &&
    缓冲区[6] === 0x1a &&
    缓冲区[7] === 0x0a
  ) {
    return '.png';
  }
  if (缓冲区[0] === 0xff && 缓冲区[1] === 0xd8 && 缓冲区[2] === 0xff) return '.jpg';
  if (
    缓冲区.length >= 12 &&
    缓冲区.subarray(0, 4).toString('ascii') === 'RIFF' &&
    缓冲区.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

async function 读取机构表单(request) {
  const 字段 = {};
  let Logo = null;
  let 文件数量 = 0;

  try {
    for await (const 部分 of request.parts()) {
      if (部分.type === 'file') {
        if (部分.fieldname !== 'logo') {
          部分.file.resume();
          continue;
        }
        文件数量 += 1;
        if (文件数量 > 1) {
          部分.file.resume();
          throw new 业务错误(400, 'VALIDATION_ERROR', '一次只能上传一张机构 Logo', {
            logo: '只能上传一张机构 Logo',
          });
        }
        const 内容 = await 部分.toBuffer();
        if (部分.file.truncated) {
          throw new 业务错误(400, 'VALIDATION_ERROR', 'Logo 不能超过 5MB', {
            logo: 'Logo 不能超过 5MB',
          });
        }
        Logo = { buffer: 内容, filename: 部分.filename, mimetype: 部分.mimetype };
      } else {
        字段[部分.fieldname] = typeof 部分.value === 'string' ? 部分.value : String(部分.value);
      }
    }
  } catch (错误) {
    if (错误 instanceof 业务错误) throw 错误;
    if (错误?.code === 'FST_REQ_FILE_TOO_LARGE') {
      throw new 业务错误(400, 'VALIDATION_ERROR', 'Logo 不能超过 5MB', {
        logo: 'Logo 不能超过 5MB',
      });
    }
    throw new 业务错误(400, 'INVALID_FORM_DATA', '表单数据格式不正确，请重新提交');
  }

  return { 字段, Logo };
}

function 校验机构输入(字段, Logo) {
  const 规范化 = {
    fullName: String(字段.fullName ?? '').trim(),
    shortName: String(字段.shortName ?? '').trim(),
    contactName: String(字段.contactName ?? '').trim(),
    contactMobile: String(字段.contactMobile ?? '').trim(),
    status: String(字段.status ?? 'enabled').trim() || 'enabled',
    remark: String(字段.remark ?? '').trim(),
  };
  const 字段错误 = {};

  if (!规范化.fullName) 字段错误.fullName = '请填写机构全称';
  else if (规范化.fullName.length > 30) 字段错误.fullName = '机构全称不能超过 30 个字';

  if (!规范化.shortName) 字段错误.shortName = '请填写机构简称';
  else if (规范化.shortName.length > 32) 字段错误.shortName = '机构简称不能超过 32 个字';

  if (!规范化.contactName) 字段错误.contactName = '请填写联系人姓名';
  else if (规范化.contactName.length > 30) 字段错误.contactName = '联系人姓名不能超过 30 个字';

  if (!规范化.contactMobile) 字段错误.contactMobile = '请填写联系人手机号';
  else if (!/^1[3-9]\d{9}$/.test(规范化.contactMobile)) {
    字段错误.contactMobile = '请输入正确的中国大陆手机号';
  }

  if (!['enabled', 'disabled'].includes(规范化.status)) {
    字段错误.status = '机构状态只能是启用或停用';
  }

  if (规范化.remark.length > 500) 字段错误.remark = '备注不能超过 500 个字';

  if (!Logo) {
    字段错误.logo = '请上传机构 Logo';
  } else if (!Logo.buffer.length || Logo.buffer.length > 最大Logo字节数) {
    字段错误.logo = 'Logo 不能为空且不能超过 5MB';
  } else if (!识别Logo格式(Logo.buffer)) {
    字段错误.logo = 'Logo 仅支持 PNG、JPG、JPEG、WebP 图片';
  }

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查表单中的必填项和格式', 字段错误);
  }

  return 规范化;
}

function 校验平台账号创建输入(请求体) {
  const 输入 = 请求体 && typeof 请求体 === 'object' && !Array.isArray(请求体) ? 请求体 : {};
  const 规范化 = {
    mobile: String(输入.mobile ?? '').trim(),
    role: String(输入.role ?? 'platform_operator').trim(),
    status: String(输入.status ?? 'enabled').trim(),
  };
  const 字段错误 = {};

  if (!规范化.mobile) 字段错误.mobile = '请填写手机号';
  else if (!/^1[3-9]\d{9}$/.test(规范化.mobile)) {
    字段错误.mobile = '请输入正确的 11 位手机号';
  }
  if (!允许的平台角色.includes(规范化.role)) 字段错误.role = '请选择有效的平台角色';
  if (!允许的账号状态.includes(规范化.status)) 字段错误.status = '账号状态只能是启用或停用';

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查表单中的必填项和格式', 字段错误);
  }
  return 规范化;
}

function 规范化成员姓名(姓名, 字段错误) {
  const name = typeof 姓名 === 'string' ? 姓名.trim() : '';
  if (!name) 字段错误.name = '请输入成员姓名';
  else if (name.length > 30) 字段错误.name = '成员姓名不能超过 30 个字';
  return name;
}

function 校验机构普通账号创建输入(请求体) {
  const 输入 = 请求体 && typeof 请求体 === 'object' && !Array.isArray(请求体) ? 请求体 : {};
  const mobile = String(输入.mobile ?? '').trim();
  const 字段错误 = {};

  if (输入.role !== undefined && 输入.role !== 'tenant_viewer') {
    字段错误.role = '机构管理员只能创建普通只读账号';
  }
  if (!mobile) 字段错误.mobile = '请填写账号手机号';
  else if (!/^1[3-9]\d{9}$/.test(mobile)) {
    字段错误.mobile = '请输入正确的 11 位手机号';
  }

  const name = Object.hasOwn(输入, 'name') ? 规范化成员姓名(输入.name, 字段错误) : '';
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查普通账号信息', 字段错误);
  }
  return { mobile, name };
}

function 校验机构账号更新输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交需要修改的账号信息');
  }
  const 输入字段 = {};
  const 字段错误 = {};

  if (Object.hasOwn(请求体, 'name')) {
    输入字段.name = 规范化成员姓名(请求体.name, 字段错误);
  }
  if (Object.hasOwn(请求体, 'mobile')) {
    输入字段.mobile = String(请求体.mobile ?? '').trim();
    if (!输入字段.mobile) 字段错误.mobile = '请填写账号手机号';
    else if (!/^1[3-9]\d{9}$/.test(输入字段.mobile)) {
      字段错误.mobile = '请输入正确的 11 位手机号';
    }
  }
  if (Object.hasOwn(请求体, 'role')) {
    输入字段.role = String(请求体.role ?? '').trim();
    if (!['tenant_admin', 'tenant_viewer'].includes(输入字段.role)) {
      字段错误.role = '请选择有效的机构账号角色';
    }
  }
  if (Object.hasOwn(请求体, 'status')) {
    输入字段.status = String(请求体.status ?? '').trim();
    if (!允许的账号状态.includes(输入字段.status)) {
      字段错误.status = '账号状态只能是启用或停用';
    }
  }
  if (Object.hasOwn(请求体, 'tenantId')) {
    输入字段.tenantId = Number(请求体.tenantId);
    if (!Number.isInteger(输入字段.tenantId) || 输入字段.tenantId <= 0) {
      字段错误.tenantId = '所属机构格式不正确';
    }
  }

  if (!Object.keys(输入字段).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少修改一项账号信息');
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查账号信息', 字段错误);
  }
  return 输入字段;
}

function 校验账号列表查询(查询) {
  const 字段错误 = {};
  const 状态 = String(查询?.status ?? 'all').trim() || 'all';
  const 角色 = String(查询?.role ?? 'all').trim() || 'all';
  const 关键词 = String(查询?.keyword ?? '').trim();
  const 创建日期 = String(查询?.createdDate ?? '').trim();
  const 页码原文 = 查询?.page;
  const 每页原文 = 查询?.pageSize;
  const 页码 = 页码原文 === undefined || 页码原文 === '' ? 1 : Number(页码原文);
  const 每页数量 = 每页原文 === undefined || 每页原文 === '' ? 10 : Number(每页原文);

  if (!['all', 'enabled', 'disabled'].includes(状态)) {
    字段错误.status = '账号状态筛选项不正确';
  }
  if (!['all', 'tenant_admin', 'tenant_viewer'].includes(角色)) {
    字段错误.role = '账号角色筛选项不正确';
  }
  if (创建日期) {
    const 日期 = new Date(`${创建日期}T00:00:00.000Z`);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(创建日期) ||
      Number.isNaN(日期.getTime()) ||
      日期.toISOString().slice(0, 10) !== 创建日期
    ) {
      字段错误.createdDate = '创建日期格式不正确';
    }
  }
  if (!Number.isInteger(页码) || 页码 <= 0) 字段错误.page = '页码必须为正整数';
  if (!Number.isInteger(每页数量) || 每页数量 <= 0 || 每页数量 > 100) {
    字段错误.pageSize = '每页数量必须为 1～100 的整数';
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查账号列表筛选条件', 字段错误);
  }

  return {
    status: 状态,
    role: 角色,
    keyword: 关键词,
    createdDate: 创建日期,
    page: 页码,
    pageSize: 每页数量,
  };
}

function 获取机构账号分页(原始列表, 筛选) {
  const 小写关键词 = 筛选.keyword.toLowerCase();
  const 筛选后 = 原始列表
    .map(转换为机构账号)
    .filter((账号) => 筛选.status === 'all' || 账号.status === 筛选.status)
    .filter((账号) => 筛选.role === 'all' || 账号.role === 筛选.role)
    .filter((账号) => !小写关键词 || 账号.mobile.toLowerCase().includes(小写关键词))
    .filter((账号) => !筛选.createdDate || 账号.createdAt.slice(0, 10) === 筛选.createdDate);
  const 总数 = 筛选后.length;
  const 起始位置 = (筛选.page - 1) * 筛选.pageSize;
  return {
    items: 筛选后.slice(起始位置, 起始位置 + 筛选.pageSize),
    total: 总数,
    page: 筛选.page,
    pageSize: 筛选.pageSize,
    totalPages: Math.max(1, Math.ceil(总数 / 筛选.pageSize)),
  };
}

function 校验设备输入(请求体, 允许部分更新 = false) {
  const 输入 = 请求体 && typeof 请求体 === 'object' && !Array.isArray(请求体) ? 请求体 : {};
  const 规范化 = {};
  const 字段错误 = {};

  if (!允许部分更新 || Object.hasOwn(输入, 'mac')) {
    规范化.mac = String(输入.mac ?? '').trim().toUpperCase();
    if (!规范化.mac) 字段错误.mac = '请填写设备 MAC';
    else if (!/^[A-Z0-9]{12}$/.test(规范化.mac)) {
      字段错误.mac = '设备 MAC 必须为 12 位英文字母或阿拉伯数字';
    }
  }
  if (!允许部分更新 || Object.hasOwn(输入, 'model')) {
    规范化.model = String(输入.model ?? '').trim();
    if (!规范化.model) 字段错误.model = '请填写设备型号';
    else if (规范化.model.length > 32) 字段错误.model = '设备型号长度必须为 1～32 个字符';
  }
  if (Object.hasOwn(输入, 'name')) {
    规范化.name = String(输入.name ?? '').trim();
  } else if (!允许部分更新) {
    规范化.name = '';
  }

  if (允许部分更新 && !Object.keys(规范化).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少修改一项设备信息');
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查设备信息', 字段错误);
  }
  return 规范化;
}

function 设备默认名称(mac) {
  return `睡眠看护器 ${mac.slice(-4)}`;
}

function 解析设备CSV(原文) {
  const 文本 = 原文.replace(/^\uFEFF/, '');
  const 行列表 = [];
  let 当前行 = [];
  let 当前字段 = '';
  let 处于引号内 = false;

  for (let 索引 = 0; 索引 < 文本.length; 索引 += 1) {
    const 字符 = 文本[索引];
    if (处于引号内) {
      if (字符 === '"' && 文本[索引 + 1] === '"') {
        当前字段 += '"';
        索引 += 1;
      } else if (字符 === '"') {
        处于引号内 = false;
      } else {
        当前字段 += 字符;
      }
      continue;
    }
    if (字符 === '"' && 当前字段 === '') {
      处于引号内 = true;
    } else if (字符 === ',') {
      当前行.push(当前字段);
      当前字段 = '';
    } else if (字符 === '\r' || 字符 === '\n') {
      当前行.push(当前字段);
      行列表.push(当前行);
      当前行 = [];
      当前字段 = '';
      if (字符 === '\r' && 文本[索引 + 1] === '\n') 索引 += 1;
    } else {
      当前字段 += 字符;
    }
  }
  if (处于引号内) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单 CSV 中存在未闭合的引号', {
      file: '设备清单 CSV 格式不正确',
    });
  }
  当前行.push(当前字段);
  行列表.push(当前行);
  return 行列表.filter((行) => 行.some((字段) => 字段.trim() !== ''));
}

function 解析设备导入文件(原文) {
  const 行列表 = 解析设备CSV(原文);
  if (!行列表.length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单文件为空', {
      file: '请上传包含设备数据的 CSV 文件',
    });
  }

  const 表头别名 = {
    mac: new Set(['mac', 'mac地址', '设备mac', '设备mac地址']),
    model: new Set(['model', '型号', '设备型号']),
    name: new Set(['name', '名称', '设备名称']),
  };
  const 规范化表头 = 行列表[0].map((字段) => 字段.trim().toLowerCase().replace(/\s+/g, ''));
  const 已知表头 = 规范化表头.some(
    (字段) =>
      表头别名.mac.has(字段) ||
      表头别名.model.has(字段) ||
      表头别名.name.has(字段),
  );
  let MAC列 = 0;
  let 型号列 = 1;
  let 名称列 = 2;
  let 数据起始行 = 0;

  if (已知表头) {
    MAC列 = 规范化表头.findIndex((字段) => 表头别名.mac.has(字段));
    型号列 = 规范化表头.findIndex((字段) => 表头别名.model.has(字段));
    名称列 = 规范化表头.findIndex((字段) => 表头别名.name.has(字段));
    if (MAC列 < 0 || 型号列 < 0) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单缺少 MAC 或型号列', {
        file: 'CSV 表头需包含 MAC、型号，名称列可选',
      });
    }
    数据起始行 = 1;
  }
  if (行列表.length <= 数据起始行) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单没有可导入的数据行', {
      file: '请至少提供一行设备数据',
    });
  }

  const 已见MAC = new Map();
  return 行列表.slice(数据起始行).map((行, 偏移) => {
    const 行号 = 数据起始行 + 偏移 + 1;
    let 输入;
    try {
      输入 = 校验设备输入(
        {
          mac: 行[MAC列] ?? '',
          model: 行[型号列] ?? '',
          name: 名称列 >= 0 ? (行[名称列] ?? '') : '',
        },
        false,
      );
    } catch (错误) {
      if (错误 instanceof 业务错误) {
        const 原因 = Object.values(错误.fieldErrors ?? {}).join('；') || 错误.message;
        throw new 业务错误(400, 'VALIDATION_ERROR', `设备清单第 ${行号} 行格式不正确：${原因}`, {
          file: `第 ${行号} 行：${原因}`,
        });
      }
      throw 错误;
    }
    if (已见MAC.has(输入.mac)) {
      throw new 业务错误(
        409,
        'DEVICE_MAC_DUPLICATE',
        `设备清单第 ${行号} 行与第 ${已见MAC.get(输入.mac)} 行的 MAC 重复`,
        { file: `第 ${行号} 行 MAC 在文件内重复` },
      );
    }
    已见MAC.set(输入.mac, 行号);
    return {
      mac: 输入.mac,
      model: 输入.model,
      name: 输入.name || 设备默认名称(输入.mac),
      行号,
    };
  });
}

function 解析机构设备导入文件(原文) {
  const 行列表 = 解析设备CSV(原文);
  if (!行列表.length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单文件为空', {
      file: '请上传包含设备数据的 CSV 文件',
    });
  }

  const MAC表头 = new Set(['mac', 'mac地址', '设备mac', '设备mac地址']);
  const 已知表头集合 = new Set([
    ...MAC表头,
    'model',
    '型号',
    '设备型号',
    'name',
    '名称',
    '设备名称',
  ]);
  const 规范化表头 = 行列表[0].map((字段) => 字段.trim().toLowerCase().replace(/\s+/g, ''));
  const 含有已知表头 = 规范化表头.some((字段) => 已知表头集合.has(字段));
  let MAC列 = 0;
  let 数据起始行 = 0;

  if (含有已知表头) {
    MAC列 = 规范化表头.findIndex((字段) => MAC表头.has(字段));
    if (MAC列 < 0) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单缺少 MAC 列', {
        file: 'CSV 表头需包含 MAC',
      });
    }
    数据起始行 = 1;
  }
  if (行列表.length <= 数据起始行) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单没有可导入的数据行', {
      file: '请至少提供一行设备数据',
    });
  }

  const 已见MAC = new Map();
  const 候选列表 = [];
  const 忽略行 = [];
  for (let 索引 = 数据起始行; 索引 < 行列表.length; 索引 += 1) {
    const 行号 = 索引 + 1;
    const mac = String(行列表[索引][MAC列] ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{12}$/.test(mac)) {
      忽略行.push({
        line: 行号,
        mac,
        code: 'INVALID_MAC',
        message: '设备 MAC 必须为 12 位英文字母或阿拉伯数字',
      });
      continue;
    }
    if (已见MAC.has(mac)) {
      忽略行.push({
        line: 行号,
        mac,
        code: 'DUPLICATE_IN_FILE',
        message: `与第 ${已见MAC.get(mac)} 行 MAC 重复`,
      });
      continue;
    }
    已见MAC.set(mac, 行号);
    候选列表.push({ line: 行号, mac });
  }
  return { 候选列表, 忽略行 };
}

function 断言机构账号手机号未占用(手机号, 排除账号编号 = null) {
  const 平台账号 = 存储.按手机号查询平台账号(手机号);
  const 机构账号 = 存储.按手机号查询机构用户(手机号);
  if (平台账号 || (机构账号 && 机构账号.id !== 排除账号编号)) {
    throw new 业务错误(409, 'TENANT_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
      mobile: '该手机号已被其他账号使用',
    });
  }
}

function 校验机构管理员创建输入(请求体) {
  const 输入 = 请求体 && typeof 请求体 === 'object' && !Array.isArray(请求体) ? 请求体 : {};
  const mobile = String(输入.mobile ?? '').trim();
  const 字段错误 = {};

  if (!mobile) 字段错误.mobile = '请填写管理员手机号';
  else if (!/^1[3-9]\d{9}$/.test(mobile)) {
    字段错误.mobile = '请输入正确的 11 位手机号';
  }

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查管理员手机号', 字段错误);
  }
  return { mobile };
}

function 校验平台账号更新输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交需要修改的账号信息');
  }
  const 输入字段 = {};
  const 字段错误 = {};

  if (Object.hasOwn(请求体, 'mobile')) {
    输入字段.mobile = String(请求体.mobile ?? '').trim();
    if (!输入字段.mobile) 字段错误.mobile = '请填写手机号';
    else if (!/^1[3-9]\d{9}$/.test(输入字段.mobile)) {
      字段错误.mobile = '请输入正确的 11 位手机号';
    }
  }
  if (Object.hasOwn(请求体, 'role')) {
    输入字段.role = String(请求体.role ?? '').trim();
    if (!允许的平台角色.includes(输入字段.role)) 字段错误.role = '请选择有效的平台角色';
  }
  if (Object.hasOwn(请求体, 'status')) {
    输入字段.status = String(请求体.status ?? '').trim();
    if (!允许的账号状态.includes(输入字段.status)) {
      字段错误.status = '账号状态只能是启用或停用';
    }
  }
  if (!Object.keys(输入字段).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少修改一项账号信息');
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查表单中的必填项和格式', 字段错误);
  }
  return 输入字段;
}

function 写入平台账号审计(request, action, 目标, details) {
  存储.写入审计记录({
    actorUserId: request.当前用户.id,
    actorAccount: request.当前用户.mobile || request.当前用户.username,
    actorRole: request.当前用户.role,
    action,
    targetType: 'platform_user',
    targetId: 目标.id,
    targetAccount: 目标.mobile || 目标.username,
    details,
  });
}

const 患者排序方式 = new Set([
  'boundAt_desc',
  'name_asc',
  'name_desc',
  'recentScore_desc',
  'recentScore_asc',
]);
const 中文患者排序器 = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

function 校验患者列表查询(查询 = {}) {
  const 字段错误 = {};
  const 名称 = String(查询.name ?? '').trim();
  const 手机号 = String(查询.mobile ?? '').trim();
  const mac = String(查询.mac ?? '').trim();
  const 设备关联 = String(查询.deviceLinked ?? 'all').trim() || 'all';
  const 连接状态 = String(查询.onlineStatus ?? 'all').trim() || 'all';
  const 排序 = String(查询.sort ?? 'boundAt_desc').trim() || 'boundAt_desc';
  let presetTagId = null;
  if (查询.presetTagId !== undefined && 查询.presetTagId !== '') {
    presetTagId = Number(查询.presetTagId);
    if (!Number.isInteger(presetTagId) || presetTagId <= 0) {
      字段错误.presetTagId = '预设标签筛选条件不正确';
      presetTagId = null;
    }
  }

  if (!['all', 'linked', 'unlinked'].includes(设备关联)) {
    字段错误.deviceLinked = '设备关联筛选只能为全部、已关联或未关联';
  }
  if (!['all', 'online', 'offline', 'unknown'].includes(连接状态)) {
    字段错误.onlineStatus = '连接状态筛选只能为全部、在线、离线或未知';
  }
  if (!患者排序方式.has(排序)) 字段错误.sort = '患者排序方式不正确';

  let page = 1;
  if (查询.page !== undefined && 查询.page !== '') {
    page = Number(查询.page);
    if (!Number.isInteger(page) || page < 1) 字段错误.page = '页码必须为正整数';
  }
  let pageSize = 10;
  if (查询.pageSize !== undefined && 查询.pageSize !== '') {
    pageSize = Number(查询.pageSize);
    if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
      字段错误.pageSize = '每页数量必须为 1～100 的整数';
    }
  }

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '患者筛选条件不正确', 字段错误);
  }
  return {
    name: 名称,
    mobile: 手机号,
    mac,
    deviceLinked: 设备关联,
    onlineStatus: 连接状态,
    sort: 排序,
    presetTagId,
    page,
    pageSize,
  };
}

function 比较绑定时间降序(左, 右) {
  const 左绑定 = 左.boundAt ? Date.parse(左.boundAt) : Number.NaN;
  const 右绑定 = 右.boundAt ? Date.parse(右.boundAt) : Number.NaN;
  const 左有效 = Number.isFinite(左绑定);
  const 右有效 = Number.isFinite(右绑定);
  if (左有效 !== 右有效) return 左有效 ? -1 : 1;
  if (左有效 && 右有效 && 左绑定 !== 右绑定) return 右绑定 - 左绑定;
  const 左创建 = Date.parse(左.createdAt);
  const 右创建 = Date.parse(右.createdAt);
  if (Number.isFinite(左创建) && Number.isFinite(右创建) && 左创建 !== 右创建) {
    return 右创建 - 左创建;
  }
  return 右.id - 左.id;
}

function 比较机构患者(左, 右, 排序) {
  if (排序 === 'name_asc' || 排序 === 'name_desc') {
    const 左名称 = 左.name.trim();
    const 右名称 = 右.name.trim();
    if (!左名称 !== !右名称) return 左名称 ? -1 : 1;
    if (左名称 && 右名称) {
      const 结果 = 中文患者排序器.compare(左名称, 右名称);
      if (结果 !== 0) return 排序 === 'name_asc' ? 结果 : -结果;
    }
    return 比较绑定时间降序(左, 右);
  }
  if (排序 === 'recentScore_desc' || 排序 === 'recentScore_asc') {
    const 左评分 = 左.recentScore;
    const 右评分 = 右.recentScore;
    if (左评分 === null && 右评分 === null) return 比较绑定时间降序(左, 右);
    if (左评分 === null || 右评分 === null) return 左评分 === null ? 1 : -1;
    if (左评分 !== 右评分) {
      return 排序 === 'recentScore_desc' ? 右评分 - 左评分 : 左评分 - 右评分;
    }
  }
  return 比较绑定时间降序(左, 右);
}

function 校验患者编辑输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交需要修改的患者信息');
  }
  const 输入 = {};
  const 字段错误 = {};
  const 允许字段 = new Set(['name', 'remark']);
  for (const 字段 of Object.keys(请求体)) {
    if (!允许字段.has(字段)) 字段错误[字段] = '该患者字段不允许修改';
  }
  if (Object.hasOwn(请求体, 'name')) {
    if (typeof 请求体.name !== 'string') 字段错误.name = '患者姓名必须为文本';
    else 输入.name = 请求体.name.trim();
  }
  if (Object.hasOwn(请求体, 'remark')) {
    if (typeof 请求体.remark !== 'string') 字段错误.remark = '备注必须为文本';
    else 输入.remark = 请求体.remark.trim();
  }
  if (!Object.keys(字段错误).length && !Object.keys(输入).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少修改患者姓名或备注');
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查患者档案内容', 字段错误);
  }
  return 输入;
}
async function 获取机构患者分页(机构编号, 查询 = {}) {
  const 筛选 = 校验患者列表查询(查询);
  const 当日 = 查询.reportOnly === '1' ? 转换上海日期(new Date().toISOString()) : null;
  if (筛选.presetTagId !== null) {
    const 筛选标签 = 存储.查询机构预设标签(机构编号, 筛选.presetTagId);
    if (!筛选标签 || !筛选标签.enabled) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '患者筛选条件不正确', {
        presetTagId: '请选择本机构启用的预设标签',
      });
    }
  }
  const 标签视图 = 构建机构患者标签视图(机构编号);
  const 标签选项 = 获取机构患者标签选项(机构编号);
  const [契约, 日报契约] = await Promise.all([
    读取外部绑定契约({
      来源: 外部绑定来源,
      默认文件: 默认外部绑定文件,
    }),
    读取日报契约({
      来源: 日报来源,
      默认文件: 默认日报文件,
    }),
  ]);
  const 名称关键词 = 筛选.name.toLowerCase();
  const 手机号关键词 = 筛选.mobile.toLowerCase();
  const mac关键词 = 筛选.mac.toLowerCase();
  const 已转换列表 = 存储
    .机构患者列表(机构编号)
    .map((记录) =>
      附加患者日报状态(转换为机构患者(记录, 契约, 标签视图(记录.id)), 日报契约, 当日),
    )
    .filter((患者) => {
      if (当日 && !患者.reportAvailable) return false;
      if (名称关键词 && !患者.name.toLowerCase().includes(名称关键词)) return false;
      if (手机号关键词 && !(患者.mobile ?? '').toLowerCase().includes(手机号关键词)) return false;
      if (mac关键词 && !(患者.deviceMac ?? '').toLowerCase().includes(mac关键词)) return false;
      if (筛选.deviceLinked === 'linked' && !患者.deviceLinked) return false;
      if (筛选.deviceLinked === 'unlinked' && 患者.deviceLinked) return false;
      if (
        筛选.onlineStatus !== 'all' &&
        (!患者.deviceLinked || 患者.onlineStatus !== 筛选.onlineStatus)
      ) {
        return false;
      }
      if (
        筛选.presetTagId !== null &&
        !患者.presetTags.some((标签) => 标签.id === 筛选.presetTagId)
      ) {
        return false;
      }
      return true;
    });

  const 排序后 = [...已转换列表].sort((左, 右) => 比较机构患者(左, 右, 筛选.sort));
  const 总数 = 排序后.length;
  const 关联数量 = 排序后.filter((患者) => 患者.deviceLinked).length;
  const 起始位置 = (筛选.page - 1) * 筛选.pageSize;
  return {
    items: 排序后.slice(起始位置, 起始位置 + 筛选.pageSize),
    summary: {
      total: 总数,
      linked: 关联数量,
      unlinked: 总数 - 关联数量,
    },
    tagOptions: 标签选项,
    page: 筛选.page,
    pageSize: 筛选.pageSize,
    totalPages: Math.max(1, Math.ceil(总数 / 筛选.pageSize)),
    degraded: 契约.status !== 'ok' || 日报契约.status !== 'ok',
    externalData: 转换外部数据状态(契约),
    reportData: 转换外部数据状态(日报契约),
  };
}
const 允许的标签色系 = new Set(['green', 'red']);

function 校验异常规则开关输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交异常规则开关信息');
  }
  const 字段错误 = {};
  for (const 字段 of Object.keys(请求体)) {
    if (字段 !== 'enabled') 字段错误[字段] = '异常规则只允许修改开关状态，不能修改阈值或其他字段';
  }
  if (!Object.hasOwn(请求体, 'enabled')) {
    字段错误.enabled = '请选择开启或关闭规则';
  } else if (typeof 请求体.enabled !== 'boolean') {
    字段错误.enabled = '规则开关必须为布尔值';
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查异常规则开关信息', 字段错误);
  }
  return { enabled: 请求体.enabled };
}

function 校验患者标签输入(请求体) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交患者标签信息');
  }
  const 字段错误 = {};
  const 允许字段 = new Set(['presetTagIds', 'customTags']);
  for (const 字段 of Object.keys(请求体)) {
    if (!允许字段.has(字段)) 字段错误[字段] = '不支持修改该患者标签字段';
  }

  let presetTagIds = [];
  if (!Array.isArray(请求体.presetTagIds)) {
    字段错误.presetTagIds = '预设标签编号必须为数组';
  } else {
    const 已见编号 = new Set();
    for (const 原始编号 of 请求体.presetTagIds) {
      const 编号 = Number(原始编号);
      if (!Number.isInteger(编号) || 编号 <= 0) {
        字段错误.presetTagIds = '预设标签编号必须为正整数';
        break;
      }
      if (已见编号.has(编号)) {
        字段错误.presetTagIds = '预设标签不能重复选择';
        break;
      }
      已见编号.add(编号);
      presetTagIds.push(编号);
    }
  }

  let customTags = [];
  if (!Array.isArray(请求体.customTags)) {
    字段错误.customTags = '自定义标签必须为数组';
  } else {
    const 已见名称 = new Set();
    for (const 原始名称 of 请求体.customTags) {
      if (typeof 原始名称 !== 'string') {
        字段错误.customTags = '自定义标签必须为文本';
        break;
      }
      const 名称 = 原始名称.trim();
      if (!名称) {
        字段错误.customTags = '自定义标签不能为空';
        break;
      }
      if (名称.length > 24) {
        字段错误.customTags = '自定义标签不能超过 24 个字符';
        break;
      }
      const 比较键 = 名称.toLocaleLowerCase();
      if (已见名称.has(比较键)) {
        字段错误.customTags = '同一患者的自定义标签不能重复';
        break;
      }
      已见名称.add(比较键);
      customTags.push(名称);
    }
  }

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查患者标签信息', 字段错误);
  }
  return { presetTagIds, customTags };
}

function 校验预设标签输入(请求体, 是否更新 = false) {
  if (!请求体 || typeof 请求体 !== 'object' || Array.isArray(请求体)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请提交标签信息');
  }
  const 输入 = {};
  const 字段错误 = {};
  const 允许字段 = new Set(['name', 'color', 'sortOrder', 'enabled']);
  for (const 字段 of Object.keys(请求体)) {
    if (!允许字段.has(字段)) 字段错误[字段] = '不支持修改该标签字段';
  }

  if (Object.hasOwn(请求体, 'name')) {
    if (typeof 请求体.name !== 'string') 字段错误.name = '标签名称必须为文本';
    else {
      const 名称 = 请求体.name.trim();
      if (!名称) 字段错误.name = '请填写标签名称';
      else if (名称.length > 24) 字段错误.name = '标签名称不能超过 24 个字符';
      else 输入.name = 名称;
    }
  } else if (!是否更新) {
    字段错误.name = '请填写标签名称';
  }

  if (Object.hasOwn(请求体, 'color')) {
    const 色系 = String(请求体.color ?? '').trim();
    if (!允许的标签色系.has(色系)) 字段错误.color = '标签色系只能为 green 或 red';
    else 输入.color = 色系;
  } else if (!是否更新) {
    字段错误.color = '请选择标签色系';
  }

  if (Object.hasOwn(请求体, 'sortOrder')) {
    const 排序 = Number(请求体.sortOrder);
    if (!Number.isInteger(排序) || 排序 < 0 || 排序 > 9999) {
      字段错误.sortOrder = '排序必须为 0～9999 的整数';
    } else {
      输入.sortOrder = 排序;
    }
  } else if (!是否更新) {
    输入.sortOrder = 0;
  }

  if (Object.hasOwn(请求体, 'enabled')) {
    if (typeof 请求体.enabled !== 'boolean') 字段错误.enabled = '状态必须为布尔值';
    else 输入.enabled = 请求体.enabled;
  } else if (!是否更新) {
    输入.enabled = true;
  }

  if (是否更新 && !Object.keys(字段错误).length && !Object.keys(输入).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请至少修改一项标签信息');
  }
  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查标签信息', 字段错误);
  }
  return 输入;
}

function 是标签名称重复错误(错误) {
  const 消息 = String(错误?.message ?? '');
  return (
    消息.includes('UNIQUE constraint failed') &&
    (消息.includes('tenant_preset_tags') || 消息.includes('platform_preset_tag_templates'))
  );
}

function 写入预设标签并处理唯一冲突(操作) {
  try {
    return 操作();
  } catch (错误) {
    if (是标签名称重复错误(错误)) {
      throw new 业务错误(409, 'PRESET_TAG_NAME_DUPLICATE', '同一范围内标签名称不能重复', {
        name: '该标签名称已存在',
      });
    }
    throw 错误;
  }
}
app.get('/api/health', async () => ({ status: 'ok' }));

app.post('/api/auth/login', async (request, reply) => {
  const { username, password } = request.body ?? {};
  if (typeof username !== 'string' || typeof password !== 'string' || !username.trim() || !password) {
    return reply.code(400).send({ code: 'VALIDATION_ERROR', message: '请输入账号和密码' });
  }

  const 登录账号 = username.trim();
  const 平台用户 = 存储.查询用户(登录账号);
  if (平台用户) {
    if (平台用户.status !== 'enabled' || !校验密码(password, 平台用户.password_hash)) {
      return reply.code(401).send({ code: 'INVALID_CREDENTIALS', message: '账号或密码不正确' });
    }
    const 会话 = 存储.创建会话(平台用户.id);
    设置会话Cookie(reply, 会话);
    return { user: 转换为当前用户(平台用户) };
  }

  const 机构用户 = 存储.按手机号查询机构用户(登录账号);
  if (!机构用户 || !校验密码(password, 机构用户.password_hash)) {
    return reply.code(401).send({ code: 'INVALID_CREDENTIALS', message: '账号或密码不正确' });
  }
  if (机构用户.tenant_status !== 'enabled') {
    return reply
      .code(403)
      .send({ code: 'TENANT_DISABLED', message: '所属机构已停用，暂时无法登录' });
  }
  if (机构用户.status !== 'enabled' || 机构用户.platform_disabled === 1) {
    return reply
      .code(403)
      .send({ code: 'TENANT_ACCOUNT_DISABLED', message: '该账号已停用，暂时无法登录' });
  }

  const 会话 = 存储.创建机构用户会话(机构用户.id);
  设置会话Cookie(reply, 会话);
  return { user: 转换为机构当前用户(机构用户) };
});

app.get('/api/auth/me', { preHandler: 要求已登录 }, async (request) => ({
  user: request.当前用户,
}));

app.post('/api/auth/logout', { preHandler: 要求已登录 }, async (request, reply) => {
  const 会话令牌 = request.cookies.tcm_session;
  if (['super_admin', 'platform_operator'].includes(request.当前用户.role)) {
    存储.清除会话(会话令牌);
  } else {
    存储.清除机构用户会话(会话令牌);
  }
  reply.clearCookie('tcm_session', { path: '/' });
  return { ok: true };
});

app.post('/api/auth/change-password', { preHandler: 要求已登录 }, async (request, reply) => {
  const 是平台账号 = ['super_admin', 'platform_operator'].includes(request.当前用户.role);
  const 是机构账号 = ['tenant_admin', 'tenant_viewer'].includes(request.当前用户.role);
  if (!是平台账号 && !是机构账号) {
    return reply.code(403).send({ code: 'FORBIDDEN', message: '没有该操作权限' });
  }
  const { currentPassword, newPassword } = request.body ?? {};
  const 字段错误 = {};

  if (typeof currentPassword !== 'string' || !currentPassword) {
    字段错误.currentPassword = '请输入原密码';
  }
  if (typeof newPassword !== 'string' || !newPassword) {
    字段错误.newPassword = '请输入新密码';
  } else if (newPassword.length < 6 || newPassword.length > 64) {
    字段错误.newPassword = '新密码长度必须为 6～64 位';
  }

  if (Object.keys(字段错误).length) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '请检查密码填写', 字段错误);
  }

  const 账号 = 是平台账号
    ? 存储.查询平台账号密码(request.当前用户.id)
    : 存储.查询机构账号密码(request.当前用户.id);
  if (!账号 || !校验密码(currentPassword, 账号.password_hash)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '原密码不正确', {
      currentPassword: '原密码不正确',
    });
  }
  if (newPassword === currentPassword) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '新密码不能与原密码相同', {
      newPassword: '新密码不能与原密码相同',
    });
  }

  if (是平台账号) {
    const 首次改密 = Boolean(账号.must_change_password);
    存储.修改密码并清除会话(账号.id, newPassword);
    存储.写入审计记录({
      actorUserId: 账号.id,
      actorAccount: 账号.mobile || 账号.username,
      actorRole: 账号.role,
      action: 'platform_account.password_changed',
      targetType: 'platform_user',
      targetId: 账号.id,
      targetAccount: 账号.mobile || 账号.username,
      details: { firstLogin: 首次改密 },
    });
  } else {
    存储.修改机构密码并清除会话(账号.id, newPassword);
  }
  reply.clearCookie('tcm_session', { path: '/' });
  return { ok: true };
});

function 偏移上海日期(日期文本, 偏移天数) {
  const [年, 月, 日] = String(日期文本).split('-').map(Number);
  const 日期 = new Date(Date.UTC(年, 月 - 1, 日 + 偏移天数));
  return 日期.toISOString().slice(0, 10);
}

function 比较异常发生时间降序(左, 右) {
  const 左时间 = Date.parse(左.occurTime);
  const 右时间 = Date.parse(右.occurTime);
  const 左有效 = Number.isFinite(左时间);
  const 右有效 = Number.isFinite(右时间);
  if (左有效 && 右有效 && 左时间 !== 右时间) return 右时间 - 左时间;
  if (左有效 !== 右有效) return 左有效 ? -1 : 1;
  return 右.id - 左.id;
}

function 比较设备最后在线时间降序(左, 右) {
  const 左时间 = 左.lastOnlineAt ? Date.parse(左.lastOnlineAt) : Number.NaN;
  const 右时间 = 右.lastOnlineAt ? Date.parse(右.lastOnlineAt) : Number.NaN;
  const 左有效 = Number.isFinite(左时间);
  const 右有效 = Number.isFinite(右时间);
  if (左有效 && 右有效 && 左时间 !== 右时间) return 右时间 - 左时间;
  if (左有效 !== 右有效) return 左有效 ? -1 : 1;
  return 右.id - 左.id;
}

async function 构建机构工作台概览(机构编号) {
  const 监测日期 = 转换上海日期(new Date().toISOString());
  const [设备同步结果, 日报契约] = await Promise.all([
    读取并同步机构设备(机构编号),
    读取日报契约({
      来源: 日报来源,
      默认文件: 默认日报文件,
    }),
  ]);
  const 绑定契约 = 设备同步结果.契约;
  const 设备列表 = 设备同步结果.记录列表.map((记录) => 转换为机构设备(记录, 绑定契约));
  const 在线设备数 = 设备列表.filter((设备) => 设备.onlineStatus === 'online').length;
  const 今日睡眠报告数 =
    日报契约.status === 'ok'
      ? 存储.机构患者列表(机构编号).filter((记录) =>
          附加患者日报状态(转换为机构患者(记录), 日报契约, 监测日期).reportAvailable,
        ).length
      : 0;
  const 全部异常 = 存储
    .机构异常事件列表(机构编号)
    .map(转换为机构异常事件);
  const 未读异常 = 全部异常.filter((事件) => !事件.isRead);
  const 最新未读异常 = [...未读异常].sort(比较异常发生时间降序).slice(0, 5);
  const 最新设备 = [...设备列表].sort(比较设备最后在线时间降序).slice(0, 5);
  const 趋势日期 = Array.from({ length: 7 }, (_, 索引) => 偏移上海日期(监测日期, 索引 - 6));
  const 日期计数 = new Map();
  for (const 事件 of 全部异常) {
    日期计数.set(事件.evalDate, (日期计数.get(事件.evalDate) ?? 0) + 1);
  }
  return {
    monitoringDate: 监测日期,
    summary: {
      deviceTotal: 设备列表.length,
      onlineDevices: 在线设备数,
      todaySleepReports: 今日睡眠报告数,
      unreadAbnormalEvents: 未读异常.length,
    },
    latestUnreadEvents: 最新未读异常,
    latestDevices: 最新设备,
    trend: 趋势日期.map((日期) => ({ date: 日期, count: 日期计数.get(日期) ?? 0 })),
    degraded: 绑定契约.status !== 'ok' || 日报契约.status !== 'ok',
    externalData: 转换外部数据状态(绑定契约),
    reportData: 转换外部数据状态(日报契约),
  };
}

app.get('/api/tenant/workspace', { preHandler: 要求角色('tenant_admin', 'tenant_viewer') }, async (request, reply) => {
  const 机构 = 存储.查询机构(request.当前用户.tenantId);
  if (!机构) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  return {
    tenant: 转换为机构返回值(机构),
    disclaimer: '监测数据仅供参考，不作为临床诊断依据',
  };
});

function 计算在线率(在线设备数, 设备总数) {
  if (设备总数 <= 0) return null;
  return Math.round((在线设备数 / 设备总数) * 1000) / 10;
}

function 比较平台Top机构(左, 右) {
  if (左.onlineDevices !== 右.onlineDevices) return 右.onlineDevices - 左.onlineDevices;
  if (左.boundPatients !== 右.boundPatients) return 右.boundPatients - 左.boundPatients;
  const 左注册时间 = Date.parse(左.createdAt);
  const 右注册时间 = Date.parse(右.createdAt);
  if (Number.isFinite(左注册时间) && Number.isFinite(右注册时间) && 左注册时间 !== 右注册时间) {
    return 右注册时间 - 左注册时间;
  }
  return 右.tenantId - 左.tenantId;
}

async function 构建平台工作台概览() {
  const 机构列表 = 存储.机构列表();
  const 绑定契约 = await 读取外部绑定契约({
    来源: 外部绑定来源,
    默认文件: 默认外部绑定文件,
  });
  const 监测日期 = 转换上海日期(new Date().toISOString());
  const 机构统计列表 = [];
  const 全部异常 = [];
  let 平台设备总数 = 0;
  let 平台在线设备数 = 0;
  let 有效在监患者数 = 0;
  let 平台未读异常数 = 0;

  for (const 机构 of 机构列表) {
    const 设备记录 = 同步机构设备(机构.id, 绑定契约);
    const 设备列表 = 设备记录.map((记录) => 转换为机构设备(记录, 绑定契约));
    const 在线设备数 = 设备列表.filter((设备) => 设备.onlineStatus === 'online').length;
    const 绑定患者数 = new Set(
      设备记录
        .filter((记录) => 记录.patient_id != null && !记录.patient_is_placeholder)
        .map((记录) => Number(记录.patient_id)),
    ).size;
    const 机构异常 = 存储.机构异常事件列表(机构.id).map(转换为机构异常事件);
    const 未读异常数 = 机构异常.filter((事件) => !事件.isRead).length;
    平台设备总数 += 设备列表.length;
    平台在线设备数 += 在线设备数;
    有效在监患者数 += 绑定患者数;
    平台未读异常数 += 未读异常数;
    全部异常.push(...机构异常);
    机构统计列表.push({
      tenantId: 机构.id,
      fullName: 机构.full_name,
      shortName: 机构.short_name,
      status: 机构.status,
      createdAt: 机构.created_at,
      deviceTotal: 设备列表.length,
      onlineDevices: 在线设备数,
      onlineRate: 计算在线率(在线设备数, 设备列表.length),
      boundPatients: 绑定患者数,
      unreadAbnormalEvents: 未读异常数,
    });
  }

  const 趋势日期 = Array.from({ length: 7 }, (_, 索引) => 偏移上海日期(监测日期, 索引 - 6));
  const 日期计数 = new Map();
  for (const 事件 of 全部异常) {
    日期计数.set(事件.evalDate, (日期计数.get(事件.evalDate) ?? 0) + 1);
  }
  return {
    summary: {
      institutions: 机构列表.length,
      deviceTotal: 平台设备总数,
      onlineDevices: 平台在线设备数,
      onlineRate: 计算在线率(平台在线设备数, 平台设备总数),
      effectiveMonitoringPatients: 有效在监患者数,
      unreadAbnormalEvents: 平台未读异常数,
    },
    topTenants: [...机构统计列表].sort(比较平台Top机构).slice(0, 10),
    trend: 趋势日期.map((日期) => ({ date: 日期, count: 日期计数.get(日期) ?? 0 })),
    degraded: 绑定契约.status !== 'ok',
    externalData: 转换外部数据状态(绑定契约),
  };
}

app.get(
  '/api/platform/workbench/overview',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async () => await 构建平台工作台概览(),
);

app.get(
  '/api/tenant/workbench/overview',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request, reply) => {
    const 机构 = 存储.查询机构(request.当前用户.tenantId);
    if (!机构) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    return await 构建机构工作台概览(request.当前用户.tenantId);
  },
);

app.get(
  '/api/tenant/devices',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request) => {
    const { 契约, 记录列表 } = await 读取并同步机构设备(request.当前用户.tenantId);
    return {
      items: 记录列表.map((记录) => 转换为机构设备(记录, 契约)),
      degraded: 契约.status !== 'ok',
      externalData: 转换外部数据状态(契约),
    };
  },
);

app.delete(
  '/api/tenant/devices/:id',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    if (!Number.isInteger(编号) || 编号 <= 0) {
      return reply.code(404).send({ code: 'TENANT_DEVICE_NOT_FOUND', message: '机构设备不存在' });
    }
    const 删除结果 = 存储.删除机构设备(request.当前用户.tenantId, 编号);
    if (!删除结果) {
      return reply.code(404).send({ code: 'TENANT_DEVICE_NOT_FOUND', message: '机构设备不存在' });
    }
    return 删除结果;
  },
);

function 拒绝患者手机号写入(reply) {
  return reply.code(403).send({
    code: 'PATIENT_MOBILE_READONLY',
    message: '患者手机号由设备侧绑定同步，机构端只读，不能修改、清空或补录',
  });
}

app.get(
  '/api/tenant/patients',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request) => await 获取机构患者分页(request.当前用户.tenantId, request.query),
);

app.get(
  '/api/tenant/patients/:id/report',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 患者 =
      Number.isInteger(编号) && 编号 > 0
        ? 存储.查询机构患者(request.当前用户.tenantId, 编号)
        : null;
    if (!患者) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const 绑定日期 = 转换上海日期(患者.bound_at);
    const 具备读取条件 =
      患者.linked_tenant_device_id != null &&
      !患者.is_placeholder &&
      Boolean(患者.mobile) &&
      Boolean(患者.linked_device_mac) &&
      Boolean(绑定日期);
    if (!具备读取条件) {
      return reply.code(409).send({
        code: 'PATIENT_REPORT_UNAVAILABLE',
        message: '患者已解绑或未绑定设备，无法查看睡眠报告',
        available: false,
      });
    }

    const 日报契约 = await 读取日报契约({
      来源: 日报来源,
      默认文件: 默认日报文件,
    });
    const 日报状态 = 转换外部数据状态(日报契约);
    if (日报契约.status !== 'ok') {
      return reply.code(503).send({
        code: 'REPORT_EXTERNAL_UNAVAILABLE',
        message: 日报契约.message,
        available: false,
        reportData: 日报状态,
      });
    }

    const 原始周月参数 = request.query?.period;
    const 原始日期参数 = request.query?.date;
    if (原始周月参数 !== undefined || 原始日期参数 !== undefined) {
      const period = String(原始周月参数 ?? 'day').trim() || 'day';
      if (!['day', 'week', 'month'].includes(period)) {
        return reply.code(400).send({
          code: 'REPORT_PERIOD_INVALID',
          message: '报告周期必须为 day、week 或 month',
        });
      }
      const 指定日期 = String(原始日期参数 ?? '').trim();
      const 解析日期 = 指定日期 ? 解析自然日(指定日期) : null;
      if (指定日期 && !解析日期) {
        return reply.code(400).send({
          code: 'REPORT_DATE_INVALID',
          message: '报告日期格式必须为有效的 YYYY-MM-DD',
        });
      }
      const 可读报告 = (日报契约.reportsByMac.get(患者.linked_device_mac) ?? [])
        .filter((日报) => 日报.date >= 绑定日期)
        .sort((左, 右) => 右.date.localeCompare(左.date) || 右.id - 左.id);
      const anchorDate = 解析日期 || 可读报告[0]?.date || 转换上海日期(new Date().toISOString());
      const { start, end } = 计算周期区间(period, anchorDate);
      const 报告列表 = [...可读报告]
        .filter((日报) => 日报.date >= start && 日报.date <= end)
        .sort((左, 右) => 左.date.localeCompare(右.date) || 左.id - 右.id);
      const 周期汇总 = period === 'day' ? null : 构建周期汇总(报告列表);
      if (!报告列表.length) {
        return {
          patientId: 编号,
          available: false,
          reason: 'NO_REPORT',
          message: period === 'day' ? '该日暂无睡眠记录' : '该周期暂无睡眠记录',
          period,
          anchorDate,
          rangeStart: start,
          rangeEnd: end,
          reports: [],
          summary: null,
          reportData: 日报状态,
        };
      }
      return {
        patientId: 编号,
        available: true,
        reason: null,
        message: null,
        period,
        anchorDate,
        rangeStart: start,
        rangeEnd: end,
        reports: 报告列表,
        summary: 周期汇总,
        reportData: 日报状态,
      };
    }

    const 最新日报 = 选择绑定后最新日报(
      日报契约.reportsByMac.get(患者.linked_device_mac),
      绑定日期,
    );
    if (!最新日报) {
      return {
        patientId: 编号,
        available: false,
        reason: 'NO_REPORT',
        message: '暂无日报',
        report: null,
        reportData: 日报状态,
      };
    }
    return {
      patientId: 编号,
      available: true,
      reason: null,
      message: null,
      report: {
        id: 最新日报.id,
        date: 最新日报.date,
        score: 最新日报.score,
      },
      reportData: 日报状态,
    };
  },
);

app.get(
  '/api/tenant/patients/:id',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 患者 =
      Number.isInteger(编号) && 编号 > 0
        ? 存储.查询机构患者(request.当前用户.tenantId, 编号)
        : null;
    if (!患者) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const [外部契约, 日报契约] = await Promise.all([
      读取外部绑定契约({ 来源: 外部绑定来源, 默认文件: 默认外部绑定文件 }),
      读取日报契约({ 来源: 日报来源, 默认文件: 默认日报文件 }),
    ]);
    const 标签视图 = 构建机构患者标签视图(request.当前用户.tenantId)(编号);
    const 患者数据 = 附加患者日报状态(
      转换为机构患者(患者, 外部契约, 标签视图),
      日报契约,
    );
    return { item: 患者数据 };
  },
);

app.get(
  '/api/tenant/abnormal-events',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request) => 获取机构异常事件分页(request.当前用户.tenantId, request.query),
);

app.get(
  '/api/tenant/abnormal-events/:id',
  { preHandler: 要求角色('tenant_admin', 'tenant_viewer') },
  async (request, reply) => {
    const 编号 = 校验异常事件编号(request.params.id);
    const 事件 = 存储.查询机构异常事件(request.当前用户.tenantId, 编号);
    if (!事件) {
      return reply.code(404).send({
        code: 'ABNORMAL_EVENT_NOT_FOUND',
        message: '异常事件不存在',
      });
    }
    return { item: 转换为机构异常事件(事件) };
  },
);

app.post(
  '/api/tenant/abnormal-events/read-all',
  { preHandler: 要求角色('tenant_admin') },
  async (request) => {
    if (request.body?.confirmed !== true) {
      throw new 业务错误(400, 'CONFIRMATION_REQUIRED', '全部标为已读需要二次确认', {
        confirmed: '请确认将全部未读异常事件标为已读',
      });
    }
    const 阅读人 = 当前阅读人(request);
    const 结果 = 存储.全部标记机构异常事件已读(request.当前用户.tenantId, 阅读人);
    写入异常事件审计(request, 'tenant_admin.abnormal_event.read_all', null, {
      eventIds: 结果.processedIds,
      markedCount: 结果.markedCount,
    });
    return 结果;
  },
);

app.post(
  '/api/tenant/abnormal-events/read',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号列表 = 校验异常事件编号列表(request.body);
    const 原事件列表 = 编号列表.map((编号) =>
      存储.查询机构异常事件(request.当前用户.tenantId, 编号),
    );
    if (原事件列表.some((事件) => !事件)) {
      return reply.code(404).send({
        code: 'ABNORMAL_EVENT_NOT_FOUND',
        message: '部分异常事件不存在',
      });
    }
    const 结果 = 存储.标记机构异常事件已读(
      request.当前用户.tenantId,
      编号列表,
      当前阅读人(request),
    );
    写入异常事件审计(request, 'tenant_admin.abnormal_event.batch_read', null, {
      eventIds: 编号列表,
      markedCount: 结果.markedCount,
    });
    return 结果;
  },
);

app.post(
  '/api/tenant/abnormal-events/:id/read',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = 校验异常事件编号(request.params.id);
    const 原事件 = 存储.查询机构异常事件(request.当前用户.tenantId, 编号);
    if (!原事件) {
      return reply.code(404).send({
        code: 'ABNORMAL_EVENT_NOT_FOUND',
        message: '异常事件不存在',
      });
    }
    const 结果 = 存储.标记机构异常事件已读(
      request.当前用户.tenantId,
      [编号],
      当前阅读人(request),
    );
    const 更新后 = 存储.查询机构异常事件(request.当前用户.tenantId, 编号);
    写入异常事件审计(request, 'tenant_admin.abnormal_event.read', 更新后, {
      eventId: 编号,
      ruleCode: 更新后.rule_code,
      markedCount: 结果.markedCount,
    });
    return {
      item: 转换为机构异常事件(更新后),
      markedCount: 结果.markedCount,
    };
  },
);

app.patch(
  '/api/tenant/abnormal-events/:id/remark',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = 校验异常事件编号(request.params.id);
    const 原事件 = 存储.查询机构异常事件(request.当前用户.tenantId, 编号);
    if (!原事件) {
      return reply.code(404).send({
        code: 'ABNORMAL_EVENT_NOT_FOUND',
        message: '异常事件不存在',
      });
    }
    const 备注 = 校验异常事件备注输入(request.body);
    const 更新后 = 存储.更新机构异常事件备注(
      request.当前用户.tenantId,
      编号,
      备注,
      当前阅读人(request),
    );
    if (!更新后) {
      return reply.code(404).send({
        code: 'ABNORMAL_EVENT_NOT_FOUND',
        message: '异常事件不存在',
      });
    }
    写入异常事件审计(request, 'tenant_admin.abnormal_event.remark_updated', 更新后, {
      eventId: 编号,
      ruleCode: 更新后.rule_code,
      before: 原事件.remark ?? '',
      after: 备注,
    });
    return { item: 转换为机构异常事件(更新后) };
  },
);

app.post(
  '/api/tenant/patients',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => 拒绝患者手机号写入(reply),
);

app.patch(
  '/api/tenant/patients/:id/mobile',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 患者 = Number.isInteger(编号) && 编号 > 0 ? 存储.查询患者(编号) : null;
    if (!患者 || 患者.tenant_id !== request.当前用户.tenantId) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    return 拒绝患者手机号写入(reply);
  },
);

app.patch(
  '/api/tenant/patients/:id',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 原患者 =
      Number.isInteger(编号) && 编号 > 0
        ? 存储.查询机构患者(request.当前用户.tenantId, 编号)
        : null;
    if (!原患者) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    if (request.body && typeof request.body === 'object' && Object.hasOwn(request.body, 'mobile')) {
      return 拒绝患者手机号写入(reply);
    }
    const 输入 = 校验患者编辑输入(request.body);
    const 更新后 = 存储.更新机构患者(request.当前用户.tenantId, 编号, 输入);
    if (!更新后) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const 变更字段 = Object.keys(输入);
    存储.写入审计记录({
      actorUserId: null,
      actorAccount: request.当前用户.mobile || request.当前用户.username,
      actorRole: request.当前用户.role,
      action: 'tenant_admin.patient.updated',
      targetType: 'patient',
      targetId: 编号,
      targetAccount: 原患者.mobile ?? null,
      details: {
        changedFields: 变更字段,
        before: Object.fromEntries(变更字段.map((字段) => [字段, 原患者[字段]])),
        after: 输入,
      },
    });
    const 契约 = await 读取外部绑定契约({
      来源: 外部绑定来源,
      默认文件: 默认外部绑定文件,
    });
    const 标签视图 = 构建机构患者标签视图(request.当前用户.tenantId);
    return { item: 转换为机构患者(更新后, 契约, 标签视图(编号)) };
  },
);

app.put(
  '/api/tenant/patients/:id/tags',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 原患者 =
      Number.isInteger(编号) && 编号 > 0
        ? 存储.查询机构患者(request.当前用户.tenantId, 编号)
        : null;
    if (!原患者) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const 输入 = 校验患者标签输入(request.body);
    for (const 标签编号 of 输入.presetTagIds) {
      const 标签 = 存储.查询机构预设标签(request.当前用户.tenantId, 标签编号);
      if (!标签) {
        throw new 业务错误(400, 'VALIDATION_ERROR', '患者标签不在本机构预设范围内', {
          presetTagIds: '包含不属于本机构的预设标签',
        });
      }
      if (!标签.enabled) {
        return reply.code(409).send({
          code: 'PRESET_TAG_DISABLED',
          message: '已停用标签不能分配给患者，只能选择启用标签',
        });
      }
    }
    const 更新前标签视图 = 构建机构患者标签视图(request.当前用户.tenantId)(编号);
    const 更新后 = 存储.更新机构患者标签(request.当前用户.tenantId, 编号, 输入);
    if (!更新后) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    存储.写入审计记录({
      actorUserId: null,
      actorAccount: request.当前用户.mobile || request.当前用户.username,
      actorRole: request.当前用户.role,
      action: 'tenant_admin.patient.tags_updated',
      targetType: 'patient',
      targetId: 编号,
      targetAccount: 原患者.mobile ?? null,
      details: {
        before: 更新前标签视图,
        after: 输入,
      },
    });
    const 契约 = await 读取外部绑定契约({
      来源: 外部绑定来源,
      默认文件: 默认外部绑定文件,
    });
    const 更新后标签视图 = 构建机构患者标签视图(request.当前用户.tenantId)(编号);
    return { item: 转换为机构患者(更新后, 契约, 更新后标签视图) };
  },
);

app.delete(
  '/api/tenant/patients/:id',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 目标 =
      Number.isInteger(编号) && 编号 > 0
        ? 存储.查询机构患者(request.当前用户.tenantId, 编号)
        : null;
    if (!目标) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const 删除结果 = 存储.删除机构患者(request.当前用户.tenantId, 编号);
    if (!删除结果) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    存储.写入审计记录({
      actorUserId: null,
      actorAccount: request.当前用户.mobile || request.当前用户.username,
      actorRole: request.当前用户.role,
      action: 'tenant_admin.patient.deleted',
      targetType: 'patient',
      targetId: 编号,
      targetAccount: 目标.mobile ?? null,
      details: {
        patientId: 编号,
        name: 目标.name,
        mobile: 目标.mobile ?? null,
        remark: 目标.remark ?? '',
        deviceMac: 目标.linked_device_mac ?? null,
      },
    });
    return { id: 编号, deleted: true };
  },
);
app.get(
  '/api/platform/patients',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 机构编号 = Number(request.query?.tenantId);
    if (!Number.isInteger(机构编号) || 机构编号 <= 0) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请选择要查看的机构', {
        tenantId: '请选择有效的机构',
      });
    }
    if (!存储.查询机构(机构编号)) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    return await 获取机构患者分页(机构编号, request.query);
  },
);

app.delete(
  '/api/platform/patients/:id',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 目标 =
      Number.isInteger(编号) && 编号 > 0 ? 存储.查询任意机构患者(编号) : null;
    if (!目标) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    const 删除结果 = 存储.删除任意机构患者(编号);
    if (!删除结果) {
      return reply.code(404).send({ code: 'PATIENT_NOT_FOUND', message: '患者不存在' });
    }
    存储.写入审计记录({
      actorUserId: request.当前用户.id,
      actorAccount: request.当前用户.mobile || request.当前用户.username,
      actorRole: request.当前用户.role,
      action: 'platform.patient.deleted',
      targetType: 'patient',
      targetId: 编号,
      targetAccount: 目标.mobile ?? null,
      details: {
        tenantId: 目标.tenant_id,
        tenantName: 目标.tenant_full_name,
        patientId: 编号,
        name: 目标.name,
        mobile: 目标.mobile ?? null,
        remark: 目标.remark ?? '',
        deviceMac: 目标.linked_device_mac ?? null,
      },
    });
    return { id: 编号, deleted: true, tenantId: 目标.tenant_id };
  },
);
app.post(
  '/api/tenant/devices/import',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    if (!request.isMultipart()) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请使用文件上传方式导入设备清单', {
        file: '请上传 CSV 文件',
      });
    }
    const 上传文件 = await request.file();
    if (!上传文件) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请选择要导入的设备清单文件', {
        file: '请上传 CSV 文件',
      });
    }
    const 文件内容 = await 上传文件.toBuffer();
    let 原文;
    try {
      原文 = new TextDecoder('utf-8', { fatal: true }).decode(文件内容);
    } catch {
      throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单文件必须使用 UTF-8 编码', {
        file: '请使用 UTF-8 编码的 CSV 文件',
      });
    }

    const 解析结果 = 解析机构设备导入文件(原文);
    const 导入结果 = 存储.导入机构设备(request.当前用户.tenantId, 解析结果.候选列表);
    const 导入编号集合 = new Set(导入结果.items.map((项) => 项.id));
    const { 契约, 记录列表 } = await 读取并同步机构设备(request.当前用户.tenantId);
    const 忽略行 = [...解析结果.忽略行, ...导入结果.ignoredRows].sort(
      (左, 右) => 左.line - 右.line,
    );
    return reply.send({
      items: 记录列表
        .filter((记录) => 导入编号集合.has(记录.id))
        .map((记录) => 转换为机构设备(记录, 契约)),
      importedCount: 导入结果.items.length,
      ignoredCount: 忽略行.length,
      ignoredRows: 忽略行,
      degraded: 契约.status !== 'ok',
      externalData: 转换外部数据状态(契约),
    });
  },
);

app.get('/api/tenant/accounts', { preHandler: 要求角色('tenant_admin') }, async (request) => {
  const 筛选 = 校验账号列表查询(request.query);
  return 获取机构账号分页(存储.机构账号列表(request.当前用户.tenantId), 筛选);
});

app.post('/api/tenant/accounts', { preHandler: 要求角色('tenant_admin') }, async (request, reply) => {
  const 输入 = 校验机构普通账号创建输入(request.body);
  断言机构账号手机号未占用(输入.mobile);

  try {
    const 账号 = 存储.创建机构普通账号(request.当前用户.tenantId, 输入.mobile, 输入.name);
    return reply.code(201).send({ item: 转换为机构账号(账号) });
  } catch (错误) {
    if (String(错误?.message ?? '').includes('UNIQUE constraint failed: tenant_users.mobile')) {
      throw new 业务错误(409, 'TENANT_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
        mobile: '该手机号已被其他账号使用',
      });
    }
    throw 错误;
  }
});

app.patch('/api/tenant/accounts/:id', { preHandler: 要求角色('tenant_admin') }, async (request, reply) => {
  const 编号 = Number(request.params.id);
  const 原账号 = Number.isInteger(编号) && 编号 > 0 ? 存储.查询机构账号(编号) : null;
  if (!原账号 || 原账号.tenant_id !== request.当前用户.tenantId) {
    return reply.code(404).send({ code: 'TENANT_ACCOUNT_NOT_FOUND', message: '机构账号不存在' });
  }

  const 输入 = 校验机构账号更新输入(request.body);
  if (Object.hasOwn(输入, 'tenantId') && 输入.tenantId !== 原账号.tenant_id) {
    throw new 业务错误(400, 'TENANT_IMMUTABLE', '账号所属机构创建后不可修改', {
      tenantId: '账号所属机构创建后不可修改',
    });
  }
  if (原账号.role === 'tenant_admin' && 原账号.id !== request.当前用户.id) {
    throw new 业务错误(403, 'FORBIDDEN', '机构管理员不能管理其他机构管理员');
  }
  if (Object.hasOwn(输入, 'role') && 输入.role !== 原账号.role) {
    const 错误码 =
      原账号.id === request.当前用户.id
        ? 'TENANT_ACCOUNT_SELF_ROLE_IMMUTABLE'
        : 'TENANT_ACCOUNT_ROLE_IMMUTABLE';
    throw new 业务错误(400, 错误码, '机构账号角色不可修改', {
      role: '机构账号角色不可修改',
    });
  }
  if (
    原账号.id === request.当前用户.id &&
    Object.hasOwn(输入, 'status') &&
    输入.status !== 原账号.status
  ) {
    throw new 业务错误(
      400,
      'TENANT_ACCOUNT_SELF_STATUS_IMMUTABLE',
      '机构管理员不能修改本人账号状态',
      { status: '机构管理员不能修改本人账号状态' },
    );
  }
  if (原账号.platform_disabled === 1 && 输入.status === 'enabled') {
    throw new 业务错误(409, 'TENANT_ACCOUNT_PLATFORM_DISABLED', '该账号已被平台停用，机构管理员不能重新启用', {
      status: '该账号已被平台停用，机构管理员不能重新启用',
    });
  }

  if (Object.hasOwn(输入, 'name') && 原账号.role !== 'tenant_viewer') {
    throw new 业务错误(400, 'VALIDATION_ERROR', '仅普通账号支持修改成员姓名', {
      name: '仅普通账号支持修改成员姓名',
    });
  }
  let 当前账号 = 原账号;
  const 手机号 = 输入.mobile ?? 原账号.mobile;
  const 姓名 = 输入.name ?? 原账号.name;
  if (手机号 !== 原账号.mobile || 姓名 !== 原账号.name) {
    if (手机号 !== 原账号.mobile) 断言机构账号手机号未占用(手机号, 原账号.id);
    try {
      当前账号 = 存储.更新机构账号资料(原账号.id, 手机号, 姓名);
    } catch (错误) {
      if (String(错误?.message ?? '').includes('UNIQUE constraint failed: tenant_users.mobile')) {
        throw new 业务错误(409, 'TENANT_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
          mobile: '该手机号已被其他账号使用',
        });
      }
      throw 错误;
    }
  }
  if (输入.status === 'enabled' || 输入.status === 'disabled') {
    当前账号 = 存储.更新机构账号状态(原账号.id, 输入.status);
  }
  return { item: 转换为机构账号(当前账号) };
});

app.post(
  '/api/tenant/accounts/:id/reset-password',
  { preHandler: 要求角色('tenant_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 原账号 = Number.isInteger(编号) && 编号 > 0 ? 存储.查询机构账号(编号) : null;
    if (!原账号 || 原账号.tenant_id !== request.当前用户.tenantId) {
      return reply.code(404).send({ code: 'TENANT_ACCOUNT_NOT_FOUND', message: '机构账号不存在' });
    }
    if (原账号.role !== 'tenant_viewer') {
      throw new 业务错误(403, 'FORBIDDEN', '机构管理员只能重置普通账号密码');
    }
    const 账号 = 存储.重置机构账号密码(原账号.id);
    return { item: 转换为机构账号(账号) };
  },
);

app.get(
  '/api/devices',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async () => ({ items: 存储.设备列表().map(转换为设备) }),
);

app.post(
  '/api/devices',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 输入 = 校验设备输入(request.body);
    if (存储.按MAC查询设备(输入.mac)) {
      throw new 业务错误(409, 'DEVICE_MAC_DUPLICATE', '该 MAC 已存在，请勿重复添加', {
        mac: '该 MAC 已存在于全局设备目录',
      });
    }
    try {
      const 设备 = 存储.创建设备({
        mac: 输入.mac,
        model: 输入.model,
        name: 输入.name || 设备默认名称(输入.mac),
      });
      return reply.code(201).send({ item: 转换为设备(设备) });
    } catch (错误) {
      if (String(错误?.message ?? '').includes('UNIQUE constraint failed: devices.mac')) {
        throw new 业务错误(409, 'DEVICE_MAC_DUPLICATE', '该 MAC 已存在，请勿重复添加', {
          mac: '该 MAC 已存在于全局设备目录',
        });
      }
      throw 错误;
    }
  },
);

app.post(
  '/api/devices/import',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    if (!request.isMultipart()) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请使用文件上传方式导入设备清单', {
        file: '请上传 CSV 文件',
      });
    }
    const 上传文件 = await request.file();
    if (!上传文件) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请选择要导入的设备清单文件', {
        file: '请上传 CSV 文件',
      });
    }
    const 文件内容 = await 上传文件.toBuffer();
    let 原文;
    try {
      原文 = new TextDecoder('utf-8', { fatal: true }).decode(文件内容);
    } catch {
      throw new 业务错误(400, 'VALIDATION_ERROR', '设备清单文件必须使用 UTF-8 编码', {
        file: '请使用 UTF-8 编码的 CSV 文件',
      });
    }
    const 设备列表 = 解析设备导入文件(原文);
    for (const 设备 of 设备列表) {
      if (存储.按MAC查询设备(设备.mac)) {
        throw new 业务错误(
          409,
          'DEVICE_MAC_DUPLICATE',
          `设备清单第 ${设备.行号} 行的 MAC 已存在于全局设备目录`,
          { file: `第 ${设备.行号} 行 MAC 已存在` },
        );
      }
    }
    try {
      const 已创建设备 = 存储.批量创建设备(设备列表);
      return reply.code(201).send({
        items: 已创建设备.map(转换为设备),
        importedCount: 已创建设备.length,
      });
    } catch (错误) {
      if (String(错误?.message ?? '').includes('UNIQUE constraint failed: devices.mac')) {
        throw new 业务错误(409, 'DEVICE_MAC_DUPLICATE', '设备清单中存在已导入的 MAC', {
          file: '设备清单包含全局目录中已有的 MAC',
        });
      }
      throw 错误;
    }
  },
);

app.patch(
  '/api/devices/:id',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    if (!Number.isInteger(编号) || 编号 <= 0) {
      return reply.code(404).send({ code: 'DEVICE_NOT_FOUND', message: '设备不存在' });
    }
    const 原设备 = 存储.查询设备(编号);
    if (!原设备) {
      return reply.code(404).send({ code: 'DEVICE_NOT_FOUND', message: '设备不存在' });
    }
    const 输入 = 校验设备输入(request.body, true);
    const 新MAC = 输入.mac ?? 原设备.mac;
    if (输入.mac) {
      const 已占用设备 = 存储.按MAC查询设备(输入.mac);
      if (已占用设备 && 已占用设备.id !== 编号) {
        throw new 业务错误(409, 'DEVICE_MAC_DUPLICATE', '该 MAC 已存在，不能修改为重复值', {
          mac: '该 MAC 已存在于全局设备目录',
        });
      }
    }
    const 新名称 = Object.hasOwn(输入, 'name')
      ? 输入.name || 设备默认名称(新MAC)
      : 原设备.name;
    try {
      const 设备 = 存储.更新设备(编号, {
        mac: 新MAC,
        model: 输入.model ?? 原设备.model,
        name: 新名称,
      });
      return { item: 转换为设备(设备) };
    } catch (错误) {
      if (String(错误?.message ?? '').includes('UNIQUE constraint failed: devices.mac')) {
        throw new 业务错误(409, 'DEVICE_MAC_DUPLICATE', '该 MAC 已存在，不能修改为重复值', {
          mac: '该 MAC 已存在于全局设备目录',
        });
      }
      throw 错误;
    }
  },
);

app.delete(
  '/api/devices/:id',
  { preHandler: 要求角色('super_admin') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    if (!Number.isInteger(编号) || 编号 <= 0) {
      return reply.code(404).send({ code: 'DEVICE_NOT_FOUND', message: '设备不存在' });
    }
    const 删除结果 = 存储.删除全局设备(编号);
    if (!删除结果) {
      return reply.code(404).send({ code: 'DEVICE_NOT_FOUND', message: '设备不存在' });
    }
    return 删除结果;
  },
);

app.get('/api/tenants', { preHandler: 要求角色('super_admin', 'platform_operator') }, async () => ({
  items: 存储.机构列表().map(转换为机构返回值),
}));

app.get('/api/tenants/:id', { preHandler: 要求角色('super_admin', 'platform_operator') }, async (request, reply) => {
  const 编号 = Number(request.params.id);
  if (!Number.isInteger(编号) || 编号 <= 0) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  const 记录 = 存储.查询机构(编号);
  if (!记录) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  return { item: 转换为机构返回值(记录) };
});

app.get(
  '/api/platform/preset-tags/template',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async () => ({ items: 存储.平台模板标签列表().map(转换为预设标签) }),
);

app.post(
  '/api/platform/preset-tags/template',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 输入 = 校验预设标签输入(request.body);
    const 记录 = 写入预设标签并处理唯一冲突(() => 存储.新增平台模板标签(输入));
    return reply.code(201).send({ item: 转换为预设标签(记录) });
  },
);

app.patch(
  '/api/platform/preset-tags/template/:id',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 编号 = Number(request.params.id);
    const 原标签 =
      Number.isInteger(编号) && 编号 > 0 ? 存储.查询平台模板标签(编号) : null;
    if (!原标签) {
      return reply.code(404).send({ code: 'PRESET_TAG_NOT_FOUND', message: '平台标签模板不存在' });
    }
    const 输入 = 校验预设标签输入(request.body, true);
    const 更新后 = 写入预设标签并处理唯一冲突(() =>
      存储.更新平台模板标签(编号, {
        name: 输入.name ?? 原标签.name,
        color: 输入.color ?? 原标签.color,
        sortOrder: 输入.sortOrder ?? Number(原标签.sort_order),
        enabled: 输入.enabled ?? Boolean(原标签.enabled),
      }),
    );
    return { item: 转换为预设标签(更新后) };
  },
);

app.get(
  '/api/tenants/:id/preset-tags',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    if (!Number.isInteger(机构编号) || 机构编号 <= 0 || !存储.查询机构(机构编号)) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    return { items: 存储.机构预设标签列表(机构编号).map(转换为预设标签) };
  },
);

app.post(
  '/api/tenants/:id/preset-tags',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    if (!Number.isInteger(机构编号) || 机构编号 <= 0 || !存储.查询机构(机构编号)) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    const 输入 = 校验预设标签输入(request.body);
    const 记录 = 写入预设标签并处理唯一冲突(() =>
      存储.新增机构预设标签(机构编号, 输入),
    );
    return reply.code(201).send({ item: 转换为预设标签(记录) });
  },
);

app.patch(
  '/api/tenants/:id/preset-tags/:tagId',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    const 标签编号 = Number(request.params.tagId);
    const 原标签 =
      Number.isInteger(机构编号) &&
      机构编号 > 0 &&
      Number.isInteger(标签编号) &&
      标签编号 > 0
        ? 存储.查询机构预设标签(机构编号, 标签编号)
        : null;
    if (!原标签) {
      return reply.code(404).send({ code: 'PRESET_TAG_NOT_FOUND', message: '机构预设标签不存在' });
    }
    const 输入 = 校验预设标签输入(request.body, true);
    const 更新后 = 写入预设标签并处理唯一冲突(() =>
      存储.更新机构预设标签(机构编号, 标签编号, {
        name: 输入.name ?? 原标签.name,
        color: 输入.color ?? 原标签.color,
        sortOrder: 输入.sortOrder ?? Number(原标签.sort_order),
        enabled: 输入.enabled ?? Boolean(原标签.enabled),
      }),
    );
    return { item: 转换为预设标签(更新后) };
  },
);

app.delete(
  '/api/tenants/:id/preset-tags/:tagId',
  { preHandler: 要求角色('super_admin', 'platform_operator') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    const 标签编号 = Number(request.params.tagId);
    const 原标签 =
      Number.isInteger(机构编号) &&
      机构编号 > 0 &&
      Number.isInteger(标签编号) &&
      标签编号 > 0
        ? 存储.查询机构预设标签(机构编号, 标签编号)
        : null;
    if (!原标签) {
      return reply.code(404).send({ code: 'PRESET_TAG_NOT_FOUND', message: '机构预设标签不存在' });
    }
    if (原标签.used_at) {
      return reply.code(409).send({
        code: 'PRESET_TAG_USED',
        message: '该标签已被患者使用，只能停用，不能物理删除',
      });
    }
    const 已删除 = 存储.删除未使用机构预设标签(机构编号, 标签编号);
    if (!已删除) {
      return reply.code(409).send({
        code: 'PRESET_TAG_USED',
        message: '该标签已被患者使用，只能停用，不能物理删除',
      });
    }
    return { id: 标签编号, deleted: true, tenantId: 机构编号 };
  },
);
app.get(
  '/api/tenants/:id/abnormal-rules',
  { preHandler: 要求角色('super_admin') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    if (!Number.isInteger(机构编号) || 机构编号 <= 0 || !存储.查询机构(机构编号)) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    return 构建机构异常规则视图(机构编号);
  },
);

app.patch(
  '/api/tenants/:id/abnormal-rules/:ruleCode',
  { preHandler: 要求角色('super_admin') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    if (!Number.isInteger(机构编号) || 机构编号 <= 0 || !存储.查询机构(机构编号)) {
      return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
    }
    const 规则编号 = String(request.params.ruleCode ?? '').trim().toUpperCase();
    const 规则定义 = 查询异常规则定义(规则编号);
    if (!规则定义) {
      return reply.code(404).send({
        code: 'ABNORMAL_RULE_NOT_FOUND',
        message: '异常规则编码不存在，不能新增或修改未知规则',
      });
    }
    const 输入 = 校验异常规则开关输入(request.body);
    存储.保存机构异常规则配置(机构编号, 规则编号, 输入.enabled);
    const 视图 = 构建机构异常规则视图(机构编号);
    存储.写入审计记录({
      actorUserId: request.当前用户.id,
      actorAccount: request.当前用户.mobile || request.当前用户.username,
      actorRole: request.当前用户.role,
      action: 'platform.abnormal_rule.updated',
      targetType: 'tenant_abnormal_rule',
      targetId: 机构编号,
      targetAccount: 规则编号,
      details: {
        tenantId: 机构编号,
        ruleCode: 规则编号,
        enabled: 输入.enabled,
      },
    });
    return {
      item: 视图.items.find((规则) => 规则.code === 规则编号),
      summary: 视图.summary,
    };
  },
);
app.get('/api/tenants/:id/accounts', { preHandler: 要求角色('super_admin', 'platform_operator') }, async (request, reply) => {
  const 机构编号 = Number(request.params.id);
  if (!Number.isInteger(机构编号) || 机构编号 <= 0 || !存储.查询机构(机构编号)) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  const 筛选 = 校验账号列表查询(request.query);
  return 获取机构账号分页(存储.机构账号列表(机构编号), 筛选);
});

app.patch(
  '/api/tenants/:id/accounts/:accountId/platform-disabled',
  { preHandler: 要求角色('super_admin') },
  async (request, reply) => {
    const 机构编号 = Number(request.params.id);
    const 账号编号 = Number(request.params.accountId);
    const 原账号 =
      Number.isInteger(账号编号) && 账号编号 > 0 ? 存储.查询机构账号(账号编号) : null;
    if (
      !Number.isInteger(机构编号) ||
      机构编号 <= 0 ||
      !存储.查询机构(机构编号) ||
      !原账号 ||
      原账号.tenant_id !== 机构编号
    ) {
      return reply.code(404).send({ code: 'TENANT_ACCOUNT_NOT_FOUND', message: '机构账号不存在' });
    }
    const 请求体 =
      request.body && typeof request.body === 'object' && !Array.isArray(request.body)
        ? request.body
        : {};
    if (typeof 请求体.disabled !== 'boolean') {
      throw new 业务错误(400, 'VALIDATION_ERROR', '请提交有效的平台停用状态', {
        disabled: '平台停用状态必须为布尔值',
      });
    }
    const 账号 = 存储.设置机构账号平台停用(原账号.id, 请求体.disabled);
    return { item: 转换为机构账号(账号) };
  },
);

app.patch('/api/tenants/:id/status', { preHandler: 要求角色('super_admin') }, async (request, reply) => {
  const 编号 = Number(request.params.id);
  if (!Number.isInteger(编号) || 编号 <= 0) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  const 原机构 = 存储.查询机构(编号);
  if (!原机构) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }

  const 请求体 =
    request.body && typeof request.body === 'object' && !Array.isArray(request.body)
      ? request.body
      : {};
  const 目标状态 = String(请求体.status ?? '').trim();
  if (!['enabled', 'disabled'].includes(目标状态)) {
    throw new 业务错误(400, 'VALIDATION_ERROR', '机构状态只能是启用或停用', {
      status: '机构状态只能是启用或停用',
    });
  }
  if (目标状态 === 原机构.status) {
    return { item: 转换为机构返回值(原机构) };
  }

  const 记录 = 存储.更新机构状态(编号, 目标状态);
  存储.写入审计记录({
    actorUserId: request.当前用户.id,
    actorAccount: request.当前用户.mobile || request.当前用户.username,
    actorRole: request.当前用户.role,
    action: 'tenant.status_changed',
    targetType: 'tenant',
    targetId: 编号,
    targetAccount: 原机构.full_name,
    details: {
      beforeStatus: 原机构.status,
      afterStatus: 目标状态,
    },
  });
  return { item: 转换为机构返回值(记录) };
});

app.post('/api/tenants', { preHandler: 要求角色('super_admin', 'platform_operator') }, async (request, reply) => {
  const { 字段, Logo } = await 读取机构表单(request);
  const 规范化 = 校验机构输入(字段, Logo);

  if (存储.按全称查询机构(规范化.fullName)) {
    throw new 业务错误(409, 'TENANT_NAME_DUPLICATE', '机构全称已存在，请更换后重试', {
      fullName: '机构全称已存在，请更换后重试',
    });
  }

  const 扩展名 = 识别Logo格式(Logo.buffer);
  const Logo文件名 = `${randomBytes(16).toString('hex')}${扩展名}`;
  const Logo路径 = path.join(存储.Logo目录, Logo文件名);
  await writeFile(Logo路径, Logo.buffer);

  try {
    const 记录 = 存储.创建机构({
      ...规范化,
      logoFile: Logo文件名,
    });
    return reply.code(201).send({ item: 转换为机构返回值(记录) });
  } catch (错误) {
    await rm(Logo路径, { force: true });
    if (String(错误?.message ?? '').includes('UNIQUE constraint failed: tenants.full_name')) {
      throw new 业务错误(409, 'TENANT_NAME_DUPLICATE', '机构全称已存在，请更换后重试', {
        fullName: '机构全称已存在，请更换后重试',
      });
    }
    throw 错误;
  }
});

app.post('/api/tenants/:id/admins', { preHandler: 要求角色('super_admin') }, async (request, reply) => {
  const 机构编号 = Number(request.params.id);
  if (!Number.isInteger(机构编号) || 机构编号 <= 0) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }
  const 机构 = 存储.查询机构(机构编号);
  if (!机构) {
    return reply.code(404).send({ code: 'TENANT_NOT_FOUND', message: '机构不存在' });
  }

  const 输入 = 校验机构管理员创建输入(request.body);
  if (存储.按手机号查询平台账号(输入.mobile) || 存储.按手机号查询机构用户(输入.mobile)) {
    throw new 业务错误(409, 'TENANT_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
      mobile: '该手机号已被其他账号使用',
    });
  }

  try {
    const 管理员 = 存储.创建机构管理员(机构编号, 输入.mobile);
    return reply.code(201).send({ item: 转换为机构账号(管理员) });
  } catch (错误) {
    if (String(错误?.message ?? '').includes('UNIQUE constraint failed: tenant_users.mobile')) {
      throw new 业务错误(409, 'TENANT_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
        mobile: '该手机号已被其他账号使用',
      });
    }
    throw 错误;
  }
});

app.get('/api/platform-users', { preHandler: 要求角色('super_admin', 'platform_operator') }, async () => ({
  items: 存储.平台账号列表().map(转换为平台账号),
}));

app.post('/api/platform-users', { preHandler: 要求角色('super_admin') }, async (request, reply) => {
  const 输入 = 校验平台账号创建输入(request.body);
  if (存储.按手机号查询平台账号(输入.mobile) || 存储.按手机号查询机构用户(输入.mobile)) {
    throw new 业务错误(409, 'PLATFORM_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
      mobile: '该手机号已被其他平台账号使用',
    });
  }

  try {
    const 记录 = 存储.创建平台账号(输入);
    写入平台账号审计(request, 'platform_account.created', 记录, {
      mobile: 记录.mobile,
      role: 记录.role,
      status: 记录.status,
    });
    return reply.code(201).send({ item: 转换为平台账号(记录) });
  } catch (错误) {
    if (String(错误?.message ?? '').includes('UNIQUE constraint failed: platform_users.mobile')) {
      throw new 业务错误(409, 'PLATFORM_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他平台账号使用', {
        mobile: '该手机号已被其他平台账号使用',
      });
    }
    throw 错误;
  }
});

app.patch('/api/platform-users/:id', { preHandler: 要求角色('super_admin') }, async (request, reply) => {
  const 编号 = Number(request.params.id);
  if (!Number.isInteger(编号) || 编号 <= 0) {
    return reply.code(404).send({ code: 'PLATFORM_ACCOUNT_NOT_FOUND', message: '平台账号不存在' });
  }
  const 原账号 = 存储.查询平台账号(编号);
  if (!原账号) {
    return reply.code(404).send({ code: 'PLATFORM_ACCOUNT_NOT_FOUND', message: '平台账号不存在' });
  }

  const 输入 = 校验平台账号更新输入(request.body);
  if (编号 === request.当前用户.id) {
    if (Object.hasOwn(输入, 'role') && 输入.role !== 原账号.role) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '不能修改自己的平台角色', {
        role: '不能修改自己的平台角色',
      });
    }
    if (Object.hasOwn(输入, 'status') && 输入.status !== 原账号.status) {
      throw new 业务错误(400, 'VALIDATION_ERROR', '不能修改自己的账号状态', {
        status: '不能修改自己的账号状态',
      });
    }
  }

  const 新手机号 = 输入.mobile ?? 原账号.mobile ?? null;
  if (输入.mobile) {
    const 已占用账号 = 存储.按手机号查询平台账号(输入.mobile);
    const 已占用机构账号 = 存储.按手机号查询机构用户(输入.mobile);
    if ((已占用账号 && 已占用账号.id !== 编号) || 已占用机构账号) {
      throw new 业务错误(409, 'PLATFORM_ACCOUNT_MOBILE_DUPLICATE', '该手机号已被其他账号使用', {
        mobile: '该手机号已被其他平台账号使用',
      });
    }
  }

  const 新角色 = 输入.role ?? 原账号.role;
  const 新状态 = 输入.status ?? 原账号.status;
  const 记录 = 存储.更新平台账号(编号, {
    mobile: 新手机号,
    role: 新角色,
    status: 新状态,
  });

  if (新手机号 !== (原账号.mobile ?? null)) {
    写入平台账号审计(request, 'platform_account.updated', 记录, {
      changedFields: ['mobile'],
      before: { mobile: 原账号.mobile ?? null },
      after: { mobile: 新手机号 },
    });
  }
  if (新角色 !== 原账号.role) {
    写入平台账号审计(request, 'platform_account.role_changed', 记录, {
      beforeRole: 原账号.role,
      afterRole: 新角色,
    });
  }
  if (新状态 !== 原账号.status) {
    写入平台账号审计(request, 'platform_account.status_changed', 记录, {
      beforeStatus: 原账号.status,
      afterStatus: 新状态,
    });
  }
  if (新状态 === 'disabled' && 原账号.status !== 'disabled') {
    存储.清除用户会话(编号);
  }

  return { item: 转换为平台账号(记录) };
});

app.get('/api/audit-logs', { preHandler: 要求角色('super_admin') }, async () => ({
  items: 存储.审计记录列表().map(转换为审计记录),
}));

app.setErrorHandler((错误, request, reply) => {
  if (错误 instanceof 业务错误) {
    const 响应 = { code: 错误.code, message: 错误.message };
    if (错误.fieldErrors) 响应.fieldErrors = 错误.fieldErrors;
    return reply.code(错误.statusCode).send(响应);
  }
  if (错误?.code === 'FST_REQ_FILE_TOO_LARGE') {
    const 是设备导入 =
      request.url.startsWith('/api/devices/import') ||
      request.url.startsWith('/api/tenant/devices/import');
    return reply.code(400).send({
      code: 'VALIDATION_ERROR',
      message: 是设备导入 ? '设备清单不能超过 5MB' : 'Logo 不能超过 5MB',
      fieldErrors: 是设备导入
        ? { file: '设备清单不能超过 5MB' }
        : { logo: 'Logo 不能超过 5MB' },
    });
  }
  console.error(错误);
  return reply.code(500).send({ code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后重试' });
});

app.setNotFoundHandler((request, reply) => {
  if (request.method === 'GET' && !request.url.startsWith('/api/') && existsSync(path.join(客户端目录, 'index.html'))) {
    return reply.type('text/html; charset=utf-8').sendFile('index.html');
  }
  if (request.url.startsWith('/api/')) {
    return reply.code(404).send({ code: 'NOT_FOUND', message: '接口不存在' });
  }
  return reply.code(404).type('text/plain; charset=utf-8').send('页面不存在');
});

let 正在关闭 = false;
let 停止规则任务调度器 = () => {};
async function 关闭服务() {
  if (正在关闭) return;
  正在关闭 = true;
  try {
    停止规则任务调度器();
    await app.close();
    存储.关闭();
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', 关闭服务);
process.on('SIGINT', 关闭服务);

try {
  await app.listen({ port: 服务端口, host: 服务地址 });
  if (process.env.NODE_ENV !== 'test') {
    停止规则任务调度器 = 启动规则任务调度器({
      数据存储: 存储,
      报告来源: 睡眠报告来源,
      默认报告文件: 默认睡眠报告文件,
    });
  }
  console.log(`平台管理端已启动：http://${服务地址}:${服务端口}`);
} catch (错误) {
  console.error(错误);
  存储.关闭();
  process.exit(1);
}
