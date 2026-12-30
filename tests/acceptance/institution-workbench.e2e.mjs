import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 25：机构工作台运行概览';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), `缺少应用入口 ${path.relative(根目录, 服务入口)}`);

function 上海日期(偏移天数 = 0) {
  const 毫秒 = Date.now() + 8 * 60 * 60 * 1000 + 偏移天数 * 24 * 60 * 60 * 1000;
  return new Date(毫秒).toISOString().slice(0, 10);
}

function 发生时间(偏移天数, 小时) {
  return `${上海日期(偏移天数)}T${String(小时).padStart(2, '0')}:00:00.000+08:00`;
}

async function 获取空闲端口() {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address ? address.port : 0;
      server.close((error) => (error ? reject(error) : resolve(port)));
    });
  });
}

function 启动服务(port, dataDir, externalFile, reportFile) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      TCM_EXTERNAL_BINDING_SOURCE: externalFile,
      TCM_APP_DAY_REPORT_SOURCE: reportFile,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => {
    output += chunk.toString();
  });
  child.stderr.on('data', (chunk) => {
    output += chunk.toString();
  });
  return { child, 读取输出: () => output };
}

async function 等待服务可用(baseURL, service) {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (service.child.exitCode !== null) {
      assert.fail(`应用启动失败，退出码 ${service.child.exitCode}：\n${service.读取输出()}`);
    }
    try {
      const response = await fetch(`${baseURL}/api/health`);
      if (response.ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.fail(`应用未能在 15 秒内启动：\n${service.读取输出()}`);
}

async function 停止服务(service) {
  if (!service || service.child.exitCode !== null) return;
  const exited = new Promise((resolve) => service.child.once('exit', resolve));
  service.child.kill('SIGTERM');
  await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (service.child.exitCode === null) service.child.kill('SIGKILL');
}

function 生成测试Logo() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

function 查找浏览器路径() {
  return 浏览器候选路径.find((candidate) => existsSync(candidate));
}

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

async function 接口登录(request, baseURL, 账号, 密码) {
  return await request.post(`${baseURL}/api/auth/login`, {
    data: { username: 账号, password: 密码 },
  });
}

async function 创建机构(超级管理员上下文, baseURL, 名称, 手机号) {
  const response = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: 名称.slice(0, 3),
      contactName: '工作台负责人',
      contactMobile: 手机号,
      status: 'enabled',
      remark: 'Ticket 25 工作台验证',
      logo: {
        name: 'ticket25-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, `应能创建机构夹具“${名称}”`);
  return (await response.json()).item;
}

async function 准备机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号, 新密码) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 账号 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 新密码 },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, 新密码)).status(), 200);
  return { 账号, 上下文 };
}

async function 写入外部契约(文件, devices) {
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`,
    'utf8',
  );
}

async function 写入日报契约(文件, reports) {
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), reports }, null, 2)}\n`,
    'utf8',
  );
}

function 写入业务夹具(数据库文件, 机构, 管理员) {
  const 数据库 = new DatabaseSync(数据库文件);
  const 创建时间 = new Date().toISOString();
  try {
    数据库.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        device_id INTEGER,
        device_mac TEXT NOT NULL,
        rule_code TEXT NOT NULL,
        event_code TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        hit_status TEXT NOT NULL CHECK (hit_status IN ('HIT')),
        eval_date TEXT NOT NULL,
        source_report_id INTEGER,
        occur_time TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
        idempotency_key TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
        UNIQUE (tenant_id, idempotency_key),
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
    `);
    数据库.exec('BEGIN IMMEDIATE');
    try {
      const 新增患者 = (机构编号, 设备, 名称, 手机号, 是否占位, 是否绑定设备) => {
        const 结果 = 数据库
          .prepare(`
            INSERT INTO patients (
              tenant_id, tenant_device_id, device_mac, name, mobile, remark,
              is_placeholder, bound_at, recent_score, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            机构编号,
            是否绑定设备 ? 设备.机构设备编号 : null,
            是否绑定设备 ? 设备.mac : null,
            名称,
            手机号,
            是否占位 ? '' : '工作台验证患者',
            是否占位 ? 1 : 0,
            是否占位 ? null : 创建时间,
            null,
            创建时间,
            创建时间,
          );
        return Number(结果.lastInsertRowid);
      };

      const 新增设备 = (机构编号, mac, 名称, 是否绑定, 手机号 = null) => {
        const 设备编号 = Number(
          数据库
            .prepare(`
              INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
              VALUES (?, 'T25', ?, ?, ?, ?)
            `)
            .run(mac, 名称, 机构编号, 创建时间, 创建时间).lastInsertRowid,
        );
        const 机构设备编号 = Number(
          数据库
            .prepare(`
              INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
              VALUES (?, ?, ?, ?)
            `)
            .run(机构编号, 设备编号, 创建时间, 创建时间).lastInsertRowid,
        );
        const 设备 = { 设备编号, 机构设备编号, mac, 名称 };
        const 患者编号 = 新增患者(
          机构编号,
          设备,
          是否绑定 ? 名称.replace('设备', '患者') : '',
          是否绑定 ? 手机号 : null,
          !是否绑定,
          是否绑定,
        );
        return { ...设备, 患者编号 };
      };

      const 甲设备 = [];
      for (let 索引 = 0; 索引 < 12; 索引 += 1) {
        const 编号 = String(索引 + 1).padStart(2, '0');
        const 是否绑定 = 索引 < 4;
        甲设备.push(
          新增设备(
            机构.甲.id,
            `A250000000${编号}`,
            `工作台设备${编号}`,
            是否绑定,
            是否绑定 ? `138000250${String(索引 + 1).padStart(2, '0')}` : null,
          ),
        );
      }
      const 乙设备 = 新增设备(机构.乙.id, 'B25000000001', '乙机构设备', true, '13800025101');

      const 未读患者 = [];
      for (let 索引 = 0; 索引 < 8; 索引 += 1) {
        未读患者.push(
          新增患者(
            机构.甲.id,
            null,
            `未读患者${['一', '二', '三', '四', '五', '六', '七', '八'][索引]}`,
            `139000250${String(索引 + 1).padStart(2, '0')}`,
            false,
            false,
          ),
        );
      }
      const 已读患者 = 新增患者(
        机构.甲.id,
        null,
        '已读患者',
        '13900025101',
        false,
        false,
      );
      const 删除患者 = 新增患者(
        机构.甲.id,
        null,
        '已删除事件患者',
        '13900025102',
        false,
        false,
      );
      const 乙患者 = 新增患者(
        机构.乙.id,
        null,
        '乙机构未读患者',
        '13900025103',
        false,
        false,
      );

      const 新增事件 = ({
        机构编号,
        患者编号,
        设备,
        规则编号,
        规则名称,
        评估日期,
        发生时刻,
        是否已读,
        是否删除,
        键,
      }) =>
        Number(
          数据库
            .prepare(`
              INSERT INTO abnormal_events (
                tenant_id, patient_id, tenant_device_id, device_id, device_mac,
                rule_code, event_code, rule_name, hit_status, eval_date,
                source_report_id, occur_time, is_read, idempotency_key,
                evidence_json, detail, created_at, updated_at, deleted
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HIT', ?, ?, ?, ?, ?, '{}', ?, ?, ?, ?)
            `)
            .run(
              机构编号,
              患者编号,
              设备.机构设备编号,
              设备.设备编号,
              设备.mac,
              规则编号,
              `51${规则编号.slice(1)}`,
              规则名称,
              评估日期,
              25000,
              发生时刻,
              是否已读 ? 1 : 0,
              键,
              `${规则名称}：工作台验证事件`,
              创建时间,
              创建时间,
              是否删除 ? 1 : 0,
            ).lastInsertRowid,
        );

      const 规则 = [
        ['H01', '身体不适、感染相关线索'],
        ['H02', '呼吸状态变化'],
        ['H03', '夜间心率明显升高'],
        ['H04', '夜间心率明显降低'],
        ['H05', '夜间翻身异常增多'],
      ];
      const 未读安排 = [
        [0, 0, 10],
        [0, 1, 9],
        [-1, 2, 8],
        [-2, 3, 7],
        [-2, 4, 6],
        [-3, 5, 5],
        [-6, 6, 4],
        [-20, 7, 3],
      ];
      for (const [索引, [日偏移, 患者索引, 小时]] of 未读安排.entries()) {
        const [规则编号, 规则名称] = 规则[索引 % 规则.length];
        新增事件({
          机构编号: 机构.甲.id,
          患者编号: 未读患者[患者索引],
          设备: 甲设备[0],
          规则编号,
          规则名称,
          评估日期: 上海日期(日偏移),
          发生时刻: 发生时间(日偏移, 小时),
          是否已读: false,
          是否删除: false,
          键: `T25:A:unread:${索引}`,
        });
      }
      新增事件({
        机构编号: 机构.甲.id,
        患者编号: 已读患者,
        设备: 甲设备[1],
        规则编号: 'H04',
        规则名称: '夜间心率明显降低',
        评估日期: 上海日期(0),
        发生时刻: 发生时间(0, 11),
        是否已读: true,
        是否删除: false,
        键: 'T25:A:read:today',
      });
      新增事件({
        机构编号: 机构.甲.id,
        患者编号: 已读患者,
        设备: 甲设备[1],
        规则编号: 'H05',
        规则名称: '夜间翻身异常增多',
        评估日期: 上海日期(-5),
        发生时刻: 发生时间(-5, 2),
        是否已读: true,
        是否删除: false,
        键: 'T25:A:read:old',
      });
      新增事件({
        机构编号: 机构.甲.id,
        患者编号: 删除患者,
        设备: 甲设备[2],
        规则编号: 'H03',
        规则名称: '夜间心率明显升高',
        评估日期: 上海日期(0),
        发生时刻: 发生时间(0, 12),
        是否已读: false,
        是否删除: true,
        键: 'T25:A:deleted:today',
      });
      for (let 索引 = 0; 索引 < 4; 索引 += 1) {
        新增事件({
          机构编号: 机构.乙.id,
          患者编号: 乙患者,
          设备: 乙设备,
          规则编号: 'H02',
          规则名称: '呼吸状态变化',
          评估日期: 上海日期(0),
          发生时刻: 发生时间(0, 13 - 索引),
          是否已读: false,
          是否删除: false,
          键: `T25:B:unread:${索引}`,
        });
      }
      数据库.exec('COMMIT');
      return { 管理员 };
    } catch (错误) {
      数据库.exec('ROLLBACK');
      throw 错误;
    }

  } finally {
    数据库.close();
  }
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket25-'));
const 数据目录 = path.join(临时目录, 'data');
const 数据库文件 = path.join(数据目录, 'tcm.sqlite');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 日报契约文件 = path.join(临时目录, 'app-day-reports.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;
const 甲管理员手机号 = '13700025001';
const 乙管理员手机号 = '13700025002';
const 丙管理员手机号 = '13700025003';

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  服务 = 启动服务(端口, 数据目录, 外部契约文件, 日报契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构甲 = await 创建机构(超级管理员上下文, baseURL, '和济堂工作台验证中心', '13700025011');
  const 机构乙 = await 创建机构(超级管理员上下文, baseURL, '岐黄工作台隔离中心', '13700025012');
  const 机构丙 = await 创建机构(超级管理员上下文, baseURL, '明德工作台空态中心', '13700025013');

  const 管理员甲 = await 准备机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构甲,
    甲管理员手机号,
    'WorkbenchA1',
  );
  const 管理员乙 = await 准备机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构乙,
    乙管理员手机号,
    'WorkbenchB1',
  );
  const 管理员丙 = await 准备机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构丙,
    丙管理员手机号,
    'WorkbenchC1',
  );

  const 绑定设备 = [];
  for (let 索引 = 0; 索引 < 12; 索引 += 1) {
    const 编号 = String(索引 + 1).padStart(2, '0');
    const 绑定 = 索引 < 4;
    const 状态 =
      索引 === 0 || 索引 === 1 || 索引 === 5
        ? 'online'
        : 索引 >= 2 && 索引 <= 4
          ? 'offline'
          : 'unknown';
    const 在线时刻 = 索引 < 7 ? new Date(Date.UTC(2026, 11, 28, 9 - 索引, 0, 0)).toISOString() : null;
    绑定设备.push({
      id: 索引 + 1,
      mac: `A250000000${编号}`,
      userId: 1000 + 索引,
      mobile: 绑定 ? `138000250${String(索引 + 1).padStart(2, '0')}` : null,
      enabled: true,
      deleted: false,
      onlineStatus: 状态,
      lastOnlineTime: 在线时刻,
    });
  }
  绑定设备.push({
    id: 99,
    mac: 'B25000000001',
    userId: 1099,
    mobile: '13800025101',
    enabled: true,
    deleted: false,
    onlineStatus: 'online',
    lastOnlineTime: '2026-12-28T12:00:00.000Z',
  });
  await 写入外部契约(外部契约文件, 绑定设备);

  const 今日 = 上海日期(0);
  await 写入日报契约(日报契约文件, [
    { id: 10, mac: 'A25000000001', reportDate: 今日, score: 80, deleted: false },
    { id: 11, mac: 'A25000000001', reportDate: 今日, score: 88, deleted: false },
    { id: 17, mac: 'A25000000001', reportDate: 上海日期(1), score: 99, deleted: false },
    { id: 12, mac: 'A25000000002', reportDate: 今日, score: 90, deleted: false },
    { id: 13, mac: 'A25000000003', reportDate: 今日, score: 91, deleted: true },
    { id: 14, mac: 'A25000000004', reportDate: 上海日期(-1), score: 92, deleted: false },
    { id: 15, mac: 'A25000000005', reportDate: 今日, score: 93, deleted: false },
    { id: 16, mac: 'B25000000001', reportDate: 今日, score: 89, deleted: false },
  ]);

  const 夹具 = 写入业务夹具(数据库文件, { 甲: 机构甲, 乙: 机构乙, 丙: 机构丙 }, 管理员甲.账号);

  const 概览响应 = await 管理员甲.上下文.request.get(`${baseURL}/api/tenant/workbench/overview`);
  assert.equal(概览响应.status(), 200, '机构管理员应能读取工作台运行概览');
  const 概览 = await 读取JSON(概览响应);
  assert.equal(概览.monitoringDate, 今日, '监测日期必须使用上海时区自然日');
  assert.deepEqual(概览.summary, {
    deviceTotal: 12,
    onlineDevices: 3,
    todaySleepReports: 2,
    unreadAbnormalEvents: 8,
  });
  assert.deepEqual(
    概览.latestUnreadEvents.map((事件) => 事件.patientName),
    ['未读患者一', '未读患者二', '未读患者三', '未读患者四', '未读患者五'],
    '最新未读异常必须按发生时间倒序且只取 5 条',
  );
  assert.deepEqual(
    概览.latestDevices.map((设备) => 设备.name),
    ['工作台设备01', '工作台设备02', '工作台设备03', '工作台设备04', '工作台设备05'],
    '最新设备必须按最后在线时间倒序且只取 5 条',
  );
  assert.deepEqual(
    概览.trend.map((点) => 点.count),
    [1, 1, 0, 1, 2, 1, 3],
    '近 7 日趋势应按评估日期统计全部未删除异常事件',
  );
  assert.equal(概览.degraded, false);
  assert.equal(概览.externalData.status, 'ok');
  assert.equal(概览.reportData.status, 'ok');

  const 乙概览响应 = await 管理员乙.上下文.request.get(`${baseURL}/api/tenant/workbench/overview`);
  assert.equal(乙概览响应.status(), 200);
  const 乙概览 = await 读取JSON(乙概览响应);
  assert.deepEqual(乙概览.summary, {
    deviceTotal: 1,
    onlineDevices: 1,
    todaySleepReports: 1,
    unreadAbnormalEvents: 4,
  });
  assert.equal(乙概览.latestUnreadEvents.length, 4);
  assert.equal(乙概览.latestUnreadEvents[0].patientName, '乙机构未读患者');

  const 丙概览响应 = await 管理员丙.上下文.request.get(`${baseURL}/api/tenant/workbench/overview`);
  assert.equal(丙概览响应.status(), 200);
  const 丙概览 = await 读取JSON(丙概览响应);
  assert.deepEqual(丙概览.summary, {
    deviceTotal: 0,
    onlineDevices: 0,
    todaySleepReports: 0,
    unreadAbnormalEvents: 0,
  });

  const 页面 = await 管理员甲.上下文.newPage();
  const 页面错误 = [];
  页面.on('pageerror', (错误) => 页面错误.push(String(错误)));
  let 概览请求次数 = 0;
  await 页面.route('**/api/tenant/workbench/overview', async (route) => {
    概览请求次数 += 1;
    if (概览请求次数 === 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
    }
    await route.continue();
  });
  await 页面.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 页面.getByText('正在加载机构工作区…', { exact: true }).waitFor();
  await 页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  await 页面.getByText(`监测日期：${今日}`, { exact: true }).waitFor();
  assert.equal(概览请求次数, 1, '进入工作台应只请求一次概览接口');

  const 设备总数卡片 = 页面.getByRole('button', { name: /设备总数/ });
  const 在线设备卡片 = 页面.getByRole('button', { name: /在线设备/ });
  const 今日报告链接 = 页面.getByRole('link', { name: /今日睡眠报告/ });
  const 待查阅链接 = 页面.getByRole('link', { name: /待查阅异常/ });
  assert.match(await 设备总数卡片.innerText(), /12/);
  assert.match(await 在线设备卡片.innerText(), /3/);
  assert.match(await 今日报告链接.innerText(), /2/);
  assert.match(await 待查阅链接.innerText(), /8/);

  const 最新异常区域 = 页面.getByRole('region', { name: '最新未读异常', exact: true });
  const 最新异常行 = 最新异常区域.locator('tbody tr');
  assert.equal(await 最新异常行.count(), 5, '最新异常卡片只能展示 5 条未读异常');
  assert.match(await 最新异常行.nth(0).innerText(), /未读患者一/);
  assert.match(await 最新异常行.nth(4).innerText(), /未读患者五/);
  assert.equal(await 最新异常区域.getByText('已读患者', { exact: true }).count(), 0);
  assert.equal(await 最新异常区域.getByText('已删除事件患者', { exact: true }).count(), 0);
  assert.equal(await 最新异常区域.getByRole('button').count(), 5, '最新异常卡片只有患者姓名可点击');
  assert.equal(await 最新异常区域.getByRole('link').count(), 0);
  await 最新异常行.nth(0).locator('td').first().click();
  assert.equal(await 页面.getByRole('dialog', { name: '患者资料', exact: true }).count(), 0);
  await 最新异常区域.getByRole('button', { name: '未读患者一', exact: true }).click();
  const 患者资料弹层 = 页面.getByRole('dialog', { name: '患者资料', exact: true });
  await 患者资料弹层.getByRole('heading', { name: '患者资料', exact: true }).waitFor();
  await 患者资料弹层.getByText('13900025001', { exact: true }).waitFor();
  await 患者资料弹层.getByRole('button', { name: '关闭患者资料', exact: true }).click();
  await 患者资料弹层.waitFor({ state: 'detached' });

  const 设备区域 = 页面.getByRole('region', { name: '设备在线状态', exact: true });
  const 在线设备行 = 设备区域.locator('tbody tr');
  assert.equal(await 在线设备行.count(), 5);
  for (let 索引 = 0; 索引 < 5; 索引 += 1) {
    assert.match(await 在线设备行.nth(索引).innerText(), new RegExp(`工作台设备0${索引 + 1}`));
    assert.equal(await 在线设备行.nth(索引).getByRole('button').count(), 0, '设备行本身不可点击');
    assert.equal(await 在线设备行.nth(索引).getByRole('link').count(), 0, '设备行本身不可点击');
  }
  await 在线设备行.nth(0).locator('td').first().click();
  assert.equal(await 页面.getByRole('dialog', { name: '设备清单', exact: true }).count(), 0);

  const 趋势区域 = 页面.getByRole('region', { name: '异常趋势', exact: true });
  const 柱状列表 = 趋势区域.getByRole('list', { name: '异常趋势柱状图', exact: true });
  assert.equal(await 柱状列表.getByRole('listitem').count(), 7);
  assert.deepEqual(
    await 柱状列表.locator('.workbench-trend-value').allTextContents(),
    ['1', '1', '0', '1', '2', '1', '3'],
  );
  assert.equal(await 柱状列表.locator('[title]').count(), 0, '趋势柱不得提供 Hover 明细');
  assert.equal(await 柱状列表.getByRole('button').count(), 0, '趋势柱不得可点击');
  assert.equal(await 柱状列表.getByRole('link').count(), 0, '趋势柱不得跳转');
  const 当前地址 = 页面.url();
  await 柱状列表.getByRole('listitem').nth(0).click({ force: true });
  assert.equal(页面.url(), 当前地址);
  await 趋势区域.getByRole('button', { name: '近 3 日', exact: true }).click();
  assert.equal(await 柱状列表.getByRole('listitem').count(), 3);
  assert.deepEqual(
    await 柱状列表.locator('.workbench-trend-value').allTextContents(),
    ['2', '1', '3'],
  );
  assert.equal(
    await 趋势区域.getByRole('button', { name: '近 3 日', exact: true }).getAttribute('aria-pressed'),
    'true',
  );
  assert.equal(概览请求次数, 1, '趋势切换不得重新请求概览或轮询');
  await 页面.waitForTimeout(450);
  assert.equal(概览请求次数, 1, '页面停留期间不得轮询概览接口');

  await 设备总数卡片.click();
  let 设备清单弹窗 = 页面.getByRole('dialog', { name: '设备清单', exact: true });
  await 设备清单弹窗.getByRole('heading', { name: '设备清单', exact: true }).waitFor();
  await 设备清单弹窗.getByRole('table', { name: '工作台设备清单', exact: true }).waitFor();
  await 设备清单弹窗.locator('.admin-select').getByText('全部', { exact: true }).waitFor();
  assert.equal(await 设备清单弹窗.locator('tbody tr').count(), 10, '设备清单固定每页 10 条');
  await 设备清单弹窗.getByRole('button', { name: '下一页', exact: true }).click();
  assert.equal(await 设备清单弹窗.locator('tbody tr').count(), 2);
  await 设备清单弹窗.getByRole('button', { name: '关闭设备清单', exact: true }).click();
  await 设备清单弹窗.waitFor({ state: 'detached' });

  await 在线设备卡片.click();
  设备清单弹窗 = 页面.getByRole('dialog', { name: '设备清单', exact: true });
  await 设备清单弹窗.getByRole('heading', { name: '设备清单', exact: true }).waitFor();
  await 设备清单弹窗.getByRole('table', { name: '工作台设备清单', exact: true }).waitFor();
  await 设备清单弹窗.locator('.admin-select').getByText('全部', { exact: true }).waitFor();
  assert.equal(await 设备清单弹窗.locator('tbody tr').count(), 10);
  await 设备清单弹窗.getByRole('button', { name: '关闭设备清单', exact: true }).click();
  await 设备清单弹窗.waitFor({ state: 'detached' });

  await 设备区域.getByRole('button', { name: '查看全部设备', exact: true }).click();
  设备清单弹窗 = 页面.getByRole('dialog', { name: '设备清单', exact: true });
  await 设备清单弹窗.getByRole('heading', { name: '设备清单', exact: true }).waitFor();
  await 设备清单弹窗.getByRole('table', { name: '工作台设备清单', exact: true }).waitFor();
  assert.equal(await 设备清单弹窗.locator('tbody tr').count(), 10);
  await 设备清单弹窗.getByRole('button', { name: '关闭设备清单', exact: true }).click();

  const 今日报告请求 = 页面.waitForResponse((响应) =>
    响应.request().method() === 'GET' && new URL(响应.url()).pathname === '/api/tenant/patients',
  );
  await 今日报告链接.click();
  const 今日报告响应 = await 今日报告请求;
  await 页面.waitForURL((地址) => 地址.pathname === '/tenant/patients');
  assert.equal(new URL(页面.url()).searchParams.get('reportOnly'), '1', '今日报告卡片必须预选有日报筛选');
  assert.equal(今日报告响应.status(), 200);
  const 筛选后患者 = await 读取JSON(今日报告响应);
  assert.equal(筛选后患者.summary.total, 2, '筛选与工作台报告指标应使用相同口径');
  assert.deepEqual(筛选后患者.items.map((项) => 项.deviceMac).sort(), ['A25000000001', 'A25000000002']);
  assert.ok(筛选后患者.items.every((项) => 项.latestReport.date === 今日));
  const 标记 = 页面.getByRole('button', { name: '移除当日有报告筛选' });
  await 标记.waitFor();
  await 页面.reload();
  await 标记.waitFor();
  const [全部患者响应] = await Promise.all([
    页面.waitForResponse((响应) => {
      const 地址 = new URL(响应.url());
      return 地址.pathname === '/api/tenant/patients' && !地址.searchParams.has('reportOnly');
    }),
    标记.click(),
  ]);
  assert.ok((await 读取JSON(全部患者响应)).summary.total > 2, '移除标记后应恢复未筛选列表');
  await 标记.waitFor({ state: 'detached' });
  await 页面.waitForURL((地址) => !地址.searchParams.has('reportOnly'));

  await 页面.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  await 待查阅链接.waitFor();
  await 待查阅链接.click();
  await 页面.waitForURL((地址) =>
    地址.pathname === '/tenant/abnormal-events' && 地址.searchParams.get('tab') === 'unread',
  );
  await 页面.getByRole('heading', { name: '异常事件', exact: true }).waitFor();
  assert.equal(
    await 页面.getByRole('tab', { name: /未读事件/ }).getAttribute('aria-selected'),
    'true',
  );

  const 失败页 = await 管理员甲.上下文.newPage();
  let 失败请求次数 = 0;
  await 失败页.route('**/api/tenant/workbench/overview', async (route) => {
    失败请求次数 += 1;
    if (失败请求次数 === 1) {
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'INTERNAL_ERROR', message: '服务暂时不可用，请稍后重试' }),
      });
      return;
    }
    await route.continue();
  });
  await 失败页.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 失败页.getByRole('alert').filter({ hasText: '工作台加载失败' }).waitFor();
  await 失败页.getByRole('button', { name: '重新加载', exact: true }).click();
  await 失败页.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  assert.match(await 失败页.getByRole('button', { name: /设备总数/ }).innerText(), /12/);
  await 失败页.close();

  const 空态页 = await 管理员丙.上下文.newPage();
  await 空态页.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 空态页.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  assert.match(await 空态页.getByRole('button', { name: /设备总数/ }).innerText(), /0/);
  assert.match(await 空态页.getByRole('button', { name: /在线设备/ }).innerText(), /0/);
  assert.match(await 空态页.getByRole('link', { name: /今日睡眠报告/ }).innerText(), /0/);
  assert.match(await 空态页.getByRole('link', { name: /待查阅异常/ }).innerText(), /0/);
  const 空态异常区域 = 空态页.getByRole('region', { name: '最新未读异常', exact: true });
  await 空态异常区域.getByText('暂无未读异常', { exact: true }).waitFor();
  const 空态设备区域 = 空态页.getByRole('region', { name: '设备在线状态', exact: true });
  await 空态设备区域.getByText('暂无设备', { exact: true }).waitFor();
  const 空态趋势区域 = 空态页.getByRole('region', { name: '异常趋势', exact: true });
  await 空态趋势区域.getByText('近 7 日暂无异常', { exact: true }).waitFor();
  assert.deepEqual(
    await 空态趋势区域.locator('.workbench-trend-value').allTextContents(),
    ['0', '0', '0', '0', '0', '0', '0'],
  );
  await 空态页.close();

  assert.deepEqual(页面错误, [], `工作台存在未捕获脚本错误：${页面错误.join('; ')}`);
  assert.ok(夹具.管理员, '夹具应保留管理员快照');
  await 页面.close();

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  if (服务) await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
