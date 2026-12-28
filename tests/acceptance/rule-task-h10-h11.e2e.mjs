import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 运行规则任务 } from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 22：H10、H11 作息变化与持续性身体状态';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';
const 目标规则 = new Set(['H10', 'H11']);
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
  heartRate = 60,
  respiratory = 15,
  heartPoints = null,
}) {
  const 上床毫秒 = 本地分钟毫秒(day, goBedMinute);
  const 入睡毫秒 = 上床毫秒;
  const 睡醒毫秒 = 入睡毫秒 + sleepMinutes * 60 * 1000;
  let 离床毫秒 = 本地分钟毫秒(day, leaveBedMinute);
  if (离床毫秒 <= 上床毫秒) 离床毫秒 += 24 * 60 * 60 * 1000;
  const 采样点数 = heartPoints ?? Math.max(1, Math.round(sleepMinutes));
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 9400 + id,
    device_name: 'Ticket22规则验证设备',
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
    detail: {
      goBed: Math.floor(上床毫秒 / 1000),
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
    key: 'H10-上床跨午夜推迟90分钟',
    mac: '220000000001',
    overrides: {
      0: { goBedMinute: 30, leaveBedMinute: 420 },
    },
    expect: { H10: 'HIT', H11: 'MISS' },
  },
  {
    key: 'H10-上床跨午夜提前90分钟',
    mac: '220000000002',
    基础: { goBedMinute: 30, leaveBedMinute: 420 },
    overrides: {
      0: { goBedMinute: 1380, leaveBedMinute: 420 },
    },
    expect: { H10: 'HIT', H11: 'MISS' },
  },
  {
    key: 'H10-离床推迟90分钟',
    mac: '220000000003',
    基础: { goBedMinute: 1380, leaveBedMinute: 360 },
    overrides: {
      0: { goBedMinute: 1380, leaveBedMinute: 450 },
    },
    expect: { H10: 'HIT', H11: 'MISS' },
  },
  {
    key: 'H10-跨午夜未达门槛',
    mac: '220000000004',
    overrides: {
      0: { goBedMinute: 29, leaveBedMinute: 420 },
    },
    expect: { H10: 'MISS', H11: 'MISS' },
  },
  {
    key: 'H11-心率连续三晚上升等于4',
    mac: '220000000005',
    overrides: {
      '-2': { heartRate: 64 },
      '-1': { heartRate: 64 },
      0: { heartRate: 64 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-心率连续三晚下降等于4',
    mac: '220000000006',
    overrides: {
      '-2': { heartRate: 56 },
      '-1': { heartRate: 56 },
      0: { heartRate: 56 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-呼吸连续三晚上升等于1.5',
    mac: '220000000007',
    overrides: {
      '-2': { respiratory: 16.5 },
      '-1': { respiratory: 16.5 },
      0: { respiratory: 16.5 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-呼吸连续三晚下降等于1.5',
    mac: '220000000008',
    overrides: {
      '-2': { respiratory: 13.5 },
      '-1': { respiratory: 13.5 },
      0: { respiratory: 13.5 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-睡眠时长连续三晚增加等于60',
    mac: '220000000009',
    overrides: {
      '-2': { sleepMinutes: 360 },
      '-1': { sleepMinutes: 360 },
      0: { sleepMinutes: 360 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-睡眠时长连续三晚减少等于60',
    mac: '220000000010',
    overrides: {
      '-2': { sleepMinutes: 240 },
      '-1': { sleepMinutes: 240 },
      0: { sleepMinutes: 240 },
    },
    expect: { H10: 'MISS', H11: 'HIT' },
  },
  {
    key: 'H11-心率混合方向',
    mac: '220000000011',
    overrides: {
      '-2': { heartRate: 64 },
      '-1': { heartRate: 64 },
      0: { heartRate: 56 },
    },
    expect: { H10: 'MISS', H11: 'MISS' },
  },
  {
    key: 'H11-混合指标',
    mac: '220000000012',
    overrides: {
      '-2': { heartRate: 64 },
      '-1': { respiratory: 16.5 },
      0: { sleepMinutes: 360 },
    },
    expect: { H10: 'MISS', H11: 'MISS' },
  },
  {
    key: 'H11-中间一晚未命中',
    mac: '220000000013',
    overrides: {
      '-2': { heartRate: 64 },
      '-1': { heartRate: 63 },
      0: { heartRate: 64 },
    },
    expect: { H10: 'MISS', H11: 'MISS' },
  },
  {
    key: 'H11-当前心率无效',
    mac: '220000000014',
    overrides: {
      '-2': { heartRate: 64 },
      '-1': { heartRate: 64 },
      0: { heartRate: 64, heartPoints: 20 },
    },
    expect: { H10: 'MISS', H11: 'UNKNOWN' },
  },
];

let 报告编号 = 1;

function 生成场景报告(场景) {
  const 基础 = 场景.基础 ?? {};
  const 报告 = [];
  for (let 偏移 = -30; 偏移 <= -1; 偏移 += 1) {
    const 覆盖 = 场景.overrides?.[String(偏移)] ?? {};
    报告.push(
      构造睡眠报告({
        id: 报告编号++,
        mac: 场景.mac,
        day: 偏移日期(计算日, 偏移),
        sleepMinutes: 覆盖.sleepMinutes ?? 基础.sleepMinutes ?? 300,
        goBedMinute: 覆盖.goBedMinute ?? 基础.goBedMinute ?? 默认上床分钟,
        leaveBedMinute: 覆盖.leaveBedMinute ?? 基础.leaveBedMinute ?? 默认离床分钟,
        heartRate: 覆盖.heartRate ?? 基础.heartRate ?? 60,
        respiratory: 覆盖.respiratory ?? 基础.respiratory ?? 15,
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
      heartRate: 当前覆盖.heartRate ?? 基础.heartRate ?? 60,
      respiratory: 当前覆盖.respiratory ?? 基础.respiratory ?? 15,
      heartPoints: 当前覆盖.heartPoints ?? null,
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
        ) VALUES ('Ticket22规则验证中心', '二十二', 'logo.png', '验证联系人', '13800022000',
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
          VALUES (?, 'T22', ?, ?, ?, ?)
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
          `1382200${String(场景列表.indexOf(场景) + 1).padStart(4, '0')}`,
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

let 纯报告编号 = 1;

function 构造纯报告(day, {
  goBedMinute = 默认上床分钟,
  leaveBedMinute = 默认离床分钟,
  sleepMinutes = 300,
  tibMinutes = 480,
  heartRate = 60,
  respiratory = 15,
} = {}) {
  const 入睡毫秒 = Date.parse(`${day}T22:00:00.000+08:00`);
  return {
    id: 纯报告编号++,
    day,
    mac: 'PURE00000022',
    timeZone: 'Asia/Shanghai',
    goBedMs: 本地分钟毫秒(day, goBedMinute ?? 0),
    leaveBedMs: 本地分钟毫秒(day, leaveBedMinute ?? 0),
    sleepStartMs: 入睡毫秒,
    sleepEndMs: 入睡毫秒 + sleepMinutes * 60_000,
    goBedMinute,
    leaveBedMinute,
    durationMinutes: sleepMinutes,
    sleepMinutes,
    tibMinutes,
    heartRate: Number.isFinite(heartRate)
      ? { mean: heartRate, validMinutes: 180, coverage: 1 }
      : null,
    respiratoryRate: Number.isFinite(respiratory)
      ? { mean: respiratory, validMinutes: 180, coverage: 1 }
      : null,
  };
}

function 构造纯历史({ 基础 = {}, 偏移覆盖 = {}, 数量 = 30 } = {}) {
  return Array.from({ length: 数量 }, (_, 索引) => {
    const 偏移 = -(索引 + 1);
    return 构造纯报告(偏移日期(计算日, 偏移), {
      ...基础,
      ...(偏移覆盖[String(偏移)] ?? {}),
    });
  });
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket22-'));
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
  assert.equal(首次结果.createdEvents, 9, '命中场景应生成 3 条 H10 和 6 条 H11');
  assert.equal(首次结果.duplicateEvents, 0);
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 9);
  assert.deepEqual(重复结果.failures, []);
  assert.equal(事件列表.length, 9, '重复执行后每个命中规则仍只能有一条事件');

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
    H10: { eventCode: '5110', ruleName: '作息规律突然改变', branchCount: 4 },
    H11: { eventCode: '5111', ruleName: '持续性身体状态变化', branchCount: 6 },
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

  const H10设备 = 夹具.设备映射.get('H10-上床跨午夜推迟90分钟');
  const H10事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === H10设备.机构设备编号 && 事件.rule_code === 'H10',
  );
  const H10证据 = JSON.parse(H10事件.evidence_json);
  const H10分支 = H10证据.branches.find((项) => 项.tag === 'B:1:90:1');
  assert.equal(H10分支.met, true);
  assert.equal(H10分支.recent[0], 30);
  assert.equal(H10分支.baseline, 1380);
  近似相等(H10分支.delta[0], 90);

  const H11心率设备 = 夹具.设备映射.get('H11-心率连续三晚上升等于4');
  const H11心率事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H11心率设备.机构设备编号 && 事件.rule_code === 'H11',
  );
  const H11心率证据 = JSON.parse(H11心率事件.evidence_json);
  const H11心率分支 = H11心率证据.branches.find((项) => 项.tag === 'H:1:4:3');
  assert.equal(H11心率分支.met, true);
  assert.deepEqual(H11心率分支.delta, [4, 4, 4]);

  const { 评估H10, 评估H11 } = await import('../../server/sleepRuleTask.js');
  assert.equal(typeof 评估H10, 'function');
  assert.equal(typeof 评估H11, 'function');

  const 跨午夜小差历史 = 构造纯历史({
    基础: { goBedMinute: 1430, leaveBedMinute: 420 },
  });
  const 跨午夜小差 = 评估H10({
    计算日,
    报告列表: [
      ...跨午夜小差历史,
      构造纯报告(计算日, { goBedMinute: 10, leaveBedMinute: 420 }),
    ],
  });
  const 小差上床 = 跨午夜小差.evidence.find((项) => 项.tag === 'B:1:90:1');
  assert.equal(小差上床.recent[0], 10);
  assert.equal(小差上床.baseline, 1430);
  近似相等(小差上床.delta[0], 20);
  assert.equal(跨午夜小差.state, 'MISS');

  const 提前历史 = 构造纯历史({
    基础: { goBedMinute: 30, leaveBedMinute: 420 },
  });
  const 上床提前 = 评估H10({
    计算日,
    报告列表: [
      ...提前历史,
      构造纯报告(计算日, { goBedMinute: 1380, leaveBedMinute: 420 }),
    ],
  });
  assert.equal(上床提前.state, 'HIT');
  assert.equal(上床提前.evidence.find((项) => 项.tag === 'B:-1:90:1').met, true);

  const 离床历史 = 构造纯历史({
    基础: { goBedMinute: 1380, leaveBedMinute: 450 },
  });
  const 离床提前 = 评估H10({
    计算日,
    报告列表: [
      ...离床历史,
      构造纯报告(计算日, { goBedMinute: 1380, leaveBedMinute: 360 }),
    ],
  });
  assert.equal(离床提前.state, 'HIT');
  assert.equal(离床提前.evidence.find((项) => 项.tag === 'W:-1:90:1').met, true);

  const 无效时间 = 评估H10({
    计算日,
    报告列表: [
      ...构造纯历史(),
      构造纯报告(计算日, { goBedMinute: null, leaveBedMinute: 420 }),
    ],
  });
  assert.equal(无效时间.state, 'UNKNOWN');

  const H10不足 = 评估H10({
    计算日,
    报告列表: [
      ...构造纯历史({ 数量: 13 }),
      构造纯报告(计算日, { goBedMinute: 30, leaveBedMinute: 420 }),
    ],
  });
  assert.equal(H10不足.state, 'UNKNOWN');

  const 跨午夜波动序列 = [1380, 1425, 15, 60];
  const 跨午夜波动历史 = Array.from({ length: 29 }, (_, 索引) =>
    构造纯报告(偏移日期(计算日, -(索引 + 1)), {
      goBedMinute: 跨午夜波动序列[索引 % 跨午夜波动序列.length],
      leaveBedMinute: 420,
    }),
  );
  const H10_MAD = 评估H10({
    计算日,
    报告列表: [
      ...跨午夜波动历史,
      构造纯报告(计算日, { goBedMinute: 90, leaveBedMinute: 420 }),
    ],
  });
  const H10翻身 = H10_MAD.evidence.find((项) => 项.tag === 'B:1:90:1');
  assert.ok(H10翻身.limit > 90, 'H10 环形门槛应被 2 倍 MAD 抬高');
  assert.equal(H10_MAD.state, 'MISS');

  assert.equal(评估H10({ 计算日, 报告列表: 构造纯历史() }).state, 'UNKNOWN');
  assert.equal(评估H11({ 计算日, 报告列表: 构造纯历史() }).state, 'UNKNOWN');

  const H11稳定历史 = 构造纯历史();
  const 构造三晚历史 = (偏移覆盖) => 构造纯历史({ 偏移覆盖 });

  const H11心率上升 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({
        '-2': { heartRate: 64 },
        '-1': { heartRate: 64 },
      }),
      构造纯报告(计算日, { heartRate: 64 }),
    ],
  });
  assert.equal(H11心率上升.state, 'HIT');
  assert.deepEqual(H11心率上升.evidence.find((项) => 项.tag === 'H:1:4:3').delta, [4, 4, 4]);

  const H11心率下降 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({
        '-2': { heartRate: 56 },
        '-1': { heartRate: 56 },
      }),
      构造纯报告(计算日, { heartRate: 56 }),
    ],
  });
  assert.equal(H11心率下降.state, 'HIT');
  assert.equal(H11心率下降.evidence.find((项) => 项.tag === 'H:-1:4:3').met, true);

  const H11呼吸上升 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({
        '-2': { respiratory: 16.5 },
        '-1': { respiratory: 16.5 },
      }),
      构造纯报告(计算日, { respiratory: 16.5 }),
    ],
  });
  assert.equal(H11呼吸上升.state, 'HIT');
  assert.equal(H11呼吸上升.evidence.find((项) => 项.tag === 'R:1:1.5:3').met, true);

  const H11睡眠增加 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({
        '-2': { sleepMinutes: 360 },
        '-1': { sleepMinutes: 360 },
      }),
      构造纯报告(计算日, { sleepMinutes: 360, tibMinutes: 480 }),
    ],
  });
  assert.equal(H11睡眠增加.state, 'HIT');
  assert.deepEqual(H11睡眠增加.evidence.find((项) => 项.tag === 'S:1:60:3').delta, [60, 60, 60]);

  const H11混合方向 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({
        '-2': { heartRate: 64 },
        '-1': { heartRate: 64 },
      }),
      构造纯报告(计算日, { heartRate: 56 }),
    ],
  });
  assert.equal(H11混合方向.state, 'MISS');

  const H11混合指标 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({ '-2': { heartRate: 64 }, '-1': { respiratory: 16.5 } }),
      构造纯报告(计算日, { sleepMinutes: 360 }),
    ],
  });
  assert.equal(H11混合指标.state, 'MISS');

  const H11中间缺测 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({ '-2': { heartRate: 64 }, '-1': { heartRate: 63 } }),
      构造纯报告(计算日, { heartRate: 64 }),
    ],
  });
  assert.equal(H11中间缺测.state, 'MISS');

  const H11无效心率 = 评估H11({
    计算日,
    报告列表: [
      ...构造三晚历史({ '-2': { heartRate: 64 }, '-1': { heartRate: 64 } }),
      构造纯报告(计算日, { heartRate: null }),
    ],
  });
  assert.equal(H11无效心率.state, 'UNKNOWN');

  const H11无效睡眠 = 评估H11({
    计算日,
    报告列表: [
      ...H11稳定历史,
      构造纯报告(计算日, { sleepMinutes: 300, tibMinutes: 200 }),
    ],
  });
  assert.equal(H11无效睡眠.state, 'UNKNOWN');

  const 心率波动序列 = [52, 56, 64, 68].flatMap((值) => Array(7).fill(值));
  const 心率波动历史 = [
    ...构造纯历史({ 偏移覆盖: { '-2': { heartRate: 65 }, '-1': { heartRate: 65 } } }),
  ];
  心率波动历史[2] = 构造纯报告(偏移日期(计算日, -3), { heartRate: 心率波动序列[0] });
  for (let 索引 = 0; 索引 < 28; 索引 += 1) {
    const 偏移 = -(索引 + 3);
    心率波动历史[索引 + 2] = 构造纯报告(偏移日期(计算日, 偏移), {
      heartRate: 心率波动序列[索引],
    });
  }
  const H11_MAD = 评估H11({
    计算日,
    报告列表: [
      ...心率波动历史,
      构造纯报告(计算日, { heartRate: 65 }),
    ],
  });
  const H11_MAD分支 = H11_MAD.evidence.find((项) => 项.tag === 'H:1:4:3');
  assert.ok(H11_MAD分支.limit > 4, 'H11 连续三晚门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H11_MAD.state, 'MISS');

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
}

