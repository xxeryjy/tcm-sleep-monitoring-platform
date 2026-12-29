<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, 获取机构患者详情, 获取患者最新日报 } from '../api';
import type { PatientReportEntryResponse, TenantPatient } from '../types';

const 路由 = useRoute();
const 导航 = useRouter();
const 患者 = ref<TenantPatient | null>(null);
const 报告 = ref<PatientReportEntryResponse | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');

const 患者编号 = computed(() => Number(路由.params.id));
const 返回地址 = computed(() => {
  const 来源 = 路由.query.return;
  return typeof 来源 === 'string' && 来源.startsWith('/tenant/patients')
    ? 来源
    : '/tenant/patients';
});

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

async function 加载报告() {
  if (!Number.isInteger(患者编号.value) || 患者编号.value <= 0) {
    加载错误.value = '患者编号无效';
    正在加载.value = false;
    return;
  }
  正在加载.value = true;
  加载错误.value = '';
  try {
    const [患者结果, 报告结果] = await Promise.all([
      获取机构患者详情(患者编号.value),
      获取患者最新日报(患者编号.value).catch((错误: unknown) => ({
        patientId: 患者编号.value,
        available: false,
        reason: 错误 instanceof ApiError ? 错误.code : 'REPORT_UNAVAILABLE',
        message: 错误文本(错误, '睡眠报告读取失败，请稍后重试'),
        report: null,
        reportData: {
          status: 'unavailable' as const,
          contractVersion: null,
          checkedAt: new Date().toISOString(),
          message: null,
        },
      })),
    ]);
    患者.value = 患者结果.item;
    报告.value = 报告结果;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '睡眠报告加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

function 返回患者列表() {
  void 导航.push(返回地址.value);
}

onMounted(加载报告);
watch(患者编号, 加载报告);
</script>

<template>
  <div v-if="正在加载" class="panel state-box workbench-state-panel" role="status" aria-live="polite">
    <span class="loading-indicator" aria-hidden="true"></span>
    <strong>正在加载睡眠报告…</strong>
  </div>

  <div v-else-if="加载错误" class="panel state-box workbench-state-panel">
    <div class="empty-mark" aria-hidden="true">!</div>
    <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
    <button class="button button-primary" type="button" @click="加载报告">重新加载</button>
  </div>

  <section v-else-if="患者" class="page-section patient-report-page">
    <header class="page-heading patient-report-heading">
      <div>
        <p class="eyebrow">患者档案 · 只读报告</p>
        <h1>睡眠报告</h1>
        <p class="helper-text">查看当前已关联设备的最新睡眠日报摘要，不提供报告写入能力。</p>
      </div>
      <button class="button button-secondary" type="button" @click="返回患者列表">
        返回患者列表
      </button>
    </header>

    <section class="panel patient-report-patient-card" aria-label="患者身份">
      <div class="patient-profile-avatar" aria-hidden="true">{{ (患者.name || '未').slice(0, 1) }}</div>
      <div>
        <h2>{{ 患者.name || '未填写姓名' }}</h2>
        <p>{{ 患者.mobile || '暂无手机号' }}</p>
      </div>
      <span class="status-badge" :class="患者.deviceLinked ? 'status-enabled' : 'status-unknown'">
        {{ 患者.deviceLinked ? '当前已关联设备' : '历史未关联档案' }}
      </span>
    </section>

    <div class="patient-report-grid">
      <section class="panel patient-report-card" aria-label="最新睡眠报告">
        <p class="eyebrow">最新日报摘要</p>
        <template v-if="报告?.available && 报告.report">
          <div class="patient-report-score">
            <strong>{{ 报告.report.score }}</strong>
            <span>评分</span>
          </div>
          <dl class="drawer-detail-list">
            <div>
              <dt>报告日期</dt>
              <dd>{{ 报告.report.date }}</dd>
            </div>
            <div>
              <dt>数据来源</dt>
              <dd>外部日报只读契约</dd>
            </div>
          </dl>
          <p class="helper-text">当前页面衔接最新日报详情入口；日、周、月详细拆解由后续报告 Ticket 单独实现。</p>
        </template>
        <div v-else class="alert alert-warning" role="alert">
          {{
            !患者.deviceLinked
              ? '患者未关联设备，历史睡眠报告不可回溯；机构端不提供代解绑入口。'
              : 报告?.message || '暂无可用睡眠报告'
          }}
        </div>
      </section>

      <section class="panel patient-report-card" aria-label="档案与设备状态">
        <p class="eyebrow">档案与设备</p>
        <dl class="drawer-detail-list">
          <div>
            <dt>档案状态</dt>
            <dd>{{ 患者.isPlaceholder ? '空白占位' : 患者.deviceLinked ? '已绑定设备' : '历史解绑档案' }}</dd>
          </div>
          <div>
            <dt>关联设备</dt>
            <dd>
              <template v-if="患者.device">
                <span class="strong-cell">{{ 患者.device.name }}</span>
                <span class="table-subtext">{{ 患者.device.mac }}</span>
              </template>
              <span v-else>未关联设备</span>
            </dd>
          </div>
          <div>
            <dt>连接状态</dt>
            <dd>
              {{
                患者.deviceLinked
                  ? 患者.onlineStatus === 'online'
                    ? '在线'
                    : 患者.onlineStatus === 'offline'
                      ? '离线'
                      : '未知'
                  : '不可查询'
              }}
            </dd>
          </div>
          <div>
            <dt>绑定时间</dt>
            <dd>{{ 患者.boundAt ? 患者.boundAt.slice(0, 10) : '—' }}</dd>
          </div>
        </dl>
      </section>
    </div>
  </section>
</template>
