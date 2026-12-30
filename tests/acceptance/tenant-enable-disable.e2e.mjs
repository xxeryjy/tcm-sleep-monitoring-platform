import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 03：机构启停、强制下线、重新启用与运营人员越权拒绝';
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

function 生成密码摘要(密码) {
  const 盐 = randomBytes(16);
  const 摘要 = scryptSync(密码, 盐, 64);
  return `scrypt$${盐.toString('hex')}$${摘要.toString('hex')}`;
}

function 查找浏览器路径() {
  return 浏览器候选路径.find((candidate) => existsSync(candidate));
}

async function 页面登录(page, 账号, 密码) {
  await page.getByLabel('账号').fill(账号);
  await page.getByLabel('密码').fill(密码);
  await page.getByRole('button', { name: '登录' }).click();
}

async function 接口登录(request, baseURL, 账号, 密码) {
  return await request.post(`${baseURL}/api/auth/login`, {
    data: { username: 账号, password: 密码 },
  });
}

async function 直接登录(baseURL, 账号, 密码) {
  const response = await fetch(`${baseURL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 账号, password: 密码 }),
  });
  let body;
  try {
    body = await response.json();
  } catch {
    body = {};
  }
  return { status: response.status, body };
}

function 写入机构账号(数据目录, 机构编号, 手机号, 角色) {
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 时间 = new Date().toISOString();
    数据库
      .prepare(`
        INSERT INTO tenant_users (
          tenant_id, mobile, password_hash, role, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'enabled', ?, ?)
      `)
      .run(机构编号, 手机号, 生成密码摘要('888888'), 角色, 时间, 时间);
  } finally {
    数据库.close();
  }
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-03-'));
let 服务;
let 浏览器;

try {
  assert.ok(
    existsSync(前端产物),
    `缺少已构建的平台管理端页面 ${path.relative(根目录, 前端产物)}，请先执行 npm run build`,
  );

  const 端口 = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${端口}`;
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });

  const 管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 管理员页面 = await 管理员上下文.newPage();
  await 管理员页面.goto('/login');
  await 页面登录(管理员页面, 'admin', 'admin123');
  await 管理员页面.waitForURL('**/workbench');
  await 管理员页面.getByRole('link', { name: '机构管理', exact: true }).click();
  await 管理员页面.getByRole('heading', { name: '机构管理' }).waitFor();

  const 创建机构响应 = await 管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: '启停验证中医馆',
      shortName: '启停验证',
      logo: {
        name: 'tenant-status.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
      contactName: '林院长',
      contactMobile: '13700000001',
      status: 'enabled',
      remark: '用于 Ticket 03 验收',
    },
  });
  assert.equal(创建机构响应.status(), 201, '应先通过生产接口准备验收机构');
  const 机构 = (await 创建机构响应.json()).item;

  await 管理员页面.goto(`/tenants/${机构.id}`);
  await 管理员页面.getByRole('heading', { name: '机构资料' }).waitFor();
  const 停用机构入口 = 管理员页面.getByRole('button', { name: '停用机构', exact: true });
  await 停用机构入口.waitFor({ state: 'visible' });
  assert.equal(await 停用机构入口.count(), 1, '机构资料页应向平台超级管理员展示停用机构入口');

  写入机构账号(数据目录, 机构.id, '13700001001', 'tenant_admin');
  写入机构账号(数据目录, 机构.id, '13700001002', 'tenant_viewer');

  const 机构管理员上下文 = await 浏览器.newContext({ baseURL });
  const 机构普通账号上下文 = await 浏览器.newContext({ baseURL });
  const 机构管理员登录 = await 接口登录(
    机构管理员上下文.request,
    baseURL,
    '13700001001',
    '888888',
  );
  assert.equal(机构管理员登录.status(), 200, '机构管理员上线前应能正常登录');
  const 机构普通账号登录 = await 接口登录(
    机构普通账号上下文.request,
    baseURL,
    '13700001002',
    '888888',
  );
  assert.equal(机构普通账号登录.status(), 200, '机构普通账号上线前应能正常登录');
  assert.equal((await 机构管理员上下文.request.get(`${baseURL}/api/auth/me`)).status(), 200);
  assert.equal((await 机构普通账号上下文.request.get(`${baseURL}/api/auth/me`)).status(), 200);

  let 启停请求次数 = 0;
  管理员页面.on('request', (request) => {
    if (
      request.method() === 'PATCH' &&
      new URL(request.url()).pathname === `/api/tenants/${机构.id}/status`
    ) {
      启停请求次数 += 1;
    }
  });

  await 管理员页面.getByRole('button', { name: '停用机构', exact: true }).click();
  const 停用确认框 = 管理员页面.getByRole('dialog');
  await 停用确认框.getByRole('heading', { name: '确认停用机构' }).waitFor();
  await 停用确认框.getByText(/所有在线用户.*立即失效/).waitFor();
  await 停用确认框.getByRole('button', { name: '取消', exact: true }).click();
  await 停用确认框.waitFor({ state: 'detached' });
  assert.equal(启停请求次数, 0, '取消二次确认时不得调用机构启停接口');
  const 取消后机构响应 = await 管理员上下文.request.get(`${baseURL}/api/tenants/${机构.id}`);
  assert.equal((await 取消后机构响应.json()).item.status, 'enabled', '取消确认后机构状态应保持不变');

  await 管理员页面.getByRole('button', { name: '停用机构', exact: true }).click();
  const 再次停用确认框 = 管理员页面.getByRole('dialog');
  await 再次停用确认框.getByRole('heading', { name: '确认停用机构' }).waitFor();
  const [停用响应] = await Promise.all([
    管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/tenants/${机构.id}/status`
      );
    }),
    再次停用确认框.getByRole('button', { name: '确认停用', exact: true }).click(),
  ]);
  assert.equal(停用响应.status(), 200, '平台超级管理员确认后应能停用机构');
  await 管理员页面.getByRole('button', { name: '启用机构', exact: true }).waitFor();
  await 管理员页面.getByRole('status').filter({ hasText: '机构已停用' }).waitFor();

  for (const [名称, 上下文] of [
    ['机构管理员', 机构管理员上下文],
    ['机构普通账号', 机构普通账号上下文],
  ]) {
    const 当前用户响应 = await 上下文.request.get(`${baseURL}/api/auth/me`);
    assert.equal(当前用户响应.status(), 401, `机构停用后${名称}的现有会话应立即失效`);
    const 页面 = await 上下文.newPage();
    await 页面.goto('/tenants');
    await 页面.waitForURL((地址) => 地址.pathname === '/login');
    await 页面.getByRole('heading', { name: '登录睡眠监护平台' }).waitFor();
    assert.equal(new URL(页面.url()).searchParams.get('redirect'), '/tenants', `机构停用后${名称}应被拦截到登录页`);
  }

  for (const [名称, 账号] of [
    ['机构管理员', '13700001001'],
    ['机构普通账号', '13700001002'],
  ]) {
    const 登录结果 = await 直接登录(baseURL, 账号, '888888');
    assert.equal(登录结果.status, 403, `机构停用期间${名称}不能重新登录`);
    assert.equal(登录结果.body.code, 'TENANT_DISABLED', `机构停用期间${名称}应收到明确的机构停用拒绝`);
  }

  const 创建运营账号响应 = await 管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13800000031', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建运营账号响应.status(), 201, '应准备平台运营人员验收账号');

  const 运营改密上下文 = await 浏览器.newContext({ baseURL });
  const 运营首次登录 = await 接口登录(
    运营改密上下文.request,
    baseURL,
    '13800000031',
    '888888',
  );
  assert.equal(运营首次登录.status(), 200);
  const 运营改密响应 = await 运营改密上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'safe123' },
  });
  assert.equal(运营改密响应.status(), 200, '平台运营人员首次登录后应先完成改密');
  await 运营改密上下文.close();

  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/login');
  await 页面登录(运营页面, '13800000031', 'safe123');
  await 运营页面.waitForURL('**/workbench');
  await 运营页面.getByRole('link', { name: '机构管理', exact: true }).click();
  await 运营页面.getByRole('heading', { name: '机构管理' }).waitFor();

  await 运营页面.goto(`/tenants/${机构.id}`);
  await 运营页面.getByRole('heading', { name: '机构资料' }).waitFor();
  assert.equal(
    await 运营页面.getByRole('button', { name: /机构启停|启用机构|停用机构/ }).count(),
    0,
    '平台运营人员不应看到机构启停入口',
  );

  const 运营越权响应 = await 运营上下文.request.patch(
    `${baseURL}/api/tenants/${机构.id}/status`,
    { data: { status: 'enabled' } },
  );
  assert.equal(运营越权响应.status(), 403, '平台运营人员直接调用机构启停接口应被拒绝');
  assert.equal((await 运营越权响应.json()).code, 'FORBIDDEN');
  const 越权后机构响应 = await 管理员上下文.request.get(`${baseURL}/api/tenants/${机构.id}`);
  assert.equal((await 越权后机构响应.json()).item.status, 'disabled', '越权尝试不得改变机构状态');

  await 管理员页面.getByRole('button', { name: '启用机构', exact: true }).click();
  const 启用确认框 = 管理员页面.getByRole('dialog');
  await 启用确认框.getByRole('heading', { name: '确认启用机构' }).waitFor();
  const [启用响应] = await Promise.all([
    管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/tenants/${机构.id}/status`
      );
    }),
    启用确认框.getByRole('button', { name: '确认启用', exact: true }).click(),
  ]);
  assert.equal(启用响应.status(), 200, '平台超级管理员确认后应能重新启用机构');
  await 管理员页面.getByRole('button', { name: '停用机构', exact: true }).waitFor();
  await 管理员页面.getByRole('status').filter({ hasText: '机构已启用' }).waitFor();

  assert.equal(
    (await 机构管理员上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '机构重新启用后，停用前签发的旧管理员会话仍应保持失效',
  );
  assert.equal(
    (await 机构普通账号上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '机构重新启用后，停用前签发的旧普通账号会话仍应保持失效',
  );

  for (const [名称, 账号, 角色] of [
    ['机构管理员', '13700001001', 'tenant_admin'],
    ['机构普通账号', '13700001002', 'tenant_viewer'],
  ]) {
    const 重新登录响应 = await fetch(`${baseURL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 账号, password: '888888' }),
    });
    assert.equal(重新登录响应.status, 200, `机构重新启用后${名称}应恢复登录`);
    const 重新登录结果 = await 重新登录响应.json();
    assert.equal(重新登录结果.user.role, 角色);
  }

  const 审计响应 = await 管理员上下文.request.get(`${baseURL}/api/audit-logs`);
  assert.equal(审计响应.status(), 200);
  const 审计列表 = (await 审计响应.json()).items;
  const 机构启停审计 = 审计列表.filter((记录) => {
    return 记录.action === 'tenant.status_changed' && 记录.targetId === 机构.id;
  });
  assert.equal(机构启停审计.length, 2, '机构的停用和启用应各保留一条操作审计');
  assert.deepEqual(
    {
      停用前: 机构启停审计[1].details.beforeStatus,
      停用后: 机构启停审计[1].details.afterStatus,
      启用前: 机构启停审计[0].details.beforeStatus,
      启用后: 机构启停审计[0].details.afterStatus,
    },
    { 停用前: 'enabled', 停用后: 'disabled', 启用前: 'disabled', 启用后: 'enabled' },
    '机构启停审计应记录变更前后的真实状态',
  );
  for (const 记录 of 机构启停审计) {
    assert.equal(记录.actorAccount, 'admin');
    assert.equal(记录.actorRole, 'super_admin');
    assert.equal(记录.targetType, 'tenant');
    assert.equal(记录.targetAccount, '启停验证中医馆');
  }

  await 管理员页面.goto('/audit-logs');
  await 管理员页面.getByRole('heading', { name: '操作审计' }).waitFor();
  await 管理员页面.getByRole('row', { name: /启停验证中医馆.*停用机构/ }).waitFor();
  await 管理员页面.getByRole('row', { name: /启停验证中医馆.*启用机构/ }).waitFor();

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
