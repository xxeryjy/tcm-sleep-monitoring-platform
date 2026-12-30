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
const 测试名称 = 'Ticket 05：机构普通账号治理、只读访问与平台停用优先';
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

async function 准备机构管理员(上下文, baseURL, 机构, 手机号) {
  const 创建响应 = await 上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 管理员 = (await 创建响应.json()).item;
  const 管理员上下文 = await 上下文.browser().newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  const 首次登录 = await 接口登录(管理员上下文.request, baseURL, 管理员.mobile, '888888');
  assert.equal(首次登录.status(), 200);
  assert.equal((await 首次登录.json()).user.mustChangePassword, true);
  const 改密 = await 管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'Admin123' },
  });
  assert.equal(改密.status(), 200);
  const 重新登录 = await 接口登录(管理员上下文.request, baseURL, 管理员.mobile, 'Admin123');
  assert.equal(重新登录.status(), 200);
  return { 管理员, 管理员上下文 };
}

async function 准备平台运营账号(上下文, baseURL, 手机号) {
  const 创建响应 = await 上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建响应.status(), 201);
  const 运营账号 = (await 创建响应.json()).item;
  const 运营上下文 = await 上下文.browser().newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Operator123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(运营上下文.request, baseURL, 手机号, 'Operator123')).status(), 200);
  return { 运营账号, 运营上下文 };
}

async function 创建普通账号(管理员上下文, baseURL, 手机号, 角色) {
  return await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: 角色 ? { mobile: 手机号, role: 角色 } : { mobile: 手机号 },
  });
}

async function 查询账号(页面) {
  const [响应] = await Promise.all([
    页面.waitForResponse((response) => {
      return (
        response.request().method() === 'GET' &&
        new URL(response.url()).pathname.endsWith('/accounts')
      );
    }),
    页面.getByRole('button', { name: '查询', exact: true }).click(),
  ]);
  assert.equal(响应.status(), 200, '账号筛选查询应成功');
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-05-'));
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

  const 超级管理员上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  const 超级管理员页面 = await 超级管理员上下文.newPage();
  assert.equal(
    (await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(),
    200,
  );

  const 甲机构 = await 创建机构(超级管理员上下文.request, baseURL, {
    fullName: '明德中医馆',
    shortName: '明德',
    contactName: '王院长',
    contactMobile: '13710005001',
    remark: 'Ticket 05 甲机构',
  });
  const 乙机构 = await 创建机构(超级管理员上下文.request, baseURL, {
    fullName: '济世中医馆',
    shortName: '济世',
    contactName: '赵院长',
    contactMobile: '13710005002',
    remark: 'Ticket 05 乙机构',
  });

  const 甲管理员一 = await 准备机构管理员(
    超级管理员上下文,
    baseURL,
    甲机构,
    '13700005001',
  );
  const 甲管理员二 = await 准备机构管理员(
    超级管理员上下文,
    baseURL,
    甲机构,
    '13700005021',
  );
  const 乙管理员 = await 准备机构管理员(
    超级管理员上下文,
    baseURL,
    乙机构,
    '13700005031',
  );
  const { 运营账号, 运营上下文 } = await 准备平台运营账号(
    超级管理员上下文,
    baseURL,
    '13800005001',
  );

  // 1. 机构管理员只能创建普通只读账号，不能通过接口指定管理员角色。
  const 创建管理员角色响应 = await 创建普通账号(
    甲管理员一.管理员上下文,
    baseURL,
    '13700005090',
    'tenant_admin',
  );
  assert.equal(创建管理员角色响应.status(), 400, '接口不得允许创建第二个机构管理员');
  assert.equal((await 创建管理员角色响应.json()).fieldErrors.role, '机构管理员只能创建普通只读账号');

  const 甲管理员页面 = await 甲管理员一.管理员上下文.newPage();
  await 甲管理员页面.goto('/tenant');
  await 甲管理员页面.getByRole('link', { name: '账号管理', exact: true }).click();
  await 甲管理员页面.waitForURL('**/tenant/accounts');
  await 甲管理员页面.getByRole('heading', { name: '账号管理', exact: true }).waitFor();
  await 甲管理员页面.getByRole('button', { name: '创建普通账号', exact: true }).click();
  const 创建对话框 = 甲管理员页面.getByRole('dialog', { name: '创建普通账号' });
  await 创建对话框.waitFor();
  const 弹窗位置 = await 创建对话框.evaluate((弹窗) => {
    const 文档 = 弹窗.ownerDocument;
    const { innerWidth, innerHeight } = 文档.defaultView;
    const { left, top, width, height } = 弹窗.getBoundingClientRect();
    return {
      已进入模态层: 弹窗.matches(':modal'),
      覆盖侧栏: 文档.elementFromPoint(12, 110) === 弹窗,
      中心横向偏差: Math.abs(left + width / 2 - innerWidth / 2),
      中心纵向偏差: Math.abs(top + height / 2 - innerHeight / 2),
    };
  });
  assert.equal(弹窗位置.已进入模态层, true, '弹窗不能被页面容器截断，必须覆盖整窗');
  assert.equal(弹窗位置.覆盖侧栏, true, '遮罩必须覆盖左侧导航');
  assert.ok(弹窗位置.中心横向偏差 < 2 && 弹窗位置.中心纵向偏差 < 2, '弹窗必须相对整个视口居中');
  assert.equal(await 创建对话框.getByLabel('成员姓名', { exact: true }).evaluate((输入框) => 输入框.ownerDocument.activeElement === 输入框), true);
  const 文字规格 = (定位) => 定位.evaluate((元素) => {
    const { fontSize, lineHeight } = 元素.ownerDocument.defaultView.getComputedStyle(元素);
    return [fontSize, lineHeight];
  });
  assert.deepEqual(await 文字规格(甲管理员页面.getByRole('heading', { name: '账号管理', exact: true })), ['28px', '36px']);
  assert.deepEqual(await 文字规格(创建对话框.getByRole('heading')), ['20px', '28px']);
  assert.deepEqual(await 文字规格(创建对话框.locator('label').first()), ['13px', '20px']);
  const 输入框高度 = await 创建对话框.getByLabel('成员姓名', { exact: true }).evaluate((元素) => 元素.getBoundingClientRect().height);
  assert.ok(输入框高度 >= 40, '表单控件不得小于样式规范的最低高度');


  assert.equal(
    await 创建对话框.getByLabel(/角色/).count(),
    0,
    '界面不应提供创建机构管理员的角色选项',
  );
  await 创建对话框.getByRole('button', { name: '确认创建', exact: true }).click();
  assert.equal(await 创建对话框.getByText('请输入成员姓名', { exact: true }).count(), 1, '空表单应分别提示姓名和手机号');
  assert.equal(await 创建对话框.getByText('请填写账号手机号', { exact: true }).count(), 1);
  await 创建对话框.getByLabel('成员姓名', { exact: true }).fill('验收医师');
  await 创建对话框.getByLabel('账号手机号', { exact: true }).fill('13700005002');
  const [创建普通账号响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/tenant/accounts'
      );
    }),
    创建对话框.getByRole('button', { name: '确认创建', exact: true }).click(),
  ]);
  assert.equal(创建普通账号响应.status(), 201, '机构管理员应能通过界面创建本机构普通只读账号');
  const 普通账号一 = (await 创建普通账号响应.json()).item;
  assert.equal(普通账号一.name, '验收医师');
  await 甲管理员页面.getByRole('row', { name: /验收医师.*13700005002/ }).waitFor();
  assert.deepEqual(
    {
      所属机构: 普通账号一.tenantId,
      角色: 普通账号一.role,
      状态: 普通账号一.status,
      首次登录需改密: 普通账号一.mustChangePassword,
      平台停用: 普通账号一.platformDisabled,
    },
    {
      所属机构: 甲机构.id,
      角色: 'tenant_viewer',
      状态: 'enabled',
      首次登录需改密: true,
      平台停用: false,
    },
  );
  await 甲管理员页面.getByRole('status').filter({ hasText: '初始密码为 888888' }).waitFor();

  // 2. 手机号全平台唯一，所属机构创建后只读，普通账号角色不可提升。
  assert.equal(
    (await 创建普通账号(甲管理员一.管理员上下文, baseURL, '13700005002')).status(),
    409,
    '同机构重复手机号应被拒绝',
  );
  assert.equal(
    (await 创建普通账号(甲管理员一.管理员上下文, baseURL, 运营账号.mobile)).status(),
    409,
    '普通账号手机号不能与平台账号重复',
  );
  assert.equal(
    (await 创建普通账号(乙管理员.管理员上下文, baseURL, '13700005002')).status(),
    409,
    '普通账号手机号不能跨机构重复',
  );
  const 修改所属机构响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${普通账号一.id}`,
    { data: { tenantId: 乙机构.id } },
  );
  assert.equal(修改所属机构响应.status(), 400, '所属机构创建后不可修改');
  assert.equal((await 修改所属机构响应.json()).code, 'TENANT_IMMUTABLE');
  const 提升普通账号角色响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${普通账号一.id}`,
    { data: { role: 'tenant_admin' } },
  );
  assert.equal(提升普通账号角色响应.status(), 400, '机构管理员不能把普通账号提升为管理员');
  assert.equal((await 提升普通账号角色响应.json()).code, 'TENANT_ACCOUNT_ROLE_IMMUTABLE');

  // 3. 首次登录强制改密，密码必须为 6～64 位；改密后旧会话和旧密码均失效。
  const 普通账号一上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  const 普通账号一首次登录 = await 接口登录(
    普通账号一上下文.request,
    baseURL,
    '13700005002',
    '888888',
  );
  assert.equal(普通账号一首次登录.status(), 200);
  assert.equal((await 普通账号一首次登录.json()).user.mustChangePassword, true);
  const 改密前读取响应 = await 普通账号一上下文.request.get(`${baseURL}/api/tenant/workspace`);
  assert.equal(改密前读取响应.status(), 403);
  assert.equal((await 改密前读取响应.json()).code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal(
    (await 普通账号一上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: '12345' },
    })).status(),
    400,
  );
  assert.equal(
    (await 普通账号一上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'a'.repeat(65) },
    })).status(),
    400,
  );
  assert.equal(
    (await 普通账号一上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Viewer123' },
    })).status(),
    200,
    '普通账号首次登录应能改为 6～64 位新密码',
  );
  assert.equal(
    (await 普通账号一上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '普通账号改密后旧会话应立即失效',
  );
  assert.equal(
    (await 接口登录(普通账号一上下文.request, baseURL, '13700005002', '888888')).status(),
    401,
    '普通账号改密后初始密码不可继续登录',
  );
  assert.equal(
    (await 接口登录(普通账号一上下文.request, baseURL, '13700005002', 'Viewer123')).status(),
    200,
  );

  // 4. 普通账号只显示机构只读工作区，账号管理入口隐藏，直接调用写接口返回 403。
  const 普通账号一页面 = await 普通账号一上下文.newPage();
  await 普通账号一页面.goto('/tenant');
  await 普通账号一页面.getByText('明德睡眠监护', { exact: true }).waitFor();
  const 普通账号菜单 = 普通账号一页面.getByRole('button', { name: '账号菜单', exact: true });
  await 普通账号菜单.click();
  await 普通账号一页面.getByText('机构普通只读账号', { exact: true }).waitFor();
  await 普通账号一页面.keyboard.press('Escape');
  assert.equal(
    await 普通账号一页面.getByRole('link', { name: '账号管理', exact: true }).count(),
    0,
    '普通账号界面不应显示账号管理入口',
  );
  await 普通账号一页面.goto('/tenant/accounts');
  await 普通账号一页面.waitForURL('**/tenant');
  assert.equal(
    (await 创建普通账号(普通账号一上下文, baseURL, '13700005003')).status(),
    403,
    '普通账号直接调用账号创建接口应返回 403',
  );
  assert.equal(
    (await 普通账号一上下文.request.patch(`${baseURL}/api/tenant/accounts/${普通账号一.id}`, {
      data: { mobile: '13700005999' },
    })).status(),
    403,
    '普通账号直接调用账号编辑写接口应返回 403',
  );
  assert.equal(
    (await 普通账号一上下文.request.post(`${baseURL}/api/tenants`, {
      data: { fullName: '越权机构' },
    })).status(),
    403,
    '普通账号直接调用其他写接口应返回 403',
  );

  // 5. 平台运营人员仅可查看机构账号，不获得创建、编辑、启停或重置能力。
  const 运营读取响应 = await 运营上下文.request.get(`${baseURL}/api/tenants/${甲机构.id}/accounts`);
  assert.equal(运营读取响应.status(), 200, '平台运营人员可只读查看机构账号列表');
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/tenant/accounts`, {
      data: { mobile: '13700005004' },
    })).status(),
    403,
    '平台运营人员不能创建机构普通账号',
  );
  assert.equal(
    (await 运营上下文.request.patch(
      `${baseURL}/api/tenants/${甲机构.id}/accounts/${普通账号一.id}/platform-disabled`,
      { data: { disabled: true } },
    )).status(),
    403,
    '平台运营人员不能执行平台停用',
  );
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto(`/tenants/${甲机构.id}`);
  await 运营页面.getByRole('heading', { name: '机构资料', exact: true }).waitFor();
  await 运营页面.getByRole('heading', { name: '机构账号', exact: true }).waitFor();
  assert.equal(
    await 运营页面.getByRole('button', { name: '平台停用', exact: true }).count(),
    0,
    '平台运营人员界面不应显示平台停用入口',
  );

  // 6. 准备足量账号，验证状态 Tab、关键词、角色、创建日期筛选和分页。
  const 批量普通账号 = [];
  for (let 序号 = 0; 序号 < 12; 序号 += 1) {
    const 手机号 = `137000051${String(序号).padStart(2, '0')}`;
    const 响应 = await 创建普通账号(甲管理员一.管理员上下文, baseURL, 手机号);
    assert.equal(响应.status(), 201, `应能批量创建普通账号 ${手机号}`);
    批量普通账号.push((await 响应.json()).item);
  }
  const 旧账号 = 批量普通账号[批量普通账号.length - 1];
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    数据库
      .prepare('UPDATE tenant_users SET created_at = ? WHERE id = ?')
      .run('2025-01-15T08:00:00.000Z', 旧账号.id);
  } finally {
    数据库.close();
  }

  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByText('共 15 个账号', { exact: true }).waitFor();
  assert.equal(
    await 甲管理员页面.getByRole('row').count(),
    11,
    '默认每页 10 条时表格应显示 10 条账号和 1 条表头',
  );
  assert.match(
    await 甲管理员页面.getByText(/第 1 \/ 2 页/).textContent(),
    /第 1 \/ 2 页/,
  );
  await 甲管理员页面.getByRole('button', { name: '下一页', exact: true }).click();
  await 甲管理员页面.getByText('第 2 / 2 页', { exact: true }).waitFor();

  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill('13700005109');
  await 查询账号(甲管理员页面);
  await 甲管理员页面.getByText('共 1 个账号', { exact: true }).waitFor();
  await 甲管理员页面.getByRole('row', { name: /13700005109/ }).waitFor();

  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByRole('combobox', { name: '角色', exact: true }).press('ArrowDown');
  await 甲管理员页面.getByRole('option', { name: '机构管理员', exact: true }).click();
  await 查询账号(甲管理员页面);
  await 甲管理员页面.getByText('共 2 个账号', { exact: true }).waitFor();

  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  const 日期筛选 = 甲管理员页面.getByLabel('创建日期', { exact: true });
  await 日期筛选.click();
  await 甲管理员页面.getByRole('grid').waitFor({ timeout: 3500 });
  await 日期筛选.fill('2025-01-15');
  await 日期筛选.press('Enter');
  await 查询账号(甲管理员页面);
  await 甲管理员页面.getByText('共 1 个账号', { exact: true }).waitFor();
  await 甲管理员页面.getByRole('row', { name: new RegExp(旧账号.mobile) }).waitFor();

  // 7. 编辑普通账号手机号；新建账号手机号变更后旧手机号不可登录。
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill('13700005100');
  await 查询账号(甲管理员页面);
  const 待编辑行 = 甲管理员页面.getByRole('row', { name: /13700005100/ });
  await 待编辑行.getByRole('button', { name: '编辑', exact: true }).click();
  const 编辑对话框 = 甲管理员页面.getByRole('dialog', { name: '编辑账号' });
  await 编辑对话框.getByLabel('成员姓名', { exact: true }).fill('更新后的医师');
  await 编辑对话框.getByLabel('账号手机号', { exact: true }).fill('13700005199');
  assert.equal(
    await 编辑对话框.getByLabel('账号角色', { exact: true }).isDisabled(),
    true,
    '编辑账号时角色应锁定',
  );
  assert.equal(
    await 编辑对话框.getByLabel('账号状态', { exact: true }).isDisabled(),
    true,
    '编辑账号时状态应锁定',
  );
  const [编辑账号响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/tenant/accounts/${批量普通账号[0].id}`
      );
    }),
    编辑对话框.getByRole('button', { name: '保存修改', exact: true }).click(),
  ]);
  assert.equal(编辑账号响应.status(), 200);
  const 编辑后账号 = (await 编辑账号响应.json()).item;
  assert.equal(编辑后账号.mobile, '13700005199');
  assert.equal(编辑后账号.name, '更新后的医师');
  assert.equal(编辑后账号.role, 'tenant_viewer');
  assert.equal(编辑后账号.tenantId, 甲机构.id);
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill('13700005199');
  await 查询账号(甲管理员页面);
  await 甲管理员页面.getByRole('row', { name: /更新后的医师.*13700005199/ }).waitFor();
  await 甲管理员页面.reload();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill('13700005199');
  await 查询账号(甲管理员页面);
  await 甲管理员页面.getByRole('row', { name: /更新后的医师.*13700005199/ }).waitFor();
  assert.equal(
    (await 接口登录(普通账号一上下文.request, baseURL, '13700005100', '888888')).status(),
    401,
    '编辑手机号后旧手机号不能登录',
  );
  assert.equal(
    (await 接口登录(普通账号一上下文.request, baseURL, '13700005199', '888888')).status(),
    200,
    '编辑手机号后新手机号应可登录',
  );

  // 8. 停用普通账号使现有会话立即失效且不能登录，启用后恢复登录。
  const 待启停账号 = 批量普通账号[2];
  const 待启停上下文 = await 浏览器.newContext({ baseURL });
  assert.equal(
    (await 接口登录(待启停上下文.request, baseURL, 待启停账号.mobile, '888888')).status(),
    200,
  );
  assert.equal(
    (await 待启停上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Toggle123' },
    })).status(),
    200,
  );
  assert.equal(
    (await 接口登录(待启停上下文.request, baseURL, 待启停账号.mobile, 'Toggle123')).status(),
    200,
  );
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill(待启停账号.mobile);
  await 查询账号(甲管理员页面);
  const 待启停行 = 甲管理员页面.getByRole('row', { name: new RegExp(待启停账号.mobile) });
  await 待启停行.getByRole('button', { name: '停用', exact: true }).click();
  const 停用确认 = 甲管理员页面.getByRole('dialog', { name: '确认停用账号' });
  assert.equal(await 停用确认.count(), 1, '停用前必须显示二次确认');
  await 停用确认.getByRole('button', { name: '取消', exact: true }).click();
  assert.equal((await 待启停上下文.request.get(`${baseURL}/api/auth/me`)).status(), 200, '取消停用不得使旧会话失效');
  await 待启停行.getByRole('button', { name: '停用', exact: true }).click();
  const [停用响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/tenant/accounts/${待启停账号.id}`
      );
    }),
    停用确认.getByRole('button', { name: '确认停用', exact: true }).click(),
  ]);
  assert.equal(停用响应.status(), 200);
  assert.equal((await 停用响应.json()).item.status, 'disabled');
  assert.equal(
    (await 待启停上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '停用账号后现有会话应立即失效',
  );
  const 停用后登录 = await 接口登录(待启停上下文.request, baseURL, 待启停账号.mobile, 'Toggle123');
  assert.equal(停用后登录.status(), 403);
  assert.equal((await 停用后登录.json()).code, 'TENANT_ACCOUNT_DISABLED');
  await 甲管理员页面.getByRole('tab', { name: '停用', exact: true }).click();
  await 甲管理员页面.getByText('共 1 个账号', { exact: true }).waitFor();
  const 停用筛选行 = 甲管理员页面.getByRole('row', { name: new RegExp(待启停账号.mobile) });
  const [启用响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname === `/api/tenant/accounts/${待启停账号.id}`
      );
    }),
    停用筛选行.getByRole('button', { name: '启用', exact: true }).click(),
  ]);
  assert.equal(启用响应.status(), 200);
  assert.equal(
    (await 接口登录(待启停上下文.request, baseURL, 待启停账号.mobile, 'Toggle123')).status(),
    200,
    '重新启用后账号应恢复登录',
  );

  // 9. 重置他人密码无需原密码，重置后旧会话失效并重新要求首次改密。
  const 待重置上下文 = await 浏览器.newContext({ baseURL });
  assert.equal(
    (await 接口登录(待重置上下文.request, baseURL, '13700005199', '888888')).status(),
    200,
  );
  assert.equal(
    (await 待重置上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'BeforeReset1' },
    })).status(),
    200,
  );
  assert.equal(
    (await 接口登录(待重置上下文.request, baseURL, '13700005199', 'BeforeReset1')).status(),
    200,
  );
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill('13700005199');
  await 查询账号(甲管理员页面);
  const 待重置行 = 甲管理员页面.getByRole('row', { name: /13700005199/ });
  await 待重置行.getByRole('button', { name: '重置密码', exact: true }).click();
  const 重置对话框 = 甲管理员页面.getByRole('dialog', { name: '重置账号密码' });
  const [重置响应] = await Promise.all([
    甲管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === `/api/tenant/accounts/${批量普通账号[0].id}/reset-password`
      );
    }),
    重置对话框.getByRole('button', { name: '确认重置', exact: true }).click(),
  ]);
  assert.equal(重置响应.status(), 200);
  assert.equal((await 重置响应.json()).item.mustChangePassword, true);
  assert.equal(
    (await 待重置上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '重置密码后原登录应立即失效',
  );
  assert.equal(
    (await 接口登录(待重置上下文.request, baseURL, '13700005199', 'BeforeReset1')).status(),
    401,
  );
  const 重置后登录 = await 接口登录(
    待重置上下文.request,
    baseURL,
    '13700005199',
    '888888',
  );
  assert.equal(重置后登录.status(), 200);
  assert.equal((await 重置后登录.json()).user.mustChangePassword, true);

  // 10. 本人不可停用，角色和状态不可修改；本人手机号仍可编辑。
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill(甲管理员一.管理员.mobile);
  await 查询账号(甲管理员页面);
  const 本人行 = 甲管理员页面.getByRole('row', { name: new RegExp(甲管理员一.管理员.mobile) });
  await 本人行.getByText('当前账号', { exact: true }).waitFor();
  assert.equal(
    await 本人行.getByRole('button', { name: '停用', exact: true }).count(),
    0,
    '本人账号行不应提供停用入口',
  );
  const 停用自己响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${甲管理员一.管理员.id}`,
    { data: { status: 'disabled' } },
  );
  assert.equal(停用自己响应.status(), 400);
  assert.equal((await 停用自己响应.json()).code, 'TENANT_ACCOUNT_SELF_STATUS_IMMUTABLE');
  const 修改自己角色响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${甲管理员一.管理员.id}`,
    { data: { role: 'tenant_viewer' } },
  );
  assert.equal(修改自己角色响应.status(), 400);
  assert.equal((await 修改自己角色响应.json()).code, 'TENANT_ACCOUNT_SELF_ROLE_IMMUTABLE');
  const 修改自己手机号响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${甲管理员一.管理员.id}`,
    { data: { mobile: '13700005888' } },
  );
  assert.equal(修改自己手机号响应.status(), 200, '机构管理员仍应允许编辑本人手机号');

  // 11. 机构管理员不能管理其他管理员，也不能跨机构管理普通账号。
  const 管理其他管理员编辑 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${甲管理员二.管理员.id}`,
    { data: { mobile: '13700005889' } },
  );
  assert.equal(管理其他管理员编辑.status(), 403);
  assert.equal((await 管理其他管理员编辑.json()).code, 'FORBIDDEN');
  const 管理其他管理员状态 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${甲管理员二.管理员.id}`,
    { data: { status: 'disabled' } },
  );
  assert.equal(管理其他管理员状态.status(), 403);
  const 管理其他管理员重置 = await 甲管理员一.管理员上下文.request.post(
    `${baseURL}/api/tenant/accounts/${甲管理员二.管理员.id}/reset-password`,
  );
  assert.equal(管理其他管理员重置.status(), 403);
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill(甲管理员二.管理员.mobile);
  await 查询账号(甲管理员页面);
  const 其他管理员行 = 甲管理员页面.getByRole('row', {
    name: new RegExp(甲管理员二.管理员.mobile),
  });
  await 其他管理员行.getByText('仅平台可管理', { exact: true }).waitFor();
  assert.equal(await 其他管理员行.getByRole('button', { name: '编辑', exact: true }).count(), 0);

  const 乙普通账号响应 = await 创建普通账号(
    乙管理员.管理员上下文,
    baseURL,
    '13700005077',
  );
  assert.equal(乙普通账号响应.status(), 201);
  const 乙普通账号 = (await 乙普通账号响应.json()).item;
  const 跨机构修改响应 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${乙普通账号.id}`,
    { data: { mobile: '13700005078' } },
  );
  assert.equal(跨机构修改响应.status(), 404, '机构管理员不能管理其他机构账号');

  // 12. 平台超级管理员可停用任意机构账号；平台停用优先，机构管理员不能重新启用。
  const 平台停用测试上下文 = await 浏览器.newContext({ baseURL });
  assert.equal(
    (await 接口登录(平台停用测试上下文.request, baseURL, 待启停账号.mobile, 'Toggle123')).status(),
    200,
  );
  const 平台停用响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/accounts/${待启停账号.id}/platform-disabled`,
    { data: { disabled: true } },
  );
  assert.equal(平台停用响应.status(), 200);
  assert.equal((await 平台停用响应.json()).item.platformDisabled, true);
  assert.equal((await 平台停用响应.json()).item.status, 'disabled');
  assert.equal(
    (await 平台停用测试上下文.request.get(`${baseURL}/api/auth/me`)).status(),
    401,
    '平台停用账号后现有会话应立即失效',
  );
  const 平台停用登录 = await 接口登录(
    平台停用测试上下文.request,
    baseURL,
    待启停账号.mobile,
    'Toggle123',
  );
  assert.equal(平台停用登录.status(), 403);
  assert.equal((await 平台停用登录.json()).code, 'TENANT_ACCOUNT_DISABLED');
  const 机构恢复平台停用 = await 甲管理员一.管理员上下文.request.patch(
    `${baseURL}/api/tenant/accounts/${待启停账号.id}`,
    { data: { status: 'enabled' } },
  );
  assert.equal(机构恢复平台停用.status(), 409, '机构管理员不能恢复平台停用的账号');
  assert.equal((await 机构恢复平台停用.json()).code, 'TENANT_ACCOUNT_PLATFORM_DISABLED');
  assert.equal(
    (await 甲管理员一.管理员上下文.request.patch(
      `${baseURL}/api/tenants/${甲机构.id}/accounts/${待启停账号.id}/platform-disabled`,
      { data: { disabled: false } },
    )).status(),
    403,
    '机构管理员不能调用平台停用接口',
  );
  await 甲管理员页面.getByRole('button', { name: '重置', exact: true }).click();
  await 甲管理员页面.getByLabel('关键词', { exact: true }).fill(待启停账号.mobile);
  await 查询账号(甲管理员页面);
  const 平台停用行 = 甲管理员页面.getByRole('row', {
    name: new RegExp(待启停账号.mobile),
  });
  await 平台停用行.getByText('平台停用', { exact: true }).waitFor();
  assert.equal(await 平台停用行.getByRole('button', { name: '启用', exact: true }).count(), 0);

  await 超级管理员页面.goto(`/tenants/${甲机构.id}`);
  await 超级管理员页面.getByRole('heading', { name: '机构账号', exact: true }).waitFor();
  await 超级管理员页面.getByLabel('关键词', { exact: true }).fill(待启停账号.mobile);
  await 查询账号(超级管理员页面);
  const 平台管理行 = 超级管理员页面.getByRole('row', {
    name: new RegExp(待启停账号.mobile),
  });
  const [平台恢复响应] = await Promise.all([
    超级管理员页面.waitForResponse((response) => {
      return (
        response.request().method() === 'PATCH' &&
        new URL(response.url()).pathname ===
          `/api/tenants/${甲机构.id}/accounts/${待启停账号.id}/platform-disabled`
      );
    }),
    平台管理行.getByRole('button', { name: '取消平台停用', exact: true }).click(),
  ]);
  assert.equal(平台恢复响应.status(), 200);
  assert.equal((await 平台恢复响应.json()).item.platformDisabled, false);
  assert.equal(
    (await 接口登录(平台停用测试上下文.request, baseURL, 待启停账号.mobile, 'Toggle123')).status(),
    200,
    '平台取消停用后，账号按原机构状态恢复',
  );

  const 平台停用管理员响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/accounts/${甲管理员二.管理员.id}/platform-disabled`,
    { data: { disabled: true } },
  );
  assert.equal(平台停用管理员响应.status(), 200, '平台超级管理员应能停用机构管理员账号');
  assert.equal((await 平台停用管理员响应.json()).item.platformDisabled, true);
  assert.equal(
    (await 超级管理员上下文.request.patch(
      `${baseURL}/api/tenants/${甲机构.id}/accounts/${甲管理员二.管理员.id}/platform-disabled`,
      { data: { disabled: false } },
    )).status(),
    200,
  );

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
