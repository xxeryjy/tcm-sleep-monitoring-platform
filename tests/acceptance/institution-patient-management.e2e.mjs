import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 12：机构患者档案维护、筛选与删除';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 在线MAC = 'A12000000001';
const 离线MAC = 'A12000000002';
const 未知MAC = 'A12000000003';
const 归档手机号 = '13800012001';
const 在线手机号 = '13800012002';
const 离线手机号 = '13800012003';
const 管理员手机号 = '13700012011';
const 其他机构管理员手机号 = '13700012012';
const 普通账号手机号 = '13700012021';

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

function 启动服务(port, dataDir, 外部契约文件) {
  const child = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      DATA_DIR: dataDir,
      TCM_EXTERNAL_BINDING_SOURCE: 外部契约文件,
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
      shortName: '清和',
      contactName: '周主任',
      contactMobile: 联系人手机号,
      status: 'enabled',
      remark: 'Ticket 12 患者档案验证',
      logo: {
        name: 'ticket12-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, '应能创建机构夹具');
  return (await response.json()).item;
}

async function 创建机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 管理员 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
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

async function 准备普通账号上下文(浏览器, baseURL, 管理员上下文, 手机号) {
  const 创建响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构普通账号夹具');
  const 账号 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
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

async function 写入外部契约(文件, devices) {
  const 原文 = `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`;
  await writeFile(文件, 原文, 'utf8');
  return 原文;
}

async function 获取患者列表(上下文, 查询 = '') {
  return await 上下文.request.get(`${baseURL}/api/tenant/patients${查询}`);
}

let 浏览器;
let 服务;
let baseURL;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket12-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入外部契约(外部契约文件, [
    {
      id: 1201,
      mac: 在线MAC,
      userId: 1201,
      mobile: 归档手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-03-01T00:00:00.000Z',
    },
    {
      id: 1202,
      mac: 离线MAC,
      userId: 1202,
      mobile: 离线手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2026-03-02T00:00:00.000Z',
    },
  ]);

  服务 = 启动服务(端口, 数据目录, 外部契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);

  const 机构 = await 创建机构(超级管理员上下文.request, baseURL, '清和堂机构患者管理验证中心', '13700012001');
  const 其他机构 = await 创建机构(超级管理员上下文.request, baseURL, '仁和堂跨机构隔离验证中心', '13700012002');
  const { 上下文: 管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构,
    管理员手机号,
  );
  const { 上下文: 其他管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    其他机构,
    其他机构管理员手机号,
  );
  const { 上下文: 普通账号上下文 } = await 准备普通账号上下文(
    浏览器,
    baseURL,
    管理员上下文,
    普通账号手机号,
  );

  for (const [mac, 名称] of [
    [在线MAC, '患者在线设备'],
    [离线MAC, '患者离线设备'],
    [未知MAC, '患者未知状态设备'],
  ]) {
    const 设备响应 = await 超级管理员上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-12', name: 名称 },
    });
    assert.equal(设备响应.status(), 201, `应能创建设备 ${mac}`);
  }

  const 导入响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket-12-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(`MAC\n${在线MAC}\n${离线MAC}\n${未知MAC}\n`, 'utf8'),
      },
    },
  });
  assert.equal(导入响应.status(), 200, '应能导入 Ticket 12 设备夹具');

  // 通过真实外部换绑路径产生一条与本机构设备历史档案：旧档案保留但不再关联设备。
  await 写入外部契约(外部契约文件, [
    {
      id: 1203,
      mac: 在线MAC,
      userId: 1203,
      mobile: 在线手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-03-04T00:00:00.000Z',
    },
    {
      id: 1204,
      mac: 离线MAC,
      userId: 1204,
      mobile: 离线手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2026-03-02T00:00:00.000Z',
    },
  ]);
  const 设备读取响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(设备读取响应.status(), 200);
  const 设备读取 = await 设备读取响应.json();
  const 在线设备 = 设备读取.items.find((项) => 项.mac === 在线MAC);
  const 离线设备 = 设备读取.items.find((项) => 项.mac === 离线MAC);
  const 未知设备 = 设备读取.items.find((项) => 项.mac === 未知MAC);
  assert.ok(在线设备?.patient?.id && 离线设备?.patient?.id && 未知设备?.patient?.id);

  const 在线患者编号 = 在线设备.patient.id;
  const 离线患者编号 = 离线设备.patient.id;
  const 未知患者编号 = 未知设备.patient.id;

  const 前置列表响应 = await 获取患者列表(管理员上下文);
  assert.equal(前置列表响应.status(), 200, '机构管理员应能读取本机构患者列表');
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  let 归档患者编号;
  try {
    归档患者编号 = 数据库.prepare(`
      SELECT id FROM patients
      WHERE tenant_id = ? AND mobile = ? AND tenant_device_id IS NULL
    `).get(机构.id, 归档手机号)?.id;
    assert.ok(归档患者编号, '换绑后应保留不再关联设备的旧患者档案');

    数据库.prepare(`
      UPDATE patients
      SET name = ?, remark = ?, recent_score = ?, bound_at = ?, created_at = ?, updated_at = ?
      WHERE id = ?
    `).run('B-在线', '', 92.5, '2026-03-04T00:00:00.000Z', '2026-03-04T00:00:00.000Z', '2026-03-04T00:00:00.000Z', 在线患者编号);
    数据库.prepare(`
      UPDATE patients
      SET name = ?, remark = ?, recent_score = ?, bound_at = ?, created_at = ?, updated_at = ?
      WHERE id = ?
    `).run('C-离线', '', 78, '2026-03-02T00:00:00.000Z', '2026-03-02T00:00:00.000Z', '2026-03-02T00:00:00.000Z', 离线患者编号);
    数据库.prepare(`
      UPDATE patients
      SET name = ?, remark = ?, recent_score = ?, bound_at = NULL, created_at = ?, updated_at = ?
      WHERE id = ?
    `).run('A-未知', '', 60, '2026-03-03T00:00:00.000Z', '2026-03-03T00:00:00.000Z', 未知患者编号);
    数据库.prepare(`
      UPDATE patients
      SET name = ?, remark = ?, recent_score = ?, bound_at = ?, created_at = ?, updated_at = ?
      WHERE id = ?
    `).run('D-归档', '历史归档备注', 55, '2026-03-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z', '2026-03-01T00:00:00.000Z', 归档患者编号);
  } finally {
    数据库.close();
  }

  // 1. 列表、统计、筛选、默认排序、姓名/评分排序和分页。
  const 列表响应 = await 获取患者列表(管理员上下文);
  assert.equal(列表响应.status(), 200, '机构管理员应能读取本机构患者列表');
  const 初始列表 = await 读取JSON(列表响应);
  assert.equal(初始列表.summary.total, 4, '患者列表应返回本机构全部档案总数');
  assert.equal(初始列表.summary.linked, 3, '患者列表应统计当前关联设备的档案数');
  assert.equal(初始列表.summary.unlinked, 1, '患者列表应统计未关联设备的历史档案数');
  assert.deepEqual(
    初始列表.items.map((项) => 项.name),
    ['B-在线', 'C-离线', 'D-归档', 'A-未知'],
    '默认应按绑定时间降序，未绑定占位档案排在已绑定档案之后',
  );
  assert.equal(初始列表.items[0].onlineStatus, 'online', '在线设备关联患者应显示在线');
  assert.equal(初始列表.items[0].deviceMac, 在线MAC);
  assert.equal(初始列表.items[1].onlineStatus, 'offline', '离线设备关联患者应显示离线');
  assert.equal(初始列表.items[2].deviceLinked, false, '历史档案应明确标记未关联设备');
  assert.equal(初始列表.items[3].onlineStatus, 'unknown', '无外部绑定记录时状态应为未知');
  assert.equal(初始列表.degraded, false);
  assert.equal(初始列表.externalData?.status, 'ok');

  async function 断言筛选(查询, 预期姓名) {
    const 响应 = await 获取患者列表(管理员上下文, `?${查询}`);
    assert.equal(响应.status(), 200, `筛选 ${查询} 应成功`);
    const 数据 = await 读取JSON(响应);
    assert.deepEqual(数据.items.map((项) => 项.name), 预期姓名, `筛选 ${查询} 结果不正确`);
  }

  await 断言筛选(`name=${encodeURIComponent('B-在线')}`, ['B-在线']);
  await 断言筛选(`mobile=${离线手机号}`, ['C-离线']);
  await 断言筛选(`mac=${在线MAC}`, ['B-在线']);
  await 断言筛选('deviceLinked=unlinked', ['D-归档']);
  await 断言筛选('onlineStatus=online', ['B-在线']);
  await 断言筛选('onlineStatus=offline', ['C-离线']);
  await 断言筛选('onlineStatus=unknown', ['A-未知']);

  const 姓名排序 = await 读取JSON(await 获取患者列表(管理员上下文, '?sort=name_asc'));
  assert.deepEqual(姓名排序.items.map((项) => 项.name), ['A-未知', 'B-在线', 'C-离线', 'D-归档']);
  const 评分排序 = await 读取JSON(await 获取患者列表(管理员上下文, '?sort=recentScore_desc'));
  assert.deepEqual(评分排序.items.map((项) => 项.name), ['B-在线', 'C-离线', 'A-未知', 'D-归档']);

  const 第一页 = await 读取JSON(await 获取患者列表(管理员上下文, '?page=1&pageSize=2'));
  assert.equal(第一页.items.length, 2, '分页第一页应返回指定数量');
  assert.equal(第一页.page, 1);
  assert.equal(第一页.pageSize, 2);
  assert.equal(第一页.totalPages, 2);
  assert.deepEqual(第一页.items.map((项) => 项.name), ['B-在线', 'C-离线']);
  const 第二页 = await 读取JSON(await 获取患者列表(管理员上下文, '?page=2&pageSize=2'));
  assert.deepEqual(第二页.items.map((项) => 项.name), ['D-归档', 'A-未知'], '分页第二页应返回剩余档案');

  // 2. API 编辑姓名和备注；手机号无论是否变化都不可写。
  const 手机号写入响应 = await 管理员上下文.request.patch(
    `${baseURL}/api/tenant/patients/${离线患者编号}`,
    { data: { mobile: 离线手机号 } },
  );
  assert.equal(手机号写入响应.status(), 403, '手机号必须保持只读');
  assert.equal((await 读取JSON(手机号写入响应)).code, 'PATIENT_MOBILE_READONLY');

  const 越权编辑响应 = await 其他管理员上下文.request.patch(
    `${baseURL}/api/tenant/patients/${离线患者编号}`,
    { data: { name: '跨机构越权修改' } },
  );
  assert.equal(越权编辑响应.status(), 404, '其他机构不得编辑本机构患者');

  const 编辑响应 = await 管理员上下文.request.patch(
    `${baseURL}/api/tenant/patients/${离线患者编号}`,
    { data: { name: 'C-离线-已编辑', remark: '首次随访备注' } },
  );
  assert.equal(编辑响应.status(), 200, '机构管理员应能编辑患者姓名和备注');
  const 编辑后 = await 读取JSON(编辑响应);
  assert.equal(编辑后.item.name, 'C-离线-已编辑');
  assert.equal(编辑后.item.remark, '首次随访备注');
  assert.equal(编辑后.item.mobile, 离线手机号, '编辑不得改变患者手机号');

  const 刷新后列表 = await 读取JSON(await 获取患者列表(管理员上下文, `?mobile=${离线手机号}`));
  assert.equal(刷新后列表.items[0].name, 'C-离线-已编辑', '编辑结果应在后续读取中保留');
  assert.equal(刷新后列表.items[0].remark, '首次随访备注');

  // 3. 普通账号只读：可读列表，页面无写入口，直接写接口被拒绝。
  const 普通列表响应 = await 获取患者列表(普通账号上下文);
  assert.equal(普通列表响应.status(), 200, '机构普通账号应能只读查看患者列表');
  const 普通页面 = await 普通账号上下文.newPage();
  await 普通页面.goto('/tenant/patients', { waitUntil: 'domcontentloaded' });
  await 普通页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  const 普通表格 = 普通页面.getByRole('table', { name: '患者列表', exact: true });
  await 普通表格.getByRole('row', { name: /C-离线-已编辑/ }).waitFor();
  assert.equal(await 普通表格.getByRole('button', { name: /^(编辑|删除)$/ }).count(), 0, '普通账号不得看到编辑或删除患者入口');
  const 普通编辑响应 = await 普通账号上下文.request.patch(
    `${baseURL}/api/tenant/patients/${在线患者编号}`,
    { data: { name: '普通账号不应修改' } },
  );
  assert.equal(普通编辑响应.status(), 403, '普通账号编辑患者必须被拒绝');
  const 普通删除响应 = await 普通账号上下文.request.delete(
    `${baseURL}/api/tenant/patients/${在线患者编号}`,
  );
  assert.equal(普通删除响应.status(), 403, '普通账号删除患者必须被拒绝');

  // 4. 页面编辑并刷新持久化，编辑区不得出现可写手机号输入框。
  const 管理页面 = await 管理员上下文.newPage();
  await 管理页面.goto('/tenant/patients', { waitUntil: 'domcontentloaded' });
  await 管理页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  const 管理表格 = 管理页面.getByRole('table', { name: '患者列表', exact: true });
  assert.match(await 管理表格.locator('tbody tr').first().innerText(), /B-在线/, '页面默认首行应按绑定时间展示最新绑定档案');
  await 管理页面.setViewportSize({ width: 1366, height: 768 });
  const 患者表格布局 = await 管理表格.locator('xpath=..').evaluate((元素) => ({
    scrollWidth: 元素.scrollWidth,
    clientWidth: 元素.clientWidth,
  }));
  assert.ok(
    患者表格布局.scrollWidth <= 患者表格布局.clientWidth,
    '1366×768 下患者列表七类核心信息和操作区应完整可见，不得依赖横向滚动',
  );
  await 管理页面.setViewportSize({ width: 1440, height: 1000 });
  const 统计区 = 管理页面.getByLabel('患者统计', { exact: true });
  await 统计区.getByText('总数 4', { exact: true }).waitFor();
  await 统计区.getByText('关联设备 3', { exact: true }).waitFor();
  await 统计区.getByText('未关联设备 1', { exact: true }).waitFor();

  const 离线行 = 管理表格.getByRole('row', { name: /C-离线-已编辑/ });
  await 离线行.getByRole('button', { name: '编辑', exact: true }).click();
  const 编辑面板 = 管理页面.getByRole('dialog', { name: '编辑患者档案', exact: true });
  await 编辑面板.waitFor({ timeout: 3500 });
  await 编辑面板.getByText('C-离线-已编辑', { exact: true }).waitFor();
  const 原列表地址 = 管理页面.url();
  await 编辑面板.getByLabel('备注', { exact: true }).fill('未保存的备注');
  await 编辑面板.getByRole('button', { name: '取消', exact: true }).click();
  const 放弃确认 = 管理页面.getByRole('dialog', { name: '放弃未保存的修改？', exact: true });
  await 放弃确认.getByRole('button', { name: '继续编辑', exact: true }).click();
  assert.equal(await 编辑面板.getByLabel('备注', { exact: true }).inputValue(), '未保存的备注');
  await 编辑面板.getByRole('button', { name: '取消', exact: true }).click();
  await 放弃确认.getByRole('button', { name: '放弃修改', exact: true }).click();
  await 编辑面板.waitFor({ state: 'hidden' });
  assert.equal(管理页面.url(), 原列表地址, '关闭编辑保留列表地址与分页筛选');
  await 离线行.getByRole('button', { name: 'C-离线-已编辑', exact: true }).click();
  const 资料抽屉 = 管理页面.getByRole('dialog', { name: '患者资料', exact: true });
  await 资料抽屉.getByRole('button', { name: '编辑档案', exact: true }).click();
  await 资料抽屉.waitFor({ state: 'hidden' });
  await 编辑面板.waitFor();
  assert.notEqual(await 编辑面板.getByLabel('备注', { exact: true }).inputValue(), '未保存的备注');
  await 编辑面板.getByLabel('患者姓名', { exact: true }).fill('C-离线-页面编辑');
  await 编辑面板.getByLabel('备注', { exact: true }).fill('页面保存后的随访备注');
  await 编辑面板.getByText(`手机号（只读）：${离线手机号}`, { exact: true }).waitFor();
  assert.equal(await 编辑面板.getByRole('textbox', { name: /手机号/ }).count(), 0, '编辑区不得提供可写手机号输入框');
  const 资料接口 = `**/api/tenant/patients/${离线患者编号}`;
  await 管理页面.route(资料接口, (route) => route.request().method() === 'PATCH' ? route.fulfill({
    status: 503,
    json: { message: '暂时无法保存，请重试' },
  }) : route.continue());
  await 编辑面板.getByRole('button', { name: '保存资料', exact: true }).click();
  await 编辑面板.getByRole('alert').filter({ hasText: '暂时无法保存，请重试' }).waitFor();
  assert.equal(await 编辑面板.getByLabel('患者姓名', { exact: true }).inputValue(), 'C-离线-页面编辑');
  assert.equal(await 编辑面板.getByLabel('备注', { exact: true }).inputValue(), '页面保存后的随访备注');
  await 管理页面.unroute(资料接口);
  await 编辑面板.getByRole('button', { name: '保存资料', exact: true }).click();
  await 管理页面.getByText('患者档案已保存', { exact: true }).waitFor();
  await 管理表格.getByRole('row', { name: /C-离线-页面编辑/ }).getByText('页面保存后的随访备注', { exact: true }).waitFor();

  // 5. 页面筛选、排序和分页控件走真实用户路径。
  await 管理页面.getByLabel('按姓名筛选', { exact: true }).fill('B-在线');
  await 管理页面.getByRole('button', { name: '查询', exact: true }).click();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor({ state: 'detached' });
  assert.equal(await 管理表格.locator('tbody tr').count(), 1, '页面姓名筛选应只显示匹配患者');
  await 管理页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor();
  await 选择后台选项(管理页面.getByLabel('设备关联', { exact: true }), 'unlinked');
  await 管理页面.getByRole('button', { name: '查询', exact: true }).click();
  await 管理表格.getByRole('row', { name: /B-在线/ }).waitFor({ state: 'detached' });
  assert.equal(await 管理表格.locator('tbody tr').count(), 1, '页面设备关联筛选应显示未关联历史档案');
  await 管理页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 管理表格.getByRole('row', { name: /B-在线/ }).waitFor();
  await 选择后台选项(管理页面.getByLabel('连接状态', { exact: true }), 'offline');
  await 管理页面.getByRole('button', { name: '查询', exact: true }).click();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor({ state: 'detached' });
  await 管理表格.getByRole('row', { name: /C-离线-页面编辑/ }).waitFor();
  await 管理页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor();

  await 选择后台选项(管理页面.getByLabel('患者排序', { exact: true }), 'name_asc');
  await 选择后台选项(管理页面.getByLabel('每页数量', { exact: true }), '2');
  await 管理页面.getByText('第 1 / 2 页', { exact: true }).waitFor();
  assert.match(await 管理表格.locator('tbody tr').first().innerText(), /A-未知/, '页面按姓名升序时首行应为 A-未知');
  assert.equal(await 管理表格.locator('tbody tr').count(), 2, '页面分页应限制每页条数');
  await 管理页面.getByRole('button', { name: '下一页', exact: true }).click();
  await 管理页面.getByText('第 2 / 2 页', { exact: true }).waitFor();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor();

  // 6. 删除前写入异常、阅读和审计夹具，再通过页面删除患者，验证只移除档案本身。
  const 留存数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    留存数据库.exec(`
      CREATE TABLE abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        detail TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
      CREATE TABLE reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        metric TEXT NOT NULL,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
    `);
    留存数据库.prepare(`
      INSERT INTO abnormal_events (tenant_id, patient_id, tenant_device_id, detail)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 离线患者编号, 离线设备.id, '删除前异常事件');
    留存数据库.prepare(`
      INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 离线患者编号, 离线设备.id, '删除前阅读记录');
    const 时间 = new Date().toISOString();
    留存数据库.prepare(`
      INSERT INTO audit_logs (
        actor_user_id, actor_account, actor_role, action, target_type,
        target_id, target_account, details_json, created_at
      ) VALUES (NULL, 'fixture', 'super_admin', 'fixture.ticket12', 'patient', ?, NULL, ?, ?)
    `).run(离线患者编号, JSON.stringify({ preserved: true }), 时间);
  } finally {
    留存数据库.close();
  }

  const 删除前外部契约 = await readFile(外部契约文件, 'utf8');
  const 删除前平台设备 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  const 删除前设备目录项 = 删除前平台设备.items.find((项) => 项.mac === 离线MAC);
  assert.ok(删除前设备目录项?.id, '删除前应能读取真实设备目录项');

  await 选择后台选项(管理页面.getByLabel('患者排序', { exact: true }), 'boundAt_desc');
  await 选择后台选项(管理页面.getByLabel('每页数量', { exact: true }), '10');
  await 管理页面.getByLabel('按姓名筛选', { exact: true }).fill('C-离线-页面编辑');
  await 管理页面.getByRole('button', { name: '查询', exact: true }).click();
  const 待删除行 = 管理表格.getByRole('row', { name: /C-离线-页面编辑/ });
  const 删除请求 = [];
  管理页面.on('request', (request) => {
    if (request.method() === 'DELETE' && new URL(request.url()).pathname === `/api/tenant/patients/${离线患者编号}`) 删除请求.push(request);
  });
  const 删除确认 = 管理页面.getByRole('dialog', { name: '删除患者档案', exact: true });
  await 待删除行.getByRole('button', { name: '更多操作', exact: true }).click();
  await 管理页面.getByRole('menuitem', { name: '删除', exact: true }).click();
  await 删除确认.getByText(/C-离线-页面编辑.*历史异常/).waitFor();
  assert.equal(删除请求.length, 0, '打开确认不得删除患者');
  await 删除确认.getByRole('button', { name: '取消', exact: true }).click();
  await 删除确认.waitFor({ state: 'hidden' });
  await 待删除行.waitFor();
  assert.equal(删除请求.length, 0, '取消不得删除患者');
  await 待删除行.getByRole('button', { name: '更多操作', exact: true }).click();
  await 管理页面.getByRole('menuitem', { name: '删除', exact: true }).click();
  await 删除确认.getByRole('button', { name: '确认删除', exact: true }).click();
  await 管理页面.getByText(`已删除患者 ${离线患者编号}，历史记录已保留`, { exact: true }).waitFor();
  assert.equal(删除请求.length, 1, '确认后仅删除一次');
  await 管理页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 管理表格.getByRole('row', { name: /D-归档/ }).waitFor();
  await 统计区.getByText('总数 3', { exact: true }).waitFor();
  await 统计区.getByText('关联设备 2', { exact: true }).waitFor();
  await 统计区.getByText('未关联设备 1', { exact: true }).waitFor();

  const 删除响应 = await 管理员上下文.request.delete(`${baseURL}/api/tenant/patients/${离线患者编号}`);
  assert.equal(删除响应.status(), 404, '重复删除已移除患者应返回不存在');
  const 页面已删除响应 = await 获取患者列表(管理员上下文, `?mobile=${离线手机号}`);
  assert.equal((await 读取JSON(页面已删除响应)).items.length, 0, '页面删除后患者档案不应再出现在列表');
  const 留存验证数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM patients WHERE id = ?').get(离线患者编号).count,
      0,
      '删除患者应移除患者档案本身',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE detail = ?').get('删除前异常事件').count,
      1,
      '删除患者不得删除历史异常事件',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT patient_id FROM abnormal_events WHERE detail = ?').get('删除前异常事件').patient_id,
      null,
      '异常事件应解除患者外键但继续留存',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE metric = ?').get('删除前阅读记录').count,
      1,
      '删除患者不得删除历史阅读记录',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT patient_id FROM reading_records WHERE metric = ?').get('删除前阅读记录').patient_id,
      null,
      '阅读记录应解除患者外键但继续留存',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM audit_logs WHERE action = ?').get('fixture.ticket12').count,
      1,
      '删除患者不得删除历史审计日志',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM patient_remarks WHERE content = ?').get('页面保存后的随访备注').count,
      1,
      '删除患者后独立备注记录应继续永久保留',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM devices WHERE id = ? AND tenant_id = ?').get(删除前设备目录项.id, 机构.id).count,
      1,
      '删除患者不得影响真实设备及其机构归属',
    );
    assert.equal(
      留存验证数据库.prepare('SELECT COUNT(*) AS count FROM tenant_devices WHERE id = ?').get(离线设备.id).count,
      1,
      '删除患者不得删除机构设备记录',
    );
  } finally {
    留存验证数据库.close();
  }

  assert.equal(await readFile(外部契约文件, 'utf8'), 删除前外部契约, '删除患者不得改写用户侧设备绑定关系');
  const 删除后平台设备 = await (await 超级管理员上下文.request.get(`${baseURL}/api/devices`)).json();
  assert.equal(
    删除后平台设备.items.find((项) => 项.mac === 离线MAC)?.tenantId,
    机构.id,
    '删除患者不影响真实设备在平台目录中的机构归属',
  );

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
