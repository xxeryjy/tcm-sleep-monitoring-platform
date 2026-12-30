import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 33：重做平台工作台与机构管理';
const 浏览器候选 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 运营手机号 = '13800033001';
const 运营新密码 = 'Ticket33Operator1';
const 长机构名 = '超长机构名称用于验证平台机构列表与详情布局在常见分辨率下不截断也不溢出中医馆'.slice(0, 30);
const 长简称 = '长名称验证机构';
const 管理员手机号 = '13700033011';
const 机构资料 = {
  fullName: 长机构名,
  shortName: 长简称,
  contactName: '沈院长',
  contactMobile: '13700033031',
  remark: '',
};

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), '缺少应用入口');
assert.ok(existsSync(前端产物), '缺少前端构建产物，请先执行 npm run build');

function 查找浏览器路径() {
  const 路径 = 浏览器候选.find((候选) => existsSync(候选));
  assert.ok(路径, '未找到可用的系统 Chrome 或 Edge');
  return 路径;
}

async function 获取空闲端口() {
  return await new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const 地址 = server.address();
      const 端口 = typeof 地址 === 'object' && 地址 ? 地址.port : 0;
      server.close((错误) => (错误 ? reject(错误) : resolve(端口)));
    });
  });
}

function 启动服务(端口, 数据目录, 绑定文件) {
  const 子进程 = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(端口),
      DATA_DIR: 数据目录,
      TCM_EXTERNAL_BINDING_SOURCE: 绑定文件,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let 输出 = '';
  子进程.stdout.on('data', (块) => { 输出 += 块.toString(); });
  子进程.stderr.on('data', (块) => { 输出 += 块.toString(); });
  return { 子进程, 读取输出: () => 输出 };
}

async function 等待服务(baseURL, 服务) {
  const 截止 = Date.now() + 15_000;
  while (Date.now() < 截止) {
    if (服务.子进程.exitCode !== null) assert.fail(`服务启动失败：\n${服务.读取输出()}`);
    try { if ((await fetch(`${baseURL}/api/health`)).ok) return; } catch { /* 等待服务 */ }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.fail('服务未在 15 秒内启动');
}

async function 停止服务(服务) {
  if (!服务 || 服务.子进程.exitCode !== null) return;
  const 退出 = new Promise((resolve) => 服务.子进程.once('exit', resolve));
  服务.子进程.kill('SIGTERM');
  await Promise.race([退出, new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (服务.子进程.exitCode === null) 服务.子进程.kill('SIGKILL');
}

function 测试Logo() {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
}

async function JSON内容(响应) {
  try { return await 响应.json(); } catch { return {}; }
}

async function 接口登录(请求, baseURL, 账号, 密码) {
  return await 请求.post(`${baseURL}/api/auth/login`, { data: { username: 账号, password: 密码 } });
}

async function 断言无横向溢出(页面, 容器选择器, 表格选择器, 说明) {
  const 结果 = await 页面.evaluate(([容器, 表格]) => {
    const 文档 = globalThis.document;
    const 容器节点 = 文档.querySelector(容器);
    const 表格节点 = 文档.querySelector(表格);
    const 操作框 = 文档.querySelector(`${表格} tbody tr td:last-child`)?.getBoundingClientRect();
    const 容器框 = 容器节点?.getBoundingClientRect();
    return {
      文档宽: 文档.documentElement.scrollWidth,
      视口宽: 文档.documentElement.clientWidth,
      容器宽: 容器节点?.clientWidth ?? 0,
      容器滚动宽: 容器节点?.scrollWidth ?? 0,
      表格宽: 表格节点?.getBoundingClientRect().width ?? 0,
      操作右: 操作框?.right ?? 0,
      容器右: 容器框?.right ?? 0,
    };
  }, [容器选择器, 表格选择器]);
  assert.ok(结果.容器宽 > 0 && 结果.表格宽 > 0, `${说明}：目标表格不可见`);
  assert.ok(结果.文档宽 <= 结果.视口宽 + 1, `${说明}：页面出现横向滚动`);
  assert.ok(结果.容器滚动宽 <= 结果.容器宽 + 1, `${说明}：表格容器横向溢出`);
  assert.ok(结果.操作右 <= 结果.容器右 + 1, `${说明}：右侧操作列被截断`);
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-33-'));
const 绑定文件 = path.join(临时目录, 'bindings.json');
let 服务;
let 浏览器;
const 额外页面 = [];
try {
  await writeFile(绑定文件, JSON.stringify({ schemaVersion: 1, devices: [] }, null, 2), 'utf8');
  const 端口 = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${端口}`;
  服务 = 启动服务(端口, 临时目录, 绑定文件);
  await 等待服务(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 }, locale: 'zh-CN' });
  assert.equal((await 接口登录(超级上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 超级页面 = await 超级上下文.newPage();
  额外页面.push(超级页面);

  const 失败上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(失败上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 失败页 = await 失败上下文.newPage();
  额外页面.push(失败页);
  await 失败页.route('**/api/platform/workbench/overview', (路由) => 路由.fulfill({
    status: 500,
    contentType: 'application/json',
    body: JSON.stringify({ message: '模拟工作台失败' }),
  }));
  await 失败页.goto('/workbench');
  await 失败页.getByRole('alert').filter({ hasText: '平台工作台加载失败' }).waitFor();
  await 失败页.getByRole('button', { name: '重新加载', exact: true }).waitFor();
  await 失败页.unroute('**/api/platform/workbench/overview');
  await 失败页.getByRole('button', { name: '重新加载', exact: true }).click();
  await 失败页.getByRole('region', { name: '平台工作台运营概览', exact: true }).waitFor();
  await 失败页.getByText('暂无机构', { exact: true }).waitFor();

  await 超级页面.goto('/workbench');
  await 超级页面.getByRole('heading', { level: 1, name: '平台工作台', exact: true }).waitFor();
  const 工作台概览 = 超级页面.getByRole('region', { name: '平台工作台运营概览', exact: true });
  await 工作台概览.waitFor();
  await 工作台概览.getByText('零机构', { exact: true }).waitFor();
  await 工作台概览.getByText('零设备', { exact: true }).waitFor();
  await 超级页面.getByText('在线率：—', { exact: true }).waitFor();
  await 超级页面.getByText('暂无机构', { exact: true }).waitFor();
  await 超级页面.getByText('近 7 日暂无异常', { exact: true }).waitFor();

  await 超级页面.goto('/tenants');
  await 超级页面.getByRole('heading', { level: 1, name: '机构管理', exact: true }).waitFor();
  await 超级页面.getByRole('button', { name: '新建机构', exact: true }).first().click();
  const 新建机构弹窗 = 超级页面.getByRole('dialog', { name: '新建机构', exact: true });
  await 新建机构弹窗.waitFor();
  const 创建预览 = 超级页面.getByRole('region', { name: '机构品牌预览', exact: true });
  await 创建预览.waitFor();
  await 超级页面.getByRole('button', { name: '创建机构', exact: true }).click();
  await 超级页面.getByRole('alert').filter({ hasText: '请检查表单中的必填项和格式' }).waitFor();
  await 新建机构弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 新建机构弹窗.waitFor({ state: 'hidden' });
  await 超级页面.waitForURL('**/tenants');
  await 超级页面.getByRole('button', { name: '新建机构', exact: true }).first().click();
  await 超级页面.getByLabel('机构全称').fill(长机构名);
  await 超级页面.getByLabel('机构简称').fill(长简称);
  await 超级页面.getByLabel('机构 Logo').setInputFiles({
    name: 'ticket33.png', mimeType: 'image/png', buffer: 测试Logo(),
  });
  await 超级页面.getByLabel('联系人姓名').fill(机构资料.contactName);
  await 超级页面.getByLabel('联系人手机号').fill(机构资料.contactMobile);
  await 创建预览.getByText(长机构名, { exact: true }).waitFor();
  await 创建预览.getByText(长简称, { exact: true }).waitFor();
  await 创建预览.getByText(机构资料.contactName, { exact: true }).waitFor();
  await 超级页面.getByRole('button', { name: '创建机构', exact: true }).click();
  await 超级页面.getByText('机构创建成功', { exact: true }).waitFor();
  await 超级页面.getByRole('heading', { level: 1, name: '机构管理', exact: true }).waitFor();

  const 机构概览 = 超级页面.getByRole('region', { name: '机构运营概览', exact: true });
  await 机构概览.waitFor();
  await 机构概览.getByText('机构总数 1', { exact: true }).waitFor();
  const 机构表格 = 超级页面.getByRole('table', { name: '机构列表', exact: true });
  const 长机构行 = 机构表格.getByRole('row', { name: new RegExp(长简称) });
  await 长机构行.waitFor();
  await 断言无横向溢出(超级页面, '.tenant-directory-wrap', '.tenant-directory-table', '1366 机构列表');
  const 长机构链接 = 长机构行.getByRole('button', { name: '查看资料', exact: true });
  const 长机构列表 = await JSON内容(await 超级上下文.request.get(`${baseURL}/api/tenants`));
  const 长机构编号 = 长机构列表.items.find((机构) => 机构.fullName === 长机构名).id;

  const 第二机构响应 = await 超级上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: '运营试点中医馆', shortName: '运营试点', contactName: '周院长',
      contactMobile: '13700033032', status: 'enabled', remark: '平台运营维护机构',
      logo: { name: 'operator.png', mimeType: 'image/png', buffer: 测试Logo() },
    },
  });
  assert.equal(第二机构响应.status(), 201);
  const 第二机构 = (await JSON内容(第二机构响应)).item;
  const 运营创建 = await 超级上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 运营手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(运营创建.status(), 201);
  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, '888888')).status(), 200);
  assert.equal((await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 运营新密码 },
  })).status(), 200);
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, 运营新密码)).status(), 200);
  const 运营页面 = await 运营上下文.newPage();
  额外页面.push(运营页面);

  await 超级页面.goto('/tenants');
  await 机构概览.getByText('机构总数 2', { exact: true }).waitFor();
  await 机构概览.getByText('启用 2', { exact: true }).waitFor();

  await 超级页面.goto('/workbench');
  const 有数据概览 = 超级页面.getByRole('region', { name: '平台工作台运营概览', exact: true });
  await 有数据概览.getByText('2 家机构', { exact: true }).waitFor();
  await 有数据概览.getByText('零设备', { exact: true }).waitFor();
  const Top10 = 超级页面.getByRole('table', { name: 'Top 10 机构概览', exact: true });
  await Top10.waitFor();
  assert.equal(await Top10.locator('tbody tr').count(), 2);
  assert.equal(await 超级页面.getByRole('list', { name: '全平台异常趋势柱状图' }).locator('li').count(), 7);

  await writeFile(绑定文件, '{ invalid json', 'utf8');
  await 超级页面.reload({ waitUntil: 'domcontentloaded' });
  await 超级页面.getByRole('alert').filter({ hasText: /外部设备/ }).waitFor();
  await 超级页面.getByText('在线率：—', { exact: true }).waitFor();
  await 有数据概览.getByText('外部数据降级', { exact: true }).waitFor();
  await writeFile(绑定文件, JSON.stringify({ schemaVersion: 1, devices: [] }, null, 2), 'utf8');

  await 超级页面.goto('/tenants');
  await 长机构链接.click();
  const 资料弹窗 = 超级页面.getByRole('dialog', { name: '机构资料', exact: true });
  await 资料弹窗.waitFor();
  await 超级页面.waitForURL('**/tenants');
  const 详情概览 = 超级页面.getByRole('region', { name: '机构详情概览', exact: true });
  await 详情概览.waitFor();
  await 详情概览.getByText(长机构名, { exact: true }).waitFor();
  await 资料弹窗.getByAltText(`${长简称} Logo`).waitFor();
  await 超级页面.getByText('暂无备注', { exact: true }).waitFor();
  await 超级页面.getByRole('button', { name: '停用机构', exact: true }).click();
  let 状态确认 = 超级页面.getByRole('dialog', { name: '确认停用机构', exact: true });
  await 状态确认.waitFor();
  await 状态确认.getByRole('button', { name: '取消', exact: true }).click();
  await 超级页面.getByText('启用', { exact: true }).first().waitFor();
  await 超级页面.getByRole('button', { name: '停用机构', exact: true }).click();
  状态确认 = 超级页面.getByRole('dialog', { name: '确认停用机构', exact: true });
  await 状态确认.getByRole('button', { name: '确认停用', exact: true }).click();
  await 超级页面.getByRole('status').filter({ hasText: '机构已停用' }).waitFor();
  await 详情概览.getByText('停用', { exact: true }).first().waitFor();

  const 管理员入口 = 资料弹窗.getByRole('button', { name: '创建机构管理员', exact: true });
  const 管理员弹窗 = 超级页面.getByRole('dialog', { name: '创建机构管理员', exact: true });
  await 管理员入口.click();
  await 管理员弹窗.waitFor();
  await 超级页面.keyboard.press('Escape');
  await 管理员弹窗.waitFor({ state: 'hidden' });
  assert.equal(await 资料弹窗.isVisible(), true, 'Esc 只关闭内层弹窗');
  await 管理员入口.click();
  await 管理员弹窗.getByLabel('管理员手机号', { exact: true }).fill(管理员手机号);
  await 管理员弹窗.getByRole('button', { name: '创建机构管理员', exact: true }).click();
  await 超级页面.getByRole('status').filter({ hasText: '机构管理员创建成功' }).waitFor();
  const 账号表格 = 超级页面.getByRole('table', { name: '机构账号列表', exact: true });
  await 账号表格.getByRole('row', { name: new RegExp(管理员手机号) }).waitFor();
  await 断言无横向溢出(超级页面, '.account-table-wrap', '.account-governance-table', '1366 机构详情账号表');

  await 运营页面.goto('/workbench');
  await 运营页面.getByRole('region', { name: '平台工作台运营概览', exact: true }).waitFor();
  for (const 菜单 of ['操作审计', '异常规则']) {
    assert.equal(await 运营页面.getByRole('link', { name: 菜单, exact: true }).count(), 0, `平台运营不应看到${菜单}`);
  }
  for (const 菜单 of ['平台工作台', '机构管理', '设备目录', '患者管理', '预设标签', '平台账号']) {
    await 运营页面.getByRole('link', { name: 菜单, exact: true }).waitFor();
  }
  await 运营页面.goto(`/tenants/${长机构编号}`);
  await 运营页面.getByRole('heading', { level: 1, name: '机构资料', exact: true }).waitFor();
  assert.equal(await 运营页面.getByRole('button', { name: /停用机构|启用机构/ }).count(), 0, '平台运营不得看到机构启停入口');
  assert.equal(await 运营页面.getByRole('heading', { name: '机构管理员', exact: true }).count(), 0, '平台运营不得看到创建管理员入口');
  const 运营账号表 = 运营页面.getByRole('table', { name: '机构账号列表', exact: true });
  await 运营账号表.getByRole('row', { name: new RegExp(管理员手机号) }).waitFor();
  assert.equal(await 运营账号表.getByRole('button', { name: /平台停用|取消平台停用/ }).count(), 0, '平台运营不得看到平台停用入口');
  assert.equal((await 运营上下文.request.patch(`${baseURL}/api/tenants/${长机构编号}/status`, { data: { status: 'enabled' } })).status(), 403, '平台运营直接调用机构启停必须被拒绝');
  assert.equal((await 运营上下文.request.post(`${baseURL}/api/tenants/${长机构编号}/admins`, { data: { mobile: '13700033999' } })).status(), 403, '平台运营直接创建机构管理员必须被拒绝');
  await 运营页面.goto(`/tenants/${第二机构.id}`);
  await 运营页面.getByRole('heading', { level: 1, name: '机构资料', exact: true }).waitFor();
  await 运营页面.getByText('平台运营维护机构', { exact: true }).waitFor();
  await 断言无横向溢出(运营页面, '.account-table-wrap', '.account-governance-table', '平台运营机构详情账号表');

  console.log(`通过：${测试名称}`);
} finally {
  for (const 页面 of 额外页面) await 页面.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
