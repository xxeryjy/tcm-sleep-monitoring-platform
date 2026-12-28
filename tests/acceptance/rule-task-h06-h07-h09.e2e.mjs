import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 运行规则任务, 规范化睡眠报告 } from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 21：H06、H07、H09 睡眠时长与连续性';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';
const 目标规则 = new Set(['H06', 'H07', 'H09']);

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

function 构造睡眠报告({
  id,
  mac,
  day,
  sleepMinutes = 300,
  tibMinutes = 500,
  heartRate = 60,
  respiratory = 15,
}) {
  const 入睡毫秒 = Date.parse(`${day}T22:00:00.000+08:00`);
  const 睡醒毫秒 = 入睡毫秒 + sleepMinutes * 60 * 1000;
  const 离床毫秒 = 入睡毫秒 + tibMinutes * 60 * 1000;
  const 采样点数 = Math.max(1, Math.round(Math.min(sleepMinutes, 1440)));
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 9300 + id,
    device_name: 'Ticket21规则验证设备',
    user_id: 1,
    go_bed: 入睡毫秒,
    leave_bed: 离床毫秒,
    sleep_start: 入睡毫秒,
    sleep_end: 睡醒毫秒,
    duration: sleepMinutes * 60,
    version: 1,
    type: 1,
    deleted: false,
    create_time: `${day}T00:00:00.000Z`,
    detail: {
      goBed: Math.floor(入睡毫秒 / 1000),
      sep: 60,
      sleepStart: Math.floor(入睡毫秒 / 1000),
      sleepEnd: Math.floor(睡醒毫秒 / 1000),
      heartRate: Array.from({ length: 采样点数 }, () => heartRate),
      respiratory: Array.from({ length: 采样点数 }, () => respiratory),
    },
  };
}

const 场景列表 = [
  {
    key: 'H06-单晚增加等于120分钟',
    mac: '210000000001',
    overrides: {
      0: { sleepMinutes: 420, tibMinutes: 700, heartRate: 60 },
    },
    expect: { H06: 'HIT', H07: 'MISS', H09: 'MISS' },
  },
  {
    key: 'H06-连续两晚增加等于90分钟',
    mac: '210000000002',
    overrides: {
      '-1': { sleepMinutes: 390, tibMinutes: 650 },
      0: { sleepMinutes: 390, tibMinutes: 650 },
    },
    expect: { H06: 'HIT', H07: 'MISS', H09: 'MISS' },
  },
  {
    key: 'H06-连续两晚方向不一致',
    mac: '210000000003',
    overrides: {
      '-1': { sleepMinutes: 390, tibMinutes: 650 },
      0: { sleepMinutes: 389, tibMinutes: 650 },
    },
    expect: { H06: 'MISS', H07: 'MISS', H09: 'MISS' },
  },
  {
    key: 'H07-单晚减少等于120分钟',
    mac: '210000000004',
    overrides: {
      0: { sleepMinutes: 180, tibMinutes: 300, heartRate: 60 },
    },
    expect: { H06: 'MISS', H07: 'HIT', H09: 'MISS' },
  },
  {
    key: 'H07-连续两晚减少等于90分钟',
    mac: '210000000005',
    overrides: {
      '-1': { sleepMinutes: 210, tibMinutes: 350 },
      0: { sleepMinutes: 210, tibMinutes: 350 },
    },
    expect: { H06: 'MISS', H07: 'HIT', H09: 'MISS' },
  },
  {
    key: 'H07-连续两晚方向不一致',
    mac: '210000000006',
    overrides: {
      '-1': { sleepMinutes: 210, tibMinutes: 350 },
      0: { sleepMinutes: 211, tibMinutes: 350 },
    },
    expect: { H06: 'MISS', H07: 'MISS', H09: 'MISS' },
  },
  {
    key: 'H09-单晚下降等于12个百分点',
    mac: '210000000007',
    基础: { sleepMinutes: 240, tibMinutes: 400, heartRate: 60 },
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 500, heartRate: 60 },
    },
    expect: { H06: 'MISS', H07: 'MISS', H09: 'HIT' },
  },
  {
    key: 'H09-连续两晚下降等于8个百分点',
    mac: '210000000008',
    基础: { sleepMinutes: 240, tibMinutes: 500, heartRate: 60 },
    overrides: {
      '-1': { sleepMinutes: 240, tibMinutes: 600 },
      0: { sleepMinutes: 240, tibMinutes: 600 },
    },
    expect: { H06: 'MISS', H07: 'MISS', H09: 'HIT' },
  },
  {
    key: 'H09-两晚方向不一致',
    mac: '210000000009',
    基础: { sleepMinutes: 240, tibMinutes: 500, heartRate: 60 },
    overrides: {
      '-1': { sleepMinutes: 240, tibMinutes: 600 },
      0: { sleepMinutes: 240, tibMinutes: 450 },
    },
    expect: { H06: 'MISS', H07: 'MISS', H09: 'MISS' },
  },
  {
    key: 'H09-睡眠效率无效',
    mac: '210000000010',
    overrides: {
      0: { sleepMinutes: 300, tibMinutes: 250, heartRate: 60 },
    },
    expect: { H06: 'UNKNOWN', H07: 'UNKNOWN', H09: 'UNKNOWN' },
  },
  {
    key: '睡眠时长无效',
    mac: '210000000011',
    overrides: {
      0: { sleepMinutes: 2000, tibMinutes: 1000, heartRate: 60 },
    },
    expect: { H06: 'UNKNOWN', H07: 'UNKNOWN', H09: 'UNKNOWN' },
  },
];

let 报告编号 = 1;

function 生成场景报告(场景) {
  const 基础 = 场景.基础 ?? {};
  const 报告 = [];
  for (let 偏移 = -29; 偏移 <= -1; 偏移 += 1) {
    const 覆盖 = 场景.overrides?.[String(偏移)] ?? {};
    报告.push(
      构造睡眠报告({
        id: 报告编号++,
        mac: 场景.mac,
        day: 偏移日期(计算日, 偏移),
        sleepMinutes: 覆盖.sleepMinutes ?? 基础.sleepMinutes ?? 300,
        tibMinutes: 覆盖.tibMinutes ?? 基础.tibMinutes ?? 500,
        heartRate: 覆盖.heartRate ?? 基础.heartRate ?? 60,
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
      tibMinutes: 当前覆盖.tibMinutes ?? 基础.tibMinutes ?? 500,
      heartRate: 当前覆盖.heartRate ?? 基础.heartRate ?? 60,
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
        ) VALUES ('Ticket21规则验证中心', '二十一', 'logo.png', '验证联系人', '13800021000',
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
          VALUES (?, 'T21', ?, ?, ?, ?)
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
          `1382100${String(场景列表.indexOf(场景) + 1).padStart(4, '0')}`,
          上海时间('2026-11-29'),
          固定写入时间,
          固定写入时间,
        );
      设备映射.set(场景.key, {
        机构设备编号,
        患者编号: Number(患者结果.lastInsertRowid),
      });
    }
    const 报告列表 = 场景列表.flatMap((场景) => 生成场景报告(场景));
    return { 租户编号, 设备映射, 报告列表 };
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

function 构造纯报告({
  id = 1,
  day,
  sleepMinutes = 300,
  tibMinutes = 500,
  heartRate = 60,
}) {
  return 规范化睡眠报告(
    构造睡眠报告({
      id,
      mac: 'PURE00000021',
      day,
      sleepMinutes,
      tibMinutes,
      heartRate,
    }),
  );
}

function 构造稳定历史(数量 = 29) {
  return Array.from({ length: 数量 }, (_, 索引) =>
    构造纯报告({
      id: 索引 + 1,
      day: 偏移日期(计算日, -(索引 + 1)),
    }),
  );
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket21-'));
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
    首次结果 = await 运行规则任务({
      数据存储: 存储,
      现在: 执行时间,
      报告来源: 报告文件,
    });
    重复结果 = await 运行规则任务({
      数据存储: 存储,
      现在: 执行时间,
      报告来源: 报告文件,
    });
    事件列表 = 读取事件列表(数据库文件);
  } finally {
    存储.关闭();
    存储 = null;
  }

  assert.deepEqual(首次结果.failures, []);
  assert.equal(首次结果.createdEvents, 6, '命中场景应生成 2 条 H06、2 条 H07 和 2 条 H09');
  assert.equal(首次结果.duplicateEvents, 0);
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 6);
  assert.deepEqual(重复结果.failures, []);
  assert.equal(事件列表.length, 6, '重复执行后每个命中规则仍只能有一条事件');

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
    H06: { eventCode: '5106', ruleName: '睡眠时间突然延长', branchCount: 2 },
    H07: { eventCode: '5107', ruleName: '睡眠时间突然减少', branchCount: 2 },
    H09: { eventCode: '5109', ruleName: '睡眠连续性下降', branchCount: 2 },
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

  const H06连续设备 = 夹具.设备映射.get('H06-连续两晚增加等于90分钟');
  const H06连续事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H06连续设备.机构设备编号 && 事件.rule_code === 'H06',
  );
  const H06连续证据 = JSON.parse(H06连续事件.evidence_json);
  assert.equal(H06连续证据.branches.find((项) => 项.tag === 'S:1:120:1').met, false);
  assert.equal(H06连续证据.branches.find((项) => 项.tag === 'S:1:90:2').met, true);
  assert.deepEqual(H06连续证据.branches.find((项) => 项.tag === 'S:1:90:2').delta, [90, 90]);

  const H07连续设备 = 夹具.设备映射.get('H07-连续两晚减少等于90分钟');
  const H07连续事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H07连续设备.机构设备编号 && 事件.rule_code === 'H07',
  );
  const H07连续证据 = JSON.parse(H07连续事件.evidence_json);
  assert.equal(H07连续证据.branches.find((项) => 项.tag === 'S:-1:120:1').met, false);
  assert.equal(H07连续证据.branches.find((项) => 项.tag === 'S:-1:90:2').met, true);
  assert.deepEqual(H07连续证据.branches.find((项) => 项.tag === 'S:-1:90:2').delta, [-90, -90]);

  const H09单晚设备 = 夹具.设备映射.get('H09-单晚下降等于12个百分点');
  const H09单晚事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H09单晚设备.机构设备编号 && 事件.rule_code === 'H09',
  );
  const H09单晚证据 = JSON.parse(H09单晚事件.evidence_json);
  const H09单晚分支 = H09单晚证据.branches.find((项) => 项.tag === 'E:-1:12:1');
  assert.equal(H09单晚分支.met, true);
  近似相等(H09单晚分支.recent[0], 48);
  近似相等(H09单晚分支.baseline, 60);

  const H09连续设备 = 夹具.设备映射.get('H09-连续两晚下降等于8个百分点');
  const H09连续事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H09连续设备.机构设备编号 && 事件.rule_code === 'H09',
  );
  const H09连续证据 = JSON.parse(H09连续事件.evidence_json);
  assert.equal(H09连续证据.branches.find((项) => 项.tag === 'E:-1:12:1').met, false);
  assert.equal(H09连续证据.branches.find((项) => 项.tag === 'E:-1:8:2').met, true);
  const H09连续差值 = H09连续证据.branches.find((项) => 项.tag === 'E:-1:8:2').delta;
  近似相等(H09连续差值[0], -8);
  近似相等(H09连续差值[1], -8);

  const { 评估H06, 评估H07, 评估H09 } = await import('../../server/sleepRuleTask.js');
  assert.equal(typeof 评估H06, 'function');
  assert.equal(typeof 评估H07, 'function');
  assert.equal(typeof 评估H09, 'function');

  const 缺测历史 = 构造稳定历史();
  assert.equal(评估H06({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');
  assert.equal(评估H07({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');
  assert.equal(评估H09({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');

  const 波动序列 = [240, 300, 360, 420].flatMap((值) => Array(7).fill(值));
  const 波动历史 = Array.from({ length: 29 }, (_, 索引) =>
    构造纯报告({
      id: 5000 + 索引,
      day: 偏移日期(计算日, -(索引 + 1)),
      sleepMinutes: 波动序列[索引 % 波动序列.length],
      tibMinutes: 500,
    }),
  );

  const H06_MAD = 评估H06({
    计算日,
    报告列表: [
      ...波动历史,
      构造纯报告({ id: 6001, day: 计算日, sleepMinutes: 450, tibMinutes: 750 }),
    ],
  });
  const H06单晚 = H06_MAD.evidence.find((项) => 项.tag === 'S:1:120:1');
  const H06连续 = H06_MAD.evidence.find((项) => 项.tag === 'S:1:90:2');
  assert.ok(H06单晚.limit > 120, 'H06 单晚门槛应被 2 倍 MAD 抬高');
  assert.ok(H06连续.limit > 90, 'H06 连续两晚门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H06_MAD.state, 'MISS');

  const H07_MAD = 评估H07({
    计算日,
    报告列表: [
      ...波动历史,
      构造纯报告({ id: 6002, day: 计算日, sleepMinutes: 210, tibMinutes: 350 }),
    ],
  });
  const H07单晚 = H07_MAD.evidence.find((项) => 项.tag === 'S:-1:120:1');
  const H07连续 = H07_MAD.evidence.find((项) => 项.tag === 'S:-1:90:2');
  assert.ok(H07单晚.limit > 120, 'H07 单晚门槛应被 2 倍 MAD 抬高');
  assert.ok(H07连续.limit > 90, 'H07 连续两晚门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H07_MAD.state, 'MISS');

  const H09_MAD = 评估H09({
    计算日,
    报告列表: [
      ...波动历史,
      构造纯报告({ id: 6003, day: 计算日, sleepMinutes: 240, tibMinutes: 600 }),
    ],
  });
  const H09单晚 = H09_MAD.evidence.find((项) => 项.tag === 'E:-1:12:1');
  const H09连续 = H09_MAD.evidence.find((项) => 项.tag === 'E:-1:8:2');
  assert.ok(H09单晚.limit > 12, 'H09 单晚门槛应被 2 倍 MAD 抬高');
  assert.ok(H09连续.limit > 8, 'H09 连续两晚门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H09_MAD.state, 'MISS');

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
}
