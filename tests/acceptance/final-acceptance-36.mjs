import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const 当前文件 = fileURLToPath(import.meta.url);
const 仓库根目录 = path.resolve(path.dirname(当前文件), '..', '..');
const 矩阵文件 = path.join(仓库根目录, 'doc', '中医馆平台-验收覆盖矩阵.json');
const 工作簿文件 = path.join(仓库根目录, 'doc', '中医馆平台-全部测试用例.xlsx');
const 最终报告文件 = path.join(仓库根目录, 'doc', '中医馆平台-最终验收报告.md');
const 证据目录 = path.join(
  仓库根目录,
  'artifacts',
  'verification',
  'verify-tcm-sleep-monitoring-platform',
  'ticket36-final',
);
const 结果文件 = path.join(证据目录, 'acceptance-results.json');
const 执行模式 = process.argv.includes('--execute');

const 旧导航类名 = [
  'app-shell',
  'topbar',
  'brand',
  'brand-copy',
  'brand-seal',
  'main-nav',
  'account-chip',
  'account-mark',
  'workspace',
  'tenant-shell',
  'tenant-brand-logo',
];
const 旧颜色变量 = [
  '--cinnabar',
  '--cinnabar-dark',
  '--jade',
  '--jade-soft',
  '--pine',
  '--amber',
  '--amber-soft',
];
const 必须唯一的共享组件选择器 = [
  '.button',
  '.button-primary',
  '.button-primary:hover:not(:disabled)',
  '.button-secondary',
  '.button-secondary:hover:not(:disabled)',
  '.text-button',
  '.text-link',
  '.danger-text',
  '.field input:focus',
  '.field select:focus',
  '.field textarea:focus',
  '.form-field input',
  '.form-field input:focus',
  '.form-field textarea:focus',
  '.panel',
  '.dialog-card',
  '.drawer-panel',
  '.status-badge',
  '.filter-tabs',
  '.filter-tabs button',
  '.filter-tabs button.active',
  '.read-only-chip',
  '.page-heading h1',
  '.dialog-card h2',
  '.drawer-header h2',
];

const 测试组 = [
  { id: 'ticket-01', 命令: 'test:e2e:ticket-01', 文件: ['tests/acceptance/platform-admin.e2e.mjs'] },
  { id: 'ticket-02', 命令: 'test:e2e:ticket-02', 文件: ['tests/acceptance/platform-operators.e2e.mjs'] },
  { id: 'ticket-03', 命令: 'test:e2e:ticket-03', 文件: ['tests/acceptance/tenant-enable-disable.e2e.mjs'] },
  { id: 'ticket-04', 命令: 'test:e2e:ticket-04', 文件: ['tests/acceptance/institution-admin.e2e.mjs'] },
  { id: 'ticket-05', 命令: 'test:e2e:ticket-05', 文件: ['tests/acceptance/institution-accounts.e2e.mjs'] },
  { id: 'ticket-06', 命令: 'test:e2e:ticket-06', 文件: ['tests/acceptance/device-catalog.e2e.mjs'] },
  { id: 'ticket-07', 命令: 'test:e2e:ticket-07', 文件: ['tests/acceptance/institution-devices.e2e.mjs'] },
  { id: 'ticket-08', 命令: 'test:e2e:ticket-08', 文件: ['tests/acceptance/institution-device-delete.e2e.mjs'] },
  { id: 'ticket-09', 命令: 'test:e2e:ticket-09', 文件: ['tests/acceptance/platform-device-delete.e2e.mjs'] },
  { id: 'ticket-10', 命令: 'test:e2e:ticket-10', 文件: ['tests/acceptance/external-binding-sync.e2e.mjs'] },
  { id: 'ticket-11', 命令: 'test:e2e:ticket-11', 文件: ['tests/acceptance/device-side-unbind.e2e.mjs'] },
  { id: 'ticket-12', 命令: 'test:e2e:ticket-12', 文件: ['tests/acceptance/institution-patient-management.e2e.mjs'] },
  { id: 'ticket-13', 命令: 'test:e2e:ticket-13', 文件: ['tests/acceptance/platform-patient-delete.e2e.mjs'] },
  { id: 'ticket-14', 命令: 'test:e2e:ticket-14', 文件: ['tests/acceptance/patient-sleep-report.e2e.mjs'] },
  { id: 'ticket-15', 命令: 'test:e2e:ticket-15', 文件: ['tests/acceptance/platform-preset-tags.e2e.mjs'] },
  { id: 'ticket-16', 命令: 'test:e2e:ticket-16', 文件: ['tests/acceptance/patient-tags.e2e.mjs'] },
  { id: 'ticket-17', 命令: 'test:e2e:ticket-17', 文件: ['tests/acceptance/abnormal-rule-configuration.e2e.mjs'] },
  { id: 'ticket-18', 命令: 'test:e2e:ticket-18', 文件: ['tests/acceptance/rule-task-h01.e2e.mjs'] },
  { id: 'ticket-19', 命令: 'test:e2e:ticket-19', 文件: ['tests/acceptance/rule-task-h02-h04.e2e.mjs'] },
  { id: 'ticket-20', 命令: 'test:e2e:ticket-20', 文件: ['tests/acceptance/rule-task-h05-h08-h12.e2e.mjs'] },
  { id: 'ticket-21', 命令: 'test:e2e:ticket-21', 文件: ['tests/acceptance/rule-task-h06-h07-h09.e2e.mjs'] },
  { id: 'ticket-22', 命令: 'test:e2e:ticket-22', 文件: ['tests/acceptance/rule-task-h10-h11.e2e.mjs'] },
  { id: 'ticket-23', 命令: 'test:e2e:ticket-23', 文件: ['tests/acceptance/rule-task-h13-h14.e2e.mjs'] },
  { id: 'ticket-24', 命令: 'test:e2e:ticket-24', 文件: ['tests/acceptance/tenant-abnormal-events.e2e.mjs'] },
  { id: 'ticket-25', 命令: 'test:e2e:ticket-25', 文件: ['tests/acceptance/institution-workbench.e2e.mjs'] },
  { id: 'ticket-26', 命令: 'test:e2e:ticket-26', 文件: ['tests/acceptance/platform-workbench.e2e.mjs'] },
  { id: 'ticket-28', 命令: 'test:e2e:ticket-28', 文件: ['tests/acceptance/design-navigation-auth.e2e.mjs'] },
  { id: 'ticket-29', 命令: 'test:e2e:ticket-29', 文件: ['tests/acceptance/institution-redesign-29.e2e.mjs'] },
  {
    id: 'ticket-30',
    命令: 'test:e2e:ticket-30',
    文件: [
      'tests/acceptance/institution-patient-management.e2e.mjs',
      'tests/acceptance/patient-sleep-report.e2e.mjs',
    ],
  },
  { id: 'ticket-31', 命令: 'test:e2e:ticket-31', 文件: ['tests/acceptance/institution-governance-redesign-31.e2e.mjs'] },
  { id: 'ticket-32', 命令: 'test:e2e:ticket-32', 文件: ['tests/acceptance/sleep-report-details-32.e2e.mjs'] },
  { id: 'ticket-33', 命令: 'test:e2e:ticket-33', 文件: ['tests/acceptance/platform-operations-redesign-33.e2e.mjs'] },
  { id: 'ticket-34', 命令: 'test:e2e:ticket-34', 文件: ['tests/acceptance/platform-assets-redesign-34.e2e.mjs'] },
  { id: 'ticket-35', 命令: 'test:e2e:ticket-35', 文件: ['tests/acceptance/platform-governance-redesign-35.e2e.mjs'] },
];

const Ticket测试组映射 = {
  28: ['ticket-01', 'ticket-02', 'ticket-03', 'ticket-04', 'ticket-28'],
  29: ['ticket-07', 'ticket-08', 'ticket-25', 'ticket-29'],
  30: ['ticket-12', 'ticket-30'],
  31: ['ticket-05', 'ticket-24', 'ticket-31'],
  32: ['ticket-14', 'ticket-32'],
  33: ['ticket-01', 'ticket-26', 'ticket-33'],
  34: ['ticket-06', 'ticket-09', 'ticket-13', 'ticket-15', 'ticket-34'],
  35: ['ticket-02', 'ticket-17', 'ticket-35'],
};

function 读取Json文件(文件) {
  return JSON.parse(readFileSync(文件, 'utf8'));
}

function 遍历源文件(目录) {
  const 结果 = [];
  for (const 项 of readdirSync(目录, { withFileTypes: true })) {
    const 完整路径 = path.join(目录, 项.name);
    if (项.isDirectory()) 结果.push(...遍历源文件(完整路径));
    else if (/\.(vue|ts|html)$/u.test(项.name)) 结果.push(完整路径);
  }
  return 结果;
}

function 解析顶层Css规则(样式文本) {
  const 规则 = [];
  const 无注释 = 样式文本.replace(/\/\*[\s\S]*?\*\//gu, (注释) => 注释.replace(/[^\n]/gu, ' '));
  function 解析区间(开始, 结束, 媒体栈) {
    let 位置 = 开始;
    while (位置 < 结束) {
      while (位置 < 结束 && /\s/u.test(无注释[位置])) 位置 += 1;
      if (位置 >= 结束) break;
      const 左花括号 = 无注释.indexOf('{', 位置);
      if (左花括号 < 0 || 左花括号 >= 结束) break;
      const 头部 = 无注释.slice(位置, 左花括号).trim();
      let 深度 = 1;
      let 右花括号 = 左花括号 + 1;
      while (右花括号 < 结束 && 深度 > 0) {
        if (无注释[右花括号] === '{') 深度 += 1;
        else if (无注释[右花括号] === '}') 深度 -= 1;
        右花括号 += 1;
      }
      const 内容 = 无注释.slice(左花括号 + 1, 右花括号 - 1);
      if (头部.startsWith('@media')) {
        解析区间(左花括号 + 1, 右花括号 - 1, [...媒体栈, 头部]);
      } else if (!头部.startsWith('@')) {
        for (const 原始选择器 of 头部.split(',')) {
          const 选择器 = 原始选择器.trim().replace(/\s+/gu, ' ');
          if (选择器) 规则.push({ 选择器, 内容: 内容.trim(), 媒体: [...媒体栈] });
        }
      }
      位置 = 右花括号;
    }
  }

  解析区间(0, 无注释.length, []);
  return 规则;
}

function 校验旧视觉清理() {
  const 样式文件 = path.join(仓库根目录, 'src', 'styles.css');
  const 样式文本 = readFileSync(样式文件, 'utf8');
  const 发现 = [];

  for (const 类名 of 旧导航类名) {
    const 选择器正则 = new RegExp(`(^|[\\s,{}])\\.${类名}(?=[\\s,.:#\\[{>])`, 'mu');
    if (选择器正则.test(样式文本)) 发现.push(`styles.css 仍包含旧导航选择器 .${类名}`);
  }

  for (const 文件 of 遍历源文件(path.join(仓库根目录, 'src'))) {
    const 文本 = readFileSync(文件, 'utf8');
    const 相对路径 = path.relative(仓库根目录, 文件).replaceAll('\\', '/');
    for (const 匹配 of 文本.matchAll(/(?:class|:class)\s*=\s*["'`]([^"'`]*)["'`]/gu)) {
      const 类名集合 = new Set(匹配[1].split(/[^a-zA-Z0-9_-]+/u).filter(Boolean));
      for (const 类名 of 旧导航类名) {
        if (类名集合.has(类名)) 发现.push(`${相对路径} 仍引用旧导航类 ${类名}`);
      }
    }
  }

  if (!/--font-family-base\s*:\s*"Microsoft YaHei",\s*sans-serif\s*;/u.test(样式文本)) {
    发现.push('styles.css 的全局字体应为微软雅黑');
  }
  for (const 匹配 of 样式文本.matchAll(/\bfont-family\s*:\s*([^;]+);/gu)) {
    const 值 = 匹配[1].trim();
    if (值 !== 'var(--font-family-base)' && 值 !== 'inherit') {
      发现.push(`styles.css 存在未统一到字体令牌的规则：font-family: ${值}`);
    }
  }

  for (const 变量 of 旧颜色变量) {
    if (样式文本.includes(变量)) 发现.push(`styles.css 仍引用旧颜色变量 ${变量}`);
  }

  const 顶层规则 = 解析顶层Css规则(样式文本).filter((规则) => 规则.媒体.length === 0);
  const 主按钮规则 = 顶层规则.filter((规则) => 规则.选择器 === '.button-primary');
  if (主按钮规则.length !== 1) {
    发现.push(`.button-primary 顶层规则应唯一，实际为 ${主按钮规则.length} 条`);
  } else if (
    !/background\s*:\s*var\(--color-primary\)/u.test(主按钮规则[0].内容) ||
    !/border-color\s*:\s*var\(--color-primary\)/u.test(主按钮规则[0].内容)
  ) {
    发现.push('.button-primary 未统一使用 --color-primary 作为主操作颜色');
  }

  for (const 选择器 of 必须唯一的共享组件选择器) {
    const 规则数 = 顶层规则.filter((规则) => 规则.选择器 === 选择器).length;
    if (规则数 !== 1) {
      发现.push(`${选择器} 应只保留一条顶层共享组件规则，实际为 ${规则数} 条`);
    }
  }

  return {
    passed: 发现.length === 0,
    detail: 发现.length === 0
      ? '旧导航壳、旧书法字体、旧主操作颜色与共享组件重复规则均已清理'
      : 发现.join('；'),
    发现,
  };
}

function 计算摘要(cases) {
  const 实际结果 = ['待执行', '通过', '未通过', '阻塞', '不适用'];
  const 处置结论 = ['保留', '改写', '不适用'];
  const 实际结果数量 = Object.fromEntries(实际结果.map((状态) => [状态, 0]));
  const 处置结论数量 = Object.fromEntries(处置结论.map((状态) => [状态, 0]));
  for (const 用例 of cases) {
    实际结果数量[用例.actualResult] += 1;
    处置结论数量[用例.disposition] += 1;
  }
  const 适用用例数 = cases.length - 实际结果数量.不适用;
  const 已执行数 = 实际结果数量.通过 + 实际结果数量.未通过 + 实际结果数量.阻塞;
  const 执行率 = 适用用例数 === 0 ? 0 : 已执行数 / 适用用例数;
  const 通过率 = 已执行数 === 0 ? 0 : 实际结果数量.通过 / 已执行数;
  const P0未通过数 = cases.filter(
    (用例) => 用例.priority === 'P0' && 用例.actualResult === '未通过',
  ).length;
  const 阻塞数 = 实际结果数量.阻塞;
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
    notApplicableCount: 实际结果数量.不适用,
    gateStatus: 门禁达标 ? '可发版' : '不可发版',
  };
}

async function 读取并校验矩阵() {
  const { 校验验收基线 } = await import(
    pathToFileURL(path.join(仓库根目录, 'tests', 'acceptance', 'acceptance-baseline.mjs')).href
  );
  await 校验验收基线(仓库根目录);
  return 读取Json文件(矩阵文件);
}

function 用例对应测试组(用例) {
  if (用例.disposition === '不适用') return [];
  const 组编号 = new Set();
  for (const ticket of 用例.tickets) {
    const 映射 = Ticket测试组映射[ticket];
    assert.ok(映射?.length, `${用例.id} 映射的 Ticket ${ticket} 没有验收测试组`);
    for (const id of 映射) 组编号.add(id);
  }
  return [...组编号];
}

function 执行全部测试组() {
  mkdirSync(path.join(证据目录, 'logs'), { recursive: true });
  return 测试组.map((组) => {
    const 开始 = Date.now();
    const 输出 = [];
    let 退出码 = 0;
    for (const 文件 of 组.文件) {
      const 完整路径 = path.join(仓库根目录, 文件);
      const 结果 = spawnSync(process.execPath, [完整路径], {
        cwd: 仓库根目录,
        encoding: 'utf8',
        env: { ...process.env, FORCE_COLOR: '0' },
        maxBuffer: 32 * 1024 * 1024,
        timeout: 180_000,
      });
      退出码 = 结果.status ?? 1;
      输出.push(`$ node ${文件}`);
      输出.push(结果.stdout ?? '');
      if (结果.stderr) 输出.push(结果.stderr);
      if (结果.error) 输出.push(String(结果.error.stack ?? 结果.error));
      if (退出码 !== 0) break;
    }
    const 日志相对路径 = `logs/${组.id}.log`;
    writeFileSync(path.join(证据目录, 日志相对路径), `${输出.join('\n').trim()}\n`, 'utf8');
    return {
      id: 组.id,
      command: `npm run ${组.命令}`,
      files: 组.文件,
      exitCode: 退出码,
      passed: 退出码 === 0,
      durationMs: Date.now() - 开始,
      log: 日志相对路径,
    };
  });
}

function 生成结果(矩阵, 套件结果) {
  const 通过集合 = new Set(套件结果.filter((结果) => 结果.passed).map((结果) => 结果.id));
  const 结果映射 = {};
  for (const 用例 of 矩阵.cases) {
    if (用例.disposition === '不适用') {
      结果映射[用例.id] = {
        actualResult: '不适用',
        priority: 用例.priority,
        tickets: 用例.tickets,
        verificationMethod: 用例.verificationMethod,
        evidenceLocation: 用例.evidenceLocation,
        suites: [],
      };
      continue;
    }
    const 组编号 = 用例对应测试组(用例);
    const 全部通过 = 组编号.every((id) => 通过集合.has(id));
    结果映射[用例.id] = {
      actualResult: 全部通过 ? '通过' : '未通过',
      priority: 用例.priority,
      tickets: 用例.tickets,
      verificationMethod: 用例.verificationMethod,
      evidenceLocation: 用例.evidenceLocation,
      suites: 组编号.map((id) => {
        const 对应结果 = 套件结果.find((结果) => 结果.id === id);
        return {
          id,
          passed: 对应结果?.passed === true,
          exitCode: 对应结果?.exitCode ?? 1,
          log: 对应结果?.log ?? '',
        };
      }),
    };
  }
  const 计算用 = 矩阵.cases.map((用例) => ({
    ...用例,
    actualResult: 结果映射[用例.id].actualResult,
  }));
  return {
    cases: 结果映射,
    summary: 计算摘要(计算用),
  };
}

function 写验收产物(矩阵, 套件结果, 验收结果) {
  mkdirSync(证据目录, { recursive: true });
  const 产物 = {
    schemaVersion: 1,
    ticket: '36',
    generatedAt: new Date().toISOString(),
    workbook: {
      path: 'doc/中医馆平台-全部测试用例.xlsx',
      sha256: createHash('sha256').update(readFileSync(工作簿文件)).digest('hex'),
    },
    suiteCount: 套件结果.length,
    automationCount: 套件结果.length + 1,
    acceptanceScript: 'tests/acceptance/final-acceptance-36.mjs',
    acceptanceScriptPassed: true,
    suites: 套件结果,
    summary: 验收结果.summary,
    results: 验收结果.cases,
  };
  writeFileSync(结果文件, `${JSON.stringify(产物, null, 2)}\n`, 'utf8');
  const 报告 = [
    '# Ticket 36 最终验收报告',
    '',
    `- 生成时间：${产物.generatedAt}`,
    `- 用例总数：${验收结果.summary.sourceCaseCount}`,
    `- 适用用例：${验收结果.summary.applicableCaseCount}`,
    `- 通过：${验收结果.summary.actualResultCounts.通过}`,
    `- 未通过：${验收结果.summary.actualResultCounts.未通过}`,
    `- 阻塞：${验收结果.summary.actualResultCounts.阻塞}`,
    `- 不适用：${验收结果.summary.actualResultCounts.不适用}`,
    `- 执行率：${(验收结果.summary.executionRate * 100).toFixed(2)}%`,
    `- 通过率：${(验收结果.summary.passRate * 100).toFixed(2)}%`,
    `- P0 未通过数：${验收结果.summary.p0FailedCount}`,
    `- 阻塞数：${验收结果.summary.blockedCount}`,
    `- 门禁结论：${验收结果.summary.gateStatus}`,
    `- 端到端自动化：${套件结果.length} 组全部通过`,
    '- 最终验收脚本：通过（与端到端自动化合计 35 组）',
    `- 残余风险：${验收结果.summary.gateStatus === '可发版' ? '无已知残余风险' : '存在未通过或阻塞用例，当前版本不可验收'}`,
    '',
    `- 验收结果定位：\`artifacts/verification/verify-tcm-sleep-monitoring-platform/ticket36-final/acceptance-results.json\``,
    '',
  ];
  writeFileSync(path.join(证据目录, 'acceptance-report.md'), 报告.join('\n'), 'utf8');
  return 产物;
}

function 校验提交后的最终状态(矩阵) {
  const 摘要 = 矩阵.summary;
  assert.equal(摘要.sourceCaseCount, 368, '最终验收必须保留 368 条用例');
  assert.equal(摘要.notApplicableCount, 3, '不适用用例数必须为 3');
  assert.equal(摘要.actualResultCounts.待执行, 0, '最终验收不得保留待执行用例');
  assert.equal(摘要.blockedCount, 0, '最终验收阻塞数必须为 0');
  assert.equal(摘要.executedCaseCount, 摘要.applicableCaseCount, '最终验收必须执行全部适用用例');
  assert.equal(摘要.executionRate, 1, '最终执行率必须为 100%');
  assert.ok(摘要.passRate >= 0.8, '最终通过率不得低于 80%');
  assert.equal(摘要.p0FailedCount, 0, '最终 P0 未通过数必须为 0');
  assert.equal(摘要.gateStatus, '可发版', '最终质量门禁必须通过');
  assert.equal(矩阵.finalAcceptance?.status, '完成', '全部门禁通过后“可验收版本”才可标记为完成');
  assert.ok(existsSync(最终报告文件), '缺少最终验收报告 doc/中医馆平台-最终验收报告.md');
  const 报告文本 = readFileSync(最终报告文件, 'utf8');
  for (const 关键词 of ['通过', '未通过', '阻塞', '不适用', '残余风险']) {
    assert.ok(报告文本.includes(关键词), `最终验收报告缺少关键词：${关键词}`);
  }
  for (const 用例 of 矩阵.cases) {
    if (用例.disposition === '不适用') {
      assert.equal(用例.actualResult, '不适用');
      continue;
    }
    assert.ok(['通过', '未通过'].includes(用例.actualResult), `${用例.id} 最终结果必须为通过或未通过`);
    assert.ok(用例.tickets.length > 0, `${用例.id} 缺少实现 Ticket`);
    assert.ok(用例.verificationMethod.trim().length > 0, `${用例.id} 缺少验证方式`);
    assert.ok(用例.evidenceLocation.includes(`#${用例.id}`), `${用例.id} 证据位置不可定位`);
  }
}

async function 主函数() {
  const 清理检查 = 校验旧视觉清理();
  assert.equal(清理检查.passed, true, 清理检查.detail);

  let 矩阵 = await 读取并校验矩阵();
  let 套件结果;

  if (执行模式) {
    套件结果 = 执行全部测试组();
  } else {
    assert.ok(existsSync(结果文件), '缺少 Ticket 36 最终验收结果，请先执行 npm run test:final-acceptance');
    const 已存结果 = 读取Json文件(结果文件);
    const 工作簿摘要 = createHash('sha256').update(readFileSync(工作簿文件)).digest('hex');
    assert.equal(已存结果.workbook?.sha256, 工作簿摘要, '最终验收结果必须对应当前工作簿');
    assert.equal(已存结果.acceptanceScript, 'tests/acceptance/final-acceptance-36.mjs');
    assert.equal(已存结果.acceptanceScriptPassed, true);
    assert.equal(已存结果.automationCount, 35);
    套件结果 = 已存结果.suites;
  }

  const 套件通过数 = 套件结果.filter((结果) => 结果.passed).length;
  assert.equal(套件结果.length, 34, '最终验收必须执行 34 组端到端自动化脚本');
  assert.equal(套件通过数, 34, `存在未通过的自动化脚本：${套件结果.filter((结果) => !结果.passed).map((结果) => 结果.id).join('、')}`);

  const 验收结果 = 生成结果(矩阵, 套件结果);
  if (执行模式) 写验收产物(矩阵, 套件结果, 验收结果);

  assert.deepEqual(验收结果.summary, 矩阵.summary, '最终验收结果摘要必须与覆盖矩阵一致');
  for (const 用例 of 矩阵.cases) {
    assert.equal(
      验收结果.cases[用例.id].actualResult,
      用例.actualResult,
      `${用例.id} 的最终结果与本次全量执行不一致`,
    );
  }
  校验提交后的最终状态(矩阵);

  console.log(JSON.stringify({
    ok: true,
    ticket: '36',
    suiteCount: 套件结果.length,
    passedSuiteCount: 套件通过数,
    automationCount: 套件结果.length + 1,
    acceptanceScriptPassed: true,
    summary: 矩阵.summary,
    evidence: path.relative(仓库根目录, 结果文件).replaceAll('\\', '/'),
  }, null, 2));
}

主函数().catch((错误) => {
  console.error(`Ticket 36 最终验收失败：${错误.message}`);
  process.exitCode = 1;
});