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
const 测试名称 = 'Ticket 06：全局设备目录、单台维护与总后台批量导入';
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

async function 创建设备(request, baseURL, 设备) {
  return await request.post(`${baseURL}/api/devices`, { data: 设备 });
}

async function 读取设备列表(request, baseURL) {
  const response = await request.get(`${baseURL}/api/devices`);
  assert.equal(response.status(), 200, '平台账号应能读取全局设备目录');
  return (await response.json()).items;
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

async function 准备平台运营账号(超级管理员上下文, baseURL, 手机号) {
  const 创建响应 = await 超级管理员上下文.request.post(`${baseURL}/api/platform-users`, {
    data: { mobile: 手机号, role: 'platform_operator', status: 'enabled' },
  });
  assert.equal(创建响应.status(), 201, '应能创建平台运营账号夹具');
  const 运营账号 = (await 创建响应.json()).item;
  const 运营上下文 = await 超级管理员上下文.browser().newContext({
    baseURL,
    viewport: { width: 1440, height: 1000 },
  });
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营账号.mobile, '888888')).status(), 200);
  const 改密 = await 运营上下文.request.post(`${baseURL}/api/auth/change-password`, {
    data: { currentPassword: '888888', newPassword: 'Operator123' },
  });
  assert.equal(改密.status(), 200, '运营账号应能完成首次改密');
  assert.equal((await 接口登录(运营上下文.request, baseURL, 运营账号.mobile, 'Operator123')).status(), 200);
  return { 运营账号, 运营上下文 };
}

const 数据目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket-06-'));
let 服务;
let 浏览器;

try {
  assert.ok(
    existsSync(前端产物),
    `缺少已构建的平台管理端页面 ${path.relative(根目录, 前端产物)}，请先执行 npm run build`,
  );

  const port = await 获取空闲端口();
  const baseURL = `http://127.0.0.1:${port}`;
  服务 = 启动服务(port, 数据目录);
  await 等待服务可用(baseURL, 服务);

  const 浏览器路径 = 查找浏览器路径();
  assert.ok(浏览器路径, '执行环境缺少可用的 Chrome 或 Edge 浏览器');
  浏览器 = await chromium.launch({ headless: true, executablePath: 浏览器路径 });
  const 超级管理员上下文 = await 浏览器.newContext({ baseURL });
  assert.equal(
    (await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(),
    200,
    '超级管理员应能登录',
  );
  const { 运营上下文 } = await 准备平台运营账号(
    超级管理员上下文,
    baseURL,
    '13800006001',
  );
  const 甲机构 = await 创建机构(超级管理员上下文.request, baseURL, {
    fullName: '清和堂中医睡眠中心',
    shortName: '清和堂',
    contactName: '周主任',
    contactMobile: '13700006001',
  });

  // 1. 平台运营人员可单台新增；MAC 去首尾空白并转大写，名称为空时生成默认值。
  const 创建响应 = await 创建设备(运营上下文.request, baseURL, {
    mac: '  a1b2c3d4e5f6  ',
    model: '  M-01  ',
    name: '   ',
  });
  assert.equal(创建响应.status(), 201, '平台运营人员应能新增全局设备');
  const 首台设备 = (await 创建响应.json()).item;
  assert.equal(首台设备.mac, 'A1B2C3D4E5F6', 'MAC 应去除首尾空白并规范为大写');
  assert.equal(首台设备.model, 'M-01', '型号应去除首尾空白');
  assert.equal(首台设备.name, '睡眠看护器 E5F6', '名称留空时应使用 MAC 后 4 位生成默认名称');
  assert.equal(首台设备.importedTenant, null, '新设备不应预先归属机构');
  await 读取设备列表(运营上下文.request, baseURL).then((items) => {
    assert.ok(items.some((设备) => 设备.id === 首台设备.id), '新设备应出现在全局设备目录');
  });

  // 2. 纯字母、纯数字 MAC 均有效；不访问也不校验任何外部设备系统。
  const 纯字母响应 = await 创建设备(超级管理员上下文.request, baseURL, {
    mac: 'abcdefabcdef',
    model: '型号 A',
    name: '纯字母设备',
  });
  assert.equal(纯字母响应.status(), 201, '12 位纯字母 MAC 应有效');
  assert.equal((await 纯字母响应.json()).item.mac, 'ABCDEFABCDEF');
  const 纯数字响应 = await 创建设备(超级管理员上下文.request, baseURL, {
    mac: '123456789012',
    model: '型号 1',
    name: '纯数字设备',
  });
  assert.equal(纯数字响应.status(), 201, '12 位纯数字 MAC 应有效，不要求同时包含字母和数字');
  const 纯数字设备 = (await 纯数字响应.json()).item;

  // 3. 重复 MAC 忽略大小写与空白，返回冲突；格式和型号校验返回字段错误。
  const 重复响应 = await 创建设备(运营上下文.request, baseURL, {
    mac: ' a1B2c3D4e5F6 ',
    model: '重复型号',
    name: '重复设备',
  });
  assert.equal(重复响应.status(), 409, '全局目录中已存在的 MAC 应被拒绝');
  assert.equal((await 重复响应.json()).code, 'DEVICE_MAC_DUPLICATE');

  for (const [非法MAC, 原因] of [
    ['ABCDEFABCDE', '少于 12 位'],
    ['ABCDEFABCDEFG', '多于 12 位'],
    ['ABCDEFABCDE-', '包含非英文字母或数字'],
    ['中文MAC12345', '包含非 ASCII 字母数字'],
  ]) {
    const 响应 = await 创建设备(超级管理员上下文.request, baseURL, {
      mac: 非法MAC,
      model: '测试型号',
      name: '非法设备',
    });
    assert.equal(响应.status(), 400, `${原因}的 MAC 应返回 400`);
    assert.ok((await 响应.json()).fieldErrors?.mac, `${原因}应返回 MAC 字段错误`);
  }
  const 空型号响应 = await 创建设备(超级管理员上下文.request, baseURL, {
    mac: '000000000010',
    model: '   ',
    name: '空型号',
  });
  assert.equal(空型号响应.status(), 400);
  assert.ok((await 空型号响应.json()).fieldErrors?.model);
  const 超长型号响应 = await 创建设备(超级管理员上下文.request, baseURL, {
    mac: '000000000011',
    model: '型'.repeat(33),
    name: '超长型号',
  });
  assert.equal(超长型号响应.status(), 400, '型号超过 32 字符应被拒绝');
  assert.ok((await 超长型号响应.json()).fieldErrors?.model);

  // 4. 平台账号可维护 MAC、型号和名称；改成已有 MAC 同样被拒绝。
  const 修改响应 = await 运营上下文.request.patch(`${baseURL}/api/devices/${纯数字设备.id}`, {
    data: { mac: 'ffffeeee0001', model: '升级型号', name: '床边看护器' },
  });
  assert.equal(修改响应.status(), 200, '平台运营人员应能维护设备信息');
  const 修改后设备 = (await 修改响应.json()).item;
  assert.deepEqual(
    { mac: 修改后设备.mac, model: 修改后设备.model, name: 修改后设备.name },
    { mac: 'FFFFEEEE0001', model: '升级型号', name: '床边看护器' },
  );
  const 改重复响应 = await 运营上下文.request.patch(`${baseURL}/api/devices/${纯数字设备.id}`, {
    data: { mac: 'abcdefabcdef' },
  });
  assert.equal(改重复响应.status(), 409, '编辑设备时不能改成目录中已有的 MAC');

  // 5. 批量导入有效 CSV：兼容 BOM、中文表头、引号和空名称默认值。
  const 有效CSV = '\uFEFFMAC,型号,名称\r\n001122334455,"导入型号,一",\r\naabbccddeeff,导入型号二,批量自定义\r\n';
  const 导入响应 = await 运营上下文.request.post(`${baseURL}/api/devices/import`, {
    multipart: {
      file: {
        name: 'devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(有效CSV, 'utf8'),
      },
    },
  });
  assert.equal(导入响应.status(), 201, '平台运营人员应能批量导入有效设备文件');
  const 导入结果 = await 导入响应.json();
  assert.equal(导入结果.importedCount, 2, '应导入两份有效设备记录');
  const 导入首台 = 导入结果.items.find((设备) => 设备.mac === '001122334455');
  assert.ok(导入首台, '导入结果应包含规范化 MAC');
  assert.equal(导入首台.model, '导入型号,一', 'CSV 引号内的逗号应保持在型号中');
  assert.equal(导入首台.name, '睡眠看护器 4455', '批量导入名称留空时也应生成默认名称');
  assert.equal(导入首台.importedTenant, null);

  // 6. 无效或重复文件整批拒绝，不留下部分导入数据。
  const 文件内重复CSV = 'MAC,型号,名称\nABCDEF000001,型号,同名\nabcdef000001,型号,同名\n';
  const 文件内重复响应 = await 运营上下文.request.post(`${baseURL}/api/devices/import`, {
    multipart: {
      file: {
        name: 'duplicate-inside.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(文件内重复CSV, 'utf8'),
      },
    },
  });
  assert.equal(文件内重复响应.status(), 409, '文件内忽略大小写后重复的 MAC 应被拒绝');
  assert.equal((await 文件内重复响应.json()).code, 'DEVICE_MAC_DUPLICATE');

  const 已存在重复CSV =
    'MAC,型号,名称\nABCDEF000002,新型号,新设备\n a1b2c3d4e5f6 ,旧设备,重复\n';
  const 已存在重复响应 = await 运营上下文.request.post(`${baseURL}/api/devices/import`, {
    multipart: {
      file: {
        name: 'duplicate-existing.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(已存在重复CSV, 'utf8'),
      },
    },
  });
  assert.equal(已存在重复响应.status(), 409, '与全局目录已有 MAC 重复的文件应被拒绝');
  assert.equal((await 已存在重复响应.json()).code, 'DEVICE_MAC_DUPLICATE');

  const 错误行CSV = 'MAC,型号,名称\nABCDEF000003,有效型号,有效设备\nBAD-MAC,无效型号,无效设备\n';
  const 错误行响应 = await 运营上下文.request.post(`${baseURL}/api/devices/import`, {
    multipart: {
      file: {
        name: 'invalid-row.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(错误行CSV, 'utf8'),
      },
    },
  });
  assert.equal(错误行响应.status(), 400, '文件内存在格式错误行时应拒绝导入');
  const 拒绝后列表 = await 读取设备列表(运营上下文.request, baseURL);
  for (const 不应存在 of ['ABCDEF000001', 'ABCDEF000002', 'ABCDEF000003']) {
    assert.equal(
      拒绝后列表.some((设备) => 设备.mac === 不应存在),
      false,
      `被拒绝批次中的 ${不应存在} 不应被部分写入`,
    );
  }

  // 7. 页面入口对平台运营人员可见；未归属设备显示“未被机构导入”，页面可新增和上传 CSV。
  const 运营页面 = await 运营上下文.newPage();
  await 运营页面.goto('/devices');
  await 运营页面.getByRole('heading', { name: '设备目录', exact: true }).waitFor();
  const 未归属行 = 运营页面.getByRole('row', { name: /A1B2C3D4E5F6/ });
  const 导入控件 = 运营页面.getByLabel('导入设备清单', { exact: true });
  for (const [定位器, 伪元素] of [
    [运营页面.getByRole('heading', { name: '导入设备清单', exact: true }), null],
    [运营页面.getByRole('heading', { name: '设备清单与占用机构', exact: true }), null],
    [未归属行.getByRole('cell', { name: 'A1B2C3D4E5F6', exact: true }), null],
    [导入控件, '::file-selector-button'],
  ]) {
    const 字体 = await 定位器.evaluate((元素, 目标) => 元素.ownerDocument.defaultView.getComputedStyle(元素, 目标).fontFamily, 伪元素);
    assert.equal(字体, '"Microsoft YaHei", sans-serif', '设备目录标题、MAC 地址和文件选择按钮应使用微软雅黑');
  }
  await 未归属行.getByText('未被机构导入', { exact: true }).waitFor();
  const 表头在首屏 = await 运营页面.getByRole('columnheader', { name: 'MAC', exact: true }).evaluate((元素) => {
    const { top, bottom } = 元素.getBoundingClientRect();
    return top >= 0 && bottom <= 元素.ownerDocument.defaultView.innerHeight;
  });
  assert.equal(表头在首屏, true, '设备目录首次打开时应能在首屏看到设备表头，无需滚动越过标题');
  assert.equal(
    await 运营页面.getByRole('button', { name: /删除/ }).count(),
    0,
    '平台运营人员页面不应提供删除设备入口',
  );

  await 运营页面.getByRole('button', { name: '新增设备', exact: true }).click();
  const 新增对话框 = 运营页面.getByRole('dialog', { name: '新增设备' });
  await 新增对话框.getByLabel('MAC', { exact: true }).fill('000000000001');
  await 新增对话框.getByLabel('型号', { exact: true }).fill('界面型号');
  await 新增对话框.getByLabel('设备名称', { exact: true }).fill('');
  const [页面新增响应] = await Promise.all([
    运营页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/devices'
      );
    }),
    新增对话框.getByRole('button', { name: '确认新增', exact: true }).click(),
  ]);
  assert.equal(页面新增响应.status(), 201, '页面应能调用生产接口新增设备');
  await 运营页面.getByRole('row', { name: /000000000001/ }).getByText('睡眠看护器 0001', { exact: true }).waitFor();

  const 页面导入CSV = 'MAC,型号,名称\n112233445566,页面导入型号,页面导入设备\n';
  await 运营页面.getByLabel('导入设备清单', { exact: true }).setInputFiles({
    name: 'page-devices.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(页面导入CSV, 'utf8'),
  });
  const 目录表格 = 运营页面.getByRole('table', { name: '全局设备目录', exact: true });
  let 导入请求次数 = 0;
  let 目录请求次数 = 0;
  运营页面.on('request', (请求) => {
    if (请求.method() === 'POST' && new URL(请求.url()).pathname === '/api/devices/import') 导入请求次数 += 1;
  });
  await 运营页面.route('**/api/devices', async (route) => {
    if (route.request().method() === 'GET' && ++目录请求次数 === 1) {
      await route.abort('failed');
      return;
    }
    await route.continue();
  });
  const [页面导入响应] = await Promise.all([
    运营页面.waitForResponse((response) => {
      return (
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/api/devices/import'
      );
    }),
    运营页面.getByRole('button', { name: '导入设备', exact: true }).click(),
  ]);
  assert.equal(页面导入响应.status(), 201, '页面应能上传 CSV 完成批量导入');
  const 页面导入反馈 = 运营页面.getByRole('region', { name: '设备导入结果', exact: true });
  await 页面导入反馈.getByText('成功导入 1 台，忽略 0 行', { exact: true }).waitFor();
  const 刷新失败 = 页面导入反馈.getByRole('alert').filter({ hasText: '设备已导入，列表刷新失败' });
  await 刷新失败.waitFor({ timeout: 3500 });
  await 目录表格.getByRole('row', { name: /000000000001/ }).waitFor();
  assert.equal(await 目录表格.getByRole('row', { name: /112233445566/ }).count(), 0);
  await 页面导入反馈.getByRole('button', { name: '重试刷新列表', exact: true }).click();
  await 刷新失败.waitFor({ state: 'hidden' });
  const 导入设备行 = 目录表格.getByRole('row', { name: /112233445566/ });
  await 导入设备行.getByText('页面导入设备', { exact: true }).waitFor();
  assert.equal(await 导入设备行.count(), 1, '刷新后同一设备只有一行');
  assert.equal(导入请求次数, 1, '重试刷新不能再次提交 CSV');
  assert.equal(目录请求次数, 2, '自动刷新和手动重试各请求一次');
  await 运营页面.unroute('**/api/devices');

  // 8. 设备存在归属后，总后台列表显示当前导入机构；本票不实现机构导入接口，直接准备占用夹具。
  const 数据库 = new DatabaseSync(path.join(数据目录, 'tcm.sqlite'));
  try {
    数据库.prepare('UPDATE devices SET tenant_id = ? WHERE mac = ?').run(甲机构.id, '001122334455');
  } finally {
    数据库.close();
  }
  await 运营页面.reload();
  await 运营页面.getByRole('row', { name: /001122334455/ }).getByText('清和堂中医睡眠中心', { exact: true }).waitFor();
  const 归属后列表 = await 读取设备列表(运营上下文.request, baseURL);
  const 已归属设备 = 归属后列表.find((设备) => 设备.mac === '001122334455');
  assert.equal(已归属设备.importedTenant?.id, 甲机构.id);
  assert.equal(已归属设备.importedTenant?.fullName, 甲机构.fullName);

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(数据目录, { recursive: true, force: true });
}
