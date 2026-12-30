import { 选择后台选项 } from './admin-controls.mjs';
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
const 测试名称 = 'Ticket 10：外部绑定同步、只读手机号与设备在线状态';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 导入前绑定MAC = 'CC0000000001';
const 空手机号MAC = 'CC0000000002';
const 无外部记录MAC = 'CC0000000003';
const 导入后绑定MAC = 'CC0000000004';
const 导入前手机号 = '13800001001';
const 导入后手机号 = '13800001004';
const 机构管理员手机号 = '13700010041';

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

async function 写入外部契约(文件, devices) {
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`,
    'utf8',
  );
}

async function 读取文本(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket10-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入外部契约(外部契约文件, [
    {
      id: 1,
      mac: 导入前绑定MAC,
      userId: 101,
      mobile: '13999999999',
      enabled: false,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2025-12-31T00:00:00.000Z',
    },
    {
      id: 2,
      mac: 导入前绑定MAC,
      userId: 102,
      mobile: 导入前手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-01-02T16:30:00.000Z',
    },
    {
      id: 3,
      mac: 空手机号MAC,
      userId: 103,
      mobile: '',
      enabled: true,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2026-01-01T01:02:03.000Z',
    },
  ]);

  服务 = 启动服务(端口, 数据目录, 外部契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 机构响应 = await 超级上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: '观澜中医睡眠中心',
      shortName: '观澜',
      contactName: '顾院长',
      contactMobile: '13700010031',
      status: 'enabled',
      remark: 'Ticket 10 外部绑定同步验证',
      logo: { name: 'guanlan.png', mimeType: 'image/png', buffer: 生成测试Logo() },
    },
  });
  assert.equal(机构响应.status(), 201, '应能创建 Ticket 10 验证机构');
  const 机构 = (await 机构响应.json()).item;

  const 管理员响应 = await 超级上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 机构管理员手机号 },
  });
  assert.equal(管理员响应.status(), 201, '应能创建机构管理员');

  const 管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(管理员上下文.request, baseURL, 机构管理员手机号, '888888')).status(), 200);
  assert.equal(
    (await 管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(管理员上下文.request, baseURL, 机构管理员手机号, 'Admin123')).status(), 200);

  for (const mac of [导入前绑定MAC, 空手机号MAC, 无外部记录MAC, 导入后绑定MAC]) {
    const 设备响应 = await 超级上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-10', name: `外部同步设备 ${mac.slice(-2)}` },
    });
    assert.equal(设备响应.status(), 201, `应能创建设备 ${mac}`);
  }

  const 导入响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket-10-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          `MAC\n${导入前绑定MAC}\n${空手机号MAC}\n${无外部记录MAC}\n${导入后绑定MAC}\n`,
          'utf8',
        ),
      },
    },
  });
  assert.equal(导入响应.status(), 200, '机构管理员应能导入 Ticket 10 设备夹具');
  const 导入内容 = await 导入响应.json();
  assert.equal(导入内容.externalData?.status, 'ok', '导入后响应应携带外部契约读取状态');
  assert.equal(导入内容.externalData?.contractVersion, 1, '应声明已读取版本化外部契约 v1');
  const 导入后立即同步 = 导入内容.items.find((设备) => 设备.mac === 导入前绑定MAC);
  assert.ok(导入后立即同步, '导入响应应包含导出前已绑定设备');
  assert.equal(导入后立即同步.patient.mobile, 导入前手机号, '导入前已完成绑定的设备应在导入时同步手机号');
  assert.equal(导入后立即同步.patient.isPlaceholder, false, '同步外部手机号后占位患者应成为非空白');

  const 首次列表响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(首次列表响应.status(), 200);
  const 首次列表 = await 首次列表响应.json();
  assert.equal(首次列表.externalData?.status, 'ok');
  const 首次设备 = Object.fromEntries(首次列表.items.map((设备) => [设备.mac, 设备]));

  assert.equal(首次设备[导入前绑定MAC].patient.mobile, 导入前手机号, '有效绑定记录应补入手机号');
  assert.equal(首次设备[导入前绑定MAC].patient.isPlaceholder, false);
  assert.equal(首次设备[导入前绑定MAC].onlineStatus, 'online', '启用且最新的绑定记录应映射为在线');
  assert.equal(
    首次设备[导入前绑定MAC].lastOnlineTime,
    '2026-01-03 00:30:00',
    'UTC 最后在线时间应转换为北京时间',
  );
  assert.equal(首次设备[空手机号MAC].patient.mobile, null, '外部手机号为空时不得写入手机号');
  assert.equal(首次设备[空手机号MAC].patient.isPlaceholder, true, '外部手机号为空时设备应保持空白占位');
  assert.equal(首次设备[空手机号MAC].onlineStatus, 'offline');
  assert.equal(首次设备[空手机号MAC].lastOnlineTime, '2026-01-01 09:02:03');
  assert.equal(首次设备[无外部记录MAC].onlineStatus, 'unknown', '无外部绑定记录时在线状态必须为未知');
  assert.equal(首次设备[无外部记录MAC].lastOnlineTime, null, '无外部记录时最后在线时间应为空');
  assert.equal(首次设备[无外部记录MAC].patient.isPlaceholder, true);
  assert.equal(首次设备[导入后绑定MAC].patient.isPlaceholder, true);

  await 写入外部契约(外部契约文件, [
    {
      id: 2,
      mac: 导入前绑定MAC,
      userId: 102,
      mobile: 导入前手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-01-02T16:30:00.000Z',
    },
    {
      id: 3,
      mac: 空手机号MAC,
      userId: 103,
      mobile: '',
      enabled: true,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2026-01-01T01:02:03.000Z',
    },
    {
      id: 4,
      mac: 导入后绑定MAC,
      userId: 104,
      mobile: 导入后手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-01-03T02:00:00.000Z',
    },
  ]);

  const 同步后响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(同步后响应.status(), 200);
  const 同步后列表 = await 同步后响应.json();
  const 同步后设备 = Object.fromEntries(同步后列表.items.map((设备) => [设备.mac, 设备]));
  assert.equal(同步后设备[导入后绑定MAC].patient.mobile, 导入后手机号, '导入后才绑定也应实时同步手机号');
  assert.equal(同步后设备[导入后绑定MAC].patient.isPlaceholder, false);
  assert.equal(同步后设备[导入后绑定MAC].onlineStatus, 'online');
  assert.equal(同步后设备[导入后绑定MAC].lastOnlineTime, '2026-01-03 10:00:00');
  assert.equal(同步后设备[无外部记录MAC].onlineStatus, 'unknown');

  const 绑定患者编号 = 同步后设备[导入前绑定MAC].patient.id;
  const 修改手机号响应 = await 管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${绑定患者编号}`, {
    data: { mobile: '13900009999' },
  });
  assert.equal(修改手机号响应.status(), 403, '写接口必须拒绝修改外部手机号');
  assert.equal((await 读取文本(修改手机号响应)).code, 'PATIENT_MOBILE_READONLY');
  const 补录患者响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/patients`, {
    data: { mobile: '13900008888' },
  });
  assert.equal(补录患者响应.status(), 403, '写接口不得提供手机号补录入口');
  assert.equal((await 读取文本(补录患者响应)).code, 'PATIENT_MOBILE_READONLY');

  const 页面 = await 管理员上下文.newPage();
  await 页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '设备管理', exact: true }).waitFor();
  const 表格 = 页面.getByRole('table', { name: '机构设备列表', exact: true });
  const 导入前行 = 表格.getByRole('row', { name: new RegExp(导入前绑定MAC) });
  await 导入前行.getByText(导入前手机号, { exact: true }).waitFor();
  await 导入前行.getByText('在线', { exact: true }).waitFor();
  await 导入前行.getByText('2026-01-03 00:30:00', { exact: true }).waitFor();
  const 无记录行 = 表格.getByRole('row', { name: new RegExp(无外部记录MAC) });
  await 无记录行.getByText('未知', { exact: true }).waitFor();
  await 无记录行.getByText('空白占位', { exact: true }).waitFor();

  assert.equal(await 表格.getByRole('textbox').count(), 0, '机构端患者手机号不得存在可编辑输入框');
  assert.equal(await 表格.getByRole('button', { name: /修改手机号|清空手机号|补录手机号/ }).count(), 0);

  const 排序控件 = 页面.getByLabel('按最后在线时间排序', { exact: true });
  await 选择后台选项(排序控件, 'desc');
  assert.match(
    await 表格.locator('tbody tr').first().innerText(),
    new RegExp(导入后绑定MAC),
    '按最后在线时间由近到远时最新在线设备应排第一',
  );
  await 选择后台选项(排序控件, 'asc');
  assert.match(
    await 表格.locator('tbody tr').first().innerText(),
    new RegExp(空手机号MAC),
    '按最后在线时间由远到近时最早已知在线设备应排第一',
  );
  assert.match(
    await 表格.locator('tbody tr').last().innerText(),
    new RegExp(无外部记录MAC),
    '未知最后在线时间应排在已知时间之后',
  );

  await rm(外部契约文件, { force: true });
  const 降级接口响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(降级接口响应.status(), 200, '外部读取失败时本地设备列表仍应可用');
  const 降级列表 = await 降级接口响应.json();
  assert.equal(降级列表.degraded, true, '外部读取失败必须明确标记降级');
  assert.equal(降级列表.externalData?.status, 'unavailable');
  assert.match(降级列表.externalData?.message ?? '', /外部设备数据暂时不可用/);
  for (const 设备 of 降级列表.items) {
    assert.equal(设备.onlineStatus, 'unknown', '外部读取失败时不能把状态伪装为在线或离线');
    assert.equal(设备.lastOnlineTime, null);
  }
  assert.equal(
    降级列表.items.find((设备) => 设备.mac === 导入前绑定MAC).patient.mobile,
    导入前手机号,
    '外部读取失败不得清空已同步手机号',
  );

  await 页面.reload({ waitUntil: 'domcontentloaded' });
  await 页面.getByRole('alert').filter({ hasText: '外部设备数据暂时不可用' }).waitFor();
  await 页面
    .getByRole('table', { name: '机构设备列表', exact: true })
    .getByRole('row', { name: new RegExp(导入前绑定MAC) })
    .getByText('未知', { exact: true })
    .waitFor();

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'), { readOnly: true });
  try {
    const 患者 = 数据库.prepare('SELECT id, mobile, is_placeholder FROM patients ORDER BY id').all();
    const 数据库前绑定 = 患者.find((项) => 项.id === 绑定患者编号);
    assert.equal(数据库前绑定.mobile, 导入前手机号);
    assert.equal(数据库前绑定.is_placeholder, 0);
    assert.equal(数据库.prepare('SELECT COUNT(*) AS count FROM patients WHERE mobile = ?').get('13900009999').count, 0);
    assert.equal(数据库.prepare('SELECT COUNT(*) AS count FROM patients WHERE mobile = ?').get('13900008888').count, 0);
  } finally {
    数据库.close();
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
