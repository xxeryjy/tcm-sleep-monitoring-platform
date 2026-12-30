/* global document, window, getComputedStyle */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium, request } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 28：统一设计系统、侧栏导航与认证会话';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

console.log(`开始执行：${测试名称}`);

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

function 查找浏览器路径() {
  return 浏览器候选路径.find((candidate) => existsSync(candidate));
}

function 测试Logo缓冲区() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

async function 接口登录(上下文, 账号, 密码, 预期状态 = 200) {
  const 响应 = await 上下文.post('/api/auth/login', {
    data: { username: 账号, password: 密码 },
  });
  assert.equal(响应.status(), 预期状态, `接口登录状态不符合预期：${账号}`);
  return 响应;
}

async function 首次改密(上下文, 原密码, 新密码) {
  const 响应 = await 上下文.post('/api/auth/change-password', {
    data: { currentPassword: 原密码, newPassword: 新密码 },
  });
  assert.equal(响应.status(), 200, '准备账号时应完成首次改密');
}

async function 页面登录(页面, 账号, 密码) {
  await 页面.goto('/login');
  await 页面.getByRole('heading', { name: '登录睡眠监护平台', exact: true }).waitFor();
  await 页面.getByLabel('账号').fill(账号);
  await 页面.getByLabel('密码').fill(密码);
  await 页面.getByRole('button', { name: '登录', exact: true }).click();
}

async function 读取控件样式(定位器) {
  return await 定位器.evaluate((元素) => {
    const 样式 = getComputedStyle(元素);
    return {
      fontFamily: 样式.fontFamily,
      backgroundColor: 样式.backgroundColor,
      borderRadius: 样式.borderRadius,
      color: 样式.color,
    };
  });
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-28-'));
let 服务;
let 浏览器;
const 接口上下文列表 = [];
const 浏览器上下文列表 = [];

try {
  assert.ok(existsSync(服务入口), '缺少应用服务入口');
  assert.ok(existsSync(前端产物), '缺少已构建前端页面，请先执行 npm run build');

  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 管理员接口 = await request.newContext({ baseURL });
  const 机构管理员接口 = await request.newContext({ baseURL });
  const 普通账号接口 = await request.newContext({ baseURL });
  const 运营接口 = await request.newContext({ baseURL });
  接口上下文列表.push(管理员接口, 机构管理员接口, 普通账号接口, 运营接口);

  await 接口登录(管理员接口, 'admin', 'admin123');
  const 创建机构响应 = await 管理员接口.post('/api/tenants', {
    multipart: {
      fullName: '和济堂中医馆',
      shortName: '和济堂',
      contactName: '陈院长',
      contactMobile: '13710028001',
      status: 'enabled',
      remark: 'Ticket 28 导航与认证验证',
      logo: {
        name: 'ticket28.png',
        mimeType: 'image/png',
        buffer: 测试Logo缓冲区(),
      },
    },
  });
  assert.equal(创建机构响应.status(), 201, '准备验证机构失败');
  const 机构 = (await 创建机构响应.json()).item;
  assert.equal(
    (await 管理员接口.post(`/api/tenants/${机构.id}/admins`, {
      data: { mobile: '13700028001' },
    })).status(),
    201,
    '准备机构管理员失败',
  );
  assert.equal(
    (await 管理员接口.post('/api/platform-users', {
      data: { mobile: '13800028001', role: 'platform_operator', status: 'enabled' },
    })).status(),
    201,
    '准备平台运营账号失败',
  );

  await 接口登录(机构管理员接口, '13700028001', '888888');
  await 首次改密(机构管理员接口, '888888', 'Tenant28Pass1');
  await 接口登录(机构管理员接口, '13700028001', 'Tenant28Pass1');
  assert.equal(
    (await 机构管理员接口.post('/api/tenant/accounts', {
      data: { mobile: '13700028002' },
    })).status(),
    201,
    '准备机构普通只读账号失败',
  );

  await 接口登录(普通账号接口, '13700028002', '888888');
  await 首次改密(普通账号接口, '888888', 'Viewer28Pass1');

  await 接口登录(运营接口, '13800028001', '888888');
  await 首次改密(运营接口, '888888', 'Operator28Pass1');

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });

  // 1. 平台超级管理员：统一登录、侧栏、面包屑、统一控件和退出确认。
  const 平台上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1366, height: 768 },
    locale: 'zh-CN',
  });
  浏览器上下文列表.push(平台上下文);
  const 平台页 = await 平台上下文.newPage();
  await 平台页.goto('/login');
  await 平台页.getByRole('heading', { name: '登录睡眠监护平台', exact: true }).waitFor();
  const 登录标题样式 = await 读取控件样式(平台页.getByRole('heading', { name: '登录睡眠监护平台' }));
  const 登录输入样式 = await 读取控件样式(平台页.getByLabel('账号'));
  assert.equal(登录标题样式.fontFamily, '"Microsoft YaHei", sans-serif', '登录页标题应使用微软雅黑');
  assert.equal(登录输入样式.fontFamily, 登录标题样式.fontFamily, '登录页输入框与标题应使用相同字体');
  assert.ok(!(await 平台页.locator('body').innerText()).includes('和济堂'), '未登录时不得显示机构专属品牌');

  await 平台页.getByLabel('账号').fill('1370002');
  await 平台页.getByLabel('密码').fill('有效格式密码');
  const 登录请求 = [];
  平台页.on('request', (响应) => {
    if (new URL(响应.url()).pathname === '/api/auth/login') 登录请求.push(响应);
  });
  await 平台页.getByRole('button', { name: '登录', exact: true }).click();
  const 格式提示 = await 平台页.getByRole('alert').innerText();
  assert.match(格式提示, /11 位手机号/, '不足 11 位应在登录页提示手机号格式');
  assert.equal(登录请求.length, 0, '格式错误不向服务提交登录');
  assert.equal(await 平台页.getByLabel('账号').inputValue(), '1370002');

  const 回跳上下文 = await 浏览器.newContext({ baseURL });
  浏览器上下文列表.push(回跳上下文);
  const 回跳页 = await 回跳上下文.newPage();
  const 目标路径 = '/tenant/patients?name=Alice';
  await 回跳页.goto(目标路径);
  await 回跳页.getByRole('heading', { name: '登录睡眠监护平台' }).waitFor();
  assert.equal(new URL(回跳页.url()).searchParams.get('redirect'), 目标路径);
  await 回跳页.getByLabel('账号').fill('13700028001');
  await 回跳页.getByLabel('密码').fill('Tenant28Pass1');
  await 回跳页.getByRole('button', { name: '登录', exact: true }).click();
  await 回跳页.waitForURL(`${baseURL}${目标路径}`);
  assert.equal(await 回跳页.getByLabel('按姓名筛选').inputValue(), 'Alice');

  await 页面登录(平台页, 'admin', 'admin123');
  await 平台页.waitForURL('**/workbench', { timeout: 3500 });
  const 平台导航 = 平台页.getByRole('navigation', { name: '平台端主导航' });
  await 平台导航.waitFor();
  for (const 菜单 of ['平台工作台', '机构管理', '设备目录', '患者管理', '预设标签', '异常规则', '平台账号', '操作审计']) {
    await 平台导航.getByRole('link', { name: 菜单, exact: true }).waitFor();
  }
  assert.equal(
    await 平台导航.locator('[aria-current="page"]').count(),
    1,
    '平台侧栏必须保持唯一当前菜单高亮',
  );
  await 平台导航.getByRole('link', { name: '机构管理', exact: true }).click();
  await 平台页.waitForURL('**/tenants');
  assert.equal(
    await 平台导航.getByRole('link', { name: '机构管理', exact: true }).getAttribute('aria-current'),
    'page',
    '机构目录页应高亮机构管理',
  );
  const 平台面包屑 = 平台页.getByRole('navigation', { name: '面包屑' });
  await 平台面包屑.waitFor();
  assert.match(await 平台面包屑.innerText(), /机构管理/);
  const 平台标题样式 = await 读取控件样式(平台页.getByRole('heading', { name: '机构管理', exact: true }));
  const 平台主按钮样式 = await 读取控件样式(平台页.getByRole('button', { name: '新建机构', exact: true }).first());
  const 平台状态标签样式 = await 读取控件样式(平台页.locator('.status-badge').first());
  assert.equal(平台标题样式.fontFamily, 登录标题样式.fontFamily, '平台端标题应使用微软雅黑');
  assert.equal(平台主按钮样式.fontFamily, 平台标题样式.fontFamily, '平台端按钮与标题应使用相同字体');
  assert.equal(平台状态标签样式.fontFamily, 平台标题样式.fontFamily, '平台端状态标签与标题应使用相同字体');

  // 离开已修改的表单或退出，必须先给用户保留输入的机会。
  await 平台页.getByRole('button', { name: '新建机构', exact: true }).first().click();
  const 机构名称 = 平台页.getByRole('textbox', { name: /机构全称/ });
  await 机构名称.fill('未提交的机构');
  const 新建机构弹窗 = 平台页.getByRole('dialog', { name: '新建机构' });
  await 新建机构弹窗.getByRole('button', { name: '取消', exact: true }).click();
  const 放弃弹窗 = 平台页.getByRole('dialog', { name: '放弃未保存的修改？' });
  await 放弃弹窗.waitFor({ timeout: 3500 });
  await 放弃弹窗.getByRole('button', { name: '继续编辑' }).click();
  assert.equal(await 机构名称.inputValue(), '未提交的机构');
  await 新建机构弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 放弃弹窗.getByRole('button', { name: '放弃修改' }).click();
  await 新建机构弹窗.waitFor({ state: 'hidden' });
  await 平台页.waitForURL('**/tenants');
  await 平台页.goto('/tenants/new');
  await 机构名称.fill('未提交的机构');
  const 账号菜单 = 平台页.getByRole('button', { name: '账号菜单', exact: true });
  await 账号菜单.focus();
  await 平台页.keyboard.press('Enter');
  await 平台页.getByRole('button', { name: '退出登录', exact: true }).click();
  await 放弃弹窗.getByRole('button', { name: '继续编辑' }).click();
  assert.equal(await 机构名称.inputValue(), '未提交的机构');
  assert.equal((await 平台上下文.request.get('/api/auth/me')).status(), 200, '取消退出后仍为登录状态');
  await 机构名称.fill('');
  await 账号菜单.click();
  await 平台页.getByRole('button', { name: '退出登录', exact: true }).click();
  await 平台页.waitForURL('**/login');
  assert.equal((await 平台上下文.request.get('/api/auth/me')).status(), 401, '普通退出直接清除会话');

  // 2. 登录后主动修改本人密码，并验证其他标签页旧会话失效。
  await 页面登录(平台页, 'admin', 'admin123');
  await 平台页.waitForURL('**/workbench');
  const 旧会话上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1366, height: 768 },
    locale: 'zh-CN',
  });
  浏览器上下文列表.push(旧会话上下文);
  await 旧会话上下文.addCookies(await 平台上下文.cookies(baseURL));
  const 旧标签页 = await 旧会话上下文.newPage();
  await 旧标签页.goto('/tenants');
  await 旧标签页.getByRole('heading', { name: '机构管理', exact: true }).waitFor();

  await 账号菜单.click();
  const 工作台地址 = 平台页.url();
  const 改密入口 = 平台页.getByRole('button', { name: '修改密码', exact: true });
  await 改密入口.click();
  const 改密弹窗 = 平台页.getByRole('dialog', { name: '修改密码', exact: true });
  await 改密弹窗.waitFor({ timeout: 3500 });
  const 弹窗尺寸 = await 改密弹窗.getByRole('heading', { name: '修改密码', exact: true }).evaluate(async (标题) => {
    const 容器 = 标题.closest('.el-overlay');
    await Promise.all(容器.getAnimations().map((动画) => 动画.finished));
    const 面板 = 标题.closest('.el-dialog').getBoundingClientRect();
    const 内容 = 标题.closest('.dialog-card').getBoundingClientRect();
    return { 高度差: Math.abs(面板.height - 内容.height), 居中偏差: Math.abs(面板.top + 面板.height / 2 - 标题.ownerDocument.defaultView.innerHeight / 2) };
  });
  assert.ok(弹窗尺寸.高度差 <= 4 && 弹窗尺寸.居中偏差 <= 3, `短表单弹窗应按内容高度居中，不能拉伸至整屏：${JSON.stringify(弹窗尺寸)}`);
  await 改密弹窗.getByLabel('原密码', { exact: true }).fill('仅保留在本次弹窗');
  await 改密弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 改密弹窗.waitFor({ state: 'hidden' });
  assert.equal(平台页.url(), 工作台地址, '取消主动改密不能离开原页面');
  await 账号菜单.click();
  await 改密入口.click();
  assert.equal(await 改密弹窗.getByLabel('原密码', { exact: true }).inputValue(), '');
  await 改密弹窗.getByLabel('原密码', { exact: true }).fill('错误原密码');
  await 改密弹窗.getByLabel('新密码', { exact: true }).fill('Admin28Pass1');
  await 改密弹窗.getByLabel('确认新密码', { exact: true }).fill('Admin28Pass1');
  await 改密弹窗.getByRole('button', { name: '确认修改', exact: true }).click();
  await 改密弹窗.getByText('原密码不正确', { exact: true }).waitFor();
  assert.equal(平台页.url(), 工作台地址, '验证失败留在当前页面和弹窗');
  await 改密弹窗.getByLabel('原密码', { exact: true }).fill('admin123');
  await 改密弹窗.getByLabel('新密码', { exact: true }).fill('12345');
  await 改密弹窗.getByLabel('确认新密码', { exact: true }).fill('12345');
  await 改密弹窗.getByRole('button', { name: '确认修改', exact: true }).click();
  await 改密弹窗.getByText('新密码长度必须为 6～64 位', { exact: true }).waitFor();
  await 改密弹窗.getByLabel('新密码', { exact: true }).fill('Admin28Pass1');
  await 改密弹窗.getByLabel('确认新密码', { exact: true }).fill('Admin28Pass1');
  await 改密弹窗.getByRole('button', { name: '确认修改', exact: true }).click();
  await 平台页.waitForURL('**/login?passwordChanged=1');
  await 平台页.getByText('密码修改成功，请使用新密码登录', { exact: true }).waitFor();
  assert.equal(
    (await 旧会话上下文.request.get('/api/auth/me')).status(),
    401,
    '本人改密后其他标签页既有会话必须失效',
  );
  const 旧密码验证 = await request.newContext({ baseURL });
  const 新密码验证 = await request.newContext({ baseURL });
  接口上下文列表.push(旧密码验证, 新密码验证);
  await 接口登录(旧密码验证, 'admin', 'admin123', 401);
  await 接口登录(新密码验证, 'admin', 'Admin28Pass1', 200);

  // 3. 平台运营人员只看到角色允许的菜单。
  const 运营上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1366, height: 768 },
    locale: 'zh-CN',
  });
  浏览器上下文列表.push(运营上下文);
  const 运营页 = await 运营上下文.newPage();
  await 页面登录(运营页, '13800028001', 'Operator28Pass1');
  await 运营页.waitForURL('**/workbench');
  const 运营导航 = 运营页.getByRole('navigation', { name: '平台端主导航' });
  await 运营导航.waitFor();
  for (const 隐藏菜单 of ['异常规则', '操作审计']) {
    assert.equal(
      await 运营导航.getByRole('link', { name: 隐藏菜单, exact: true }).count(),
      0,
      `平台运营人员不应看到无权限菜单：${隐藏菜单}`,
    );
  }
  await 运营导航.getByRole('link', { name: '平台账号', exact: true }).waitFor();

  // 4. 机构管理员：登录后机构品牌同步、分组侧栏、唯一高亮、窄屏收起与展开。
  const 机构上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1366, height: 768 },
    locale: 'zh-CN',
  });
  浏览器上下文列表.push(机构上下文);
  const 机构页 = await 机构上下文.newPage();
  await 页面登录(机构页, '13700028001', 'Tenant28Pass1');
  await 机构页.waitForURL('**/tenant');
  const 机构导航 = 机构页.getByRole('navigation', { name: '机构端主导航' });
  await 机构导航.waitFor();
  await 机构页.waitForFunction(() => document.title.includes('和济堂'));
  assert.match(await 机构页.title(), /和济堂/, '机构登录后浏览器标签页标题应包含当前机构品牌');
  assert.match(await 机构页.locator('[aria-label="顶栏品牌"]').innerText(), /和济堂/);
  assert.match(await 机构页.locator('[aria-label="侧栏品牌"]').innerText(), /和济堂/);
  for (const 分组 of ['睡眠监护', '机构管理']) {
    await 机构导航.getByText(分组, { exact: true }).waitFor();
  }
  for (const 菜单 of ['机构工作台', '设备管理', '患者档案', '异常事件', '账号管理']) {
    await 机构导航.getByRole('link', { name: 菜单, exact: true }).waitFor();
  }
  assert.equal(await 机构导航.locator('[aria-current="page"]').count(), 1);
  assert.equal(
    await 机构导航.getByRole('link', { name: '机构工作台', exact: true }).getAttribute('aria-current'),
    'page',
  );
  assert.match(await 机构页.getByRole('navigation', { name: '面包屑' }).innerText(), /机构工作台/);

  await 机构导航.getByRole('link', { name: '账号管理', exact: true }).click();
  await 机构页.waitForURL('**/tenant/accounts');
  await 机构页.getByRole('heading', { name: '账号管理', exact: true }).waitFor();
  assert.equal(await 机构导航.locator('[aria-current="page"]').count(), 1);
  assert.equal(
    await 机构导航.getByRole('link', { name: '账号管理', exact: true }).getAttribute('aria-current'),
    'page',
  );
  assert.match(await 机构页.getByRole('navigation', { name: '面包屑' }).innerText(), /账号管理/);

  const 机构标题样式 = await 读取控件样式(机构页.getByRole('heading', { name: '账号管理', exact: true }));
  const 机构主按钮样式 = await 读取控件样式(机构页.getByRole('button', { name: '创建普通账号', exact: true }));
  const 关键词输入 = 机构页.getByLabel('关键词', { exact: true });
  const 机构筛选输入样式 = await 读取控件样式(机构页.locator('.el-input__wrapper').filter({ has: 关键词输入 }));
  const 机构状态标签样式 = await 读取控件样式(机构页.locator('.status-badge').first());
  assert.equal(机构标题样式.fontFamily, 平台标题样式.fontFamily, '机构端标题应使用微软雅黑');
  assert.equal(机构主按钮样式.fontFamily, 机构标题样式.fontFamily, '机构端按钮与标题应使用相同字体');
  assert.equal(机构筛选输入样式.fontFamily, 机构标题样式.fontFamily, '机构端输入框与标题应使用相同字体');
  assert.equal(机构状态标签样式.fontFamily, 机构标题样式.fontFamily, '机构端状态标签与标题应使用相同字体');
  assert.equal(机构主按钮样式.backgroundColor, 平台主按钮样式.backgroundColor, '双端主按钮应使用同一个主题色');
  assert.equal(机构主按钮样式.borderRadius, 平台主按钮样式.borderRadius, '双端主按钮圆角必须统一');
  assert.equal(机构状态标签样式.borderRadius, 平台状态标签样式.borderRadius, '双端应使用同一台账标签圆角');
  assert.equal(机构筛选输入样式.borderRadius, 登录输入样式.borderRadius, '输入控件圆角必须统一');

  await 机构页.setViewportSize({ width: 900, height: 768 });
  await 机构页.getByRole('button', { name: '展开侧栏', exact: true }).waitFor();
  const 侧栏 = 机构页.getByRole('complementary', { name: '侧栏导航' });
  const 主内容 = 机构页.locator('main.app-workspace');
  await 机构页.waitForTimeout(250);
  const 收起侧栏框 = await 侧栏.boundingBox();
  const 收起主内容框 = await 主内容.boundingBox();
  assert.ok(收起侧栏框 && 收起主内容框, '窄屏下侧栏与主内容必须可见');
  assert.ok(收起侧栏框.width < 120, '小于 1024 像素时侧栏应自动收起');
  assert.ok(
    收起主内容框.x >= 收起侧栏框.x + 收起侧栏框.width - 1,
    '侧栏收起时不得遮挡主内容区',
  );
  await 机构页.getByRole('button', { name: '展开侧栏', exact: true }).click();
  await 机构页.getByRole('button', { name: '收起侧栏', exact: true }).waitFor();
  await 机构页.waitForTimeout(250);
  const 展开侧栏框 = await 侧栏.boundingBox();
  const 展开主内容框 = await 主内容.boundingBox();
  assert.ok(展开侧栏框 && 展开主内容框 && 展开侧栏框.width > 200, '手动展开后侧栏应恢复完整宽度');
  assert.ok(
    展开主内容框.x >= 展开侧栏框.x + 展开侧栏框.width - 1,
    '侧栏展开时不得遮挡主内容区',
  );
  const 窄屏无横向溢出 = await 机构页.evaluate(
    () => document.documentElement.scrollWidth <= window.innerWidth,
  );
  assert.equal(窄屏无横向溢出, true, '窄屏下页面不得出现整页横向溢出');

  // 5. 机构普通只读账号菜单过滤与 150% 有效视口（1366×768 ÷ 1.5）核心入口可达。
  const 只读上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 911, height: 512 },
    locale: 'zh-CN',
  });
  浏览器上下文列表.push(只读上下文);
  const 只读页 = await 只读上下文.newPage();
  await 页面登录(只读页, '13700028002', 'Viewer28Pass1');
  await 只读页.waitForURL('**/tenant');
  const 只读导航 = 只读页.getByRole('navigation', { name: '机构端主导航' });
  await 只读导航.waitFor();
  assert.equal(
    await 只读导航.getByRole('link', { name: '账号管理', exact: true }).count(),
    0,
    '机构普通只读账号不应看到账号管理菜单',
  );
  await 只读导航.getByRole('link', { name: '患者档案', exact: true }).waitFor();
  await 只读页.getByRole('button', { name: '展开侧栏', exact: true }).waitFor();
  await 只读页.getByRole('button', { name: '账号菜单', exact: true }).click();
  for (const 按钮名称 of ['修改密码', '退出登录']) {
    const 控件 = 只读页.getByRole('button', {
      name: 按钮名称,
      exact: true,
    });
    await 控件.waitFor();
    const 框 = await 控件.boundingBox();
    assert.ok(框 && 框.x >= 0 && 框.x + 框.width <= 911 && 框.y + 框.height <= 512, `${按钮名称}入口必须完整可达`);
  }
  assert.equal(
    await 只读页.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
    true,
    '150% 有效视口下页面不得横向溢出',
  );

  console.log(`通过：${测试名称}`);
} finally {
  for (const 上下文 of 浏览器上下文列表) {
    await 上下文.close().catch(() => {});
  }
  for (const 上下文 of 接口上下文列表) {
    await 上下文.dispose().catch(() => {});
  }
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
