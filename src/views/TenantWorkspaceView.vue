<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import {
  ApiError,
  获取机构工作区,
  获取机构工作台概览,
  获取机构设备,
  获取机构患者详情,
} from '../api';
import { 当前用户 } from '../auth';
import PatientProfileDrawer from '../components/PatientProfileDrawer.vue';
import type {
  ExternalOnlineStatus,
  TenantDevice,
  TenantPatient,
  TenantWorkbenchOverviewResponse,
  TenantWorkspaceResponse,
} from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 概览 = ref<TenantWorkbenchOverviewResponse | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 趋势天数 = ref<3 | 7>(7);
const 设备清单弹窗 = ref(false);
const 设备清单 = ref<TenantDevice[]>([]);
const 设备清单加载 = ref(false);
const 设备清单错误 = ref('');
const 设备状态筛选 = ref<'all' | ExternalOnlineStatus>('all');
const 设备页码 = ref(1);
const 设备每页数量 = 10;
const 患者抽屉 = ref<TenantPatient | null>(null);
const 患者抽屉加载 = ref(false);
const 患者抽屉错误 = ref('');
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 设备在线状态不可用 = computed(() => 概览.value?.externalData.status === 'unavailable');
const 今日报告状态不可用 = computed(() => 概览.value?.reportData.status === 'unavailable');

const 当前趋势 = computed(() =>
  概览.value ? 概览.value.trend.slice(-趋势天数.value) : [],
);
const 趋势合计 = computed(() =>
  当前趋势.value.reduce((合计, 点) => 合计 + 点.count, 0),
);
const 趋势最大值 = computed(() =>
  Math.max(1, ...当前趋势.value.map((点) => 点.count)),
);
const 当前趋势无异常 = computed(
  () => 当前趋势.value.length > 0 && 当前趋势.value.every((点) => 点.count === 0),
);
const 筛选后设备 = computed(() =>
  设备状态筛选.value === 'all'
    ? 设备清单.value
    : 设备清单.value.filter((设备) => 设备.onlineStatus === 设备状态筛选.value),
);
const 设备总页数 = computed(() =>
  Math.max(1, Math.ceil(筛选后设备.value.length / 设备每页数量)),
);
const 当前页设备 = computed(() => {
  const 起始位置 = (设备页码.value - 1) * 设备每页数量;
  return 筛选后设备.value.slice(起始位置, 起始位置 + 设备每页数量);
});
const 患者抽屉可见 = computed(
  () => 患者抽屉加载.value || Boolean(患者抽屉.value) || Boolean(患者抽屉错误.value),
);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 在线状态文本(状态: ExternalOnlineStatus) {
  if (状态 === 'online') return '在线';
  if (状态 === 'offline') return '离线';
  return '未知';
}

function 在线状态样式(状态: ExternalOnlineStatus) {
  if (状态 === 'online') return 'status-enabled';
  if (状态 === 'offline') return 'status-disabled';
  return 'status-unknown';
}

function 显示发生时间(时间: string) {
  return 时间.replace('T', ' ').slice(0, 16);
}

function 趋势日期文本(日期: string) {
  const [, 月, 日] = 日期.split('-').map(Number);
  return `${月} 月 ${日} 日`;
}

function 趋势柱高(数量: number) {
  if (数量 <= 0) return '0%';
  return `${Math.max(14, Math.round((数量 / 趋势最大值.value) * 100))}%`;
}

async function 加载工作台() {
  正在加载.value = true;
  加载错误.value = '';
  概览.value = null;
  try {
    const [工作区数据, 概览数据] = await Promise.all([
      获取机构工作区(),
      获取机构工作台概览(),
    ]);
    工作区.value = 工作区数据;
    概览.value = 概览数据;
  } catch (错误) {
    工作区.value = null;
    加载错误.value =
      错误 instanceof ApiError
        ? `工作台加载失败：${错误.message}`
        : '工作台加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

async function 加载设备清单() {
  设备清单加载.value = true;
  设备清单错误.value = '';
  try {
    const 结果 = await 获取机构设备();
    设备清单.value = 结果.items;
  } catch (错误) {
    设备清单.value = [];
    设备清单错误.value = 错误文本(错误, '设备清单加载失败，请稍后重试');
  } finally {
    设备清单加载.value = false;
  }
}

async function 打开设备清单() {
  设备清单弹窗.value = true;
  设备状态筛选.value = 'all';
  设备页码.value = 1;
  await 加载设备清单();
}

function 关闭设备清单() {
  设备清单弹窗.value = false;
}

function 设备筛选变更() {
  设备页码.value = 1;
}

function 翻设备页(方向: -1 | 1) {
  const 下一页 = 设备页码.value + 方向;
  if (下一页 < 1 || 下一页 > 设备总页数.value) return;
  设备页码.value = 下一页;
}

async function 打开患者资料(患者编号: number) {
  患者抽屉.value = null;
  患者抽屉错误.value = '';
  患者抽屉加载.value = true;
  try {
    const 结果 = await 获取机构患者详情(患者编号);
    患者抽屉.value = 结果.item;
  } catch (错误) {
    患者抽屉错误.value = 错误文本(错误, '患者资料加载失败，请稍后重试');
  } finally {
    患者抽屉加载.value = false;
  }
}

function 关闭患者资料() {
  患者抽屉.value = null;
  患者抽屉错误.value = '';
  患者抽屉加载.value = false;
}

onMounted(加载工作台);
</script>

<template>
      <div v-if="正在加载" class="panel state-box workbench-state-panel" role="status" aria-live="polite">
        <span class="loading-indicator" aria-hidden="true"></span>
        <strong>正在加载机构工作区…</strong>
        <span class="helper-text">正在汇总本机构设备、日报与异常运行状态</span>
      </div>

      <div v-else-if="加载错误" class="panel state-box workbench-state-panel">
        <div class="empty-mark" aria-hidden="true">!</div>
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <p class="helper-text">未显示任何正常零值，请确认服务恢复后重试。</p>
        <AdminButton class="button button-primary" type="button" @click="加载工作台">重新加载</AdminButton>
      </div>

      <section v-else-if="工作区 && 概览" class="page-section workbench-page">
        <header class="page-heading workbench-heading">
          <div>
            <p class="eyebrow">机构专属空间</p>
            <div class="workbench-title-line">
              <h1>{{ 是机构管理员 ? '机构管理端' : '机构只读工作区' }}</h1>
              <span class="monitoring-date">监测日期：{{ 概览.monitoringDate }}</span>
            </div>
            <p class="helper-text">
              {{
                是机构管理员
                  ? `当前已进入 ${工作区.tenant.fullName} 的机构工作台，可查看本机构运行概况。`
                  : `当前以只读账号身份访问 ${工作区.tenant.fullName} 的机构工作台。`
              }}
            </p>
          </div>
        </header>

        <div
          v-if="概览.externalData.status === 'unavailable' || 概览.reportData.status === 'unavailable'"
          class="workbench-degraded-alerts"
        >
          <div
            v-if="概览.externalData.status === 'unavailable'"
            class="alert alert-warning"
            role="alert"
          >
            {{ 概览.externalData.message || '外部设备数据暂时不可用，在线状态暂显示为未知' }}
          </div>
          <div
            v-if="概览.reportData.status === 'unavailable'"
            class="alert alert-warning"
            role="alert"
          >
            {{ 概览.reportData.message || '今日睡眠报告暂不可用' }}
          </div>
        </div>

        <section class="workbench-kpis" aria-label="工作台指标">
          <button class="panel workbench-kpi workbench-kpi-action" type="button" @click="打开设备清单">
            <span class="workbench-kpi-topline">
              <span class="workbench-kpi-label">设备总数</span>
              <span class="workbench-kpi-arrow" aria-hidden="true">查看</span>
            </span>
            <span class="workbench-kpi-value">{{ 概览.summary.deviceTotal }}<small>台</small></span>
            <span class="workbench-kpi-hint">查看本机构完整设备清单</span>
          </button>
          <button class="panel workbench-kpi workbench-kpi-action" type="button" @click="打开设备清单">
            <span class="workbench-kpi-topline">
              <span class="workbench-kpi-label">在线设备</span>
              <span class="workbench-kpi-arrow" aria-hidden="true">查看</span>
            </span>
            <span class="workbench-kpi-value">
              <template v-if="设备在线状态不可用">--</template>
              <template v-else>{{ 概览.summary.onlineDevices }}<small>台</small></template>
            </span>
            <span class="workbench-kpi-hint">
              {{ 设备在线状态不可用 ? '外部设备数据不可用，暂不显示零值' : '在线状态来自外部设备绑定契约' }}
            </span>
          </button>
          <RouterLink class="panel workbench-kpi workbench-kpi-link" to="/tenant/patients?reportOnly=1">
            <span class="workbench-kpi-topline">
              <span class="workbench-kpi-label">今日睡眠报告</span>
              <span class="workbench-kpi-arrow" aria-hidden="true">前往</span>
            </span>
            <span class="workbench-kpi-value">
              <template v-if="今日报告状态不可用">--</template>
              <template v-else>{{ 概览.summary.todaySleepReports }}<small>份</small></template>
            </span>
            <span class="workbench-kpi-hint">
              {{ 今日报告状态不可用 ? '外部日报不可用，请查看顶部告警' : '进入患者档案查看本机构患者' }}
            </span>
          </RouterLink>
          <RouterLink
            class="panel workbench-kpi workbench-kpi-link"
            :class="{ 'workbench-kpi-alert': 概览.summary.unreadAbnormalEvents > 0 }"
            to="/tenant/abnormal-events?tab=unread"
          >
            <span class="workbench-kpi-topline">
              <span class="workbench-kpi-label">待查阅异常</span>
              <span class="workbench-kpi-arrow" aria-hidden="true">处理</span>
            </span>
            <span class="workbench-kpi-value">{{ 概览.summary.unreadAbnormalEvents }}<small>条</small></span>
            <span class="workbench-kpi-hint">进入异常事件列表并定位未读事件</span>
          </RouterLink>
        </section>

        <div class="workbench-grid">
          <section class="panel workbench-panel workbench-unread-panel" aria-label="最新未读异常">
            <header class="workbench-panel-heading">
              <div>
                <h2>最新未读异常</h2>
                <p class="helper-text">按发生时间展示最新 5 条未读异常</p>
              </div>
            </header>
            <div v-if="!概览.latestUnreadEvents.length" class="state-box">暂无未读异常</div>
            <div v-else class="table-wrap">
              <table class="data-table workbench-event-table" aria-label="最新未读异常列表">
                <thead>
                  <tr>
                    <th scope="col">发生时间</th>
                    <th scope="col">异常类型</th>
                    <th scope="col">患者</th>
                    <th scope="col">设备编号</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="事件 in 概览.latestUnreadEvents" :key="事件.id">
                    <td>{{ 显示发生时间(事件.occurTime) }}</td>
                    <td>
                      <span class="strong-cell">{{ 事件.ruleName }}</span>
                      <span class="table-subtext">{{ 事件.ruleCode }}</span>
                    </td>
                    <td>
                      <button
                        v-if="事件.patientId !== null"
                        class="text-button workbench-patient-link"
                        type="button"
                        @click="打开患者资料(事件.patientId)"
                      >
                        {{ 事件.patientName }}
                      </button>
                      <span v-else>{{ 事件.patientName }}</span>
                    </td>
                    <td>{{ 事件.deviceMac || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel workbench-panel workbench-device-panel" aria-label="设备在线状态">
            <header class="workbench-panel-heading">
              <div>
                <h2>设备在线状态</h2>
                <p class="helper-text">按最后在线时间展示最新 5 台设备</p>
              </div>
              <button class="text-button" type="button" @click="打开设备清单">查看全部设备</button>
            </header>
            <div v-if="!概览.latestDevices.length" class="state-box">暂无设备</div>
            <div v-else class="table-wrap">
              <table class="data-table workbench-device-table" aria-label="设备在线状态列表">
                <thead>
                  <tr>
                    <th scope="col">设备名称</th>
                    <th scope="col">设备编号</th>
                    <th scope="col">连接状态</th>
                    <th scope="col">最后在线</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="设备 in 概览.latestDevices" :key="设备.id">
                    <td>{{ 设备.name }}</td>
                    <td>{{ 设备.mac }}</td>
                    <td>
                      <span class="status-badge" :class="在线状态样式(设备.onlineStatus)">
                        {{ 在线状态文本(设备.onlineStatus) }}
                      </span>
                    </td>
                    <td>{{ 设备.lastOnlineTime || '—' }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>
        </div>

        <section class="panel workbench-panel workbench-trend-panel" aria-label="异常趋势">
          <header class="workbench-panel-heading">
            <div>
              <h2>异常趋势</h2>
              <p class="helper-text">
                {{ 趋势天数 === 7 ? '近 7 日' : '近 3 日' }}共 {{ 趋势合计 }} 条异常事件
              </p>
            </div>
            <div class="workbench-range-switch" role="group" aria-label="趋势时间范围">
              <AdminButton
                class="button button-secondary"
                type="button"
                :aria-pressed="趋势天数 === 3"
                @click="趋势天数 = 3"
              >
                近 3 日
              </AdminButton>
              <AdminButton
                class="button button-secondary"
                type="button"
                :aria-pressed="趋势天数 === 7"
                @click="趋势天数 = 7"
              >
                近 7 日
              </AdminButton>
            </div>
          </header>
          <p v-if="当前趋势无异常" class="helper-text workbench-trend-empty">
            {{ 趋势天数 === 7 ? '近 7 日暂无异常' : '近 3 日暂无异常' }}
          </p>
          <ol class="workbench-trend-bars" aria-label="异常趋势柱状图">
            <li
              v-for="点 in 当前趋势"
              :key="点.date"
              class="workbench-trend-bar"
              :aria-label="`${趋势日期文本(点.date)}：${点.count} 条`"
            >
              <span class="workbench-trend-value">{{ 点.count }}</span>
              <span class="workbench-trend-track" aria-hidden="true">
                <span class="workbench-trend-column" :style="{ height: 趋势柱高(点.count) }"></span>
              </span>
              <span class="workbench-trend-date">{{ 趋势日期文本(点.date) }}</span>
            </li>
          </ol>
        </section>

        <section class="panel tenant-welcome" aria-label="机构工作区概览">
          <div>
            <p class="eyebrow">所属机构</p>
            <h2>{{ 工作区.tenant.fullName }}</h2>
            <p class="helper-text">
              工作区品牌按机构简称展示，机构数据仅在当前登录账号所属机构范围内访问{{
                是机构管理员 ? '，普通账号只能只读查看。' : '，当前账号不具备任何写入权限。'
              }}
            </p>
          </div>
          <dl class="tenant-summary">
            <div>
              <dt>机构简称</dt>
              <dd>{{ 工作区.tenant.shortName }}</dd>
            </div>
            <div>
              <dt>联系人</dt>
              <dd>{{ 工作区.tenant.contactName }}</dd>
            </div>
            <div>
              <dt>机构状态</dt>
              <dd>{{ 工作区.tenant.status === 'enabled' ? '启用' : '停用' }}</dd>
            </div>
          </dl>
        </section>
      </section>

    <AdminOverlay v-if="设备清单弹窗" title="设备清单" wide class="workbench-dialog-layer" @close="关闭设备清单">
      <section
        class="dialog-card workbench-device-dialog"
      >
        <header class="workbench-dialog-heading">
          <div>
            <p class="eyebrow">本机构设备</p>
            <h2>设备清单</h2>
          </div>
          <button
            class="text-button"
            type="button"
            aria-label="关闭设备清单"
            @click="关闭设备清单"
          >
            关闭
          </button>
        </header>

        <div class="workbench-device-toolbar">
          <label for="workbench-device-status">连接状态</label>
          <AdminSelect
            id="workbench-device-status"
            v-model="设备状态筛选"
            @change="设备筛选变更"
          >
            <AdminOption value="all" label="全部" />
            <AdminOption value="online" label="在线" />
            <AdminOption value="offline" label="离线" />
            <AdminOption value="unknown" label="未知" />
          </AdminSelect>
          <span>共 {{ 设备清单.length }} 台设备，固定每页 10 条</span>
        </div>

        <div v-if="设备清单加载" class="state-box">正在加载设备清单…</div>
        <div v-else-if="设备清单错误" class="state-box">
          <div class="alert alert-error" role="alert">{{ 设备清单错误 }}</div>
          <AdminButton class="button" type="button" @click="加载设备清单">重新加载设备清单</AdminButton>
        </div>
        <template v-else>
          <div class="table-wrap">
            <table class="data-table workbench-dialog-table" aria-label="工作台设备清单">
              <thead>
                <tr>
                  <th scope="col">设备名称</th>
                  <th scope="col">设备编号</th>
                  <th scope="col">型号</th>
                  <th scope="col">连接状态</th>
                  <th scope="col">当前患者</th>
                  <th scope="col">最后在线</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="设备 in 当前页设备" :key="设备.id">
                  <td>{{ 设备.name }}</td>
                  <td>{{ 设备.mac }}</td>
                  <td>{{ 设备.model }}</td>
                  <td>
                    <span class="status-badge" :class="在线状态样式(设备.onlineStatus)">
                      {{ 在线状态文本(设备.onlineStatus) }}
                    </span>
                  </td>
                  <td>{{ 设备.patient && !设备.patient.isPlaceholder ? 设备.patient.name : '未绑定' }}</td>
                  <td>{{ 设备.lastOnlineTime || '—' }}</td>
                </tr>
                <tr v-if="!当前页设备.length">
                  <td colspan="6" class="empty-cell">暂无符合条件的设备</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="workbench-device-pagination" aria-label="设备清单分页">
            <span>第 {{ 设备页码 }} / {{ 设备总页数 }} 页</span>
            <AdminButton
              class="button button-secondary"
              type="button"
              :disabled="设备页码 <= 1"
              @click="翻设备页(-1)"
            >
              上一页
            </AdminButton>
            <AdminButton
              class="button button-secondary"
              type="button"
              :disabled="设备页码 >= 设备总页数"
              @click="翻设备页(1)"
            >
              下一页
            </AdminButton>
          </div>
        </template>
      </section>
    </AdminOverlay>
    <PatientProfileDrawer
      v-if="患者抽屉可见"
      :patient="患者抽屉"
      :loading="患者抽屉加载"
      :error="患者抽屉错误"
      @close="关闭患者资料"
    />
</template>
