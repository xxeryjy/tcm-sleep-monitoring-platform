import { 输入后台日期 } from './admin-controls.mjs';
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
const 测试名称 = 'Ticket 32：睡眠报告日／周／月详情';
const 浏览器候选 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const MAC = 'D32000000001';
const 患者手机号 = '13800032001';
const 管理员手机号 = '13700032011';
const 只读账号手机号 = '13700032012';
const 管理员密码 = 'Ticket32Admin1';
const 只读密码 = 'Ticket32Viewer1';
const 长姓名 = '超长姓名患者用于验证睡眠报告头部身份区在窄屏下不会撑破布局';
const 机构资料 = {
  fullName: '和济堂睡眠报告验收中心',
  shortName: '和济堂',
  contactName: '沈院长',
  contactMobile: '13700032031',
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

function 启动服务(端口, 数据目录, 绑定文件, 日报文件) {
  const 子进程 = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(端口),
      DATA_DIR: 数据目录,
      TCM_EXTERNAL_BINDING_SOURCE: 绑定文件,
      TCM_APP_DAY_REPORT_SOURCE: 日报文件,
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
    try { if ((await fetch(`${baseURL}/api/health`)).ok) return; } catch { /* 等待启动 */ }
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

function Logo() {
  return Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
}

async function JSON内容(响应) {
  try { return await 响应.json(); } catch { return {}; }
}

async function 接口登录(请求, baseURL, 账号, 密码) {
  return await 请求.post(`${baseURL}/api/auth/login`, { data: { username: 账号, password: 密码 } });
}

async function 登录改密(浏览器, baseURL, 手机号, 新密码) {
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 }, locale: 'zh-CN' });
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, '888888')).status(), 200);
  assert.equal((await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 新密码 },
  })).status(), 200);
  assert.equal((await 接口登录(上下文.request, baseURL, 手机号, 新密码)).status(), 200);
  return 上下文;
}

function 日期列表(开始, 结束) {
  const 结果 = [];
  const 当前 = new Date(`${开始}T00:00:00Z`);
  const 截止 = new Date(`${结束}T00:00:00Z`);
  while (当前 <= 截止) {
    结果.push(当前.toISOString().slice(0, 10));
    当前.setUTCDate(当前.getUTCDate() + 1);
  }
  return 结果;
}

function 创建日报夹具() {
  return 日期列表('2026-11-01', '2026-12-03').map((日期, 索引) => {
    const [, 月, 日文本] = 日期.split('-').map(Number);
    const 日 = 日文本;
    const 是单点 = 日期 === '2026-11-10';
    const 缺分期 = 日期 === '2026-11-11';
    const 缺呼吸 = 日期 === '2026-12-02';
    const 评分 = 日期 === '2026-12-03' ? 91 : 68 + (日 % 20);
    const 睡眠分钟 = 410 + (日 % 5) * 10;
    const 深睡分钟 = 是单点 ? 睡眠分钟 : 65 + (日 % 4) * 10;
    const 浅睡分钟 = 是单点 ? 0 : Math.round((睡眠分钟 - 深睡分钟) * 0.62);
    const 快速眼动分钟 = 是单点 ? 0 : 睡眠分钟 - 深睡分钟 - 浅睡分钟;
    const 清醒分钟 = 是单点 ? 0 : 15 + (日 % 3) * 5;
    const 入睡 = new Date(Date.UTC(2026, 月 - 1, 日, 14, 20, 0));
    const 睡醒 = new Date(入睡.getTime() + (睡眠分钟 + 清醒分钟) * 60_000);
    const 上床 = new Date(入睡.getTime() - 20 * 60_000);
    const 离床 = new Date(睡醒.getTime() + 30 * 60_000);
    const 翻身次数 = 日期 === '2026-12-03' ? 3 : 日 % 4;
    const 离床次数 = 日期 === '2026-12-03' ? 2 : 日 % 3;
    const 翻身事件 = Array.from({ length: 翻身次数 }, (_, 项) => ({
      start: new Date(入睡.getTime() + (30 + 项 * 80) * 60_000).toISOString(),
      end: new Date(入睡.getTime() + (30 + 项 * 80 + 1) * 60_000).toISOString(),
      duration: 1,
    }));
    const 离床事件 = Array.from({ length: 离床次数 }, (_, 项) => ({
      start: new Date(入睡.getTime() + (60 + 项 * 120) * 60_000).toISOString(),
      end: new Date(入睡.getTime() + (64 + 项 * 120) * 60_000).toISOString(),
      duration: 4,
    }));
    let 分期;
    if (缺分期) 分期 = [];
    else if (是单点) {
      分期 = [{ stage: 'deep', start: 入睡.toISOString(), end: 睡醒.toISOString() }];
    } else {
      const 段 = [
        ['awake', 清醒分钟],
        ['rem', 快速眼动分钟],
        ['light', Math.floor(浅睡分钟 / 2)],
        ['deep', 深睡分钟],
        ['light', 浅睡分钟 - Math.floor(浅睡分钟 / 2)],
      ];
      let 游标 = 入睡.getTime();
      分期 = 段.filter(([, 分钟]) => 分钟 > 0).map(([stage, 分钟]) => {
        const 项 = { stage, start: new Date(游标).toISOString(), end: new Date(游标 + 分钟 * 60_000).toISOString() };
        游标 += 分钟 * 60_000;
        return 项;
      });
    }
    const 采样点 = Math.round((离床.getTime() - 上床.getTime()) / 60_000);
    const 心率 = Array.from({ length: 采样点 }, (_, 点) => {
      const 时间 = 上床.getTime() + 点 * 60_000;
      if (时间 < 入睡.getTime() || 时间 >= 睡醒.getTime()) return null;
      if (点 % 17 === 0) return null;
      return 58 + (点 % 5);
    });
    const 呼吸 = 缺呼吸 ? [] : Array.from({ length: 采样点 }, (_, 点) => {
      const 时间 = 上床.getTime() + 点 * 60_000;
      if (时间 < 入睡.getTime() || 时间 >= 睡醒.getTime()) return null;
      if (点 % 19 === 0) return null;
      return 14 + (点 % 3);
    });
    return {
      id: 3200 + 索引,
      mac: MAC,
      userId: 532001,
      reportDate: 日期,
      evaluation: { score: 评分 },
      score: 评分,
      deviceId: 'A1:B2:C3:D4:E5:F6',
      go_bed: 上床.toISOString(),
      leave_bed: 离床.toISOString(),
      sleep_start: 入睡.toISOString(),
      sleep_end: 睡醒.toISOString(),
      sleep: 睡眠分钟 * 60,
      deep: 深睡分钟 * 60,
      light: 浅睡分钟 * 60,
      rem: 快速眼动分钟 * 60,
      wake: 清醒分钟 * 60,
      tib: Math.round((离床.getTime() - 上床.getTime()) / 1000),
      turn_count: 翻身次数,
      sleep_detail: {
        sep: 60,
        heartRate: 心率,
        respiratory: 呼吸,
        turnEvents: 翻身事件,
        leaveEvents: 离床事件,
        sleepPeriodization: 分期,
        sleepStress: 32,
        respiratoryQuality: 91,
        apneaRisk: '低',
      },
      deleted: false,
    };
  });
}

const 日报夹具 = 创建日报夹具();
const 报告索引 = new Map(日报夹具.map((项) => [项.reportDate, 项]));
function 期望周汇总(日期们) {
  const 项 = 日期们.map((日期) => 报告索引.get(日期));
  return {
    评分: Math.round(项.reduce((和, 值) => 和 + 值.score, 0) / 项.length),
    睡眠: Math.round(项.reduce((和, 值) => 和 + 值.sleep / 60, 0) / 项.length),
    深睡: Math.round(项.reduce((和, 值) => 和 + 值.deep / 60, 0) / 项.length),
    起夜: Math.round(项.reduce((和, 值) => 和 + 值.sleep_detail.leaveEvents.length, 0) / 项.length),
  };
}

async function 断言无横向溢出(页面, 说明) {
  const 结果 = await 页面.evaluate(() => ({
    文档宽: globalThis.document.documentElement.scrollWidth,
    视口宽: globalThis.document.documentElement.clientWidth,
  }));
  assert.ok(结果.文档宽 <= 结果.视口宽 + 1, `${说明}：页面横向溢出 ${结果.文档宽}/${结果.视口宽}`);
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-32-'));
let 服务;
let 浏览器;
const 额外页面 = [];
try {
  const 绑定文件 = path.join(临时目录, 'bindings.json');
  const 日报文件 = path.join(临时目录, 'day-reports.json');
  const 绑定记录 = {
    id: 532001,
    mac: MAC,
    userId: 532001,
    mobile: 患者手机号,
    enabled: true,
    deleted: false,
    onlineStatus: 'online',
    lastOnlineTime: '2026-12-03T08:00:00.000Z',
  };
  await writeFile(绑定文件, JSON.stringify({ schemaVersion: 1, devices: [绑定记录] }, null, 2), 'utf8');
  await writeFile(日报文件, JSON.stringify({ schemaVersion: 1, reports: 日报夹具 }, null, 2), 'utf8');

  const 端口 = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${端口}`;
  服务 = 启动服务(端口, 临时目录, 绑定文件, 日报文件);
  await 等待服务(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(超级上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构响应 = await 超级上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      ...机构资料,
      status: 'enabled',
      remark: 'Ticket 32 验证',
      logo: { name: 'ticket32.png', mimeType: 'image/png', buffer: Logo() },
    },
  });
  assert.equal(机构响应.status(), 201);
  const 机构 = (await JSON内容(机构响应)).item;
  const 管理员响应 = await 超级上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, { data: { mobile: 管理员手机号 } });
  assert.equal(管理员响应.status(), 201);
  const 管理员上下文 = await 登录改密(浏览器, baseURL, 管理员手机号, 管理员密码);
  const 只读创建 = await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, { data: { mobile: 只读账号手机号 } });
  assert.equal(只读创建.status(), 201);
  const 只读上下文 = await 登录改密(浏览器, baseURL, 只读账号手机号, 只读密码);

  const 设备响应 = await 超级上下文.request.post(`${baseURL}/api/devices`, {
    data: { mac: MAC, model: 'TCM-32', name: '报告验收设备' },
  });
  assert.equal(设备响应.status(), 201);
  const 导入响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: { file: { name: 'ticket32-devices.csv', mimeType: 'text/csv', buffer: Buffer.from(`MAC\n${MAC}\n`, 'utf8') } },
  });
  assert.equal(导入响应.status(), 200, '机构应能导入报告设备');
  assert.ok([200, 201].includes(导入响应.status()), '机构应能导入报告设备');
  assert.equal((await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`)).status(), 200);
  const 患者列表响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/patients?mobile=${患者手机号}`);
  assert.equal(患者列表响应.status(), 200);
  const 患者 = (await 患者列表响应.json()).items[0];
  assert.ok(患者?.id, '同步后应存在患者档案');
  const 数据库 = new DatabaseSync(path.join(临时目录, 'tcm.sqlite'));
  try {
    数据库.prepare('UPDATE patients SET name = ?, bound_at = ?, updated_at = ? WHERE id = ?').run(
      长姓名, '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z', 患者.id,
    );
  } finally {
    数据库.close();
  }

  const 周接口响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${患者.id}/report?period=week&date=2026-12-03`,
  );
  assert.equal(周接口响应.status(), 200, '周报告生产接口应可读取');
  const 周接口 = await 周接口响应.json();
  const 周期望 = 期望周汇总(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
  assert.equal(周接口.rangeStart, '2026-11-30');
  assert.equal(周接口.rangeEnd, '2026-12-06');
  assert.equal(周接口.reports.length, 4);
  assert.equal(周接口.summary.reportCount, 4);
  assert.equal(周接口.summary.averageScore, 周期望.评分);
  assert.equal(周接口.summary.averageSleepMinutes, 周期望.睡眠);
  assert.equal(周接口.summary.averageDeepMinutes, 周期望.深睡);
  assert.equal(周接口.summary.averageWakeCount, 周期望.起夜);
  const 月接口响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${患者.id}/report?period=month&date=2026-11-01`,
  );
  assert.equal(月接口响应.status(), 200);
  const 月接口 = await 月接口响应.json();
  assert.equal(月接口.summary.reportCount, 30, '自然月应按当月全部报告统计');
  assert.equal((await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${患者.id}/report?period=quarter`,
  )).status(), 400, '非法报告周期必须被拒绝');
  assert.equal((await 管理员上下文.request.get(
    `${baseURL}/api/tenant/patients/${患者.id}/report?period=day&date=2026-02-30`,
  )).status(), 400, '非法日期必须被拒绝');

  const 管理员页面 = await 管理员上下文.newPage();
  const 只读页面 = await 只读上下文.newPage();
  额外页面.push(管理员页面, 只读页面);
  const 列表查询 = `?name=${encodeURIComponent('超长姓名')}&sort=name_asc&pageSize=2&page=1`;
  await 管理员页面.goto(`/tenant/patients${列表查询}`);
  const 患者表格 = 管理员页面.getByRole('table', { name: '患者列表', exact: true });
  const 患者行 = 患者表格.getByRole('row', { name: new RegExp(长姓名.slice(0, 12)) });
  await 患者行.getByRole('button', { name: '查看报告', exact: true }).click();
  await 管理员页面.waitForURL((地址) => 地址.pathname === `/tenant/patients/${患者.id}/report`);

  await 管理员页面.getByRole('heading', { level: 1, name: '睡眠报告详情', exact: true }).waitFor();
  await 管理员页面.getByRole('button', { name: '返回患者列表', exact: true }).waitFor();
  const 身份区 = 管理员页面.getByRole('region', { name: '报告身份信息', exact: true });
  await 身份区.getByText('报告日期：2026-12-03', { exact: true }).waitFor();
  await 身份区.getByText(`患者：${长姓名}`, { exact: true }).waitFor();
  await 身份区.getByText('设备编号：A1:B2:C3:D4:E5:F6', { exact: true }).waitFor();
  await 身份区.getByText(`手机号：${患者手机号}`, { exact: true }).waitFor();
  const 日按钮 = 管理员页面.getByRole('button', { name: '日', exact: true });
  const 周按钮 = 管理员页面.getByRole('button', { name: '周', exact: true });
  const 月按钮 = 管理员页面.getByRole('button', { name: '月', exact: true });
  assert.equal(await 日按钮.getAttribute('aria-pressed'), 'true');
  assert.equal(await 周按钮.getAttribute('aria-pressed'), 'false');

  await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('91', { exact: true }).waitFor();
  for (const 定位器 of [
    管理员页面.getByRole('heading', { level: 1, name: '睡眠报告详情', exact: true }),
    身份区.getByText('A1:B2:C3:D4:E5:F6', { exact: true }),
    管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('91', { exact: true }),
  ]) {
    const 字体 = await 定位器.evaluate((元素) => 元素.ownerDocument.defaultView.getComputedStyle(元素).fontFamily);
    assert.equal(字体, '"Microsoft YaHei", sans-serif', '睡眠报告标题、设备编号和评分应使用微软雅黑');
  }
  await 管理员页面.getByText('优', { exact: true }).first().waitFor();
  await 管理员页面.getByText('离床事件 2 次', { exact: true }).first().waitFor();
  await 管理员页面.getByText('翻身事件 3 次', { exact: true }).first().waitFor();
  await 管理员页面.getByText('睡眠压力 32 分', { exact: true }).first().waitFor();
  await 管理员页面.getByText('呼吸质量评估 91 分', { exact: true }).waitFor();

  const 分期面板 = 管理员页面.getByRole('region', { name: '睡眠分期', exact: true });
  await 分期面板.getByText('阶段编码与时间戳来自设备原始记录', { exact: true }).waitFor();
  for (const 名称 of ['清醒', '快速眼动', '浅睡', '深睡']) {
    await 分期面板.getByText(名称, { exact: true }).first().waitFor();
  }
  const 色块数 = await 分期面板.locator('.sleep-stage-segment').count();
  assert.ok(色块数 >= 4, '四阶段应渲染为连续色带');
  const 百分比文本 = await 分期面板.locator('.sleep-stage-row').allInnerTexts();
  const 百分比合计 = 百分比文本.reduce((和, 文本) => {
    const 匹配 = 文本.match(/(\d+)%/);
    return 和 + (匹配 ? Number(匹配[1]) : 0);
  }, 0);
  assert.ok(Math.abs(百分比合计 - 100) <= 1, `四阶段比例应合计约 100%，实际 ${百分比合计}`);

  const 趋势面板 = 管理员页面.getByRole('region', { name: '心率 / 呼吸趋势', exact: true });
  await 趋势面板.getByText('夜间连续监测采样', { exact: true }).waitFor();
  await 趋势面板.getByText('60 次/分', { exact: true }).waitFor();
  await 趋势面板.getByText('15.0 次/分', { exact: true }).waitFor();
  assert.ok(await 趋势面板.locator('.report-trace-heart path').count() >= 1, '心率曲线应渲染');
  assert.ok(await 趋势面板.locator('.report-trace-respiratory path').count() >= 1, '呼吸曲线应渲染');

  const 夜间事件 = 管理员页面.getByRole('region', { name: '夜间事件', exact: true });
  await 夜间事件.getByText('报告内记录的翻身与离床情况', { exact: true }).waitFor();
  await 夜间事件.getByText('5 个事件', { exact: true }).waitFor();
  await 夜间事件.getByText('离床事件 2 次', { exact: true }).waitFor();
  await 夜间事件.getByText('翻身事件 3 次', { exact: true }).waitFor();
  await 夜间事件.getByText('呼吸暂停风险', { exact: true }).waitFor();
  await 夜间事件.getByText('低', { exact: true }).waitFor();

  await 管理员页面.getByText(/生成时间 \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/).waitFor();
  await 管理员页面.getByText('监测数据仅供参考，不构成诊断依据。', { exact: true }).waitFor();
  await 断言无横向溢出(管理员页面, '1366×768 日视图');

  await 周按钮.click();
  await 身份区.getByText('统计周期：2026-11-30 至 2026-12-06', { exact: true }).waitFor();
  const 周汇总 = 期望周汇总(['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03']);
  await 管理员页面.getByRole('region', { name: '周期汇总', exact: true }).getByText('周期平均评分', { exact: true }).waitFor();
  await 管理员页面.getByText(`平均评分 ${周汇总.评分}`, { exact: true }).first().waitFor();
  await 管理员页面.getByText('共 4 份报告', { exact: true }).first().waitFor();
  const 每日报告列表 = 管理员页面.getByRole('list', { name: '每日报告', exact: true });
  const 周报告项 = 每日报告列表.getByRole('button');
  assert.equal(await 周报告项.count(), 4, '周每日报告数量应与报告份数一致');
  assert.match(await 周报告项.first().innerText(), /2026-12-03/);
  assert.match(await 周报告项.last().innerText(), /2026-11-30/);
  assert.ok(await 管理员页面.locator('.report-period-trend svg').count() >= 1, '周趋势图应渲染');

  await 每日报告列表.getByRole('button', { name: /2026-12-02/ }).click();
  await 身份区.getByText('报告日期：2026-12-02', { exact: true }).waitFor();
  assert.equal(await 日按钮.getAttribute('aria-pressed'), 'true');
  await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('70', { exact: true }).waitFor();
  await 管理员页面.getByText('呼吸率暂无采样', { exact: true }).waitFor();

  await 月按钮.click();
  await 身份区.getByText('统计月份：2026-12', { exact: true }).waitFor();
  await 管理员页面.getByLabel('选择报告月份', { exact: true }).click();
  await 管理员页面.getByRole('grid').waitFor();
  await 管理员页面.keyboard.press('Escape');
  await 管理员页面.getByText('共 3 份报告', { exact: true }).first().waitFor();
  await 输入后台日期(管理员页面.getByLabel('选择报告月份', { exact: true }), '2026-11');
  await 身份区.getByText('统计月份：2026-11', { exact: true }).waitFor();
  await 管理员页面.getByText('共 30 份报告', { exact: true }).first().waitFor();
  const 月度列表 = 管理员页面.getByRole('list', { name: '每日报告', exact: true });
  assert.equal(await 月度列表.getByRole('button').count(), 30);
  assert.match(await 月度列表.getByRole('button').first().innerText(), /2026-11-30/);
  assert.match(await 月度列表.getByRole('button').last().innerText(), /2026-11-01/);
  const 列表滚动 = await 月度列表.evaluate((元素) => ({ 高: 元素.clientHeight, 滚动高: 元素.scrollHeight }));
  assert.ok(列表滚动.滚动高 > 列表滚动.高, '月报告超过 28 天时列表应独立滚动');

  await 输入后台日期(管理员页面.getByLabel('选择报告月份', { exact: true }), '2026-03');
  await 身份区.getByText('统计月份：2026-03', { exact: true }).waitFor();
  await 管理员页面.getByRole('button', { name: '上一周期', exact: true }).click();
  await 身份区.getByText('统计月份：2026-02', { exact: true }).waitFor();
  assert.equal(await 管理员页面.getByLabel('选择报告月份', { exact: true }).inputValue(), '2026-02', '跨月回退应得到合法自然月');
  await 输入后台日期(管理员页面.getByLabel('选择报告月份', { exact: true }), '2025-01');
  await 管理员页面.getByText('该周期暂无睡眠记录', { exact: true }).waitFor();
  assert.equal(await 管理员页面.getByRole('region', { name: '周期汇总', exact: true }).count(), 0, '周期空态不得渲染零分汇总');
  await 输入后台日期(管理员页面.getByLabel('选择报告月份', { exact: true }), '2026-12');

  await 日按钮.click();
  const 日期选择 = 管理员页面.getByLabel('选择报告日期', { exact: true });
  await 输入后台日期(日期选择, '2026-11-10');
  await 身份区.getByText('报告日期：2026-11-10', { exact: true }).waitFor();
  const 单点色块 = 管理员页面.locator('.sleep-stage-segment');
  assert.equal(await 单点色块.count(), 1, '单点分期应渲染单个色块');
  const 单点宽度 = await 单点色块.evaluate((元素) => ({ 宽: 元素.getBoundingClientRect().width, 父宽: 元素.parentElement.getBoundingClientRect().width }));
  assert.ok(单点宽度.宽 >= 单点宽度.父宽 - 2, '单点色块应铺满时间轴');
  await 输入后台日期(日期选择, '2026-11-11');
  await 管理员页面.getByText('该报告暂无睡眠分期数据', { exact: true }).waitFor();
  await 输入后台日期(日期选择, '2025-01-01');
  await 管理员页面.getByText('该日暂无睡眠记录', { exact: true }).waitFor();
  assert.equal(await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).count(), 0, '日空态不得显示零分评分卡');

  await 输入后台日期(日期选择, '2026-12-03');
  await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('91', { exact: true }).waitFor();
  await 管理员页面.route('**/api/tenant/patients/*/report*', async (路由) => {
    await 路由.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ code: 'REPORT_EXTERNAL_UNAVAILABLE', message: '模拟报告接口失败' }) });
  });
  await 管理员页面.getByRole('button', { name: '下一周期', exact: true }).click();
  await 管理员页面.getByRole('alert').filter({ hasText: '模拟报告接口失败' }).waitFor();
  await 身份区.getByText('报告日期：2026-12-03', { exact: true }).waitFor();
  await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('91', { exact: true }).waitFor();
  await 管理员页面.unroute('**/api/tenant/patients/*/report*');
  await 管理员页面.getByRole('button', { name: '下一周期', exact: true }).click();
  await 管理员页面.getByText('该日暂无睡眠记录', { exact: true }).waitFor();

  await 管理员页面.setViewportSize({ width: 1024, height: 768 });
  await 输入后台日期(日期选择, '2026-12-03');
  await 管理员页面.getByRole('region', { name: '睡眠评分', exact: true }).getByText('91', { exact: true }).waitFor();
  await 断言无横向溢出(管理员页面, '1024 日视图长姓名布局');
  const 身份尺寸 = await 身份区.evaluate((元素) => ({ 宽: 元素.clientWidth, 滚动宽: 元素.scrollWidth }));
  assert.ok(身份尺寸.滚动宽 <= 身份尺寸.宽 + 1, '超长患者姓名不得撑破身份区');

  await 管理员页面.setViewportSize({ width: 1366, height: 768 });
  await 管理员页面.getByRole('button', { name: '返回患者列表', exact: true }).click();
  await 管理员页面.waitForURL((地址) => 地址.pathname === '/tenant/patients');
  const 返回地址 = new URL(管理员页面.url());
  assert.equal(返回地址.searchParams.get('name'), '超长姓名');
  assert.equal(返回地址.searchParams.get('sort'), 'name_asc');
  assert.equal(返回地址.searchParams.get('pageSize'), '2');
  assert.equal(返回地址.searchParams.get('page') ?? '1', '1');
  await 患者表格.getByRole('row', { name: new RegExp(长姓名.slice(0, 12)) }).waitFor();

  await 只读页面.goto(`/tenant/patients/${患者.id}/report`);
  await 只读页面.getByRole('heading', { level: 1, name: '睡眠报告详情', exact: true }).waitFor();
  await 只读页面.getByRole('button', { name: '日', exact: true }).waitFor();
  await 只读页面.getByRole('region', { name: '睡眠分期', exact: true }).waitFor();
  for (const 名称 of ['编辑', '解绑', '保存备注', '删除']) {
    assert.equal(await 只读页面.getByRole('button', { name: new RegExp(名称) }).count(), 0, `只读报告不得出现${名称}入口`);
  }

  console.log(`通过：${测试名称}`);
} finally {
  for (const 页面 of 额外页面) await 页面.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
