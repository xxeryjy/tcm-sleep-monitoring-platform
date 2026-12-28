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
const 测试名称 = 'Ticket 26：平台工作台与多机构运营总览';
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

function 启动服务(port, dataDir, bindingFile) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      TCM_EXTERNAL_BINDING_SOURCE: bindingFile,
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

async function 页面登录(页面, 账号, 密码) {
  await 页面.getByLabel('账号', { exact: true }).fill(账号);
  await 页面.getByLabel('密码', { exact: true }).fill(密码);
  await 页面.getByRole('button', { name: '登录', exact: true }).click();
}

async function 写入绑定契约(文件, devices) {
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`,
    'utf8',
  );
}

async function 创建机构(超级管理员上下文, baseURL, 编号, 状态 = 'enabled') {
  const 名称 = `工作台机构${String(编号).padStart(2, '0')}`;
  const response = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: `平台${String(编号).padStart(2, '0')}`,
      contactName: `负责人${编号}`,
      contactMobile: `13700026${String(编号).padStart(3, '0')}`,
      status: 状态,
      remark: 'Ticket 26 平台工作台验证',
      logo: {
        name: `ticket26-${编号}.png`,
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  const 内容 = await 读取JSON(response);
  assert.equal(response.status(), 201, `应能创建机构夹具“${名称}”：${内容.message || ''}`);
  return 内容.item;
}

function 生成MAC(机构编号, 设备编号) {
  return `C${String(机构编号).padStart(2, '0')}D${String(设备编号).padStart(2, '0')}`.padEnd(12, '0');
}

function 写入平台夹具(数据库文件, 机构列表) {
  const 数据库 = new DatabaseSync(数据库文件);
  const 创建时间 = new Date().toISOString();
  const 注册日序列 = [3, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  const 在线数序列 = [3, 3, 3, 3, 2, 2, 2, 1, 1, 0, 0, 0];
  const 绑定数序列 = [2, 2, 2, 1, 4, 3, 2, 2, 1, 2, 2, 0];
  const 绑定设备 = [];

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
            26000,
            发生时刻,
            是否已读 ? 1 : 0,
            键,
            `${规则名称}：平台工作台验证事件`,
            创建时间,
            创建时间,
            是否删除 ? 1 : 0,
          );

      for (const [索引, 机构] of 机构列表.entries()) {
        const 机构序号 = 索引 + 1;
        const 注册时间 = `2026-01-${String(注册日序列[索引]).padStart(2, '0')}T00:00:00.000Z`;
        数据库
          .prepare('UPDATE tenants SET created_at = ?, updated_at = ? WHERE id = ?')
          .run(注册时间, 注册时间, 机构.id);

        const 机构设备 = [];
        for (let 设备序号 = 1; 设备序号 <= 4; 设备序号 += 1) {
          const mac = 生成MAC(机构序号, 设备序号);
          const 是否绑定 = 设备序号 <= 绑定数序列[索引];
          const 状态 =
            机构序号 === 12
              ? 'unknown'
              : 设备序号 <= 在线数序列[索引]
                ? 'online'
                : 'offline';
          const 手机号 = 是否绑定 ? `138026${String(机构序号).padStart(2, '0')}${String(设备序号).padStart(2, '0')}` : null;
          const 设备编号 = Number(
            数据库
              .prepare(`
                INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
                VALUES (?, 'T26', ?, ?, ?, ?)
              `)
              .run(mac, `设备${机构序号}-${设备序号}`, 机构.id, 创建时间, 创建时间).lastInsertRowid,
          );
          const 机构设备编号 = Number(
            数据库
              .prepare(`
                INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
                VALUES (?, ?, ?, ?)
              `)
              .run(机构.id, 设备编号, 创建时间, 创建时间).lastInsertRowid,
          );
          const 患者编号 = Number(
            数据库
              .prepare(`
                INSERT INTO patients (
                  tenant_id, tenant_device_id, device_mac, name, mobile, remark,
                  is_placeholder, bound_at, recent_score, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              `)
              .run(
                机构.id,
                机构设备编号,
                mac,
                是否绑定 ? `患者${机构序号}-${设备序号}` : '',
                手机号,
                是否绑定 ? '平台工作台验证患者' : '',
                是否绑定 ? 0 : 1,
                是否绑定 ? '2025-12-01T00:00:00.000Z' : null,
                null,
                创建时间,
                创建时间,
              ).lastInsertRowid,
          );
          const 设备 = {
            机构设备编号,
            设备编号,
            mac,
            患者编号,
          };
          机构设备.push(设备);
          绑定设备.push({
            id: 机构序号 * 10 + 设备序号,
            mac,
            userId: 2600 + 机构序号 * 10 + 设备序号,
            mobile: 手机号,
            enabled: true,
            deleted: false,
            onlineStatus: 状态 === 'unknown' ? 'unknown' : 状态 === 'online' ? 1 : 0,
            lastOnlineTime:
              状态 === 'online' ? '2026-12-28T08:00:00.000Z' : null,
          });
        }

        const 规则编号 = `H${String(((机构序号 - 1) % 14) + 1).padStart(2, '0')}`;
        const 规则名称 = `平台验证规则${机构序号}`;
        const 基础设备 = 机构设备[0];
        const 今日主事件键 = `T26:${机构序号}:today:unread`;
        新增事件({
          机构编号: 机构.id,
          患者编号: 基础设备.患者编号,
          设备: 基础设备,
          规则编号,
          规则名称,
          评估日期: 上海日期(0),
          发生时刻: 发生时间(0, 10),
          是否已读: false,
          是否删除: false,
          键: 今日主事件键,
        });
        新增事件({
          机构编号: 机构.id,
          患者编号: 基础设备.患者编号,
          设备: 基础设备,
          规则编号: 'H02',
          规则名称: '呼吸状态变化',
          评估日期: 上海日期(0),
          发生时刻: 发生时间(0, 9),
          是否已读: true,
          是否删除: false,
          键: `T26:${机构序号}:today:read`,
        });
      }

      const 机构一 = 机构列表[0];
      const 机构二 = 机构列表[1];
      const 机构三 = 机构列表[2];
      const 机构四 = 机构列表[3];
      const 查设备 = (机构编号, 序号) =>
        数据库
          .prepare('SELECT td.id AS id, td.device_id AS device_id, d.mac AS device_mac FROM tenant_devices td JOIN devices d ON d.id = td.device_id WHERE td.tenant_id = ? ORDER BY td.id LIMIT 1 OFFSET ?')
          .get(机构编号, 序号);
      const 查患者 = (机构编号) =>
        数据库.prepare('SELECT id FROM patients WHERE tenant_id = ? ORDER BY id LIMIT 1').get(机构编号);

      const 额外事件 = [
        [机构一, -1, false, false],
        [机构二, -2, false, false],
        [机构三, -20, false, false],
        [机构四, -5, true, false],
        [机构一, 0, false, true],
      ];
      for (const [索引, [机构, 日偏移, 是否已读, 是否删除]] of 额外事件.entries()) {
        const 设备记录 = 查设备(机构.id, 0);
        const 患者 = 查患者(机构.id);
        新增事件({
          机构编号: 机构.id,
          患者编号: 患者.id,
          设备: {
            机构设备编号: 设备记录.id,
            设备编号: 设备记录.device_id,
            mac: 设备记录.device_mac,
          },
          规则编号: 'H03',
          规则名称: '夜间心率明显升高',
          评估日期: 上海日期(日偏移),
          发生时刻: 发生时间(日偏移, 8),
          是否已读,
          是否删除,
          键: `T26:extra:${索引}`,
        });
      }

      数据库
        .prepare(`
          INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
          VALUES ('GLOBAL000001', 'T26', '未分配目录设备', NULL, ?, ?)
        `)
        .run(创建时间, 创建时间);
      数据库.exec('COMMIT');
    } catch (错误) {
      数据库.exec('ROLLBACK');
      throw 错误;
    }
  } finally {
    数据库.close();
  }

  return 绑定设备;
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket26-'));
const 数据目录 = path.join(临时目录, 'data');
const 数据库文件 = path.join(数据目录, 'tcm.sqlite');
const 绑定契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;
const 运营手机号 = '13800026001';

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入绑定契约(绑定契约文件, []);
  服务 = 启动服务(端口, 数据目录, 绑定契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 创建运营响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 运营手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建运营响应.status(), 201, '超级管理员应能创建平台运营账号');
  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, '888888')).status(), 200);
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Operator261' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, 'Operator261')).status(), 200);

  const 空概览响应 = await 超级管理员上下文.request.get(`${baseURL}/api/platform/workbench/overview`);
  assert.equal(空概览响应.status(), 200, '平台超级管理员应能读取平台工作台概览');
  const 空概览 = await 读取JSON(空概览响应);
  assert.deepEqual(空概览.summary, {
    institutions: 0,
    deviceTotal: 0,
    onlineDevices: 0,
    onlineRate: null,
    effectiveMonitoringPatients: 0,
    unreadAbnormalEvents: 0,
  });
  assert.equal(空概览.onlineRate, undefined);
  assert.equal(空概览.topTenants.length, 0);
  assert.equal(空概览.trend.length, 7);
  assert.ok(空概览.trend.every((点) => 点.count === 0));

  const 管理页 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 }, locale: 'zh-CN' });
  const 管理页面 = await 管理页.newPage();
  await 管理页面.goto('/login', { waitUntil: 'domcontentloaded' });
  await 页面登录(管理页面, 'admin', 'admin123');
  await 管理页面.waitForURL('**/tenants');
  await 管理页面.getByRole('link', { name: '平台工作台', exact: true }).click();
  await 管理页面.waitForURL('**/workbench');
  await 管理页面.getByRole('heading', { name: '平台工作台', exact: true }).waitFor();
  await 管理页面.getByText('在线率：—', { exact: true }).waitFor();
  assert.match(await 管理页面.getByText('入驻机构数', { exact: true }).locator('..').innerText(), /0/);
  await 管理页面.getByText('暂无机构', { exact: true }).waitFor();
  assert.deepEqual(
    await 管理页面.locator('.platform-trend-value').allTextContents(),
    ['0', '0', '0', '0', '0', '0', '0'],
  );

  const 机构列表 = [];
  for (let 编号 = 1; 编号 <= 12; 编号 += 1) {
    机构列表.push(await 创建机构(超级管理员上下文, baseURL, 编号, 编号 === 12 ? 'disabled' : 'enabled'));
  }

  const 机构管理员创建响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/tenants/${机构列表[0].id}/admins`,
    { data: { mobile: '13700026999' } },
  );
  assert.equal(机构管理员创建响应.status(), 201);
  const 机构管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(机构管理员上下文.request, baseURL, '13700026999', '888888')).status(), 200);
  assert.equal(
    (await 机构管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Tenant261' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(机构管理员上下文.request, baseURL, '13700026999', 'Tenant261')).status(), 200);

  const 绑定设备 = 写入平台夹具(数据库文件, 机构列表);
  await 写入绑定契约(绑定契约文件, 绑定设备);

  const 平台概览响应 = await 超级管理员上下文.request.get(`${baseURL}/api/platform/workbench/overview`);
  assert.equal(平台概览响应.status(), 200);
  const 平台概览 = await 读取JSON(平台概览响应);
  assert.deepEqual(平台概览.summary, {
    institutions: 12,
    deviceTotal: 48,
    onlineDevices: 20,
    onlineRate: 41.7,
    effectiveMonitoringPatients: 23,
    unreadAbnormalEvents: 15,
  });
  assert.deepEqual(
    平台概览.topTenants.map((机构) => 机构.fullName),
    [
      '工作台机构01',
      '工作台机构03',
      '工作台机构02',
      '工作台机构04',
      '工作台机构05',
      '工作台机构06',
      '工作台机构07',
      '工作台机构08',
      '工作台机构09',
      '工作台机构11',
    ],
  );
  assert.deepEqual(
    平台概览.trend.map((点) => 点.count),
    [0, 1, 0, 0, 1, 1, 24],
  );
  assert.equal(平台概览.degraded, false);
  assert.equal(平台概览.externalData.status, 'ok');
  assert.equal(
    平台概览.topTenants.find((机构) => 机构.fullName === '工作台机构12'),
    undefined,
    'Top 10 不应包含排名第 12 的机构',
  );

  const 运营概览响应 = await 运营上下文.request.get(`${baseURL}/api/platform/workbench/overview`);
  assert.equal(运营概览响应.status(), 200, '平台运营人员应能访问平台工作台');
  assert.deepEqual((await 运营概览响应.json()).summary, 平台概览.summary);

  const 机构越权响应 = await 机构管理员上下文.request.get(
    `${baseURL}/api/platform/workbench/overview`,
  );
  assert.equal(机构越权响应.status(), 403, '机构管理员不得访问平台工作台接口');

  await 管理页面.reload({ waitUntil: 'domcontentloaded' });
  await 管理页面.getByRole('heading', { name: '平台工作台', exact: true }).waitFor();
  await 管理页面.getByText('在线率：41.7%', { exact: true }).waitFor();
  assert.match(await 管理页面.getByText('入驻机构数', { exact: true }).locator('..').innerText(), /12/);
  assert.match(await 管理页面.getByText('平台设备总数', { exact: true }).locator('..').innerText(), /48/);
  assert.match(await 管理页面.getByText('有效在监患者', { exact: true }).locator('..').innerText(), /23/);
  assert.match(await 管理页面.getByText('全平台待查阅异常', { exact: true }).locator('..').innerText(), /15/);

  const Top10表格 = 管理页面.getByRole('table', { name: 'Top 10 机构概览', exact: true });
  const Top10行 = Top10表格.locator('tbody tr');
  assert.equal(await Top10行.count(), 10);
  assert.deepEqual(
    await Top10行.locator('td:nth-child(2) .strong-cell').allTextContents(),
    [
      '工作台机构01',
      '工作台机构03',
      '工作台机构02',
      '工作台机构04',
      '工作台机构05',
      '工作台机构06',
      '工作台机构07',
      '工作台机构08',
      '工作台机构09',
      '工作台机构11',
    ],
  );
  assert.equal(await Top10表格.getByText('工作台机构10', { exact: true }).count(), 0);
  assert.equal(await Top10表格.getByText('工作台机构12', { exact: true }).count(), 0);

  const 趋势区域 = 管理页面.getByRole('region', { name: '近 7 日全平台异常趋势', exact: true });
  const 趋势列表 = 趋势区域.getByRole('list', { name: '全平台异常趋势柱状图', exact: true });
  assert.equal(await 趋势列表.getByRole('listitem').count(), 7);
  assert.deepEqual(
    await 趋势列表.locator('.platform-trend-value').allTextContents(),
    ['0', '1', '0', '0', '1', '1', '24'],
  );
  assert.equal(await 趋势列表.getByRole('button').count(), 0);
  assert.equal(await 趋势列表.getByRole('link').count(), 0);

  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/workbench', { waitUntil: 'domcontentloaded' });
  await 运营页面.getByRole('heading', { name: '平台工作台', exact: true }).waitFor();
  await 运营页面.getByText('在线率：41.7%', { exact: true }).waitFor();
  await 运营页面.close();

  const 机构页面 = await 机构管理员上下文.newPage();
  await 机构页面.goto('/workbench', { waitUntil: 'domcontentloaded' });
  await 机构页面.waitForURL((地址) => 地址.pathname === '/tenant');
  await 机构页面.close();

  const 失败页 = await 管理页.newPage();
  let 失败请求次数 = 0;
  await 失败页.route('**/api/platform/workbench/overview', async (route) => {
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
  await 失败页.goto('/workbench', { waitUntil: 'domcontentloaded' });
  await 失败页.getByRole('alert').filter({ hasText: '平台工作台加载失败' }).waitFor();
  await 失败页.getByRole('button', { name: '重新加载', exact: true }).click();
  await 失败页.getByRole('heading', { name: '平台工作台', exact: true }).waitFor();
  await 失败页.getByText('在线率：41.7%', { exact: true }).waitFor();
  await 失败页.close();

  await 管理页面.close();
  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  if (服务) await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
