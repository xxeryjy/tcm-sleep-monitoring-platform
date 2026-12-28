import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { 创建数据存储 } from '../../server/database.js';
import { 读取睡眠报告契约 } from '../../server/appSleepReports.js';
import {
  解析规则任务批次,
  计算基线门槛,
  规范化睡眠报告,
  评估H01,
  运行规则任务,
} from '../../server/sleepRuleTask.js';

const 测试名称 = 'Ticket 18：规则任务基础链路与 H01 自动事件';
const 计算日 = '2026-12-28';
const 执行时间 = new Date('2026-12-28T12:00:00.000+08:00');
const 固定写入时间 = '2026-12-28T00:00:00.000Z';
const 规则编号顺序 = Array.from({ length: 14 }, (_, 索引) => `H${String(索引 + 1).padStart(2, '0')}`);
const 仅H01评估器 = { H01: 评估H01 };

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
  heartRate = 60,
  respiratory = 15,
  leaveBed = null,
  deleted = false,
  heartPoints = 240,
  respiratoryPoints = 240,
}) {
  const 入睡毫秒 = Date.parse(`${day}T22:00:00.000+08:00`);
  const 离床毫秒 = 入睡毫秒 + (4 * 60 + 5) * 60 * 1000;
  return {
    id,
    day,
    time_zone: 'Asia/Shanghai',
    mac,
    device_id: 9000 + id,
    device_name: '睡眠监测设备',
    user_id: 1,
    go_bed: 入睡毫秒,
    leave_bed: leaveBed ?? 离床毫秒,
    sleep_start: 入睡毫秒,
    sleep_end: 入睡毫秒 + 4 * 60 * 60 * 1000,
    version: 1,
    type: 1,
    deleted,
    create_time: `${day}T00:00:00.000Z`,
    detail: {
      goBed: Math.floor(入睡毫秒 / 1000),
      sep: 60,
      sleepStart: Math.floor(入睡毫秒 / 1000),
      sleepEnd: Math.floor((入睡毫秒 + 4 * 60 * 60 * 1000) / 1000),
      heartRate: heartPoints === null ? null : Array.from({ length: heartPoints }, () => heartRate),
      respiratory:
        respiratoryPoints === null
          ? null
          : Array.from({ length: respiratoryPoints }, () => respiratory),
    },
  };
}

function 追加稳定历史(报告列表, id生成器, mac, 天数) {
  for (let 偏移 = -天数; 偏移 <= -1; 偏移 += 1) {
    报告列表.push(构造睡眠报告({ id: id生成器(), mac, day: 偏移日期(计算日, 偏移) }));
  }
}

async function 写入报告契约(文件, 报告列表) {
  await writeFile(
    文件,
    JSON.stringify({ schemaVersion: 1, generatedAt: 固定写入时间, reports: 报告列表 }),
    'utf8',
  );
}

function 插入租户(数据库, 名称) {
  const 结果 = 数据库
    .prepare(`
      INSERT INTO tenants (
        full_name, short_name, logo_file, contact_name, contact_mobile,
        status, remark, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, 'enabled', '', ?, ?)
    `)
    .run(名称, 名称.slice(0, 4), 'logo.png', '测试联系人', '13800000000', 固定写入时间, 固定写入时间);
  return Number(结果.lastInsertRowid);
}

function 插入设备与患者(数据库, 租户编号, 名称, mac, 患者列表 = []) {
  const 设备结果 = 数据库
    .prepare(`
      INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
      VALUES (?, 'T18', ?, ?, ?, ?)
    `)
    .run(mac, 名称, 租户编号, 固定写入时间, 固定写入时间);
  const 全局设备编号 = Number(设备结果.lastInsertRowid);
  const 机构设备结果 = 数据库
    .prepare(`
      INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `)
    .run(租户编号, 全局设备编号, 固定写入时间, 固定写入时间);
  const 机构设备编号 = Number(机构设备结果.lastInsertRowid);
  const 患者编号列表 = [];
  for (const 患者 of 患者列表) {
    const 患者结果 = 数据库
      .prepare(`
        INSERT INTO patients (
          tenant_id, tenant_device_id, device_mac, name, mobile, remark,
          is_placeholder, bound_at, recent_score, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, '', ?, ?, NULL, ?, ?)
      `)
      .run(
        租户编号,
        机构设备编号,
        mac,
        患者.name,
        患者.mobile ?? null,
        患者.isPlaceholder ? 1 : 0,
        患者.boundAt ?? null,
        固定写入时间,
        固定写入时间,
      );
    患者编号列表.push(Number(患者结果.lastInsertRowid));
  }
  return { 全局设备编号, 机构设备编号, 患者编号列表 };
}

function 写夹具数据库(数据库文件) {
  const 数据库 = new DatabaseSync(数据库文件);
  try {
    数据库.exec('PRAGMA foreign_keys = ON');
    const 甲租户 = 插入租户(数据库, 'Ticket18 甲机构');
    const 乙租户 = 插入租户(数据库, 'Ticket18 乙机构');

    const 甲设备 = 插入设备与患者(数据库, 甲租户, '甲-同MAC-多患者', ' aa bb cc dd ee ff ', [
      { name: '较早绑定患者', mobile: '13818000001', boundAt: 上海时间('2026-11-29') },
      { name: '较晚绑定患者', mobile: '13818000002', boundAt: 上海时间('2026-12-08') },
    ]);
    const 甲同MAC设备 = 插入设备与患者(数据库, 甲租户, '甲-同MAC-第二台', 'AABBCCDDEEFF', [
      { name: '同时间旧患者', mobile: '13818000003', boundAt: 上海时间('2026-11-29') },
      { name: '同时间新患者', mobile: '13818000004', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲无患者设备 = 插入设备与患者(数据库, 甲租户, '甲-无患者', '112233445566');
    const 甲占位设备 = 插入设备与患者(数据库, 甲租户, '甲-占位患者', '223344556677', [
      { name: '', mobile: null, isPlaceholder: true, boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲缺绑定时间设备 = 插入设备与患者(数据库, 甲租户, '甲-缺绑定时间', '334455667788', [
      { name: '缺绑定时间', mobile: '13818000005', boundAt: null },
    ]);
    const 甲未来绑定设备 = 插入设备与患者(数据库, 甲租户, '甲-未来绑定', '445566778899', [
      { name: '未来绑定', mobile: '13818000006', boundAt: 上海时间('2026-12-29') },
    ]);
    const 甲空白MAC设备 = 插入设备与患者(数据库, 甲租户, '甲-空白MAC', '   ', [
      { name: '空白MAC患者', mobile: '13818000007', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲十四晚设备 = 插入设备与患者(数据库, 甲租户, '甲-正好14晚', '200000000001', [
      { name: '十四晚患者', mobile: '13818000008', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲十三晚设备 = 插入设备与患者(数据库, 甲租户, '甲-仅13晚', '200000000002', [
      { name: '十三晚患者', mobile: '13818000009', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲绑定后不足设备 = 插入设备与患者(数据库, 甲租户, '甲-绑定后不足', '200000000003', [
      { name: '绑定后不足患者', mobile: '13818000010', boundAt: 上海时间('2026-12-27') },
    ]);
    const 甲无效指标设备 = 插入设备与患者(数据库, 甲租户, '甲-当前呼吸无效', '300000000001', [
      { name: '呼吸无效患者', mobile: '13818000011', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲删除报告设备 = 插入设备与患者(数据库, 甲租户, '甲-当前报告删除', '500000000001', [
      { name: '删除报告患者', mobile: '13818000012', boundAt: 上海时间('2026-11-29') },
    ]);
    const 甲次日报告设备 = 插入设备与患者(数据库, 甲租户, '甲-仅次日报告', '500000000002', [
      { name: '次日报告患者', mobile: '13818000013', boundAt: 上海时间('2026-11-29') },
    ]);
    const 乙禁用规则设备 = 插入设备与患者(数据库, 乙租户, '乙-关闭H01', '600000000001', [
      { name: '乙患者', mobile: '13818000014', boundAt: 上海时间('2026-11-29') },
    ]);
    数据库
      .prepare(`
        INSERT INTO tenant_abnormal_rule_configs (tenant_id, rule_code, enabled, updated_at)
        VALUES (?, 'H01', 0, ?)
      `)
      .run(乙租户, 固定写入时间);

    let 编号 = 1;
    const 新编号 = () => 编号++;
    const 报告列表 = [];

    const 同MAC历史 = [];
    追加稳定历史(同MAC历史, 新编号, 'aa bb cc dd ee ff', 28);
    for (const 报告 of 同MAC历史) 报告列表.push(报告);
    for (let 偏移 = -34; 偏移 <= -29; 偏移 += 1) {
      报告列表.push(
        构造睡眠报告({ id: 新编号(), mac: 'AA BB CC DD EE FF', day: 偏移日期(计算日, 偏移) }),
      );
    }
    const 当前最早离床 = Date.parse(`${计算日}T22:00:00.000+08:00`) + (4 * 60 + 65) * 60 * 1000;
    报告列表.push(
      构造睡眠报告({
        id: 800,
        mac: 'AA BB CC DD EE FF',
        day: 计算日,
        heartRate: 70,
        respiratory: 18,
        leaveBed: 当前最早离床,
      }),
      构造睡眠报告({
        id: 1000,
        mac: 'aa bb cc dd ee ff',
        day: 计算日,
        heartRate: 60,
        respiratory: 15,
        leaveBed: 当前最早离床,
      }),
      构造睡眠报告({
        id: 900,
        mac: 'AABBCCDDEEFF',
        day: 计算日,
        heartRate: 80,
        respiratory: 22,
        leaveBed: 当前最早离床 + 2 * 60 * 60 * 1000,
      }),
      构造睡眠报告({
        id: 801,
        mac: 'AABBCCDDEEFF',
        day: 偏移日期(计算日, 1),
        heartRate: 90,
        respiratory: 24,
      }),
      构造睡眠报告({
        id: 802,
        mac: 'AABBCCDDEEFF',
        day: 偏移日期(计算日, -35),
        heartRate: 90,
        respiratory: 24,
      }),
    );

    for (const mac of [
      '112233445566',
      '223344556677',
      '334455667788',
      '445566778899',
      '600000000001',
    ]) {
      追加稳定历史(报告列表, 新编号, mac, 28);
      报告列表.push(
        构造睡眠报告({ id: 新编号(), mac, day: 计算日, heartRate: 75, respiratory: 19 }),
      );
    }

    追加稳定历史(报告列表, 新编号, '200000000001', 14);
    报告列表.push(
      构造睡眠报告({ id: 新编号(), mac: '200000000001', day: 计算日, heartRate: 70, respiratory: 18 }),
    );
    追加稳定历史(报告列表, 新编号, '200000000002', 13);
    报告列表.push(
      构造睡眠报告({ id: 新编号(), mac: '200000000002', day: 计算日, heartRate: 70, respiratory: 18 }),
    );
    追加稳定历史(报告列表, 新编号, '200000000003', 28);
    报告列表.push(
      构造睡眠报告({ id: 新编号(), mac: '200000000003', day: 计算日, heartRate: 70, respiratory: 18 }),
    );
    追加稳定历史(报告列表, 新编号, '300000000001', 28);
    报告列表.push(
      构造睡眠报告({
        id: 新编号(),
        mac: '300000000001',
        day: 计算日,
        heartRate: 75,
        respiratory: 18,
        respiratoryPoints: null,
      }),
    );
    追加稳定历史(报告列表, 新编号, '500000000001', 28);
    报告列表.push(
      构造睡眠报告({
        id: 新编号(),
        mac: '500000000001',
        day: 计算日,
        heartRate: 75,
        respiratory: 19,
        deleted: true,
      }),
    );
    追加稳定历史(报告列表, 新编号, '500000000002', 28);
    报告列表.push(
      构造睡眠报告({
        id: 新编号(),
        mac: '500000000002',
        day: 偏移日期(计算日, 1),
        heartRate: 75,
        respiratory: 19,
      }),
    );

    return {
      租户: { 甲租户, 乙租户 },
      设备: {
        甲设备,
        甲同MAC设备,
        甲无患者设备,
        甲占位设备,
        甲缺绑定时间设备,
        甲未来绑定设备,
        甲空白MAC设备,
        甲十四晚设备,
        甲十三晚设备,
        甲绑定后不足设备,
        甲无效指标设备,
        甲删除报告设备,
        甲次日报告设备,
        乙禁用规则设备,
      },
      报告列表,
    };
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
               event_code, rule_name, hit_status, is_read, occur_time, idempotency_key,
               eval_date, source_report_id, evidence_json, detail
        FROM abnormal_events
        ORDER BY id ASC
      `)
      .all();
  } finally {
    数据库.close();
  }
}

function 解析证据(事件) {
  return JSON.parse(事件.evidence_json);
}

// 1. 时段与整点门禁。
assert.deepEqual(解析规则任务批次(new Date('2026-12-28T05:59:59.000+08:00')), {
  应执行: false,
  批次: null,
  规则编码: [],
});
assert.deepEqual(解析规则任务批次(new Date('2026-12-28T06:00:00.000+08:00')), {
  应执行: true,
  批次: 'H01-H04',
  规则编码: ['H01', 'H02', 'H03', 'H04'],
});
assert.deepEqual(解析规则任务批次(new Date('2026-12-28T11:00:00.000+08:00')), {
  应执行: true,
  批次: 'H01-H04',
  规则编码: ['H01', 'H02', 'H03', 'H04'],
});
assert.deepEqual(解析规则任务批次(new Date('2026-12-28T12:00:00.000+08:00')), {
  应执行: true,
  批次: '全部',
  规则编码: 规则编号顺序,
});
assert.deepEqual(解析规则任务批次(new Date('2026-12-28T18:00:00.000+08:00')), {
  应执行: true,
  批次: '全部',
  规则编码: 规则编号顺序,
});
assert.equal(解析规则任务批次(new Date('2026-12-28T18:00:01.000+08:00')).应执行, false);
assert.equal(解析规则任务批次(new Date('2026-12-28T12:30:00.000+08:00')).应执行, false);
assert.equal(解析规则任务批次(new Date('2026-12-28T19:00:00.000+08:00')).应执行, false);

// 2. 中位数、MAD、单晚 2 倍与多晚 1.5 倍门槛。
const 稳定门槛 = 计算基线门槛(Array(28).fill(60), 5, 1);
assert.deepEqual(稳定门槛, {
  baselineCount: 28,
  baseline: 60,
  scale: 0,
  limit: 5,
  reason: null,
});
const 波动历史 = [1, 2, 3, 4].flatMap((值) => Array(7).fill(值));
const 单晚门槛 = 计算基线门槛(波动历史, 0.1, 1);
const 多晚门槛 = 计算基线门槛(波动历史, 0.1, 2);
近似相等(单晚门槛.baseline, 2.5);
近似相等(单晚门槛.scale, 1.4826);
近似相等(单晚门槛.limit, 2 * 1.4826);
近似相等(多晚门槛.limit, 1.5 * 1.4826);
const 不足门槛 = 计算基线门槛(Array(13).fill(60), 5, 1);
assert.equal(不足门槛.baselineCount, 13);
assert.equal(不足门槛.baseline, null);
assert.equal(不足门槛.reason, 'baseline');

// 3. app_sleep_report 规范化。
const 归一化输入 = 构造睡眠报告({
  id: 7,
  mac: ' aa bb cc DD ee ff ',
  day: 计算日,
  heartRate: 72,
  respiratory: 17.5,
});
归一化输入.detail = JSON.stringify(归一化输入.detail);
const 归一化报告 = 规范化睡眠报告(归一化输入);
assert.equal(归一化报告.id, 7);
assert.equal(归一化报告.day, 计算日);
assert.equal(归一化报告.mac, 'AABBCCDDEEFF');
近似相等(归一化报告.heartRate.mean, 72);
近似相等(归一化报告.heartRate.validMinutes, 240);
近似相等(归一化报告.heartRate.coverage, 1);
近似相等(归一化报告.respiratoryRate.mean, 17.5);
近似相等(归一化报告.respiratoryRate.validMinutes, 240);
const 低覆盖输入 = 构造睡眠报告({
  id: 8,
  mac: 'AABBCCDDEEFF',
  day: 计算日,
  respiratoryPoints: 20,
  heartPoints: 20,
});
const 低覆盖报告 = 规范化睡眠报告(低覆盖输入);
assert.equal(低覆盖报告.heartRate, null, '有效监测不足180分钟时必须判为无效');
assert.equal(低覆盖报告.respiratoryRate, null, '覆盖率不足时必须判为无效');

// 4. H01 三值结果、等于门槛即命中与证据。
const 构造纯评估报告 = (day, heartRate, respiratory, id) =>
  规范化睡眠报告(构造睡眠报告({ id, mac: 'AABBCCDDEEFF', day, heartRate, respiratory }));
const 稳定历史报告 = Array.from({ length: 28 }, (_, 索引) =>
  构造纯评估报告(偏移日期(计算日, -(索引 + 1)), 60, 15, 1000 + 索引),
);
const 等于门槛 = 评估H01({
  计算日,
  报告列表: [
    ...稳定历史报告,
    构造纯评估报告(计算日, 65, 17, 2000),
  ],
});
assert.equal(等于门槛.result, true);
assert.equal(等于门槛.state, 'HIT');
assert.equal(等于门槛.evidence.length, 2);
assert.equal(等于门槛.breaches.length, 2);
assert.equal(等于门槛.evidence.find((项) => 项.indicatorCode === 'H').limit, 5);
assert.equal(等于门槛.evidence.find((项) => 项.indicatorCode === 'R').limit, 2);
const 未达门槛 = 评估H01({
  计算日,
  报告列表: [
    ...稳定历史报告,
    构造纯评估报告(计算日, 64.99, 17, 2001),
  ],
});
assert.equal(未达门槛.result, false);
assert.equal(未达门槛.state, 'MISS');
assert.equal(未达门槛.breaches.length, 0);
const 历史不足 = 评估H01({
  计算日,
  报告列表: [
    ...稳定历史报告.slice(0, 13),
    构造纯评估报告(计算日, 70, 18, 2002),
  ],
});
assert.equal(历史不足.result, null);
assert.equal(历史不足.state, 'UNKNOWN');
const 当前缺测 = 评估H01({
  计算日,
  报告列表: [
    ...稳定历史报告,
    规范化睡眠报告(
      构造睡眠报告({
        id: 2003,
        mac: 'AABBCCDDEEFF',
        day: 计算日,
        respiratoryPoints: null,
      }),
    ),
  ],
});
assert.equal(当前缺测.result, null);
assert.equal(当前缺测.state, 'UNKNOWN');

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket18-'));
let 存储;
try {
  const 数据库文件 = path.join(临时目录, 'tcm.sqlite');
  const 报告文件 = path.join(临时目录, 'app-sleep-reports.json');
  存储 = 创建数据存储(临时目录);
  存储.关闭();
  存储 = null;

  const 夹具 = 写夹具数据库(数据库文件);
  await 写入报告契约(报告文件, 夹具.报告列表);

  // 5. 非执行时段不得进入设备、患者或外部报告读取。
  let 非时段外部读取次数 = 0;
  const 非时段结果 = await 运行规则任务({
    数据存储: {},
    现在: new Date('2026-12-28T19:00:00.000+08:00'),
    报告来源: 报告文件,
    读取睡眠报告: async () => {
      非时段外部读取次数 += 1;
      return { status: 'ok', reportsByMac: new Map() };
    },
  });
  assert.equal(非时段结果.status, 'skipped');
  assert.equal(非时段外部读取次数, 0);

  存储 = 创建数据存储(临时目录);
  let 模拟失败次数 = 0;
  const 隔离结果 = await 运行规则任务({
    数据存储: 存储,
    现在: 执行时间,
    报告来源: 报告文件,
    规则评估器: {
      H01: (参数) => {
        if (参数.设备.机构设备编号 === 夹具.设备.甲设备.机构设备编号) {
          模拟失败次数 += 1;
          throw new Error('模拟单设备规则失败');
        }
        return 评估H01(参数);
      },
    },
  });
  assert.equal(模拟失败次数, 1);
  assert.equal(隔离结果.status, 'completed');
  assert.equal(隔离结果.createdEvents, 2, '第一台设备失败时，其他可评估设备仍应生成事件');
  assert.ok(
    隔离结果.failures.some((失败) => 失败.scope === 'rule' && /模拟单设备规则失败/.test(失败.message)),
    '失败必须被记录',
  );
  assert.equal(读取事件列表(数据库文件).length, 2);

  const 首次结果 = await 运行规则任务({
    数据存储: 存储,
    现在: 执行时间,
    报告来源: 报告文件,
    规则评估器: 仅H01评估器,
  });
  assert.equal(首次结果.status, 'completed');
  assert.equal(首次结果.createdEvents, 1, '前次失败的设备在重跑时应恢复处理');
  assert.equal(首次结果.duplicateEvents, 2, '已存在事件必须按幂等键跳过');
  assert.deepEqual(首次结果.failures, []);

  const 重复结果 = await 运行规则任务({
    数据存储: 存储,
    现在: 执行时间,
    报告来源: 报告文件,
    规则评估器: 仅H01评估器,
  });
  assert.equal(重复结果.createdEvents, 0);
  assert.equal(重复结果.duplicateEvents, 3);

  const 事件列表 = 读取事件列表(数据库文件);
  assert.equal(事件列表.length, 3, '只有三台符合条件且命中的本地设备应生成事件');

  const 甲事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === 夹具.设备.甲设备.机构设备编号,
  );
  assert.ok(甲事件);
  assert.equal(甲事件.tenant_id, 夹具.租户.甲租户);
  assert.equal(甲事件.patient_id, 夹具.设备.甲设备.患者编号列表[1], '多患者应选绑定时间更晚者');
  assert.equal(甲事件.device_mac, 'AABBCCDDEEFF');
  assert.equal(甲事件.rule_code, 'H01');
  assert.equal(甲事件.event_code, '5101');
  assert.equal(甲事件.rule_name, '身体不适、感染相关线索');
  assert.equal(甲事件.hit_status, 'HIT');
  assert.equal(甲事件.is_read, 0);
  assert.equal(甲事件.occur_time, '2026-12-28T12:00:00.000+08:00');
  assert.equal(甲事件.eval_date, 计算日);
  assert.equal(甲事件.source_report_id, 800, '去重应选 leave_bed 最早且主键更小的报告');
  assert.equal(
    甲事件.idempotency_key,
    `RULE:${夹具.设备.甲设备.患者编号列表[1]}:${夹具.设备.甲设备.机构设备编号}:20261228:H01`,
  );
  const 甲证据 = 解析证据(甲事件);
  const 甲心率证据 = 甲证据.branches.find((项) => 项.indicatorCode === 'H');
  assert.equal(甲心率证据.baselineCount, 20, '绑定日前报告不得进入基线');
  assert.equal(甲心率证据.baseline, 60);
  assert.equal(甲心率证据.limit, 5);
  assert.deepEqual(甲心率证据.recent, [70]);
  assert.deepEqual(甲心率证据.delta, [10]);
  assert.equal(甲心率证据.met, true);
  assert.equal(甲证据.breaches.length, 2);
  assert.match(甲事件.detail, /H01/);
  assert.match(甲事件.detail, /70/);
  assert.match(甲事件.detail, /18/);

  const 同MAC事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === 夹具.设备.甲同MAC设备.机构设备编号,
  );
  assert.ok(同MAC事件, '同一归一化 MAC 的多台本地设备应分别计算并分别生成事件');
  assert.equal(
    同MAC事件.patient_id,
    夹具.设备.甲同MAC设备.患者编号列表[1],
    '绑定时间相同时应选择主键更大的患者',
  );
  assert.equal(
    同MAC事件.idempotency_key,
    `RULE:${夹具.设备.甲同MAC设备.患者编号列表[1]}:${夹具.设备.甲同MAC设备.机构设备编号}:20261228:H01`,
  );
  assert.equal(解析证据(同MAC事件).branches[0].baselineCount, 28);

  const 十四晚事件 = 事件列表.find(
    (事件) => 事件.tenant_device_id === 夹具.设备.甲十四晚设备.机构设备编号,
  );
  assert.ok(十四晚事件, '14 个有效历史夜晚应满足最低基线样本数');
  assert.equal(解析证据(十四晚事件).branches[0].baselineCount, 14);

  const 禁止生成事件设备编号 = [
    夹具.设备.甲无患者设备.机构设备编号,
    夹具.设备.甲占位设备.机构设备编号,
    夹具.设备.甲缺绑定时间设备.机构设备编号,
    夹具.设备.甲未来绑定设备.机构设备编号,
    夹具.设备.甲空白MAC设备.机构设备编号,
    夹具.设备.甲十三晚设备.机构设备编号,
    夹具.设备.甲绑定后不足设备.机构设备编号,
    夹具.设备.甲无效指标设备.机构设备编号,
    夹具.设备.甲删除报告设备.机构设备编号,
    夹具.设备.甲次日报告设备.机构设备编号,
    夹具.设备.乙禁用规则设备.机构设备编号,
  ];
  for (const 设备编号 of 禁止生成事件设备编号) {
    assert.equal(
      事件列表.some((事件) => 事件.tenant_device_id === 设备编号),
      false,
      `设备 ${设备编号} 不应生成事件`,
    );
  }

  // 6. H01 关闭或当前批次没有已实现的可执行规则时，不读取外部报告。
  let 关闭规则外部读取次数 = 0;
  const 关闭规则结果 = await 运行规则任务({
    数据存储: 存储,
    现在: 执行时间,
    报告来源: 报告文件,
    读取睡眠报告: async () => {
      关闭规则外部读取次数 += 1;
      return { status: 'ok', reportsByMac: new Map() };
    },
    规则评估器: {},
  });
  assert.equal(关闭规则结果.status, 'skipped');
  assert.equal(关闭规则外部读取次数, 0);


  // 7. 两个连接并发写入同一幂等键时只能保留一条事件。
  const 并发目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket18-concurrent-'));
  try {
    let 初始化存储 = 创建数据存储(并发目录);
    初始化存储.关闭();
    初始化存储 = null;
    const 并发数据库文件 = path.join(并发目录, 'tcm.sqlite');
    const 并发报告文件 = path.join(并发目录, 'app-sleep-reports.json');
    const 并发数据库 = new DatabaseSync(并发数据库文件);
    let 并发租户;
    let 并发设备;
    try {
      并发租户 = 插入租户(并发数据库, 'Ticket18 并发机构');
      并发设备 = 插入设备与患者(并发数据库, 并发租户, '并发设备', '700000000001', [
        { name: '并发患者', mobile: '13818000020', boundAt: 上海时间('2026-11-29') },
      ]);
    } finally {
      并发数据库.close();
    }
    const 并发报告 = [];
    let 并发编号 = 1;
    追加稳定历史(并发报告, () => 并发编号++, '700000000001', 28);
    并发报告.push(
      构造睡眠报告({
        id: 并发编号++,
        mac: '700000000001',
        day: 计算日,
        heartRate: 70,
        respiratory: 18,
      }),
    );
    await 写入报告契约(并发报告文件, 并发报告);
    const 并发存储甲 = 创建数据存储(并发目录);
    const 并发存储乙 = 创建数据存储(并发目录);
    let 并发结果甲;
    let 并发结果乙;
    try {
      [并发结果甲, 并发结果乙] = await Promise.all([
        运行规则任务({
          数据存储: 并发存储甲,
          现在: 执行时间,
          报告来源: 并发报告文件,
          规则评估器: 仅H01评估器,
        }),
        运行规则任务({
          数据存储: 并发存储乙,
          现在: 执行时间,
          报告来源: 并发报告文件,
          规则评估器: 仅H01评估器,
        }),
      ]);
    } finally {
      并发存储甲.关闭();
      并发存储乙.关闭();
    }
    assert.deepEqual(并发结果甲.failures, []);
    assert.deepEqual(并发结果乙.failures, []);
    assert.equal(
      [并发结果甲, 并发结果乙].reduce((合计, 结果) => 合计 + 结果.createdEvents, 0),
      1,
      '并发执行时只能有一次插入成功',
    );
    assert.equal(
      [并发结果甲, 并发结果乙].reduce((合计, 结果) => 合计 + 结果.duplicateEvents, 0),
      1,
      '另一路并发写入必须按唯一冲突幂等跳过',
    );
    const 并发事件 = 读取事件列表(并发数据库文件);
    assert.equal(并发事件.length, 1);
    assert.equal(并发事件[0].patient_id, 并发设备.患者编号列表[0]);
  } finally {
    await rm(并发目录, { recursive: true, force: true });
  }

  // 8. 单个外部批次失败后，后续批次继续处理。
  const 批次目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket18-batch-'));
  try {
    let 初始化存储 = 创建数据存储(批次目录);
    初始化存储.关闭();
    初始化存储 = null;
    const 批次数据库文件 = path.join(批次目录, 'tcm.sqlite');
    const 批次报告文件 = path.join(批次目录, 'app-sleep-reports.json');
    const 批次数据库 = new DatabaseSync(批次数据库文件);
    let 批次租户;
    let 第一台设备;
    let 第二台设备;
    try {
      批次租户 = 插入租户(批次数据库, 'Ticket18 批次机构');
      第一台设备 = 插入设备与患者(批次数据库, 批次租户, '批次第一台', '710000000001', [
        { name: '批次患者甲', mobile: '13818000021', boundAt: 上海时间('2026-11-29') },
      ]);
      第二台设备 = 插入设备与患者(批次数据库, 批次租户, '批次第二台', '710000000002', [
        { name: '批次患者乙', mobile: '13818000022', boundAt: 上海时间('2026-11-29') },
      ]);
    } finally {
      批次数据库.close();
    }
    const 批次报告 = [];
    let 批次编号 = 1;
    for (const mac of ['710000000001', '710000000002']) {
      追加稳定历史(批次报告, () => 批次编号++, mac, 28);
      批次报告.push(
        构造睡眠报告({
          id: 批次编号++,
          mac,
          day: 计算日,
          heartRate: 70,
          respiratory: 18,
        }),
      );
    }
    await 写入报告契约(批次报告文件, 批次报告);
    const 批次存储 = 创建数据存储(批次目录);
    let 外部批次调用次数 = 0;
    let 批次结果;
    try {
      批次结果 = await 运行规则任务({
        数据存储: 批次存储,
        现在: 执行时间,
        报告来源: 批次报告文件,
        批次大小: 1,
        规则评估器: 仅H01评估器,
        读取睡眠报告: async (参数) => {
          外部批次调用次数 += 1;
          if (外部批次调用次数 === 1) {
            return {
              status: 'unavailable',
              message: '模拟批次读取失败',
              detail: '模拟批次读取失败',
              reportsByMac: new Map(),
            };
          }
          return await 读取睡眠报告契约(参数);
        },
      });
    } finally {
      批次存储.关闭();
    }
    assert.equal(外部批次调用次数, 2);
    assert.equal(批次结果.createdEvents, 1, '第二批设备不得被第一批失败阻断');
    assert.ok(批次结果.failures.some((失败) => 失败.scope === 'batch'));
    const 批次事件 = 读取事件列表(批次数据库文件);
    assert.equal(批次事件.length, 1);
    assert.equal(批次事件[0].tenant_device_id, 第二台设备.机构设备编号);
    assert.notEqual(批次事件[0].tenant_device_id, 第一台设备.机构设备编号);
  } finally {
    await rm(批次目录, { recursive: true, force: true });
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (存储) 存储.关闭();
  await rm(临时目录, { recursive: true, force: true });
}
