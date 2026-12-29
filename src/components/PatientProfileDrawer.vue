<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { RouteLocationRaw } from 'vue-router';
import type { TenantPatient } from '../types';

const props = defineProps<{
  patient: TenantPatient | null;
  loading: boolean;
  error: string;
  canEdit?: boolean;
  reportTo?: RouteLocationRaw;
}>();

const emit = defineEmits<{
  close: [];
  edit: [];
}>();

const 抽屉容器 = ref<HTMLElement | null>(null);
let 打开前焦点: HTMLElement | null = null;

function 关闭() {
  emit('close');
}

function 处理键盘(事件: KeyboardEvent) {
  if (事件.key === 'Escape') {
    事件.preventDefault();
    关闭();
  }
}

function 锁定页面滚动() {
  document.body.style.overflow = 'hidden';
}

function 恢复页面滚动() {
  document.body.style.overflow = '';
}

onMounted(async () => {
  打开前焦点 = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  锁定页面滚动();
  document.addEventListener('keydown', 处理键盘);
  await nextTick();
  抽屉容器.value?.focus();
});

watch(
  () => props.patient?.id,
  async () => {
    await nextTick();
    抽屉容器.value?.focus();
  },
);

onBeforeUnmount(() => {
  document.removeEventListener('keydown', 处理键盘);
  恢复页面滚动();
  打开前焦点?.focus();
});
</script>

<template>
  <div class="drawer-backdrop workbench-patient-layer" @click.self="关闭">
    <aside
      ref="抽屉容器"
      class="drawer-panel patient-profile-drawer"
      role="dialog"
      aria-modal="true"
      aria-label="患者资料"
      tabindex="-1"
    >
      <header class="drawer-header">
        <div>
          <p class="eyebrow">历史档案查阅</p>
          <h2>患者资料</h2>
        </div>
        <button
          class="text-button"
          type="button"
          aria-label="关闭患者资料"
          @click="关闭"
        >
          关闭
        </button>
      </header>

      <div class="drawer-body">
        <div v-if="loading" class="state-box patient-drawer-state" role="status">
          <span class="loading-indicator" aria-hidden="true"></span>
          正在加载患者资料…
        </div>
        <div v-else-if="error" class="alert alert-error" role="alert">{{ error }}</div>
        <template v-else-if="patient">
          <section class="patient-profile-identity" aria-label="患者身份">
            <div class="patient-profile-avatar" aria-hidden="true">
              {{ (patient.name || '未').slice(0, 1) }}
            </div>
            <div>
              <h3>{{ patient.name || '未填写姓名' }}</h3>
              <p>{{ patient.mobile || '暂无手机号' }}</p>
            </div>
            <span class="status-badge" :class="patient.deviceLinked ? 'status-enabled' : 'status-unknown'">
              {{ patient.deviceLinked ? '当前已关联' : '历史未关联' }}
            </span>
          </section>

          <dl class="drawer-detail-list">
            <div>
              <dt>档案状态</dt>
              <dd>
                {{
                  patient.isPlaceholder
                    ? '空白占位'
                    : patient.deviceLinked
                      ? '已绑定设备'
                      : '历史解绑档案'
                }}
              </dd>
            </div>
            <div>
              <dt>关联设备</dt>
              <dd>
                <template v-if="patient.device">
                  <span class="strong-cell">{{ patient.device.name }}</span>
                  <span class="table-subtext">{{ patient.device.mac }}</span>
                </template>
                <span v-else>未关联设备</span>
              </dd>
            </div>
            <div>
              <dt>设备状态</dt>
              <dd>
                {{
                  patient.deviceLinked
                    ? patient.onlineStatus === 'online'
                      ? '在线'
                      : patient.onlineStatus === 'offline'
                        ? '离线'
                        : '未知'
                    : '不可查询'
                }}
              </dd>
            </div>
            <div>
              <dt>绑定时间</dt>
              <dd>{{ patient.boundAt ? patient.boundAt.slice(0, 10) : '—' }}</dd>
            </div>
            <div>
              <dt>患者备注</dt>
              <dd class="patient-profile-remark">{{ patient.remark || '—' }}</dd>
            </div>
          </dl>

          <section
            v-if="patient.presetTags.length || patient.customTags.length"
            class="drawer-section"
            aria-label="患者标签"
          >
            <h3>患者标签</h3>
            <div class="patient-tag-list">
              <span
                v-for="标签 in patient.presetTags"
                :key="`preset-${标签.id}`"
                class="tag-color-badge"
                :class="`tag-color-${标签.color}`"
              >
                {{ 标签.name }}
              </span>
              <span
                v-for="名称 in patient.customTags"
                :key="`custom-${名称}`"
                class="patient-custom-tag-chip"
              >
                {{ 名称 }}
              </span>
            </div>
          </section>

          <section class="drawer-section patient-report-entry" aria-label="报告入口">
            <div>
              <p class="eyebrow">睡眠报告</p>
              <h3>最新日报</h3>
            </div>
            <template v-if="patient.reportAvailable && patient.latestReport">
              <p class="patient-report-summary">
                <strong>{{ patient.latestReport.score }}</strong>
                <span>{{ patient.latestReport.date }}</span>
              </p>
              <RouterLink
                v-if="reportTo"
                class="button button-primary"
                :to="reportTo"
              >
                查看报告详情
              </RouterLink>
            </template>
            <div v-else class="alert alert-warning">
              {{
                !patient.deviceLinked
                  ? '患者未关联设备，历史睡眠报告不可回溯；机构端不提供代解绑入口。'
                  : patient.reportMessage || '暂无可用睡眠报告'
              }}
            </div>
          </section>

          <div v-if="canEdit" class="drawer-actions patient-archive-actions">
            <button class="button button-primary" type="button" @click="emit('edit')">
              编辑档案
            </button>
          </div>
        </template>
      </div>
    </aside>
  </div>
</template>
