import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 29：机构工作台与设备管理统一重做';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 机构资料 = {
  fullName: '和济堂工作台重做验证中心',
  shortName: '和济堂',
  contactName: '沈院长',
  contactMobile: '13700029031',
};
const 管理员手机号 = '13700029041';
const 管理员初始密码 = '888888';
const 管理员新密码 = 'Ticket29Verify1';

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), `缺少应用入口 ${path.relative(根目录, 服务入口)}`);

function 生成测试Logo() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

function 查找浏览器路径() {
  const 路径 = 浏览器候选路径.find((候选) => existsSync(候选));
  assert.ok(路径, '未找到可用的系统 Chrome 或 Edge');
  return 路径;
}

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

function 启动服务(port, 数据目录, 外部绑定文件, 日报文件) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: 数据目录,
      TCM_EXTERNAL_BINDING_SOURCE: 外部绑定文件,
      TCM_APP_DAY_REPORT_SOURCE: 日报文件,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let 输出 = '';
  child.stdout.on('data', (块) => {
    输出 += 块.toString();
  });
  child.stderr.on('data', (块) => {
    输出 += 块.toString();
  });
  return { child, 读取输出: () => 输出 };
}

async function 等待服务可用(baseURL, 服务) {
  const 截止时间 = Date.now() + 15_000;
  while (Date.now() < 截止时间) {
    if (服务.child.exitCode !== null) {
      assert.fail(`应用启动失败，退出码 ${服务.child.exitCode}：\n${服务.读取输出()}`);
    }
    try {
      const 响应 = await fetch(`${baseURL}/api/health`);
      if (响应.ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.fail(`应用未能在 15 秒内启动：\n${服务.读取输出()}`);
}

async function 停止服务(服务) {
  if (!服务 || 服务.child.exitCode !== null) return;
  const 已退出 = new Promise((resolve) => 服务.child.once('exit', resolve));
  服务.child.kill('SIGTERM');
  await Promise.race([已退出, new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (服务.child.exitCode === null) 服务.child.kill('SIGKILL');
}

async function 读取JSON(响应) {
  try {
    return await 响应.json();
  } catch {
    return {};
  }
}

async function 接口登录(上下文, baseURL, 账号, 密码) {
  return await 上下文.request.post(`${baseURL}/api/auth/login`, {
    data: { username: 账号, password: 密码 },
  });
}

async function 创建机构(超级管理员上下文, baseURL) {
  const 响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      ...机构资料,
      status: 'enabled',
      remark: 'Ticket 29 机构工作台与设备管理重做验证',
      logo: {
        name: 'ticket29-verify.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(响应.status(), 201, '应能创建 Ticket 29 验证机构');
  return (await 读取JSON(响应)).item;
}

async function 准备管理员(超级管理员上下文, 浏览器, baseURL, 机构) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 管理员手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 上下文 = await 浏览器.newContext({
    baseURL,
    viewport: { width: 1366, height: 768 },
    locale: 'zh-CN',
  });
  assert.equal((await 接口登录(上下文, baseURL, 管理员手机号, 管理员初始密码)).status(), 200);
  const 改密响应 = await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: 管理员初始密码, newPassword: 管理员新密码 },
  });
  const 改密内容 = await 读取JSON(改密响应);
  assert.equal(改密响应.status(), 200, `机构管理员首次改密失败：${改密内容.message || ''}`);
  assert.equal((await 接口登录(上下文, baseURL, 管理员手机号, 管理员新密码)).status(), 200);
  return 上下文;
}

async function 创建设备(超级管理员上下文, baseURL) {
  const 设备列表 = [];
  for (let 索引 = 1; 索引 <= 12; 索引 += 1) {
    const 编号 = String(索引).padStart(2, '0');
    const mac = `C290000000${编号}`;
    const 响应 = await 超级管理员上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-29', name: `重做工作台设备${编号}` },
    });
    assert.equal(响应.status(), 201, `应能创建全局设备 ${mac}`);
    设备列表.push((await 读取JSON(响应)).item);
  }
  return 设备列表;
}

async function 写入外部绑定契约(文件) {
  const 状态列表 = [
    'online', 'online', 'online',
    'offline', 'offline', 'offline', 'offline',
    'unknown', 'unknown', 'unknown', 'unknown', 'unknown',
  ];
  const devices = 状态列表.map((onlineStatus, 索引) => {
    const 编号 = String(索引 + 1).padStart(2, '0');
    const 已绑定 = 索引 < 4;
    return {
      id: 索引 + 1,
      mac: `C290000000${编号}`,
      userId: 已绑定 ? 2900 + 索引 : null,
      mobile: 已绑定 ? `139000290${编号}` : null,
      enabled: true,
      deleted: false,
      onlineStatus,
      lastOnlineTime: new Date(Date.UTC(2026, 11, 29, 10 - 索引, 0, 0)).toISOString(),
    };
  });
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`,
    'utf8',
  );
}

async function 通过页面导入(管理员上下文, baseURL) {
  const mac列表 = Array.from({ length: 12 }, (_, 索引) => `C290000000${String(索引 + 1).padStart(2, '0')}`);
  const 响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket29-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(`MAC\n${mac列表.join('\n')}\n`, 'utf8'),
      },
    },
  });
  assert.equal(响应.status(), 200, '应能导入十二台验证设备');
  const 内容 = await 读取JSON(响应);
  assert.equal(内容.importedCount, 12);
}

function 写入未读异常(数据目录, 机构编号) {
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    const 设备 = 数据库.prepare(`
      SELECT td.id AS tenant_device_id, td.device_id, d.mac, p.id AS patient_id
      FROM tenant_devices td
      JOIN devices d ON d.id = td.device_id
      JOIN patients p ON p.tenant_device_id = td.id
      WHERE td.tenant_id = ?
      ORDER BY td.id
      LIMIT 1
    `).get(机构编号);
    assert.ok(设备?.patient_id, '应存在可用于未读异常的患者夹具');
    const 当前 = new Date().toISOString();
    数据库.prepare(`
      INSERT INTO abnormal_events (
        tenant_id, patient_id, tenant_device_id, device_id, device_mac,
        rule_code, event_code, rule_name, hit_status, eval_date,
        source_report_id, occur_time, is_read, idempotency_key,
        evidence_json, detail, created_at, updated_at, deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HIT', ?, ?, ?, 0, ?, '{}', ?, ?, ?, 0)
    `).run(
      机构编号,
      设备.patient_id,
      设备.tenant_device_id,
      设备.device_id,
      设备.mac,
      'H01',
      'H01',
      '夜间离床异常',
      当前.slice(0, 10),
      29001,
      当前,
      'ticket29-redesign-unread',
      'Ticket 29 抽屉关闭验证',
      当前,
      当前,
    );
  } finally {
    数据库.close();
  }
}

let 服务;
let 浏览器;
let 临时目录;
try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket29-'));
  const 数据目录 = path.join(临时目录, 'data');
  const 外部绑定文件 = path.join(临时目录, 'external-device-bindings.json');
  const 日报文件 = path.join(临时目录, 'app-day-reports.json');
  await 写入外部绑定契约(外部绑定文件);
  await writeFile(日报文件, '{ invalid json', 'utf8');
  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录, 外部绑定文件, 日报文件);
  await 等待服务可用(baseURL, 服务);

  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });
  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, locale: 'zh-CN' });
  assert.equal((await 接口登录(超级管理员上下文, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构 = await 创建机构(超级管理员上下文, baseURL);
  await 创建设备(超级管理员上下文, baseURL);
  const 管理员上下文 = await 准备管理员(超级管理员上下文, 浏览器, baseURL, 机构);
  await 通过页面导入(管理员上下文, baseURL);
  assert.equal((await 管理员上下文.request.get(`${baseURL}/api/tenant/workbench/overview`)).status(), 200);
  写入未读异常(数据目录, 机构.id);

  const 页面 = await 管理员上下文.newPage();
  const 页面错误 = [];
  页面.on('pageerror', (错误) => 页面错误.push(String(错误)));
  await 页面.goto('/tenant', { waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();

  // 红灯 1：统一抽屉必须支持 Esc 关闭，避免键盘用户被困在弹层中。
  const 最新异常区域 = 页面.getByRole('region', { name: '最新未读异常', exact: true });
  const 患者入口 = 最新异常区域.getByRole('button').first();
  await 患者入口.waitFor();
  await 患者入口.click();
  const 患者抽屉 = 页面.getByRole('dialog', { name: '患者资料', exact: true });
  await 患者抽屉.getByRole('heading', { name: '患者资料', exact: true }).waitFor();
  await 页面.keyboard.press('Escape');
  await 患者抽屉.waitFor({ state: 'detached' });

  // 红灯 2：外部日报读取失败时必须显示降级值，不能伪装成正常零份。
  const 今日报告卡片 = 页面.getByRole('link', { name: /今日睡眠报告/ });
  assert.match(await 今日报告卡片.innerText(), /--/, '外部日报失败时今日睡眠报告应显示不可用占位');
  await 页面
    .getByRole('alert')
    .filter({ hasText: '外部日报数据暂时不可用' })
    .waitFor();

  // 1366×768 下设备清单六列完整、无横向滚动，分页与筛选可用。
  await 页面.getByRole('button', { name: /在线设备/ }).click();
  const 设备弹窗 = 页面.getByRole('dialog', { name: '设备清单', exact: true });
  const 设备表格 = 设备弹窗.getByRole('table', { name: '工作台设备清单', exact: true });
  await 设备表格.waitFor();
  const 表头 = await 设备表格.locator('thead th').allTextContents();
  assert.deepEqual(表头.map((项) => 项.trim()), ['设备名称', '设备编号', '型号', '连接状态', '当前患者', '最后在线']);
  assert.equal(await 设备表格.locator('tbody tr').count(), 10);
  const 横向溢出 = await 设备弹窗.locator('.table-wrap').evaluate((元素) => ({
    可滚动宽度: 元素.scrollWidth,
    可见宽度: 元素.clientWidth,
  }));
  assert.ok(横向溢出.可滚动宽度 <= 横向溢出.可见宽度, '1366×768 下设备清单不应横向滚动或截断列');
  await 选择后台选项(设备弹窗.getByLabel('连接状态', { exact: true }), 'online');
  assert.equal(await 设备表格.locator('tbody tr').count(), 3);
  await 选择后台选项(设备弹窗.getByLabel('连接状态', { exact: true }), 'all');
  await 设备弹窗.getByRole('button', { name: '下一页', exact: true }).click();
  assert.equal(await 设备表格.locator('tbody tr').count(), 2);
  await 设备弹窗.getByRole('button', { name: '关闭设备清单', exact: true }).click();
  await 设备弹窗.waitFor({ state: 'detached' });

  // 窄屏只允许表格容器内部滚动，不得让整个页面横向溢出。
  await 页面.setViewportSize({ width: 390, height: 844 });
  await 页面.reload({ waitUntil: 'domcontentloaded' });
  await 页面.getByRole('heading', { name: '机构管理端', exact: true }).waitFor();
  const 页面宽度 = await 页面.evaluate(() => ({
    滚动宽度: globalThis.document.documentElement.scrollWidth,
    可见宽度: globalThis.document.documentElement.clientWidth,
  }));
  assert.ok(页面宽度.滚动宽度 <= 页面宽度.可见宽度, '窄屏下工作台页面不得产生整页横向滚动');

  assert.deepEqual(页面错误, [], `工作台存在未捕获脚本错误：${页面错误.join('; ')}`);
  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  if (临时目录) await rm(临时目录, { recursive: true, force: true });
}
