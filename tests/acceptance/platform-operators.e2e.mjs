import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 02：平台运营账号、首次改密、角色权限与操作审计';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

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

function 启动服务(port, dataDir) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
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

async function 页面登录(page, 账号, 密码) {
  await page.getByLabel('账号').fill(账号);
  await page.getByLabel('密码').fill(密码);
  await page.getByRole('button', { name: '登录' }).click();
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-02-'));
let 服务;
let 浏览器;

try {
  assert.ok(
    existsSync(前端产物),
    `缺少已构建的平台管理端页面 ${path.relative(根目录, 前端产物)}，请先执行 npm run build`,
  );

  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });

  const 管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 管理员页面 = await 管理员上下文.newPage();
  const 管理员登录响应 = await 接口登录(管理员上下文.request, baseURL, 'admin', 'admin123');
  assert.equal(管理员登录响应.status(), 200, '超级管理员应能通过生产登录接口登录');

  // 红阶段首先验证当前 Ticket 新增的平台账号创建接口。
  const 创建运营账号响应 = await 管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13800000001', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建运营账号响应.status(), 201, '超级管理员应能创建平台运营账号');
  const 创建运营账号结果 = await 创建运营账号响应.json();
  const 运营账号 = 创建运营账号结果.item;
  assert.equal(运营账号.mobile, '13800000001');
  assert.equal(运营账号.role, 'platform_operator');
  assert.equal(运营账号.status, 'enabled');
  assert.equal(运营账号.mustChangePassword, true, '新建平台账号应被要求首次登录修改密码');

  const 重复手机号响应 = await 管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13800000001', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(重复手机号响应.status(), 409, '重复平台账号手机号必须由后端拒绝');
  assert.equal((await 重复手机号响应.json()).code, 'PLATFORM_ACCOUNT_MOBILE_DUPLICATE');

  const 平台账号列表响应 = await 管理员上下文.request.get(`${baseURL}/api/platform-users`);
  assert.equal(平台账号列表响应.status(), 200);
  const 平台账号列表 = (await 平台账号列表响应.json()).items;
  assert.ok(平台账号列表.some((账号) => 账号.id === 运营账号.id), '新账号应出现在平台账号列表');

  // 超级管理员菜单、列表和新建/编辑/启停页面。
  await 管理员页面.goto('/tenants');
  await 管理员页面.getByRole('heading', { name: '机构管理' }).waitFor();
  await 管理员页面.getByRole('link', { name: '平台账号' }).waitFor();
  await 管理员页面.getByRole('link', { name: '操作审计' }).waitFor();
  await 管理员页面.getByRole('link', { name: '平台账号' }).click();
  await 管理员页面.waitForURL('**/platform-users');
  await 管理员页面.getByRole('heading', { name: '平台账号' }).waitFor();
  await 管理员页面.getByRole('row', { name: /13800000001/ }).waitFor();

  await 管理员页面.getByRole('button', { name: '新建账号' }).click();
  const 新建账号弹窗 = 管理员页面.getByRole('dialog', { name: '新建平台账号' });
  await 新建账号弹窗.waitFor();
  await 管理员页面.waitForURL('**/platform-users');
  await 管理员页面.getByRole('heading', { name: '新建平台账号' }).waitFor();
  await 管理员页面.getByText(/初始密码固定为 888888/).waitFor();
  await 新建账号弹窗.getByLabel('手机号').fill('13900000002');
  await 选择后台选项(新建账号弹窗.getByLabel('角色'), 'platform_operator');
  const [页面创建账号响应] = await Promise.all([
    管理员页面.waitForResponse((response) => {
      return response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/platform-users';
    }),
    新建账号弹窗.getByRole('button', { name: '创建账号' }).click(),
  ]);
  assert.equal(页面创建账号响应.status(), 201, '页面创建平台账号应调用生产接口成功');
  await 管理员页面.waitForURL('**/platform-users');
  await 管理员页面.getByText('平台账号创建成功').waitFor();
  const 第二账号行 = 管理员页面.getByRole('row', { name: /13900000002/ });
  await 第二账号行.getByText('平台运营人员', { exact: true }).waitFor();
  await 第二账号行.getByText('启用', { exact: true }).waitFor();

  // 重复手机号在页面上应保留表单并显示可理解反馈。
  await 管理员页面.getByRole('button', { name: '新建账号' }).click();
  await 新建账号弹窗.waitFor();
  await 管理员页面.waitForURL('**/platform-users');
  await 新建账号弹窗.getByLabel('手机号').fill('13900000002');
  const [页面重复响应] = await Promise.all([
    管理员页面.waitForResponse((response) => {
      return response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/platform-users';
    }),
    新建账号弹窗.getByRole('button', { name: '创建账号' }).click(),
  ]);
  assert.equal(页面重复响应.status(), 409);
  await 管理员页面.getByRole('alert').filter({ hasText: '手机号' }).waitFor();
  await 新建账号弹窗.waitFor();
  assert.match(管理员页面.url(), /\/platform-users$/);

  await 管理员页面.goto('/platform-users');
  await 管理员页面.getByRole('heading', { name: '平台账号' }).waitFor();
  await 管理员页面.getByRole('row', { name: /13900000002/ }).getByRole('button', { name: '编辑' }).click();
  const 平台账号弹窗 = 管理员页面.getByRole('dialog', { name: '编辑平台账号', exact: true });
  await 平台账号弹窗.waitFor({ timeout: 3500 });
  assert.equal(new URL(管理员页面.url()).pathname, '/platform-users');
  await 选择后台选项(平台账号弹窗.getByLabel('角色'), 'super_admin');
  const [角色变更响应] = await Promise.all([
    管理员页面.waitForResponse((response) => {
      return response.request().method() === 'PATCH' && new URL(response.url()).pathname.startsWith('/api/platform-users/');
    }),
    平台账号弹窗.getByRole('button', { name: '保存修改' }).click(),
  ]);
  assert.equal(角色变更响应.status(), 200, '超级管理员应能编辑平台账号并分配角色');
  await 管理员页面.waitForURL('**/platform-users');
  await 管理员页面.getByText('平台账号修改成功').waitFor();
  const 角色已变更行 = 管理员页面.getByRole('row', { name: /13900000002/ });
  await 角色已变更行.getByText('平台超级管理员', { exact: true }).waitFor();

  // 停用需二次确认，停用状态仍占用手机号且不能登录。
  await 角色已变更行.getByRole('button', { name: '停用' }).click();
  const 停用确认框 = 管理员页面.getByRole('dialog');
  await 停用确认框.getByText('确认停用账号').waitFor();
  const [停用响应] = await Promise.all([
    管理员页面.waitForResponse((response) => response.request().method() === 'PATCH'),
    停用确认框.getByRole('button', { name: '确认停用' }).click(),
  ]);
  assert.equal(停用响应.status(), 200);
  const 已停用行 = 管理员页面.getByRole('row', { name: /13900000002/ });
  await 已停用行.getByText('停用', { exact: true }).waitFor();

  const 停用手机号重复响应 = await 管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13900000002', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(停用手机号重复响应.status(), 409, '停用账号仍应占用手机号');
  const 停用账号登录响应 = await fetch(`${baseURL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '13900000002', password: '888888' }),
  });
  assert.equal(停用账号登录响应.status, 401, '停用账号不能登录');

  await 已停用行.getByRole('button', { name: '启用' }).click();
  const 启用确认框 = 管理员页面.getByRole('dialog');
  await 启用确认框.getByText('确认启用账号').waitFor();
  const [启用响应] = await Promise.all([
    管理员页面.waitForResponse((response) => response.request().method() === 'PATCH'),
    启用确认框.getByRole('button', { name: '确认启用' }).click(),
  ]);
  assert.equal(启用响应.status(), 200);
  await 管理员页面.getByRole('row', { name: /13900000002/ }).getByText('启用', { exact: true }).waitFor();

  const 重新启用登录响应 = await fetch(`${baseURL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: '13900000002', password: '888888' }),
  });
  assert.equal(重新启用登录响应.status, 200, '重新启用的账号应可再次登录');
  const 重新启用登录结果 = await 重新启用登录响应.json();
  assert.equal(重新启用登录结果.user.mustChangePassword, true, '重新启用的初始账号仍需首次改密');

  // 运营人员首次登录必须改密，改密期间不能访问业务接口或绕过路由。
  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/login');
  await 运营页面.getByRole('heading', { name: '登录睡眠监护平台' }).waitFor();
  await 页面登录(运营页面, '13800000001', '888888');
  await 运营页面.waitForURL('**/change-password');
  await 运营页面.getByRole('heading', { name: '修改初始密码' }).waitFor();

  const 未改密租户接口响应 = await 运营上下文.request.get(`${baseURL}/api/tenants`);
  assert.equal(未改密租户接口响应.status(), 403, '未完成首次改密时业务接口应被拒绝');
  assert.equal((await 未改密租户接口响应.json()).code, 'PASSWORD_CHANGE_REQUIRED');

  await 运营页面.goto('/tenants');
  await 运营页面.waitForURL('**/change-password');
  await 运营页面.getByRole('heading', { name: '修改初始密码' }).waitFor();

  await 运营页面.getByLabel('原密码').fill('888888');
  await 运营页面.getByLabel('新密码', { exact: true }).fill('12345');
  await 运营页面.getByLabel('确认新密码').fill('12345');
  await 运营页面.getByRole('button', { name: '确认修改' }).click();
  await 运营页面.getByText('新密码长度必须为 6～64 位').waitFor();

  await 运营页面.getByLabel('原密码').fill('888888');
  await 运营页面.getByLabel('新密码', { exact: true }).fill('888888');
  await 运营页面.getByLabel('确认新密码').fill('888888');
  await 运营页面.getByRole('button', { name: '确认修改' }).click();
  await 运营页面.getByText('新密码不能与原密码相同').waitFor();

  await 运营页面.getByLabel('原密码').fill('888888');
  await 运营页面.getByLabel('新密码', { exact: true }).fill('safe123');
  await 运营页面.getByLabel('确认新密码').fill('safe123');
  const [改密响应] = await Promise.all([
    运营页面.waitForResponse((response) => {
      return response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/auth/change-password';
    }),
    运营页面.getByRole('button', { name: '确认修改' }).click(),
  ]);
  assert.equal(改密响应.status(), 200, '首次改密应通过生产接口成功');
  await 运营页面.waitForURL((url) => url.pathname === '/login');
  await 运营页面.getByText('密码修改成功，请使用新密码登录').waitFor();

  const 默认密码重登响应 = await 接口登录(运营上下文.request, baseURL, '13800000001', '888888');
  assert.equal(默认密码重登响应.status(), 401, '改密后初始密码应失效，必须使用新密码重新登录');

  await 页面登录(运营页面, '13800000001', 'safe123');
  await 运营页面.waitForURL('**/workbench');
  await 运营页面.getByRole('link', { name: '机构管理', exact: true }).click();
  await 运营页面.getByRole('heading', { name: '机构管理' }).waitFor();

  // 运营人员菜单隐藏、路由拦截、业务允许与高权限接口拒绝一致。
  assert.equal(await 运营页面.getByRole('link', { name: '平台账号' }).count(), 1, '平台运营应可进入平台账号只读列表');
  assert.equal(await 运营页面.getByRole('link', { name: '操作审计' }).count(), 0);
  assert.equal(await 运营页面.getByRole('link', { name: /异常规则/ }).count(), 0);
  assert.equal(await 运营页面.getByRole('button', { name: /机构启停|启用|停用|删除设备/ }).count(), 0);

  await 运营页面.goto('/platform-users');
  await 运营页面.getByRole('heading', { name: '平台账号', exact: true }).waitFor();
  assert.equal(await 运营页面.getByRole('button', { name: '新建账号', exact: true }).count(), 0, '平台运营不得出现新建账号入口');
  assert.equal(await 运营页面.getByRole('button', { name: '编辑', exact: true }).count(), 0, '平台运营不得出现编辑账号入口');
  assert.equal(await 运营页面.getByRole('button', { name: /停用|启用/ }).count(), 0, '平台运营不得出现账号启停入口');
  await 运营页面.goto('/audit-logs');
  await 运营页面.waitForURL('**/workbench');
  await 运营页面.getByRole('link', { name: '机构管理', exact: true }).click();

  await 运营页面.getByRole('button', { name: '新建机构' }).first().click();
  await 运营页面.getByRole('dialog', { name: '新建机构' }).waitFor();
  await 运营页面.waitForURL('**/tenants');
  await 运营页面.getByRole('heading', { name: '新建机构' }).waitFor();
  await 运营页面.getByLabel('机构全称').fill('运营试点中医馆');
  await 运营页面.getByLabel('机构简称').fill('运营试点');
  await 运营页面.getByLabel('机构 Logo').setInputFiles({
    name: 'operator-tenant.png',
    mimeType: 'image/png',
    buffer: 生成测试Logo(),
  });
  await 运营页面.getByLabel('联系人姓名').fill('周主任');
  await 运营页面.getByLabel('联系人手机号').fill('13600000003');
  await 运营页面.getByLabel('备注').fill('运营人员维护机构资料');
  const [运营创建机构响应] = await Promise.all([
    运营页面.waitForResponse((response) => {
      return response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/tenants';
    }),
    运营页面.getByRole('button', { name: '创建机构' }).click(),
  ]);
  assert.equal(运营创建机构响应.status(), 201, '运营人员应能维护机构资料');
  await 运营页面.waitForURL('**/tenants');
  await 运营页面.getByText('机构创建成功').waitFor();
  await 运营页面.getByRole('row', { name: /运营试点中医馆/ }).waitFor();

  const 管理员租户矩阵响应 = await 管理员上下文.request.get(`${baseURL}/api/tenants`);
  assert.equal(管理员租户矩阵响应.status(), 200);
  const 运营租户矩阵响应 = await 运营上下文.request.get(`${baseURL}/api/tenants`);
  assert.equal(运营租户矩阵响应.status(), 200);

  const 运营读取账号响应 = await 运营上下文.request.get(`${baseURL}/api/platform-users`);
  assert.equal(运营读取账号响应.status(), 200, '运营人员应可只读查看平台账号列表');
  assert.ok(Array.isArray((await 运营读取账号响应.json()).items), '平台账号只读接口应返回账号列表');

  const 运营创建账号响应 = await 运营上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13500000004', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(运营创建账号响应.status(), 403, '运营人员不能调用平台账号创建接口');

  const 运营编辑账号响应 = await 运营上下文.request.patch(`${baseURL}/api/platform-users/${运营账号.id}`, {
    data: { role: 'super_admin' },
  });
  assert.equal(运营编辑账号响应.status(), 403, '运营人员不能调用平台账号编辑接口');

  const 运营审计响应 = await 运营上下文.request.get(`${baseURL}/api/audit-logs`);
  assert.equal(运营审计响应.status(), 403, '运营人员不能查看操作审计接口');
  assert.equal((await 运营审计响应.json()).code, 'FORBIDDEN');

  // 超级管理员可查看账号与角色变更审计，且响应不含密码摘要。
  await 管理员页面.goto('/audit-logs');
  await 管理员页面.getByRole('heading', { name: '操作审计' }).waitFor();
  await 管理员页面.getByRole('row', { name: /13800000001.*创建平台账号/ }).waitFor();
  await 管理员页面.getByRole('row', { name: /13900000002.*变更账号角色/ }).waitFor();
  await 管理员页面.getByRole('row', { name: /13900000002.*停用账号/ }).waitFor();

  const 审计接口响应 = await 管理员上下文.request.get(`${baseURL}/api/audit-logs`);
  assert.equal(审计接口响应.status(), 200, '超级管理员应能读取平台操作审计接口');
  const 审计记录 = (await 审计接口响应.json()).items;
  const 审计动作 = new Set(审计记录.map((记录) => 记录.action));
  for (const 预期动作 of ['platform_account.created', 'platform_account.role_changed', 'platform_account.status_changed']) {
    assert.ok(审计动作.has(预期动作), `审计记录应包含动作 ${预期动作}`);
  }
  const 审计序列化文本 = JSON.stringify(审计记录);
  assert.equal(审计序列化文本.includes('password_hash'), false, '审计接口不得暴露密码摘要');
  assert.equal(审计序列化文本.includes('888888'), false, '审计接口不得暴露初始密码');

  // 重启后账号、角色、审计与会话继续有效。
  await 停止服务(服务);
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);
  await 管理员页面.goto('/audit-logs');
  await 管理员页面.getByRole('heading', { name: '操作审计' }).waitFor();
  await 管理员页面.getByRole('row', { name: /13900000002.*变更账号角色/ }).waitFor();
  await 运营页面.goto('/tenants');
  await 运营页面.getByRole('heading', { name: '机构管理' }).waitFor();
  await 运营页面.getByRole('row', { name: /运营试点中医馆/ }).waitFor();

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}


