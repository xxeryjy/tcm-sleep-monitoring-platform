import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 13：平台跨机构删除患者档案';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 甲MAC = 'B13000000001';
const 乙MAC = 'B13000000002';
const 甲手机号 = '13800013001';
const 乙手机号 = '13800013002';
const 甲管理员手机号 = '13700013011';
const 乙管理员手机号 = '13700013012';
const 甲普通账号手机号 = '13700013021';
const 平台运营手机号 = '13700013031';

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), `缺少应用入口 ${path.relative(根目录, 服务入口)}`);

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

function 启动服务(port, dataDir, 外部契约文件) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      TCM_EXTERNAL_BINDING_SOURCE: 外部契约文件,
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
      // 服务仍在启动，继续等待。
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

async function 接口登录(request, baseURL, 账号, 密码) {
  return await request.post(`${baseURL}/api/auth/login`, {
    data: { username: 账号, password: 密码 },
  });
}

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

async function 创建机构(request, baseURL, fullName, shortName, contactMobile, remark) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName,
      shortName,
      contactName: '周主任',
      contactMobile,
      status: 'enabled',
      remark,
      logo: {
        name: `${shortName}.png`,
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, `应能创建机构 ${fullName}`);
  return (await response.json()).item;
}

async function 准备机构管理员上下文(超级管理员上下文, 浏览器, baseURL, 机构, 手机号) {
  const response = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(response.status(), 201, '应能创建机构管理员夹具');
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, 'Admin123')).status(), 200);
  return 上下文;
}

async function 准备普通账号上下文(浏览器, baseURL, 机构管理员上下文, 手机号) {
  const response = await 机构管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: { mobile: 手机号 },
  });
  assert.equal(response.status(), 201, '应能创建机构普通账号夹具');
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Viewer123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, 'Viewer123')).status(), 200);
  return 上下文;
}

async function 准备平台运营上下文(超级管理员上下文, 浏览器, baseURL, 手机号) {
  const response = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(response.status(), 201, '应能创建平台运营人员夹具');
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Operator123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, 'Operator123')).status(), 200);
  return 上下文;
}

async function 写入外部契约(文件) {
  const 原文 = `${JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    devices: [
      {
        id: 1301,
        mac: 甲MAC,
        userId: 1301,
        mobile: 甲手机号,
        enabled: true,
        deleted: false,
        onlineStatus: 1,
        lastOnlineTime: '2026-05-01T08:00:00.000Z',
      },
      {
        id: 1302,
        mac: 乙MAC,
        userId: 1302,
        mobile: 乙手机号,
        enabled: true,
        deleted: false,
        onlineStatus: 0,
        lastOnlineTime: '2026-05-02T08:00:00.000Z',
      },
    ],
  }, null, 2)}\n`;
  await writeFile(文件, 原文, 'utf8');
  return 原文;
}

async function 导入并同步患者(机构管理员上下文, baseURL, mac) {
  const importResponse = await 机构管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: `ticket13-${mac}.csv`,
        mimeType: 'text/csv',
        buffer: Buffer.from(`MAC\n${mac}\n`, 'utf8'),
      },
    },
  });
  assert.equal(importResponse.status(), 200, '机构管理员应能导入设备夹具');
  const listResponse = await 机构管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(listResponse.status(), 200);
  const list = await listResponse.json();
  const device = list.items.find((item) => item.mac === mac);
  assert.ok(device?.patient?.id, '外部绑定同步后应产生患者档案');
  return device;
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket13-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入外部契约(外部契约文件);
  const 初始外部契约 = await readFile(外部契约文件, 'utf8');

  服务 = 启动服务(端口, 数据目录, 外部契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 甲机构 = await 创建机构(
    超级管理员上下文.request,
    baseURL,
    '清和堂平台删档验证中心',
    '清和',
    '13700013001',
    'Ticket 13 甲机构',
  );
  const 乙机构 = await 创建机构(
    超级管理员上下文.request,
    baseURL,
    '仁和堂平台删档验证中心',
    '仁和',
    '13700013002',
    'Ticket 13 乙机构',
  );
  const 甲管理员上下文 = await 准备机构管理员上下文(
    超级管理员上下文,
    浏览器,
    baseURL,
    甲机构,
    甲管理员手机号,
  );
  const 乙管理员上下文 = await 准备机构管理员上下文(
    超级管理员上下文,
    浏览器,
    baseURL,
    乙机构,
    乙管理员手机号,
  );
  const 甲普通账号上下文 = await 准备普通账号上下文(
    浏览器,
    baseURL,
    甲管理员上下文,
    甲普通账号手机号,
  );
  const 平台运营上下文 = await 准备平台运营上下文(
    超级管理员上下文,
    浏览器,
    baseURL,
    平台运营手机号,
  );

  for (const mac of [甲MAC, 乙MAC]) {
    const response = await 超级管理员上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-13', name: `平台删档设备 ${mac.slice(-1)}` },
    });
    assert.equal(response.status(), 201, `应能创建设备 ${mac}`);
  }

  const 甲设备 = await 导入并同步患者(甲管理员上下文, baseURL, 甲MAC);
  const 乙设备 = await 导入并同步患者(乙管理员上下文, baseURL, 乙MAC);
  const 甲患者编号 = 甲设备.patient.id;
  const 乙患者编号 = 乙设备.patient.id;

  assert.equal(
    (await 甲管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${甲患者编号}`, {
      data: { name: '甲院待删患者', remark: '甲院删除后需保留备注' },
    })).status(),
    200,
    '应能准备甲机构患者备注',
  );
  assert.equal(
    (await 乙管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${乙患者编号}`, {
      data: { name: '乙院待删患者', remark: '乙院删除后需保留备注' },
    })).status(),
    200,
    '应能准备乙机构患者备注',
  );

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  let 历史审计编号列表;
  try {
    const 时间 = new Date().toISOString();
    数据库.exec(`
      CREATE TABLE abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        detail TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
      CREATE TABLE reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        metric TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
    `);
    for (const [机构, 患者编号, 设备, 标记] of [
      [甲机构, 甲患者编号, 甲设备, '甲院'],
      [乙机构, 乙患者编号, 乙设备, '乙院'],
    ]) {
      数据库.prepare(`
        INSERT INTO abnormal_events (tenant_id, patient_id, tenant_device_id, detail)
        VALUES (?, ?, ?, ?)
      `).run(机构.id, 患者编号, 设备.id, `${标记}删除前异常事件`);
      数据库.prepare(`
        INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric)
        VALUES (?, ?, ?, ?)
      `).run(机构.id, 患者编号, 设备.id, `${标记}删除前阅读记录`);
      数据库.prepare(`
        INSERT INTO audit_logs (
          actor_user_id, actor_account, actor_role, action, target_type,
          target_id, target_account, details_json, created_at
        ) VALUES (NULL, 'fixture', 'super_admin', 'fixture.ticket13', 'patient', ?, NULL, ?, ?)
      `).run(患者编号, JSON.stringify({ tenantId: 机构.id }), 时间);
    }
    历史审计编号列表 = 数据库
      .prepare("SELECT id FROM audit_logs WHERE action = 'fixture.ticket13' ORDER BY id")
      .all()
      .map((项) => 项.id);
  } finally {
    数据库.close();
  }

  const 删除前设备目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();

  // 目标能力红灯：平台超级管理员与运营人员应按机构读取患者。
  const 平台列表探针 = await 超级管理员上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${甲机构.id}`,
  );
  assert.equal(平台列表探针.status(), 200, '平台超级管理员应能按机构读取患者列表');
  const 平台列表结果 = await 读取JSON(平台列表探针);
  assert.equal(平台列表结果.items.length, 1, '甲机构患者列表应只包含本机构患者');
  assert.equal(平台列表结果.items[0].id, 甲患者编号);

  const 运营甲列表响应 = await 平台运营上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${甲机构.id}`,
  );
  assert.equal(运营甲列表响应.status(), 200, '平台运营人员应能按机构读取患者列表');
  const 运营乙列表响应 = await 平台运营上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${乙机构.id}`,
  );
  assert.equal(运营乙列表响应.status(), 200, '平台运营人员应能跨机构读取患者列表');
  assert.equal((await 读取JSON(运营乙列表响应)).items[0].id, 乙患者编号);

  // 机构权限与租户隔离：普通账号不能访问平台能力，机构管理员查询仍只返回本机构。
  const 普通平台访问响应 = await 甲普通账号上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${乙机构.id}`,
  );
  assert.equal(普通平台访问响应.status(), 403, '机构普通账号不能访问平台患者列表');
  assert.equal((await 读取JSON(普通平台访问响应)).code, 'FORBIDDEN');
  const 普通跨机构删除响应 = await 甲普通账号上下文.request.delete(
    `${baseURL}/api/platform/patients/${乙患者编号}`,
  );
  assert.equal(普通跨机构删除响应.status(), 403, '机构普通账号不能删除患者档案');
  const 管理员租户查询 = await 甲管理员上下文.request.get(
    `${baseURL}/api/tenant/patients?tenantId=${乙机构.id}`,
  );
  const 管理员租户结果 = await 读取JSON(管理员租户查询);
  assert.equal(管理员租户查询.status(), 200);
  assert.deepEqual(
    管理员租户结果.items.map((项) => 项.id),
    [甲患者编号],
    '机构端接口必须忽略外部 tenantId 参数并保持本机构隔离',
  );

  // 平台页面：超级管理员按机构查看，通过页面删除甲机构患者。
  const 超级页面 = await 超级管理员上下文.newPage();
  await 超级页面.goto('/patients', { waitUntil: 'domcontentloaded' });
  await 超级页面.getByRole('heading', { name: '患者管理', exact: true }).waitFor();
  assert.equal(
    await 超级页面.getByRole('link', { name: '患者管理', exact: true }).count(),
    1,
    '平台主导航应提供患者管理入口',
  );
  const 超级机构选择 = 超级页面.getByLabel('按机构查看', { exact: true });
  const [超级列表响应] = await Promise.all([
    超级页面.waitForResponse((项) => {
      return (
        项.request().method() === 'GET' &&
        new URL(项.url()).pathname === '/api/platform/patients' &&
        new URL(项.url()).searchParams.get('tenantId') === String(甲机构.id)
      );
    }),
    选择后台选项(超级机构选择, String(甲机构.id)),
  ]);
  assert.equal(超级列表响应.status(), 200);
  const 超级表格 = 超级页面.getByRole('table', { name: '平台患者列表', exact: true });
  const 甲行 = 超级表格.getByRole('row', { name: /甲院待删患者/ });
  await 甲行.getByText(甲手机号, { exact: true }).waitFor();
  await 甲行.getByText(甲机构.fullName, { exact: true }).waitFor();
  assert.equal(await 超级表格.getByRole('row', { name: /乙院待删患者/ }).count(), 0);
  await 甲行.getByRole('button', { name: '删除', exact: true }).click();
  const 患者删除确认框 = 超级页面.getByRole('dialog', { name: '确认删除平台患者', exact: true });
  await 患者删除确认框.waitFor();
  const [超级删除响应] = await Promise.all([
    超级页面.waitForResponse((项) => {
      return (
        项.request().method() === 'DELETE' &&
        new URL(项.url()).pathname === `/api/platform/patients/${甲患者编号}`
      );
    }),
    患者删除确认框.getByRole('button', { name: '确认删除', exact: true }).click(),
  ]);
  assert.equal(超级删除响应.status(), 200, '平台超级管理员应能通过页面删除患者');
  await 超级页面
    .getByText(`已删除患者 ${甲患者编号}，历史记录已保留`, { exact: true })
    .waitFor();
  await 超级表格.getByText('暂无患者档案', { exact: true }).waitFor();

  // 平台运营页面可查看乙机构患者；再通过生产接口删除乙机构患者。
  const 运营页面 = await 平台运营上下文.newPage();
  await 运营页面.goto('/patients', { waitUntil: 'domcontentloaded' });
  await 运营页面.getByRole('heading', { name: '患者管理', exact: true }).waitFor();
  const [运营页面响应] = await Promise.all([
    运营页面.waitForResponse((项) => {
      return (
        项.request().method() === 'GET' &&
        new URL(项.url()).pathname === '/api/platform/patients' &&
        new URL(项.url()).searchParams.get('tenantId') === String(乙机构.id)
      );
    }),
    选择后台选项(运营页面.getByLabel('按机构查看', { exact: true }), String(乙机构.id)),
  ]);
  assert.equal(运营页面响应.status(), 200);
  const 运营表格 = 运营页面.getByRole('table', { name: '平台患者列表', exact: true });
  await 运营表格.getByRole('row', { name: /乙院待删患者/ }).waitFor();
  assert.equal(
    await 运营表格.getByRole('row', { name: /甲院待删患者/ }).count(),
    0,
    '运营人员按乙机构查看时不得混入甲机构数据',
  );

  const 运营删除乙响应 = await 平台运营上下文.request.delete(
    `${baseURL}/api/platform/patients/${乙患者编号}`,
  );
  assert.equal(运营删除乙响应.status(), 200, '平台运营人员应能跨机构删除患者档案');
  assert.equal((await 读取JSON(运营删除乙响应)).id, 乙患者编号);
  const 重复删除响应 = await 平台运营上下文.request.delete(
    `${baseURL}/api/platform/patients/${乙患者编号}`,
  );
  assert.equal(重复删除响应.status(), 404, '重复删除已移除患者应返回不存在');

  const 甲删后列表 = await 超级管理员上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${甲机构.id}`,
  );
  const 乙删后列表 = await 超级管理员上下文.request.get(
    `${baseURL}/api/platform/patients?tenantId=${乙机构.id}`,
  );
  assert.equal((await 读取JSON(甲删后列表)).items.length, 0);
  assert.equal((await 读取JSON(乙删后列表)).items.length, 0);

  const 验证数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'), { readOnly: true });
  try {
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM patients WHERE id IN (?, ?)').get(甲患者编号, 乙患者编号).count,
      0,
      '两个机构的患者档案都应被删除',
    );
    for (const 标记 of ['甲院', '乙院']) {
      const 异常 = 验证数据库.prepare('SELECT patient_id FROM abnormal_events WHERE detail = ?').get(`${标记}删除前异常事件`);
      assert.ok(异常, `${标记}异常事件必须永久保留`);
      assert.equal(异常.patient_id, null, `${标记}异常事件应解除患者外键`);
      const 阅读 = 验证数据库.prepare('SELECT patient_id FROM reading_records WHERE metric = ?').get(`${标记}删除前阅读记录`);
      assert.ok(阅读, `${标记}阅读记录必须永久保留`);
      assert.equal(阅读.patient_id, null, `${标记}阅读记录应解除患者外键`);
      const 备注 = 验证数据库.prepare('SELECT patient_id, content FROM patient_remarks WHERE content = ?').get(`${标记}删除后需保留备注`);
      assert.ok(备注, `${标记}备注记录必须永久保留`);
      assert.equal(备注.patient_id, null, `${标记}备注应解除患者外键`);
    }
    for (const 审计编号 of 历史审计编号列表) {
      assert.equal(
        验证数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(审计编号).count,
        1,
        '平台删除患者不得删除历史审计日志',
      );
    }
    const 平台删除审计 = 验证数据库.prepare(`
      SELECT actor_role, target_id, details_json
      FROM audit_logs
      WHERE action = 'platform.patient.deleted' AND target_id IN (?, ?)
      ORDER BY id
    `).all(甲患者编号, 乙患者编号);
    assert.equal(平台删除审计.length, 2, '两次平台删除应分别产生审计日志');
    assert.deepEqual(
      平台删除审计.map((项) => 项.actor_role).sort(),
      ['platform_operator', 'super_admin'],
      '平台删除审计应记录超级管理员与运营人员角色',
    );
    for (const 审计 of 平台删除审计) {
      const 详情 = JSON.parse(审计.details_json);
      assert.ok([甲机构.id, 乙机构.id].includes(详情.tenantId), '平台删除审计应包含所属机构');
      assert.ok(详情.remark, '平台删除审计应包含删除前备注快照');
    }
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM devices WHERE mac IN (?, ?) AND tenant_id IN (?, ?)').get(
        甲MAC,
        乙MAC,
        甲机构.id,
        乙机构.id,
      ).count,
      2,
      '删除患者不得影响真实设备及其机构归属',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM tenant_devices WHERE id IN (?, ?)').get(甲设备.id, 乙设备.id).count,
      2,
      '删除患者不得删除机构设备关联',
    );
  } finally {
    验证数据库.close();
  }

  const 删除后设备目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  assert.deepEqual(删除后设备目录, 删除前设备目录, '平台删除患者不得改变全局设备目录');
  assert.equal(await readFile(外部契约文件, 'utf8'), 初始外部契约, '平台删除患者不得改写入用户侧绑定关系');

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
