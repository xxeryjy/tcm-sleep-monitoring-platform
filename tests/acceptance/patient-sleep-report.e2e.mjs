import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 14：患者睡眠报告只读访问与解绑隔离';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 甲MAC = 'D14000000001';
const 乙MAC = 'D14000000002';
const 甲手机号 = '13800014001';
const 乙手机号 = '13800014002';
const 管理员手机号 = '13700014011';

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), `缺少应用入口 ${path.relative(根目录, 服务入口)}`);

function 上海日期(偏移天数) {
  const 上海时间 = new Date(Date.now() + 8 * 60 * 60 * 1000);
  上海时间.setUTCDate(上海时间.getUTCDate() + 偏移天数);
  return 上海时间.toISOString().slice(0, 10);
}

const 昨天 = 上海日期(-1);
const 今天 = 上海日期(0);
const 明天 = 上海日期(1);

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

function 启动服务(port, dataDir, 外部契约文件, 日报契约文件) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      TCM_EXTERNAL_BINDING_SOURCE: 外部契约文件,
      TCM_APP_DAY_REPORT_SOURCE: 日报契约文件,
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

async function 写入绑定契约(文件, 设备列表) {
  const 原文 = `${JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    devices: 设备列表,
  }, null, 2)}\n`;
  await writeFile(文件, 原文, 'utf8');
  return 原文;
}

async function 写入日报契约(文件, 日报列表) {
  const 原文 = `${JSON.stringify({
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    reports: 日报列表,
  }, null, 2)}\n`;
  await writeFile(文件, 原文, 'utf8');
  return 原文;
}

function 绑定记录(mac, mobile, id) {
  return {
    id,
    mac,
    userId: id,
    mobile,
    enabled: true,
    deleted: false,
    onlineStatus: 1,
    lastOnlineTime: '2026-06-01T08:00:00.000Z',
  };
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket14-'));
const 数据目录 = path.join(临时目录, 'data');
const 绑定契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 日报契约文件 = path.join(临时目录, 'app-day-reports.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入绑定契约(绑定契约文件, [
    绑定记录(甲MAC, 甲手机号, 1401),
    绑定记录(乙MAC, 乙手机号, 1402),
  ]);
  await 写入日报契约(日报契约文件, [
    { id: 1401, mac: 甲MAC, userId: 1401, reportDate: 昨天, score: 41.25, deleted: false },
    { id: 1402, mac: 甲MAC, userId: 1401, reportDate: 今天, score: 88.5, deleted: false },
  ]);

  服务 = 启动服务(端口, 数据目录, 绑定契约文件, 日报契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: '清和堂睡眠报告验证中心',
      shortName: '清和',
      contactName: '周主任',
      contactMobile: '13700014001',
      status: 'enabled',
      remark: 'Ticket 14 睡眠报告验证',
      logo: {
        name: 'ticket14.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(机构响应.status(), 201);
  const 机构 = (await 机构响应.json()).item;

  const 管理员响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 管理员手机号 },
  });
  assert.equal(管理员响应.status(), 201);
  const 管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(管理员上下文.request, baseURL, 管理员手机号, '888888')).status(), 200);
  assert.equal(
    (await 管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 'Admin123' },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(管理员上下文.request, baseURL, 管理员手机号, 'Admin123')).status(), 200);

  for (const mac of [甲MAC, 乙MAC]) {
    const response = await 超级管理员上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-14', name: `睡眠报告设备 ${mac.slice(-1)}` },
    });
    assert.equal(response.status(), 201);
  }
  const 导入响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket14-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(`MAC\n${甲MAC}\n${乙MAC}\n`, 'utf8'),
      },
    },
  });
  assert.equal(导入响应.status(), 200);
  const 设备列表 = await (await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`)).json();
  const 甲设备 = 设备列表.items.find((项) => 项.mac === 甲MAC);
  const 乙设备 = 设备列表.items.find((项) => 项.mac === 乙MAC);
  assert.ok(甲设备?.patient?.id && 乙设备?.patient?.id);
  const 甲患者编号 = 甲设备.patient.id;
  const 乙患者编号 = 乙设备.patient.id;

  assert.equal(
    (await 管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${甲患者编号}`, {
      data: { name: '日报患者甲', remark: '有日报' },
    })).status(),
    200,
  );
  assert.equal(
    (await 管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${乙患者编号}`, {
      data: { name: '无日报患者乙', remark: '无日报' },
    })).status(),
    200,
  );

  // 1. 绑定当天及之后的日报只读读取；绑定日前日报不得展示。
  const 首次列表响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/patients`);
  assert.equal(首次列表响应.status(), 200);
  const 首次列表 = await 读取JSON(首次列表响应);
  assert.equal(首次列表.reportData?.status, 'ok', '患者列表应返回独立的外部日报读取状态');
  const 甲患者 = 首次列表.items.find((项) => 项.id === 甲患者编号);
  const 乙患者 = 首次列表.items.find((项) => 项.id === 乙患者编号);
  assert.deepEqual(
    甲患者.latestReport,
    { id: 1402, date: 今天, score: 88.5 },
    '应展示绑定当天及之后日报中最新的评分和日期',
  );
  assert.equal(甲患者.reportAvailable, true);
  assert.equal(甲患者.reportMessage, null);
  assert.equal(
    JSON.stringify(首次列表).includes(`${昨天}`),
    false,
    '绑定日前日报不得出现在患者列表接口中',
  );
  assert.equal(乙患者.latestReport, null, '无日报患者不得伪造最新评分');
  assert.equal(乙患者.reportAvailable, false);
  assert.equal(乙患者.reportMessage, '暂无日报');

  const 甲报告响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${甲患者编号}/report`,
  );
  assert.equal(甲报告响应.status(), 200, '已绑定且存在日报的患者应能读取最新日报');
  const 甲报告 = await 读取JSON(甲报告响应);
  assert.equal(甲报告.available, true);
  assert.deepEqual(甲报告.report, { id: 1402, date: 今天, score: 88.5 });
  assert.equal(甲报告.reportData?.status, 'ok');
  const 乙报告响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${乙患者编号}/report`,
  );
  assert.equal(乙报告响应.status(), 200);
  const 乙报告 = await 读取JSON(乙报告响应);
  assert.equal(乙报告.available, false);
  assert.equal(乙报告.reason, 'NO_REPORT');
  assert.equal(乙报告.message, '暂无日报');

  // 2. 页面展示最新评分、日期、空状态和报告入口；详情能力不展示。
  const 页面 = await 管理员上下文.newPage();
  await 页面.goto('/tenant/patients', { waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  const 表格 = 页面.getByRole('table', { name: '患者列表', exact: true });
  await 页面.setViewportSize({ width: 1366, height: 768 });
  const 甲行 = 表格.getByRole('row', { name: /日报患者甲/ });
  await 甲行.getByText('88.5', { exact: true }).waitFor();
  await 甲行.getByText(今天, { exact: true }).first().waitFor();
  await 页面.getByLabel('按姓名筛选', { exact: true }).fill('日报患者甲');
  await 选择后台选项(页面.getByLabel('患者排序', { exact: true }), 'name_asc');
  await 页面.getByRole('button', { name: '查询', exact: true }).click();
  await 表格.getByRole('row', { name: /无日报患者乙/ }).waitFor({ state: 'detached' });
  const 甲入口 = 甲行.getByRole('button', { name: '查看报告', exact: true });
  assert.equal(await 甲入口.isDisabled(), false, '有日报时报告入口应可用');
  await 甲入口.click();
  await 页面.waitForURL((地址) => 地址.pathname === `/tenant/patients/${甲患者编号}/report`);
  await 页面.getByRole('heading', { name: '睡眠报告详情', exact: true }).waitFor();
  await 页面.getByRole('button', { name: '返回患者列表', exact: true }).click();
  await 页面.waitForURL((地址) => 地址.pathname === '/tenant/patients');
  await 页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  assert.equal(await 页面.getByLabel('按姓名筛选', { exact: true }).inputValue(), '日报患者甲');
  await 页面.locator('.admin-select').filter({ has: 页面.getByRole('combobox', { name: '患者排序' }) }).getByText('姓名升序', { exact: true }).waitFor();
  assert.equal(new URL(页面.url()).searchParams.get('sort'), 'name_asc');
  assert.equal(await 表格.locator('tbody tr').count(), 1, '返回患者列表后应保持原筛选和排序结果');
  await 页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 表格.getByRole('row', { name: /无日报患者乙/ }).waitFor();

  const 乙行 = 表格.getByRole('row', { name: /无日报患者乙/ });
  await 乙行.getByText('--', { exact: true }).waitFor();
  await 乙行.getByText('暂无日报', { exact: true }).waitFor();
  const 乙入口 = 乙行.getByRole('button', { name: '查看报告', exact: true });
  assert.equal(await 乙入口.isDisabled(), true, '无日报时报告入口必须不可用');
  assert.equal(
    await 页面.getByRole('button', { name: /周报|月报/ }).count(),
    0,
    'Ticket 30 只衔接当前最新报告详情入口，不得提前展示周报或月报能力',
  );

  // 3. 绑定后新增日报成为最新日报，且报告契约保持只读。
  await 写入日报契约(日报契约文件, [
    { id: 1401, mac: 甲MAC, userId: 1401, reportDate: 昨天, score: 41.25, deleted: false },
    { id: 1402, mac: 甲MAC, userId: 1401, reportDate: 今天, score: 88.5, deleted: false },
    { id: 1403, mac: 甲MAC, userId: 1401, reportDate: 明天, score: 93.5, deleted: false },
  ]);
  const 绑定后契约全文 = await readFile(日报契约文件, 'utf8');
  const 绑定后列表 = await 读取JSON(await 管理员上下文.request.get(`${baseURL}/api/tenant/patients`));
  const 绑定后甲患者 = 绑定后列表.items.find((项) => 项.id === 甲患者编号);
  assert.deepEqual(
    绑定后甲患者.latestReport,
    { id: 1403, date: 明天, score: 93.5 },
    '绑定后新增日报应实时成为最新评分和日报日期',
  );
  const 绑定后报告 = await 读取JSON(
    await 管理员上下文.request.get(`${baseURL}/api/tenant/patients/${甲患者编号}/report`),
  );
  assert.deepEqual(绑定后报告.report, { id: 1403, date: 明天, score: 93.5 });
  assert.equal(await readFile(日报契约文件, 'utf8'), 绑定后契约全文, '日报读取不得改写外部契约');

  // 4. 解绑后旧患者不可回溯报告，新占位与未绑定患者均不可用。
  await 写入绑定契约(绑定契约文件, [绑定记录(乙MAC, 乙手机号, 1402)]);
  const 解绑同步 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(解绑同步.status(), 200);
  const 解绑列表 = await 读取JSON(await 管理员上下文.request.get(`${baseURL}/api/tenant/patients`));
  const 归档甲患者 = 解绑列表.items.find(
    (项) => 项.id === 甲患者编号 && 项.mobile === 甲手机号 && 项.deviceLinked === false,
  );
  assert.ok(归档甲患者, '解绑后旧患者档案应保留为未关联历史档案');
  assert.equal(归档甲患者.latestReport, null, '已解绑患者列表不得回溯历史日报');
  assert.equal(归档甲患者.reportAvailable, false);
  assert.equal(归档甲患者.reportMessage, '患者未绑定设备，无法查看睡眠报告');
  const 解绑报告响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${甲患者编号}/report`,
  );
  assert.equal(解绑报告响应.status(), 409, '已解绑患者报告接口必须明确拒绝');
  const 解绑报告 = await 读取JSON(解绑报告响应);
  assert.equal(解绑报告.code, 'PATIENT_REPORT_UNAVAILABLE');
  assert.match(解绑报告.message, /未绑定设备|已解绑/);

  // 5. 外部日报读取失败时页面与接口明确降级，不伪装为无日报。
  await writeFile(日报契约文件, '{ invalid json', 'utf8');
  const 降级列表响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/patients`);
  assert.equal(降级列表响应.status(), 200, '外部日报失败时本地患者列表仍应可读取');
  const 降级列表 = await 读取JSON(降级列表响应);
  assert.equal(降级列表.degraded, true);
  assert.equal(降级列表.reportData?.status, 'unavailable');
  assert.match(降级列表.reportData?.message ?? '', /外部日报数据暂时不可用/);
  const 乙降级 = 降级列表.items.find((项) => 项.id === 乙患者编号);
  assert.equal(乙降级.latestReport, null);
  assert.equal(乙降级.reportAvailable, false);
  assert.equal(乙降级.reportMessage, '日报数据暂不可用');
  const 失败报告响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${乙患者编号}/report`,
  );
  assert.equal(失败报告响应.status(), 503, '外部日报读取失败时报告接口应返回明确不可用');
  assert.equal((await 读取JSON(失败报告响应)).code, 'REPORT_EXTERNAL_UNAVAILABLE');

  await 页面.reload({ waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  await 页面
    .getByRole('alert')
    .filter({ hasText: '外部日报数据暂时不可用' })
    .waitFor();
  const 降级乙行 = 页面
    .getByRole('table', { name: '患者列表', exact: true })
    .getByRole('row', { name: /无日报患者乙/ });
  await 降级乙行.getByText('--', { exact: true }).waitFor();
  await 降级乙行.getByText('日报数据暂不可用', { exact: true }).waitFor();
  assert.equal(
    await 降级乙行.getByText('暂无日报', { exact: true }).count(),
    0,
    '外部日报失败时不得伪装为暂无日报',
  );
  assert.equal(
    await 降级乙行.getByRole('button', { name: '查看报告', exact: true }).isDisabled(),
    true,
  );

  const 写接口探针 = await 管理员上下文.request.patch(
    `${baseURL}/api/tenant/patients/${乙患者编号}/report`,
    { data: { score: 100 } },
  );
  assert.equal(写接口探针.status(), 404, '睡眠日报仅支持只读访问，不得存在写接口');

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
