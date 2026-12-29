import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const 当前文件 = fileURLToPath(import.meta.url);
const 仓库根目录 = path.resolve(path.dirname(当前文件), '..', '..');
const 矩阵相对路径 = 'doc/中医馆平台-验收覆盖矩阵.json';
const 工作簿相对路径 = 'doc/中医馆平台-全部测试用例.xlsx';

export const 标准实际结果 = ['待执行', '通过', '未通过', '阻塞', '不适用'];
export const 标准处置结论 = ['保留', '改写', '不适用'];
export const 可映射Ticket = ['28', '29', '30', '31', '32', '33', '34', '35'];
export const 明确不适用用例 = ['TC-405-01', 'TC-405-02', 'TC-405-04'];

const 必须改写的用例 = [
  'TC-101-01',
  'TC-101-02',
  'TC-101-03',
  'TC-101-04',
  'TC-106-04',
  'TC-313-02',
  'TC-404-02',
  'TC-405-03',
  'TC-611-03',
  'TC-703-03',
  'TC-704-02',
  'TC-705-01',
  'TC-705-02',
  'TC-705-03',
  'TC-705-08',
  'TC-706-01',
  'TC-706-02',
  'TC-706-03',
  'TC-707-01',
  'TC-707-02',
  'TC-707-03',
  'TC-708-01',
  'TC-708-02',
  'TC-708-03',
  'TC-708-04',
  'TC-708-05',
  'TC-709-05',
  'TC-710-02',
  'TC-712-01',
  'TC-802-01',
  'TC-802-02',
  'TC-904-01',
  'TC-905-01',
];

function 统计实际结果(cases) {
  const 实际结果数量 = Object.fromEntries(标准实际结果.map((状态) => [状态, 0]));
  const 处置结论数量 = Object.fromEntries(标准处置结论.map((结论) => [结论, 0]));
  for (const 用例 of cases) {
    实际结果数量[用例.actualResult] += 1;
    处置结论数量[用例.disposition] += 1;
  }
  const 适用用例数 = cases.length - 实际结果数量['不适用'];
  const 已执行数 =
    实际结果数量['通过'] + 实际结果数量['未通过'] + 实际结果数量['阻塞'];
  const 执行率 = 适用用例数 === 0 ? 0 : 已执行数 / 适用用例数;
  const 通过率 = 已执行数 === 0 ? 0 : 实际结果数量['通过'] / 已执行数;
  const P0未通过数 = cases.filter(
    (用例) => 用例.priority === 'P0' && 用例.actualResult === '未通过',
  ).length;
  const 阻塞数 = 实际结果数量['阻塞'];
  const 门禁达标 =
    执行率 >= 1 &&
    通过率 >= 0.8 &&
    P0未通过数 === 0 &&
    阻塞数 === 0;
  return {
    sourceCaseCount: cases.length,
    dispositionCounts: 处置结论数量,
    applicableCaseCount: 适用用例数,
    actualResultCounts: 实际结果数量,
    executedCaseCount: 已执行数,
    executionRate: 执行率,
    passRate: 通过率,
    p0FailedCount: P0未通过数,
    blockedCount: 阻塞数,
    notApplicableCount: 实际结果数量['不适用'],
    gateStatus: 门禁达标 ? '可发版' : '不可发版',
  };
}

export async function 校验验收基线(根目录 = 仓库根目录) {
  const 矩阵 = JSON.parse(
    await readFile(path.join(根目录, 矩阵相对路径), 'utf8'),
  );
  const 工作簿内容 = await readFile(path.join(根目录, 工作簿相对路径));
  const 工作簿摘要 = createHash('sha256').update(工作簿内容).digest('hex');

  assert.equal(矩阵.schemaVersion, 1, '验收矩阵 schemaVersion 必须为 1');
  assert.equal(矩阵.workbook?.path, 工作簿相对路径, '矩阵必须指向唯一测试工作簿');
  assert.equal(矩阵.workbook?.sha256, 工作簿摘要, '矩阵记录的测试工作簿摘要必须与当前文件一致');
  assert.deepEqual(矩阵.statusVocabulary, 标准实际结果, '状态字典必须与标准一致');
  assert.deepEqual(矩阵.dispositionVocabulary, 标准处置结论, '处置字典必须与标准一致');
  assert.deepEqual(矩阵.allowedImplementationTickets, 可映射Ticket, '可映射 Ticket 必须为 28～35');
  assert.ok(Array.isArray(矩阵.cases), '矩阵缺少 cases 数组');
  assert.equal(矩阵.cases.length, 368, '校准后的测试清单必须恰好包含 368 条用例');

  const 编号集合 = new Set();
  const 实际Ticket集合 = new Set();
  for (const 用例 of 矩阵.cases) {
    assert.match(用例.id, /^TC-\d{3}-\d{2}$/u, `用例编号格式非法：${用例.id}`);
    assert.ok(!编号集合.has(用例.id), `用例编号重复：${用例.id}`);
    编号集合.add(用例.id);
    assert.ok(标准处置结论.includes(用例.disposition), `${用例.id} 处置结论非法`);
    assert.ok(标准实际结果.includes(用例.actualResult), `${用例.id} 实际结果非法`);
    for (const 字段 of ['module', 'purpose', 'precondition', 'steps', 'expected']) {
      assert.ok(
        typeof 用例[字段] === 'string' && 用例[字段].trim().length > 0,
        `${用例.id} 缺少字段：${字段}`,
      );
    }
    assert.ok(Array.isArray(用例.tickets), `${用例.id} 缺少 tickets 数组`);
    assert.ok(Array.isArray(用例.rewriteNotes), `${用例.id} 缺少 rewriteNotes 数组`);

    if (用例.disposition === '不适用') {
      assert.equal(用例.actualResult, '不适用', `${用例.id} 不适用时实际结果必须为不适用`);
      assert.deepEqual(用例.tickets, [], `${用例.id} 不适用时不应映射实现 Ticket`);
      assert.equal(用例.verificationMethod, '不适用，不执行', `${用例.id} 不适用时验证方式非法`);
      assert.equal(用例.evidenceLocation, '不纳入质量门禁', `${用例.id} 不适用时证据位置非法`);
      continue;
    }

    assert.notEqual(用例.actualResult, '不适用', `${用例.id} 为有效用例，实际结果不得为不适用`);
    assert.ok(用例.tickets.length > 0, `${用例.id} 必须映射到 28～35 中的实现 Ticket`);
    for (const ticket of 用例.tickets) {
      assert.ok(可映射Ticket.includes(ticket), `${用例.id} 映射了非法 Ticket：${ticket}`);
      实际Ticket集合.add(ticket);
    }
    assert.ok(用例.verificationMethod.trim().length > 0, `${用例.id} 缺少验证方式`);
    assert.ok(
      用例.evidenceLocation.includes(`#${用例.id}`),
      `${用例.id} 证据位置必须能定位到该用例`,
    );

    const 有效文本 = [
      用例.purpose,
      用例.precondition,
      用例.steps,
      用例.expected,
    ].join('\n');
    const 已否定旧流程 = [
      '权限改为『全部权限』',
      '权限『全部权限』',
      '『管理员』『全部权限』『只读』',
      '全部权限账号',
      '『目标账号原密码』录入',
      '填写正确原密码',
      '『新密码（可选）』录入',
      '新增时指定密码',
      '出现『新密码（可选）』',
    ];
    for (const 旧口径 of 已否定旧流程) {
      assert.ok(!有效文本.includes(旧口径), `${用例.id} 仍保留已否定旧流程：${旧口径}`);
    }
  }


  assert.deepEqual(实际Ticket集合, new Set(可映射Ticket), '每条用例都必须有实现 Ticket 映射，且 28～35 均被覆盖');
  assert.deepEqual(
    [...编号集合].filter((编号) => 明确不适用用例.includes(编号)).sort(),
    明确不适用用例,
    '明确不适用用例必须全部存在',
  );

  for (const 编号 of 必须改写的用例) {
    const 用例 = 矩阵.cases.find((项) => 项.id === 编号);
    assert.ok(用例, `缺少必须改写的用例：${编号}`);
    assert.equal(用例.disposition, '改写', `${编号} 必须标记为改写`);
    assert.ok(用例.rewriteNotes.length > 0, `${编号} 改写后必须记录校准说明`);
  }

  for (const 编号 of ['TC-101-01', 'TC-101-03', 'TC-101-04']) {
    const 用例 = 矩阵.cases.find((项) => 项.id === 编号);
    const 有效文本 = [用例.purpose, 用例.steps, 用例.expected].join('\n');
    assert.ok(/统一登录/.test(有效文本), `${编号} 必须改写为统一登录入口口径`);
    assert.ok(/登录后|登录成功/.test(有效文本), `${编号} 必须根据登录后的所属机构更新品牌`);
  }

  for (const 编号 of ['TC-313-02', 'TC-405-03', 'TC-904-01']) {
    const 用例 = 矩阵.cases.find((项) => 项.id === 编号);
    assert.ok(
      `${用例.purpose}\n${用例.steps}\n${用例.expected}`.includes('设备侧'),
      `${编号} 必须改写为设备侧解绑口径`,
    );
  }

  const 不适用集合 = 矩阵.cases
    .filter((用例) => 用例.disposition === '不适用')
    .map((用例) => 用例.id)
    .sort();
  assert.deepEqual(不适用集合, [...明确不适用用例].sort(), '不适用用例集合与已确认范围不一致');

  const 睡眠报告用例 = 矩阵.cases.filter((用例) => 用例.module === '睡眠报告');
  assert.equal(睡眠报告用例.length, 41, '睡眠报告模块应保留 41 条用例');
  for (const 用例 of 睡眠报告用例) {
    assert.notEqual(用例.disposition, '不适用', `${用例.id} 属于本期验收范围，不得标记不适用`);
    assert.ok(用例.tickets.includes('32'), `${用例.id} 必须映射到 Ticket 32`);
  }

  const 重算摘要 = 统计实际结果(矩阵.cases);
  assert.deepEqual(矩阵.summary, 重算摘要, '矩阵摘要必须按标准状态与不适用排除规则重算一致');
  assert.equal(重算摘要.notApplicableCount, 3, '机构端代解绑不适用用例必须排除在质量门禁之外');
  assert.ok(
    重算摘要.gateStatus === '可发版' || 重算摘要.gateStatus === '不可发版',
    '矩阵发版结论必须使用标准值',
  );
  if (矩阵.finalAcceptance?.status === '完成') {
    assert.equal(重算摘要.actualResultCounts['待执行'], 0, '最终验收完成后不得保留待执行用例');
    assert.equal(重算摘要.blockedCount, 0, '最终验收完成后阻塞数必须为 0');
    assert.equal(重算摘要.executionRate, 1, '最终验收完成后执行率必须为 100%');
    assert.ok(重算摘要.passRate >= 0.8, '最终验收完成后通过率不得低于 80%');
    assert.equal(重算摘要.p0FailedCount, 0, '最终验收完成后 P0 未通过数必须为 0');
    assert.equal(重算摘要.gateStatus, '可发版', '最终验收完成时质量门禁必须通过');
  } else {
    assert.equal(重算摘要.executedCaseCount, 0, '最终验收前不得伪造执行结果');
    assert.equal(重算摘要.gateStatus, '不可发版', '最终验收前发版结论必须为不可发版');
  }
  return 重算摘要;
}

if (process.argv[1] === 当前文件) {
  try {
    const 摘要 = await 校验验收基线();
    console.log(JSON.stringify({
      ok: true,
      message: '验收基线与覆盖矩阵校验通过',
      summary: 摘要,
    }, null, 2));
  } catch (错误) {
    console.error(`验收基线校验失败：${错误.message}`);
    process.exitCode = 1;
  }
}
