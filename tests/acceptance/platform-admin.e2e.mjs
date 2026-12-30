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
const 测试名称 = 'Ticket 01：平台超级管理员登录、机构创建、重复拒绝和刷新后持久化';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

console.log(`开始执行：${测试名称}`);

// 失败先行阶段：应用入口尚不存在时，直接以断言形式报告目标行为缺失。
assert.ok(
  existsSync(服务入口),
  `目标行为尚未实现：缺少可启动的平台管理端应用入口 ${path.relative(根目录, 服务入口)}`,
);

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
  await Promise.race([
    exited,
    new Promise((resolve) => setTimeout(resolve, 5_000)),
  ]);
  if (service.child.exitCode === null) {
    service.child.kill('SIGKILL');
  }
}

function 生成测试Logo() {
  // 1×1 透明 PNG，用于验证 Logo 上传、保存和回显。
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

function 查找浏览器路径() {
  return 浏览器候选路径.find((candidate) => existsSync(candidate));
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-01-'));
let 服务;
let 浏览器;

try {
  assert.ok(
    existsSync(前端产物),
    `目标行为尚未实现：缺少已构建的平台管理端页面 ${path.relative(根目录, 前端产物)}，请先执行 npm run build`,
  );

  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });
  const context = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();

  // 1. 进入登录页并使用固定超级管理员账号登录。
  await page.goto('/');
  await page.waitForURL((地址) => 地址.pathname === '/login');
  assert.equal(new URL(page.url()).searchParams.get('redirect'), '/workbench');
  await page.getByRole('heading', { name: '登录睡眠监护平台' }).waitFor();
  await page.getByLabel('账号').fill('admin');
  await page.getByLabel('密码').fill('admin123');
  await page.getByRole('button', { name: '登录' }).click();
  await page.waitForURL('**/workbench');
  await page.getByRole('link', { name: '机构管理', exact: true }).click();
  await page.getByRole('heading', { name: '机构管理' }).waitFor();
  await page.getByText('暂无机构，请先创建首家机构').waitFor();

  // 2. 创建首家机构并确认列表展示。
  await page.getByRole('button', { name: '新建机构' }).first().click();
  await page.getByRole('dialog', { name: '新建机构' }).waitFor();
  await page.waitForURL('**/tenants');
  await page.getByRole('heading', { name: '新建机构' }).waitFor();
  await page.getByLabel('机构全称').fill('和济堂中医馆');
  await page.getByLabel('机构简称').fill('和济堂');
  await page.getByLabel('机构 Logo').setInputFiles({
    name: 'hejitang.png',
    mimeType: 'image/png',
    buffer: 生成测试Logo(),
  });
  await page.getByLabel('联系人姓名').fill('陈院长');
  await page.getByLabel('联系人手机号').fill('13710068911');
  await page.getByLabel('备注').fill('首家试点机构');
  await page.getByRole('button', { name: '创建机构' }).click();
  await page.waitForURL('**/tenants');
  await page.getByText('机构创建成功').waitFor();
  const 机构行 = page.getByRole('row', { name: /和济堂中医馆/ });
  await 机构行.getByText('和济堂', { exact: true }).waitFor();
  await 机构行.getByText('启用', { exact: true }).waitFor();
  await 机构行.getByRole('img', { name: '和济堂 Logo' }).waitFor();

  const 会话Cookie = (await context.cookies(baseURL)).find((cookie) => cookie.name === 'tcm_session');
  assert.ok(会话Cookie, '登录后应设置 tcm_session 会话 Cookie');
  assert.equal(会话Cookie.httpOnly, true, '会话 Cookie 必须为 HttpOnly');
  assert.equal(会话Cookie.sameSite, 'Strict', '会话 Cookie 的 SameSite 必须为 Strict');

  // 3. 刷新列表后，登录状态和机构数据仍然存在。
  await page.reload();
  await page.getByRole('heading', { name: '机构管理' }).waitFor();
  await page.getByRole('row', { name: /和济堂中医馆/ }).waitFor();
  await page.getByRole('row', { name: /和济堂中医馆/ }).getByRole('img', { name: '和济堂 Logo' }).waitFor();

  // 4. 可以进入机构资料页并看到完整字段。
  await page.getByRole('row', { name: /和济堂中医馆/ }).getByRole('button', { name: '查看资料' }).click();
  const 资料弹窗 = page.getByRole('dialog', { name: '机构资料' });
  await 资料弹窗.waitFor();
  await page.waitForURL('**/tenants');
  await 资料弹窗.getByRole('img', { name: '和济堂 Logo' }).waitFor();
  for (const 预期文本 of ['和济堂中医馆', '和济堂', '陈院长', '13710068911', '首家试点机构', '启用']) {
    assert.ok(await 资料弹窗.getByText(预期文本, { exact: true }).count(), `资料页应显示“${预期文本}”`);
  }

  // 5. 使用相同机构全称再次创建时被拒绝，且原机构数据不被覆盖。
  await 资料弹窗.getByRole('button', { name: '关闭', exact: true }).click();
  await 资料弹窗.waitFor({ state: 'hidden' });
  await page.waitForURL('**/tenants');
  await page.getByRole('button', { name: '新建机构' }).first().click();
  await page.getByRole('dialog', { name: '新建机构' }).waitFor();
  await page.waitForURL('**/tenants');
  await page.getByLabel('机构全称').fill('和济堂中医馆');
  await page.getByLabel('机构简称').fill('重复机构');
  await page.getByLabel('机构 Logo').setInputFiles({
    name: 'duplicate.png',
    mimeType: 'image/png',
    buffer: 生成测试Logo(),
  });
  await page.getByLabel('联系人姓名').fill('重复联系人');
  await page.getByLabel('联系人手机号').fill('13800138000');
  await page.getByLabel('备注').fill('不应被保存');
  const [重复响应] = await Promise.all([
    page.waitForResponse((response) => {
      return response.request().method() === 'POST' && new URL(response.url()).pathname === '/api/tenants';
    }),
    page.getByRole('button', { name: '创建机构' }).click(),
  ]);
  assert.equal(重复响应.status(), 409, '重复机构全称必须由后端以 409 Conflict 拒绝');
  await page.getByRole('alert').filter({ hasText: '机构全称已存在' }).waitFor();
  await page.getByRole('dialog', { name: '新建机构' }).waitFor();
  assert.match(page.url(), /\/tenants$/, '重复创建失败不应离开机构列表');

  const 列表响应 = await page.request.get(`${baseURL}/api/tenants`);
  assert.equal(列表响应.status(), 200, '登录后应能读取机构列表接口');
  const 列表结果 = await 列表响应.json();
  assert.equal(列表结果.items.length, 1, '重复全称被拒绝后只能保留一家机构');
  assert.deepEqual(
    {
      机构全称: 列表结果.items[0].fullName,
      机构简称: 列表结果.items[0].shortName,
      联系人姓名: 列表结果.items[0].contactName,
      联系人手机号: 列表结果.items[0].contactMobile,
      备注: 列表结果.items[0].remark,
      状态: 列表结果.items[0].status,
    },
    {
      机构全称: '和济堂中医馆',
      机构简称: '和济堂',
      联系人姓名: '陈院长',
      联系人手机号: '13710068911',
      备注: '首家试点机构',
      状态: 'enabled',
    },
    '重复创建失败后原机构资料不应被覆盖',
  );

  // 6. 重启服务后再次刷新，验证数据确实落盘且会话仍有效。
  await 停止服务(服务);
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);
  await page.goto(`/tenants/${列表结果.items[0].id}`);
  await page.getByRole('heading', { name: '机构资料' }).waitFor();
  await page.getByRole('img', { name: '和济堂 Logo' }).waitFor();
  await page.getByText('首家试点机构', { exact: true }).waitFor();
  const Logo已加载 = await page
    .getByRole('img', { name: '和济堂 Logo' })
    .evaluate((image) => image.complete && image.naturalWidth > 0);
  assert.equal(Logo已加载, true, '重启服务后 Logo 图片仍应可从持久化文件加载');

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}


