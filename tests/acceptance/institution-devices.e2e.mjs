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
const 测试名称 = 'Ticket 07：机构导入设备、逐行忽略、空白占位与排他占用';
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

async function 创建机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 管理员 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 管理员.mobile, 'Admin123')).status(), 200);
  return { 管理员, 上下文 };
}

async function 创建普通账号(管理员上下文, baseURL, 手机号) {
  const 响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: { mobile: 手机号 },
  });
  assert.equal(响应.status(), 201, '应能创建机构普通账号夹具');
  return (await 响应.json()).item;
}

async function 准备普通账号上下文(浏览器, baseURL, 管理员上下文, 手机号) {
  const 账号 = await 创建普通账号(管理员上下文, baseURL, 手机号);
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Viewer123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, 'Viewer123')).status(), 200);
  return { 账号, 上下文 };
}

async function 创建设备(request, baseURL, mac, model, name) {
  const response = await request.post(`${baseURL}/api/devices`, {
    data: { mac, model, name },
  });
  assert.equal(response.status(), 201, `应能预先创建设备 ${mac}`);
  return (await response.json()).item;
}

function 构造导入文件(文件名, 正文) {
  return {
    name: 文件名,
    mimeType: 'text/csv',
    buffer: Buffer.from(正文, 'utf8'),
  };
}

async function 导入机构设备(request, baseURL, 正文, 文件名 = 'institution-devices.csv') {
  return await request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: { file: 构造导入文件(文件名, 正文) },
  });
}

const 机构甲 = {
  fullName: '清和堂中医睡眠中心',
  shortName: '清和堂',
  contactName: '周主任',
  contactMobile: '13700007001',
  remark: 'Ticket 07 机构设备导入验证',
};
const 机构乙 = {
  fullName: '仁和中医睡眠中心',
  shortName: '仁和',
  contactName: '吴主任',
  contactMobile: '13700007002',
  remark: 'Ticket 07 排他占用验证',
};
const 甲管理员手机号 = '13700007011';
const 乙管理员手机号 = '13700007012';
const 甲普通账号手机号 = '13700007021';
const 其他机构已占用MAC = 'AA0000000001';
const 甲主导入MAC = 'AA0000000002';
const 甲空白设备MAC = 'AA0000000003';
const 甲已导入MAC = 'AA0000000004';
const 甲页面导入MAC = 'AA0000000005';
const 并发占用MAC = 'BB0000000001';

let 浏览器;
let 服务;
const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket07-'));
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);

  浏览器 = await chromium.launch({
    headless: true,
    executablePath: 查找浏览器路径(),
  });
  const 超级管理员上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 甲 = await 创建机构(超级管理员上下文.request, baseURL, 机构甲);
  const 乙 = await 创建机构(超级管理员上下文.request, baseURL, 机构乙);
  const { 上下文: 甲管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    甲,
    甲管理员手机号,
  );
  const { 上下文: 乙管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    乙,
    乙管理员手机号,
  );
  const { 上下文: 甲普通账号上下文 } = await 准备普通账号上下文(
    浏览器,
    baseURL,
    甲管理员上下文,
    甲普通账号手机号,
  );

  await 创建设备(超级管理员上下文.request, baseURL, 其他机构已占用MAC, 'M-01', '其他机构设备');
  await 创建设备(超级管理员上下文.request, baseURL, 甲主导入MAC, 'M-02', '主导入设备');
  await 创建设备(超级管理员上下文.request, baseURL, 甲空白设备MAC, 'M-03', '空白设备');
  await 创建设备(超级管理员上下文.request, baseURL, 甲已导入MAC, 'M-04', '已导入设备');
  await 创建设备(超级管理员上下文.request, baseURL, 甲页面导入MAC, 'M-05', '页面导入设备');
  await 创建设备(超级管理员上下文.request, baseURL, 并发占用MAC, 'M-06', '并发占用设备');

  // 先由乙机构占用一台设备，作为甲机构逐行忽略的“其他机构已占用”前置状态。
  const 乙首次导入 = await 导入机构设备(
    乙管理员上下文.request,
    baseURL,
    `MAC\n${其他机构已占用MAC}\n`,
    'tenant-b-first.csv',
  );
  assert.equal(乙首次导入.status(), 200, '机构管理员应能通过机构导入接口导入总后台已有设备');
  const 乙首次导入内容 = await 乙首次导入.json();
  assert.equal(乙首次导入内容.importedCount, 1);
  assert.equal(乙首次导入内容.ignoredCount, 0);

  // 甲先导入一台，后续主文件再次出现它，验证“本机构已导入”被逐行忽略。
  const 甲已导入结果 = await 导入机构设备(
    甲管理员上下文.request,
    baseURL,
    `MAC\n${甲已导入MAC}\n`,
    'tenant-a-existing.csv',
  );
  assert.equal(甲已导入结果.status(), 200);
  const 甲已导入内容 = await 甲已导入结果.json();
  assert.equal(甲已导入内容.importedCount, 1);

  const 甲页面 = await 甲管理员上下文.newPage();
  await 甲页面.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 甲页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  await 甲页面.getByRole('link', { name: '设备管理', exact: true }).click();
  await 甲页面.waitForURL('**/tenant/devices');
  await 甲页面.getByRole('heading', { name: '设备管理', exact: true }).waitFor();

  const 主文件 = [
    'MAC,型号,名称',
    ` ${甲主导入MAC.toLowerCase()} ,忽略列,忽略列`,
    'BAD-MAC,坏格式,坏格式',
    `${甲主导入MAC},文件重复,文件重复`,
    'FF0000000001,总后台不存在,总后台不存在',
    `${其他机构已占用MAC},其他机构已占用,其他机构已占用`,
    `${甲已导入MAC},本机构已导入,本机构已导入`,
    `${甲空白设备MAC},,空白设备`,
    '',
  ].join('\n');
  const 原列表地址 = 甲页面.url();
  const 搜索框 = 甲页面.getByPlaceholder('设备名称或 MAC');
  await 搜索框.fill(甲主导入MAC);
  const 导入入口 = 甲页面.getByRole('button', { name: '导入设备', exact: true });
  const 导入弹窗 = 甲页面.getByRole('dialog', { name: '导入设备清单', exact: true });
  const 导入文件 = 导入弹窗.getByLabel('导入设备清单', { exact: true });
  const 提交导入 = 导入弹窗.getByRole('button', { name: '确认导入', exact: true });
  const 是导入请求 = (request) => request.method() === 'POST' && new URL(request.url()).pathname === '/api/tenant/devices/import';
  let 导入请求次数 = 0;
  let 列表请求次数 = 0;
  甲页面.on('request', (request) => {
    if (是导入请求(request)) 导入请求次数 += 1;
  });

  await 导入入口.click();
  await 导入弹窗.waitFor({ timeout: 3500 });
  await 导入文件.setInputFiles(构造导入文件('cancel.csv', 主文件));
  await 导入弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 导入弹窗.waitFor({ state: 'hidden' });
  assert.equal(导入请求次数, 0, '取消选择文件不发送导入请求');
  assert.equal(甲页面.url(), 原列表地址, '关闭导入留在原设备列表');
  assert.equal(await 搜索框.inputValue(), 甲主导入MAC, '取消导入不能清空搜索');

  await 导入入口.click();
  assert.equal(await 提交导入.isDisabled(), true, '重新打开导入不保留上次取消的文件');
  await 导入文件.setInputFiles(构造导入文件('missing-mac.csv', '名称\n缺少MAC的设备\n'));
  const [无效文件响应] = await Promise.all([
    甲页面.waitForResponse((response) => 是导入请求(response.request())),
    提交导入.click(),
  ]);
  assert.equal(无效文件响应.status(), 400);
  await 导入弹窗.getByRole('alert').filter({ hasText: '缺少 MAC 列' }).waitFor();
  assert.ok((await 导入文件.inputValue()).endsWith('missing-mac.csv'), '导入被拒绝后保留文件');
  await 导入文件.setInputFiles(构造导入文件('tenant-a-main.csv', 主文件));
  导入请求次数 = 0;
  await 甲页面.route('**/api/tenant/devices', async (route) => {
    if (route.request().method() === 'GET' && ++列表请求次数 === 1) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  const [页面导入响应] = await Promise.all([
    甲页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/tenant/devices/import'
      );
    }),
    提交导入.click(),
  ]);
  assert.equal(页面导入响应.status(), 200, '页面应能完成机构设备批量导入');
  const 页面导入内容 = await 页面导入响应.json();
  assert.equal(页面导入内容.importedCount, 2, '主文件应只导入两条有效行');
  assert.equal(页面导入内容.ignoredCount, 5, '主文件应逐行忽略五条无效或冲突行');
  const 忽略原因 = Object.fromEntries(页面导入内容.ignoredRows.map((项) => [项.line, 项.code]));
  assert.equal(忽略原因[3], 'INVALID_MAC');
  assert.equal(忽略原因[4], 'DUPLICATE_IN_FILE');
  assert.equal(忽略原因[5], 'NOT_IN_CATALOG');
  assert.equal(忽略原因[6], 'OCCUPIED_BY_OTHER_TENANT');
  assert.equal(忽略原因[7], 'ALREADY_IMPORTED');

  await 导入弹窗.waitFor({ state: 'hidden' });
  await 甲页面.getByText('成功导入 2 台，忽略 5 行', { exact: true }).waitFor();
  const 列表刷新警告 = 甲页面.getByRole('alert').filter({ hasText: '设备已导入，列表刷新失败' });
  await 列表刷新警告.waitFor({ timeout: 4000 });
  const 刷新前表格 = 甲页面.getByRole('table', { name: '机构设备列表', exact: true });
  assert.equal(await 刷新前表格.getByRole('row', { name: new RegExp(甲主导入MAC) }).count(), 0);
  const [刷新列表响应] = await Promise.all([
    甲页面.waitForResponse((response) => response.request().method() === 'GET' && new URL(response.url()).pathname === '/api/tenant/devices'),
    甲页面.getByRole('button', { name: '重试刷新列表', exact: true }).click(),
  ]);
  assert.equal(刷新列表响应.status(), 200);
  await 列表刷新警告.waitFor({ state: 'hidden' });
  assert.equal(导入请求次数, 1, '重试列表不能再次发起导入');
  assert.equal(列表请求次数, 2, '列表首次刷新和手动重试各只请求一次');
  await 甲页面.unroute('**/api/tenant/devices');
  assert.equal(await 搜索框.inputValue(), 甲主导入MAC, '重试刷新不清空设备搜索');
  assert.equal(甲页面.url(), 原列表地址);
  await 甲页面.getByRole('button', { name: '清除搜索', exact: true }).click();
  const 忽略明细 = 甲页面.getByRole('list', { name: '忽略行明细', exact: true });
  await 忽略明细.getByText(/第 3 行/).waitFor();
  await 忽略明细.getByText(/第 6 行/).waitFor();
  await 甲页面.getByRole('table', { name: '机构设备列表', exact: true }).getByRole('row', { name: new RegExp(甲主导入MAC) }).waitFor();
  await 甲页面.getByRole('table', { name: '机构设备列表', exact: true }).getByRole('row', { name: new RegExp(甲空白设备MAC) }).getByText('空白占位', { exact: true }).waitFor();

  const 甲设备列表响应 = await 甲管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(甲设备列表响应.status(), 200, '机构管理员应能读取本机构设备列表');
  const 甲设备列表 = (await 甲设备列表响应.json()).items;
  assert.equal(甲设备列表.filter((设备) => 设备.mac === 甲主导入MAC).length, 1, '新设备持久记录必须只有一条');
  assert.deepEqual(
    new Set(甲设备列表.map((设备) => 设备.mac)),
    new Set([甲主导入MAC, 甲空白设备MAC, 甲已导入MAC]),
    '甲机构列表应包含本机构成功导入设备且不得包含其他机构设备',
  );
  for (const 设备 of 甲设备列表) {
    assert.equal(设备.patient?.isPlaceholder, true, '成功导入设备应带空白占位患者');
    assert.equal(设备.patient?.name, '');
    assert.equal(设备.patient?.mobile, null);
  }

  const 甲普通页面 = await 甲普通账号上下文.newPage();
  await 甲普通页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 甲普通页面.getByRole('heading', { name: '设备管理', exact: true }).waitFor();
  await 甲普通页面.getByRole('table', { name: '机构设备列表', exact: true }).getByRole('row', { name: new RegExp(甲主导入MAC) }).waitFor();
  assert.equal(
    await 甲普通页面.getByRole('button', { name: '导入设备', exact: true }).count(),
    0,
    '普通账号页面不应出现机构设备导入入口',
  );
  assert.equal(
    await 甲普通页面.getByLabel('导入设备清单', { exact: true }).count(),
    0,
    '普通账号页面不应出现机构设备文件输入',
  );
  const 普通账号导入响应 = await 导入机构设备(
    甲普通账号上下文.request,
    baseURL,
    `MAC\n${甲页面导入MAC}\n`,
    'viewer-forbidden.csv',
  );
  assert.equal(普通账号导入响应.status(), 403, '机构普通账号直接调用导入接口必须被拒绝');

  const 乙页面 = await 乙管理员上下文.newPage();
  await 乙页面.goto('/tenant/devices', { waitUntil: 'domcontentloaded' });
  await 乙页面.getByRole('heading', { name: '设备管理', exact: true }).waitFor();
  const 乙页面设备表 = 乙页面.getByRole('table', { name: '机构设备列表', exact: true });
  await 乙页面设备表.getByRole('row', { name: new RegExp(其他机构已占用MAC) }).waitFor();
  assert.equal(await 乙页面设备表.getByRole('row', { name: new RegExp(甲主导入MAC) }).count(), 0);
  const 乙越权导入响应 = await 导入机构设备(
    乙管理员上下文.request,
    baseURL,
    `MAC\n${甲主导入MAC}\n`,
    'tenant-b-cross-use.csv',
  );
  assert.equal(乙越权导入响应.status(), 200);
  const 乙越权导入内容 = await 乙越权导入响应.json();
  assert.equal(乙越权导入内容.importedCount, 0);
  assert.equal(乙越权导入内容.ignoredCount, 1);
  assert.equal(乙越权导入内容.ignoredRows[0].code, 'OCCUPIED_BY_OTHER_TENANT');

  const 并发结果 = await Promise.all([
    导入机构设备(甲管理员上下文.request, baseURL, `MAC\n${并发占用MAC}\n`, 'concurrent-a.csv'),
    导入机构设备(乙管理员上下文.request, baseURL, `MAC\n${并发占用MAC}\n`, 'concurrent-b.csv'),
  ]);
  assert.equal(并发结果[0].status(), 200);
  assert.equal(并发结果[1].status(), 200);
  const 并发内容 = await Promise.all(并发结果.map((响应) => 响应.json()));
  assert.equal(
    并发内容[0].importedCount + 并发内容[1].importedCount,
    1,
    '不同机构并发导入同一 MAC 时最多只能有一个机构成功',
  );
  assert.equal(
    并发内容[0].ignoredCount + 并发内容[1].ignoredCount,
    1,
    '并发竞争失败机构应把该行作为冲突行忽略',
  );
  const 并发赢家 = 并发内容[0].importedCount === 1 ? '甲' : '乙';
  const 并发输家内容 = 并发内容[0].importedCount === 1 ? 并发内容[1] : 并发内容[0];
  assert.equal(并发输家内容.ignoredRows[0].code, 'OCCUPIED_BY_OTHER_TENANT');

  await 甲页面.reload({ waitUntil: 'domcontentloaded' });
  await 甲页面.getByRole('table', { name: '机构设备列表', exact: true }).getByRole('row', { name: new RegExp(并发占用MAC) }).waitFor();
  assert.equal(
    await 甲页面.getByRole('button', { name: '导入设备', exact: true }).count(),
    1,
    '机构管理员页面应保留唯一一个导入入口',
  );

  const 平台接口设备 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  const 设备归属 = Object.fromEntries(
    平台接口设备.items.map((设备) => [设备.mac, 设备.importedTenant?.fullName ?? null]),
  );
  assert.equal(设备归属[其他机构已占用MAC], 机构乙.fullName);
  assert.equal(设备归属[甲主导入MAC], 机构甲.fullName);
  assert.equal(设备归属[甲空白设备MAC], 机构甲.fullName);
  assert.equal(设备归属[甲已导入MAC], 机构甲.fullName);
  assert.equal(
    设备归属[并发占用MAC],
    并发赢家 === '甲' ? 机构甲.fullName : 机构乙.fullName,
    '总后台应显示并发导入成功机构',
  );

  const 平台页面 = await 超级管理员上下文.newPage();
  await 平台页面.goto('/devices', { waitUntil: 'domcontentloaded' });
  await 平台页面.getByRole('heading', { name: '设备目录', exact: true }).waitFor();
  await 平台页面.getByRole('row', { name: new RegExp(甲主导入MAC) }).getByText(机构甲.fullName, { exact: true }).waitFor();

  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 本机构设备 = 数据库.prepare(`
      SELECT td.id, td.tenant_id, td.device_id, d.mac, d.tenant_id AS occupied_tenant_id
      FROM tenant_devices td
      JOIN devices d ON d.id = td.device_id
      ORDER BY td.id
    `).all();
    assert.equal(本机构设备.length, 5, '五台成功导入设备应各有一条机构设备记录');
    assert.equal(new Set(本机构设备.map((设备) => 设备.device_id)).size, 5, '同一设备不得出现重复机构占用');
    for (const 设备 of 本机构设备) {
      assert.equal(设备.occupied_tenant_id, 设备.tenant_id, '机构设备记录与全局设备占用机构必须一致');
      const 占位患者 = 数据库.prepare(`
        SELECT id, tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder
        FROM patients
        WHERE tenant_device_id = ?
      `).all(设备.id);
      assert.equal(占位患者.length, 1, '每条机构设备记录应生成一条占位患者');
      assert.equal(占位患者[0].tenant_id, 设备.tenant_id);
      assert.equal(占位患者[0].device_mac, 设备.mac);
      assert.equal(占位患者[0].name, '');
      assert.equal(占位患者[0].mobile, null);
      assert.equal(占位患者[0].remark, '');
      assert.equal(占位患者[0].is_placeholder, 1);
    }
    assert.equal(数据库.prepare('SELECT COUNT(*) AS count FROM patients').get().count, 5);
    const 普通账号误写 = 数据库.prepare('SELECT COUNT(*) AS count FROM tenant_devices').get().count;
    assert.equal(普通账号误写, 5, '普通账号被拒绝后不得产生机构设备记录');
  } finally {
    数据库.close();
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
