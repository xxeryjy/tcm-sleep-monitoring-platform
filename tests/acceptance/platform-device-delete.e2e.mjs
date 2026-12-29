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
const 测试名称 = 'Ticket 09：总后台删除设备与机构端同步移除';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 绑定删除MAC = 'E09000000001';
const 页面删除MAC = 'E09000000002';
const 运营探针MAC = 'E09000000003';
const 绑定手机号 = '13800009001';
const 机构管理员手机号 = '13700009011';
const 运营人员手机号 = '13700009021';
const 初始密码 = '888888';
const 新密码 = 'Admin123';
const 运营新密码 = 'Operator123';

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

async function 创建机构(request, baseURL) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: '清和堂总后台设备删除验证中心',
      shortName: '清和堂',
      contactName: '周主任',
      contactMobile: '13700009001',
      status: 'enabled',
      remark: 'Ticket 09 总后台设备删除验证',
      logo: {
        name: 'ticket09-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, '应能创建机构夹具');
  return (await response.json()).item;
}

async function 创建并登录机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 管理员 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, 初始密码)).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: 初始密码, newPassword: 新密码 },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, 新密码)).status(), 200);
  return { 管理员, 上下文 };
}

async function 创建平台运营账号(超级管理员上下文, baseURL) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 运营人员手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建响应.status(), 201, '应能创建平台运营账号夹具');
  return (await 创建响应.json()).item;
}

async function 创建平台运营登录上下文(浏览器, baseURL) {
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 运营人员手机号, 初始密码)).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: 初始密码, newPassword: 运营新密码 },
    })).status(),
    200,
  );
  assert.equal(
    (await 接口登录(上下文.request, baseURL, 运营人员手机号, 运营新密码)).status(),
    200,
  );
  return 上下文;
}

async function 创建设备(request, baseURL, mac, model, name) {
  const response = await request.post(`${baseURL}/api/devices`, {
    data: { mac, model, name },
  });
  assert.equal(response.status(), 201, `应能预先创建设备 ${mac}`);
  return (await response.json()).item;
}

function 构造导入文件(正文) {
  return {
    name: 'ticket09-institution-import.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(正文, 'utf8'),
  };
}

async function 导入机构设备(request, baseURL) {
  return await request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: 构造导入文件(`MAC\n${绑定删除MAC}\n${页面删除MAC}\n${运营探针MAC}\n`),
    },
  });
}

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket09-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await writeFile(
    外部契约文件,
    `${JSON.stringify({
      schemaVersion: 1,
      generatedAt: new Date().toISOString(),
      devices: [
        {
          id: 901,
          mac: 绑定删除MAC,
          userId: 901,
          mobile: 绑定手机号,
          enabled: true,
          deleted: false,
          onlineStatus: 1,
          lastOnlineTime: '2026-03-01T08:00:00.000Z',
        },
      ],
    }, null, 2)}\n`,
    'utf8',
  );
  const 删除前外部契约 = await readFile(外部契约文件, 'utf8');

  服务 = 启动服务(端口, 数据目录, 外部契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({
    headless: true,
    executablePath: 查找浏览器路径(),
  });

  const 超级管理员上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 机构 = await 创建机构(超级管理员上下文.request, baseURL);
  const { 上下文: 机构管理员上下文 } = await 创建并登录机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构,
    机构管理员手机号,
  );
  await 创建平台运营账号(超级管理员上下文, baseURL);
  const 运营上下文 = await 创建平台运营登录上下文(浏览器, baseURL);

  const 绑定设备 = await 创建设备(超级管理员上下文.request, baseURL, 绑定删除MAC, 'E-09-01', '绑定删除设备');
  const 页面删除设备 = await 创建设备(超级管理员上下文.request, baseURL, 页面删除MAC, 'E-09-02', '页面删除设备');
  const 运营探针设备 = await 创建设备(超级管理员上下文.request, baseURL, 运营探针MAC, 'E-09-03', '运营探针设备');

  const 初导入响应 = await 导入机构设备(机构管理员上下文.request, baseURL);
  assert.equal(初导入响应.status(), 200);
  assert.equal((await 初导入响应.json()).importedCount, 3, '机构应成功导入三台设备作为删除测试夹具');

  const 机构设备响应 = await 机构管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(机构设备响应.status(), 200);
  const 机构设备列表 = (await 机构设备响应.json()).items;
  const 机构绑定设备 = 机构设备列表.find((项) => 项.mac === 绑定删除MAC);
  assert.equal(机构绑定设备?.patient?.mobile, 绑定手机号, '外部绑定手机号应同步到机构患者');
  assert.equal(机构绑定设备?.patient?.isPlaceholder, false);

  const 绑定患者编号 = 机构绑定设备.patient.id;
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  let 历史审计编号;
  try {
    const 时间 = new Date().toISOString();
    数据库.prepare(`
      UPDATE patients SET name = ?, remark = ?, updated_at = ? WHERE id = ?
    `).run('李留档', '总后台删设备后必须保留的患者备注', 时间, 绑定患者编号);
    数据库.prepare(`
      CREATE TABLE abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        detail TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      )
    `).run();
    数据库.prepare(`
      CREATE TABLE reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        metric TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      )
    `).run();
    数据库.prepare(`
      INSERT INTO abnormal_events (tenant_id, patient_id, tenant_device_id, detail)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 绑定患者编号, 机构绑定设备.id, '总后台删除前异常事件');
    数据库.prepare(`
      INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 绑定患者编号, 机构绑定设备.id, '总后台删除前阅读记录');
    数据库.prepare(`
      INSERT INTO audit_logs (
        actor_user_id, actor_account, actor_role, action, target_type,
        target_id, target_account, details_json, created_at
      ) VALUES (NULL, 'fixture', 'super_admin', 'fixture.ticket09', 'patient', ?, NULL, ?, ?)
    `).run(绑定患者编号, JSON.stringify({ preserved: true }), 时间);
    历史审计编号 = 数据库.prepare(`
      SELECT id FROM audit_logs WHERE action = 'fixture.ticket09' ORDER BY id DESC LIMIT 1
    `).get().id;
  } finally {
    数据库.close();
  }

  // 1. 超级管理员可以删除已绑定患者且被机构导入的全局设备。
  const 超级管理员删除响应 = await 超级管理员上下文.request.delete(
    `${baseURL}/api/devices/${绑定设备.id}`,
  );
  assert.equal(超级管理员删除响应.status(), 200, '平台超级管理员应能删除全局设备');
  const 超级管理员删除内容 = await 读取JSON(超级管理员删除响应);
  assert.equal(超级管理员删除内容.id, 绑定设备.id);
  assert.equal(超级管理员删除内容.mac, 绑定删除MAC);

  const 删除后全局目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  assert.equal(
    删除后全局目录.items.some((项) => 项.mac === 绑定删除MAC),
    false,
    '删除后总后台设备目录不再显示该设备',
  );

  const 删除后机构设备 = await (await 机构管理员上下文.request.get(`${baseURL}/api/tenant/devices`)).json();
  assert.equal(
    删除后机构设备.items.some((项) => 项.mac === 绑定删除MAC),
    false,
    '总后台删除设备后机构端对应设备记录应同步消失',
  );

  const 验证数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM devices WHERE id = ?').get(绑定设备.id).count,
      0,
      '全局设备目录记录应删除',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM tenant_devices WHERE id = ?').get(机构绑定设备.id).count,
      0,
      '机构设备关联应同步删除',
    );
    const 留存患者 = 验证数据库.prepare(`
      SELECT id, tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder
      FROM patients WHERE id = ?
    `).get(绑定患者编号);
    assert.ok(留存患者, '删除全局设备时原患者档案必须保留');
    assert.equal(留存患者.name, '李留档');
    assert.equal(留存患者.remark, '总后台删设备后必须保留的患者备注');
    assert.equal(留存患者.mobile, 绑定手机号);
    assert.equal(留存患者.is_placeholder, 0);
    assert.equal(留存患者.device_mac, null, '删除全局设备后患者记录中的设备 MAC 必须清空');
    assert.equal(留存患者.tenant_device_id, null, '删除全局设备后患者设备关联必须清空');
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE patient_id = ?').get(绑定患者编号).count,
      1,
      '历史异常事件必须永久保留',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE patient_id = ?').get(绑定患者编号).count,
      1,
      '历史阅读记录必须永久保留',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(历史审计编号).count,
      1,
      '历史审计日志必须永久保留',
    );
  } finally {
    验证数据库.close();
  }
  assert.equal(
    await readFile(外部契约文件, 'utf8'),
    删除前外部契约,
    '平台删除设备不得改变用户 App、真实设备或用户侧绑定关系',
  );

  // 2. 运营人员看不到删除、报废、调拨入口，直接调用删除接口被拒绝。
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/devices', { waitUntil: 'domcontentloaded' });
  await 运营页面.getByRole('heading', { name: '设备目录', exact: true }).waitFor();
  await 运营页面.getByRole('row', { name: new RegExp(页面删除MAC) }).waitFor();
  assert.equal(
    await 运营页面.getByRole('button', { name: '删除', exact: true }).count(),
    0,
    '平台运营人员页面不应显示删除设备入口',
  );
  assert.equal(
    await 运营页面.getByRole('button', { name: /报废|调拨|跨院/ }).count(),
    0,
    '前端不应提供设备报废或跨院调拨入口',
  );
  assert.equal(
    await 运营页面.getByRole('link', { name: /报废|调拨|跨院/ }).count(),
    0,
    '前端不应提供设备报废或跨院调拨链接',
  );
  const 运营删除响应 = await 运营上下文.request.delete(
    `${baseURL}/api/devices/${运营探针设备.id}`,
  );
  assert.equal(运营删除响应.status(), 403, '平台运营人员直接调用删除设备接口必须返回无权限');
  assert.equal((await 读取JSON(运营删除响应)).code, 'FORBIDDEN');
  const 越权后目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  assert.equal(
    越权后目录.items.some((项) => 项.mac === 运营探针MAC),
    true,
    '运营人员被拒绝后设备不得被删除',
  );

  const 报废探针响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/devices/${运营探针设备.id}/scrap`,
    { data: {} },
  );
  assert.equal(报废探针响应.status(), 404, '后端不得提供设备报废能力');
  const 调拨探针响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/devices/${运营探针设备.id}/transfer`,
    { data: { tenantId: 999 } },
  );
  assert.equal(调拨探针响应.status(), 404, '后端不得提供跨院调拨能力');

  // 3. 超级管理员通过页面删除另一台设备，机构端页面同步移除。
  const 超级管理员页面 = await 超级管理员上下文.newPage();
  await 超级管理员页面.goto('/devices', { waitUntil: 'domcontentloaded' });
  await 超级管理员页面.getByRole('heading', { name: '设备目录', exact: true }).waitFor();
  const 页面行 = 超级管理员页面.getByRole('row', { name: new RegExp(页面删除MAC) });
  await 页面行.getByText(机构.fullName, { exact: true }).waitFor();
  assert.equal(
    await 页面行.getByRole('button', { name: /报废|调拨|跨院/ }).count(),
    0,
    '超级管理员页面也不应出现报废或跨院调拨入口',
  );
  await 页面行.getByRole('button', { name: '删除', exact: true }).click();
  const 删除确认框 = 超级管理员页面.getByRole('dialog', { name: '确认删除设备', exact: true });
  await 删除确认框.waitFor();
  const [页面删除响应] = await Promise.all([
    超级管理员页面.waitForResponse((响应) => {
      return (
        响应.request().method() === 'DELETE' &&
        new URL(响应.url()).pathname === `/api/devices/${页面删除设备.id}`
      );
    }),
    删除确认框.getByRole('button', { name: '确认删除', exact: true }).click(),
  ]);
  assert.equal(页面删除响应.status(), 200, '超级管理员页面应能调用全局设备删除接口');
  await 超级管理员页面.getByRole('status').filter({ hasText: '已删除设备' }).waitFor();
  assert.equal(
    await 超级管理员页面.getByRole('row', { name: new RegExp(页面删除MAC) }).count(),
    0,
    '页面删除成功后总后台设备目录不再显示该设备',
  );

  const 机构页面 = await 机构管理员上下文.newPage();
  await 机构页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 机构页面.getByRole('heading', { name: '机构设备', exact: true }).waitFor();
  const 机构表格 = 机构页面.getByRole('table', { name: '机构设备列表', exact: true });
  await 机构表格.getByRole('row', { name: new RegExp(运营探针MAC) }).waitFor();
  assert.equal(
    await 机构表格.getByRole('row', { name: new RegExp(页面删除MAC) }).count(),
    0,
    '总后台页面删除后机构端对应设备行同步消失',
  );
  await 机构页面.reload({ waitUntil: 'domcontentloaded' });
  await 机构页面.getByRole('heading', { name: '机构设备', exact: true }).waitFor();

  // 4. 超级管理员再通过接口删除剩余机构设备，机构列表应为空。
  const 删除探针响应 = await 超级管理员上下文.request.delete(
    `${baseURL}/api/devices/${运营探针设备.id}`,
  );
  assert.equal(删除探针响应.status(), 200);
  const 最终机构设备 = await (await 机构管理员上下文.request.get(`${baseURL}/api/tenant/devices`)).json();
  assert.equal(最终机构设备.items.length, 0, '机构设备全部被总后台删除后机构端列表应为空');
  const 最终全局目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  assert.equal(最终全局目录.items.length, 0, '三台全局设备应已全部删除');
  assert.equal(await readFile(外部契约文件, 'utf8'), 删除前外部契约);

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
