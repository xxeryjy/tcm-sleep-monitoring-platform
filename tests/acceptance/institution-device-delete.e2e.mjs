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
const 测试名称 = 'Ticket 08：机构删除设备、释放占用与重新导入';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 绑定删除MAC = 'D08A00000001';
const 同机构重导MAC = 'D08A00000002';
const 跨机构重导MAC = 'D08A00000003';
const 越权测试MAC = 'D08A00000004';
const 绑定手机号 = '13800008001';
const 机构管理员手机号 = '13700008011';
const 乙机构管理员手机号 = '13700008012';
const 普通账号手机号 = '13700008021';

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

async function 创建机构(request, baseURL, 机构) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 机构.fullName,
      shortName: 机构.shortName,
      contactName: 机构.contactName,
      contactMobile: 机构.contactMobile,
      status: 'enabled',
      remark: 机构.remark ?? '',
      logo: {
        name: `${机构.shortName}.png`,
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, `应能预先创建机构“${机构.fullName}”`);
  return (await response.json()).item;
}

async function 创建机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 管理员 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, 'Admin123')).status(), 200);
  return { 管理员, 上下文 };
}

async function 创建普通账号(管理员上下文, baseURL, 手机号) {
  const 响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: { mobile: 手机号 },
  });
  assert.equal(响应.status(), 201, '应能创建机构普通账号夹具');
  return (await 响应.json()).item;
}

async function 准备普通账号上下文(浏览器, baseURL, 管理员上下文, 手机号) {
  const 账号 = await 创建普通账号(管理员上下文, baseURL, 手机号);
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Viewer123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, 'Viewer123')).status(), 200);
  return { 账号, 上下文 };
}

async function 创建设备(request, baseURL, mac, model, name) {
  const response = await request.post(`${baseURL}/api/devices`, {
    data: { mac, model, name },
  });
  assert.equal(response.status(), 201, `应能预先创建设备 ${mac}`);
  return (await response.json()).item;
}

function 构造导入文件(文件名, 正文) {
  return {
    name: 文件名,
    mimeType: 'text/csv',
    buffer: Buffer.from(正文, 'utf8'),
  };
}

async function 导入机构设备(request, baseURL, 正文, 文件名 = 'tenant-device-delete.csv') {
  return await request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: { file: 构造导入文件(文件名, 正文) },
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
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket08-'));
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
          id: 801,
          mac: 绑定删除MAC,
          userId: 801,
          mobile: 绑定手机号,
          enabled: true,
          deleted: false,
          onlineStatus: 1,
          lastOnlineTime: '2026-02-01T08:00:00.000Z',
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

  const 甲 = await 创建机构(超级管理员上下文.request, baseURL, {
    fullName: '清和堂机构设备删除验证中心',
    shortName: '清和堂',
    contactName: '周主任',
    contactMobile: '13700008001',
    remark: 'Ticket 08 机构删除验证',
  });
  const 乙 = await 创建机构(超级管理员上下文.request, baseURL, {
    fullName: '仁和机构设备重新导入中心',
    shortName: '仁和',
    contactName: '吴主任',
    contactMobile: '13700008002',
    remark: 'Ticket 08 重新导入验证',
  });
  const { 上下文: 甲管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    甲,
    机构管理员手机号,
  );
  const { 上下文: 乙管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    乙,
    乙机构管理员手机号,
  );
  const { 上下文: 甲普通账号上下文 } = await 准备普通账号上下文(
    浏览器,
    baseURL,
    甲管理员上下文,
    普通账号手机号,
  );

  const 设备映射 = new Map();
  for (const [mac, model, name] of [
    [绑定删除MAC, 'D-08-01', '绑定后删除设备'],
    [同机构重导MAC, 'D-08-02', '同机构重新导入设备'],
    [跨机构重导MAC, 'D-08-03', '跨机构重新导入设备'],
    [越权测试MAC, 'D-08-04', '越权保护设备'],
  ]) {
    设备映射.set(mac, await 创建设备(超级管理员上下文.request, baseURL, mac, model, name));
  }

  const 首次导入响应 = await 导入机构设备(
    甲管理员上下文.request,
    baseURL,
    `MAC\n${绑定删除MAC}\n${同机构重导MAC}\n${跨机构重导MAC}\n${越权测试MAC}\n`,
    'tenant-a-initial.csv',
  );
  assert.equal(首次导入响应.status(), 200);
  assert.equal((await 首次导入响应.json()).importedCount, 4, '甲机构应成功导入四台设备作为删除测试夹具');

  const 甲设备响应 = await 甲管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(甲设备响应.status(), 200);
  const 甲设备列表 = (await 甲设备响应.json()).items;
  const 设备按MAC = new Map(甲设备列表.map((项) => [项.mac, 项]));
  const 绑定设备 = 设备按MAC.get(绑定删除MAC);
  const 同机构重导设备 = 设备按MAC.get(同机构重导MAC);
  const 跨机构重导设备 = 设备按MAC.get(跨机构重导MAC);
  const 越权设备 = 设备按MAC.get(越权测试MAC);
  assert.ok(绑定设备?.patient, '绑定删除设备应带有患者记录');
  assert.equal(绑定设备.patient.mobile, 绑定手机号, '外部已绑定手机号应同步到占位患者');
  assert.equal(绑定设备.patient.isPlaceholder, false);

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  let 历史审计编号;
  let 绑定患者编号;
  let 同机构旧患者编号;
  let 跨机构旧患者编号;
  try {
    const 时间 = new Date().toISOString();
    绑定患者编号 = 绑定设备.patient.id;
    同机构旧患者编号 = 同机构重导设备.patient.id;
    跨机构旧患者编号 = 跨机构重导设备.patient.id;
    数据库.prepare(`
      UPDATE patients SET name = ?, remark = ?, updated_at = ? WHERE id = ?
    `).run('张留档', '删除后必须保留的患者备注', 时间, 绑定患者编号);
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
    `).run(甲.id, 绑定患者编号, 绑定设备.id, '历史异常事件');
    数据库.prepare(`
      INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric)
      VALUES (?, ?, ?, ?)
    `).run(甲.id, 绑定患者编号, 绑定设备.id, '历史阅读记录');
    数据库.prepare(`
      INSERT INTO audit_logs (
        actor_user_id, actor_account, actor_role, action, target_type,
        target_id, target_account, details_json, created_at
      ) VALUES (NULL, 'fixture', 'super_admin', 'fixture.history', 'patient', ?, NULL, ?, ?)
    `).run(绑定患者编号, JSON.stringify({ preserved: true }), 时间);
    历史审计编号 = 数据库.prepare(`
      SELECT id FROM audit_logs WHERE action = 'fixture.history' ORDER BY id DESC LIMIT 1
    `).get().id;
  } finally {
    数据库.close();
  }

  // 1. 普通账号页面没有删除入口，直接调用删除接口被拒绝。
  const 普通页面 = await 甲普通账号上下文.newPage();
  await 普通页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 普通页面.getByRole('heading', { name: '设备管理', exact: true }).waitFor();
  assert.equal(
    await 普通页面.getByRole('table', { name: '机构设备列表', exact: true }).getByRole('button', { name: '删除' }).count(),
    0,
    '机构普通账号页面不应显示删除设备入口',
  );
  const 普通账号删除响应 = await 甲普通账号上下文.request.delete(
    `${baseURL}/api/tenant/devices/${越权设备.id}`,
  );
  assert.equal(普通账号删除响应.status(), 403, '机构普通账号直接调用删除设备接口必须返回无权限');
  assert.equal((await 读取JSON(普通账号删除响应)).code, 'FORBIDDEN');

  // 2. 其他机构不能删除本机构设备。
  const 跨机构越权删除响应 = await 乙管理员上下文.request.delete(
    `${baseURL}/api/tenant/devices/${越权设备.id}`,
  );
  assert.equal(跨机构越权删除响应.status(), 404, '其他机构删除本机构设备时应表现为设备不存在');

  // 3. 机构管理员删除已有当前绑定患者的设备，并验证完整留存。
  const 删除绑定设备响应 = await 甲管理员上下文.request.delete(
    `${baseURL}/api/tenant/devices/${绑定设备.id}`,
  );
  assert.equal(
    删除绑定设备响应.status(),
    200,
    '机构管理员应能删除本机构已导入设备',
  );
  const 删除绑定设备结果 = await 读取JSON(删除绑定设备响应);
  assert.equal(删除绑定设备结果.id, 绑定设备.id);
  assert.equal(删除绑定设备结果.mac, 绑定删除MAC);

  const 删除后甲设备列表 = await (await 甲管理员上下文.request.get(`${baseURL}/api/tenant/devices`)).json();
  assert.equal(
    删除后甲设备列表.items.some((项) => 项.mac === 绑定删除MAC),
    false,
    '删除后本机构设备列表不再显示该记录',
  );

  const 平台目录 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  const 平台绑定设备 = 平台目录.items.find((项) => 项.mac === 绑定删除MAC);
  assert.ok(平台绑定设备, '总后台全局设备目录必须继续保留该设备');
  assert.equal(平台绑定设备.tenantId, null, '删除后设备应立即恢复为未被机构导入');
  assert.equal(平台绑定设备.importedTenant, null);

  const 验证数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 全局设备 = 验证数据库.prepare('SELECT id, tenant_id FROM devices WHERE mac = ?').get(绑定删除MAC);
    assert.equal(全局设备.tenant_id, null);
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM tenant_devices WHERE id = ?').get(绑定设备.id).count,
      0,
      '删除后机构设备记录本身应移除',
    );
    const 留存患者 = 验证数据库.prepare(`
      SELECT id, tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder
      FROM patients WHERE id = ?
    `).get(绑定患者编号);
    assert.ok(留存患者, '删除设备时原患者档案必须保留');
    assert.equal(留存患者.name, '张留档');
    assert.equal(留存患者.remark, '删除后必须保留的患者备注');
    assert.equal(留存患者.mobile, 绑定手机号);
    assert.equal(留存患者.is_placeholder, 0);
    assert.equal(留存患者.device_mac, null, '删除设备后原患者的设备 MAC 必须清空');
    assert.equal(留存患者.tenant_device_id, null, '删除设备后原患者的设备关联必须清空');
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE patient_id = ?').get(绑定患者编号).count,
      1,
      '历史异常事件不得随设备删除',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE patient_id = ?').get(绑定患者编号).count,
      1,
      '历史阅读记录不得随设备删除',
    );
    assert.equal(
      验证数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(历史审计编号).count,
      1,
      '历史审计日志不得随设备删除',
    );
  } finally {
    验证数据库.close();
  }
  assert.equal(
    await readFile(外部契约文件, 'utf8'),
    删除前外部契约,
    '平台侧删除设备不得修改用户 App、真实设备或用户侧绑定关系',
  );

  // 4. 通过机构端页面删除另一台设备，随后本机构重新导入并建立新的空白占位患者。
  const 甲页面 = await 甲管理员上下文.newPage();
  await 甲页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  const 设备表格 = 甲页面.getByRole('table', { name: '机构设备列表', exact: true });
  const 待移除行 = 设备表格.getByRole('row', { name: new RegExp(同机构重导MAC) });
  await 待移除行.waitFor();
  const 移除请求 = [];
  甲页面.on('request', (request) => {
    if (request.method() === 'DELETE' && new URL(request.url()).pathname.startsWith('/api/tenant/devices/')) {
      移除请求.push(request);
    }
  });
  await 待移除行.getByRole('button', { name: /^(删除|从本机构移除)$/ }).click();
  const 移除确认 = 甲页面.getByRole('dialog', { name: '从本机构移除设备' });
  await 移除确认.waitFor({ timeout: 3000 });
  assert.match(await 移除确认.innerText(), new RegExp(同机构重导MAC));
  assert.match(await 移除确认.innerText(), /患者关联/);
  assert.equal(移除请求.length, 0, '首次点击不得发送删除请求');
  await 移除确认.getByRole('button', { name: '取消', exact: true }).click();
  await 移除确认.waitFor({ state: 'hidden' });
  await 待移除行.waitFor();
  assert.equal(移除请求.length, 0, '取消不得删除设备');

  const 搜索 = 甲页面.getByRole('searchbox', { name: '搜索设备', exact: true });
  await 搜索.fill(同机构重导MAC.toLowerCase());
  assert.equal(await 设备表格.locator('tbody tr').count(), 1, 'MAC 支持忽略大小写搜索');
  await 搜索.fill('跨机构重新导入');
  await 设备表格.getByRole('row', { name: new RegExp(跨机构重导MAC) }).waitFor();
  assert.equal(await 待移除行.count(), 0, '支持按设备名称搜索');
  await 搜索.fill('查不到的设备');
  await 设备表格.getByText('未找到匹配的设备', { exact: true }).waitFor();
  await 甲页面.getByRole('button', { name: '清除搜索', exact: true }).click();
  await 待移除行.getByRole('button', { name: '从本机构移除', exact: true }).click();
  const [页面删除响应] = await Promise.all([
    甲页面.waitForResponse((response) => {
      return (
        response.request().method() === 'DELETE' &&
        new URL(response.url()).pathname === `/api/tenant/devices/${同机构重导设备.id}`
      );
    }),
    移除确认.getByRole('button', { name: '确认移除', exact: true }).click(),
  ]);
  assert.equal(移除请求.length, 1, '只有明确确认才提交一次');
  assert.equal(页面删除响应.status(), 200, '页面删除按钮应调用生产删除接口');
  await 甲页面.getByRole('status').filter({ hasText: '已从本机构移除设备' }).waitFor();
  assert.equal(
    await 设备表格.getByRole('row', { name: new RegExp(同机构重导MAC) }).count(),
    0,
    '页面删除成功后该设备应从机构设备列表消失',
  );

  const 同机构重新导入响应 = await 导入机构设备(
    甲管理员上下文.request,
    baseURL,
    `MAC\n${同机构重导MAC}\n`,
    'tenant-a-reimport.csv',
  );
  assert.equal(同机构重新导入响应.status(), 200);
  const 同机构重新导入结果 = await 同机构重新导入响应.json();
  assert.equal(同机构重新导入结果.importedCount, 1, '本机构应能重新导入已删除设备');
  const 同机构新患者 = 同机构重新导入结果.items[0].patient;
  assert.ok(同机构新患者, '重新导入后应建立新的患者记录');
  assert.notEqual(同机构新患者.id, 同机构旧患者编号, '重新导入不得复用或重新激活旧患者档案');
  assert.equal(同机构新患者.isPlaceholder, true, '重新导入应建立新的空白占位患者');
  assert.equal(同机构新患者.name, '');
  assert.equal(同机构新患者.mobile, null);

  // 5. 甲机构删除跨机构重导设备后，乙机构可以导入，并同样得到新的空白占位患者。
  const 删除跨机构设备响应 = await 甲管理员上下文.request.delete(
    `${baseURL}/api/tenant/devices/${跨机构重导设备.id}`,
  );
  assert.equal(删除跨机构设备响应.status(), 200);
  const 乙重新导入响应 = await 导入机构设备(
    乙管理员上下文.request,
    baseURL,
    `MAC\n${跨机构重导MAC}\n`,
    'tenant-b-reimport.csv',
  );
  assert.equal(乙重新导入响应.status(), 200);
  const 乙重新导入结果 = await 乙重新导入响应.json();
  assert.equal(乙重新导入结果.importedCount, 1, '其他机构应能导入被释放的设备');
  assert.equal(乙重新导入结果.items[0].patient?.isPlaceholder, true, '其他机构导入后应建立新的空白占位患者');
  assert.notEqual(乙重新导入结果.items[0].patient?.id, 跨机构旧患者编号);

  const 二次验证数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    for (const 旧患者编号 of [同机构旧患者编号, 跨机构旧患者编号]) {
      const 旧患者 = 二次验证数据库.prepare(`
        SELECT tenant_device_id, device_mac FROM patients WHERE id = ?
      `).get(旧患者编号);
      assert.ok(旧患者, '删除前形成的旧患者档案继续保留');
      assert.equal(旧患者.tenant_device_id, null);
      assert.equal(旧患者.device_mac, null);
    }
    assert.equal(
      二次验证数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE patient_id = ?').get(绑定患者编号).count,
      1,
    );
    assert.equal(
      二次验证数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE patient_id = ?').get(绑定患者编号).count,
      1,
    );
    assert.equal(
      二次验证数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(历史审计编号).count,
      1,
    );
  } finally {
    二次验证数据库.close();
  }
  assert.equal(await readFile(外部契约文件, 'utf8'), 删除前外部契约);

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
