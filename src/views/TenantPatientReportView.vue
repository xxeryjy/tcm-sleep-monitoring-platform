<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminDate from '../components/AdminDate.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ApiError,
  获取机构患者详情,
  获取患者睡眠报告,
} from '../api';
import type {
  PatientSleepReportDetail,
  PatientSleepReportResponse,
  SleepReportPeriod,
  SleepTraceMetric,
  SleepTracePoint,
  TenantPatient,
} from '../types';

const 阶段名称 = ['清醒', '快速眼动', '浅睡', '深睡'];
const 阶段颜色 = ['#b6864a', '#7d93a8', '#4e6e88', '#20364f'];

const 路由 = useRoute();
const 导航 = useRouter();
const 患者编号 = computed(() => Number(路由.params.id));
const 患者 = ref<TenantPatient | null>(null);
const 报告响应 = ref<PatientSleepReportResponse | null>(null);
const 当前视图 = ref<SleepReportPeriod>('day');
const 当前日期 = ref('');
const 生成时间 = ref('');
const 正在加载 = ref(true);
const 正在刷新 = ref(false);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 报告不可用提示 = ref('');
let 请求序号 = 0;

const 返回地址 = computed(() => {
  const 来源 = 路由.query.return;
  return typeof 来源 === 'string' && 来源.startsWith('/tenant/patients')
    ? 来源
    : '/tenant/patients';
});
const 当前日报告 = computed<PatientSleepReportDetail | null>(() =>
  当前视图.value === 'day' ? 报告响应.value?.reports[0] ?? null : null,
);
const 周期日报 = computed(() =>
  报告响应.value ? [...报告响应.value.reports].sort((左, 右) => 右.date.localeCompare(左.date)) : [],
);
const 趋势报告 = computed(() =>
  报告响应.value ? [...报告响应.value.reports].sort((左, 右) => 左.date.localeCompare(右.date)) : [],
);
const 身份日期文本 = computed(() => {
  if (当前视图.value === 'day') return `报告日期：${当前日期.value || '—'}`;
  if (当前视图.value === 'week') {
    const 范围 = 报告响应.value;
    return `统计周期：${范围?.rangeStart || '—'} 至 ${范围?.rangeEnd || '—'}`;
  }
  return `统计月份：${当前日期.value ? 当前日期.value.slice(0, 7) : '—'}`;
});
const 身份设备编号 = computed(() => {
  const 报告 = 报告响应.value?.reports.at(-1);
  return 报告?.deviceId || 患者.value?.device?.mac || 患者.value?.deviceMac || '—';
});
const 日期选择值 = computed(() => {
  if (当前视图.value === 'month') return 当前日期.value.slice(0, 7);
  if (当前视图.value === 'week') return 报告响应.value?.rangeEnd || 当前日期.value;
  return 当前日期.value;
});
const 日期选择标签 = computed(() => {
  if (当前视图.value === 'month') return '选择报告月份';
  if (当前视图.value === 'week') return '选择七日周期末日';
  return '选择报告日期';
});
const 日评分整数 = computed(() => {
  const 分数 = Number(当前日报告.value?.score);
  return Number.isFinite(分数) ? Math.round(分数) : null;
});
const 日等级 = computed(() => 当前日报告.value?.grade || '—');
const 阶段时长 = computed(() => 当前日报告.value?.stageDurations ?? [0, 0, 0, 0]);
const 阶段百分比 = computed(() => 计算百分比(阶段时长.value));
const 阶段色带 = computed(() => {
  const 报告 = 当前日报告.value;
  if (!报告 || !报告.stages.length) return [];
  const 总时长 = 报告.stages.reduce((和, 段) => 和 + 段.durationMinutes, 0);
  if (总时长 <= 0) return [];
  let 累计 = 0;
  return 报告.stages.map((段, 索引) => {
    const 起点 = 累计;
    累计 += 段.durationMinutes;
    return {
      key: `${段.startMs}-${索引}`,
      left: `${(起点 / 总时长) * 100}%`,
      width: `${(段.durationMinutes / 总时长) * 100}%`,
      background: 阶段颜色[段.stage] || 阶段颜色[0],
      title: `${阶段名称[段.stage] || '未知阶段'} · ${格式时长(段.durationMinutes)}`,
    };
  });
});
const 心率图 = computed(() =>
  当前日报告.value ? 构建曲线路径(当前日报告.value.heartRate) : { paths: [], 最低: 0, 最高: 0 },
);
const 呼吸图 = computed(() =>
  当前日报告.value ? 构建曲线路径(当前日报告.value.respiratory) : { paths: [], 最低: 0, 最高: 0 },
);
const 心率均值文本 = computed(() => {
  const 均值 = 当前日报告.value?.heartRate.mean;
  return Number.isFinite(均值) ? `${Math.round(均值 as number)} 次/分` : '—';
});
const 呼吸均值文本 = computed(() => {
  const 均值 = 当前日报告.value?.respiratory.mean;
  return Number.isFinite(均值) ? `${(均值 as number).toFixed(1)} 次/分` : '—';
});
const 夜脉时间刻度 = computed(() => {
  const 报告 = 当前日报告.value;
  if (!报告 || 报告.sleepStartMs === null || 报告.sleepEndMs === null || 报告.sleepEndMs <= 报告.sleepStartMs) {
    return [];
  }
  return [0, 0.25, 0.5, 0.75, 1].map((比例) =>
    上海时钟(报告.sleepStartMs! + (报告.sleepEndMs! - 报告.sleepStartMs!) * 比例),
  );
});

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 格式化生成时间(日期: Date) {
  const 片段 = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(日期);
  const 取 = (类型: string) => 片段.find((项) => 项.type === 类型)?.value ?? '';
  return `${取('year')}-${取('month')}-${取('day')} ${取('hour')}:${取('minute')}:${取('second')}`;
}

function 上海时钟(毫秒: number | null) {
  if (!Number.isFinite(毫秒)) return '—';
  const 片段 = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(毫秒 as number));
  return `${片段.find((项) => 项.type === 'hour')?.value ?? ''}:${片段.find((项) => 项.type === 'minute')?.value ?? ''}`;
}

function 格式时长(分钟: number | null | undefined) {
  if (!Number.isFinite(Number(分钟)) || Number(分钟) < 0) return '—';
  const 整分钟 = Math.round(Number(分钟));
  const 小时 = Math.floor(整分钟 / 60);
  const 余分钟 = 整分钟 % 60;
  if (小时 <= 0) return `${余分钟} 分钟`;
  return 余分钟 ? `${小时} 小时 ${余分钟} 分` : `${小时} 小时`;
}

function 计算百分比(时长列表: number[]) {
  const 总计 = 时长列表.reduce((和, 值) => 和 + Math.max(0, 值), 0);
  if (总计 <= 0) return [0, 0, 0, 0];
  const 原始 = 时长列表.map((值) => (Math.max(0, 值) / 总计) * 100);
  const 结果 = 原始.map(Math.floor);
  const 余数 = 原始.map((值, 索引) => ({ 索引, 小数: 值 - Math.floor(值) }));
  let 剩余 = 100 - 结果.reduce((和, 值) => 和 + 值, 0);
  for (const 项 of 余数.sort((左, 右) => 右.小数 - 左.小数 || 左.索引 - 右.索引)) {
    if (剩余 <= 0) break;
    结果[项.索引] += 1;
    剩余 -= 1;
  }
  return 结果;
}

function 构建曲线路径(指标: SleepTraceMetric) {
  const 点 = 指标.points;
  const 有效 = 点.filter((项) => 项.value !== null && Number.isFinite(项.value));
  if (!有效.length) return { paths: [], 最低: 0, 最高: 0 };
  const 原值 = 有效.map((项) => Number(项.value));
  const 最低 = Math.min(...原值);
  const 最高 = Math.max(...原值);
  const 纵差 = Math.max(1, 最高 - 最低);
  const 横起点 = 点.length ? 点[0].offsetMinutes : 0;
  const 横终点 = 点.length ? 点.at(-1)!.offsetMinutes : 1;
  const 横差 = Math.max(1, 横终点 - 横起点);
  const 坐标 = (项: SleepTracePoint) => {
    const x = ((项.offsetMinutes - 横起点) / 横差) * 100;
    const y = 96 - ((Number(项.value) - 最低) / 纵差) * 88;
    return `${x.toFixed(2)} ${y.toFixed(2)}`;
  };
  const 路径: string[] = [];
  let 当前: string[] = [];
  for (const 项 of 点) {
    if (项.value === null || !Number.isFinite(项.value)) {
      if (当前.length) 路径.push(当前.join(' '));
      当前 = [];
      continue;
    }
    当前.push(坐标(项));
  }
  if (当前.length) 路径.push(当前.join(' '));
  return {
    paths: 路径.map((组) => {
      const 点们 = 组.split(' ');
      if (点们.length === 2) return `M${组} l0.01 0`;
      const 对: string[] = [];
      for (let 索引 = 0; 索引 < 点们.length; 索引 += 2) {
        对.push(`${索引 === 0 ? 'M' : 'L'}${点们[索引]} ${点们[索引 + 1]}`);
      }
      return 对.join(' ');
    }),
    最低,
    最高,
  };
}

function 移动日期(日期: string, 天数: number) {
  const 值 = new Date(`${日期}T00:00:00Z`);
  if (!Number.isFinite(值.getTime())) return 日期;
  值.setUTCDate(值.getUTCDate() + 天数);
  return 值.toISOString().slice(0, 10);
}

function 移动月份(日期: string, 月数: number) {
  const 年 = Number(日期.slice(0, 4));
  const 月 = Number(日期.slice(5, 7));
  if (!Number.isInteger(年) || !Number.isInteger(月)) return 日期;
  const 目标 = new Date(Date.UTC(年, 月 - 1 + 月数, 1));
  return 目标.toISOString().slice(0, 10);
}

async function 刷新报告(period: SleepReportPeriod, date?: string) {
  const 序号 = ++请求序号;
  正在刷新.value = true;
  操作错误.value = '';
  try {
    const 结果 = await 获取患者睡眠报告(患者编号.value, {
      period,
      date: date || undefined,
    });
    if (序号 !== 请求序号) return;
    报告响应.value = 结果;
    当前视图.value = 结果.period;
    当前日期.value = 结果.anchorDate;
    报告不可用提示.value = '';
  } catch (错误) {
    if (序号 !== 请求序号) return;
    const 信息 = 错误文本(错误, '睡眠报告加载失败，请稍后重试');
    if (!报告响应.value) {
      if (错误 instanceof ApiError && 错误.status === 409) 报告不可用提示.value = 信息;
      else 操作错误.value = 信息;
    } else {
      操作错误.value = 信息;
    }
  } finally {
    if (序号 === 请求序号) 正在刷新.value = false;
  }
}

async function 初始化() {
  生成时间.value = 格式化生成时间(new Date());
  加载错误.value = '';
  报告不可用提示.value = '';
  操作错误.value = '';
  报告响应.value = null;
  正在加载.value = true;
  if (!Number.isInteger(患者编号.value) || 患者编号.value <= 0) {
    加载错误.value = '患者编号无效';
    正在加载.value = false;
    return;
  }
  try {
    患者.value = (await 获取机构患者详情(患者编号.value)).item;
    await 刷新报告('day');
  } catch (错误) {
    加载错误.value = 错误文本(错误, '睡眠报告加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

async function 切换视图(视图: SleepReportPeriod) {
  if (正在刷新.value) return;
  await 刷新报告(视图, 当前日期.value || undefined);
}

async function 翻页(方向: -1 | 1) {
  if (正在刷新.value || !当前日期.value) return;
  let 目标日期: string;
  if (当前视图.value === 'day') 目标日期 = 移动日期(当前日期.value, 方向);
  else if (当前视图.value === 'week') 目标日期 = 移动日期(当前日期.value, 方向 * 7);
  else 目标日期 = 移动月份(当前日期.value, 方向);
  await 刷新报告(当前视图.value, 目标日期);
}

async function 选择日期(原值: string | null) {
  if (!原值) return;
  const 目标日期 = 当前视图.value === 'month' ? `${原值}-01` : 原值;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(目标日期)) return;
  await 刷新报告(当前视图.value, 目标日期);
}

async function 下钻日期(日期: string) {
  if (正在刷新.value) return;
  await 刷新报告('day', 日期);
}

function 趋势柱属性(报告: PatientSleepReportDetail, 索引: number) {
  const 列表 = 趋势报告.value;
  const 最大睡眠 = Math.max(1, ...列表.map((项) => 项.sleepMinutes));
  const 数量 = Math.max(1, 列表.length);
  const 列宽 = 78 / 数量;
  const x = 12 + 索引 * 列宽 + 列宽 * 0.18;
  const 宽 = Math.max(1.2, 列宽 * 0.64);
  const 高 = Math.max(1, (报告.sleepMinutes / 最大睡眠) * 27);
  return { x, y: 37 - 高, width: 宽, height: 高 };
}

const 趋势评分折线 = computed(() => {
  const 列表 = 趋势报告.value;
  if (!列表.length) return '';
  return 列表.map((报告, 索引) => {
    const 数量 = Math.max(1, 列表.length);
    const x = 12 + (数量 === 1 ? 39 : 索引 * (78 / (数量 - 1)));
    const y = 37 - (Math.max(0, Math.min(100, Math.round(报告.score))) / 100) * 29;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  }).join(' ');
});

function 返回患者列表() {
  void 导航.push(返回地址.value);
}

onMounted(初始化);
watch(患者编号, 初始化);
</script>

<template>
  <div v-if="正在加载" class="panel state-box workbench-state-panel" role="status" aria-live="polite">
    <span class="loading-indicator" aria-hidden="true"></span>
    <strong>正在加载睡眠报告…</strong>
  </div>

  <div v-else-if="加载错误" class="panel state-box workbench-state-panel">
    <div class="empty-mark" aria-hidden="true">!</div>
    <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
    <div class="report-error-actions">
      <AdminButton class="button button-primary" type="button" @click="初始化">重新加载</AdminButton>
      <AdminButton class="button button-secondary" type="button" @click="返回患者列表">返回患者列表</AdminButton>
    </div>
  </div>

  <section v-else-if="患者" class="page-section sleep-report-page sleep-report-page--night-ledger">
    <header class="page-heading sleep-report-heading">
      <div>
        <p class="eyebrow">患者档案 · 只读睡眠报告</p>
        <h1>睡眠报告详情</h1>
        <p class="helper-text">按日、周、月查看外部只读睡眠报告；页面只提供查看与周期切换，不提供编辑、解绑或备注写入。</p>
      </div>
      <AdminButton class="button button-secondary" type="button" @click="返回患者列表">
        返回患者列表
      </AdminButton>
    </header>

    <section class="panel report-identity" aria-label="报告身份信息">
      <span>{{ 身份日期文本 }}</span>
      <span>患者：<strong :title="患者.name || '—'">{{ 患者.name || '—' }}</strong></span>
      <span>设备编号：<code :title="身份设备编号">{{ 身份设备编号 }}</code></span>
      <span>手机号：{{ 患者.mobile || '—' }}</span>
    </section>

    <div class="report-toolbar">
      <div class="report-view-switch" role="group" aria-label="报告周期">
        <button type="button" :disabled="正在刷新" :aria-pressed="当前视图 === 'day'" :class="{ active: 当前视图 === 'day' }" @click="切换视图('day')">日</button>
        <button type="button" :disabled="正在刷新" :aria-pressed="当前视图 === 'week'" :class="{ active: 当前视图 === 'week' }" @click="切换视图('week')">周</button>
        <button type="button" :disabled="正在刷新" :aria-pressed="当前视图 === 'month'" :class="{ active: 当前视图 === 'month' }" @click="切换视图('month')">月</button>
      </div>
      <div class="report-period-nav">
        <AdminButton class="button button-secondary" type="button" aria-label="上一周期" :disabled="正在刷新 || !当前日期" @click="翻页(-1)">‹</AdminButton>
        <AdminDate :clearable="false"
          v-if="当前视图 === 'month'"
          type="month"
          :aria-label="日期选择标签"
          :model-value="日期选择值"
          :disabled="正在刷新"
          @update:model-value="选择日期"
        />
        <AdminDate :clearable="false"
          v-else
          type="date"
          :aria-label="日期选择标签"
          :model-value="日期选择值"
          :disabled="正在刷新"
          @update:model-value="选择日期"
        />
        <AdminButton class="button button-secondary" type="button" aria-label="下一周期" :disabled="正在刷新 || !当前日期" @click="翻页(1)">›</AdminButton>
      </div>
    </div>

    <div class="report-notice-stack" aria-live="polite">
      <div v-if="操作错误" class="alert alert-error" role="alert">
        <span>{{ 操作错误 }}</span>
        <button class="text-button" type="button" :disabled="正在刷新" @click="刷新报告(当前视图, 当前日期)">重试当前日期</button>
      </div>
      <div v-if="报告不可用提示" class="alert alert-warning" role="alert">{{ 报告不可用提示 }}</div>
      <div v-if="正在刷新" class="report-refreshing" role="status">正在刷新报告…</div>
    </div>

    <div v-if="!报告响应 && !报告不可用提示 && !操作错误" class="panel state-box" role="status">正在读取睡眠报告…</div>

    <template v-else-if="报告响应?.available && 当前视图 === 'day' && 当前日报告">
      <div class="report-day-ledger">
      <div class="report-day-top">
        <section class="panel report-score-card" aria-label="睡眠评分">
          <p class="eyebrow">单夜总览</p>
          <h2>睡眠评分</h2>
          <div class="report-score-orbit" :class="`grade-${日等级 === '优' ? 'a' : 日等级 === '良' ? 'b' : 日等级 === '中' ? 'c' : 'd'}`">
            <strong>{{ 日评分整数 }}</strong>
            <span>{{ 日等级 }}</span>
          </div>
          <p class="report-score-caption">{{ 当前日期 }} 夜间监测</p>
        </section>

        <section class="panel report-metrics-card" aria-label="关键指标">
          <p class="eyebrow">单夜指标</p>
          <h2>关键指标</h2>
          <div class="report-metrics-grid">
            <article>
              <span>在床时长</span>
              <strong>{{ 上海时钟(当前日报告.goBedMs) }}—{{ 上海时钟(当前日报告.leaveBedMs) }}</strong>
            </article>
            <article>
              <span>睡眠时长</span>
              <strong>{{ 格式时长(当前日报告.sleepMinutes) }}</strong>
            </article>
            <article>
              <span>离床</span>
              <strong>离床事件 {{ 当前日报告.nightEvents.leaveCount }} 次</strong>
            </article>
            <article>
              <span>翻身</span>
              <strong>翻身事件 {{ 当前日报告.nightEvents.turnCount }} 次</strong>
            </article>
            <article>
              <span>睡眠压力</span>
              <strong>{{ 当前日报告.nightEvents.sleepStress === null ? '—' : `睡眠压力 ${当前日报告.nightEvents.sleepStress} 分` }}</strong>
            </article>
            <article>
              <span>呼吸质量</span>
              <strong>{{ 当前日报告.nightEvents.respiratoryQuality === null ? '—' : `呼吸质量评估 ${当前日报告.nightEvents.respiratoryQuality} 分` }}</strong>
            </article>
          </div>
        </section>
      </div>

      <div class="report-day-middle">
        <section class="panel report-stages-card" aria-label="睡眠分期">
          <header class="report-panel-heading">
            <div>
              <h2>睡眠分期</h2>
              <p>阶段编码与时间戳来自设备原始记录</p>
            </div>
            <span>{{ 上海时钟(当前日报告.sleepStartMs) }} — {{ 上海时钟(当前日报告.sleepEndMs) }}</span>
          </header>
          <template v-if="当前日报告.stages.length">
            <div class="report-stage-band" role="img" aria-label="清醒、快速眼动、浅睡、深睡四阶段色带">
              <span
                v-for="分段 in 阶段色带"
                :key="分段.key"
                class="sleep-stage-segment"
                :style="{ left: 分段.left, width: 分段.width, background: 分段.background }"
                :title="分段.title"
              ></span>
            </div>
            <div v-if="夜脉时间刻度.length" class="report-time-ticks" aria-hidden="true">
              <span v-for="刻度 in 夜脉时间刻度" :key="刻度">{{ 刻度 }}</span>
            </div>
            <div class="sleep-stage-rows">
              <div v-for="(名称, 索引) in 阶段名称" :key="名称" class="sleep-stage-row">
                <span class="sleep-stage-name"><i :style="{ background: 阶段颜色[索引] }"></i>{{ 名称 }}</span>
                <strong>{{ 格式时长(阶段时长[索引]) }}</strong>
                <span>{{ 阶段百分比[索引] }}%</span>
              </div>
            </div>
          </template>
          <p v-else class="report-inline-empty">该报告暂无睡眠分期数据</p>
        </section>

        <section class="panel report-traces-card" aria-label="心率 / 呼吸趋势">
          <header class="report-panel-heading">
            <div>
              <h2>心率 / 呼吸趋势</h2>
              <p>夜间连续监测采样</p>
            </div>
            <div class="report-trace-means">
              <span>{{ 心率均值文本 }}</span>
              <span>{{ 呼吸均值文本 }}</span>
            </div>
          </header>
          <div class="report-trace-legend">
            <span><i class="trace-heart"></i>心率 <small>左轴 次/分</small></span>
            <span><i class="trace-respiratory"></i>呼吸率 <small>右轴 次/分</small></span>
          </div>
          <div v-if="心率图.paths.length || 呼吸图.paths.length" class="report-trace-chart">
            <div v-if="心率图.paths.length" class="report-trace-lane report-trace-lane--heart">
              <div class="report-trace-lane-head">
                <span>心率 <small>次/分</small></span>
                <strong>{{ 心率图.最低 }}–{{ 心率图.最高 }}</strong>
              </div>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="夜间心率趋势曲线">
                <g class="report-trace-heart">
                  <path v-for="(路径, 索引) in 心率图.paths" :key="`heart-${索引}`" :d="路径" />
                </g>
              </svg>
            </div>
            <div v-if="呼吸图.paths.length" class="report-trace-lane report-trace-lane--respiratory">
              <div class="report-trace-lane-head">
                <span>呼吸率 <small>次/分</small></span>
                <strong>{{ 呼吸图.最低 }}–{{ 呼吸图.最高 }}</strong>
              </div>
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label="夜间呼吸率趋势曲线">
                <g class="report-trace-respiratory">
                  <path v-for="(路径, 索引) in 呼吸图.paths" :key="`resp-${索引}`" :d="路径" />
                </g>
              </svg>
            </div>
            <div v-if="夜脉时间刻度.length" class="report-time-ticks report-time-ticks--trace" aria-hidden="true">
              <span v-for="刻度 in 夜脉时间刻度" :key="刻度">{{ 刻度 }}</span>
            </div>
          </div>
          <div v-if="!当前日报告.heartRate.mean" class="report-inline-empty">心率暂无采样</div>
          <div v-if="!当前日报告.respiratory.mean" class="report-inline-empty">呼吸率暂无采样</div>
        </section>
      </div>

      <section class="panel report-events-card" aria-label="夜间事件">
        <header class="report-panel-heading">
          <div>
            <h2>夜间事件</h2>
            <p>报告内记录的翻身与离床情况</p>
          </div>
          <strong>{{ 当前日报告.nightEvents.total }} 个事件</strong>
        </header>
        <div class="report-event-metrics">
          <article>
            <span>离床</span>
            <strong>离床事件 {{ 当前日报告.nightEvents.leaveCount }} 次</strong>
          </article>
          <article>
            <span>翻身</span>
            <strong>翻身事件 {{ 当前日报告.nightEvents.turnCount }} 次</strong>
          </article>
          <article>
            <span>呼吸暂停风险</span>
            <strong>{{ 当前日报告.nightEvents.apneaRisk }}</strong>
          </article>
          <article>
            <span>睡眠压力</span>
            <strong>{{ 当前日报告.nightEvents.sleepStress === null ? '—' : `${当前日报告.nightEvents.sleepStress} 分` }}</strong>
          </article>
        </div>
        <div class="report-event-details">
          <div>
            <h3>离床明细</h3>
            <p v-if="!当前日报告.nightEvents.exits.length">本夜未记录到离床事件。</p>
            <ul v-else>
              <li v-for="(事件, 索引) in 当前日报告.nightEvents.exits" :key="`leave-${索引}`">
                {{ 上海时钟(事件.startMs) }} — {{ 上海时钟(事件.endMs) }} · {{ Math.round(事件.durationMinutes) }} 分钟
              </li>
            </ul>
          </div>
          <div>
            <h3>翻身明细</h3>
            <p v-if="!当前日报告.nightEvents.turns.length">本夜未记录到翻身事件。</p>
            <ul v-else>
              <li v-for="(事件, 索引) in 当前日报告.nightEvents.turns" :key="`turn-${索引}`">
                {{ 上海时钟(事件.startMs) }} — {{ 上海时钟(事件.endMs) }}
              </li>
            </ul>
          </div>
        </div>
      </section>
      </div>
    </template>

    <template v-else-if="报告响应?.available && (当前视图 === 'week' || 当前视图 === 'month') && 报告响应.summary">
      <section class="panel report-period-summary" aria-label="周期汇总">
        <header class="report-panel-heading">
          <div>
            <p class="eyebrow">{{ 当前视图 === 'month' ? '自然月汇总' : '七日周期汇总' }}</p>
            <h2>{{ 当前视图 === 'month' ? '月报告概览' : '周报告概览' }}</h2>
          </div>
          <strong>共 {{ 报告响应.summary.reportCount }} 份报告</strong>
        </header>
        <div class="report-period-cards">
          <article>
            <span>周期平均评分</span>
            <strong>平均评分 {{ 报告响应.summary.averageScore }}</strong>
          </article>
          <article>
            <span>平均睡眠时长</span>
            <strong>{{ 格式时长(报告响应.summary.averageSleepMinutes) }}</strong>
          </article>
          <article>
            <span>平均深睡时长</span>
            <strong>{{ 格式时长(报告响应.summary.averageDeepMinutes) }}</strong>
          </article>
          <article>
            <span>平均起夜</span>
            <strong>平均起夜 {{ 报告响应.summary.averageWakeCount }} 次</strong>
          </article>
        </div>
      </section>

      <div class="report-period-grid">
        <section class="panel report-period-trend" aria-label="周期趋势图">
          <header class="report-panel-heading">
            <div>
              <h2>数据趋势</h2>
              <p>{{ 报告响应.summary.reportCount }} 个监测夜晚 · 评分折线与睡眠时长柱</p>
            </div>
            <span>{{ 报告响应.rangeStart }} 至 {{ 报告响应.rangeEnd }}</span>
          </header>
          <div class="report-period-legend" aria-hidden="true">
            <span><i class="period-legend-bar"></i>睡眠时长</span>
            <span><i class="period-legend-line"></i>评分</span>
          </div>
          <svg class="report-period-svg" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label="周期评分与睡眠时长趋势">
            <line x1="10" y1="37" x2="98" y2="37" class="report-trend-axis-line" />
            <rect
              v-for="(报告, 索引) in 趋势报告"
              :key="`bar-${报告.date}`"
              class="report-duration-bar"
              v-bind="趋势柱属性(报告, 索引)"
            />
            <polyline class="report-score-line" :points="趋势评分折线" />
          </svg>
          <div class="report-trend-labels">
            <span
              v-for="(报告, 索引) in 趋势报告"
              :key="`label-${报告.date}`"
              :class="{ 'is-sparse': 趋势报告.length > 14 && 索引 % 5 !== 0 && 索引 !== 趋势报告.length - 1 }"
            >{{ 报告.date.slice(5) }}</span>
          </div>
        </section>

        <section class="panel report-daily-panel" aria-label="每日报告列表">
          <header class="report-panel-heading">
            <div>
              <h2>每日报告</h2>
              <p>按日期倒序排列，点击任一天可下钻到日视图。</p>
            </div>
            <strong>共 {{ 报告响应.summary.reportCount }} 份报告</strong>
          </header>
          <div class="report-daily-list" role="list" aria-label="每日报告">
            <div v-for="报告 in 周期日报" :key="报告.date" role="listitem">
              <button type="button" :aria-label="`${报告.date}，${报告.grade}级，${Math.round(报告.score)}分，查看日报`" @click="下钻日期(报告.date)">
                <time :datetime="报告.date">{{ 报告.date }}</time>
                <b class="report-grade-badge" :class="`grade-${报告.grade === '优' ? 'a' : 报告.grade === '良' ? 'b' : 报告.grade === '中' ? 'c' : 'd'}`">{{ 报告.grade }}</b>
                <span>{{ Math.round(报告.score) }} 分</span>
                <span>{{ 格式时长(报告.sleepMinutes) }}</span>
                <span>{{ 报告.nightEvents.turnCount }} 次翻身 · {{ 报告.nightEvents.leaveCount }} 次离床</span>
                <span aria-hidden="true">›</span>
              </button>
            </div>
          </div>
        </section>
      </div>
    </template>

    <section v-else-if="报告响应 && !报告响应.available" class="panel report-empty-state" role="status">
      <div class="empty-mark" aria-hidden="true">月</div>
      <h2>{{ 当前视图 === 'day' ? '该日暂无睡眠记录' : '该周期暂无睡眠记录' }}</h2>
      <p>可切换日期或周期查看其他监测报告。</p>
    </section>

    <footer class="report-footer">
      <span>监测数据仅供参考，不构成诊断依据。</span>
      <span>生成时间 {{ 生成时间 }}</span>
    </footer>
  </section>
</template>
