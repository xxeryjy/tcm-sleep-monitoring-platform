<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取平台工作台概览 } from '../api';
import type { PlatformWorkbenchOverviewResponse } from '../types';

const 概览 = ref<PlatformWorkbenchOverviewResponse | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');

const 趋势合计 = computed(() =>
  概览.value ? 概览.value.trend.reduce((合计, 点) => 合计 + 点.count, 0) : 0,
);
const 趋势最大值 = computed(() =>
  Math.max(1, ...(概览.value?.trend.map((点) => 点.count) ?? [0])),
);
const 趋势无异常 = computed(() => {
  const 当前概览 = 概览.value;
  return 当前概览 !== null && 当前概览.trend.every((点) => 点.count === 0);
});

function 在线率文本(在线率: number | null) {
  return 在线率 === null ? '—' : `${在线率}%`;
}

function 趋势日期文本(日期: string) {
  const [, 月, 日] = 日期.split('-').map(Number);
  return `${月} 月 ${日} 日`;
}

function 趋势柱高(数量: number) {
  if (数量 <= 0) return '0%';
  return `${Math.max(14, Math.round((数量 / 趋势最大值.value) * 100))}%`;
}

function 注册日期文本(时间: string) {
  return 时间.slice(0, 10);
}

async function 加载平台工作台() {
  正在加载.value = true;
  加载错误.value = '';
  概览.value = null;
  try {
    概览.value = await 获取平台工作台概览();
  } catch (错误) {
    加载错误.value =
      错误 instanceof ApiError
        ? `平台工作台加载失败：${错误.message}`
        : '平台工作台加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

onMounted(加载平台工作台);
</script>

<template>
  <section class="page-section platform-workbench-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">多机构运营总览</p>
        <h1>平台工作台</h1>
        <p class="helper-text">按机构隔离汇总设备、在线率、有效在监患者与异常事件，识别重点机构。</p>
      </div>
    </header>

    <div v-if="正在加载" class="panel state-box">正在加载平台工作台…</div>

    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <AdminButton class="button" type="button" @click="加载平台工作台">重新加载</AdminButton>
    </div>

    <template v-else-if="概览">
      <section class="platform-ops-overview" aria-label="平台工作台运营概览">
        <div class="platform-ops-state">
          <span class="platform-ops-kicker">运营状态</span>
          <strong>{{ 概览.summary.institutions === 0 ? '零机构' : `${概览.summary.institutions} 家机构` }}</strong>
          <small>{{ 概览.summary.deviceTotal === 0 ? '零设备' : `${概览.summary.deviceTotal} 台设备` }}</small>
        </div>
        <div class="platform-ops-state">
          <span class="platform-ops-kicker">外部数据</span>
          <strong>{{ 概览.degraded ? '外部数据降级' : '外部数据正常' }}</strong>
          <small>{{ 概览.degraded ? '在线设备与在线率暂不可用' : `在线设备 ${概览.summary.onlineDevices} 台` }}</small>
        </div>
        <div class="platform-ops-state">
          <span class="platform-ops-kicker">待处理</span>
          <strong>待查阅异常 {{ 概览.summary.unreadAbnormalEvents }}</strong>
          <small>近 7 日共 {{ 趋势合计 }} 条异常</small>
        </div>
        <div class="platform-ops-state">
          <span class="platform-ops-kicker">监测覆盖</span>
          <strong>有效在监 {{ 概览.summary.effectiveMonitoringPatients }} 人</strong>
          <small>按机构隔离汇总</small>
        </div>
      </section>

      <div
        v-if="概览.degraded"
        class="alert alert-warning"
        role="alert"
      >
        {{ 概览.externalData.message || '外部设备数据暂时不可用，在线设备与在线率暂无法准确统计' }}
      </div>

      <section class="platform-kpis" aria-label="平台工作台指标">
        <article class="panel platform-kpi">
          <span class="platform-kpi-label">入驻机构数</span>
          <span class="platform-kpi-value">{{ 概览.summary.institutions }}<small>家</small></span>
        </article>
        <article class="panel platform-kpi">
          <span class="platform-kpi-label">平台设备总数</span>
          <span class="platform-kpi-value">{{ 概览.summary.deviceTotal }}<small>台</small></span>
          <span class="platform-kpi-rate">在线率：{{ 在线率文本(概览.summary.onlineRate) }}</span>
          <span class="platform-kpi-subtext">在线设备 {{ 概览.summary.onlineDevices }} 台</span>
        </article>
        <article class="panel platform-kpi">
          <span class="platform-kpi-label">有效在监患者</span>
          <span class="platform-kpi-value">{{ 概览.summary.effectiveMonitoringPatients }}<small>人</small></span>
        </article>
        <article
          class="panel platform-kpi"
          :class="{ 'platform-kpi-alert': 概览.summary.unreadAbnormalEvents > 0 }"
        >
          <span class="platform-kpi-label">全平台待查阅异常</span>
          <span class="platform-kpi-value">{{ 概览.summary.unreadAbnormalEvents }}<small>条</small></span>
        </article>
      </section>

      <section class="panel platform-panel" aria-label="Top 10 机构概览">
        <header class="platform-panel-heading">
          <div>
            <h2>Top 10 机构概览</h2>
            <p class="helper-text">按在线设备数、绑定患者数、注册时间依次降序排列</p>
          </div>
        </header>

        <div v-if="!概览.topTenants.length" class="state-box">暂无机构</div>
        <div v-else class="table-wrap">
          <table class="data-table platform-top-table" aria-label="Top 10 机构概览">
            <thead>
              <tr>
                <th scope="col">排名</th>
                <th scope="col">机构</th>
                <th scope="col">状态</th>
                <th scope="col">设备总数</th>
                <th scope="col">在线设备</th>
                <th scope="col">绑定患者数</th>
                <th scope="col">待查阅异常</th>
                <th scope="col">注册时间</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(机构, 索引) in 概览.topTenants" :key="机构.tenantId">
                <td>
                  <span class="platform-rank" :class="{ 'platform-rank-top': 索引 < 3 }">
                    {{ 索引 + 1 }}
                  </span>
                </td>
                <td>
                  <span class="strong-cell">{{ 机构.fullName }}</span>
                  <span class="table-subtext">{{ 机构.shortName }}</span>
                </td>
                <td>
                  <span class="status-badge" :class="`status-${机构.status}`">
                    {{ 机构.status === 'enabled' ? '启用' : '停用' }}
                  </span>
                </td>
                <td>{{ 机构.deviceTotal }}</td>
                <td>{{ 机构.onlineDevices }}</td>
                <td>{{ 机构.boundPatients }}</td>
                <td>{{ 机构.unreadAbnormalEvents }}</td>
                <td>{{ 注册日期文本(机构.createdAt) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="panel platform-panel platform-trend-panel" aria-label="近 7 日全平台异常趋势">
        <header class="platform-panel-heading">
          <div>
            <h2>近 7 日全平台异常趋势</h2>
            <p class="helper-text">按评估日期统计 · 共 {{ 趋势合计 }} 条</p>
          </div>
        </header>
        <p v-if="趋势无异常" class="helper-text platform-trend-empty">近 7 日暂无异常</p>
        <ol class="platform-trend-bars" aria-label="全平台异常趋势柱状图">
          <li
            v-for="点 in 概览.trend"
            :key="点.date"
            class="platform-trend-bar"
            :aria-label="`${趋势日期文本(点.date)}：${点.count} 条`"
          >
            <span class="platform-trend-value">{{ 点.count }}</span>
            <span class="platform-trend-track" aria-hidden="true">
              <span class="platform-trend-column" :style="{ height: 趋势柱高(点.count) }"></span>
            </span>
            <span class="platform-trend-date">{{ 趋势日期文本(点.date) }}</span>
          </li>
        </ol>
      </section>
    </template>
  </section>
</template>
