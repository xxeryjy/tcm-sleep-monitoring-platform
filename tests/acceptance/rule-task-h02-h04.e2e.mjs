import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 运行规则任务, 规范化睡眠报告 } from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 19：H02～H04 呼吸与夜间心率事件';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';

console.log(`开始执行：${测试名称}`);

function 偏移日期(基准日期, 天数) {
  const 日期 = new Date(`${基准日期}T00:00:00.000Z`);
  日期.setUTCDate(日期.getUTCDate() + 天数);
  return 日期.toISOString().slice(0, 10);
}

function 上海时间(日期文本) {
  return `${日期文本}T12:00:00.000+08:00`;
}

function 构造睡眠报告({
  id,
  mac,
  day,
  heartRate = 62,
  respiratory = 15,
  heartPoints = 180,
  respiratoryPoints = 180,
}) {
  const 入睡毫秒 = Date.parse(`${day}T22:00:00.000+08:00`);
  const 睡醒毫秒 = 入睡毫秒 + 3 * 60 * 60 * 1000;
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 8000 + id,
    device_name: 'H02-H04验证设备',
    user_id: 1,
    go_bed: 入睡毫秒,
    leave_bed: 睡醒毫秒 + 5 * 60 * 1000,
    sleep_start: 入睡毫秒,
    sleep_end: 睡醒毫秒,
    version: 1,
    type: 1,
    deleted: false,
    create_time: `${day}T00:00:00.000Z`,
    detail: {
      goBed: Math.floor(入睡毫秒 / 1000),
      sep: 60,
      sleepStart: Math.floor(入睡毫秒 / 1000),
      sleepEnd: Math.floor(睡醒毫秒 / 1000),
      heartRate:
        heartPoints === null
          ? null
          : Array.from({ length: heartPoints }, () => heartRate),
      respiratory:
        respiratoryPoints === null
          ? null
          : Array.from({ length: respiratoryPoints }, () => respiratory),
    },
  };
}

const 场景列表 = [
  {
    key: 'H02-连续两晚上升',
    mac: '190000000001',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { resp: 17 }, 0: { resp: 17 } },
    expect: { H02: 'HIT', H03: 'MISS', H04: 'MISS' },
  },
  {
    key: 'H02-单晚上升等于门槛',
    mac: '190000000002',
    baselineResp: 15,
    overrides: { '-1': { resp: 15 }, 0: { resp: 18 } },
    expect: { H02: 'HIT' },
  },
  {
    key: 'H02-单晚下降等于门槛',
    mac: '190000000003',
    baselineResp: 15,
    overrides: { '-1': { resp: 15 }, 0: { resp: 12 } },
    expect: { H02: 'HIT' },
  },
  {
    key: 'H02-连续两晚下降',
    mac: '190000000004',
    baselineResp: 15,
    overrides: { '-1': { resp: 13 }, 0: { resp: 13 } },
    expect: { H02: 'HIT' },
  },
  {
    key: 'H02-未达门槛',
    mac: '190000000005',
    baselineResp: 15,
    overrides: { '-1': { resp: 15 }, 0: { resp: 17.99 } },
    expect: { H02: 'MISS' },
  },
  {
    key: 'H02-两晚方向相反',
    mac: '190000000006',
    baselineResp: 15,
    overrides: { '-1': { resp: 13 }, 0: { resp: 17 } },
    expect: { H02: 'MISS' },
  },
  {
    key: 'H02-前晚缺测但单晚命中',
    mac: '190000000007',
    baselineResp: 15,
    previousMissing: true,
    overrides: { 0: { resp: 18 } },
    expect: { H02: 'HIT', H03: 'UNKNOWN', H04: 'UNKNOWN' },
  },
  {
    key: 'H02-前晚缺测且单晚未命中',
    mac: '190000000008',
    baselineResp: 15,
    previousMissing: true,
    overrides: { 0: { resp: 17 } },
    expect: { H02: 'UNKNOWN' },
  },
  {
    key: 'H02-基线不足',
    mac: '190000000009',
    baselineResp: 15,
    historyCount: 10,
    overrides: { 0: { resp: 18 } },
    expect: { H02: 'UNKNOWN' },
  },
  {
    key: 'H03-单晚上升等于门槛',
    mac: '190000000010',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 62 }, 0: { heart: 72 } },
    expect: { H02: 'MISS', H03: 'HIT', H04: 'MISS' },
  },
  {
    key: 'H03-连续两晚上升',
    mac: '190000000011',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 68 }, 0: { heart: 68 } },
    expect: { H02: 'MISS', H03: 'HIT', H04: 'MISS' },
  },
  {
    key: 'H03-未达门槛',
    mac: '190000000012',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 67.99 }, 0: { heart: 71.99 } },
    expect: { H03: 'MISS' },
  },
  {
    key: 'H03-前晚缺测但单晚命中',
    mac: '190000000013',
    baselineHeart: 62,
    baselineResp: 15,
    previousMissing: true,
    overrides: { 0: { heart: 72 } },
    expect: { H02: 'UNKNOWN', H03: 'HIT', H04: 'UNKNOWN' },
  },
  {
    key: 'H03-基线不足',
    mac: '190000000014',
    baselineHeart: 62,
    baselineResp: 15,
    historyCount: 10,
    overrides: { 0: { heart: 72 } },
    expect: { H03: 'UNKNOWN' },
  },
  {
    key: 'H04-单晚下降等于门槛',
    mac: '190000000015',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 62 }, 0: { heart: 52 } },
    expect: { H02: 'MISS', H03: 'MISS', H04: 'HIT' },
  },
  {
    key: 'H04-连续两晚下降',
    mac: '190000000016',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 56 }, 0: { heart: 56 } },
    expect: { H02: 'MISS', H03: 'MISS', H04: 'HIT' },
  },
  {
    key: 'H04-未达门槛',
    mac: '190000000017',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 56.01 }, 0: { heart: 52.01 } },
    expect: { H04: 'MISS' },
  },
  {
    key: 'H04-两晚方向相反',
    mac: '190000000018',
    baselineHeart: 62,
    baselineResp: 15,
    overrides: { '-1': { heart: 66 }, 0: { heart: 54 } },
    expect: { H03: 'MISS', H04: 'MISS' },
  },
  {
    key: 'H04-前晚缺测但单晚命中',
    mac: '190000000019',
    baselineHeart: 62,
    baselineResp: 15,
    previousMissing: true,
    overrides: { 0: { heart: 52 } },
    expect: { H02: 'UNKNOWN', H03: 'UNKNOWN', H04: 'HIT' },
  },
  {
    key: 'H04-基线不足',
    mac: '190000000020',
    baselineHeart: 62,
    baselineResp: 15,
    historyCount: 10,
    overrides: { 0: { heart: 52 } },
    expect: { H04: 'UNKNOWN' },
  },
  {
    key: '当前指标无效',
    mac: '190000000021',
    baselineHeart: 62,
    baselineResp: 15,
    invalidCurrent: true,
    expect: { H02: 'UNKNOWN', H03: 'UNKNOWN', H04: 'UNKNOWN' },
  },
];

let 报告编号 = 1;

function 生成场景报告(场景) {
  const 报告 = [];
  const 历史数 = 场景.historyCount ?? 29;
  for (let 偏移 = -历史数; 偏移 <= -1; 偏移 += 1) {
    if (场景.previousMissing && 偏移 === -1) continue;
    const 覆盖 = 场景.overrides?.[String(偏移)] ?? {};
    报告.push(
      构造睡眠报告({
        id: 报告编号++,
        mac: 场景.mac,
        day: 偏移日期(计算日, 偏移),
        heartRate: 覆盖.heart ?? 场景.baselineHeart ?? 62,
        respiratory: 覆盖.resp ?? 场景.baselineResp ?? 15,
      }),
    );
  }
  const 当前覆盖 = 场景.overrides?.['0'] ?? {};
  报告.push(
    构造睡眠报告({
      id: 报告编号++,
      mac: 场景.mac,
      day: 计算日,
      heartRate: 当前覆盖.heart ?? 场景.baselineHeart ?? 62,
      respiratory: 当前覆盖.resp ?? 场景.baselineResp ?? 15,
      heartPoints: 场景.invalidCurrent ? 20 : 180,
      respiratoryPoints: 场景.invalidCurrent ? 20 : 180,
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
        ) VALUES ('Ticket19规则验证中心', '十九', 'logo.png', '验证联系人', '13800019000',
          'enabled', '', ?, ?)
      `)
      .run(固定写入时间, 固定写入时间);
    const 租户编号 = Number(租户结果.lastInsertRowid);
    const 设备映射 = new Map();
    for (const 场景 of 场景列表) {
      const 设备结果 = 数据库
        .prepare(`
          INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
          VALUES (?, 'T19', ?, ?, ?, ?)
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
          `1381900${String(场景列表.indexOf(场景) + 1).padStart(4, '0')}`,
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

function 构造纯报告(id, mac, day, heartRate, respiratory) {
  return 规范化睡眠报告(
    构造睡眠报告({ id, mac, day, heartRate, respiratory }),
  );
}

function 构造历史报告({ heartRate = 62, respiratory = 15, values = null, startId = 1 } = {}) {
  return Array.from({ length: 29 }, (_, 索引) => {
    const 天 = 偏移日期(计算日, -(索引 + 1));
    const 心率 = values?.heart?.[索引] ?? heartRate;
    const 呼吸 = values?.resp?.[索引] ?? respiratory;
    return 构造纯报告(startId + 索引, 'PURE00000001', 天, 心率, 呼吸);
  });
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket19-'));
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
    assert.equal(首次结果.createdEvents, 11, 'H02、H03、H04 的命中场景应各生成对应事件');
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
  assert.equal(首次结果.duplicateEvents, 0);
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 11);
  assert.deepEqual(重复结果.failures, []);
  assert.equal(事件列表.length, 11);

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
    H02: { eventCode: '5102', ruleName: '呼吸状态变化', branchCount: 4 },
    H03: { eventCode: '5103', ruleName: '夜间心率明显升高', branchCount: 2 },
    H04: { eventCode: '5104', ruleName: '夜间心率明显降低', branchCount: 2 },
  };
  for (const 事件 of 事件列表) {
    const 规则 = 规则期望[事件.rule_code];
    assert.ok(规则, `不应生成非 H02～H04 事件：${事件.rule_code}`);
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
    assert.ok(证据.breaches.every((项) => 项.windowNights >= 1));
    assert.ok(证据.branches.some((项) => 项.met === true));
  }

  const H02样例设备 = 夹具.设备映射.get('H02-连续两晚上升');
  const H02事件 = 事件列表.find(
    (事件) =>
      事件.tenant_device_id === H02样例设备.机构设备编号 && 事件.rule_code === 'H02',
  );
  const H02证据 = JSON.parse(H02事件.evidence_json);
  assert.deepEqual(
    H02证据.branches.map((项) => 项.tag).sort(),
    ['R:-1:2:2', 'R:-1:3:1', 'R:1:2:2', 'R:1:3:1'].sort(),
  );
  assert.deepEqual(
    H02证据.branches.filter((项) => 项.met === true).map((项) => 项.tag),
    ['R:1:2:2'],
  );
  assert.equal(H02证据.branches.find((项) => 项.tag === 'R:1:2:2').limit, 2);
  assert.deepEqual(H02证据.branches.find((项) => 项.tag === 'R:1:2:2').delta, [2, 2]);

  const H03设备 = 夹具.设备映射.get('H03-连续两晚上升');
  const H03事件 = 事件列表.find(
    (事件) =>事件.tenant_device_id === H03设备.机构设备编号 && 事件.rule_code === 'H03',
  );
  const H03证据 = JSON.parse(H03事件.evidence_json);
  assert.ok(H03证据.branches.find((项) => 项.tag === 'H:1:6:2').met === true);
  assert.deepEqual(H03证据.branches.find((项) => 项.tag === 'H:1:6:2').delta, [6, 6]);

  const H04设备 = 夹具.设备映射.get('H04-连续两晚下降');
  const H04事件 = 事件列表.find(
    (事件) =>事件.tenant_device_id === H04设备.机构设备编号 && 事件.rule_code === 'H04',
  );
  const H04证据 = JSON.parse(H04事件.evidence_json);
  assert.ok(H04证据.branches.find((项) => 项.tag === 'H:-1:6:2').met === true);
  assert.deepEqual(H04证据.branches.find((项) => 项.tag === 'H:-1:6:2').delta, [-6, -6]);

  const { 评估H02, 评估H03, 评估H04 } = await import('../../server/sleepRuleTask.js');
  assert.equal(typeof 评估H02, 'function');
  assert.equal(typeof 评估H03, 'function');
  assert.equal(typeof 评估H04, 'function');

  const 稳定呼吸历史 = 构造历史报告({ respiratory: 15, heartRate: 62 });
  const 当前缺测H02 = 评估H02({ 计算日, 报告列表: 稳定呼吸历史 });
  assert.equal(当前缺测H02.result, null);
  assert.equal(当前缺测H02.state, 'UNKNOWN');
  assert.equal(当前缺测H02.evidence.length, 4);
  assert.ok(当前缺测H02.evidence.every((项) =>项.reason === 'coverage' && 项.met === null));

  const 稳定心率历史 = 构造历史报告({ respiratory: 15, heartRate: 62 });
  assert.equal(评估H03({ 计算日, 报告列表: 稳定心率历史 }).state, 'UNKNOWN');
  assert.equal(评估H04({ 计算日, 报告列表: 稳定心率历史 }).state, 'UNKNOWN');

  const 波动呼吸值 = [10, 13, 17, 20].flatMap((值) => Array(7).fill(值));
  const 波动呼吸历史 = 构造历史报告({
    values: { resp: [...波动呼吸值, 15] },
  });
  const MAD_H02 = 评估H02({
    计算日,
    报告列表: [
      ...波动呼吸历史,
      构造纯报告(9001, 'PURE00000001', 计算日, 62, 18),
    ],
  });
  const H02单晚上升 = MAD_H02.evidence.find((项) => 项.tag === 'R:1:3:1');
  const H02连续上升 = MAD_H02.evidence.find((项) => 项.tag === 'R:1:2:2');
  assert.ok(H02单晚上升.limit > 3, 'H02 单晚门槛应被 MAD 抬高');
  assert.ok(H02连续上升.limit > 2, 'H02 连续两晚门槛应被 MAD 抬高');
  assert.equal(MAD_H02.state, 'MISS');

  const 波动心率值 = [52, 56, 68, 72].flatMap((值) => Array(7).fill(值));
  const 波动心率历史 = 构造历史报告({
    values: { heart: [...波动心率值, 62] },
  });
  const MAD_H03 = 评估H03({
    计算日,
    报告列表: [
      ...波动心率历史,
      构造纯报告(9002, 'PURE00000001', 计算日, 72, 15),
    ],
  });
  const H03单晚 = MAD_H03.evidence.find((项) =>项.tag === 'H:1:10:1');
  const H03连续 = MAD_H03.evidence.find((项) =>项.tag === 'H:1:6:2');
  assert.ok(H03单晚.limit > 10);
  assert.ok(H03连续.limit > 6);
  assert.equal(MAD_H03.state, 'MISS');

  const MAD_H04 = 评估H04({
    计算日,
    报告列表: [
      ...波动心率历史,
      构造纯报告(9003, 'PURE00000001', 计算日, 52, 15),
    ],
  });
  const H04单晚 = MAD_H04.evidence.find((项) =>项.tag === 'H:-1:10:1');
  const H04连续 = MAD_H04.evidence.find((项) =>项.tag === 'H:-1:6:2');
  assert.ok(H04单晚.limit > 10);
  assert.ok(H04连续.limit > 6);
  assert.equal(MAD_H04.state, 'MISS');

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
}
