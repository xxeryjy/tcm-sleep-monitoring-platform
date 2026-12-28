import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 运行规则任务 } from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 23：H13、H14 夜间节律与睡眠结构';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';
const 目标规则 = new Set(['H13', 'H14']);
const 默认上床分钟 = 23 * 60;
const 默认离床分钟 = 7 * 60;

console.log(`开始执行：${测试名称}`);

function 偏移日期(基准日期, 天数) {
  const 日期 = new Date(`${基准日期}T00:00:00.000Z`);
  日期.setUTCDate(日期.getUTCDate() + 天数);
  return 日期.toISOString().slice(0, 10);
}

function 上海时间(日期文本) {
  return `${日期文本}T12:00:00.000+08:00`;
}

function 近似相等(实际值, 期望值, 容差 = 1e-6) {
  assert.ok(
    Number.isFinite(实际值) && Math.abs(实际值 - 期望值) <= 容差,
    `期望 ${实际值} 近似等于 ${期望值}`,
  );
}

function 本地分钟毫秒(day, minute) {
  return Date.parse(`${day}T00:00:00.000+08:00`) + minute * 60_000;
}

function 构造睡眠报告({
  id,
  mac,
  day,
  sleepMinutes = 300,
  goBedMinute = 默认上床分钟,
  leaveBedMinute = 默认离床分钟,
  deepMinutes = 60,
  lightMinutes = 150,
  remMinutes = 30,
  wakeMinutes = null,
  includeStructure = true,
}) {
  const 上床毫秒 = 本地分钟毫秒(day, goBedMinute);
  const 入睡毫秒 = 上床毫秒;
  const 睡醒毫秒 = 入睡毫秒 + sleepMinutes * 60_000;
  let 离床毫秒 = 本地分钟毫秒(day, leaveBedMinute);
  if (离床毫秒 <= 上床毫秒) 离床毫秒 += 24 * 60 * 60 * 1000;
  const 实际觉醒 = wakeMinutes ?? sleepMinutes - deepMinutes - lightMinutes - remMinutes;
  const 详情 = {
    sep: 60,
    heartRate: Array.from({ length: Math.max(1, Math.round(sleepMinutes)) }, () => 60),
    respiratory: Array.from({ length: Math.max(1, Math.round(sleepMinutes)) }, () => 15),
  };
  if (includeStructure) {
    详情.wake = 实际觉醒 * 60;
    详情.deep = deepMinutes * 60;
    详情.light = lightMinutes * 60;
    详情.rem = remMinutes * 60;
  }
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 9500 + id,
    device_name: 'Ticket23规则验证设备',
    user_id: 1,
    go_bed: 上床毫秒,
    leave_bed: 离床毫秒,
    sleep_start: 入睡毫秒,
    sleep_end: 睡醒毫秒,
    duration: sleepMinutes * 60,
    version: 1,
    type: 1,
    deleted: false,
    create_time: `${day}T00:00:00.000Z`,
    detail: 详情,
  };
}

const 场景列表 = [
  {
    key: 'H13-五晚节律推迟等于60分钟',
    mac: '230000000001',
    overrides: {
      '-4': { goBedMinute: 0, leaveBedMinute: 480 },
      '-3': { goBedMinute: 0, leaveBedMinute: 480 },
      '-2': { goBedMinute: 0, leaveBedMinute: 480 },
      '-1': { goBedMinute: 0, leaveBedMinute: 480 },
      0: { goBedMinute: 0, leaveBedMinute: 480 },
    },
    expect: { H13: 'HIT', H14: 'MISS' },
  },
  {
    key: 'H13-跨午夜中点推迟等于60分钟',
    mac: '230000000002',
    基础: { goBedMinute: 1200, leaveBedMinute: 220 },
    overrides: {
      '-4': { goBedMinute: 1260, leaveBedMinute: 280 },
      '-3': { goBedMinute: 1260, leaveBedMinute: 280 },
      '-2': { goBedMinute: 1260, leaveBedMinute: 280 },
      '-1': { goBedMinute: 1260, leaveBedMinute: 280 },
      0: { goBedMinute: 1260, leaveBedMinute: 280 },
    },
    expect: { H13: 'HIT', H14: 'MISS' },
  },
  {
    key: 'H13-只有四晚命中',
    mac: '230000000003',
    overrides: {
      '-3': { goBedMinute: 0, leaveBedMinute: 480 },
      '-2': { goBedMinute: 0, leaveBedMinute: 480 },
      '-1': { goBedMinute: 0, leaveBedMinute: 480 },
      0: { goBedMinute: 0, leaveBedMinute: 480 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H13-当前晚不命中',
    mac: '230000000004',
    overrides: {
      '-6': { goBedMinute: 0, leaveBedMinute: 480 },
      '-5': { goBedMinute: 0, leaveBedMinute: 480 },
      '-4': { goBedMinute: 0, leaveBedMinute: 480 },
      '-3': { goBedMinute: 0, leaveBedMinute: 480 },
      '-2': { goBedMinute: 0, leaveBedMinute: 480 },
      '-1': { goBedMinute: 0, leaveBedMinute: 480 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H13-方向混合',
    mac: '230000000005',
    overrides: {
      '-5': { goBedMinute: 1320, leaveBedMinute: 360 },
      '-4': { goBedMinute: 1320, leaveBedMinute: 360 },
      '-3': { goBedMinute: 0, leaveBedMinute: 480 },
      '-2': { goBedMinute: 0, leaveBedMinute: 480 },
      '-1': { goBedMinute: 0, leaveBedMinute: 480 },
      0: { goBedMinute: 0, leaveBedMinute: 480 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H14-深睡五晚上升等于8个百分点',
    mac: '230000000006',
    overrides: {
      '-4': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-3': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-2': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-1': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      0: { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'HIT' },
  },
  {
    key: 'H14-浅睡五晚上升等于12个百分点',
    mac: '230000000007',
    overrides: {
      '-4': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      '-3': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      '-2': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      '-1': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      0: { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
    },
    expect: { H13: 'MISS', H14: 'HIT' },
  },
  {
    key: 'H14-REM五晚上升等于8个百分点',
    mac: '230000000008',
    overrides: {
      '-4': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      '-3': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      '-2': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      '-1': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      0: { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'HIT' },
  },
];

场景列表.push(
  {
    key: 'H14-只有四晚命中',
    mac: '230000000009',
    overrides: {
      '-3': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-2': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-1': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      0: { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H14-当前晚不命中',
    mac: '230000000010',
    overrides: {
      '-6': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-5': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-4': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-3': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-2': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-1': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H14-方向混合',
    mac: '230000000011',
    overrides: {
      '-5': { deepMinutes: 36, lightMinutes: 150, remMinutes: 30, wakeMinutes: 84 },
      '-4': { deepMinutes: 36, lightMinutes: 150, remMinutes: 30, wakeMinutes: 84 },
      '-3': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-2': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-1': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      0: { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H14-混合指标',
    mac: '230000000012',
    overrides: {
      '-5': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      '-4': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      '-3': { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
      '-2': { deepMinutes: 60, lightMinutes: 186, remMinutes: 30, wakeMinutes: 24 },
      '-1': { deepMinutes: 60, lightMinutes: 150, remMinutes: 54, wakeMinutes: 36 },
      0: { deepMinutes: 84, lightMinutes: 150, remMinutes: 30, wakeMinutes: 36 },
    },
    expect: { H13: 'MISS', H14: 'MISS' },
  },
  {
    key: 'H14-结构误差超过2秒',
    mac: '230000000013',
    overrides: {
      0: { deepMinutes: 60.1, lightMinutes: 150, remMinutes: 30, wakeMinutes: 60 },
    },
    expect: { H13: 'MISS', H14: 'UNKNOWN' },
  },
  {
    key: 'H14-睡眠不足240分钟',
    mac: '230000000014',
    overrides: {
      0: { sleepMinutes: 239, deepMinutes: 60, lightMinutes: 150, remMinutes: 30, wakeMinutes: 0 },
    },
    expect: { H13: 'MISS', H14: 'UNKNOWN' },
  },
  {
    key: 'H14-结构缺失',
    mac: '230000000015',
    overrides: {
      0: { includeStructure: false },
    },
    expect: { H13: 'MISS', H14: 'UNKNOWN' },
  },
);

let 报告编号 = 1;

function 生成场景报告(场景) {
  const 基础 = 场景.基础 ?? {};
  const 报告 = [];
  for (let 偏移 = -34; 偏移 <= -1; 偏移 += 1) {
    const 覆盖 = 场景.overrides?.[String(偏移)] ?? {};
    报告.push(
      构造睡眠报告({
        id: 报告编号++,
        mac: 场景.mac,
        day: 偏移日期(计算日, 偏移),
        sleepMinutes: 覆盖.sleepMinutes ?? 基础.sleepMinutes ?? 300,
        goBedMinute: 覆盖.goBedMinute ?? 基础.goBedMinute ?? 默认上床分钟,
        leaveBedMinute: 覆盖.leaveBedMinute ?? 基础.leaveBedMinute ?? 默认离床分钟,
        deepMinutes: 覆盖.deepMinutes ?? 基础.deepMinutes ?? 60,
        lightMinutes: 覆盖.lightMinutes ?? 基础.lightMinutes ?? 150,
        remMinutes: 覆盖.remMinutes ?? 基础.remMinutes ?? 30,
        wakeMinutes: 覆盖.wakeMinutes ?? 基础.wakeMinutes ?? null,
        includeStructure: 覆盖.includeStructure ?? 基础.includeStructure ?? true,
      }),
    );
  }
  const 当前覆盖 = 场景.overrides?.['0'] ?? {};
  报告.push(
    构造睡眠报告({
      id: 报告编号++,
      mac: 场景.mac,
      day: 计算日,
      sleepMinutes: 当前覆盖.sleepMinutes ?? 基础.sleepMinutes ?? 300,
      goBedMinute: 当前覆盖.goBedMinute ?? 基础.goBedMinute ?? 默认上床分钟,
      leaveBedMinute: 当前覆盖.leaveBedMinute ?? 基础.leaveBedMinute ?? 默认离床分钟,
      deepMinutes: 当前覆盖.deepMinutes ?? 基础.deepMinutes ?? 60,
      lightMinutes: 当前覆盖.lightMinutes ?? 基础.lightMinutes ?? 150,
      remMinutes: 当前覆盖.remMinutes ?? 基础.remMinutes ?? 30,
      wakeMinutes: 当前覆盖.wakeMinutes ?? 基础.wakeMinutes ?? null,
      includeStructure: 当前覆盖.includeStructure ?? 基础.includeStructure ?? true,
    }),
  );
  return 报告;
}

function 写入夹具(数据库文件) {
  const 数据库 = new DatabaseSync(数据库文件);
  try {
    数据库.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    const 租户结果 = 数据库
      .prepare(`
        INSERT INTO tenants (
          full_name, short_name, logo_file, contact_name, contact_mobile,
          status, remark, created_at, updated_at
        ) VALUES ('Ticket23规则验证中心', '二十三', 'logo.png', '验证联系人', '13800023000',
          'enabled', '', ?, ?)
      `)
      .run(固定写入时间, 固定写入时间);
    const 租户编号 = Number(租户结果.lastInsertRowid);
    const 配置语句 = 数据库.prepare(`
      INSERT INTO tenant_abnormal_rule_configs (tenant_id, rule_code, enabled, updated_at)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(tenant_id, rule_code) DO UPDATE SET
        enabled = excluded.enabled,
        updated_at = excluded.updated_at
    `);
    for (let 序号 = 1; 序号 <= 14; 序号 += 1) {
      const 规则编号 = `H${String(序号).padStart(2, '0')}`;
      配置语句.run(租户编号, 规则编号, 目标规则.has(规则编号) ? 1 : 0, 固定写入时间);
    }

    const 设备映射 = new Map();
    for (const 场景 of 场景列表) {
      const 设备结果 = 数据库
        .prepare(`
          INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
          VALUES (?, 'T23', ?, ?, ?, ?)
        `)
        .run(场景.mac, 场景.key, 租户编号, 固定写入时间, 固定写入时间);
      const 全局设备编号 = Number(设备结果.lastInsertRowid);
      const 机构设备结果 = 数据库
        .prepare(`
          INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
          VALUES (?, ?, ?, ?)
        `)
        .run(租户编号, 全局设备编号, 固定写入时间, 固定写入时间);
      const 机构设备编号 = Number(机构设备结果.lastInsertRowid);
      const 患者结果 = 数据库
        .prepare(`
          INSERT INTO patients (
            tenant_id, tenant_device_id, device_mac, name, mobile, remark,
            is_placeholder, bound_at, recent_score, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, '', 0, ?, NULL, ?, ?)
        `)
        .run(
          租户编号,
          机构设备编号,
          场景.mac,
          `${场景.key}患者`,
          `1382300${String(场景列表.indexOf(场景) + 1).padStart(4, '0')}`,
          上海时间('2026-11-29'),
          固定写入时间,
          固定写入时间,
        );
      设备映射.set(场景.key, {
        机构设备编号,
        患者编号: Number(患者结果.lastInsertRowid),
      });
    }
    return { 租户编号, 设备映射, 报告列表: 场景列表.flatMap((场景) => 生成场景报告(场景)) };
  } finally {
    数据库.close();
  }
}

function 读取事件列表(数据库文件) {
  const 数据库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    const 表 = 数据库
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'abnormal_events'")
      .get();
    if (!表) return [];
    return 数据库
      .prepare(`
        SELECT id, tenant_id, patient_id, tenant_device_id, device_mac, rule_code,
               event_code, rule_name, hit_status, is_read, occur_time,
               idempotency_key, eval_date, source_report_id, evidence_json, detail
        FROM abnormal_events
        ORDER BY id ASC
      `)
      .all();
  } finally {
    数据库.close();
  }
}

let 纯报告编号 = 1;

function 构造纯报告(day, {
  sleepMinutes = 300,
  goBedMinute = 默认上床分钟,
  leaveBedMinute = 默认离床分钟,
  tibMinutes = 480,
  deepMinutes = 60,
  lightMinutes = 150,
  remMinutes = 30,
  wakeMinutes = null,
  includeStructure = true,
} = {}) {
  const 实际觉醒 = wakeMinutes ?? sleepMinutes - deepMinutes - lightMinutes - remMinutes;
  return {
    id: 纯报告编号++,
    day,
    mac: 'PURE00000023',
    timeZone: 'Asia/Shanghai',
    goBedMs: 本地分钟毫秒(day, goBedMinute ?? 0),
    leaveBedMs: 本地分钟毫秒(day, leaveBedMinute ?? 0),
    sleepStartMs: 本地分钟毫秒(day, goBedMinute ?? 0),
    sleepEndMs: 本地分钟毫秒(day, goBedMinute ?? 0) + sleepMinutes * 60_000,
    goBedMinute,
    leaveBedMinute,
    durationMinutes: sleepMinutes,
    sleepMinutes,
    tibMinutes,
    wakeMinutes: includeStructure ? 实际觉醒 : null,
    deepMinutes: includeStructure ? deepMinutes : null,
    lightMinutes: includeStructure ? lightMinutes : null,
    remMinutes: includeStructure ? remMinutes : null,
    heartRate: { mean: 60, validMinutes: 180, coverage: 1 },
    respiratoryRate: { mean: 15, validMinutes: 180, coverage: 1 },
  };
}

function 构造纯历史({ 基础 = {}, 偏移覆盖 = {}, 数量 = 34 } = {}) {
  return Array.from({ length: 数量 }, (_, 索引) => {
    const 偏移 = -(索引 + 1);
    return 构造纯报告(偏移日期(计算日, 偏移), {
      ...基础,
      ...(偏移覆盖[String(偏移)] ?? {}),
    });
  });
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket23-'));
let 并发目录;
let 存储;
try {
  const 数据库文件 = path.join(临时目录, 'tcm.sqlite');
  const 报告文件 = path.join(临时目录, 'app-sleep-reports.json');
  存储 = 创建数据存储(临时目录);
  存储.关闭();
  存储 = null;
  const 夹具 = 写入夹具(数据库文件);
  await writeFile(
    报告文件,
    JSON.stringify({ schemaVersion: 1, generatedAt: 固定写入时间, reports: 夹具.报告列表 }),
    'utf8',
  );
  存储 = 创建数据存储(临时目录);
  let 首次结果;
  let 重复结果;
  let 事件列表;
  try {
    首次结果 = await 运行规则任务({ 数据存储: 存储, 现在: 执行时间, 报告来源: 报告文件 });
    重复结果 = await 运行规则任务({ 数据存储: 存储, 现在: 执行时间, 报告来源: 报告文件 });
    事件列表 = 读取事件列表(数据库文件);
  } finally {
    存储.关闭();
    存储 = null;
  }

  assert.deepEqual(首次结果.failures, []);
  assert.equal(首次结果.createdEvents, 5, '命中场景应生成 2 条 H13 和 3 条 H14');
  assert.equal(首次结果.duplicateEvents, 0);
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 5);
  assert.deepEqual(重复结果.failures, []);
  assert.equal(事件列表.length, 5, '重复执行后每个命中规则仍只能有一条事件');

  const 评估映射 = new Map(
    首次结果.evaluations.map((项) => [`${项.tenantDeviceId}:${项.ruleCode}`, 项]),
  );
  for (const 场景 of 场景列表) {
    const 设备 = 夹具.设备映射.get(场景.key);
    for (const [规则编号, 期望状态] of Object.entries(场景.expect)) {
      const 评估 = 评估映射.get(`${设备.机构设备编号}:${规则编号}`);
      assert.ok(评估, `${场景.key} 缺少 ${规则编号} 评估结果`);
      assert.equal(评估.state, 期望状态, `${场景.key} 的 ${规则编号} 状态错误`);
    }
  }

  const 规则期望 = {
    H13: { eventCode: '5113', ruleName: '夜间节律变化', branchCount: 2 },
    H14: { eventCode: '5114', ruleName: '睡眠结构变化', branchCount: 6 },
  };
  for (const 事件 of 事件列表) {
    const 规则 = 规则期望[事件.rule_code];
    assert.ok(规则, `不应生成其他规则事件：${事件.rule_code}`);
    assert.equal(事件.event_code, 规则.eventCode);
    assert.equal(事件.rule_name, 规则.ruleName);
    assert.equal(事件.hit_status, 'HIT');
    assert.equal(事件.is_read, 0);
    assert.equal(事件.occur_time, '2026-12-28T12:00:00.000+08:00');
    const 设备项 = [...夹具.设备映射.values()].find(
      (项) => 项.机构设备编号 === 事件.tenant_device_id,
    );
    assert.ok(设备项);
    assert.equal(事件.patient_id, 设备项.患者编号);
    assert.equal(
      事件.idempotency_key,
      `RULE:${设备项.患者编号}:${设备项.机构设备编号}:20261228:${事件.rule_code}`,
    );
    const 证据 = JSON.parse(事件.evidence_json);
    assert.equal(证据.branches.length, 规则.branchCount);
    assert.ok(证据.breaches.length >= 1);
    assert.ok(证据.branches.some((项) => 项.met === true));
    assert.match(事件.detail, new RegExp(`${事件.rule_code} ${规则.ruleName}`));
  }

  const H13设备 = 夹具.设备映射.get('H13-跨午夜中点推迟等于60分钟');
  const H13事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === H13设备.机构设备编号 && 事件.rule_code === 'H13',
  );
  const H13证据 = JSON.parse(H13事件.evidence_json);
  const H13分支 = H13证据.branches.find((项) => 项.tag === 'M:1:60:7');
  assert.equal(H13分支.met, true);
  assert.equal(H13分支.recent[0], 50);
  近似相等(H13分支.baseline, 1430);
  近似相等(H13分支.delta[0], 60);

  const H14深睡设备 = 夹具.设备映射.get('H14-深睡五晚上升等于8个百分点');
  const H14深睡事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H14深睡设备.机构设备编号 && 事件.rule_code === 'H14',
  );
  const H14深睡证据 = JSON.parse(H14深睡事件.evidence_json);
  assert.equal(H14深睡证据.branches.find((项) => 项.tag === 'D:1:8:7').met, true);

  const { 评估H13, 评估H14, 规范化睡眠报告 } = await import('../../server/sleepRuleTask.js');
  assert.equal(typeof 评估H13, 'function');
  assert.equal(typeof 评估H14, 'function');
  assert.equal(typeof 规范化睡眠报告, 'function');

  const 规范化样例 = 规范化睡眠报告(构造睡眠报告({ id: 9999, mac: 'AABBCCDDEEFF', day: 计算日 }));
  assert.equal(规范化样例.goBedMinute, 1380);
  assert.equal(规范化样例.leaveBedMinute, 420);
  assert.equal(规范化样例.wakeMinutes, 60);
  assert.equal(规范化样例.deepMinutes, 60);
  assert.equal(规范化样例.lightMinutes, 150);
  assert.equal(规范化样例.remMinutes, 30);

  const 节律基础 = { goBedMinute: 1380, leaveBedMinute: 420 };
  const 节律推迟覆盖 = {
    '-4': { goBedMinute: 0, leaveBedMinute: 480 },
    '-3': { goBedMinute: 0, leaveBedMinute: 480 },
    '-2': { goBedMinute: 0, leaveBedMinute: 480 },
    '-1': { goBedMinute: 0, leaveBedMinute: 480 },
  };
  const H13五晚 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({ 基础: 节律基础, 偏移覆盖: 节律推迟覆盖 }),
      构造纯报告(计算日, { goBedMinute: 0, leaveBedMinute: 480 }),
    ],
  });
  assert.equal(H13五晚.state, 'HIT');
  assert.equal(H13五晚.evidence.find((项) => 项.tag === 'M:1:60:7').met, true);
  近似相等(H13五晚.evidence.find((项) => 项.tag === 'M:1:60:7').delta[0], 60);

  const H13四晚 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({
        基础: 节律基础,
        偏移覆盖: {
          '-3': { goBedMinute: 0, leaveBedMinute: 480 },
          '-2': { goBedMinute: 0, leaveBedMinute: 480 },
          '-1': { goBedMinute: 0, leaveBedMinute: 480 },
        },
      }),
      构造纯报告(计算日, { goBedMinute: 0, leaveBedMinute: 480 }),
    ],
  });
  assert.equal(H13四晚.state, 'MISS');

  const H13当前未命中 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({
        基础: 节律基础,
        偏移覆盖: {
          '-6': { goBedMinute: 0, leaveBedMinute: 480 },
          '-5': { goBedMinute: 0, leaveBedMinute: 480 },
          '-4': { goBedMinute: 0, leaveBedMinute: 480 },
          '-3': { goBedMinute: 0, leaveBedMinute: 480 },
          '-2': { goBedMinute: 0, leaveBedMinute: 480 },
          '-1': { goBedMinute: 0, leaveBedMinute: 480 },
        },
      }),
      构造纯报告(计算日),
    ],
  });
  assert.equal(H13当前未命中.state, 'MISS');

  const H13方向混合 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({
        基础: 节律基础,
        偏移覆盖: {
          '-5': { goBedMinute: 1320, leaveBedMinute: 360 },
          '-4': { goBedMinute: 1320, leaveBedMinute: 360 },
          '-3': { goBedMinute: 0, leaveBedMinute: 480 },
          '-2': { goBedMinute: 0, leaveBedMinute: 480 },
          '-1': { goBedMinute: 0, leaveBedMinute: 480 },
        },
      }),
      构造纯报告(计算日, { goBedMinute: 0, leaveBedMinute: 480 }),
    ],
  });
  assert.equal(H13方向混合.state, 'MISS');

  const H13环形 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({
        基础: { goBedMinute: 1200, leaveBedMinute: 220 },
        偏移覆盖: {
          '-4': { goBedMinute: 1260, leaveBedMinute: 280 },
          '-3': { goBedMinute: 1260, leaveBedMinute: 280 },
          '-2': { goBedMinute: 1260, leaveBedMinute: 280 },
          '-1': { goBedMinute: 1260, leaveBedMinute: 280 },
        },
      }),
      构造纯报告(计算日, { goBedMinute: 1260, leaveBedMinute: 280 }),
    ],
  });
  assert.equal(H13环形.state, 'HIT');
  assert.equal(H13环形.evidence.find((项) => 项.tag === 'M:1:60:7').recent[0], 50);
  近似相等(H13环形.evidence.find((项) => 项.tag === 'M:1:60:7').baseline, 1430);
  近似相等(H13环形.evidence.find((项) => 项.tag === 'M:1:60:7').delta[0], 60);

  const H13无效 = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({ 基础: 节律基础 }),
      构造纯报告(计算日, { goBedMinute: null, leaveBedMinute: 420 }),
    ],
  });
  assert.equal(H13无效.state, 'UNKNOWN');
  assert.equal(评估H13({ 计算日, 报告列表: 构造纯历史({ 基础: 节律基础 }) }).state, 'UNKNOWN');

  const 构造H14五晚场景 = (当前覆盖) => {
    const 历史覆盖 = {};
    for (let 偏移 = -4; 偏移 <= -1; 偏移 += 1) 历史覆盖[String(偏移)] = 当前覆盖;
    return 评估H14({
      计算日,
      报告列表: [
        ...构造纯历史({ 偏移覆盖: 历史覆盖 }),
        构造纯报告(计算日, 当前覆盖),
      ],
    });
  };

  const H14深睡上升 = 构造H14五晚场景({ deepMinutes: 84, wakeMinutes: 36 });
  const H14深睡下降 = 构造H14五晚场景({ deepMinutes: 36, wakeMinutes: 84 });
  const H14浅睡上升 = 构造H14五晚场景({ lightMinutes: 186, wakeMinutes: 24 });
  const H14浅睡下降 = 构造H14五晚场景({ lightMinutes: 114, wakeMinutes: 96 });
  const H14_REM上升 = 构造H14五晚场景({ remMinutes: 54, wakeMinutes: 36 });
  const H14_REM下降 = 构造H14五晚场景({ remMinutes: 6, wakeMinutes: 84 });
  assert.equal(H14深睡上升.state, 'HIT');
  assert.equal(H14深睡上升.evidence.find((项) => 项.tag === 'D:1:8:7').met, true);
  assert.equal(H14深睡下降.state, 'HIT');
  assert.equal(H14深睡下降.evidence.find((项) => 项.tag === 'D:-1:8:7').met, true);
  assert.equal(H14浅睡上升.state, 'HIT');
  assert.equal(H14浅睡上升.evidence.find((项) => 项.tag === 'L:1:12:7').met, true);
  assert.equal(H14浅睡下降.state, 'HIT');
  assert.equal(H14浅睡下降.evidence.find((项) => 项.tag === 'L:-1:12:7').met, true);
  assert.equal(H14_REM上升.state, 'HIT');
  assert.equal(H14_REM上升.evidence.find((项) => 项.tag === 'R:1:8:7').met, true);
  assert.equal(H14_REM下降.state, 'HIT');
  assert.equal(H14_REM下降.evidence.find((项) => 项.tag === 'R:-1:8:7').met, true);

  const H14四晚 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史({
        偏移覆盖: {
          '-3': { deepMinutes: 84, wakeMinutes: 36 },
          '-2': { deepMinutes: 84, wakeMinutes: 36 },
          '-1': { deepMinutes: 84, wakeMinutes: 36 },
        },
      }),
      构造纯报告(计算日, { deepMinutes: 84, wakeMinutes: 36 }),
    ],
  });
  assert.equal(H14四晚.state, 'MISS');

  const H14当前未命中 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史({
        偏移覆盖: {
          '-6': { deepMinutes: 84, wakeMinutes: 36 },
          '-5': { deepMinutes: 84, wakeMinutes: 36 },
          '-4': { deepMinutes: 84, wakeMinutes: 36 },
          '-3': { deepMinutes: 84, wakeMinutes: 36 },
          '-2': { deepMinutes: 84, wakeMinutes: 36 },
          '-1': { deepMinutes: 84, wakeMinutes: 36 },
        },
      }),
      构造纯报告(计算日),
    ],
  });
  assert.equal(H14当前未命中.state, 'MISS');

  const H14方向混合 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史({
        偏移覆盖: {
          '-5': { deepMinutes: 36, wakeMinutes: 84 },
          '-4': { deepMinutes: 36, wakeMinutes: 84 },
          '-3': { deepMinutes: 84, wakeMinutes: 36 },
          '-2': { deepMinutes: 84, wakeMinutes: 36 },
          '-1': { deepMinutes: 84, wakeMinutes: 36 },
        },
      }),
      构造纯报告(计算日, { deepMinutes: 84, wakeMinutes: 36 }),
    ],
  });
  assert.equal(H14方向混合.state, 'MISS');

  const H14混合指标 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史({
        偏移覆盖: {
          '-5': { lightMinutes: 186, wakeMinutes: 24 },
          '-4': { remMinutes: 54, wakeMinutes: 36 },
          '-3': { deepMinutes: 84, wakeMinutes: 36 },
          '-2': { lightMinutes: 186, wakeMinutes: 24 },
          '-1': { remMinutes: 54, wakeMinutes: 36 },
        },
      }),
      构造纯报告(计算日, { deepMinutes: 84, wakeMinutes: 36 }),
    ],
  });
  assert.equal(H14混合指标.state, 'MISS');

  const H14结构误差 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史(),
      构造纯报告(计算日, {
        deepMinutes: 60.1,
        lightMinutes: 150,
        remMinutes: 30,
        wakeMinutes: 60,
      }),
    ],
  });
  assert.equal(H14结构误差.state, 'UNKNOWN');

  const H14睡眠不足 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史(),
      构造纯报告(计算日, {
        sleepMinutes: 239,
        tibMinutes: 480,
        deepMinutes: 60,
        lightMinutes: 150,
        remMinutes: 30,
        wakeMinutes: 0,
      }),
    ],
  });
  assert.equal(H14睡眠不足.state, 'UNKNOWN');

  const H14结构缺失 = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史(),
      构造纯报告(计算日, { includeStructure: false }),
    ],
  });
  assert.equal(H14结构缺失.state, 'UNKNOWN');
  assert.equal(评估H14({ 计算日, 报告列表: 构造纯历史() }).state, 'UNKNOWN');

  const 节律波动覆盖 = {};
  const 节律模式 = [
    { goBedMinute: 1320, leaveBedMinute: 360 },
    { goBedMinute: 1350, leaveBedMinute: 390 },
    { goBedMinute: 1410, leaveBedMinute: 450 },
    { goBedMinute: 0, leaveBedMinute: 480 },
  ];
  for (let 索引 = 0; 索引 < 28; 索引 += 1) {
    节律波动覆盖[String(-(7 + 索引))] = 节律模式[索引 % 节律模式.length];
  }
  for (let 偏移 = -4; 偏移 <= -1; 偏移 += 1) {
    节律波动覆盖[String(偏移)] = { goBedMinute: 10, leaveBedMinute: 490 };
  }
  const H13_MAD = 评估H13({
    计算日,
    报告列表: [
      ...构造纯历史({ 偏移覆盖: 节律波动覆盖 }),
      构造纯报告(计算日, { goBedMinute: 10, leaveBedMinute: 490 }),
    ],
  });
  const H13_MAD分支 = H13_MAD.evidence.find((项) => 项.tag === 'M:1:60:7');
  assert.ok(H13_MAD分支.limit > 60, 'H13 七天窗口门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H13_MAD.state, 'MISS');

  const 结构波动覆盖 = {};
  const 深睡模式 = [36, 60, 84, 108];
  for (let 索引 = 0; 索引 < 28; 索引 += 1) {
    结构波动覆盖[String(-(7 + 索引))] = { deepMinutes: 深睡模式[索引 % 4] };
  }
  for (let 偏移 = -4; 偏移 <= -1; 偏移 += 1) {
    结构波动覆盖[String(偏移)] = { deepMinutes: 102, wakeMinutes: 18 };
  }
  const H14_MAD = 评估H14({
    计算日,
    报告列表: [
      ...构造纯历史({ 偏移覆盖: 结构波动覆盖 }),
      构造纯报告(计算日, { deepMinutes: 102, wakeMinutes: 18 }),
    ],
  });
  const H14_MAD分支 = H14_MAD.evidence.find((项) => 项.tag === 'D:1:8:7');
  assert.ok(H14_MAD分支.limit > 8, 'H14 七天窗口门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H14_MAD.state, 'MISS');

  并发目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket23-concurrent-'));
  const 并发数据库文件 = path.join(并发目录, 'tcm.sqlite');
  const 并发报告文件 = path.join(并发目录, 'app-sleep-reports.json');
  const 初始化并发存储 = 创建数据存储(并发目录);
  初始化并发存储.关闭();
  const 并发夹具 = 写入夹具(并发数据库文件);
  await writeFile(
    并发报告文件,
    JSON.stringify({
      schemaVersion: 1,
      generatedAt: 固定写入时间,
      reports: 并发夹具.报告列表,
    }),
    'utf8',
  );
  const 并发存储甲 = 创建数据存储(并发目录);
  const 并发存储乙 = 创建数据存储(并发目录);
  let 并发结果甲;
  let 并发结果乙;
  try {
    [并发结果甲, 并发结果乙] = await Promise.all([
      运行规则任务({ 数据存储: 并发存储甲, 现在: 执行时间, 报告来源: 并发报告文件 }),
      运行规则任务({ 数据存储: 并发存储乙, 现在: 执行时间, 报告来源: 并发报告文件 }),
    ]);
  } finally {
    并发存储甲.关闭();
    并发存储乙.关闭();
  }
  assert.deepEqual(并发结果甲.failures, []);
  assert.deepEqual(并发结果乙.failures, []);
  assert.equal(并发结果甲.createdEvents + 并发结果乙.createdEvents, 5);
  assert.equal(并发结果甲.duplicateEvents + 并发结果乙.duplicateEvents, 5);
  assert.equal(读取事件列表(并发数据库文件).length, 5);

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
  if (并发目录) await rm(并发目录, { recursive: true, force: true });
}
