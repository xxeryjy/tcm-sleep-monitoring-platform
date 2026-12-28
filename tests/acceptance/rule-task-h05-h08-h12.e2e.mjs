import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 运行规则任务, 规范化睡眠报告 } from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 20：H05、H08、H12 夜间翻身与组合线索';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';
const 目标规则 = new Set(['H05', 'H08', 'H12']);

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
  tibMinutes = 375,
  turnCount = 5,
  heartRate = 60,
  respiratory = 15,
}) {
  const 入睡毫秒 = Date.parse(`${day}T22:00:00.000+08:00`);
  const 睡醒毫秒 = 入睡毫秒 + sleepMinutes * 60 * 1000;
  const 离床毫秒 = 入睡毫秒 + tibMinutes * 60 * 1000;
  const 采样点数 = Math.max(1, Math.round(sleepMinutes));
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 9200 + id,
    device_name: 'Ticket20规则验证设备',
    user_id: 1,
    go_bed: 入睡毫秒,
    leave_bed: 离床毫秒,
    sleep_start: 入睡毫秒,
    sleep_end: 睡醒毫秒,
    duration: sleepMinutes * 60,
    turn_count: turnCount,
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
    key: 'H05-睡眠时长分支命中',
    mac: '200000000001',
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 240, turnCount: 6, heartRate: 60 },
    },
    expect: { H05: 'HIT', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: 'H05-睡眠效率分支独立命中',
    mac: '200000000002',
    overrides: {
      0: { sleepMinutes: 300, tibMinutes: 450, turnCount: 8, heartRate: 60 },
    },
    expect: { H05: 'HIT', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: 'H05-翻身未达门槛',
    mac: '200000000003',
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 240, turnCount: 5, heartRate: 60 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: 'H08-边界组合命中',
    mac: '200000000004',
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 240, turnCount: 6, heartRate: 65 },
    },
    expect: { H05: 'HIT', H08: 'HIT', H12: 'MISS' },
  },
  {
    key: 'H08-心率不足',
    mac: '200000000005',
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 240, turnCount: 6, heartRate: 64.99 },
    },
    expect: { H05: 'HIT', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: 'H08-翻身不足',
    mac: '200000000006',
    overrides: {
      0: { sleepMinutes: 240, tibMinutes: 240, turnCount: 5, heartRate: 65 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: 'H12-单晚下降等于门槛',
    mac: '200000000007',
    基础: { sleepMinutes: 200, tibMinutes: 250, turnCount: 3, heartRate: 60 },
    overrides: {
      0: { sleepMinutes: 200, tibMinutes: 250, turnCount: 2, heartRate: 60 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'HIT' },
  },
  {
    key: 'H12-连续两晚下降等于门槛',
    mac: '200000000008',
    基础: { sleepMinutes: 300, tibMinutes: 375, turnCount: 6, heartRate: 60 },
    overrides: {
      '-1': { turnCount: 5 },
      0: { turnCount: 5 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'HIT' },
  },
  {
    key: 'H12-两晚方向不一致',
    mac: '200000000009',
    基础: { sleepMinutes: 300, tibMinutes: 375, turnCount: 6, heartRate: 60 },
    overrides: {
      '-1': { turnCount: 5 },
      0: { turnCount: 7 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'MISS' },
  },
  {
    key: '窗口不足179分钟',
    mac: '200000000010',
    overrides: {
      0: { sleepMinutes: 179, tibMinutes: 179, turnCount: 15, heartRate: 70 },
    },
    expect: { H05: 'UNKNOWN', H08: 'UNKNOWN', H12: 'UNKNOWN' },
  },
  {
    key: '无效翻身数组',
    mac: '200000000011',
    overrides: {
      0: { sleepMinutes: 300, tibMinutes: 375, turnCount: [], heartRate: 60 },
    },
    expect: { H05: 'UNKNOWN', H08: 'UNKNOWN', H12: 'UNKNOWN' },
  },
  {
    key: '窗口等于180分钟',
    mac: '200000000012',
    基础: { sleepMinutes: 180, tibMinutes: 180, turnCount: 3, heartRate: 60 },
    overrides: {
      0: { sleepMinutes: 180, tibMinutes: 180, turnCount: 2, heartRate: 60 },
    },
    expect: { H05: 'MISS', H08: 'MISS', H12: 'HIT' },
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
        tibMinutes: 覆盖.tibMinutes ?? 基础.tibMinutes ?? 375,
        turnCount: 覆盖.turnCount ?? 基础.turnCount ?? 5,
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
      tibMinutes: 当前覆盖.tibMinutes ?? 基础.tibMinutes ?? 375,
      turnCount: 当前覆盖.turnCount ?? 基础.turnCount ?? 5,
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
        ) VALUES ('Ticket20规则验证中心', '二十', 'logo.png', '验证联系人', '13800020000',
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
          VALUES (?, 'T20', ?, ?, ?, ?)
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
          `1382000${String(场景列表.indexOf(场景) + 1).padStart(4, '0')}`,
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
  tibMinutes = 375,
  turnCount = 5,
  heartRate = 60,
}) {
  return 规范化睡眠报告(
    构造睡眠报告({
      id,
      mac: 'PURE00000020',
      day,
      sleepMinutes,
      tibMinutes,
      turnCount,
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

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket20-'));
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
  assert.equal(首次结果.createdEvents, 8, '命中场景应生成 4 条 H05、1 条 H08 和 3 条 H12');
  assert.equal(首次结果.duplicateEvents, 0);
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 8);
  assert.deepEqual(重复结果.failures, []);
  assert.equal(事件列表.length, 8, '重复执行后每个命中规则仍只能有一条事件');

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
    H05: { eventCode: '5105', ruleName: '夜间翻身异常增多', branchCount: 3 },
    H08: { eventCode: '5108', ruleName: '疼痛、身体不适相关线索', branchCount: 2 },
    H12: { eventCode: '5112', ruleName: '夜间翻身明显减少', branchCount: 2 },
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

  const H05时长设备 = 夹具.设备映射.get('H05-睡眠时长分支命中');
  const H05时长事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H05时长设备.机构设备编号 && 事件.rule_code === 'H05',
  );
  const H05时长证据 = JSON.parse(H05时长事件.evidence_json);
  assert.deepEqual(
    H05时长证据.branches.map((项) => 项.tag).sort(),
    ['E:-1:8:1', 'S:-1:60:1', 'T:1:0.5:1'].sort(),
  );
  assert.equal(H05时长证据.branches.find((项) => 项.tag === 'T:1:0.5:1').met, true);
  assert.equal(H05时长证据.branches.find((项) => 项.tag === 'S:-1:60:1').met, true);
  assert.equal(H05时长证据.branches.find((项) => 项.tag === 'E:-1:8:1').met, false);

  const H05效率设备 = 夹具.设备映射.get('H05-睡眠效率分支独立命中');
  const H05效率事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H05效率设备.机构设备编号 && 事件.rule_code === 'H05',
  );
  const H05效率证据 = JSON.parse(H05效率事件.evidence_json);
  assert.equal(H05效率证据.branches.find((项) => 项.tag === 'T:1:0.5:1').met, true);
  assert.equal(H05效率证据.branches.find((项) => 项.tag === 'S:-1:60:1').met, false);
  assert.equal(H05效率证据.branches.find((项) => 项.tag === 'E:-1:8:1').met, true);

  const H08设备 = 夹具.设备映射.get('H08-边界组合命中');
  const H08事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === H08设备.机构设备编号 && 事件.rule_code === 'H08',
  );
  const H08证据 = JSON.parse(H08事件.evidence_json);
  assert.equal(H08证据.branches.find((项) => 项.tag === 'T:1:0.5:1').met, true);
  assert.equal(H08证据.branches.find((项) => 项.tag === 'H:1:5:1').met, true);

  const H12连续设备 = 夹具.设备映射.get('H12-连续两晚下降等于门槛');
  const H12连续事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H12连续设备.机构设备编号 && 事件.rule_code === 'H12',
  );
  const H12连续证据 = JSON.parse(H12连续事件.evidence_json);
  assert.equal(H12连续证据.branches.find((项) => 项.tag === 'T:-1:0.3:1').met, false);
  assert.equal(H12连续证据.branches.find((项) => 项.tag === 'T:-1:0.2:2').met, true);
  const H12连续差值 = H12连续证据.branches.find((项) => 项.tag === 'T:-1:0.2:2').delta;
  近似相等(H12连续差值[0], -0.2);
  近似相等(H12连续差值[1], -0.2);

  const { 评估H05, 评估H08, 评估H12 } = await import('../../server/sleepRuleTask.js');
  assert.equal(typeof 评估H05, 'function');
  assert.equal(typeof 评估H08, 'function');
  assert.equal(typeof 评估H12, 'function');

  const 规范化样例 = 构造纯报告({ day: 计算日 });
  assert.equal(规范化样例.turnCount, 5);
  近似相等(规范化样例.durationMinutes, 300);
  近似相等(规范化样例.sleepMinutes, 300);
  近似相等(规范化样例.tibMinutes, 375);

  const 缺测历史 = 构造稳定历史();
  assert.equal(评估H05({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');
  assert.equal(评估H08({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');
  assert.equal(评估H12({ 计算日, 报告列表: 缺测历史 }).state, 'UNKNOWN');

  const 波动序列 = [3, 6, 9, 12].flatMap((值) => Array(7).fill(值));
  const 波动历史 = Array.from({ length: 29 }, (_, 索引) => {
    const 偏移 = -(索引 + 1);
    return 构造纯报告({
      id: 5000 + 索引,
      day: 偏移日期(计算日, 偏移),
      turnCount: 波动序列[索引],
    });
  });

  const H05_MAD = 评估H05({
    计算日,
    报告列表: [
      ...波动历史,
      构造纯报告({ id: 6001, day: 计算日, turnCount: 10 }),
    ],
  });
  const H05翻身分支 = H05_MAD.evidence.find((项) => 项.tag === 'T:1:0.5:1');
  assert.ok(H05翻身分支.limit > 0.5, 'H05 单晚翻身门槛应被 2 倍 MAD 抬高');
  assert.equal(H05翻身分支.met, false);
  assert.equal(H05_MAD.state, 'MISS');

  const H08_MAD = 评估H08({
    计算日,
    报告列表: [
      ...波动历史,
      构造纯报告({ id: 6002, day: 计算日, turnCount: 10, heartRate: 65 }),
    ],
  });
  const H08翻身分支 = H08_MAD.evidence.find((项) => 项.tag === 'T:1:0.5:1');
  assert.ok(H08翻身分支.limit > 0.5, 'H08 单晚翻身门槛应被 2 倍 MAD 抬高');
  assert.equal(H08_MAD.state, 'MISS');

  const H12波动历史 = 波动历史.map((报告, 索引) =>
    索引 === 0 ? { ...报告, turnCount: 6 } : 报告,
  );
  const H12_MAD = 评估H12({
    计算日,
    报告列表: [
      ...H12波动历史,
      构造纯报告({ id: 6003, day: 计算日, turnCount: 6 }),
    ],
  });
  const H12单晚分支 = H12_MAD.evidence.find((项) => 项.tag === 'T:-1:0.3:1');
  const H12连续分支 = H12_MAD.evidence.find((项) => 项.tag === 'T:-1:0.2:2');
  assert.ok(H12单晚分支.limit > 0.3, 'H12 单晚门槛应被 2 倍 MAD 抬高');
  assert.ok(H12连续分支.limit > 0.2, 'H12 连续两晚门槛应被 1.5 倍 MAD 抬高');
  assert.equal(H12_MAD.state, 'MISS');

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
}
