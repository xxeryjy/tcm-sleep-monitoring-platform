import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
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
const 测试名称 = 'Ticket 04：机构管理员、首次改密、品牌工作区、隔离与停用反馈';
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

async function 页面登录(页面, 账号, 密码) {
  await 页面.getByLabel('账号', { exact: true }).fill(账号);
  await 页面.getByLabel('密码', { exact: true }).fill(密码);
  await 页面.getByRole('button', { name: '登录', exact: true }).click();
}

async function 创建机构(上下文, baseURL, 机构) {
  const response = await 上下文.request.post(`${baseURL}/api/tenants`, {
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

async function 在机构资料页创建管理员(页面, baseURL, 机构编号, 手机号) {
  await 页面.goto(`/tenants/${机构编号}`);
  await 页面.getByRole('heading', { name: '机构资料', exact: true }).waitFor();
  await 页面.getByRole('heading', { name: '机构管理员', exact: true }).waitFor();
  await 页面.getByRole('button', { name: '创建机构管理员', exact: true }).click();
  const 管理员弹窗 = 页面.getByRole('dialog', { name: '创建机构管理员', exact: true });
  await 管理员弹窗.getByLabel('管理员手机号', { exact: true }).fill(手机号);
  const [响应] = await Promise.all([
    页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/tenants/${机构编号}/admins`
      );
    }),
    管理员弹窗.getByRole('button', { name: '创建机构管理员', exact: true }).click(),
  ]);
  return 响应;
}

async function 验证认证页主色(页面, 主按钮名称, 最后一个字段) {
  const 品牌区 = 页面.locator('.login-story');
  const 主按钮 = 页面.getByRole('button', { name: 主按钮名称, exact: true });
  const 背景色 = (定位) => 定位.evaluate(async (元素) => {
    await Promise.all(元素.getAnimations().map((动画) => 动画.finished));
    return 元素.ownerDocument.defaultView.getComputedStyle(元素).backgroundColor;
  });
  assert.equal(await 背景色(品牌区), 'rgb(23, 100, 81)', `${主按钮名称}页品牌区应使用后台深玉绿`);
  assert.equal(await 背景色(主按钮), 'rgb(23, 100, 81)', `${主按钮名称}按钮应使用后台主色`);
  await 主按钮.hover();
  assert.equal(await 背景色(主按钮), 'rgb(18, 78, 64)', '悬停应使用后台深绿色');
  await 页面.mouse.move(0, 0);
  await 页面.getByLabel(最后一个字段, { exact: true }).press('Tab');
  const 焦点样式 = await 主按钮.evaluate((元素) => {
    const 样式 = 元素.ownerDocument.defaultView.getComputedStyle(元素);
    return { focused: 元素.matches(':focus-visible'), color: 样式.outlineColor, width: 样式.outlineWidth };
  });
  assert.deepEqual(焦点样式, { focused: true, color: 'rgb(54, 121, 105)', width: '2px' }, 'Tab 应显示后台同款绿色焦点线');
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-04-'));
let 服务;
let 浏览器;

try {
  assert.ok(
    existsSync(前端产物),
    `缺少已构建的管理端页面 ${path.relative(根目录, 前端产物)}，请先执行 npm run build`,
  );

  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });

  // 1. 平台超级管理员登录并选择两家机构，准备验证创建、唯一性与租户隔离。
  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 超级管理员页面 = await 超级管理员上下文.newPage();
  await 超级管理员页面.goto('/login');
  await 验证认证页主色(超级管理员页面, '登录', '密码');
  await 页面登录(超级管理员页面, 'admin', 'admin123');
  await 超级管理员页面.waitForURL('**/workbench');
  await 超级管理员页面.getByRole('link', { name: '机构管理', exact: true }).click();
  await 超级管理员页面.getByRole('heading', { name: '机构管理', exact: true }).waitFor();

  const 甲机构 = await 创建机构(超级管理员上下文, baseURL, {
    fullName: '和济堂中医馆',
    shortName: '和济堂',
    contactName: '陈院长',
    contactMobile: '13710064001',
    remark: 'Ticket 04 甲机构',
  });
  const 乙机构 = await 创建机构(超级管理员上下文, baseURL, {
    fullName: '岐黄中医馆',
    shortName: '岐黄',
    contactName: '李院长',
    contactMobile: '13710064002',
    remark: 'Ticket 04 乙机构',
  });

  // 2. 在机构资料页通过真实控件创建甲机构管理员。
  const 创建甲管理员响应 = await 在机构资料页创建管理员(
    超级管理员页面,
    baseURL,
    甲机构.id,
    '13700004001',
  );
  assert.equal(创建甲管理员响应.status(), 201, '平台超级管理员应能在机构资料页创建机构管理员');
  const 甲管理员 = (await 创建甲管理员响应.json()).item;
  assert.deepEqual(
    {
      所属机构: 甲管理员.tenantId,
      手机号: 甲管理员.mobile,
      角色: 甲管理员.role,
      状态: 甲管理员.status,
      首次登录需改密: 甲管理员.mustChangePassword,
    },
    {
      所属机构: 甲机构.id,
      手机号: '13700004001',
      角色: 'tenant_admin',
      状态: 'enabled',
      首次登录需改密: true,
    },
    '新机构管理员应以启用状态创建，并标记首次登录必须改密',
  );
  await 超级管理员页面.getByRole('status').filter({ hasText: '机构管理员创建成功' }).waitFor();
  assert.ok(
    await 超级管理员页面.getByText(/初始密码为 888888/).count(),
    '创建结果应明确告知机构管理员初始密码为 888888',
  );

  // 3. 手机号规则与全平台唯一：跨机构、跨平台账号均拒绝，停用或有效账号都占用号码。
  const 短手机号响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/tenants/${乙机构.id}/admins`,
    { data: { mobile: '1370000400' } },
  );
  assert.equal(短手机号响应.status(), 400, '不足 11 位的手机号应被拒绝');
  assert.equal((await 短手机号响应.json()).fieldErrors.mobile, '请输入正确的 11 位手机号');

  await 超级管理员页面.goto(`/tenants/${乙机构.id}`);
  await 超级管理员页面.getByRole('heading', { name: '机构资料', exact: true }).waitFor();
  await 超级管理员页面.getByRole('button', { name: '创建机构管理员', exact: true }).click();
  const 管理员弹窗 = 超级管理员页面.getByRole('dialog', { name: '创建机构管理员', exact: true });
  await 管理员弹窗.getByLabel('管理员手机号', { exact: true }).fill('13700004001');
  const [重复手机号响应] = await Promise.all([
    超级管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/tenants/${乙机构.id}/admins`
      );
    }),
    管理员弹窗.getByRole('button', { name: '创建机构管理员', exact: true }).click(),
  ]);
  assert.equal(重复手机号响应.status(), 409, '同一手机号不能跨机构重复创建机构管理员');
  assert.equal((await 重复手机号响应.json()).code, 'TENANT_ACCOUNT_MOBILE_DUPLICATE');
  await 超级管理员页面.getByRole('alert').filter({ hasText: '该手机号已被其他账号使用' }).waitFor();
  assert.match(超级管理员页面.url(), new RegExp(`/tenants/${乙机构.id}$`), '重复创建失败后应停留在当前机构');

  const 平台运营账号响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13800004002', role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(平台运营账号响应.status(), 201, '应能创建平台运营账号作为角色边界夹具');
  const 平台运营账号 = (await 平台运营账号响应.json()).item;

  const 跨类型重复响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/tenants/${乙机构.id}/admins`,
    { data: { mobile: 平台运营账号.mobile } },
  );
  assert.equal(跨类型重复响应.status(), 409, '机构管理员手机号不能与平台账号重复');
  assert.equal((await 跨类型重复响应.json()).code, 'TENANT_ACCOUNT_MOBILE_DUPLICATE');

  const 反向重复响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 甲管理员.mobile, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(反向重复响应.status(), 409, '平台账号手机号也不能与机构管理员重复');
  assert.equal((await 反向重复响应.json()).code, 'PLATFORM_ACCOUNT_MOBILE_DUPLICATE');

  const 创建乙管理员响应 = await 在机构资料页创建管理员(
    超级管理员页面,
    baseURL,
    乙机构.id,
    '13900004003',
  );
  assert.equal(创建乙管理员响应.status(), 201, '不同机构可使用不同手机号创建管理员');
  const 乙管理员 = (await 创建乙管理员响应.json()).item;

  // 4. 平台运营人员看不到入口，直接调用创建接口也会被拒绝。
  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 运营首次登录 = await 运营上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 平台运营账号.mobile, password: '888888' },
  });
  assert.equal(运营首次登录.status(), 200);
  assert.equal((await 运营首次登录.json()).user.mustChangePassword, true);
  const 运营改密 = await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'op-pass-1' },
  });
  assert.equal(运营改密.status(), 200);
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/auth/login`, {
      data: { username: 平台运营账号.mobile, password: 'op-pass-1' },
    })).status(),
    200,
  );
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto(`/tenants/${甲机构.id}`);
  await 运营页面.getByRole('heading', { name: '机构资料', exact: true }).waitFor();
  assert.equal(
    await 运营页面.getByRole('heading', { name: '机构管理员', exact: true }).count(),
    0,
    '平台运营人员不应看到机构管理员创建入口',
  );
  const 运营越权响应 = await 运营上下文.request.post(`${baseURL}/api/tenants/${甲机构.id}/admins`, {
    data: { mobile: '13600004004' },
  });
  assert.equal(运营越权响应.status(), 403, '平台运营人员直接调用机构管理员创建接口应被拒绝');
  assert.equal((await 运营越权响应.json()).code, 'FORBIDDEN');

  // 5. 新机构管理员首次登录必须修改密码，6～64 位边界由前后端共同校验。
  const 甲管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 甲管理员页面 = await 甲管理员上下文.newPage();
  await 甲管理员页面.goto('/login');
  await 页面登录(甲管理员页面, 甲管理员.mobile, '888888');
  await 甲管理员页面.waitForURL('**/change-password');
  await 甲管理员页面.getByRole('heading', { name: '修改初始密码', exact: true }).waitFor();
  await 验证认证页主色(甲管理员页面, '确认修改', '确认新密码');

  const 改密前机构接口响应 = await 甲管理员上下文.request.get(`${baseURL}/api/tenant/workspace`);
  assert.equal(改密前机构接口响应.status(), 403, '未完成首次改密时机构端业务接口应被拦截');
  assert.equal((await 改密前机构接口响应.json()).code, 'PASSWORD_CHANGE_REQUIRED');

  const 过短密码响应 = await 甲管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: '12345' },
  });
  assert.equal(过短密码响应.status(), 400, '5 位新密码应被拒绝');
  assert.equal((await 过短密码响应.json()).fieldErrors.newPassword, '新密码长度必须为 6～64 位');

  const 过长密码响应 = await 甲管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'a'.repeat(65) },
  });
  assert.equal(过长密码响应.status(), 400, '65 位新密码应被拒绝');
  assert.equal((await 过长密码响应.json()).fieldErrors.newPassword, '新密码长度必须为 6～64 位');

  await 甲管理员页面.getByLabel('原密码', { exact: true }).fill('888888');
  await 甲管理员页面.getByLabel('新密码', { exact: true }).fill('12345');
  await 甲管理员页面.getByLabel('确认新密码', { exact: true }).fill('12345');
  await 甲管理员页面.getByRole('button', { name: '确认修改', exact: true }).click();
  await 甲管理员页面.getByText('新密码长度必须为 6～64 位', { exact: true }).waitFor();

  await 甲管理员页面.getByLabel('新密码', { exact: true }).fill('A1b2c3');
  await 甲管理员页面.getByLabel('确认新密码', { exact: true }).fill('A1b2c3');
  const [改密响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/auth/change-password'
      );
    }),
    甲管理员页面.getByRole('button', { name: '确认修改', exact: true }).click(),
  ]);
  assert.equal(改密响应.status(), 200, '机构管理员完成首次改密应成功');
  await 甲管理员页面.waitForURL('**/login?passwordChanged=1');
  await 甲管理员页面.getByRole('status').filter({ hasText: '密码修改成功，请使用新密码登录' }).waitFor();
  assert.equal(
    (await 甲管理员上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '首次改密后旧会话必须立即失效',
  );

  await 页面登录(甲管理员页面, 甲管理员.mobile, '888888');
  await 甲管理员页面.getByRole('alert').filter({ hasText: '账号或密码不正确' }).waitFor();
  const 旧密码接口登录 = await 甲管理员上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 甲管理员.mobile, password: '888888' },
  });
  assert.equal(旧密码接口登录.status(), 401, '初始密码改密后不得继续登录');

  await 页面登录(甲管理员页面, 甲管理员.mobile, 'A1b2c3');
  await 甲管理员页面.waitForURL('**/tenant');
  await 甲管理员页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();

  // 6. 机构管理员进入按机构简称命名的品牌工作区，并固定展示免责声明。
  await 甲管理员页面.getByText('和济堂睡眠监护', { exact: true }).waitFor();
  await 甲管理员页面.getByRole('note').filter({ hasText: '监测数据仅供参考，不作为临床诊断依据' }).waitFor();
  await 甲管理员页面.getByRole('img', { name: '和济堂 Logo' }).waitFor();

  const 甲工作区接口响应 = await 甲管理员上下文.request.get(
    `${baseURL}/api/tenant/workspace?tenantId=${乙机构.id}`,
    { headers: { 'X-Tenant-Id': String(乙机构.id) } },
  );
  assert.equal(甲工作区接口响应.status(), 200, '完成改密后的机构管理员应能读取机构工作区');
  const 甲工作区 = await 甲工作区接口响应.json();
  assert.deepEqual(
    {
      机构: 甲工作区.tenant.id,
      简称: 甲工作区.tenant.shortName,
      免责声明: 甲工作区.disclaimer,
    },
    {
      机构: 甲机构.id,
      简称: '和济堂',
      免责声明: '监测数据仅供参考，不作为临床诊断依据',
    },
    '机构端接口必须忽略客户端传入的机构标识，只返回当前账号所属机构的数据',
  );
  const 甲访问平台机构接口 = await 甲管理员上下文.request.get(`${baseURL}/api/tenants`);
  assert.equal(甲访问平台机构接口.status(), 403, '机构管理员不能调用平台机构接口');

  // 7. 第二家机构管理员只看到自己的机构，证明两个租户之间互相隔离。
  const 乙管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 乙首次登录 = await 乙管理员上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 乙管理员.mobile, password: '888888' },
  });
  assert.equal(乙首次登录.status(), 200);
  assert.equal((await 乙首次登录.json()).user.mustChangePassword, true);
  const 乙改密 = await 乙管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'B1b2c3' },
  });
  assert.equal(乙改密.status(), 200);
  assert.equal(
    (await 乙管理员上下文.request.post(`${baseURL}/api/auth/login`, {
      data: { username: 乙管理员.mobile, password: 'B1b2c3' },
    })).status(),
    200,
  );
  const 乙工作区响应 = await 乙管理员上下文.request.get(`${baseURL}/api/tenant/workspace`);
  assert.equal(乙工作区响应.status(), 200);
  const 乙工作区 = await 乙工作区响应.json();
  assert.equal(乙工作区.tenant.id, 乙机构.id, '乙机构管理员只能读取乙机构数据');
  assert.equal(乙工作区.tenant.id === 甲工作区.tenant.id, false, '两家机构的工作区数据不得混用');
  const 乙管理员页面 = await 乙管理员上下文.newPage();
  await 乙管理员页面.goto('/tenant');
  await 乙管理员页面.getByText('岐黄睡眠监护', { exact: true }).waitFor();
  await 乙管理员页面.getByRole('note').filter({ hasText: '监测数据仅供参考，不作为临床诊断依据' }).waitFor();

  // 8. 停用机构后，机构管理员旧会话失效，重新登录得到明确拒绝。
  const 停用甲机构响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/status`,
    { data: { status: 'disabled' } },
  );
  assert.equal(停用甲机构响应.status(), 200);
  assert.equal(
    (await 甲管理员上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '机构停用后旧会话应立即失效',
  );

  const 停用机构上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 停用机构页面 = await 停用机构上下文.newPage();
  await 停用机构页面.goto('/login');
  await 页面登录(停用机构页面, 甲管理员.mobile, 'A1b2c3');
  await 停用机构页面.getByRole('alert').filter({ hasText: '所属机构已停用，暂时无法登录' }).waitFor();
  assert.match(停用机构页面.url(), /\/login$/, '停用机构账号登录失败后应停留在登录页');
  const 停用机构接口登录 = await 停用机构上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 甲管理员.mobile, password: 'A1b2c3' },
  });
  assert.equal(停用机构接口登录.status(), 403);
  assert.equal((await 停用机构接口登录.json()).code, 'TENANT_DISABLED');

  const 恢复甲机构响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/status`,
    { data: { status: 'enabled' } },
  );
  assert.equal(恢复甲机构响应.status(), 200);

  // 9. 账号被停用时同样不能登录；本 Ticket 不提供账号停用入口，故只预置账号状态夹具。
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    数据库
      .prepare('UPDATE tenant_users SET status = ?, updated_at = ? WHERE id = ?')
      .run('disabled', new Date().toISOString(), 甲管理员.id);
  } finally {
    数据库.close();
  }
  const 停用账号上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  const 停用账号页面 = await 停用账号上下文.newPage();
  await 停用账号页面.goto('/login');
  await 页面登录(停用账号页面, 甲管理员.mobile, 'A1b2c3');
  await 停用账号页面.getByRole('alert').filter({ hasText: '该账号已停用，暂时无法登录' }).waitFor();
  assert.match(停用账号页面.url(), /\/login$/, '停用账号登录失败后应停留在登录页');
  const 停用账号接口登录 = await 停用账号上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 甲管理员.mobile, password: 'A1b2c3' },
  });
  assert.equal(停用账号接口登录.status(), 403);
  assert.equal((await 停用账号接口登录.json()).code, 'TENANT_ACCOUNT_DISABLED');

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
