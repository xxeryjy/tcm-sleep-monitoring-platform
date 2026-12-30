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
const 测试名称 = 'Ticket 31：重做机构异常事件与账号管理';
const 浏览器路径候选 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const 机构资料 = {
  fullName: '和济堂治理重做验证中心',
  shortName: '和济堂',
  contactName: '沈院长',
  contactMobile: '13700031031',
};
const 管理员甲手机号 = '13700031041';
const 管理员乙手机号 = '13700031042';
const 只读账号手机号 = '13700031043';
const 管理员新密码 = 'Ticket31Admin1';
const 只读账号新密码 = 'Ticket31Viewer1';

console.log(`开始执行：${测试名称}`);
assert.ok(existsSync(服务入口), `缺少应用入口 ${path.relative(根目录, 服务入口)}`);
assert.ok(existsSync(前端产物), '缺少前端构建产物，请先执行 npm run build');

function 查找浏览器路径() {
  const 路径 = 浏览器路径候选.find((候选) => existsSync(候选));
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
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(端口),
      DATA_DIR: 数据目录,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let 输出 = '';
  子进程.stdout.on('data', (块) => { 输出 += 块.toString(); });
  子进程.stderr.on('data', (块) => { 输出 += 块.toString(); });
  return { 子进程, 读取输出: () => 输出 };
}

async function 等待服务可用(baseURL, 服务) {
  const 截止 = Date.now() + 15_000;
  while (Date.now() < 截止) {
    if (服务.子进程.exitCode !== null) assert.fail(`服务启动失败：\n${服务.读取输出()}`);
    try {
      if ((await fetch(`${baseURL}/api/health`)).ok) return;
    } catch {
      // 服务仍在启动。
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  assert.fail(`服务未在 15 秒内启动：\n${服务.读取输出()}`);
}

async function 停止服务(服务) {
  if (!服务 || 服务.子进程.exitCode !== null) return;
  const 已退出 = new Promise((resolve) => 服务.子进程.once('exit', resolve));
  服务.子进程.kill('SIGTERM');
  await Promise.race([已退出, new Promise((resolve) => setTimeout(resolve, 5_000))]);
  if (服务.子进程.exitCode === null) 服务.子进程.kill('SIGKILL');
}

function 测试Logo() {
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    'base64',
  );
}

async function 读取JSON(响应) {
  try { return await 响应.json(); } catch { return {}; }
}

async function 登录请求(请求上下文, baseURL, 账号, 密码) {
  return await 请求上下文.post(`${baseURL}/api/auth/login`, { data: { username: 账号, password: 密码 } });
}

async function 登录并改密(浏览器, baseURL, 手机号, 新密码) {
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 }, locale: 'zh-CN' });
  assert.equal((await 登录请求(上下文.request, baseURL, 手机号, '888888')).status(), 200, `${手机号} 首次登录失败`);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 新密码 },
    })).status(),
    200,
    `${手机号} 首次改密失败`,
  );
  assert.equal((await 登录请求(上下文.request, baseURL, 手机号, 新密码)).status(), 200, `${手机号} 改密后登录失败`);
  return 上下文;
}

async function 创建机构(超级管理员上下文, baseURL) {
  const 响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      ...机构资料,
      status: 'enabled',
      remark: 'Ticket 31 治理重做验证',
      logo: { name: 'ticket31.png', mimeType: 'image/png', buffer: 测试Logo() },
    },
  });
  assert.equal(响应.status(), 201, '应能创建 Ticket 31 机构');
  return (await 读取JSON(响应)).item;
}

async function 点击并等待事件列表(页面, 动作) {
  const 响应等待 = 页面.waitForResponse((响应) =>
    响应.request().method() === 'GET' && 响应.url().includes('/api/tenant/abnormal-events?'),
  );
  await 动作();
  await 响应等待;
}

async function 断言无横向溢出(页面, 容器选择器, 表格选择器, 说明) {
  const 尺寸 = await 页面.evaluate(([容器, 表格]) => {
    const 文档 = globalThis.document; const 容器节点 = 文档.querySelector(容器);
    const 表格节点 = 文档.querySelector(表格);
    return {
      文档宽度: 文档.documentElement.scrollWidth,
      视口宽度: 文档.documentElement.clientWidth,
      容器宽度: 容器节点?.clientWidth ?? 0,
      容器滚动宽度: 容器节点?.scrollWidth ?? 0,
      容器左边界: 容器节点?.getBoundingClientRect().left ?? 0,
      容器右边界: 容器节点?.getBoundingClientRect().right ?? 0,
      表格宽度: 表格节点?.getBoundingClientRect().width ?? 0,
      关键布局: [".unified-shell", ".app-sidebar", ".app-stage", ".app-workspace", ".app-topbar", ".event-governance-panel"].map((选择器) => { const 节点 = 文档.querySelector(选择器); const 矩形 = 节点?.getBoundingClientRect(); return { 选择器, 类名: String(节点?.className ?? ""), 网格列: 节点 ? globalThis.getComputedStyle(节点).gridTemplateColumns : "", 左: Math.round(矩形?.left ?? 0), 右: Math.round(矩形?.right ?? 0), 宽: Math.round(矩形?.width ?? 0), 滚动宽: 节点?.scrollWidth ?? 0 }; }),
      越界元素: [...文档.querySelectorAll("body *")].map((元素) => { const 矩形 = 元素.getBoundingClientRect(); return { 标签: 元素.tagName, 类名: String(元素.className || "").slice(0, 80), 左: Math.round(矩形.left), 右: Math.round(矩形.right), 宽: Math.round(矩形.width) }; }).filter((项) => 项.右 > 文档.documentElement.clientWidth + 1 || 项.左 < -1).slice(0, 8),
      操作单元格右边界: [...文档.querySelectorAll(`${表格} tbody tr`)][0]
        ?.querySelector('td:last-child')?.getBoundingClientRect().right ?? 0,
    };
  }, [容器选择器, 表格选择器]);
  assert.ok(尺寸.容器宽度 > 0 && 尺寸.表格宽度 > 0, `${说明}：目标容器或表格不可见`);
  assert.ok(尺寸.文档宽度 <= 尺寸.视口宽度 + 1, `${说明}：页面出现横向滚动 ${尺寸.文档宽度}/${尺寸.视口宽度}，布局 ${JSON.stringify(尺寸.关键布局)}，越界元素 ${JSON.stringify(尺寸.越界元素)}`);
  assert.ok(尺寸.容器滚动宽度 <= 尺寸.容器宽度 + 1, `${说明}：表格容器出现横向溢出 ${尺寸.容器滚动宽度}/${尺寸.容器宽度}`);
  assert.ok(尺寸.操作单元格右边界 <= 尺寸.容器右边界 + 1, `${说明}：右侧操作列被截断`);
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-31-'));
let 服务;
let 浏览器;
const 额外页面 = [];

try {
  const 端口 = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${端口}`;
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1366, height: 768 } });
  assert.equal((await 登录请求(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构 = await 创建机构(超级管理员上下文, baseURL);

  const 管理员甲创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 管理员甲手机号 },
  });
  assert.equal(管理员甲创建响应.status(), 201);
  const 管理员甲 = (await 读取JSON(管理员甲创建响应)).item;
  const 管理员乙创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 管理员乙手机号 },
  });
  assert.equal(管理员乙创建响应.status(), 201);
  

  const 管理员甲上下文 = await 登录并改密(浏览器, baseURL, 管理员甲手机号, 管理员新密码);
  const 管理员乙上下文 = await 登录并改密(浏览器, baseURL, 管理员乙手机号, 管理员新密码);
  const 管理员甲页面 = await 管理员甲上下文.newPage();
  额外页面.push(管理员甲页面);
  const 管理员乙页面 = await 管理员乙上下文.newPage();
  额外页面.push(管理员乙页面);

  const 只读创建响应 = await 管理员甲上下文.request.post(`${baseURL}/api/tenant/accounts`, {
    data: { mobile: 只读账号手机号 },
  });
  assert.equal(只读创建响应.status(), 201);
  const 只读账号 = (await 读取JSON(只读创建响应)).item;
  const 只读上下文 = await 登录并改密(浏览器, baseURL, 只读账号手机号, 只读账号新密码);
  const 只读页面 = await 只读上下文.newPage();
  额外页面.push(只读页面);

  for (let 索引 = 0; 索引 < 11; 索引 += 1) {
    const 响应 = await 管理员甲上下文.request.post(`${baseURL}/api/tenant/accounts`, {
      data: { mobile: `137000311${String(索引).padStart(2, '0')}` },
    });
    assert.equal(响应.status(), 201, '应能创建分页夹具账号');
  }

  assert.equal((await 管理员甲上下文.request.get(baseURL + '/api/tenant/abnormal-events')).status(), 200, '应先初始化异常事件只读查询');
  const 数据库文件 = path.join(数据目录, 'tcm.sqlite');
  const 数据库 = new DatabaseSync(数据库文件);
  let 事件甲;
  let 事件乙;
  let 事件已读;
  let 患者编号;
  let 机构设备编号;
  let 设备编号;
  try {
    const 时间 = '2026-12-29T08:00:00.000Z';
    const mac = 'C31000000001';
    设备编号 = Number(数据库.prepare(`
      INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
      VALUES (?, 'TCM-31', '治理验证设备', ?, ?, ?)
    `).run(mac, 机构.id, 时间, 时间).lastInsertRowid);
    机构设备编号 = Number(数据库.prepare(`
      INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `).run(机构.id, 设备编号, 时间, 时间).lastInsertRowid);
    患者编号 = Number(数据库.prepare(`
      INSERT INTO patients (tenant_id, tenant_device_id, device_mac, name, mobile, remark, is_placeholder, bound_at, recent_score, created_at, updated_at)
      VALUES (?, ?, ?, '超长姓名患者用于验证不撑破异常事件表格与抽屉布局', '13800031001', '重点随访', 0, ?, 78, ?, ?)
    `).run(机构.id, 机构设备编号, mac, 时间, 时间, 时间).lastInsertRowid);
    const 插入事件 = (规则编号, 事件编码, 规则名称, 是否已读, 标题, 详情, 证据 = {}) => Number(
      数据库.prepare(`
        INSERT INTO abnormal_events (
          tenant_id, patient_id, tenant_device_id, device_id, device_mac,
          rule_code, event_code, rule_name, hit_status, eval_date, source_report_id,
          occur_time, is_read, idempotency_key, evidence_json, detail, created_at, updated_at, deleted
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HIT', '2026-12-29', ?, '2026-12-29T07:30:00.000+08:00', ?, ?, ?, ?, ?, ?, 0)
      `).run(
        机构.id, 患者编号, 机构设备编号, 设备编号, mac, 规则编号, 事件编码, 规则名称,
        31000 + Number(事件编码), 是否已读, `RULE:T31:${事件编码}`, JSON.stringify(证据), 详情, 时间, 时间,
      ).lastInsertRowid,
    );
    事件甲 = 插入事件(
      'H01', '5101', '身体不适、感染相关线索', 0,
      '<script>alert(1)</script> 超长事件描述 __SPECIAL__',
      '这是用于验证安全文本渲染与超长内容换行的异常事件描述，不执行任何脚本，也不允许撑破页面布局。',
      { breaches: [{ indicatorName: '验证指标', actualValue: 78, baseline: 72 }] },
    );
    事件乙 = 插入事件('H99', '5999', '', 0, '未识别规则', '未识别类型必须使用安全兜底名称。');
    事件已读 = 插入事件('H04', '5104', '夜间心率明显降低', 1, '已读事件', '已读历史事件');
    数据库.prepare(`
      INSERT INTO reading_records (
        tenant_id, patient_id, tenant_device_id, metric, event_id,
        reader_user_id, reader_account, reader_name, read_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'H04', ?, ?, ?, ?, '2026-12-29T09:00:00.000+08:00', ?, ?)
    `).run(机构.id, 患者编号, 机构设备编号, 事件已读, 管理员甲.id, 管理员甲.mobile, 管理员甲.mobile, 时间, 时间);
  } finally {
    数据库.close();
  }

  await 管理员甲页面.goto('/tenant/abnormal-events');
  await 管理员甲页面.getByRole('heading', { level: 1, name: '异常事件', exact: true }).waitFor();
  const 事件概览 = 管理员甲页面.getByRole('region', { name: '异常事件概览', exact: true });
  await 事件概览.waitFor();
  await 事件概览.getByText('未读 2', { exact: true }).waitFor();
  await 事件概览.getByText('已读 1', { exact: true }).waitFor();

  const 事件表格 = 管理员甲页面.getByRole('table', { name: '异常事件列表', exact: true });
  await 事件表格.getByRole('row', { name: /H01/ }).waitFor();
  const 未识别行 = 事件表格.getByRole('row', { name: /H99/ });
  await 未识别行.getByText('未识别异常类型', { exact: true }).waitFor();
  assert.equal(await 管理员甲页面.getByText('<script>alert(1)</script>', { exact: false }).count(), 0, '异常文本必须以纯文本展示');

  await 断言无横向溢出(管理员甲页面, '.event-governance-table-wrap', '.event-governance-table', '异常事件桌面布局');
  assert.equal(await 管理员甲页面.getByLabel('关键词', { exact: true }).count(), 1);
  assert.equal(await 管理员甲页面.getByLabel('异常类型', { exact: true }).count(), 1);
  assert.equal(await 管理员甲页面.getByLabel('开始日期', { exact: true }).count(), 1);
  assert.equal(await 管理员甲页面.getByLabel('结束日期', { exact: true }).count(), 1);
  assert.equal(await 管理员甲页面.getByLabel('排序', { exact: true }).count(), 1);
  assert.equal(await 管理员甲页面.getByLabel('每页数量', { exact: true }).count(), 1);
  await 管理员甲页面.getByRole('button', { name: '上一页', exact: true }).waitFor();
  await 管理员甲页面.getByRole('button', { name: '下一页', exact: true }).waitFor();

  const 特殊弹窗 = [];
  管理员甲页面.on('dialog', async (对话框) => { 特殊弹窗.push(对话框.message()); await 对话框.dismiss(); });
  await 管理员甲页面.getByLabel('关键词', { exact: true }).fill('<script>alert(1)</script>');
  await 点击并等待事件列表(管理员甲页面, () => 管理员甲页面.getByRole('button', { name: '查询', exact: true }).click());
  await 管理员甲页面.getByText('暂无符合条件的未读异常事件', { exact: true }).waitFor();
  assert.deepEqual(特殊弹窗, [], '特殊字符搜索不得触发脚本执行');
  await 点击并等待事件列表(管理员甲页面, () => 管理员甲页面.getByRole('button', { name: '重置筛选', exact: true }).click());

  const 超长描述行 = 事件表格.getByRole('row', { name: /H01/ });
  await 超长描述行.getByRole('button', { name: '查看详情', exact: true }).click();
  const 事件详情 = 管理员甲页面.getByRole('dialog', { name: '事件详情', exact: true });
  await 事件详情.getByText('可复核证据', { exact: true }).waitFor();
  await 事件详情.getByRole('button', { name: /超长姓名患者/ }).click();
  assert.equal(await 管理员甲页面.getByRole('dialog').count(), 2, '患者资料应叠加在事件详情之上');
  const 患者抽屉 = 管理员甲页面.getByRole('dialog', { name: '患者资料', exact: true });
  await 患者抽屉.getByText('重点随访', { exact: true }).waitFor();
  await 患者抽屉.getByRole('button', { name: '关闭患者资料', exact: true }).click();
  await 事件详情.getByText('这是用于验证安全文本渲染', { exact: false }).waitFor();
  await 事件详情.getByRole('button', { name: '关闭事件详情', exact: true }).click();

  await 管理员甲页面.route('**/api/tenant/abnormal-events/*/read', async (路由) => {
    await 路由.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: '模拟标读失败' }) });
  });
  const 失败前未读页签文本 = await 管理员甲页面.getByRole('tab', { name: /未读事件/ }).innerText();
  await 未识别行.getByRole('button', { name: '标为已读', exact: true }).click();
  await 管理员甲页面.getByRole('alert').filter({ hasText: '模拟标读失败' }).waitFor();
  assert.equal(await 管理员甲页面.getByRole('tab', { name: /未读事件/ }).innerText(), 失败前未读页签文本, '标读失败不得误更新界面状态');
  await 管理员甲页面.unroute('**/api/tenant/abnormal-events/*/read');

  const 并发结果 = await Promise.all([
    管理员甲上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${事件甲}/read`),
    管理员乙上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${事件甲}/read`),
  ]);
  assert.deepEqual(并发结果.map((响应) => 响应.status()), [200, 200], '并发标读应幂等成功');
  const 复核数据库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    const 阅读记录数 = Number(复核数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE event_id = ?').get(事件甲).count);
    assert.equal(阅读记录数, 1, '并发标读不得产生重复阅读记录');
  } finally {
    复核数据库.close();
  }

  await 管理员甲页面.reload();
  await 管理员甲页面.getByRole('region', { name: '异常事件概览', exact: true }).waitFor();
  await 管理员甲页面.getByLabel('事件备注输入', { exact: true }).count().then((数量) => assert.equal(数量, 0));

  await 只读页面.goto('/tenant/abnormal-events');
  const 只读表格 = 只读页面.getByRole('table', { name: '异常事件列表', exact: true });
  await 只读表格.getByRole('row', { name: /H99/ }).waitFor();
  assert.equal(await 只读页面.getByRole('checkbox').count(), 0, '普通只读账号不得出现勾选列');
  assert.equal(await 只读页面.getByRole('button', { name: /标为已读/ }).count(), 0, '普通只读账号不得出现标读入口');
  await 只读表格.getByRole('row', { name: /H99/ }).getByRole('button', { name: '查看详情', exact: true }).click();
  const 只读详情 = 只读页面.getByRole('dialog', { name: '事件详情', exact: true });
  assert.equal(await 只读详情.locator('textarea').count(), 0, '普通只读账号不得出现备注写入入口');
  assert.equal((await 只读上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${事件乙}/read`)).status(), 403, '只读账号直接调用标读接口必须被拒绝');
  assert.equal((await 只读上下文.request.patch(`${baseURL}/api/tenant/abnormal-events/${事件乙}/remark`, { data: { remark: '越权' } })).status(), 403, '只读账号直接调用备注接口必须被拒绝');
  await 只读详情.getByRole('button', { name: '关闭事件详情', exact: true }).click();
  await 只读页面.setViewportSize({ width: 390, height: 844 });
  await 只读页面.reload({ waitUntil: 'domcontentloaded' });
  await 只读页面.getByRole('table', { name: '异常事件列表', exact: true }).waitFor();
  await 只读页面.waitForTimeout(600);
  await 断言无横向溢出(只读页面, '.event-governance-table-wrap', '.event-governance-table', '异常事件窄屏布局');
  await 只读页面.getByRole('tab', { name: /未读事件/ }).waitFor();

  await 管理员甲页面.goto('/tenant/accounts');
  await 管理员甲页面.getByRole('heading', { level: 1, name: '账号管理', exact: true }).waitFor();
  const 账号概览 = 管理员甲页面.getByRole('region', { name: '账号概览', exact: true });
  await 账号概览.waitFor();
  await 账号概览.getByText('账号总数 14', { exact: true }).waitFor();
  await 管理员甲页面.getByRole('tab', { name: '全部', exact: true }).waitFor();
  await 管理员甲页面.getByRole('tab', { name: '启用', exact: true }).waitFor();
  await 管理员甲页面.getByRole('tab', { name: '停用', exact: true }).waitFor();
  await 管理员甲页面.getByLabel('关键词', { exact: true }).waitFor();
  await 管理员甲页面.getByRole('combobox', { name: '角色', exact: true }).waitFor();
  await 管理员甲页面.getByLabel('创建日期', { exact: true }).waitFor();
  await 管理员甲页面.getByRole('button', { name: '下一页', exact: true }).waitFor();
  const 账号表格 = 管理员甲页面.getByRole('table', { name: '机构账号列表', exact: true });
  await 账号表格.locator('tbody tr').first().waitFor();
  await 断言无横向溢出(管理员甲页面, '.account-table-wrap', '.account-governance-table', '机构账号桌面布局');

  await 管理员甲页面.getByRole('button', { name: '创建普通账号', exact: true }).click();
  const 创建对话框 = 管理员甲页面.getByRole('dialog', { name: '创建普通账号', exact: true });
  assert.equal(await 创建对话框.getByLabel(/角色/).count(), 0, '创建弹窗不得出现管理员角色选项');
  await 创建对话框.getByRole('button', { name: '取消', exact: true }).click();
  await 创建对话框.waitFor({ state: 'detached' });

  await 管理员甲页面.getByRole('button', { name: '创建普通账号', exact: true }).click();
  await 创建对话框.getByLabel('成员姓名', { exact: true }).fill('治理验收医师');
  await 创建对话框.getByLabel('账号手机号', { exact: true }).fill('13700031999');
  await 创建对话框.getByRole('button', { name: '确认创建', exact: true }).click();
  await 管理员甲页面.getByText(/普通账号创建成功/).waitFor();

  await 管理员甲页面.getByLabel('关键词', { exact: true }).fill(只读账号手机号);
  await 管理员甲页面.getByRole('button', { name: '查询', exact: true }).click();
  await 账号表格.locator('tbody tr').first().waitFor();
  const 只读账号行 = 账号表格.getByRole('row', { name: new RegExp(只读账号手机号) });
  await 只读账号行.waitFor();
  await 只读账号行.getByRole('button', { name: '编辑', exact: true }).click();
  const 编辑对话框 = 管理员甲页面.getByRole('dialog', { name: '编辑账号', exact: true });
  assert.equal(await 编辑对话框.getByLabel('账号角色', { exact: true }).isDisabled(), true);
  assert.equal(await 编辑对话框.getByLabel('账号状态', { exact: true }).isDisabled(), true);
  await 编辑对话框.getByRole('button', { name: '取消', exact: true }).click();
  await 只读账号行.getByRole('button', { name: '重置密码', exact: true }).click();
  const 重置对话框 = 管理员甲页面.getByRole('dialog', { name: '重置账号密码', exact: true });
  await 重置对话框.getByRole('button', { name: '取消', exact: true }).click();

  const 平台停用响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${机构.id}/accounts/${只读账号.id}/platform-disabled`,
    { data: { disabled: true } },
  );
  assert.equal(平台停用响应.status(), 200);
  await 管理员甲页面.getByRole('button', { name: '重置', exact: true }).click();
  await 管理员甲页面.getByLabel('关键词', { exact: true }).fill(只读账号手机号);
  await 管理员甲页面.getByRole('button', { name: '查询', exact: true }).click();
  await 只读账号行.getByText('平台停用', { exact: true }).waitFor();
  assert.equal(await 只读账号行.getByRole('button', { name: /启用|停用/ }).count(), 0, '平台停用优先于机构启停');
  assert.equal((await 管理员甲上下文.request.patch(`${baseURL}/api/tenant/accounts/${只读账号.id}`, { data: { status: 'enabled' } })).status(), 409);

  await 管理员甲页面.getByRole('button', { name: '重置', exact: true }).click();
  await 管理员甲页面.getByLabel('关键词', { exact: true }).fill(管理员甲手机号);
  await 管理员甲页面.getByRole('button', { name: '查询', exact: true }).click();
  const 本人行 = 账号表格.getByRole('row', { name: new RegExp(管理员甲手机号) });
  await 本人行.getByText('当前账号', { exact: true }).waitFor();
  assert.equal(await 本人行.getByRole('button', { name: '停用', exact: true }).count(), 0, '本人账号不得出现停用入口');
  assert.equal((await 管理员甲上下文.request.patch(`${baseURL}/api/tenant/accounts/${管理员甲.id}`, { data: { status: 'disabled' } })).status(), 400);
  assert.equal((await 管理员甲上下文.request.patch(`${baseURL}/api/tenant/accounts/${管理员甲.id}`, { data: { role: 'tenant_viewer' } })).status(), 400);

  await 管理员甲页面.getByRole('button', { name: '重置', exact: true }).click();
  await 管理员甲页面.getByLabel('关键词', { exact: true }).fill(管理员乙手机号);
  await 管理员甲页面.getByRole('button', { name: '查询', exact: true }).click();
  const 其他管理员行 = 账号表格.getByRole('row', { name: new RegExp(管理员乙手机号) });
  await 其他管理员行.getByText('仅平台可管理', { exact: true }).waitFor();
  assert.equal(await 其他管理员行.getByRole('button').count(), 0, '机构管理员不得管理其他管理员');

  await 管理员甲页面.setViewportSize({ width: 390, height: 844 });
  await 管理员甲页面.waitForTimeout(600);
  await 断言无横向溢出(管理员甲页面, '.account-table-wrap', '.account-governance-table', '机构账号窄屏布局');
  await 管理员甲页面.getByRole('button', { name: '重置', exact: true }).click();
  await 管理员甲页面.getByRole('tab', { name: '停用', exact: true }).waitFor();

  console.log(`通过：${测试名称}`);
} finally {
  for (const 页面 of 额外页面) await 页面.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
