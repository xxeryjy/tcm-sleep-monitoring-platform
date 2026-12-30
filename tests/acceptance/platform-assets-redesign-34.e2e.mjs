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
const 测试名称 = 'Ticket 34：重做平台设备、患者与标签模板';
const 浏览器候选 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 长机构名 = '超长机构名称用于验证平台设备表格机构列不会截断或溢出中医馆'.slice(0, 30);
const 运营手机号 = '13800034001';
const 运营新密码 = 'Ticket34Operator1';
const 机构管理员手机号 = '13700034011';
const 机构管理员密码 = 'Ticket34Admin1';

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

async function 创建机构(上下文, baseURL, fullName, shortName, mobile) {
  const 响应 = await 上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName, shortName, contactName: '沈院长', contactMobile: mobile,
      status: 'enabled', remark: 'Ticket 34 验证',
      logo: { name: 'ticket34.png', mimeType: 'image/png', buffer: 测试Logo() },
    },
  });
  assert.equal(响应.status(), 201, `创建机构失败：${fullName}`);
  return (await JSON内容(响应)).item;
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
  assert.ok(结果.容器滚动宽 <= 结果.容器宽 + 1, `${说明}：表格容器出现横向溢出`);
  assert.ok(结果.操作右 <= 结果.容器右 + 1, `${说明}：右侧操作列被截断`);
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-34-'));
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
  const 超级页 = await 超级上下文.newPage();
  额外页面.push(超级页);

  const 甲机构 = await 创建机构(超级上下文, baseURL, 长机构名, '长名称机构', '13700034031');
  const 乙机构 = await 创建机构(超级上下文, baseURL, '运营试点中医馆', '运营试点', '13700034032');
  const 管理员创建 = await 超级上下文.request.post(`${baseURL}/api/tenants/${甲机构.id}/admins`, {
    data: { mobile: 机构管理员手机号 },
  });
  assert.equal(管理员创建.status(), 201);
  const 机构管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(机构管理员上下文.request, baseURL, 机构管理员手机号, '888888')).status(), 200);
  assert.equal((await 机构管理员上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 机构管理员密码 },
  })).status(), 200);
  assert.equal((await 接口登录(机构管理员上下文.request, baseURL, 机构管理员手机号, 机构管理员密码)).status(), 200);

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
  const 运营页 = await 运营上下文.newPage();
  额外页面.push(运营页);

  const 失败上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(失败上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 失败页 = await 失败上下文.newPage();
  额外页面.push(失败页);
  await 失败页.route('**/api/devices', (路由) => 路由.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟设备目录失败' }),
  }));
  await 失败页.goto('/devices');
  await 失败页.getByRole('alert').filter({ hasText: '模拟设备目录失败' }).waitFor();
  await 失败页.unroute('**/api/devices');
  await 失败页.getByRole('button', { name: '重新加载', exact: true }).click();
  await 失败页.getByRole('region', { name: '设备资产概览', exact: true }).waitFor();
  await 失败页.getByText('暂无设备，请先新增或批量导入', { exact: true }).waitFor();

  await 超级页.goto('/devices');
  await 超级页.getByRole('heading', { level: 1, name: '设备目录', exact: true }).waitFor();
  const 设备概览 = 超级页.getByRole('region', { name: '设备资产概览', exact: true });
  await 设备概览.getByText('设备总数 0', { exact: true }).waitFor();
  await 超级页.getByRole('button', { name: '新增设备', exact: true }).click();
  const 新增设备框 = 超级页.getByRole('dialog', { name: '新增设备', exact: true });
  await 新增设备框.getByLabel('MAC', { exact: true }).fill('E34000000001');
  await 新增设备框.getByLabel('型号', { exact: true }).fill('TCM-34-超长型号验证');
  await 新增设备框.getByLabel('设备名称', { exact: true }).fill('全局目录首台设备');
  await 新增设备框.getByRole('button', { name: '确认新增', exact: true }).click();
  await 超级页.getByText('设备已新增到全局目录', { exact: true }).waitFor();
  const 设备表格 = 超级页.getByRole('table', { name: '全局设备目录', exact: true });
  await 设备表格.getByRole('row', { name: /E34000000001/ }).waitFor();

  await 超级页.getByLabel('导入设备清单', { exact: true }).setInputFiles({
    name: 'ticket34-devices.csv', mimeType: 'text/csv',
    buffer: Buffer.from('MAC,型号,名称\nE34000000002,TCM-34-B,导入设备乙\nE34000000003,TCM-34-C,导入设备丙\n', 'utf8'),
  });
  await 超级页.getByRole('button', { name: '导入设备', exact: true }).click();
  const 导入结果 = 超级页.getByRole('region', { name: '设备导入结果', exact: true });
  await 导入结果.getByText('成功导入 2 台，忽略 0 行', { exact: true }).waitFor();
  await 设备概览.getByText('设备总数 3', { exact: true }).waitFor();

  const 数据库文件 = path.join(临时目录, 'tcm.sqlite');
  const 数据库 = new DatabaseSync(数据库文件);
  try {
    数据库.prepare('UPDATE devices SET tenant_id = ?, updated_at = ? WHERE mac = ?').run(
      甲机构.id, '2026-12-29T10:00:00.000Z', 'E34000000001',
    );
    数据库.prepare(`
      INSERT INTO patients (tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder, bound_at, recent_score, created_at, updated_at)
      VALUES (?, NULL, NULL, '平台待删患者甲', '13900034001', '待删备注甲', 0, '2026-01-01T00:00:00.000Z', 80, '2026-12-29T10:00:00.000Z', '2026-12-29T10:00:00.000Z')
    `).run(甲机构.id);
    数据库.prepare(`
      INSERT INTO patients (tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder, bound_at, recent_score, created_at, updated_at)
      VALUES (?, NULL, NULL, '平台保留患者乙', '13900034002', '乙院备注', 0, '2026-01-01T00:00:00.000Z', 82, '2026-12-29T10:00:00.000Z', '2026-12-29T10:00:00.000Z')
    `).run(乙机构.id);
    数据库.prepare(`
      INSERT INTO patients (tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder, bound_at, recent_score, created_at, updated_at)
      VALUES (?, NULL, NULL, '标签使用患者丙', '13900034003', '用于证明标签已使用', 0, '2026-01-01T00:00:00.000Z', 84, '2026-12-29T10:00:00.000Z', '2026-12-29T10:00:00.000Z')
    `).run(甲机构.id);
  } finally {
    数据库.close();
  }
  assert.equal((await 机构管理员上下文.request.get(`${baseURL}/api/tenant/abnormal-events`)).status(), 200);
  const 历史库 = new DatabaseSync(数据库文件);
  try {
    const 甲患者 = 历史库.prepare("SELECT id FROM patients WHERE name = '平台待删患者甲'").get();
    const 丙患者 = 历史库.prepare("SELECT id FROM patients WHERE name = '标签使用患者丙'").get();

    const 时间 = '2026-12-29T10:00:00.000Z';
    历史库.prepare(`
      INSERT INTO abnormal_events (
        tenant_id, patient_id, tenant_device_id, device_id, device_mac,
        rule_code, event_code, rule_name, hit_status, eval_date, source_report_id,
        occur_time, is_read, idempotency_key, evidence_json, detail, created_at, updated_at, deleted
      ) VALUES (?, ?, NULL, NULL, 'E34000000001', 'H01', '5101', '身体不适相关线索', 'HIT', '2026-12-29', NULL,
        ?, 0, 'RULE:T34:HISTORY', '{}', '平台删除前异常事件', ?, ?, 0)
    `).run(甲机构.id, 甲患者.id, 时间, 时间, 时间);
    历史库.prepare(`
      INSERT INTO reading_records (
        tenant_id, patient_id, tenant_device_id, metric, event_id,
        reader_user_id, reader_account, reader_name, read_at, created_at, updated_at
      ) VALUES (?, ?, NULL, 'H01', NULL, NULL, ?, ?, ?, ?, ?)
    `).run(甲机构.id, 甲患者.id, 机构管理员手机号, 机构管理员手机号, 时间, 时间, 时间);
    历史库.prepare(`
      INSERT INTO patient_remarks (tenant_id, patient_id, content, event_id, author_user_id, author_account, author_role, created_at, updated_at)
      VALUES (?, ?, '平台删除前独立备注', NULL, NULL, ?, 'tenant_admin', ?, ?)
    `).run(甲机构.id, 甲患者.id, 机构管理员手机号, 时间, 时间);
    历史库.prepare(`
      INSERT INTO audit_logs (actor_user_id, actor_account, actor_role, action, target_type, target_id, target_account, details_json, created_at)
      VALUES (NULL, 'fixture', 'super_admin', 'fixture.ticket34', 'patient', ?, NULL, '{}', ?)
    `).run(甲患者.id, 时间);
    const 首个标签 = 历史库.prepare('SELECT id FROM tenant_preset_tags WHERE tenant_id = ? ORDER BY id LIMIT 1').get(甲机构.id);
    历史库.prepare('UPDATE tenant_preset_tags SET used_at = ? WHERE id = ?').run(时间, 首个标签.id);
    历史库.prepare('INSERT INTO patient_preset_tags (patient_id, preset_tag_id, created_at) VALUES (?, ?, ?)').run(丙患者.id, 首个标签.id, 时间);
  } finally {
    历史库.close();
  }

  await 超级页.reload({ waitUntil: 'domcontentloaded' });
  await 超级页.getByLabel('设备关键词', { exact: true }).fill('E34000000001');
  await 选择后台选项(超级页.getByLabel('机构占用', { exact: true }), 'occupied');
  await 超级页.getByRole('button', { name: '筛选设备', exact: true }).click();
  assert.equal(await 设备表格.locator('tbody tr').count(), 1);
  await 设备表格.getByText(长机构名, { exact: true }).waitFor();
  const 长机构占用行 = 设备表格.getByRole('row', { name: /E34000000001/ });
  await 长机构占用行.getByRole('button', { name: '编辑', exact: true }).click();
  const 编辑设备框 = 超级页.getByRole('dialog', { name: '编辑设备', exact: true });
  await 编辑设备框.getByLabel('设备名称', { exact: true }).fill('全局目录首台设备已编辑');
  await 编辑设备框.getByRole('button', { name: '保存修改', exact: true }).click();
  await 超级页.getByText('设备信息已更新', { exact: true }).waitFor();
  await 断言无横向溢出(超级页, '.device-governance-wrap', '.device-governance-table', '1366 全局设备目录');

  await 超级页.getByLabel('设备关键词', { exact: true }).fill('E34000000002');
  await 选择后台选项(超级页.getByLabel('机构占用', { exact: true }), 'unoccupied');
  await 超级页.getByRole('button', { name: '筛选设备', exact: true }).click();
  const 待删设备行 = 设备表格.getByRole('row', { name: /E34000000002/ });
  await 待删设备行.getByRole('button', { name: '删除', exact: true }).click();
  let 删除设备框 = 超级页.getByRole('dialog', { name: '确认删除设备', exact: true });
  await 删除设备框.waitFor();
  await 删除设备框.getByRole('button', { name: '取消', exact: true }).click();
  await 待删设备行.waitFor();
  await 待删设备行.getByRole('button', { name: '删除', exact: true }).click();
  删除设备框 = 超级页.getByRole('dialog', { name: '确认删除设备', exact: true });
  await 删除设备框.getByRole('button', { name: '确认删除', exact: true }).click();
  await 超级页.getByText('已删除设备 E34000000002', { exact: true }).waitFor();
  assert.equal(await 设备表格.getByRole('row', { name: /E34000000002/ }).count(), 0);

  await 超级页.goto('/patients');
  const 患者概览 = 超级页.getByRole('region', { name: '平台患者概览', exact: true });
  await 患者概览.waitFor();
  await 选择后台选项(超级页.getByLabel('按机构查看', { exact: true }), String(甲机构.id));
  const 平台患者表 = 超级页.getByRole('table', { name: '平台患者列表', exact: true });
  await 平台患者表.getByRole('row', { name: /平台待删患者甲/ }).waitFor();
  await 超级页.getByLabel('患者关键词', { exact: true }).fill('待删');
  await 选择后台选项(超级页.getByLabel('设备关联', { exact: true }), 'unlinked');
  await 选择后台选项(超级页.getByLabel('连接状态', { exact: true }), 'unknown');
  await 超级页.getByRole('button', { name: '筛选患者', exact: true }).click();
  assert.equal(await 平台患者表.locator('tbody tr').count(), 1);
  await 断言无横向溢出(超级页, '.platform-patient-wrap', '.platform-patient-governance-table', '1366 平台患者表');
  await 平台患者表.getByRole('button', { name: '删除', exact: true }).click();
  let 删除患者框 = 超级页.getByRole('dialog', { name: '确认删除平台患者', exact: true });
  await 删除患者框.waitFor();
  await 删除患者框.getByRole('button', { name: '取消', exact: true }).click();
  await 平台患者表.getByRole('row', { name: /平台待删患者甲/ }).waitFor();
  await 平台患者表.getByRole('button', { name: '删除', exact: true }).click();
  删除患者框 = 超级页.getByRole('dialog', { name: '确认删除平台患者', exact: true });
  await 删除患者框.getByRole('button', { name: '确认删除', exact: true }).click();
  await 超级页.getByRole('status').filter({ hasText: '历史记录已保留' }).waitFor();
  assert.equal(await 平台患者表.getByRole('row', { name: /平台待删患者甲/ }).count(), 0);

  const 留存库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM patients WHERE name = '平台待删患者甲'").get().count), 0, '患者主档应被删除');
    const 事件 = 留存库.prepare("SELECT patient_id FROM abnormal_events WHERE detail = '平台删除前异常事件'").get();
    assert.ok(事件 && 事件.patient_id === null, '异常事件应保留并解除患者外键');
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM reading_records WHERE metric = 'H01'").get().count), 1, '阅读记录应保留');
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM patient_remarks WHERE content = '平台删除前独立备注'").get().count), 1, '备注应保留');
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action = 'fixture.ticket34'").get().count), 1, '审计日志应保留');
  } finally {
    留存库.close();
  }

  await 运营页.goto('/patients');
  await 运营页.getByRole('region', { name: '平台患者概览', exact: true }).waitFor();
  await 选择后台选项(运营页.getByLabel('按机构查看', { exact: true }), String(乙机构.id));
  await 运营页.getByRole('table', { name: '平台患者列表', exact: true }).getByRole('row', { name: /平台保留患者乙/ }).waitFor();
  await 运营页.getByRole('button', { name: '筛选患者', exact: true }).waitFor();

  await 超级页.goto('/preset-tags');
  const 标签概览 = 超级页.getByRole('region', { name: '预设标签概览', exact: true });
  await 标签概览.waitFor();
  const 模板表 = 超级页.getByRole('table', { name: '平台默认标签模板', exact: true });
  await 模板表.getByRole('row', { name: /健康/ }).waitFor();
  await 超级页.getByRole('button', { name: '新增模板标签', exact: true }).click();
  await 超级页.getByLabel('标签名称', { exact: true }).fill('验收模板');
  await 选择后台选项(超级页.getByLabel('色系', { exact: true }), 'green');
  await 超级页.getByLabel('排序', { exact: true }).fill('99');
  await 超级页.getByRole('button', { name: '保存标签', exact: true }).click();
  await 模板表.getByRole('row', { name: /验收模板/ }).waitFor();
  const 模板标签行 = 模板表.getByRole('row', { name: /验收模板/ });
  await 模板标签行.getByRole('button', { name: '编辑', exact: true }).click();
  await 超级页.getByRole('dialog', { name: '编辑平台模板标签', exact: true }).waitFor({ timeout: 3500 });
  assert.equal(new URL(超级页.url()).pathname, '/preset-tags');
  await 超级页.getByLabel('标签名称', { exact: true }).fill('验收模板已改');
  await 选择后台选项(超级页.getByLabel('色系', { exact: true }), 'red');
  await 超级页.getByRole('button', { name: '保存标签', exact: true }).click();
  await 模板表.getByRole('row', { name: /验收模板已改/ }).waitFor();

  const 丙机构 = await 创建机构(超级上下文, baseURL, '默认标签新机构', '新机构', '13700034033');
  const 丙标签响应 = await 超级上下文.request.get(`${baseURL}/api/tenants/${丙机构.id}/preset-tags`);
  const 丙标签 = (await 丙标签响应.json()).items;
  assert.ok(丙标签.some((标签) => 标签.name === '验收模板已改'), '新机构应复制最新默认标签模板');

  await 选择后台选项(超级页.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  const 机构标签表 = 超级页.getByRole('table', { name: '机构预设标签', exact: true });
  await 机构标签表.locator('tbody tr').first().waitFor();
  const 已使用行 = 机构标签表.locator('tbody tr').filter({ hasText: '已使用，仅可停用' });
  await 已使用行.waitFor();
  assert.equal(await 已使用行.getByRole('button', { name: '删除', exact: true }).count(), 0, '已使用标签不得出现删除入口');
  const 已使用标签文字 = await 已使用行.locator('td').nth(1).innerText();
  const 已使用标签编号 = (await (await 超级上下文.request.get(`${baseURL}/api/tenants/${甲机构.id}/preset-tags`)).json()).items.find((标签) => 标签.name === 已使用标签文字).id;
  assert.equal((await 超级上下文.request.delete(`${baseURL}/api/tenants/${甲机构.id}/preset-tags/${已使用标签编号}`)).status(), 409, '已使用标签不得物理删除');

  await 超级页.getByRole('button', { name: '新增机构标签', exact: true }).click();
  await 超级页.getByLabel('标签名称', { exact: true }).fill('验收机构标签');
  await 选择后台选项(超级页.getByLabel('色系', { exact: true }), 'green');
  await 超级页.getByRole('button', { name: '保存标签', exact: true }).click();
  let 机构新标签行 = 机构标签表.getByRole('row', { name: /验收机构标签/ });
  await 机构新标签行.waitFor();
  await 机构新标签行.getByRole('button', { name: '编辑', exact: true }).click();
  await 超级页.getByRole('dialog', { name: '编辑机构预设标签', exact: true }).waitFor({ timeout: 3500 });
  assert.equal(new URL(超级页.url()).pathname, '/preset-tags');
  await 超级页.getByLabel('标签名称', { exact: true }).fill('验收机构标签已改');
  await 超级页.getByRole('button', { name: '保存标签', exact: true }).click();
  机构新标签行 = 机构标签表.getByRole('row', { name: /验收机构标签已改/ });
  await 机构新标签行.waitFor();
  await 机构新标签行.getByRole('button', { name: '停用', exact: true }).click();
  await 超级页.getByText('标签已停用', { exact: true }).waitFor();
  await 机构新标签行.getByText('停用', { exact: true }).waitFor();
  await 机构新标签行.getByRole('button', { name: '启用', exact: true }).click();
  await 超级页.getByText('标签已启用', { exact: true }).waitFor();
  await 机构新标签行.getByRole('button', { name: '删除', exact: true }).click();
  await 超级页.getByText('标签已删除', { exact: true }).waitFor();
  assert.equal(await 机构标签表.getByRole('row', { name: /验收机构标签已改/ }).count(), 0);

  await 选择后台选项(超级页.getByLabel('选择机构', { exact: true }), String(乙机构.id));
  await 机构标签表.locator('tbody tr').first().waitFor();
  assert.equal(await 机构标签表.getByRole('row', { name: /验收机构标签已改/ }).count(), 0, '机构标签不得跨机构串用');
  await 选择后台选项(超级页.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  await 机构标签表.locator('tbody tr').first().waitFor();
  const 回滚目标行 = 机构标签表.locator('tbody tr').filter({ hasText: '启用' }).first();
  const 回滚标签名 = await 回滚目标行.locator('td').nth(1).innerText();
  await 超级页.route('**/api/tenants/*/preset-tags/*', (路由) => 路由.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟标签更新失败' }),
  }));
  await 回滚目标行.getByRole('button', { name: '停用', exact: true }).click();
  await 超级页.getByRole('alert').filter({ hasText: '模拟标签更新失败' }).waitFor();
  await 超级页.unroute('**/api/tenants/*/preset-tags/*');
  const 回滚后行 = 机构标签表.getByRole('row', { name: new RegExp(回滚标签名) });
  await 回滚后行.getByText('启用', { exact: true }).waitFor();
  assert.equal(await 回滚后行.getByRole('button', { name: '停用', exact: true }).count(), 1, '更新失败后标签状态应保持启用');

  assert.equal((await 机构管理员上下文.request.post(`${baseURL}/api/platform/preset-tags/template`, {
    data: { name: '越权模板', color: 'red', sortOrder: 100, enabled: true },
  })).status(), 403, '机构管理员不得维护平台默认标签模板');
  assert.equal((await 机构管理员上下文.request.post(`${baseURL}/api/tenants/${甲机构.id}/preset-tags`, {
    data: { name: '越权机构标签', color: 'red', sortOrder: 100, enabled: true },
  })).status(), 403, '机构管理员不得直接维护平台机构预设标签');

  await 运营页.goto('/preset-tags');
  await 运营页.getByRole('region', { name: '预设标签概览', exact: true }).waitFor();
  await 运营页.getByRole('table', { name: '平台默认标签模板', exact: true }).waitFor();
  await 运营页.getByRole('table', { name: '机构预设标签', exact: true }).waitFor();

  await 运营页.goto('/devices');
  await 运营页.getByRole('region', { name: '设备资产概览', exact: true }).waitFor();
  await 运营页.getByRole('button', { name: '新增设备', exact: true }).waitFor();
  await 运营页.getByLabel('导入设备清单', { exact: true }).waitFor();
  assert.equal(await 运营页.getByRole('button', { name: /删除/ }).count(), 0, '平台运营人员不得出现删除设备入口');

  console.log(`通过：${测试名称}`);
} finally {
  for (const 页面 of 额外页面) await 页面.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
