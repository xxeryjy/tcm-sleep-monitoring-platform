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
const 测试名称 = 'Ticket 15：平台预设标签管理与新机构默认标签';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 运营手机号 = '13700015011';
const 甲管理员手机号 = '13700015021';
const 默认标签 = [
  { name: '健康', color: 'green', sortOrder: 1, enabled: true },
  { name: '失眠', color: 'red', sortOrder: 2, enabled: true },
  { name: '夜间易醒', color: 'red', sortOrder: 3, enabled: true },
  { name: '呼吸异常', color: 'red', sortOrder: 4, enabled: true },
  { name: '随访中', color: 'red', sortOrder: 5, enabled: true },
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

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

async function 接口登录(request, baseURL, 账号, 密码) {
  return await request.post(`${baseURL}/api/auth/login`, {
    data: { username: 账号, password: 密码 },
  });
}

async function 创建机构(request, baseURL, 名称, 简称, 联系人手机号) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: 简称,
      contactName: '周主任',
      contactMobile: 联系人手机号,
      status: 'enabled',
      remark: 'Ticket 15 预设标签验证',
      logo: {
        name: `${简称}.png`,
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, `应能创建机构 ${名称}`);
  return (await response.json()).item;
}

function 标签核心字段(标签) {
  return {
    name: 标签.name,
    color: 标签.color,
    sortOrder: 标签.sortOrder,
    enabled: 标签.enabled,
  };
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket15-'));
const 数据目录 = path.join(临时目录, 'data');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  // 1. 平台默认模板必须包含已确认的 5 个标签。
  const 模板探针 = await 超级管理员上下文.request.get(
    `${baseURL}/api/platform/preset-tags/template`,
  );
  assert.equal(模板探针.status(), 200, '平台超级管理员应能读取默认标签模板');
  const 初始模板 = (await 读取JSON(模板探针)).items;
  assert.deepEqual(初始模板.map(标签核心字段), 默认标签, '默认模板应严格匹配已确认的名称、颜色、顺序和启停状态');

  const 运营创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 运营手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(运营创建响应.status(), 201);
  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, '888888')).status(), 200);
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Operator123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, 'Operator123')).status(), 200);

  // 2. 新机构开户按当前模板快照初始化 5 个标签。
  const 甲机构 = await 创建机构(
    超级管理员上下文.request,
    baseURL,
    '清和堂预设标签甲中心',
    '清甲',
    '13700015001',
  );
  const 甲初始响应 = await 运营上下文.request.get(
    `${baseURL}/api/tenants/${甲机构.id}/preset-tags`,
  );
  assert.equal(甲初始响应.status(), 200, '平台运营人员应能查看机构预设标签');
  const 甲初始标签 = (await 读取JSON(甲初始响应)).items;
  assert.deepEqual(甲初始标签.map(标签核心字段), 默认标签, '新机构应按开户时模板初始化 5 个标签');

  // 机构管理员属于普通机构角色，不能访问平台标签管理。
  const 甲管理员创建 = await 超级管理员上下文.request.post(
    `${baseURL}/api/tenants/${甲机构.id}/admins`,
    { data: { mobile: 甲管理员手机号 } },
  );
  assert.equal(甲管理员创建.status(), 201);
  const 甲管理员上下文 = await 浏览器.newContext({ baseURL });
  assert.equal((await 接口登录(甲管理员上下文.request, baseURL, 甲管理员手机号, '888888')).status(), 200);
  assert.equal(
    (await 甲管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(甲管理员上下文.request, baseURL, 甲管理员手机号, 'Admin123')).status(), 200);
  assert.equal(
    (await 甲管理员上下文.request.get(`${baseURL}/api/platform/preset-tags/template`)).status(),
    403,
    '机构管理员不能访问平台标签模板',
  );

  // 3. 唯一性、颜色校验、排序颜色和启停。
  const 重复请求 = await 运营上下文.request.post(
    `${baseURL}/api/tenants/${甲机构.id}/preset-tags`,
    { data: { name: '失眠', color: 'red', sortOrder: 6, enabled: true } },
  );
  assert.equal(重复请求.status(), 409, '同一机构内预设标签名称不能重复');
  assert.equal((await 读取JSON(重复请求)).code, 'PRESET_TAG_NAME_DUPLICATE');

  const 非法颜色响应 = await 运营上下文.request.post(
    `${baseURL}/api/tenants/${甲机构.id}/preset-tags`,
    { data: { name: '非法颜色', color: 'blue', sortOrder: 6, enabled: true } },
  );
  assert.equal(非法颜色响应.status(), 400, '色系只允许 green 或 red');
  assert.equal((await 读取JSON(非法颜色响应)).code, 'VALIDATION_ERROR');

  const 新增机构标签响应 = await 运营上下文.request.post(
    `${baseURL}/api/tenants/${甲机构.id}/preset-tags`,
    { data: { name: '呼吸暂停风险', color: 'red', sortOrder: 6, enabled: true } },
  );
  assert.equal(新增机构标签响应.status(), 201, '平台运营人员应能新增机构标签');
  const 新增机构标签 = (await 读取JSON(新增机构标签响应)).item;

  const 更新机构标签响应 = await 运营上下文.request.patch(
    `${baseURL}/api/tenants/${甲机构.id}/preset-tags/${新增机构标签.id}`,
    { data: { name: '睡眠呼吸风险', color: 'green', sortOrder: 0, enabled: false } },
  );
  assert.equal(更新机构标签响应.status(), 200);
  const 更新机构标签 = (await 读取JSON(更新机构标签响应)).item;
  assert.equal(更新机构标签.name, '睡眠呼吸风险');
  assert.equal(更新机构标签.color, 'green');
  assert.equal(更新机构标签.sortOrder, 0);
  assert.equal(更新机构标签.enabled, false);
  const 甲更新后 = await 读取JSON(
    await 运营上下文.request.get(`${baseURL}/api/tenants/${甲机构.id}/preset-tags`),
  );
  assert.equal(甲更新后.items[0].id, 新增机构标签.id, '排序更新后标签应按新顺序排第一');
  assert.equal(甲更新后.items[0].enabled, false, '停用状态应持久保存');

  // 4. 不同机构可使用相同自定义名称；模板变更不回写已有机构。
  const 乙机构 = await 创建机构(
    超级管理员上下文.request,
    baseURL,
    '清和堂预设标签乙中心',
    '清乙',
    '13700015002',
  );
  const 乙同名响应 = await 运营上下文.request.post(
    `${baseURL}/api/tenants/${乙机构.id}/preset-tags`,
    { data: { name: '呼吸暂停风险', color: 'red', sortOrder: 6, enabled: true } },
  );
  assert.equal(乙同名响应.status(), 201, '不同机构可以各自拥有同名预设标签');

  const 健康模板 = 初始模板.find((标签) => 标签.name === '健康');
  const 随访模板 = 初始模板.find((标签) => 标签.name === '随访中');
  const 模板健康更新 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/platform/preset-tags/template/${健康模板.id}`,
    { data: { color: 'red', enabled: false } },
  );
  assert.equal(模板健康更新.status(), 200, '超级管理员应能维护平台默认模板');
  const 模板随访更新 = await 运营上下文.request.patch(
    `${baseURL}/api/platform/preset-tags/template/${随访模板.id}`,
    { data: { sortOrder: 9, enabled: false } },
  );
  assert.equal(模板随访更新.status(), 200, '平台运营人员应能维护平台默认模板');

  const 甲模板变更后 = await 读取JSON(
    await 运营上下文.request.get(`${baseURL}/api/tenants/${甲机构.id}/preset-tags`),
  );
  assert.equal(
    甲模板变更后.items.find((标签) => 标签.name === '健康')?.color,
    'green',
    '模板变更不得覆盖已有机构标签',
  );
  assert.equal(
    甲模板变更后.items.find((标签) => 标签.name === '健康')?.enabled,
    true,
    '模板停用不得同步停用已有机构标签',
  );

  const 丙机构 = await 创建机构(
    超级管理员上下文.request,
    baseURL,
    '清和堂预设标签丙中心',
    '清丙',
    '13700015003',
  );
  const 丙标签 = await 读取JSON(
    await 运营上下文.request.get(`${baseURL}/api/tenants/${丙机构.id}/preset-tags`),
  );
  assert.equal(丙标签.items.length, 5, '新机构开户仍应初始化 5 个默认标签');
  assert.equal(丙标签.items.find((标签) => 标签.name === '健康')?.color, 'red');
  assert.equal(丙标签.items.find((标签) => 标签.name === '健康')?.enabled, false);
  assert.equal(丙标签.items.find((标签) => 标签.name === '随访中')?.sortOrder, 9);
  assert.equal(丙标签.items.find((标签) => 标签.name === '随访中')?.enabled, false);

  const 模板新增响应 = await 运营上下文.request.post(
    `${baseURL}/api/platform/preset-tags/template`,
    { data: { name: '复诊提醒', color: 'green', sortOrder: 6, enabled: true } },
  );
  assert.equal(模板新增响应.status(), 201, '平台运营人员应能新增默认模板标签');
  const 模板重复响应 = await 运营上下文.request.post(
    `${baseURL}/api/platform/preset-tags/template`,
    { data: { name: '复诊提醒', color: 'green', sortOrder: 7, enabled: true } },
  );
  assert.equal(模板重复响应.status(), 409, '平台默认模板名称也必须唯一');

  // 5. 运营人员权限边界保持不变。
  assert.equal(
    (await 运营上下文.request.patch(`${baseURL}/api/tenants/${甲机构.id}/status`, {
      data: { status: 'disabled' },
    })).status(),
    403,
    '运营人员仍不能启停机构',
  );
  const 运营账号列表响应 = await 运营上下文.request.get(`${baseURL}/api/platform-users`);
  assert.equal(运营账号列表响应.status(), 200, '运营人员只读查看平台账号');
  const 运营账号列表 = await 运营账号列表响应.json();
  assert.ok(Array.isArray(运营账号列表.items), '运营人员读取平台账号列表应返回 items');
  assert.equal(
    (await 运营上下文.request.post(`${baseURL}/api/platform-users`, {
      data: { mobile: '13700015099', role: 'platform_operator', status: 'enabled' },
    })).status(),
    403,
    '运营人员不能新增平台账号',
  );

  // 6. 平台页面参考真实路径：查看模板、按机构查看、新增并编辑标签。
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/preset-tags', { waitUntil: 'domcontentloaded' });
  await 运营页面.getByRole('heading', { name: '预设标签', exact: true }).waitFor();
  await 运营页面.getByRole('link', { name: '预设标签', exact: true }).waitFor();
  assert.equal(await 运营页面.getByRole('link', { name: '平台账号', exact: true }).count(), 1);
  assert.equal(await 运营页面.getByRole('link', { name: '操作审计', exact: true }).count(), 0);
  assert.equal(await 运营页面.getByRole('link', { name: /异常规则/ }).count(), 0);
  const 模板表格 = 运营页面.getByRole('table', { name: '平台默认标签模板', exact: true });
  for (const 标签 of 默认标签) {
    await 模板表格.getByRole('row', { name: new RegExp(标签.name) }).waitFor();
  }
  const 标签页地址 = 运营页面.url();
  const 新增机构标签按钮 = 运营页面.getByRole('button', { name: '新增机构标签', exact: true });
  await 新增机构标签按钮.waitFor();
  assert.equal(await 新增机构标签按钮.isDisabled(), true, '未选机构时仍显示新增机构标签入口');
  const 标签写入请求 = [];
  运营页面.on('request', (请求) => {
    if (请求.method() === 'POST' && new URL(请求.url()).pathname.includes('preset-tag')) 标签写入请求.push(请求);
  });
  await 运营页面.getByRole('button', { name: '新增模板标签', exact: true }).click();
  const 模板弹窗 = 运营页面.getByRole('dialog', { name: '新增模板标签', exact: true });
  await 模板弹窗.getByLabel('标签名称', { exact: true }).fill('取消后不保存');
  await 模板弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 模板弹窗.waitFor({ state: 'hidden' });
  assert.equal(标签写入请求.length, 0, '取消新建模板不提交请求');
  assert.equal(运营页面.url(), 标签页地址, '新建标签不跳页');
  await 选择后台选项(运营页面.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  const 机构标签表格 = 运营页面.getByRole('table', { name: '机构预设标签', exact: true });
  await 机构标签表格.getByRole('row', { name: /睡眠呼吸风险/ }).waitFor();
  assert.match(
    await 机构标签表格.locator('tbody tr').first().innerText(),
    /睡眠呼吸风险/,
    '页面机构标签应按排序字段展示',
  );

  const 原视口 = 运营页面.viewportSize();
  for (const 宽度 of [1440, 1024, 390]) {
    await 运营页面.setViewportSize({ width: 宽度, height: 原视口.height });
    await 新增机构标签按钮.click({ trial: true });
    assert.equal(await 新增机构标签按钮.evaluate((按钮) => {
      const 位置 = 按钮.getBoundingClientRect();
      const 卡片 = 按钮.closest('.preset-tag-panel').getBoundingClientRect();
      return 位置.left >= Math.max(0, 卡片.left) && 位置.right <= Math.min(按钮.ownerDocument.defaultView.innerWidth, 卡片.right);
    }), true, `${宽度}px 下新增机构标签按钮不得被裁切`);
  }
  await 运营页面.setViewportSize(原视口);
  await 新增机构标签按钮.click();
  await 运营页面.getByRole('dialog', { name: '新增机构标签', exact: true }).waitFor();
  const 标签表单 = 运营页面.getByLabel('标签编辑表单', { exact: true });
  await 标签表单.getByLabel('标签名称', { exact: true }).fill('页面新增标签');
  await 选择后台选项(标签表单.getByLabel('色系', { exact: true }), 'red');
  await 标签表单.getByLabel('排序', { exact: true }).fill('7');
  await 选择后台选项(标签表单.getByLabel('状态', { exact: true }), 'enabled');
  const [新增页面响应] = await Promise.all([
    运营页面.waitForResponse((项) => {
      return (
        项.request().method() === 'POST' &&
        new URL(项.url()).pathname === `/api/tenants/${甲机构.id}/preset-tags`
      );
    }),
    标签表单.getByRole('button', { name: '保存标签', exact: true }).click(),
  ]);
  assert.equal(新增页面响应.status(), 201);
  const 页面新增标签编号 = (await 新增页面响应.json()).item.id;
  await 运营页面.getByText('标签已保存', { exact: true }).waitFor();
  const 页面新增行 = 机构标签表格.getByRole('row', { name: /页面新增标签/ });
  await 页面新增行.getByText('红色', { exact: true }).waitFor();
  await 页面新增行.getByRole('button', { name: '编辑', exact: true }).click();
  await 标签表单.getByLabel('标签名称', { exact: true }).fill('页面编辑标签');
  await 选择后台选项(标签表单.getByLabel('色系', { exact: true }), 'green');
  await 标签表单.getByLabel('排序', { exact: true }).fill('8');
  await 选择后台选项(标签表单.getByLabel('状态', { exact: true }), 'disabled');
  const [编辑页面响应] = await Promise.all([
    运营页面.waitForResponse((项) => {
      return (
        项.request().method() === 'PATCH' &&
        new URL(项.url()).pathname ===
          `/api/tenants/${甲机构.id}/preset-tags/${页面新增标签编号}`
      );
    }),
    标签表单.getByRole('button', { name: '保存标签', exact: true }).click(),
  ]);
  assert.equal(编辑页面响应.status(), 200);
  const 页面编辑行 = 机构标签表格.getByRole('row', { name: /页面编辑标签/ });
  await 页面编辑行.getByText('绿色', { exact: true }).waitFor();
  await 页面编辑行.getByText('停用', { exact: true }).waitFor();

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
