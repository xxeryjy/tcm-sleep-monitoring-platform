import { 选择后台选项 } from './admin-controls.mjs';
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
const 测试名称 = 'Ticket 17：异常规则配置页与租户开关';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 运营手机号 = '13700017011';
const 管理员手机号 = '13700017021';
const 普通账号手机号 = '13700017031';
const 初始密码 = '888888';
const 运营新密码 = 'Operator123';
const 管理员新密码 = 'Admin123';
const 普通账号新密码 = 'Viewer123';
const 规则编号列表 = Array.from({ length: 14 }, (_, 索引) => `H${String(索引 + 1).padStart(2, '0')}`);
const 规则名称列表 = [
  '身体不适、感染相关线索',
  '呼吸状态变化',
  '夜间心率明显升高',
  '夜间心率明显降低',
  '夜间翻身异常增多',
  '睡眠时间突然延长',
  '睡眠时间突然减少',
  '疼痛、身体不适相关线索',
  '睡眠连续性下降',
  '作息规律突然改变',
  '持续性身体状态变化',
  '夜间翻身明显减少',
  '夜间节律变化',
  '睡眠结构变化',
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

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

async function 创建机构(request, baseURL, 名称, 联系人手机号) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: '规则',
      contactName: '周主任',
      contactMobile: 联系人手机号,
      status: 'enabled',
      remark: 'Ticket 17 异常规则验证',
      logo: {
        name: 'ticket17-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, `应能创建机构 ${名称}`);
  return (await response.json()).item;
}

async function 登录并改密上下文(浏览器, baseURL, 手机号, 新密码) {
  const context = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(context.request, baseURL, 手机号, 初始密码)).status(), 200);
  assert.equal(
    (await context.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: 初始密码, newPassword: 新密码 },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(context.request, baseURL, 手机号, 新密码)).status(), 200);
  return context;
}

async function 获取规则列表(context, baseURL, 机构编号) {
  return await context.request.get(`${baseURL}/api/tenants/${机构编号}/abnormal-rules`);
}

async function 保存规则(context, baseURL, 机构编号, 规则编号, enabled) {
  return await context.request.patch(
    `${baseURL}/api/tenants/${机构编号}/abnormal-rules/${规则编号}`,
    { data: { enabled } },
  );
}

async function 选择机构并等待规则(页面, 机构编号) {
  const [响应] = await Promise.all([
    页面.waitForResponse((项) => {
      return (
        项.request().method() === 'GET' &&
        new URL(项.url()).pathname === `/api/tenants/${机构编号}/abnormal-rules`
      );
    }),
    选择后台选项(页面.getByLabel('选择机构', { exact: true }), String(机构编号)),
  ]);
  assert.equal(响应.status(), 200);
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket17-'));
const 数据目录 = path.join(临时目录, 'data');
const 数据库文件 = path.join(数据目录, 'tcm.sqlite');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 甲机构 = await 创建机构(超级上下文.request, baseURL, '清和堂异常规则甲中心', '13700017001');
  const 乙机构 = await 创建机构(超级上下文.request, baseURL, '清和堂异常规则乙中心', '13700017002');

  assert.equal(
    (await 超级上下文.request.post(`${baseURL}/api/platform-users`, {
      data: { mobile: 运营手机号, role: 'platform_operator', status: 'enabled' },
    })).status(),
    201,
  );
  assert.equal(
    (await 超级上下文.request.post(`${baseURL}/api/tenants/${甲机构.id}/admins`, {
      data: { mobile: 管理员手机号 },
    })).status(),
    201,
  );
  const 运营上下文 = await 登录并改密上下文(浏览器, baseURL, 运营手机号, 运营新密码);
  const 管理员上下文 = await 登录并改密上下文(浏览器, baseURL, 管理员手机号, 管理员新密码);
  assert.equal(
    (await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
      data: { mobile: 普通账号手机号 },
    })).status(),
    201,
  );
  const 普通上下文 = await 登录并改密上下文(浏览器, baseURL, 普通账号手机号, 普通账号新密码);

  // 1. 只有平台超级管理员可访问，其他角色接口统一 403 且菜单隐藏。
  const 初始规则响应 = await 获取规则列表(超级上下文, baseURL, 甲机构.id);
  assert.equal(初始规则响应.status(), 200, '平台超级管理员应能读取机构异常规则配置');
  for (const [角色, context] of [
    ['平台运营人员', 运营上下文],
    ['机构管理员', 管理员上下文],
    ['机构普通账号', 普通上下文],
  ]) {
    assert.equal(
      (await 获取规则列表(context, baseURL, 甲机构.id)).status(),
      403,
      `${角色}读取异常规则必须被拒绝`,
    );
    assert.equal(
      (await 保存规则(context, baseURL, 甲机构.id, 'H01', false)).status(),
      403,
      `${角色}保存异常规则必须被拒绝`,
    );
  }

  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/tenants', { waitUntil: 'domcontentloaded' });
  await 运营页面.getByRole('heading', { name: '机构管理', exact: true }).waitFor();
  assert.equal(await 运营页面.getByRole('link', { name: '异常规则', exact: true }).count(), 0);
  await 运营页面.goto('/abnormal-rules', { waitUntil: 'domcontentloaded' });
  await 运营页面.waitForURL('**/workbench');

  for (const context of [管理员上下文, 普通上下文]) {
    const 页面 = await context.newPage();
    await 页面.goto('/tenant', { waitUntil: 'domcontentloaded' });
    await 页面.getByRole('link', { name: '患者档案', exact: true }).waitFor();
    assert.equal(await 页面.getByRole('link', { name: '异常规则', exact: true }).count(), 0);
    await 页面.goto('/abnormal-rules', { waitUntil: 'domcontentloaded' });
    await 页面.waitForURL('**/tenant');
    await 页面.close();
  }

  // 2. 首次加载、固定 14 条规则目录与后端字段一致性。
  const 超级页面 = await 超级上下文.newPage();
  await 超级页面.goto('/tenants', { waitUntil: 'domcontentloaded' });
  await 超级页面.getByRole('link', { name: '异常规则', exact: true }).waitFor();
  let 释放首次加载;
  let 标记首次请求;
  const 首次请求开始 = new Promise((resolve) => {
    标记首次请求 = resolve;
  });
  const 首次加载闸门 = new Promise((resolve) => {
    释放首次加载 = resolve;
  });
  let 已拦截首次请求 = false;
  const 规则通配地址 = '**/api/tenants/*/abnormal-rules';
  await 超级页面.route(规则通配地址, async (route) => {
    if (!已拦截首次请求 && route.request().method() === 'GET') {
      已拦截首次请求 = true;
      标记首次请求();
      await 首次加载闸门;
      await route.continue();
      return;
    }
    await route.continue();
  });
  await 超级页面.goto('/abnormal-rules', { waitUntil: 'domcontentloaded' });
  await 超级页面.getByText('正在加载异常规则…', { exact: true }).waitFor();
  await 首次请求开始;
  释放首次加载();
  await 超级页面.getByRole('article').nth(13).waitFor();
  await 超级页面.unroute(规则通配地址);

  const 甲初始 = await 读取JSON(初始规则响应);
  assert.equal(甲初始.items.length, 14, '异常规则目录必须固定为 14 条');
  assert.deepEqual(甲初始.items.map((规则) => 规则.code), 规则编号列表);
  assert.deepEqual(
    甲初始.items.map((规则) => 规则.eventCode),
    Array.from({ length: 14 }, (_, 索引) => String(5101 + 索引)),
    '事件编码必须固定为 5101～5114',
  );
  assert.deepEqual(甲初始.items.map((规则) => 规则.name), 规则名称列表);
  assert.deepEqual(甲初始.summary, { total: 14, enabled: 14, disabled: 0 });
  assert.ok(甲初始.items.every((规则) => 规则.enabled && !规则.configured));
  for (const 规则 of 甲初始.items) {
    for (const 字段 of [
      'logicSummary',
      'dataPrerequisites',
      'triggerCondition',
      'cautions',
    ]) {
      assert.equal(typeof 规则[字段], 'string', `${规则.code} 的 ${字段} 必须为文本`);
      assert.ok(规则[字段].trim(), `${规则.code} 的 ${字段} 不能为空`);
    }
    assert.ok(Array.isArray(规则.metrics) && 规则.metrics.length > 0);
  }
  assert.match(甲初始.items[0].triggerCondition, /5/);
  assert.match(甲初始.items[0].triggerCondition, /2/);
  assert.match(甲初始.items[13].triggerCondition, /8/);
  assert.match(甲初始.items[13].triggerCondition, /12/);
  assert.equal(await 超级页面.getByRole('heading', { name: '异常规则', exact: true }).count(), 1);
  assert.equal(await 超级页面.getByRole('article').count(), 14, '页面必须展示全部 14 条规则');
  assert.equal(await 超级页面.getByText('规则总数 14', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已开启 14', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已关闭 0', { exact: true }).count(), 1);
  for (const 规则 of 甲初始.items) {
    const 卡片 = 超级页面.getByRole('article', { name: `${规则.code} ${规则.name}`, exact: true });
    await 卡片.waitFor();
    await 卡片.getByText(规则.logicSummary, { exact: true }).waitFor();
    await 卡片.getByText(规则.metrics.join('、'), { exact: true }).waitFor();
    await 卡片.getByText(规则.dataPrerequisites, { exact: true }).waitFor();
    await 卡片.getByText(规则.triggerCondition, { exact: true }).waitFor();
    await 卡片.getByText(规则.cautions, { exact: true }).waitFor();
  }
  assert.equal(await 超级页面.getByRole('button', { name: /新增|删除|复制|阈值/ }).count(), 0);
  assert.equal(await 超级页面.getByRole('textbox').count(), 0);
  assert.equal(await 超级页面.getByRole('spinbutton').count(), 0);

  // 3. 未知规则、阈值字段与非布尔值均被拒绝。
  const 未知规则响应 = await 保存规则(超级上下文, baseURL, 甲机构.id, 'H99', false);
  assert.equal(未知规则响应.status(), 404, '未知规则编码必须被拒绝');
  assert.equal((await 读取JSON(未知规则响应)).code, 'ABNORMAL_RULE_NOT_FOUND');
  const 修改阈值响应 = await 超级上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/abnormal-rules/H01`,
    { data: { enabled: false, threshold: 1 } },
  );
  assert.equal(修改阈值响应.status(), 400, '页面和接口不得支持修改阈值');
  assert.equal((await 读取JSON(修改阈值响应)).code, 'VALIDATION_ERROR');
  assert.equal(
    (await 超级上下文.request.patch(
      `${baseURL}/api/tenants/${甲机构.id}/abnormal-rules/H01`,
      { data: { enabled: 'false' } },
    )).status(),
    400,
  );
  assert.equal(
    (await 超级上下文.request.post(
      `${baseURL}/api/tenants/${甲机构.id}/abnormal-rules`,
      { data: { code: 'H15', name: '非法新增' } },
    )).status(),
    404,
    '不得新增异常规则',
  );

  // 4. 未配置默认开启，租户间独立保存，互不影响。
  const 甲关闭H05响应 = await 保存规则(超级上下文, baseURL, 甲机构.id, 'H05', false);
  assert.equal(甲关闭H05响应.status(), 200);
  const 甲关闭H05 = await 读取JSON(甲关闭H05响应);
  assert.equal(甲关闭H05.item.enabled, false);
  assert.equal(甲关闭H05.item.configured, true);
  assert.deepEqual(甲关闭H05.summary, { total: 14, enabled: 13, disabled: 1 });
  const 甲配置后 = await 读取JSON(await 获取规则列表(超级上下文, baseURL, 甲机构.id));
  assert.equal(甲配置后.items.find((规则) => 规则.code === 'H05').enabled, false);
  assert.equal(甲配置后.items.find((规则) => 规则.code === 'H01').enabled, true);
  const 乙初始 = await 读取JSON(await 获取规则列表(超级上下文, baseURL, 乙机构.id));
  assert.ok(乙初始.items.every((规则) => 规则.enabled && !规则.configured));
  assert.equal((await 保存规则(超级上下文, baseURL, 乙机构.id, 'H05', false)).status(), 200);
  assert.equal((await 保存规则(超级上下文, baseURL, 乙机构.id, 'H06', false)).status(), 200);

  // 5. 列表加载失败后可通过页面重试恢复。
  let 乙加载失败一次 = true;
  const 乙规则地址 = `**/api/tenants/${乙机构.id}/abnormal-rules`;
  await 超级页面.route(乙规则地址, async (route) => {
    if (route.request().method() === 'GET' && 乙加载失败一次) {
      乙加载失败一次 = false;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'TEST_RULE_UNAVAILABLE', message: '规则目录暂时不可用' }),
      });
      return;
    }
    await route.continue();
  });
  await 选择后台选项(超级页面.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  await 选择后台选项(超级页面.getByLabel('选择机构', { exact: true }), String(乙机构.id));
  await 超级页面.getByRole('alert').filter({ hasText: '规则目录暂时不可用' }).waitFor();
  await 超级页面.getByRole('button', { name: '重新加载规则', exact: true }).click();
  await 超级页面.getByRole('article').nth(13).waitFor();
  await 超级页面.unroute(乙规则地址);
  assert.equal(await 超级页面.getByText('已开启 12', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已关闭 2', { exact: true }).count(), 1);

  // 6. 保存期间只禁用当前行；失败时回滚开关和统计。
  let 标记H10保存开始;
  let 释放H10失败;
  const H10保存开始 = new Promise((resolve) => {
    标记H10保存开始 = resolve;
  });
  const H10失败闸门 = new Promise((resolve) => {
    释放H10失败 = resolve;
  });
  await 超级页面.route(
    `**/api/tenants/${乙机构.id}/abnormal-rules/H10`,
    async (route) => {
      if (route.request().method() === 'PATCH') {
        标记H10保存开始();
        await H10失败闸门;
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ code: 'TEST_SAVE_FAILED', message: '模拟保存失败' }),
        });
        return;
      }
      await route.continue();
    },
  );
  const H10卡片 = 超级页面.getByRole('article', { name: 'H10 作息规律突然改变', exact: true });
  const H10开关 = H10卡片.getByRole('switch');
  const H09开关 = 超级页面
    .getByRole('article', { name: 'H09 睡眠连续性下降', exact: true })
    .getByRole('switch');
  assert.equal(await H10开关.getAttribute('aria-checked'), 'true');
  await H10开关.click();
  await H10保存开始;
  await H10卡片.getByText('保存中…', { exact: true }).waitFor();
  assert.equal(await H10开关.isDisabled(), true, '保存期间必须禁用当前行开关');
  assert.equal(await H09开关.isDisabled(), false, '保存期间不得禁用其他行开关');
  释放H10失败();
  await 超级页面
    .getByRole('alert')
    .filter({ hasText: '规则保存失败，已恢复原状态' })
    .waitFor();
  assert.equal(await H10开关.getAttribute('aria-checked'), 'true', '保存失败后开关必须回滚');
  assert.equal(await H10开关.isDisabled(), false);
  await H10卡片.getByText('已开启', { exact: true }).waitFor();
  assert.equal(await 超级页面.getByText('已开启 12', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已关闭 2', { exact: true }).count(), 1);
  await 超级页面.unroute(`**/api/tenants/${乙机构.id}/abnormal-rules/H10`);

  // 7. 保存成功后开关与统计一致，刷新后仍保持。
  const H07卡片 = 超级页面.getByRole('article', { name: 'H07 睡眠时间突然减少', exact: true });
  const H07开关 = H07卡片.getByRole('switch');
  const [保存H07响应] = await Promise.all([
    超级页面.waitForResponse((项) => {
      return (
        项.request().method() === 'PATCH' &&
        new URL(项.url()).pathname === `/api/tenants/${乙机构.id}/abnormal-rules/H07`
      );
    }),
    H07开关.click(),
  ]);
  assert.equal(保存H07响应.status(), 200);
  await H07卡片.getByText('已关闭', { exact: true }).waitFor();
  await 超级页面.getByText('H07 规则已关闭', { exact: true }).waitFor();
  assert.equal(await H07开关.getAttribute('aria-checked'), 'false');
  assert.equal(await 超级页面.getByText('已开启 11', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已关闭 3', { exact: true }).count(), 1);

  await 超级页面.reload({ waitUntil: 'domcontentloaded' });
  await 超级页面.getByRole('article').nth(13).waitFor();
  await 选择后台选项(超级页面.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  await 选择机构并等待规则(超级页面, 乙机构.id);
  const H07刷新后开关 = 超级页面
    .getByRole('article', { name: 'H07 睡眠时间突然减少', exact: true })
    .getByRole('switch');
  assert.equal(await H07刷新后开关.getAttribute('aria-checked'), 'false', '刷新后开关状态必须保持');
  assert.equal(await 超级页面.getByText('已开启 11', { exact: true }).count(), 1);
  const 甲隔离检查 = await 读取JSON(await 获取规则列表(超级上下文, baseURL, 甲机构.id));
  assert.equal(甲隔离检查.items.find((规则) => 规则.code === 'H07').enabled, true);
  assert.deepEqual(甲隔离检查.summary, { total: 14, enabled: 13, disabled: 1 });

  // 8. 关闭规则不删除历史事件、阅读状态或备注；全部关闭仍展示 14 条。
  const 留存数据库 = new DatabaseSync(数据库文件);
  try {
    留存数据库.exec(`
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        device_id INTEGER,
        device_mac TEXT NOT NULL,
        rule_code TEXT NOT NULL,
        event_code TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        hit_status TEXT NOT NULL CHECK (hit_status IN ('HIT')),
        eval_date TEXT NOT NULL,
        source_report_id INTEGER,
        occur_time TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
        idempotency_key TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
        UNIQUE (tenant_id, idempotency_key),
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
      CREATE TABLE IF NOT EXISTS reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        metric TEXT NOT NULL DEFAULT '',
        event_id INTEGER,
        reader_user_id INTEGER,
        reader_account TEXT,
        reader_name TEXT,
        read_at TEXT,
        created_at TEXT,
        updated_at TEXT,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
    `);
    const 时间 = new Date().toISOString();
    留存数据库.prepare(`
      INSERT INTO abnormal_events (
        tenant_id, patient_id, tenant_device_id, device_id, device_mac,
        rule_code, event_code, rule_name, hit_status, eval_date,
        source_report_id, occur_time, is_read, idempotency_key,
        evidence_json, detail, created_at, updated_at, deleted
      ) VALUES (?, NULL, NULL, NULL, ?, 'H01', '5101', '身体不适、感染相关线索', 'HIT', ?, NULL, ?, 0, ?, '{}', ?, ?, ?, 0)
    `).run(
      乙机构.id,
      'HISTORY00001',
      时间.slice(0, 10),
      时间,
      'TICKET17:HISTORY:H01',
      '关闭规则前历史异常事件',
      时间,
      时间,
    );
    留存数据库.prepare(
      'INSERT INTO reading_records (tenant_id, metric) VALUES (?, ?)',
    ).run(乙机构.id, '关闭规则前阅读状态');
    留存数据库.prepare(`
      INSERT INTO patient_remarks (tenant_id, patient_id, content, created_at, updated_at)
      VALUES (?, NULL, ?, ?, ?)
    `).run(乙机构.id, '关闭规则前历史备注', 时间, 时间);
  } finally {
    留存数据库.close();
  }

  let 乙当前 = await 读取JSON(await 获取规则列表(超级上下文, baseURL, 乙机构.id));
  for (const 规则 of 乙当前.items.filter((项) => 项.enabled)) {
    assert.equal((await 保存规则(超级上下文, baseURL, 乙机构.id, 规则.code, false)).status(), 200);
  }
  乙当前 = await 读取JSON(await 获取规则列表(超级上下文, baseURL, 乙机构.id));
  assert.deepEqual(乙当前.summary, { total: 14, enabled: 0, disabled: 14 });
  assert.equal(乙当前.items.length, 14);
  assert.ok(乙当前.items.every((规则) => !规则.enabled && 规则.configured));

  await 超级页面.reload({ waitUntil: 'domcontentloaded' });
  await 超级页面.getByRole('article').nth(13).waitFor();
  await 选择后台选项(超级页面.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  await 选择机构并等待规则(超级页面, 乙机构.id);
  assert.equal(await 超级页面.getByRole('article').count(), 14, '全部关闭时仍应展示 14 条规则');
  assert.equal(
    await 超级页面.getByRole('switch').evaluateAll((开关列表) => {
      return 开关列表.every((开关) => 开关.getAttribute('aria-checked') === 'false');
    }),
    true,
    '全部规则关闭时所有开关都应关闭',
  );
  assert.equal(await 超级页面.getByText('已开启 0', { exact: true }).count(), 1);
  assert.equal(await 超级页面.getByText('已关闭 14', { exact: true }).count(), 1);

  const 核对数据库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    const 异常事件数 = Number(
      核对数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE tenant_id = ?').get(乙机构.id).count,
    );
    const 阅读记录数 = Number(
      核对数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE tenant_id = ?').get(乙机构.id).count,
    );
    const 历史备注数 = Number(
      核对数据库
        .prepare('SELECT COUNT(*) AS count FROM patient_remarks WHERE tenant_id = ? AND content = ?')
        .get(乙机构.id, '关闭规则前历史备注').count,
    );
    assert.equal(异常事件数, 1, '关闭规则不得删除历史异常事件');
    assert.equal(阅读记录数, 1, '关闭规则不得删除历史阅读状态');
    assert.equal(历史备注数, 1, '关闭规则不得删除历史备注');
    const 乙配置行数 = Number(
      核对数据库
        .prepare('SELECT COUNT(*) AS count FROM tenant_abnormal_rule_configs WHERE tenant_id = ?')
        .get(乙机构.id).count,
    );
    const 乙关闭行数 = Number(
      核对数据库
        .prepare(
          'SELECT COUNT(*) AS count FROM tenant_abnormal_rule_configs WHERE tenant_id = ? AND enabled = 0',
        )
        .get(乙机构.id).count,
    );
    assert.equal(乙配置行数, 14);
    assert.equal(乙关闭行数, 14);
    const 甲配置 = 核对数据库
      .prepare(
        'SELECT rule_code, enabled FROM tenant_abnormal_rule_configs WHERE tenant_id = ? ORDER BY rule_code',
      )
      .all(甲机构.id)
      .map((项) => ({ ruleCode: 项.rule_code, enabled: Boolean(项.enabled) }));
    assert.deepEqual(甲配置, [{ ruleCode: 'H05', enabled: false }]);
  } finally {
    核对数据库.close();
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
