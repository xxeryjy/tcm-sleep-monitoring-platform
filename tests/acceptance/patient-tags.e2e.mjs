import { 选择后台选项 } from './admin-controls.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';

const 根目录 = process.cwd();
const 服务入口 = path.join(根目录, 'server', 'index.js');
const 前端产物 = path.join(根目录, 'dist', 'client', 'index.html');
const 测试名称 = 'Ticket 16：患者标签维护、筛选与停用行为';
const 浏览器候选路径 = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];

const 甲设备MAC = 'A16000000001';
const 乙设备MAC = 'A16000000002';
const 甲患者手机号 = '13800016001';
const 乙患者手机号 = '13800016002';
const 机构联系人手机号 = '13700016001';
const 管理员手机号 = '13700016011';
const 普通账号手机号 = '13700016021';
const 二十四字符自定义标签 = '慢病随访重点观察患者标签'.repeat(2);
const 页面自定义标签 = '页面自定义标签';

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

async function 写入外部契约(文件, devices) {
  await writeFile(
    文件,
    `${JSON.stringify({ schemaVersion: 1, generatedAt: new Date().toISOString(), devices }, null, 2)}\n`,
    'utf8',
  );
}

async function 创建机构(request, baseURL, 名称, 联系人手机号) {
  const response = await request.post(`${baseURL}/api/tenants`, {
    multipart: {
      fullName: 名称,
      shortName: '标签',
      contactName: '周主任',
      contactMobile: 联系人手机号,
      status: 'enabled',
      remark: 'Ticket 16 患者标签验证',
      logo: {
        name: 'ticket16-tenant.png',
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

async function 获取患者列表(上下文, 查询 = '') {
  return await 上下文.request.get(`${baseURL}/api/tenant/patients${查询}`);
}

async function 保存患者标签(上下文, 患者编号, 输入) {
  return await 上下文.request.put(`${baseURL}/api/tenant/patients/${患者编号}/tags`, { data: 输入 });
}

let 浏览器;
let 服务;
const 临时目录 = await mkdtemp(path.join(tmpdir(), 'tcm-ticket16-'));
const 数据目录 = path.join(临时目录, 'data');
const 外部契约文件 = path.join(临时目录, 'external-device-bindings.json');
const 端口 = await 获取空闲端口();
const baseURL = `http://127.0.0.1:${端口}`;

try {
  assert.ok(existsSync(前端产物), '缺少前端构建产物，请先运行 npm run build');
  await 写入外部契约(外部契约文件, [
    {
      id: 1601,
      mac: 甲设备MAC,
      userId: 1601,
      mobile: 甲患者手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 1,
      lastOnlineTime: '2026-04-01T00:00:00.000Z',
    },
    {
      id: 1602,
      mac: 乙设备MAC,
      userId: 1602,
      mobile: 乙患者手机号,
      enabled: true,
      deleted: false,
      onlineStatus: 0,
      lastOnlineTime: '2026-04-02T00:00:00.000Z',
    },
  ]);

  服务 = 启动服务(端口, 数据目录, 外部契约文件);
  await 等待服务可用(baseURL, 服务);
  浏览器 = await chromium.launch({ headless: true, executablePath: 查找浏览器路径() });

  const 超级管理员上下文 = await 浏览器.newContext({ baseURL, viewport: { width: 1440, height: 1000 } });
  assert.equal((await 接口登录(超级管理员上下文.request, baseURL, 'admin', 'admin123')).status(), 200);
  const 机构 = await 创建机构(超级管理员上下文.request, baseURL, '清和堂患者标签验证中心', 机构联系人手机号);
  const { 上下文: 管理员上下文 } = await 创建机构管理员(
    超级管理员上下文,
    浏览器,
    baseURL,
    机构,
    管理员手机号,
  );
  const { 上下文: 普通账号上下文 } = await 准备普通账号上下文(
    浏览器,
    baseURL,
    管理员上下文,
    普通账号手机号,
  );

  for (const [mac, 名称] of [
    [甲设备MAC, '标签甲设备'],
    [乙设备MAC, '标签乙设备'],
  ]) {
    const 设备响应 = await 超级管理员上下文.request.post(`${baseURL}/api/devices`, {
      data: { mac, model: 'TCM-16', name: 名称 },
    });
    assert.equal(设备响应.status(), 201, `应能创建设备 ${mac}`);
  }
  const 导入响应 = await 管理员上下文.request.post(`${baseURL}/api/tenant/devices/import`, {
    multipart: {
      file: {
        name: 'ticket-16-devices.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(`MAC\n${甲设备MAC}\n${乙设备MAC}\n`, 'utf8'),
      },
    },
  });
  assert.equal(导入响应.status(), 200, '应能导入 Ticket 16 设备夹具');
  const 设备读取响应 = await 管理员上下文.request.get(`${baseURL}/api/tenant/devices`);
  assert.equal(设备读取响应.status(), 200);
  const 设备读取 = await 读取JSON(设备读取响应);
  const 甲设备 = 设备读取.items.find((项) => 项.mac === 甲设备MAC);
  const 乙设备 = 设备读取.items.find((项) => 项.mac === 乙设备MAC);
  assert.ok(甲设备?.patient?.id && 乙设备?.patient?.id, '设备同步后应产生两名患者');
  const 甲患者编号 = 甲设备.patient.id;
  const 乙患者编号 = 乙设备.patient.id;

  assert.equal(
    (await 管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${甲患者编号}`, {
      data: { name: '标签患者甲', remark: '标签多选用户' },
    })).status(),
    200,
  );
  assert.equal(
    (await 管理员上下文.request.patch(`${baseURL}/api/tenant/patients/${乙患者编号}`, {
      data: { name: '标签患者乙', remark: '标签隔离用户' },
    })).status(),
    200,
  );

  const 机构标签响应 = await 超级管理员上下文.request.get(
    `${baseURL}/api/tenants/${机构.id}/preset-tags`,
  );
  assert.equal(机构标签响应.status(), 200);
  const 机构标签 = (await 读取JSON(机构标签响应)).items;
  const 健康标签 = 机构标签.find((标签) => 标签.name === '健康');
  const 失眠标签 = 机构标签.find((标签) => 标签.name === '失眠');
  const 随访标签 = 机构标签.find((标签) => 标签.name === '随访中');
  assert.ok(健康标签 && 失眠标签 && 随访标签, '新机构应初始化默认预设标签');

  // 1. 机构管理员可多选预设标签并添加恰好 24 字符的当前患者自定义标签。
  const 初次保存响应 = await 保存患者标签(管理员上下文, 甲患者编号, {
    presetTagIds: [健康标签.id, 失眠标签.id],
    customTags: [二十四字符自定义标签],
  });
  assert.equal(初次保存响应.status(), 200, '机构管理员应能为患者保存多个预设标签和自定义标签');
  const 初次保存患者 = (await 读取JSON(初次保存响应)).item;
  assert.deepEqual(
    初次保存患者.presetTags.map((标签) => 标签.name),
    ['健康', '失眠'],
    '患者预设标签应允许互不排斥地任意多选，并按机构预设排序返回',
  );
  assert.deepEqual(
    初次保存患者.customTags,
    [二十四字符自定义标签],
    '24 字符自定义标签应完整保存',
  );

  const 超长保存响应 = await 保存患者标签(管理员上下文, 乙患者编号, {
    presetTagIds: [],
    customTags: [`${二十四字符自定义标签}超`],
  });
  assert.equal(超长保存响应.status(), 400, '超过 24 字符的自定义标签必须被拒绝');
  assert.equal((await 读取JSON(超长保存响应)).code, 'VALIDATION_ERROR');

  // 2. 自定义标签仅属于当前患者，列表提供本机构启用的预设标签选项。
  const 列表响应 = await 获取患者列表(管理员上下文);
  assert.equal(列表响应.status(), 200);
  const 列表 = await 读取JSON(列表响应);
  const 列表甲 = 列表.items.find((患者) => 患者.id === 甲患者编号);
  const 列表乙 = 列表.items.find((患者) => 患者.id === 乙患者编号);
  assert.deepEqual(列表甲?.customTags, [二十四字符自定义标签]);
  assert.deepEqual(列表乙?.customTags, [], '自定义标签不得出现在其他患者资料中');
  assert.deepEqual(
    列表.tagOptions.map((标签) => 标签.name),
    ['健康', '失眠', '夜间易醒', '呼吸异常', '随访中'],
    '患者标签选项应只展示本机构预设标签',
  );

  // 3. 患者列表支持按本机构预设标签筛选，普通账号可查看但不能编辑。
  const 筛选响应 = await 获取患者列表(管理员上下文, `?presetTagId=${健康标签.id}`);
  assert.equal(筛选响应.status(), 200);
  const 筛选结果 = await 读取JSON(筛选响应);
  assert.deepEqual(
    筛选结果.items.map((患者) => 患者.id),
    [甲患者编号],
    '按预设标签筛选应只返回关联该标签的患者',
  );
  const 普通列表响应 = await 获取患者列表(普通账号上下文);
  assert.equal(普通列表响应.status(), 200, '普通账号应能查看患者标签和筛选项');
  const 普通列表 = await 读取JSON(普通列表响应);
  assert.ok(普通列表.tagOptions.some((标签) => 标签.id === 健康标签.id));
  assert.equal(
    (await 保存患者标签(普通账号上下文, 甲患者编号, {
      presetTagIds: [随访标签.id],
      customTags: [],
    })).status(),
    403,
    '普通账号不得编辑患者标签',
  );

  const 普通页面 = await 普通账号上下文.newPage();
  await 普通页面.goto('/tenant/patients', { waitUntil: 'domcontentloaded' });
  await 普通页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  await 普通页面.getByLabel('按预设标签筛选', { exact: true }).waitFor();
  const 普通表格 = 普通页面.getByRole('table', { name: '患者列表', exact: true });
  const 普通甲行 = 普通表格.getByRole('row', { name: /标签患者甲/ });
  await 普通甲行.getByText('健康', { exact: true }).waitFor();
  await 普通甲行.getByText(二十四字符自定义标签, { exact: true }).waitFor();
  assert.equal(
    await 普通甲行.getByRole('button', { name: /^(编辑|删除)$/ }).count(),
    0,
    '普通账号页面不得出现编辑或删除患者入口',
  );

  // 4. 机构管理员通过真实页面添加并保存标签，按预设标签筛选患者。
  const 管理页面 = await 管理员上下文.newPage();
  await 管理页面.goto('/tenant/patients', { waitUntil: 'domcontentloaded' });
  await 管理页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  const 管理表格 = 管理页面.getByRole('table', { name: '患者列表', exact: true });
  const 页面甲行 = 管理表格.getByRole('row', { name: /标签患者甲/ });
  await 页面甲行.getByText(二十四字符自定义标签, { exact: true }).waitFor();
  await 选择后台选项(管理页面.getByLabel('按预设标签筛选', { exact: true }), String(健康标签.id));
  await 管理页面.getByRole('button', { name: '查询', exact: true }).click();
  await 管理表格.getByRole('row', { name: /标签患者乙/ }).waitFor({ state: 'detached' });
  assert.equal(await 管理表格.locator('tbody tr').count(), 1, '页面按预设标签筛选应只显示匹配患者');
  await 管理页面.getByRole('button', { name: '重置筛选', exact: true }).click();
  await 管理表格.getByRole('row', { name: /标签患者乙/ }).waitFor();

  const 页面乙行 = 管理表格.getByRole('row', { name: /标签患者乙/ });
  await 页面乙行.getByRole('button', { name: '编辑', exact: true }).click();
  const 编辑面板 = 管理页面.getByLabel('编辑患者档案', { exact: true });
  await 编辑面板.getByLabel('随访中', { exact: true }).check();
  await 编辑面板.getByLabel('自定义标签', { exact: true }).fill(页面自定义标签);
  await 编辑面板.getByRole('button', { name: '添加自定义标签', exact: true }).click();
  await 编辑面板.getByText(页面自定义标签, { exact: true }).waitFor();
  const [标签保存响应] = await Promise.all([
    管理页面.waitForResponse((项) => {
      return (
        项.request().method() === 'PUT' &&
        new URL(项.url()).pathname === `/api/tenant/patients/${乙患者编号}/tags`
      );
    }),
    编辑面板.getByRole('button', { name: '保存标签', exact: true }).click(),
  ]);
  assert.equal(标签保存响应.status(), 200, '页面保存患者标签应成功');
  await 编辑面板.getByText('患者标签已保存', { exact: true }).waitFor();
  await 管理表格.getByRole('row', { name: /标签患者乙/ }).getByText(页面自定义标签, { exact: true }).waitFor();

  // 5. 停用标签对新患者不可选，并从历史患者资料及筛选选项中隐藏。
  const 停用响应 = await 超级管理员上下文.request.patch(
    `${baseURL}/api/tenants/${机构.id}/preset-tags/${健康标签.id}`,
    { data: { enabled: false } },
  );
  assert.equal(停用响应.status(), 200);
  const 停用后列表 = await 读取JSON(await 获取患者列表(管理员上下文));
  assert.ok(
    !停用后列表.tagOptions.some((标签) => 标签.id === 健康标签.id),
    '停用标签不应继续出现在患者筛选选项中',
  );
  assert.ok(
    !停用后列表.items.find((患者) => 患者.id === 甲患者编号).presetTags.some(
      (标签) => 标签.id === 健康标签.id,
    ),
    '停用标签应在历史患者资料中隐藏',
  );
  const 停用分配响应 = await 保存患者标签(管理员上下文, 乙患者编号, {
    presetTagIds: [健康标签.id],
    customTags: [],
  });
  assert.equal(停用分配响应.status(), 409, '停用标签不得分配给新患者');
  assert.equal((await 读取JSON(停用分配响应)).code, 'PRESET_TAG_DISABLED');

  await 管理页面.reload({ waitUntil: 'domcontentloaded' });
  await 管理页面.getByRole('heading', { name: '患者档案', exact: true }).waitFor();
  const 停用后管理表格 = 管理页面.getByRole('table', { name: '患者列表', exact: true });
  await 停用后管理表格.getByRole('row', { name: /标签患者甲/ }).getByRole('button', { name: '编辑', exact: true }).click();
  const 停用后编辑面板 = 管理页面.getByLabel('编辑患者档案', { exact: true });
  assert.equal(
    await 停用后编辑面板.getByLabel('健康', { exact: true }).count(),
    0,
    '停用标签不得出现在患者标签编辑选项中',
  );

  // 6. 已使用标签永久只能停用；解除全部关联或删除患者后仍禁止物理删除。
  const 停用标签删除响应 = await 超级管理员上下文.request.delete(
    `${baseURL}/api/tenants/${机构.id}/preset-tags/${健康标签.id}`,
  );
  assert.equal(停用标签删除响应.status(), 409, '已使用标签即使停用也不能物理删除');
  assert.equal((await 读取JSON(停用标签删除响应)).code, 'PRESET_TAG_USED');

  assert.equal(
    (await 超级管理员上下文.request.patch(
      `${baseURL}/api/tenants/${机构.id}/preset-tags/${健康标签.id}`,
      { data: { enabled: true } },
    )).status(),
    200,
  );
  assert.equal(
    (await 保存患者标签(管理员上下文, 甲患者编号, {
      presetTagIds: [失眠标签.id],
      customTags: [二十四字符自定义标签],
    })).status(),
    200,
    '应能解除患者与已使用标签的关联',
  );
  const 解除后删除响应 = await 超级管理员上下文.request.delete(
    `${baseURL}/api/tenants/${机构.id}/preset-tags/${健康标签.id}`,
  );
  assert.equal(解除后删除响应.status(), 409, '解除最后一条关联后历史使用标记仍应保留');
  assert.equal((await 读取JSON(解除后删除响应)).code, 'PRESET_TAG_USED');

  const 删除患者响应 = await 管理员上下文.request.delete(`${baseURL}/api/tenant/patients/${乙患者编号}`);
  assert.equal(删除患者响应.status(), 200, '应能删除已关联标签的患者档案');
  const 患者删除后标签删除响应 = await 超级管理员上下文.request.delete(
    `${baseURL}/api/tenants/${机构.id}/preset-tags/${随访标签.id}`,
  );
  assert.equal(患者删除后标签删除响应.status(), 409, '患者档案删除后历史使用标记仍应禁止删除标签');
  assert.equal((await 读取JSON(患者删除后标签删除响应)).code, 'PRESET_TAG_USED');

  const 标签列表含使用标记 = await 读取JSON(
    await 超级管理员上下文.request.get(`${baseURL}/api/tenants/${机构.id}/preset-tags`),
  );
  assert.equal(
    标签列表含使用标记.items.find((标签) => 标签.id === 健康标签.id)?.used,
    true,
    '机构预设标签列表应暴露永久使用标记',
  );

  // 7. 未使用标签可以物理删除，平台页面不为已使用标签提供删除入口。
  const 未使用标签响应 = await 超级管理员上下文.request.post(
    `${baseURL}/api/tenants/${机构.id}/preset-tags`,
    { data: { name: '页面待删除标签', color: 'green', sortOrder: 90, enabled: true } },
  );
  assert.equal(未使用标签响应.status(), 201);
  const 未使用标签 = (await 读取JSON(未使用标签响应)).item;
  assert.equal(未使用标签.used, false, '新标签尚未被患者使用');

  const 平台页面 = await 超级管理员上下文.newPage();
  await 平台页面.goto('/preset-tags', { waitUntil: 'domcontentloaded' });
  await 平台页面.getByRole('heading', { name: '预设标签', exact: true }).waitFor();
  await 选择后台选项(平台页面.getByLabel('选择机构', { exact: true }), String(机构.id));
  const 平台机构表格 = 平台页面.getByRole('table', { name: '机构预设标签', exact: true });
  const 已使用行 = 平台机构表格.getByRole('row', { name: /健康/ });
  await 已使用行.waitFor();
  assert.equal(
    await 已使用行.getByRole('button', { name: '删除', exact: true }).count(),
    0,
    '已使用标签在平台页面只能停用，不得显示删除入口',
  );
  const 待删除行 = 平台机构表格.getByRole('row', { name: /页面待删除标签/ });
  const [页面删除响应] = await Promise.all([
    平台页面.waitForResponse((项) => {
      return (
        项.request().method() === 'DELETE' &&
        new URL(项.url()).pathname ===
          `/api/tenants/${机构.id}/preset-tags/${未使用标签.id}`
      );
    }),
    待删除行.getByRole('button', { name: '删除', exact: true }).click(),
  ]);
  assert.equal(页面删除响应.status(), 200, '未使用标签应允许平台物理删除');
  await 待删除行.waitFor({ state: 'detached' });
  assert.equal(
    await 平台页面.getByText('标签已删除', { exact: true }).count(),
    1,
    '删除完成后页面应显示明确结果提示',
  );
  const 删除后标签列表 = await 读取JSON(
    await 超级管理员上下文.request.get(`${baseURL}/api/tenants/${机构.id}/preset-tags`),
  );
  assert.ok(
    !删除后标签列表.items.some((标签) => 标签.id === 未使用标签.id),
    '未使用标签物理删除后不得继续出现在列表中',
  );

  console.log(`通过：${测试名称}`);
} finally {
  if (浏览器) await 浏览器.close();
  await 停止服务(服务);
  await rm(临时目录, { recursive: true, force: true });
}
