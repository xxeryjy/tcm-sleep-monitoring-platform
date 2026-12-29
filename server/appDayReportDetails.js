const 阶段别名 = new Map([
  ['0', 0],
  ['wake', 0],
  ['awake', 0],
  ['清醒', 0],
  ['1', 1],
  ['rem', 1],
  ['快速眼动', 1],
  ['2', 2],
  ['light', 2],
  ['浅睡', 2],
  ['3', 3],
  ['deep', 3],
  ['深睡', 3],
]);

function 是对象(值) {
  return Boolean(值) && typeof 值 === 'object' && !Array.isArray(值);
}

function 解析对象(值) {
  if (是对象(值)) return 值;
  if (typeof 值 !== 'string' || !值.trim()) return null;
  try {
    const 结果 = JSON.parse(值);
    return 是对象(结果) ? 结果 : null;
  } catch {
    return null;
  }
}

function 解析时间毫秒(原值) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  if (typeof 原值 === 'number') {
    if (!Number.isFinite(原值) || 原值 === 0) return null;
    if (Math.abs(原值) >= 100_000_000_000) return 原值;
    if (Math.abs(原值) >= 100_000_000) return 原值 * 1000;
    return null;
  }
  const 文本 = String(原值).trim();
  if (!文本) return null;
  if (/^\d+(?:\.\d+)?$/.test(文本)) return 解析时间毫秒(Number(文本));
  const 毫秒 = Date.parse(文本);
  return Number.isFinite(毫秒) ? 毫秒 : null;
}

function 解析相对毫秒(原值, 基准毫秒) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  const 数值 = Number(原值);
  if (Number.isFinite(数值) && Math.abs(数值) <= 10_000) {
    return 基准毫秒 + 数值 * 60_000;
  }
  return 解析时间毫秒(原值);
}

function 解析分钟值(原值, { 已为分钟 = false } = {}) {
  if (原值 === undefined || 原值 === null || 原值 === '') return null;
  const 数值 = Number(原值);
  if (!Number.isFinite(数值) || 数值 < 0) return null;
  return 已为分钟 ? 数值 : 数值 / 60;
}

function 解析阶段(原值) {
  if (typeof 原值 === 'number' && Number.isInteger(原值) && 原值 >= 0 && 原值 <= 3) return 原值;
  const 键 = String(原值 ?? '').trim().toLowerCase();
  return 阶段别名.has(键) ? 阶段别名.get(键) : null;
}

function 解析分期(原始值, { 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒 }) {
  if (!Array.isArray(原始值) || 原始值.length === 0) return [];
  const 数值数组 = 原始值.every((项) => typeof 项 === 'number' && Number.isFinite(项));
  if (数值数组) {
    const 起点 = Number.isFinite(入睡毫秒) ? 入睡毫秒 : 上床毫秒;
    const 默认段长 = Number.isFinite(采样间隔秒) && 采样间隔秒 > 0
      ? 采样间隔秒 * 1000
      : Number.isFinite(睡醒毫秒) && Number.isFinite(起点) && 原始值.length === 1
        ? 睡醒毫秒 - 起点
        : 60_000;
    const 分段 = [];
    let 当前 = null;
    for (let 索引 = 0; 索引 < 原始值.length; 索引 += 1) {
      const 阶段 = 解析阶段(原始值[索引]);
      if (阶段 === null) {
        当前 = null;
        continue;
      }
      const 开始 = 起点 + 索引 * 默认段长;
      const 结束 = 开始 + 默认段长;
      if (当前 && 当前.阶段 === 阶段 && Math.abs(当前.结束 - 开始) < 1) {
        当前.结束 = 结束;
      } else {
        当前 = { 阶段, 开始, 结束 };
        分段.push(当前);
      }
    }
    return 分段.map((段) => 规范化分期段(段, 起点));
  }

  const 起点 = Number.isFinite(上床毫秒) ? 上床毫秒 : 入睡毫秒;
  const 结果 = [];
  let 游标 = Number.isFinite(入睡毫秒) ? 入睡毫秒 : 起点;
  for (const 原始段 of 原始值) {
    if (!是对象(原始段)) continue;
    const 阶段 = 解析阶段(
      原始段.stage ?? 原始段.type ?? 原始段.phase ?? 原始段.code ?? 原始段.sleepStage,
    );
    if (阶段 === null) continue;
    const 开始候选 = 原始段.start ?? 原始段.startTime ?? 原始段.begin ?? 原始段.from ?? 原始段.at;
    const 结束候选 = 原始段.end ?? 原始段.endTime ?? 原始段.finish ?? 原始段.to;
    let 开始 = 解析相对毫秒(开始候选, 起点);
    let 结束 = 解析相对毫秒(结束候选, 起点);
    const 明确分钟 = 原始段.minutes ?? 原始段.durationMinutes;
    const 持续分钟 = 明确分钟 !== undefined
      ? 解析分钟值(明确分钟, { 已为分钟: true })
      : 原始段.m !== undefined
        ? 解析分钟值(原始段.m, { 已为分钟: true })
        : 原始段.duration !== undefined
          ? 解析分钟值(原始段.duration, {
              已为分钟: Number(原始段.duration) <= 600,
            })
          : null;
    if (!Number.isFinite(开始)) 开始 = Number.isFinite(游标) ? 游标 : 起点;
    if (!Number.isFinite(结束) && Number.isFinite(持续分钟)) 结束 = 开始 + 持续分钟 * 60_000;
    if (!Number.isFinite(开始) || !Number.isFinite(结束) || 结束 <= 开始) continue;
    结果.push(规范化分期段({ 阶段, 开始, 结束 }, 起点));
    游标 = 结束;
  }
  return 结果;
}

function 规范化分期段(段, 起点毫秒) {
  return {
    stage: 段.阶段,
    startMs: 段.开始,
    endMs: 段.结束,
    offsetMinutes: Number.isFinite(起点毫秒) ? (段.开始 - 起点毫秒) / 60_000 : 0,
    durationMinutes: (段.结束 - 段.开始) / 60_000,
  };
}

function 解析曲线(原始数组, { 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒 }) {
  const 空结果 = { mean: null, validMinutes: 0, coverage: 0, points: [] };
  if (!Array.isArray(原始数组) || 原始数组.length === 0) return 空结果;
  if (
    !Number.isFinite(上床毫秒) ||
    !Number.isFinite(入睡毫秒) ||
    !Number.isFinite(睡醒毫秒) ||
    !Number.isFinite(采样间隔秒) ||
    采样间隔秒 <= 0 ||
    睡醒毫秒 <= 入睡毫秒
  ) {
    return 空结果;
  }
  const 步长毫秒 = 采样间隔秒 * 1000;
  const 点列表 = [];
  let 有效点数 = 0;
  let 合计 = 0;
  for (let 索引 = 0; 索引 < 原始数组.length; 索引 += 1) {
    const 采样时间 = 上床毫秒 + 索引 * 步长毫秒;
    if (采样时间 < 入睡毫秒 || 采样时间 >= 睡醒毫秒) continue;
    const 原值 = 原始数组[索引];
    const 数值 = Number(原值);
    const 有效 = 原值 !== null && 原值 !== undefined && 原值 !== '' && Number.isFinite(数值) && 数值 > 0;
    if (有效) {
      有效点数 += 1;
      合计 += 数值;
    }
    点列表.push({
      atMs: 采样时间,
      offsetMinutes: (采样时间 - 上床毫秒) / 60_000,
      value: 有效 ? 数值 : null,
    });
  }
  const 睡眠分钟 = (睡醒毫秒 - 入睡毫秒) / 60_000;
  const 有效分钟 = Math.min(睡眠分钟, (有效点数 * 采样间隔秒) / 60);
  return {
    mean: 有效点数 > 0 ? 合计 / 有效点数 : null,
    validMinutes: 有效分钟,
    coverage: 睡眠分钟 > 0 ? 有效分钟 / 睡眠分钟 : 0,
    points: 点列表,
  };
}

function 解析事件(原始列表, { 基准毫秒, 类型 }) {
  if (!Array.isArray(原始列表)) return [];
  const 结果 = [];
  for (const 原始事件 of 原始列表) {
    if (!是对象(原始事件)) continue;
    const 开始原值 = 原始事件.start ?? 原始事件.startTime ?? 原始事件.begin ?? 原始事件.time;
    const 结束原值 = 原始事件.end ?? 原始事件.endTime ?? 原始事件.finish;
    let 开始 = 解析相对毫秒(开始原值, 基准毫秒);
    let 结束 = 解析相对毫秒(结束原值, 基准毫秒);
    if (!Number.isFinite(开始)) continue;
    if (!Number.isFinite(结束)) {
      const 持续秒 = Number(原始事件.duration ?? 原始事件.durationSeconds ?? NaN);
      if (Number.isFinite(持续秒) && 持续秒 > 0) 结束 = 开始 + 持续秒 * 1000;
    }
    const 持续分钟 = Number.isFinite(结束) && 结束 > 开始
      ? (结束 - 开始) / 60_000
      : 解析分钟值(原始事件.durationMinutes, { 已为分钟: true }) ?? 0;
    if ( Number.isFinite(结束) && 结束 < 开始 ) 结束 = 开始;
    结果.push({
      type: 类型,
      startMs: 开始,
      endMs: Number.isFinite(结束) ? 结束 : 开始,
      durationMinutes: 持续分钟,
    });
  }
  return 结果;
}

function 解析文本值(原值, 默认值 = '—') {
  if (原值 === undefined || 原值 === null || 原值 === '') return 默认值;
  if (typeof 原值 === 'boolean') return 原值 ? '有风险' : '未见风险';
  return String(原值).trim() || 默认值;
}

function 计算等级(分数) {
  const 整数分 = Math.round(Number(分数));
  if (!Number.isFinite(整数分)) return '—';
  if (整数分 >= 85) return '优';
  if (整数分 >= 75) return '良';
  if (整数分 >= 60) return '中';
  return '差';
}

export function 规范化日报详情(原始记录, 基础 = {}) {
  const 详情 = 解析对象(原始记录.sleep_detail ?? 原始记录.sleepDetail ?? 原始记录.detail) ?? {};
  const 分数 = Number(
    原始记录.score ?? 原始记录.sleepScore ?? 原始记录.sleep_score ?? 基础.score ?? 0,
  );
  const 上床毫秒 = 解析时间毫秒(原始记录.go_bed ?? 原始记录.goBed ?? 详情.goBed ?? 详情.go_bed);
  const 离床毫秒 = 解析时间毫秒(
    原始记录.leave_bed ?? 原始记录.leaveBed ?? 详情.leaveBed ?? 详情.leave_bed,
  );
  const 入睡毫秒 = 解析时间毫秒(
    原始记录.sleep_start ?? 原始记录.sleepStart ?? 详情.sleepStart ?? 详情.sleep_start,
  );
  const 睡醒毫秒 = 解析时间毫秒(
    原始记录.sleep_end ?? 原始记录.sleepEnd ?? 详情.sleepEnd ?? 详情.sleep_end,
  );
  const 采样间隔秒 = Number(详情.sep ?? 详情.sampleIntervalSeconds ?? 原始记录.sep ?? NaN);
  const 心率数组 = 详情.heartRate ?? 详情.heart_rate ?? 详情.heartRates ?? [];
  const 呼吸数组 = 详情.respiratory ?? 详情.respiratoryRate ?? 详情.respiratory_rate ?? 详情.respiratoryRates ?? [];
  const 分期 = 解析分期(
    详情.sleepPeriodization ?? 详情.sleep_periodization ?? 原始记录.sleepPeriodization,
    { 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒 },
  );
  const 分期时长 = [0, 0, 0, 0];
  for (const 段 of 分期) 分期时长[段.stage] += 段.durationMinutes;

  const 入睡分钟 = (Number.isFinite(入睡毫秒) && Number.isFinite(睡醒毫秒) && 睡醒毫秒 > 入睡毫秒)
    ? (睡醒毫秒 - 入睡毫秒) / 60_000
    : null;
  const 在床分钟 = (Number.isFinite(上床毫秒) && Number.isFinite(离床毫秒) && 离床毫秒 > 上床毫秒)
    ? (离床毫秒 - 上床毫秒) / 60_000
    : 解析分钟值(原始记录.tib ?? 详情.tib);
  const 原始清醒分钟 = 解析分钟值(原始记录.wake ?? 详情.wake ?? 详情.wakeMinutes, {
    已为分钟: 详情.wakeMinutes !== undefined && 原始记录.wake === undefined,
  });
  const 原始深睡分钟 = 解析分钟值(原始记录.deep ?? 原始记录.deepSleep ?? 详情.deep ?? 详情.deepSleep);
  const 原始浅睡分钟 = 解析分钟值(原始记录.light ?? 原始记录.lightSleep ?? 详情.light ?? 详情.lightSleep);
  const 原始快速眼动分钟 = 解析分钟值(原始记录.rem ?? 原始记录.remSleep ?? 详情.rem ?? 详情.remSleep);
  const 深睡时长 = 分期.length ? 分期时长[3] : 原始深睡分钟 ?? 0;
  const 浅睡时长 = 分期.length ? 分期时长[2] : 原始浅睡分钟 ?? 0;
  const 快速眼动时长 = 分期.length ? 分期时长[1] : 原始快速眼动分钟 ?? 0;
  const 分期睡眠分钟 = 深睡时长 + 浅睡时长 + 快速眼动时长;
  const 显式睡眠分钟 = 解析分钟值(原始记录.sleep ?? 详情.sleep);
  const 原始睡眠分钟 = 显式睡眠分钟 ?? 入睡分钟 ?? 分期睡眠分钟;
  const 清醒时长 = Number.isFinite(原始清醒分钟)
    ? 原始清醒分钟
    : 分期.length
      ? 分期时长[0]
      : Math.max(0, (原始睡眠分钟 ?? 0) - 分期睡眠分钟);

  return {
    id: 基础.id ?? 0,
    mac: 基础.mac ?? '',
    deviceId: String(原始记录.deviceId ?? 原始记录.device_id ?? 基础.mac ?? ''),
    date: 基础.date,
    userId: 基础.userId ?? 原始记录.userId ?? 原始记录.user_id ?? null,
    score: 分数,
    grade: 计算等级(分数),
    goBedMs: 上床毫秒,
    leaveBedMs: 离床毫秒,
    sleepStartMs: 入睡毫秒,
    sleepEndMs: 睡醒毫秒,
    inBedMinutes: 在床分钟 ?? 0,
    sleepMinutes: Math.max(0, 原始睡眠分钟 ?? 0),
    wakeMinutes: Math.max(0, 清醒时长),
    deepMinutes: Math.max(0, 深睡时长),
    lightMinutes: Math.max(0, 浅睡时长),
    remMinutes: Math.max(0, 快速眼动时长),
    sleepEfficiency: Number.isFinite(在床分钟) && 在床分钟 > 0
      ? Math.min(100, Math.max(0, ((原始睡眠分钟 ?? 0) / 在床分钟) * 100))
      : null,
    stages: 分期,
    stageDurations: 分期时长,
    heartRate: 解析曲线(心率数组, { 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒 }),
    respiratory: 解析曲线(呼吸数组, { 上床毫秒, 入睡毫秒, 睡醒毫秒, 采样间隔秒 }),
    nightEvents: (() => {
      const 离床事件 = 解析事件(详情.leaveEvents ?? 详情.leave_events ?? 原始记录.leaveEvents, {
        基准毫秒: 上床毫秒,
        类型: 'leave',
      });
      const 翻身事件 = 解析事件(详情.turnEvents ?? 详情.turn_events ?? 原始记录.turnEvents, {
        基准毫秒: 上床毫秒,
        类型: 'turn',
      });
      const 离床次数 = Array.isArray(详情.leaveEvents ?? 详情.leave_events ?? 原始记录.leaveEvents)
        ? 离床事件.length
        : Math.max(0, Number(原始记录.leaveCount ?? 原始记录.leave_count ?? 0) || 0);
      const 翻身次数 = Array.isArray(详情.turnEvents ?? 详情.turn_events ?? 原始记录.turnEvents)
        ? 翻身事件.length
        : Math.max(0, Number(原始记录.turnCount ?? 原始记录.turn_count ?? 0) || 0);
      const 睡眠压力原值 = 详情.sleepStress ?? 详情.sleep_stress ?? 原始记录.sleepStress ?? 原始记录.sleep_stress ?? 原始记录.stress;
      const 呼吸质量原值 = 详情.respiratoryQuality ?? 详情.respiratoryQualityIndex ?? 原始记录.respiratoryQuality ?? 原始记录.respiratoryQualityIndex;
      return {
        leaveCount: 离床次数,
        turnCount: 翻身次数,
        total: 离床次数 + 翻身次数,
        exits: 离床事件,
        turns: 翻身事件,
        apneaRisk: 解析文本值(
          详情.apneaRisk ?? 详情.respiratoryPauseRisk ?? 原始记录.apneaRisk ?? 原始记录.respiratoryPauseRisk,
        ),
        sleepStress: Number.isFinite(Number(睡眠压力原值)) ? Number(睡眠压力原值) : null,
        respiratoryQuality: Number.isFinite(Number(呼吸质量原值)) ? Number(呼吸质量原值) : null,
      };
    })(),
  };
}

export function 解析自然日(原值) {
  const 文本 = String(原值 ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(文本)) return null;
  const [年, 月, 日] = 文本.split('-').map(Number);
  const 日期 = new Date(Date.UTC(年, 月 - 1, 日));
  if (
    日期.getUTCFullYear() !== 年 ||
    日期.getUTCMonth() !== 月 - 1 ||
    日期.getUTCDate() !== 日
  ) {
    return null;
  }
  return 文本;
}

export function 日期加减(日期文本, 天数) {
  const 日期 = new Date(`${日期文本}T00:00:00Z`);
  日期.setUTCDate(日期.getUTCDate() + 天数);
  return 日期.toISOString().slice(0, 10);
}

export function 计算周期区间(period, anchorDate) {
  const 月首 = `${anchorDate.slice(0, 7)}-01`;
  if (period === 'day') return { start: anchorDate, end: anchorDate };
  if (period === 'week') {
    const 星期 = new Date(`${anchorDate}T00:00:00Z`).getUTCDay();
    const 周一偏移 = (星期 + 6) % 7;
    const start = 日期加减(anchorDate, -周一偏移);
    return { start, end: 日期加减(start, 6) };
  }
  const 年月 = anchorDate.slice(0, 7);
  const 月末 = new Date(Date.UTC(Number(年月.slice(0, 4)), Number(年月.slice(5, 7)), 0))
    .toISOString()
    .slice(0, 10);
  return { start: 月首, end: 月末 };
}

export function 构建周期汇总(报告列表) {
  if (!Array.isArray(报告列表) || 报告列表.length === 0) return null;
  const 平均 = (取数) => 报告列表.reduce((和, 报告) => 和 + Number(取数(报告) ?? 0), 0) / 报告列表.length;
  return {
    reportCount: 报告列表.length,
    averageScore: Math.round(平均((报告) => 报告.score)),
    averageSleepMinutes: Math.round(平均((报告) => 报告.sleepMinutes)),
    averageDeepMinutes: Math.round(平均((报告) => 报告.deepMinutes)),
    averageWakeCount: Math.round(平均((报告) => 报告.nightEvents?.leaveCount ?? 0)),
  };
}
