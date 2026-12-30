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
const 测试名称 = 'Ticket 35：重做平台异常规则、账号与操作审计';
const 浏览器候选 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 运营手机号 = '13800035001';
const 运营密码 = 'Ticket35Operator1';
const 机构资料 = [
  ['和济堂规则验证中医馆', '和济堂', '13700035031'],
  ['明德规则验证中医馆', '明德', '13700035032'],
];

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

function 启动服务(端口, 数据目录) {
  const 子进程 = spawn(process.execPath, [服务入口], {
    cwd: 根目录,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(端口), DATA_DIR: 数据目录, NODE_ENV: 'test' },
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
    try { if ((await fetch(`${baseURL}/api/health`)).ok) return; } catch { /* 等待 */ }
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

async function 创建机构(上下文, baseURL, 资料) {
  const [fullName, shortName, contactMobile] = 资料;
  const 响应 = await 上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName, shortName, contactName: '沈院长', contactMobile,
      status: 'enabled', remark: 'Ticket 35 验证',
      logo: { name: 'ticket35.png', mimeType: 'image/png', buffer: 测试Logo() },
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
  assert.ok(结果.容器滚动宽 <= 结果.容器宽 + 1, `${说明}：表格容器横向溢出`);
  assert.ok(结果.操作右 <= 结果.容器右 + 1, `${说明}：右侧操作列被截断`);
}

const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-35-'));
let 服务;
let 浏览器;
const 额外页面 = [];
try {
  const 端口 = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${端口}`;
  服务 = 启动服务(端口, 临时目录);
  await 等待服务(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 }, locale: 'zh-CN' });
  const 登录响应 = await 接口登录(超级上下文.request, baseURL, 'admin', 'admin123');
  assert.equal(登录响应.status(), 200);
  const 当前管理员 = (await 登录响应.json()).user;
  const 超级页 = await 超级上下文.newPage();
  额外页面.push(超级页);

  await 超级页.goto('/audit-logs');
  const 审计概览 = 超级页.getByRole('region', { name: '操作审计概览', exact: true });
  await 审计概览.getByText('审计记录 0', { exact: true }).waitFor();
  await 超级页.getByText('暂无操作审计', { exact: true }).waitFor();

  await 超级页.goto('/abnormal-rules');
  await 超级页.getByText('暂无机构，请先创建机构后再配置异常规则', { exact: true }).waitFor();
  const 空规则概览 = 超级页.getByRole('region', { name: '异常规则治理概览', exact: true });
  await 空规则概览.getByText('规则总数 0', { exact: true }).waitFor();

  const 甲机构 = await 创建机构(超级上下文, baseURL, 机构资料[0]);
  const 乙机构 = await 创建机构(超级上下文, baseURL, 机构资料[1]);

  const 运营创建 = await 超级上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 运营手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(运营创建.status(), 201);
  for (let 索引 = 0; 索引 < 11; 索引 += 1) {
    const 响应 = await 超级上下文.request.post(`${baseURL}/api/platform-users`, {
      data: {
        mobile: `138000351${String(索引).padStart(2, '0')}`,
        role: 索引 % 3 === 0 ? 'super_admin' : 'platform_operator',
        status: 索引 === 10 ? 'disabled' : 'enabled',
      },
    });
    assert.equal(响应.status(), 201);
  }
  const 全部账号响应 = await 超级上下文.request.get(`${baseURL}/api/platform-users`);
  const 全部账号 = (await 全部账号响应.json()).items;
  const 冻结夹具账号 = 全部账号.find((账号) => 账号.mobile === '13800035110');

  const 运营上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, '888888')).status(), 200);
  assert.equal((await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 运营密码 },
  })).status(), 200);
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营手机号, 运营密码)).status(), 200);
  const 运营页 = await 运营上下文.newPage();
  额外页面.push(运营页);

  const 数据库文件 = path.join(临时目录, 'tcm.sqlite');
  const 数据库 = new DatabaseSync(数据库文件);
  try {
    const 时间 = '2026-12-29T10:00:00.000Z';
    数据库.exec(`
      CREATE TABLE IF NOT EXISTS abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, patient_id INTEGER,
        tenant_device_id INTEGER, device_id INTEGER, device_mac TEXT NOT NULL,
        rule_code TEXT NOT NULL, event_code TEXT NOT NULL, rule_name TEXT NOT NULL,
        hit_status TEXT NOT NULL, eval_date TEXT NOT NULL, source_report_id INTEGER,
        occur_time TEXT NOT NULL, is_read INTEGER NOT NULL DEFAULT 0, idempotency_key TEXT NOT NULL,
        evidence_json TEXT NOT NULL, detail TEXT NOT NULL, created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT, tenant_id INTEGER NOT NULL, patient_id INTEGER,
        tenant_device_id INTEGER, metric TEXT NOT NULL DEFAULT '', event_id INTEGER,
        reader_user_id INTEGER, reader_account TEXT, reader_name TEXT, read_at TEXT,
        created_at TEXT, updated_at TEXT
      );
    `);
    const 备注字段 = new Set(数据库.prepare('PRAGMA table_info(patient_remarks)').all().map((项) => 项.name));
    for (const [字段, 类型] of [
      ['event_id', 'INTEGER'],
      ['author_user_id', 'INTEGER'],
      ['author_account', 'TEXT'],
      ['author_role', 'TEXT'],
    ]) {
      if (!备注字段.has(字段)) 数据库.exec(`ALTER TABLE patient_remarks ADD COLUMN ${字段} ${类型}`);
    }
    const 事件编号 = Number(数据库.prepare(`
      INSERT INTO abnormal_events (
        tenant_id, patient_id, tenant_device_id, device_id, device_mac, rule_code, event_code,
        rule_name, hit_status, eval_date, source_report_id, occur_time, is_read,
        idempotency_key, evidence_json, detail, created_at, updated_at, deleted
      ) VALUES (?, NULL, NULL, NULL, 'E35000000001', 'H01', '5101', '身体不适相关线索',
        'HIT', '2026-12-29', NULL, ?, 0, 'RULE:T35:HISTORY', '{}', '关闭规则前历史事件', ?, ?, 0)
    `).run(甲机构.id, 时间, 时间, 时间).lastInsertRowid);
    数据库.prepare(`
      INSERT INTO reading_records (tenant_id, patient_id, tenant_device_id, metric, event_id,
        reader_user_id, reader_account, reader_name, read_at, created_at, updated_at)
      VALUES (?, NULL, NULL, 'H01', ?, NULL, 'fixture', 'Fixture', ?, ?, ?)
    `).run(甲机构.id, 事件编号, 时间, 时间, 时间);
    数据库.prepare(`
      INSERT INTO patient_remarks (tenant_id, patient_id, content, event_id, author_user_id, author_account, author_role, created_at, updated_at)
      VALUES (?, NULL, '关闭规则前历史备注', ?, NULL, 'fixture', 'tenant_admin', ?, ?)
    `).run(甲机构.id, 事件编号, 时间, 时间);
    数据库.prepare(`
      INSERT INTO audit_logs (actor_user_id, actor_account, actor_role, action, target_type, target_id, target_account, details_json, created_at)
      VALUES (NULL, 'fixture', 'platform_operator', 'fixture.long_change', 'tenant', ?, '超长操作对象名称用于验证审计表格换行', ?, ?)
    `).run(
      甲机构.id,
      JSON.stringify({ note: `超长变更内容${'甲乙丙丁'.repeat(80)}结束标记`, before: '启用', after: '停用' }),
      时间,
    );
  } finally {
    数据库.close();
  }

  await 超级页.reload({ waitUntil: 'domcontentloaded' });
  await 选择后台选项(超级页.getByLabel('选择机构', { exact: true }), String(甲机构.id));
  const 规则概览 = 超级页.getByRole('region', { name: '异常规则治理概览', exact: true });
  await 规则概览.getByText('规则总数 14', { exact: true }).waitFor();
  await 规则概览.getByText('固定目录 H01～H14', { exact: true }).waitFor();
  assert.equal(await 超级页.locator('.abnormal-rule-card').count(), 14, '固定规则目录应恰好 14 条');
  assert.equal(await 超级页.getByRole('button', { name: /新增规则|删除规则|复制规则|编辑规则/ }).count(), 0, '规则页不得出现新增、删除、复制或编辑入口');
  assert.equal(await 超级页.locator('input[type="number"], input[type="range"]').count(), 0, '规则页不得提供阈值修改输入');

  let 放行保存;
  const 保存闸门 = new Promise((resolve) => { 放行保存 = resolve; });
  await 超级页.route('**/api/tenants/*/abnormal-rules/H01', async (路由) => {
    await 保存闸门;
    await 路由.continue();
  });
  const H01开关 = 超级页.getByRole('switch', { name: 'H01 规则开关', exact: true });
  assert.equal(await H01开关.getAttribute('aria-checked'), 'true');
  await H01开关.click();
  await 超级页.getByText('保存中…', { exact: true }).waitFor();
  assert.equal(await H01开关.isDisabled(), true, '规则保存期间当前行应禁用');
  放行保存();
  await 超级页.getByText('H01 规则已关闭', { exact: true }).waitFor();
  assert.equal(await H01开关.getAttribute('aria-checked'), 'false');
  await 超级页.unroute('**/api/tenants/*/abnormal-rules/H01');

  await 超级页.route('**/api/tenants/*/abnormal-rules/H02', (路由) => 路由.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟规则保存失败' }),
  }));
  const H02开关 = 超级页.getByRole('switch', { name: 'H02 规则开关', exact: true });
  await H02开关.click();
  await 超级页.getByRole('alert').filter({ hasText: '规则保存失败，已恢复原状态' }).waitFor();
  assert.equal(await H02开关.getAttribute('aria-checked'), 'true', '规则保存失败必须回滚界面状态');
  await 超级页.unroute('**/api/tenants/*/abnormal-rules/H02');

  const 留存库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM abnormal_events WHERE detail = '关闭规则前历史事件'").get().count), 1, '关闭规则不得删除历史事件');
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM reading_records WHERE event_id = (SELECT id FROM abnormal_events WHERE detail = '关闭规则前历史事件')").get().count), 1, '关闭规则不得删除阅读记录');
    assert.equal(Number(留存库.prepare("SELECT COUNT(*) AS count FROM patient_remarks WHERE content = '关闭规则前历史备注'").get().count), 1, '关闭规则不得删除备注');
  } finally {
    留存库.close();
  }

  await 选择后台选项(超级页.getByLabel('选择机构', { exact: true }), String(乙机构.id));
  const 乙H01开关 = 超级页.getByRole('switch', { name: 'H01 规则开关', exact: true });
  await 超级页.getByRole('heading', { name: '机构规则开关', exact: true }).waitFor();
  assert.equal(await 乙H01开关.getAttribute('aria-checked'), 'true', '不同机构规则开关必须相互独立');

  await 超级页.route('**/api/tenants/*/abnormal-rules', (路由) => 路由.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟规则加载失败' }),
  }));
  await 超级页.reload({ waitUntil: 'domcontentloaded' });
  await 超级页.getByRole('alert').filter({ hasText: '模拟规则加载失败' }).waitFor();
  await 超级页.unroute('**/api/tenants/*/abnormal-rules');
  await 超级页.getByRole('button', { name: '重新加载规则', exact: true }).click();
  await 超级页.getByRole('region', { name: '异常规则治理概览', exact: true }).waitFor();

  await 超级页.goto('/platform-users');
  const 账号概览 = 超级页.getByRole('region', { name: '平台账号概览', exact: true });
  await 账号概览.waitFor();
  await 超级页.getByLabel('关键词', { exact: true }).waitFor();
  await 超级页.getByLabel('角色').waitFor();
  await 超级页.getByLabel('状态').waitFor();
  await 超级页.getByLabel('创建日期', { exact: true }).waitFor();
  await 超级页.getByRole('button', { name: '下一页', exact: true }).waitFor();
  const 账号表格 = 超级页.getByRole('table', { name: '平台账号列表', exact: true });
  await 账号概览.getByText('账号总数 13', { exact: true }).waitFor();
  await 断言无横向溢出(超级页, '.platform-account-wrap', '.platform-account-table', '1366 平台账号列表');

  await 超级页.getByLabel('关键词', { exact: true }).fill(冻结夹具账号.mobile);
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  let 目标账号行 = 账号表格.getByRole('row', { name: new RegExp(冻结夹具账号.mobile) });
  await 目标账号行.waitFor();
  await 超级页.getByRole('button', { name: '重置', exact: true }).click();
  await 选择后台选项(超级页.getByLabel('角色'), 'super_admin');
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  await 账号表格.getByRole('row', { name: new RegExp(当前管理员.username) }).waitFor();
  assert.equal(await 账号表格.getByRole('row', { name: new RegExp(运营手机号) }).count(), 0, '角色筛选应排除平台运营人员');
  await 超级页.getByRole('button', { name: '重置', exact: true }).click();
  await 选择后台选项(超级页.getByLabel('状态'), 'disabled');
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  const 停用筛选文本 = await 账号表格.innerText();
  assert.match(停用筛选文本, new RegExp(冻结夹具账号.mobile), `停用筛选应包含夹具账号，实际为：${停用筛选文本}`);
  await 超级页.getByRole('button', { name: '重置', exact: true }).click();
  const 创建日期输入 = 超级页.getByLabel('创建日期', { exact: true });
  await 创建日期输入.click();
  await 超级页.getByRole('grid').waitFor({ timeout: 3500 });
  await 创建日期输入.fill(冻结夹具账号.createdAt.slice(0, 10));
  await 创建日期输入.press('Enter');
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  await 超级页.getByText('共 13 个账号', { exact: true }).waitFor();
  await 超级页.getByRole('button', { name: '下一页', exact: true }).click();
  await 账号表格.getByRole('row', { name: new RegExp(冻结夹具账号.mobile) }).waitFor();
  await 超级页.getByRole('button', { name: '重置', exact: true }).click();

  await 超级页.getByLabel('关键词', { exact: true }).fill(当前管理员.username);
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  const 本人行 = 账号表格.getByRole('row', { name: new RegExp(当前管理员.username) });
  await 本人行.getByText('当前账号', { exact: true }).waitFor();
  assert.equal(await 本人行.getByRole('button', { name: /停用|启用/ }).count(), 0, '本人账号行不得出现停用或启用入口');
  await 本人行.getByRole('button', { name: '编辑', exact: true }).click();
  const 平台账号弹窗 = 超级页.getByRole('dialog', { name: '编辑平台账号', exact: true });
  await 平台账号弹窗.waitFor({ timeout: 3500 });
  assert.equal(await 平台账号弹窗.getByLabel('角色').isDisabled(), true, '编辑本人时角色必须锁定');
  assert.equal(await 平台账号弹窗.getByLabel('状态').isDisabled(), true, '编辑本人时状态必须锁定');
  await 平台账号弹窗.getByText(/角色和状态已锁定/).waitFor();
  await 平台账号弹窗.getByRole('button', { name: '取消', exact: true }).click();
  await 平台账号弹窗.waitFor({ state: 'hidden' });
  assert.equal(await 超级页.getByLabel('关键词', { exact: true }).inputValue(), 当前管理员.username);

  await 超级页.getByRole('button', { name: '重置', exact: true }).click();
  const 保留日期 = 冻结夹具账号.createdAt.slice(0, 10);
  await 创建日期输入.fill(保留日期);
  await 创建日期输入.press('Enter');
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  await 超级页.getByRole('button', { name: '下一页', exact: true }).click();
  await 账号表格.getByRole('row', { name: new RegExp(冻结夹具账号.mobile) }).waitFor();
  await 超级页.getByRole('button', { name: '新建账号', exact: true }).click();
  const 新建账号弹窗 = 超级页.getByRole('dialog', { name: '新建平台账号', exact: true });
  await 新建账号弹窗.getByLabel('手机号').fill('13900035999');
  await 选择后台选项(新建账号弹窗.getByLabel('角色'), 'platform_operator');
  await 选择后台选项(新建账号弹窗.getByLabel('状态'), 'enabled');
  await 新建账号弹窗.getByRole('button', { name: '创建账号', exact: true }).click();
  await 超级页.getByText('平台账号创建成功', { exact: true }).waitFor();
  assert.equal(await 创建日期输入.inputValue(), 保留日期, '新建成功不应清空创建日期筛选');
  await 账号表格.getByRole('row', { name: new RegExp(冻结夹具账号.mobile) }).waitFor();
  assert.equal(await 超级页.getByRole('button', { name: '上一页', exact: true }).isEnabled(), true, '新建成功后保留第 2 页');
  assert.equal(new URL(超级页.url()).pathname, '/platform-users');
  await 超级页.getByLabel('关键词', { exact: true }).fill('13900035999');
  await 超级页.getByRole('button', { name: '查询', exact: true }).click();
  目标账号行 = 账号表格.getByRole('row', { name: /13900035999/ });
  await 目标账号行.waitFor();
  await 目标账号行.getByRole('button', { name: '编辑', exact: true }).click();
  await 平台账号弹窗.waitFor();
  await 选择后台选项(平台账号弹窗.getByLabel('角色'), 'super_admin');
  await 选择后台选项(平台账号弹窗.getByLabel('状态'), 'disabled');
  await 平台账号弹窗.getByRole('button', { name: '保存修改', exact: true }).click();
  await 超级页.getByText('平台账号修改成功', { exact: true }).waitFor();
  assert.equal(new URL(超级页.url()).pathname, '/platform-users');
  assert.equal(await 超级页.getByLabel('关键词', { exact: true }).inputValue(), '13900035999');
  目标账号行 = 账号表格.getByRole('row', { name: /13900035999/ });
  await 目标账号行.getByText('平台超级管理员', { exact: true }).waitFor();
  await 目标账号行.getByText('停用', { exact: true }).waitFor();
  await 目标账号行.getByRole('button', { name: '启用', exact: true }).click();
  let 账号确认框 = 超级页.getByRole('dialog', { name: '确认启用账号', exact: true });
  await 账号确认框.waitFor();
  await 账号确认框.getByRole('button', { name: '取消', exact: true }).click();
  await 目标账号行.getByText('停用', { exact: true }).waitFor();
  await 目标账号行.getByRole('button', { name: '启用', exact: true }).click();
  账号确认框 = 超级页.getByRole('dialog', { name: '确认启用账号', exact: true });
  await 账号确认框.getByRole('button', { name: '确认启用', exact: true }).click();
  await 目标账号行.getByText('启用', { exact: true }).waitFor();
  await 目标账号行.getByRole('button', { name: '停用', exact: true }).click();
  账号确认框 = 超级页.getByRole('dialog', { name: '确认停用账号', exact: true });
  await 账号确认框.getByRole('button', { name: '确认停用', exact: true }).click();
  await 目标账号行.getByText('停用', { exact: true }).waitFor();

  await 运营页.goto('/platform-users');
  await 运营页.getByRole('heading', { level: 1, name: '平台账号', exact: true }).waitFor();
  await 运营页.getByRole('region', { name: '平台账号概览', exact: true }).waitFor();
  await 运营页.getByRole('table', { name: '平台账号列表', exact: true }).waitFor();
  assert.equal(await 运营页.getByRole('button', { name: '新建账号', exact: true }).count(), 0, '平台运营不得出现新建账号入口');
  assert.equal(await 运营页.getByRole('button', { name: '编辑', exact: true }).count(), 0, '平台运营不得出现编辑账号入口');
  assert.equal(await 运营页.getByRole('button', { name: /停用|启用/ }).count(), 0, '平台运营不得出现账号启停入口');
  assert.equal((await 运营上下文.request.get(`${baseURL}/api/platform-users`)).status(), 200, '平台运营应可只读读取平台账号列表');
  assert.equal((await 运营上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: '13800035998', role: 'platform_operator', status: 'enabled' },
  })).status(), 403, '平台运营直接创建账号必须被拒绝');
  assert.equal((await 运营上下文.request.patch(`${baseURL}/api/platform-users/${冻结夹具账号.id}`, {
    data: { status: 'enabled' },
  })).status(), 403, '平台运营直接修改账号必须被拒绝');
  assert.equal((await 运营上下文.request.get(`${baseURL}/api/audit-logs`)).status(), 403, '平台运营不得查看操作审计接口');
  assert.equal((await 运营页.getByRole('link', { name: '操作审计', exact: true }).count()), 0, '平台运营菜单不得出现操作审计');

  await 超级页.goto('/audit-logs');
  const 有数据审计概览 = 超级页.getByRole('region', { name: '操作审计概览', exact: true });
  await 有数据审计概览.getByText(/审计记录 [1-9]/).waitFor();
  const 审计表 = 超级页.getByRole('table', { name: '操作审计记录', exact: true });
  for (const 列 of ['操作时间', '操作人', '操作对象', '操作类型', '变更内容']) {
    await 审计表.getByRole('columnheader', { name: 列, exact: true }).waitFor();
  }
  const 超长审计行 = 审计表.getByRole('row', { name: /fixture.long_change/ });
  await 超长审计行.getByText(/超长变更内容/).waitFor();
  await 断言无横向溢出(超级页, '.audit-table-wrap', '.audit-governance-table', '1366 操作审计表');

  const 审计失败上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 接口登录(审计失败上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 审计失败页 = await 审计失败上下文.newPage();
  额外页面.push(审计失败页);
  await 审计失败页.route('**/api/audit-logs', (路由) => 路由.fulfill({
    status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟审计加载失败' }),
  }));
  await 审计失败页.goto('/audit-logs');
  await 审计失败页.getByRole('alert').filter({ hasText: '模拟审计加载失败' }).waitFor();
  await 审计失败页.unroute('**/api/audit-logs');
  await 审计失败页.getByRole('button', { name: '重新加载', exact: true }).click();
  await 审计失败页.getByRole('table', { name: '操作审计记录', exact: true }).waitFor();

  await 运营页.goto('/abnormal-rules');
  await 运营页.waitForURL('**/workbench');
  assert.equal((await 运营上下文.request.get(`${baseURL}/api/tenants/${甲机构.id}/abnormal-rules`)).status(), 403, '平台运营不得读取机构异常规则');

  console.log(`通过：${测试名称}`);
} finally {
  for (const 页面 of 额外页面) await 页面.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
