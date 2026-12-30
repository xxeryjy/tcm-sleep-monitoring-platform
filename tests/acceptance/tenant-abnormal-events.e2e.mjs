import { 选择后台选项, 输入后台日期 } from './admin-controls.mjs';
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
const 测试名称 = 'Ticket 24：机构异常事件查阅与留痕';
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
      // 服务仍在启动。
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

async function 创建机构(超级管理员上下文, baseURL, 名称, 联系人手机号) {
  const response = await 超级管理员上下文.request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: '事件',
      contactName: '周主任',
      contactMobile: 联系人手机号,
      status: 'enabled',
      remark: 'Ticket 24 异常事件验证',
      logo: {
        name: 'ticket24-tenant.png',
        mimeType: 'image/png',
        buffer: 生成测试Logo(),
      },
    },
  });
  assert.equal(response.status(), 201, '应能创建机构夹具');
  return (await response.json()).item;
}

async function 创建机构管理员(超级管理员上下文, 浏览器, baseURL, 机构, 手机号, 密码 = 'Admin123') {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/tenants/${机构.id}/admins`, {
    data: { mobile: 手机号 },
  });
  assert.equal(创建响应.status(), 201, '应能创建机构管理员夹具');
  const 账号 = (await 创建响应.json()).item;
  const 上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, '888888')).status(), 200);
  assert.equal(
    (await 上下文.request.post(`${baseURL}/api/auth/change-password`, {
      data: { currentPassword: '888888', newPassword: 密码 },
    })).status(),
    200,
  );
  assert.equal((await 接口登录(上下文.request, baseURL, 账号.mobile, 密码)).status(), 200);
  return { 账号, 上下文 };
}

async function 准备普通账号(浏览器, baseURL, 管理员上下文, 手机号) {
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


async function 点击并等待列表(页面, 操作) {
  const 响应等待 = 页面.waitForResponse(
    (响应) =>
      响应.request().method() === 'GET' &&
      响应.url().includes('/api/tenant/abnormal-events?'),
  );
  await 操作();
  await 响应等待;
}

const 规则目录夹具 = [
  ['H01', '5101', '身体不适、感染相关线索'],
  ['H02', '5102', '呼吸状态变化'],
  ['H03', '5103', '夜间心率明显升高'],
  ['H04', '5104', '夜间心率明显降低'],
  ['H05', '5105', '夜间翻身异常增多'],
  ['H06', '5106', '睡眠时间突然延长'],
  ['H07', '5107', '睡眠时间突然减少'],
  ['H08', '5108', '疼痛、身体不适相关线索'],
  ['H09', '5109', '睡眠连续性下降'],
  ['H10', '5110', '作息规律突然改变'],
  ['H11', '5111', '持续性身体状态变化'],
  ['H12', '5112', '夜间翻身明显减少'],
  ['H13', '5113', '夜间节律变化'],
  ['H14', '5114', '睡眠结构变化'],
];

function 写入事件夹具(数据库文件, 夹具) {
  const 数据库 = new DatabaseSync(数据库文件);
  const 时间 = '2026-12-28T00:00:00.000Z';
  try {
    数据库.exec(`
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS abnormal_events (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        device_id INTEGER,
        device_mac TEXT NOT NULL,
        rule_code TEXT NOT NULL,
        event_code TEXT NOT NULL,
        rule_name TEXT NOT NULL,
        hit_status TEXT NOT NULL CHECK (hit_status IN ('HIT')),
        eval_date TEXT NOT NULL,
        source_report_id INTEGER,
        occur_time TEXT NOT NULL,
        is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
        idempotency_key TEXT NOT NULL,
        evidence_json TEXT NOT NULL,
        detail TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
        UNIQUE (tenant_id, idempotency_key),
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
      CREATE TABLE IF NOT EXISTS reading_records (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tenant_id INTEGER NOT NULL,
        patient_id INTEGER,
        tenant_device_id INTEGER,
        metric TEXT NOT NULL DEFAULT '',
        event_id INTEGER,
        reader_user_id INTEGER,
        reader_account TEXT,
        reader_name TEXT,
        read_at TEXT,
        created_at TEXT,
        updated_at TEXT,
        FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE SET NULL,
        FOREIGN KEY (tenant_device_id) REFERENCES tenant_devices(id) ON DELETE SET NULL
      );
      CREATE UNIQUE INDEX IF NOT EXISTS idx_reading_records_event_id
        ON reading_records(event_id);
    `);

    const 新增设备患者 = (机构编号, 名称, mac, 手机号, remark) => {
      const 设备编号 = Number(
        数据库
          .prepare(`
            INSERT INTO devices (mac, model, name, tenant_id, created_at, updated_at)
            VALUES (?, 'T24', ?, ?, ?, ?)
          `)
          .run(mac, 名称, 机构编号, 时间, 时间).lastInsertRowid,
      );
      const 机构设备编号 = Number(
        数据库
          .prepare(`
            INSERT INTO tenant_devices (tenant_id, device_id, created_at, updated_at)
            VALUES (?, ?, ?, ?)
          `)
          .run(机构编号, 设备编号, 时间, 时间).lastInsertRowid,
      );
      const 患者编号 = Number(
        数据库
          .prepare(`
            INSERT INTO patients (
              tenant_id, tenant_device_id, device_mac, name, mobile, remark,
              is_placeholder, bound_at, recent_score, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 88, ?, ?)
          `)
          .run(
            机构编号,
            机构设备编号,
            mac,
            名称,
            手机号,
            remark,
            '2026-11-01T04:00:00.000Z',
            时间,
            时间,
          ).lastInsertRowid,
      );
      return { 设备编号, 机构设备编号, 患者编号 };
    };

    const 关键词患者 = 新增设备患者(
      夹具.主机构.id,
      '关键词患者',
      'A24000000001',
      '13800024001',
      '患者备注：需重点随访',
    );
    const 历史患者 = 新增设备患者(
      夹具.主机构.id,
      '历史解绑患者',
      'A24000000002',
      '13800024002',
      '解绑前备注需保留',
    );
    const 常规患者 = 新增设备患者(
      夹具.主机构.id,
      '常规患者',
      'A24000000003',
      '13800024003',
      '常规随访',
    );
    const 预设标签 = 数据库
      .prepare('SELECT id FROM tenant_preset_tags WHERE tenant_id = ? ORDER BY id ASC LIMIT 1')
      .get(夹具.主机构.id);
    if (预设标签) {
      数据库
        .prepare(
          'INSERT INTO patient_preset_tags (patient_id, preset_tag_id, created_at) VALUES (?, ?, ?)',
        )
        .run(关键词患者.患者编号, 预设标签.id, 时间);
    }
    数据库
      .prepare(
        'INSERT INTO patient_custom_tags (tenant_id, patient_id, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(夹具.主机构.id, 关键词患者.患者编号, '重点关注', 时间, 时间);

    const 新增事件 = ({ 机构编号, 患者, 规则, 日期, 标题, 是否已读 = 0, 详情 }) => {
      const [规则编号, 事件编码, 规则名称] = 规则;
      const 证据 = {
        ruleCode: 规则编号,
        eventCode: 事件编码,
        ruleName: 规则名称,
        evaluationDate: 日期,
        branches: [{ tag: `${规则编号}:1`, met: true, limit: 5, delta: [6] }],
        breaches: [
          { indicatorName: '验证指标', actualValue: 78, baseline: 72, limit: 5, delta: 6 },
        ],
      };
      return Number(
        数据库
          .prepare(`
            INSERT INTO abnormal_events (
              tenant_id, patient_id, tenant_device_id, device_id, device_mac,
              rule_code, event_code, rule_name, hit_status, eval_date,
              source_report_id, occur_time, is_read, idempotency_key,
              evidence_json, detail, created_at, updated_at, deleted
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'HIT', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0)
          `)
          .run(
            机构编号,
            患者.患者编号,
            患者.机构设备编号,
            患者.设备编号,
            `A24${String(事件编码).padStart(10, '0')}`,
            规则编号,
            事件编码,
            规则名称,
            日期,
            24000 + Number(事件编码),
            '2026-12-01T08:00:00.000+08:00',
            是否已读,
            `RULE:FIXTURE:${机构编号}:${日期}:${事件编码}`,
            JSON.stringify(证据),
            详情 ?? `${规则名称}：${标题}`,
            时间,
            时间,
          ).lastInsertRowid,
      );
    };

    const 主事件 = [];
    for (let 索引 = 0; 索引 < 14; 索引 += 1) {
      const 日期 = `2026-12-${String(索引 + 1).padStart(2, '0')}`;
      主事件.push(
        新增事件({
          机构编号: 夹具.主机构.id,
          患者: 索引 === 13 ? 历史患者 : 常规患者,
          规则: 规则目录夹具[索引],
          日期,
          标题: `基础事件${索引 + 1}`,
        }),
      );
    }
    const 关键词事件 = 新增事件({
      机构编号: 夹具.主机构.id,
      患者: 关键词患者,
      规则: 规则目录夹具[0],
      日期: '2026-12-20',
      标题: '关键词患者夜间组合线索',
      详情: 'H01 身体不适、感染相关线索：关键词患者夜间心率呼吸组合线索',
    });
    const 已读事件列表 = [
      新增事件({
        机构编号: 夹具.主机构.id,
        患者: 常规患者,
        规则: 规则目录夹具[5],
        日期: '2026-12-18',
        标题: '已读事件一',
        是否已读: 1,
      }),
      新增事件({
        机构编号: 夹具.主机构.id,
        患者: 常规患者,
        规则: 规则目录夹具[6],
        日期: '2026-12-19',
        标题: '已读事件二',
        是否已读: 1,
      }),
      新增事件({
        机构编号: 夹具.主机构.id,
        患者: 常规患者,
        规则: 规则目录夹具[8],
        日期: '2026-12-21',
        标题: '已读事件三',
        是否已读: 1,
      }),
    ];
    const 新增已读记录 = 数据库.prepare(`
      INSERT INTO reading_records (
        tenant_id, patient_id, tenant_device_id, metric, event_id,
        reader_user_id, reader_account, reader_name, read_at, created_at, updated_at
      ) VALUES (?, ?, ?, 'H06', ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const 事件编号 of 已读事件列表) {
      新增已读记录.run(
        夹具.主机构.id,
        常规患者.患者编号,
        常规患者.机构设备编号,
        事件编号,
        夹具.管理员.id,
        夹具.管理员.mobile,
        夹具.管理员.mobile,
        '2026-12-22T08:30:00.000+08:00',
        时间,
        时间,
      );
    }
    数据库
      .prepare('UPDATE patients SET tenant_device_id = NULL, device_mac = NULL, updated_at = ? WHERE id = ?')
      .run(时间, 历史患者.患者编号);

    const 并发患者 = 新增设备患者(
      夹具.并发机构.id,
      '并发阅读患者',
      'A24000000004',
      '13800024004',
      '并发标读验证',
    );
    const 并发事件 = 新增事件({
      机构编号: 夹具.并发机构.id,
      患者: 并发患者,
      规则: 规则目录夹具[12],
      日期: '2026-12-23',
      标题: '并发标读事件',
    });
    return {
      关键词患者编号: 关键词患者.患者编号,
      历史患者编号: 历史患者.患者编号,
      历史患者设备编号: 历史患者.机构设备编号,
      基础事件编号列表: 主事件,
      关键词事件编号: 关键词事件,
      已读事件编号列表: 已读事件列表,
      并发事件编号: 并发事件,
      并发患者编号: 并发患者.患者编号,
      并发机构设备编号: 并发患者.机构设备编号,
    };
  } finally {
    数据库.close();
  }
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket24-'));
const 数据目录 = path.join(临时目录, 'data');
const 数据库文件 = path.join(数据目录, 'tcm.sqlite');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;
let 主机构;
let 并发机构;
let 管理员;
let 管理员上下文;
let 普通账号上下文;
let 并发管理员甲;
let 并发管理员甲上下文;
let 并发管理员乙;
let 并发管理员乙上下文;
let 事件夹具;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  服务 = 启动服务(端口, 数据目录);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  主机构 = await 创建机构(超级管理员上下文, baseURL, '清和堂异常事件验证中心', '13700024001');
  并发机构 = await 创建机构(超级管理员上下文, baseURL, '仁和堂并发标读验证中心', '13700024002');

  ({ 账号: 管理员, 上下文: 管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    主机构,
    '13700024011',
  ));
  const 普通账号结果 = await 准备普通账号(浏览器, baseURL, 管理员上下文, '13700024021');
  普通账号上下文 = 普通账号结果.上下文;

  ({ 账号: 并发管理员甲, 上下文: 并发管理员甲上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    并发机构,
    '13700024012',
  ));
  ({ 账号: 并发管理员乙, 上下文: 并发管理员乙上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    并发机构,
    '13700024013',
  ));

  事件夹具 = 写入事件夹具(数据库文件, { 主机构, 并发机构, 管理员 });
} catch (错误) {
  if (服务) await 停止服务(服务);
  if (浏览器) await 浏览器.close();
  await rm(临时目录, { recursive: true, force: true });
  throw 错误;
}

let 管理页;
let 只读页;

try {
  const 未读列表响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/abnormal-events?status=unread&sort=latest&page=1&pageSize=5`,
  );
  assert.equal(未读列表响应.status(), 200, '机构管理员应能读取未读异常事件');
  const 未读列表 = await 读取JSON(未读列表响应);
  assert.deepEqual(未读列表.summary, { total: 18, unread: 15, read: 3 });
  assert.equal(未读列表.total, 15);
  assert.equal(未读列表.totalPages, 3);
  assert.equal(未读列表.items.length, 5);
  assert.equal(未读列表.ruleOptions.length, 14, '异常类型筛选项应覆盖 14 类规则');
  assert.equal(未读列表.items[0].ruleCode, 'H01');
  assert.equal(未读列表.items[0].evalDate, '2026-12-20');
  assert.equal(未读列表.items[0].source, 'RULE_TASK');

  const 加载页 = await 管理员上下文.newPage();
  let 已放行列表 = false;
  await 加载页.route('**/api/tenant/abnormal-events?**', async (route) => {
    if (!已放行列表) {
      已放行列表 = true;
      await new Promise((resolve) => setTimeout(resolve, 600));
    }
    await route.continue();
  });
  await 加载页.goto('/tenant/abnormal-events', { waitUntil: 'domcontentloaded' });
  await 加载页.getByText('正在加载异常事件…').waitFor();
  await 加载页.getByRole('heading', { name: '异常事件', exact: true }).waitFor();
  await 加载页.close();

  const 无权限页 = await 管理员上下文.newPage();
  await 无权限页.route('**/api/tenant/abnormal-events?**', (route) =>
    route.fulfill({
      status: 403,
      contentType: 'application/json',
      body: JSON.stringify({ code: 'FORBIDDEN', message: '没有该操作权限' }),
    }),
  );
  await 无权限页.goto('/tenant/abnormal-events', { waitUntil: 'domcontentloaded' });
  await 无权限页.getByText('没有访问异常事件的权限', { exact: true }).waitFor();
  await 无权限页.close();

  const 失败重试页 = await 管理员上下文.newPage();
  let 失败次数 = 0;
  await 失败重试页.route('**/api/tenant/abnormal-events?**', async (route) => {
    if (失败次数 === 0) {
      失败次数 += 1;
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ code: 'TEMP_FAILURE', message: '模拟异常事件加载失败' }),
      });
      return;
    }
    await route.continue();
  });
  await 失败重试页.goto('/tenant/abnormal-events', { waitUntil: 'domcontentloaded' });
  await 失败重试页.getByText('模拟异常事件加载失败', { exact: true }).waitFor();
  await 失败重试页.getByRole('button', { name: '重新加载', exact: true }).click();
  const 未读标签 = 失败重试页.getByRole('tab', { name: /未读事件\s*15/ });
  const 已读标签 = 失败重试页.getByRole('tab', { name: /已读事件\s*3/ });
  await 未读标签.waitFor();
  assert.equal(await 未读标签.evaluate((元素) => 元素.ownerDocument.defaultView.getComputedStyle(元素).backgroundColor), 'rgb(232, 244, 238)', '选中标签使用浅绿，而非主操作实色');
  await 失败重试页.unroute('**/api/tenant/abnormal-events?**');
  let 已读请求数 = 0;
  await 失败重试页.route('**/api/tenant/abnormal-events?**', async (route) => {
    if (new URL(route.request().url()).searchParams.get('status') === 'read' && ++已读请求数 === 1) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  await 已读标签.click();
  await 失败重试页.getByRole('alert').first().waitFor({ timeout: 4000 });
  assert.equal(await 未读标签.getAttribute('aria-selected'), 'true', '切换失败后应继续显示与数据一致的未读标签');
  assert.equal(await 已读标签.getAttribute('aria-selected'), 'false');
  await 点击并等待列表(失败重试页, () => 失败重试页.getByRole('button', { name: '重试切换', exact: true }).click());
  const 已读表格 = 失败重试页.getByRole('table', { name: '异常事件列表', exact: true });
  await 已读表格.getByText('已读', { exact: true }).first().waitFor();
  assert.equal(await 已读标签.getAttribute('aria-selected'), 'true');
  assert.equal(await 已读表格.getByText('未读', { exact: true }).count(), 0);
  assert.equal(await 已读表格.getByText('已读', { exact: true }).count(), 3);
  assert.equal(已读请求数, 2, '一次失败切换和一次重试应各请求一次已读列表');
  await 失败重试页.close();

  管理页 = await 管理员上下文.newPage();
  await 管理页.goto('/tenant/abnormal-events', { waitUntil: 'domcontentloaded' });
  await 管理页.getByRole('heading', { name: '异常事件', exact: true }).waitFor();
  await 管理页.getByRole('tab', { name: /未读事件\s*15/ }).waitFor();
  await 管理页.getByRole('tab', { name: /已读事件\s*3/ }).waitFor();
  await 管理页.getByText(/内部定时规则任务/).waitFor();
  const 事件表格 = 管理页.getByRole('table', { name: '异常事件列表', exact: true });

  await 选择后台选项(管理页.getByLabel('异常类型'), 'H09');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 事件表格.getByText('H09', { exact: true }).waitFor();
  assert.equal(await 事件表格.locator('tbody tr').count(), 1, '按 14 类异常编码筛选应只显示匹配事件');

  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());
  await 管理页.getByLabel('关键词').fill('关键词患者');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 事件表格.getByRole('button', { name: '关键词患者', exact: true }).waitFor();
  assert.equal(await 事件表格.locator('tbody tr').count(), 1, '关键词应匹配患者姓名');

  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());
  await 输入后台日期(管理页.getByLabel('开始日期'), '2026-12-01');
  await 输入后台日期(管理页.getByLabel('结束日期'), '2026-12-03');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 事件表格.getByText('H03', { exact: true }).waitFor();
  assert.equal(await 事件表格.locator('tbody tr').count(), 3, '日期范围应包含起止日期');

  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());
  await 选择后台选项(管理页.getByLabel('排序'), 'earliest');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 事件表格.getByText('H01', { exact: true }).first().waitFor();
  assert.match(
    await 事件表格.locator('tbody tr').first().innerText(),
    /2026-12-01/,
    '最早排序应把最早事件放在首位',
  );

  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());
  await 选择后台选项(管理页.getByLabel('每页数量'), '5');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 管理页.getByText('第 1 / 3 页', { exact: true }).waitFor();
  await 管理页.getByRole('button', { name: '下一页', exact: true }).click();
  await 管理页.getByText('第 2 / 3 页', { exact: true }).waitFor();

  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());
  await 管理页.getByLabel('关键词').fill('不存在的异常关键词');
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '查询', exact: true }).click());
  await 管理页.getByText('暂无符合条件的未读异常事件', { exact: true }).waitFor();
  await 点击并等待列表(管理页, () => 管理页.getByRole('button', { name: '重置筛选', exact: true }).click());

  const 关键词行 = 事件表格.locator('tbody tr').filter({ hasText: '关键词患者' });
  await 关键词行.getByRole('button', { name: '关键词患者', exact: true }).click();
  let 患者抽屉 = 管理页.getByRole('dialog', { name: '患者资料', exact: true });
  await 患者抽屉.getByText('13800024001', { exact: true }).waitFor();
  await 患者抽屉.getByText('A24000000001', { exact: true }).waitFor();
  await 患者抽屉.getByText('患者备注：需重点随访', { exact: true }).waitFor();
  await 患者抽屉.getByText('重点关注', { exact: true }).waitFor();
  await 患者抽屉.getByRole('button', { name: '关闭患者资料', exact: true }).click();

  await 关键词行.getByRole('button', { name: '查看详情', exact: true }).click();
  const 事件详情 = 管理页.getByRole('dialog', { name: '事件详情', exact: true });
  await 事件详情.getByText('H01', { exact: true }).first().waitFor();
  await 事件详情.getByText('5101', { exact: true }).first().waitFor();
  await 事件详情.getByText(/验证指标/).waitFor();
  await 事件详情.getByRole('button', { name: '关键词患者', exact: true }).click();
  患者抽屉 = 管理页.getByRole('dialog', { name: '患者资料', exact: true });
  await 患者抽屉.getByText('13800024001', { exact: true }).waitFor();
  assert.equal(await 管理页.getByRole('dialog').count(), 2, '从事件详情打开患者资料应叠加两个抽屉');
  await 患者抽屉.getByRole('button', { name: '关闭患者资料', exact: true }).click();
  await 事件详情.waitFor();
  await 事件详情.getByRole('button', { name: '关闭事件详情', exact: true }).click();

  await 点击并等待列表(管理页, () => 管理页.getByRole('tab', { name: /已读事件\s*3/ }).click());
  const 已读H09行 = 事件表格.locator('tbody tr').filter({ hasText: 'H09' });
  await 已读H09行.getByRole('button', { name: '查看详情', exact: true }).click();
  const 已读详情 = 管理页.getByRole('dialog', { name: '事件详情', exact: true });
  assert.equal(await 已读详情.getByRole('button', { name: '标为已读', exact: true }).count(), 0);
  await 已读详情.getByLabel('事件备注').fill('已复核，建议随访');
  await 已读详情.getByRole('button', { name: '保存备注', exact: true }).click();
  await 已读详情.getByText('事件备注已保存', { exact: true }).waitFor();
  await 已读详情.getByRole('button', { name: '关闭事件详情', exact: true }).click();

  await 点击并等待列表(管理页, () => 管理页.getByRole('tab', { name: /未读事件\s*15/ }).click());
  const 待单条标读行 = 事件表格.locator('tbody tr').filter({ hasText: '关键词患者' });
  await 待单条标读行.getByRole('button', { name: '标为已读', exact: true }).click();
  await 管理页.getByRole('tab', { name: /未读事件\s*14/ }).waitFor();
  await 管理页.getByRole('tab', { name: /已读事件\s*4/ }).waitFor();

  await 管理页
    .getByRole('checkbox', { name: `选择事件 ${事件夹具.基础事件编号列表[13]}`, exact: true })
    .check();
  await 管理页
    .getByRole('checkbox', { name: `选择事件 ${事件夹具.基础事件编号列表[12]}`, exact: true })
    .check();
  await 管理页.getByRole('button', { name: '批量标为已读', exact: true }).click();
  await 管理页.getByRole('tab', { name: /未读事件\s*12/ }).waitFor();
  await 管理页.getByRole('tab', { name: /已读事件\s*6/ }).waitFor();

  await 管理页.getByRole('button', { name: '全部标为已读', exact: true }).click();
  const 全部确认 = 管理页.getByRole('dialog', { name: '确认全部标为已读', exact: true });
  await 全部确认.getByRole('button', { name: '取消', exact: true }).click();
  await 管理页.getByRole('tab', { name: /未读事件\s*12/ }).waitFor();
  await 管理页.getByRole('button', { name: '全部标为已读', exact: true }).click();
  await 管理页.getByRole('button', { name: '确认全部标为已读', exact: true }).click();
  await 管理页.getByRole('tab', { name: /未读事件\s*0/ }).waitFor();
  await 管理页.getByRole('tab', { name: /已读事件\s*18/ }).waitFor();
  await 管理页.getByText('暂无符合条件的未读异常事件', { exact: true }).waitFor();

  只读页 = await 普通账号上下文.newPage();
  await 只读页.goto('/tenant/abnormal-events', { waitUntil: 'domcontentloaded' });
  await 只读页.getByRole('heading', { name: '异常事件', exact: true }).waitFor();
  await 只读页.getByRole('tab', { name: /已读事件\s*18/ }).waitFor();
  assert.equal(await 只读页.getByRole('checkbox').count(), 0, '普通账号不得看到事件复选框');
  assert.equal(await 只读页.getByRole('button', { name: '批量标为已读', exact: true }).count(), 0);
  assert.equal(await 只读页.getByRole('button', { name: '全部标为已读', exact: true }).count(), 0);
  assert.equal(await 只读页.getByRole('button', { name: '标为已读', exact: true }).count(), 0);

  await 点击并等待列表(只读页, () => 只读页.getByRole('tab', { name: /已读事件\s*18/ }).click());
  const 只读表格 = 只读页.getByRole('table', { name: '异常事件列表', exact: true });
  await 只读表格.locator('tbody tr').first().getByRole('button', { name: '查看详情', exact: true }).click();
  const 只读详情 = 只读页.getByRole('dialog', { name: '事件详情', exact: true });
  await 只读详情.getByText('事件详情', { exact: true }).waitFor();
  assert.equal(await 只读详情.getByLabel('事件备注').count(), 0, '普通账号详情不得出现备注输入框');
  assert.equal(await 只读详情.getByRole('button', { name: '保存备注', exact: true }).count(), 0);
  assert.equal(await 只读详情.getByRole('button', { name: '标为已读', exact: true }).count(), 0);
  await 只读详情.getByRole('button', { name: '关闭事件详情', exact: true }).click();

  const 写入目标 = 事件夹具.基础事件编号列表[10];
  assert.equal(
    (await 普通账号上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${写入目标}/read`)).status(),
    403,
    '普通账号单条标读必须被拒绝',
  );
  assert.equal(
    (await 普通账号上下文.request.post(`${baseURL}/api/tenant/abnormal-events/read`, {
      data: { ids: [写入目标] },
    })).status(),
    403,
    '普通账号批量标读必须被拒绝',
  );
  assert.equal(
    (await 普通账号上下文.request.post(`${baseURL}/api/tenant/abnormal-events/read-all`, {
      data: { confirmed: true },
    })).status(),
    403,
    '普通账号全部标读必须被拒绝',
  );
  assert.equal(
    (await 普通账号上下文.request.patch(`${baseURL}/api/tenant/abnormal-events/${写入目标}/remark`, {
      data: { remark: '普通账号不能修改备注' },
    })).status(),
    403,
    '普通账号修改备注必须被拒绝',
  );

  const 历史列表响应 = await 管理员上下文.request.get(
    `${baseURL}/api/tenant/abnormal-events?status=read&keyword=${encodeURIComponent('历史解绑患者')}`,
  );
  assert.equal(历史列表响应.status(), 200);
  const 历史列表 = await 读取JSON(历史列表响应);
  assert.equal(历史列表.items.length, 1, '解绑患者的历史异常事件必须仍可查看');
  assert.equal(历史列表.items[0].ruleCode, 'H14');
  assert.equal(历史列表.items[0].patientName, '历史解绑患者');

  const 并发读响应 = await Promise.all([
    并发管理员甲上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${事件夹具.并发事件编号}/read`),
    并发管理员乙上下文.request.post(`${baseURL}/api/tenant/abnormal-events/${事件夹具.并发事件编号}/read`),
  ]);
  assert.deepEqual(并发读响应.map((响应) => 响应.status()), [200, 200]);
  const 并发详情响应 = await 并发管理员甲上下文.request.get(
    `${baseURL}/api/tenant/abnormal-events/${事件夹具.并发事件编号}`,
  );
  assert.equal(并发详情响应.status(), 200);
  const 并发详情 = (await 并发详情响应.json()).item;
  assert.equal(并发详情.isRead, true);
  const 首位阅读账号 = 并发详情.readByAccount;
  assert.ok(
    [并发管理员甲.mobile, 并发管理员乙.mobile].includes(首位阅读账号),
    '并发标读后应保留其中一个先阅读账号',
  );
  const 后续管理员上下文 =
    首位阅读账号 === 并发管理员甲.mobile ? 并发管理员乙上下文 : 并发管理员甲上下文;
  assert.equal(
    (await 后续管理员上下文.request.post(
      `${baseURL}/api/tenant/abnormal-events/${事件夹具.并发事件编号}/read`,
    )).status(),
    200,
  );
  const 后续详情响应 = await 后续管理员上下文.request.get(
    `${baseURL}/api/tenant/abnormal-events/${事件夹具.并发事件编号}`,
  );
  const 后续详情 = (await 后续详情响应.json()).item;
  assert.equal(
    后续详情.readByAccount,
    首位阅读账号,
    '后续标读不得覆盖先阅读医师',
  );

  const 核对数据库 = new DatabaseSync(数据库文件, { readOnly: true });
  try {
    assert.equal(
      Number(核对数据库.prepare('SELECT COUNT(*) AS count FROM abnormal_events WHERE tenant_id = ?').get(主机构.id).count),
      18,
    );
    assert.equal(
      Number(核对数据库.prepare('SELECT COUNT(*) AS count FROM reading_records WHERE tenant_id = ?').get(主机构.id).count),
      18,
      '全部标读后每条事件应且仅应有一条阅读记录',
    );
    const 备注记录 = 核对数据库
      .prepare('SELECT content, author_account FROM patient_remarks WHERE event_id = ?')
      .get(事件夹具.已读事件编号列表[2]);
    assert.ok(备注记录, '事件备注必须持久化到 patient_remarks');
    assert.equal(备注记录.content, '已复核，建议随访');
    assert.equal(备注记录.author_account, 管理员.mobile);
    const 历史事件 = 核对数据库
      .prepare('SELECT patient_id, is_read FROM abnormal_events WHERE id = ?')
      .get(事件夹具.基础事件编号列表[13]);
    assert.ok(历史事件);
    assert.equal(历史事件.patient_id, 事件夹具.历史患者编号);
    assert.equal(历史事件.is_read, 1);
    const 并发阅读记录 = 核对数据库
      .prepare('SELECT COUNT(*) AS count, MIN(reader_account) AS account FROM reading_records WHERE event_id = ?')
      .get(事件夹具.并发事件编号);
    assert.equal(Number(并发阅读记录.count), 1);
    assert.equal(并发阅读记录.account, 首位阅读账号);
    const 审计数 = Number(
      核对数据库
        .prepare("SELECT COUNT(*) AS count FROM audit_logs WHERE action LIKE 'tenant_admin.abnormal_event.%'")
        .get().count,
    );
    assert.ok(审计数 >= 5, '标读与备注修改应写入审计日志留痕');
  } finally {
    核对数据库.close();
  }

  console.log(`通过：${测试名称}`);
} finally {
  if (管理页) await 管理页.close().catch(() => {});
  if (只读页) await 只读页.close().catch(() => {});
  if (浏览器) await 浏览器.close();
  if (服务) await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
