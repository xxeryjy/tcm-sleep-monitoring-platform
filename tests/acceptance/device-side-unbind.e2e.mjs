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
const 测试名称 = 'Ticket 11：设备侧解绑与多用户历史档案留存';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 设备甲MAC = 'F11000000001';
const 设备乙MAC = 'F11000000002';
const 解绑手机号 = '13800011001';
const 对比设备手机号 = '13800011002';
const 新用户手机号 = '13800011003';
const 直接换绑手机号 = '13800011004';
const 机构管理员手机号 = '13700011011';
const 初始密码 = '888888';
const 管理员新密码 = 'Admin123';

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
      fullName: '清和堂设备侧解绑验证中心',
      shortName: '清和堂',
      contactName: '周主任',
      contactMobile: '13700011001',
      status: 'enabled',
      remark: 'Ticket 11 设备侧解绑验证',
      logo: {
        name: 'ticket11-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, '应能创建机构夹具');
  return (await response.json()).item;
}

async function 创建并登录机构管理员(超级管理员上下文, 浏览器, baseURL, 机构) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 机构管理员手机号 },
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
      data: { currentPassword: 初始密码, newPassword: 管理员新密码 },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, 管理员新密码)).status(), 200);
  return { 管理员, 上下文 };
}

async function 创建设备(request, baseURL, mac, model, name) {
  const response = await request.post(`${baseURL}/api/devices`, {
    data: { mac, model, name },
  });
  assert.equal(response.status(), 201, `应能预先创建设备 ${mac}`);
  return (await response.json()).item;
}

async function 导入机构设备(request, baseURL) {
  const 正文 = `MAC\n${设备甲MAC}\n${设备乙MAC}\n`;
  const response = await request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket11-institution-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(正文, 'utf8'),
      },
    },
  });
  assert.equal(response.status(), 200, '机构管理员应能导入设备夹具');
  assert.equal((await response.json()).importedCount, 2);
}

async function 写入外部契约(文件, 绑定列表) {
  const 内容 = `${JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    devices: 绑定列表,
  }, null, 2)}\n`;
  await writeFile(文件, 内容, 'utf8');
  return 内容;
}

function 外部绑定(mac, mobile, id) {
  return {
    id,
    mac,
    userId: id,
    mobile,
    enabled: true,
    deleted: false,
    onlineStatus: 1,
    lastOnlineTime: '2026-04-01T08:00:00.000Z',
  };
}

async function 读取机构设备(request) {
  const response = await request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(response.status(), 200, '应能读取机构设备列表');
  const 内容 = await response.json();
  return {
    响应: 内容,
    甲: 内容.items.find((设备) => 设备.mac === 设备甲MAC),
    乙: 内容.items.find((设备) => 设备.mac === 设备乙MAC),
  };
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket11-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入外部契约(外部契约文件, [
    外部绑定(设备甲MAC, 解绑手机号, 1101),
    外部绑定(设备乙MAC, 对比设备手机号, 1102),
  ]);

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
  );

  await 创建设备(超级管理员上下文.request, baseURL, 设备甲MAC, 'F-11-01', '解绑测试设备');
  await 创建设备(超级管理员上下文.request, baseURL, 设备乙MAC, 'F-11-02', '对比设备');
  await 导入机构设备(机构管理员上下文.request, baseURL);

  const 初始读取 = await 读取机构设备(机构管理员上下文.request);
  assert.equal(初始读取.甲?.patient?.mobile, 解绑手机号, '绑定前同步应将外部手机号写入患者');
  assert.equal(初始读取.甲?.patient?.isPlaceholder, false);
  assert.equal(初始读取.乙?.patient?.mobile, 对比设备手机号);
  assert.ok(初始读取.甲?.patient?.id, '已绑定设备应包含当前患者编号');
  const 初始绑定患者编号 = 初始读取.甲.patient.id;
  const 初始对比患者编号 = 初始读取.乙.patient.id;

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  let 历史审计编号;
  try {
    const 时间 = new Date().toISOString();
    数据库.prepare(`
      UPDATE patients SET name = ?, remark = ?, updated_at = ? WHERE id = ?
    `).run('王留档', '解绑后仍需永久保留的姓名备注', 时间, 初始绑定患者编号);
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
    `).run(机构.id, 初始绑定患者编号, 初始读取.甲.id, '解绑前异常事件');
    数据库.prepare(`
      INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 初始绑定患者编号, 初始读取.甲.id, '解绑前阅读记录');
    数据库.prepare(`
      INSERT INTO audit_logs (
        actor_user_id, actor_account, actor_role, action, target_type,
        target_id, target_account, details_json, created_at
      ) VALUES (NULL, 'fixture', 'super_admin', 'fixture.ticket11', 'patient', ?, NULL, ?, ?)
    `).run(初始绑定患者编号, JSON.stringify({ preserved: true }), 时间);
    历史审计编号 = 数据库.prepare(`
      SELECT id FROM audit_logs WHERE action = 'fixture.ticket11' ORDER BY id DESC LIMIT 1
    `).get().id;
  } finally {
    数据库.close();
  }

  // 1. 设备侧解绑：平台同步后当前设备立即恢复空白，并生成新的占位患者；旧患者档案被归档。
  const 解绑契约 = await 写入外部契约(外部契约文件, [外部绑定(设备乙MAC, 对比设备手机号, 1102)]);
  const 解绑后读取 = await 读取机构设备(机构管理员上下文.request);
  const 解绑占位患者 = 解绑后读取.甲?.patient;
  assert.ok(解绑占位患者, '设备解绑后当前设备必须立即有新的空白占位患者');
  assert.notEqual(解绑占位患者.id, 初始绑定患者编号, '解绑后不得复用旧患者作为当前设备占位');
  assert.equal(解绑占位患者.mobile, null, '设备侧解绑后机构端当前手机号必须立即清空');
  assert.equal(解绑占位患者.isPlaceholder, true, '设备侧解绑后当前设备应恢复空白占位');
  assert.equal(解绑后读取.乙?.patient?.id, 初始对比患者编号, '其他设备不应受本设备解绑影响');
  assert.equal(解绑后读取.乙?.patient?.mobile, 对比设备手机号);
  assert.equal(
    await readFile(外部契约文件, 'utf8'),
    解绑契约,
    '平台同步只能读取外部契约，不得改写用户侧绑定文件',
  );

  const 解绑后数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 旧患者 = 解绑后数据库.prepare(`
      SELECT id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder
      FROM patients WHERE id = ?
    `).get(初始绑定患者编号);
    assert.ok(旧患者, '设备解绑不得删除旧患者档案');
    assert.equal(旧患者.name, '王留档');
    assert.equal(旧患者.mobile, 解绑手机号);
    assert.equal(旧患者.remark, '解绑后仍需永久保留的姓名备注');
    assert.equal(旧患者.is_placeholder, 0);
    assert.equal(旧患者.device_mac, null, '旧患者档案的设备 MAC 必须清空');
    assert.equal(旧患者.tenant_device_id, null, '旧患者档案的设备关联必须清空');
    assert.equal(
      解绑后数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE patient_id = ?').get(初始绑定患者编号).count,
      1,
      '解绑不得删除历史异常事件',
    );
    assert.equal(
      解绑后数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE patient_id = ?').get(初始绑定患者编号).count,
      1,
      '解绑不得删除历史阅读记录',
    );
    assert.equal(
      解绑后数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(历史审计编号).count,
      1,
      '解绑不得删除历史审计日志',
    );
    const 占位患者 = 解绑后数据库.prepare(`
      SELECT id, tenant_device_id, device_mac, mobile, is_placeholder
      FROM patients WHERE id = ?
    `).get(解绑占位患者.id);
    assert.equal(占位患者.tenant_device_id, 解绑后读取.甲.id);
    assert.equal(占位患者.device_mac, 设备甲MAC);
    assert.equal(占位患者.mobile, null);
    assert.equal(占位患者.is_placeholder, 1);
  } finally {
    解绑后数据库.close();
  }

  // 2. 机构端不提供代绑定或代解绑入口，直接调用相关接口均不存在。
  const 机构页面 = await 机构管理员上下文.newPage();
  await 机构页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 机构页面.getByRole('heading', { name: '机构设备', exact: true }).waitFor();
  await 机构页面
    .getByRole('table', { name: '机构设备列表', exact: true })
    .getByRole('row', { name: new RegExp(设备甲MAC) })
    .getByText('空白占位', { exact: true })
    .waitFor();
  assert.equal(
    await 机构页面.getByRole('button', { name: /绑定|解绑/ }).count(),
    0,
    '机构端不得提供绑定或解绑设备入口',
  );
  assert.equal(
    await 机构页面.getByRole('link', { name: /绑定|解绑/ }).count(),
    0,
    '机构端不得提供绑定或解绑设备链接',
  );

  const 代绑定响应 = await 机构管理员上下文.request.post(
    `${baseURL}/api/tenant/devices/${解绑后读取.甲.id}/bind`,
    { data: { mobile: 新用户手机号 } },
  );
  assert.equal(代绑定响应.status(), 404, '后端不得提供机构代绑定设备能力');
  const 代解绑响应 = await 机构管理员上下文.request.delete(
    `${baseURL}/api/tenant/devices/${解绑后读取.甲.id}/bind`,
  );
  assert.equal(代解绑响应.status(), 404, '后端不得提供机构代解绑设备能力');
  const 患者解绑响应 = await 机构管理员上下文.request.post(
    `${baseURL}/api/tenant/patients/${解绑占位患者.id}/unbind`,
    { data: {} },
  );
  assert.equal(患者解绑响应.status(), 404, '后端不得提供机构按患者代解绑设备能力');

  // 3. 同一设备之后绑定不同手机号时，旧档案保留，新用户形成独立患者记录。
  const 新用户契约 = await 写入外部契约(外部契约文件, [
    外部绑定(设备甲MAC, 新用户手机号, 1103),
    外部绑定(设备乙MAC, 对比设备手机号, 1102),
  ]);
  const 新用户读取 = await 读取机构设备(机构管理员上下文.request);
  assert.equal(新用户读取.甲?.patient?.mobile, 新用户手机号);
  assert.equal(新用户读取.甲?.patient?.isPlaceholder, false);
  assert.notEqual(新用户读取.甲?.patient?.id, 初始绑定患者编号, '新手机号不得覆盖原患者档案');
  assert.equal(新用户读取.甲?.patient?.id, 解绑占位患者.id, '重新绑定应填充解绑时新建的空白占位，而不是复活旧患者');
  const 新用户患者编号 = 新用户读取.甲.patient.id;
  assert.equal(await readFile(外部契约文件, 'utf8'), 新用户契约, '平台同步不得改写用户侧新绑定契约');

  // 4. 再次解绑后绑定同一手机号，也必须新建独立档案，而不是复用原档案。
  await 写入外部契约(外部契约文件, [外部绑定(设备乙MAC, 对比设备手机号, 1102)]);
  const 二次解绑读取 = await 读取机构设备(机构管理员上下文.request);
  assert.equal(二次解绑读取.甲?.patient?.isPlaceholder, true);
  assert.equal(二次解绑读取.甲?.patient?.mobile, null);
  assert.notEqual(二次解绑读取.甲?.patient?.id, 新用户患者编号);
  const 二次占位患者编号 = 二次解绑读取.甲.patient.id;

  const 同手机号契约 = await 写入外部契约(外部契约文件, [
    外部绑定(设备甲MAC, 解绑手机号, 1101),
    外部绑定(设备乙MAC, 对比设备手机号, 1102),
  ]);
  const 同手机号读取 = await 读取机构设备(机构管理员上下文.request);
  assert.equal(同手机号读取.甲?.patient?.mobile, 解绑手机号);
  assert.notEqual(同手机号读取.甲?.patient?.id, 初始绑定患者编号, '同一手机号再次绑定应新建档案而非复用首次档案');
  assert.equal(同手机号读取.甲?.patient?.id, 二次占位患者编号, '同一手机号再次绑定应填充本次解绑新建的空白占位');
  const 同手机号新患者编号 = 同手机号读取.甲.patient.id;
  assert.equal(await readFile(外部契约文件, 'utf8'), 同手机号契约);

  // 5. 外部绑定从手机号 A 直接变化为 D（未观察到中间空白）时，也不得覆盖已归档患者。
  const 直接换绑契约 = await 写入外部契约(外部契约文件, [
    外部绑定(设备甲MAC, 直接换绑手机号, 1104),
    外部绑定(设备乙MAC, 对比设备手机号, 1102),
  ]);
  const 直接换绑读取 = await 读取机构设备(机构管理员上下文.request);
  assert.equal(直接换绑读取.甲?.patient?.mobile, 直接换绑手机号);
  assert.notEqual(直接换绑读取.甲?.patient?.id, 同手机号新患者编号);
  const 最终当前患者编号 = 直接换绑读取.甲.patient.id;
  assert.equal(await readFile(外部契约文件, 'utf8'), 直接换绑契约);

  const 最终数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 患者列表 = 最终数据库.prepare(`
      SELECT id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder
      FROM patients ORDER BY id ASC
    `).all();
    const 旧患者 = 患者列表.find((患者) => 患者.id === 初始绑定患者编号);
    assert.ok(旧患者, '首次绑定患者档案必须永久保留');
    assert.equal(旧患者.mobile, 解绑手机号, '旧患者手机号不得被后续手机号覆盖');
    assert.equal(旧患者.name, '王留档');
    assert.equal(旧患者.remark, '解绑后仍需永久保留的姓名备注');
    assert.equal(旧患者.device_mac, null);
    assert.equal(旧患者.tenant_device_id, null);

    for (const 已归档编号 of [解绑占位患者.id, 新用户患者编号, 二次占位患者编号, 同手机号新患者编号]) {
      const 档案 = 患者列表.find((患者) => 患者.id === 已归档编号);
      assert.ok(档案, `历史档案 ${已归档编号} 必须保留`);
      assert.equal(档案.device_mac, null, '所有历史档案的设备 MAC 必须保持清空');
      assert.equal(档案.tenant_device_id, null, '所有历史档案的设备关联必须保持清空');
    }

    const 当前患者 = 患者列表.find((患者) => 患者.id === 最终当前患者编号);
    assert.ok(当前患者, '当前设备应关联最新患者');
    assert.equal(当前患者.tenant_device_id, 直接换绑读取.甲.id);
    assert.equal(当前患者.device_mac, 设备甲MAC);
    assert.equal(当前患者.mobile, 直接换绑手机号);
    assert.equal(当前患者.is_placeholder, 0);

    const 设备甲当前关联患者 = 患者列表.filter((患者) => 患者.tenant_device_id === 直接换绑读取.甲.id);
    assert.equal(设备甲当前关联患者.length, 1, '同一设备当前只能关联一个患者');
    assert.equal(new Set(患者列表.map((患者) => 患者.id)).size, 患者列表.length, '所有患者档案编号必须唯一');

    assert.equal(
      最终数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE patient_id = ?').get(初始绑定患者编号).count,
      1,
      '多次解绑和换绑不得删除历史异常事件',
    );
    assert.equal(
      最终数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE patient_id = ?').get(初始绑定患者编号).count,
      1,
      '多次解绑和换绑不得删除历史阅读记录',
    );
    assert.equal(
      最终数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE id = ?').get(历史审计编号).count,
      1,
      '多次解绑和换绑不得删除历史审计日志',
    );
  } finally {
    最终数据库.close();
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
