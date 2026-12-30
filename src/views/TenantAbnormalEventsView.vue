<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminDate from '../components/AdminDate.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref, shallowRef } from 'vue';
import { useRoute } from 'vue-router';
import {
  ApiError,
  全部标记机构异常事件已读,
  批量标记机构异常事件已读,
  更新机构异常事件备注,
  标记机构异常事件已读,
  获取机构异常事件列表,
  获取机构异常事件详情,
  获取机构患者详情,
  获取机构工作区,
} from '../api';
import { 当前用户 } from '../auth';
import type {
  AbnormalEventItem,
  AbnormalEventRuleOption,
  AbnormalEventSort,
  AbnormalEventStatusFilter,
  AbnormalEventSummary,
  TenantPatient,
  TenantWorkspaceResponse,
} from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 事件列表 = ref<AbnormalEventItem[]>([]);
const 规则选项 = ref<AbnormalEventRuleOption[]>([]);
const 汇总 = ref<AbnormalEventSummary>({ total: 0, unread: 0, read: 0 });
const 分页 = ref({ page: 1, pageSize: 10, total: 0, totalPages: 1 });
const 路由 = useRoute();
const 当前Tab = ref<AbnormalEventStatusFilter>(
  路由.query.tab === 'read' ? 'read' : 'unread',
);
const Tab名称 = { unread: '未读', read: '已读' };
const Tab切换 = shallowRef<{ 目标: AbnormalEventStatusFilter; 阶段: '加载中' | '失败' } | null>(null);
let 列表请求序号 = 0;
const 关键词 = ref('');
const 规则编号 = ref('');
const 开始日期 = ref('');
const 结束日期 = ref('');
const 排序 = ref<AbnormalEventSort>('latest');
const 每页数量 = ref(10);
const 选中编号 = ref<number[]>([]);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 无权限 = ref(false);
const 操作错误 = ref('');
const 操作提示 = ref('');
const 事件详情 = ref<AbnormalEventItem | null>(null);
const 备注输入 = ref('');
const 正在保存备注 = ref(false);
const 正在标读 = ref(false);
const 全部确认 = ref(false);
const 正在全部标读 = ref(false);
const 患者抽屉 = ref<TenantPatient | null>(null);
const 患者快照 = ref<AbnormalEventItem | null>(null);
const 患者抽屉加载 = ref(false);
const 患者抽屉错误 = ref('');
const 患者抽屉提示 = ref('');
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 页码文本 = computed(() => `第 ${分页.value.page} / ${分页.value.totalPages} 页`);
const 当前页全部选中 = computed(
  () =>
    事件列表.value.length > 0 &&
    事件列表.value.every((事件) => 选中编号.value.includes(事件.id)),
);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

function 异常规则名称(规则编号: string, 规则名称: string) {
  const 名称 = 规则名称?.trim();
  return 名称 || '未识别异常类型';
}

function 显示时间(时间: string | null) {
  if (!时间) return '—';
  return 时间.slice(0, 16).replace('T', ' ');
}

function 应用列表结果(结果: Awaited<ReturnType<typeof 获取机构异常事件列表>>) {
  事件列表.value = 结果.items;
  规则选项.value = 结果.ruleOptions;
  汇总.value = 结果.summary;
  分页.value = {
    page: 结果.page,
    pageSize: 结果.pageSize,
    total: 结果.total,
    totalPages: 结果.totalPages,
  };
  选中编号.value = [];
}

function 当前筛选(状态 = 当前Tab.value, 页码 = 分页.value.page) {
  return {
    status: 状态,
    keyword: 关键词.value.trim(),
    ruleCode: 规则编号.value,
    startDate: 开始日期.value,
    endDate: 结束日期.value,
    sort: 排序.value,
    page: 页码,
    pageSize: 每页数量.value,
  };
}

async function 读取列表(页码?: number) {
  const 请求序号 = ++列表请求序号;
  try {
    const 结果 = await 获取机构异常事件列表(当前筛选(当前Tab.value, 页码));
    if (请求序号 === 列表请求序号) 应用列表结果(结果);
  } catch (错误) {
    if (请求序号 === 列表请求序号) throw 错误;
  }
}

async function 加载页面() {
  正在加载.value = true;
  加载错误.value = '';
  无权限.value = false;
  try {
    const [工作区数据, 列表结果] = await Promise.all([
      获取机构工作区(),
      获取机构异常事件列表(当前筛选()),
    ]);
    工作区.value = 工作区数据;
    应用列表结果(列表结果);
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 403) {
      无权限.value = true;
    } else {
      加载错误.value = 错误文本(错误, '异常事件页面加载失败，请稍后重试');
    }
  } finally {
    正在加载.value = false;
  }
}

async function 执行列表查询(动作: () => Promise<void>, 默认错误: string) {
  if (Tab切换.value?.阶段 === '加载中') Tab切换.value = null;
  操作错误.value = '';
  try {
    await 动作();
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 403) {
      无权限.value = true;
    } else {
      操作错误.value = 错误文本(错误, 默认错误);
    }
  }
}

async function 切换Tab(Tab: AbnormalEventStatusFilter) {
  if (当前Tab.value === Tab) {
    if (Tab切换.value?.阶段 === '加载中') Tab切换.value = null;
    return;
  }
  if (Tab切换.value?.阶段 === '加载中') return;

  const 请求 = { 目标: Tab, 阶段: '加载中' } as const;
  Tab切换.value = 请求;
  ++列表请求序号;
  操作提示.value = '';
  操作错误.value = '';
  try {
    const 结果 = await 获取机构异常事件列表(当前筛选(Tab, 1));
    if (Tab切换.value !== 请求) return;
    ++列表请求序号;
    当前Tab.value = Tab;
    应用列表结果(结果);
    Tab切换.value = null;
  } catch (错误) {
    if (Tab切换.value !== 请求) return;
    if (错误 instanceof ApiError && 错误.status === 403) {
      Tab切换.value = null;
      无权限.value = true;
    } else {
      Tab切换.value = { 目标: Tab, 阶段: '失败' };
    }
  }
}

function 重试切换() {
  if (Tab切换.value?.阶段 === '失败') return 切换Tab(Tab切换.value.目标);
}

async function 查询事件() {
  操作提示.value = '';
  await 执行列表查询(() => 读取列表(1), '异常事件查询失败，请稍后重试');
}

async function 重置筛选() {
  关键词.value = '';
  规则编号.value = '';
  开始日期.value = '';
  结束日期.value = '';
  排序.value = 'latest';
  每页数量.value = 10;
  操作提示.value = '';
  await 执行列表查询(() => 读取列表(1), '重置筛选失败，请稍后重试');
}

async function 翻页(方向: -1 | 1) {
  const 目标页码 = 分页.value.page + 方向;
  if (目标页码 < 1 || 目标页码 > 分页.value.totalPages) return;
  await 执行列表查询(() => 读取列表(目标页码), '异常事件翻页失败，请稍后重试');
}

function 全选当前页() {
  if (当前页全部选中.value) {
    选中编号.value = [];
    return;
  }
  选中编号.value = 事件列表.value.map((事件) => 事件.id);
}

function 切换勾选(编号: number) {
  if (选中编号.value.includes(编号)) {
    选中编号.value = 选中编号.value.filter((项) => 项 !== 编号);
    return;
  }
  选中编号.value = [...选中编号.value, 编号];
}

async function 打开事件详情(事件: AbnormalEventItem) {
  操作错误.value = '';
  try {
    const 结果 = await 获取机构异常事件详情(事件.id);
    事件详情.value = 结果.item;
    备注输入.value = 结果.item.remark;
  } catch (错误) {
    操作错误.value = 错误文本(错误, '异常事件详情加载失败，请稍后重试');
  }
}

function 关闭事件详情() {
  事件详情.value = null;
  备注输入.value = '';
}

async function 加载患者资料(患者编号: number | null, 快照: AbnormalEventItem | null) {
  患者快照.value = 快照;
  患者抽屉.value = null;
  患者抽屉错误.value = '';
  患者抽屉提示.value = '';
  if (患者编号 === null) {
    患者抽屉提示.value = '患者档案已删除，仅保留历史事件快照';
    return;
  }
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

function 打开患者抽屉(患者编号: number | null, 快照: AbnormalEventItem | null = null) {
  void 加载患者资料(患者编号, 快照 ?? 事件详情.value);
}

function 重新加载患者资料() {
  const 编号 = 患者快照.value?.patientId ?? null;
  void 加载患者资料(编号, 患者快照.value);
}

function 关闭患者抽屉() {
  患者抽屉.value = null;
  患者快照.value = null;
  患者抽屉错误.value = '';
  患者抽屉提示.value = '';
}

async function 标为已读(事件: AbnormalEventItem) {
  if (!是机构管理员.value || 事件.isRead || 正在标读.value) return;
  正在标读.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 标记机构异常事件已读(事件.id);
    if (事件详情.value?.id === 事件.id && 结果.item) {
      事件详情.value = 结果.item;
      备注输入.value = 结果.item.remark;
    }
    操作提示.value = `事件 ${事件.ruleCode} 已标为已读`;
    await 读取列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '异常事件标读失败，请稍后重试');
  } finally {
    正在标读.value = false;
  }
}

async function 批量标为已读() {
  if (!是机构管理员.value || !选中编号.value.length) return;
  正在标读.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 批量标记机构异常事件已读([...选中编号.value]);
    操作提示.value = `已标为已读 ${结果.markedCount} 条异常事件`;
    await 读取列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '批量标读失败，请稍后重试');
  } finally {
    正在标读.value = false;
  }
}

async function 确认全部标为已读() {
  if (!是机构管理员.value || 正在全部标读.value) return;
  正在全部标读.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 全部标记机构异常事件已读();
    全部确认.value = false;
    操作提示.value = `已全部标为已读，共 ${结果.markedCount} 条`;
    await 读取列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '全部标读失败，请稍后重试');
  } finally {
    正在全部标读.value = false;
  }
}

async function 保存备注() {
  if (!是机构管理员.value || !事件详情.value || 正在保存备注.value) return;
  正在保存备注.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 更新机构异常事件备注(事件详情.value.id, 备注输入.value.trim());
    事件详情.value = 结果.item;
    备注输入.value = 结果.item.remark;
    操作提示.value = '事件备注已保存';
    await 读取列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '事件备注保存失败，请稍后重试');
  } finally {
    正在保存备注.value = false;
  }
}

onMounted(加载页面);
</script>

<template>
      <div v-if="正在加载" class="panel state-box">正在加载异常事件…</div>

      <div v-else-if="无权限" class="panel state-box">
        <div class="alert alert-error" role="alert">没有访问异常事件的权限</div>
      </div>

      <div v-else-if="加载错误" class="panel state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button" type="button" @click="加载页面">重新加载</AdminButton>
      </div>

      <section v-else class="page-section tenant-governance-page event-governance-page">
        <header class="page-heading governance-page-heading">
          <div>
            <p class="eyebrow">异常查阅与留痕</p>
            <h1>异常事件</h1>
            <p class="helper-text">
              异常事件由内部定时规则任务生成，不使用 Kafka 生成当前 5101～5114 事件。{{
                是机构管理员
                  ? '管理员可标读并维护事件备注，普通账号仅可查看。'
                  : '当前账号仅可查看本机构异常事件与详情。'
              }}
            </p>
          </div>
          <span class="read-only-chip">{{ 是机构管理员 ? '可标读与备注' : '只读查看' }}</span>
        </header>

        <div class="patient-notice-stack" aria-live="polite">
          <div v-if="操作提示" class="alert alert-success patient-notice" role="status">
            {{ 操作提示 }}
          </div>
          <div v-if="操作错误" class="alert alert-error patient-notice" role="alert">
            {{ 操作错误 }}
          </div>
          <div v-if="Tab切换?.阶段 === '失败'" class="patient-operation-error">
            <div class="alert alert-error patient-notice" role="alert">
              「{{ Tab名称[Tab切换.目标] }}」加载失败，目前仍显示「{{ Tab名称[当前Tab] }}」。
            </div>
            <AdminButton class="button button-secondary" type="button" @click="重试切换">
              重试切换
            </AdminButton>
          </div>
        </div>

        <section class="panel governance-panel event-governance-panel">
          <section class="governance-summary" aria-label="异常事件概览">
            <article class="governance-summary-card governance-summary-primary">
              <span>待处理</span>
              <strong>未读 {{ 汇总.unread }}</strong>
              <small>当前机构全部未读事件</small>
            </article>
            <article class="governance-summary-card">
              <span>已完成</span>
              <strong>已读 {{ 汇总.read }}</strong>
              <small>已留下阅读人记录</small>
            </article>
            <article class="governance-summary-card">
              <span>筛选结果</span>
              <strong>结果 {{ 分页.total }}</strong>
              <small>共 {{ 分页.total }} 条结果</small>
            </article>
          </section>

          <header class="governance-panel-heading">
            <div>
              <p class="eyebrow">事件队列</p>
              <h2>查阅与留痕</h2>
              <p class="helper-text">按状态、类型和日期筛选事件；超长内容与未识别规则均以安全文本展示。</p>
            </div>
            <div class="filter-tabs" role="tablist" aria-label="异常事件状态">
              <button
                type="button"
                role="tab"
                :aria-selected="当前Tab === 'unread'"
                :class="{ active: 当前Tab === 'unread' }"
                @click="切换Tab('unread')"
              >
                未读事件 {{ 汇总.unread }}
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="当前Tab === 'read'"
                :class="{ active: 当前Tab === 'read' }"
                @click="切换Tab('read')"
              >
                已读事件 {{ 汇总.read }}
              </button>
            </div>
          </header>

          <div class="patient-filters abnormal-event-filters" aria-label="异常事件筛选">
            <div class="patient-filter-field">
              <label for="abnormal-event-keyword">关键词</label>
              <AdminInput id="abnormal-event-keyword" v-model="关键词" type="search" placeholder="患者、设备、规则或描述" />
            </div>
            <div class="patient-filter-field">
              <label for="abnormal-event-rule">异常类型</label>
              <AdminSelect id="abnormal-event-rule" v-model="规则编号">
                <AdminOption value="" label="全部 14 类异常" />
                <AdminOption v-for="规则 in 规则选项" :key="规则.code" :value="规则.code" :label="`${规则.code} · ${规则.eventCode} · ${规则.name}`" />
              </AdminSelect>
            </div>
            <div class="patient-filter-field">
              <label for="abnormal-event-start">开始日期</label>
              <AdminDate id="abnormal-event-start" v-model="开始日期" type="date" />
            </div>
            <div class="patient-filter-field">
              <label for="abnormal-event-end">结束日期</label>
              <AdminDate id="abnormal-event-end" v-model="结束日期" type="date" />
            </div>
            <div class="patient-filter-field">
              <label for="abnormal-event-sort">排序</label>
              <AdminSelect id="abnormal-event-sort" v-model="排序">
                <AdminOption value="latest" label="最新优先" />
                <AdminOption value="earliest" label="最早优先" />
              </AdminSelect>
            </div>
            <div class="patient-filter-field">
              <label for="abnormal-event-page-size">每页数量</label>
              <AdminSelect id="abnormal-event-page-size" v-model.number="每页数量">
                <AdminOption :value="5" label="5" />
                <AdminOption :value="10" label="10" />
                <AdminOption :value="20" label="20" />
              </AdminSelect>
            </div>
            <div class="patient-filter-actions">
              <AdminButton class="button button-primary" type="button" @click="查询事件">查询</AdminButton>
              <AdminButton class="button button-secondary" type="button" @click="重置筛选">重置筛选</AdminButton>
            </div>
          </div>

          <div v-if="是机构管理员" class="abnormal-event-actions governance-action-bar">
            <div class="governance-action-copy">
              <strong>批量处理</strong>
              <span class="helper-text">已选择 {{ 选中编号.length }} 条</span>
            </div>
            <div class="governance-action-buttons">
              <AdminButton
                class="button button-secondary"
                type="button"
                :disabled="!选中编号.length || 正在标读"
                @click="批量标为已读"
              >
                批量标为已读
              </AdminButton>
              <AdminButton
                class="button button-primary"
                type="button"
                :disabled="正在全部标读 || 汇总.unread === 0"
                @click="全部确认 = true"
              >
                全部标为已读
              </AdminButton>
            </div>
          </div>

          <div class="table-wrap event-governance-table-wrap">
            <table class="data-table abnormal-event-table event-governance-table" aria-label="异常事件列表">
              <thead>
                <tr>
                  <th v-if="是机构管理员" scope="col" class="abnormal-event-checkbox-cell event-col-select">
                    <input
                      type="checkbox"
                      :checked="当前页全部选中"
                      aria-label="全选当前页"
                      @change="全选当前页"
                    />
                  </th>
                  <th scope="col" class="event-col-rule">状态与异常规则</th>
                  <th scope="col" class="event-col-patient">患者</th>
                  <th scope="col" class="event-col-device">设备</th>
                  <th scope="col" class="event-col-time">时间</th>
                  <th scope="col" class="event-col-reader">阅读人</th>
                  <th scope="col" class="event-col-remark">事件备注</th>
                  <th scope="col" class="event-col-actions">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="事件 in 事件列表" :key="事件.id">
                  <td v-if="是机构管理员" class="abnormal-event-checkbox-cell event-col-select">
                    <input
                      type="checkbox"
                      :checked="选中编号.includes(事件.id)"
                      :aria-label="`选择事件 ${事件.id}`"
                      @change="切换勾选(事件.id)"
                    />
                  </td>
                  <td class="event-col-rule event-rule-cell">
                    <span
                      class="status-badge"
                      :class="事件.isRead ? 'status-enabled' : 'status-disabled'"
                    >
                      {{ 事件.isRead ? '已读' : '未读' }}
                    </span>
                    <span class="strong-cell">{{ 事件.ruleCode }}</span>
                    <span class="table-subtext">{{ 事件.eventCode }} · <span class="event-rule-name">{{ 异常规则名称(事件.ruleCode, 事件.ruleName) }}</span></span>
                  </td>
                  <td class="event-col-patient event-patient-cell">
                    <button
                      class="event-patient-button"
                      type="button"
                      :title="事件.patientName"
                      @click="打开患者抽屉(事件.patientId, 事件)"
                    >
                      {{ 事件.patientName }}
                    </button>
                    <span class="table-subtext">{{ 事件.patientMobile || '—' }}</span>
                  </td>
                  <td class="event-col-device">
                    <span class="event-mono">{{ 事件.deviceMac || '—' }}</span>
                    <span class="table-subtext">{{ 事件.deviceName || '未知设备' }}</span>
                  </td>
                  <td class="event-col-time">
                    <span class="strong-cell">{{ 显示时间(事件.occurTime) }}</span>
                    <span class="table-subtext">评估 {{ 事件.evalDate }}</span>
                  </td>
                  <td class="event-col-reader">{{ 事件.readByName || '—' }}</td>
                  <td class="event-col-remark">
                    <span class="abnormal-event-remark-preview" :title="事件.remark || '—'">
                      {{ 事件.remark || '—' }}
                    </span>
                  </td>
                  <td class="event-col-actions abnormal-event-row-actions">
                    <button class="text-button" type="button" @click="打开事件详情(事件)">
                      查看详情
                    </button>
                    <button
                      v-if="是机构管理员 && !事件.isRead"
                      class="text-button"
                      type="button"
                      :disabled="正在标读"
                      @click="标为已读(事件)"
                    >
                      标为已读
                    </button>
                  </td>
                </tr>
                <tr v-if="!事件列表.length">
                  <td :colspan="是机构管理员 ? 8 : 7" class="empty-cell">
                    <div class="governance-empty-state">
                      <strong>暂无符合条件的{{ 当前Tab === 'unread' ? '未读' : '已读' }}异常事件</strong>
                      <span class="helper-text">可调整筛选条件，或点击“重置筛选”恢复全部事件。</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="patient-pagination governance-pagination" aria-label="异常事件分页">
            <span>{{ 页码文本 }}</span>
            <AdminButton
              class="button button-secondary"
              type="button"
              :disabled="分页.page <= 1"
              @click="翻页(-1)"
            >
              上一页
            </AdminButton>
            <AdminButton
              class="button button-secondary"
              type="button"
              :disabled="分页.page >= 分页.totalPages"
              @click="翻页(1)"
            >
              下一页
            </AdminButton>
          </div>
        </section>
      </section>
    <AdminOverlay v-if="事件详情" title="事件详情" drawer close-on-backdrop class="drawer-event-layer" @close="关闭事件详情">
      <aside class="drawer-panel">
        <header class="drawer-header">
          <div>
            <p class="eyebrow">
              <span>{{ 事件详情.ruleCode }}</span> · <span>{{ 事件详情.eventCode }}</span>
            </p>
            <h2>事件详情</h2>
          </div>
          <button class="text-button" type="button" aria-label="关闭事件详情" @click="关闭事件详情">
            关闭
          </button>
        </header>

        <div class="drawer-body">
          <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
          <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>
          <dl class="drawer-detail-list">
            <div>
              <dt>异常规则</dt>
              <dd>
                <span>{{ 事件详情.ruleCode }}</span> · <span>{{ 事件详情.eventCode }}</span> ·
                {{ 异常规则名称(事件详情.ruleCode, 事件详情.ruleName) }}
              </dd>
            </div>
            <div>
              <dt>状态</dt>
              <dd>{{ 事件详情.isRead ? '已读' : '未读' }}</dd>
            </div>
            <div>
              <dt>患者</dt>
              <dd>
                <button
                  class="text-button"
                  type="button"
                  @click="打开患者抽屉(事件详情.patientId, 事件详情)"
                >
                  {{ 事件详情.patientName }}
                </button>
              </dd>
            </div>
            <div>
              <dt>手机号</dt>
              <dd>{{ 事件详情.patientMobile || '—' }}</dd>
            </div>
            <div>
              <dt>设备 MAC</dt>
              <dd>{{ 事件详情.deviceMac || '—' }}</dd>
            </div>
            <div>
              <dt>发生时间</dt>
              <dd>{{ 显示时间(事件详情.occurTime) }}</dd>
            </div>
            <div>
              <dt>评估日期</dt>
              <dd>{{ 事件详情.evalDate }}</dd>
            </div>
            <div>
              <dt>事件来源</dt>
              <dd>内部定时规则任务（不使用 Kafka）</dd>
            </div>
            <div v-if="事件详情.readByName">
              <dt>阅读留痕</dt>
              <dd>{{ 事件详情.readByName }} · {{ 显示时间(事件详情.readAt) }}</dd>
            </div>
          </dl>

          <section class="drawer-section">
            <h3>事件描述</h3>
            <p>{{ 事件详情.detail }}</p>
          </section>

          <section class="drawer-section">
            <h3>可复核证据</h3>
            <pre class="event-evidence-block">{{ JSON.stringify(事件详情.evidence, null, 2) }}</pre>
          </section>

          <section class="drawer-section">
            <h3>事件备注</h3>
            <template v-if="是机构管理员">
              <label class="sr-only" for="abnormal-event-remark">事件备注</label>
              <AdminInput type="textarea"
                id="abnormal-event-remark"
                v-model="备注输入"
                rows="4"
                maxlength="500"
                placeholder="填写复核意见或随访安排"
               />
              <div class="drawer-actions">
                <AdminButton
                  v-if="!事件详情.isRead"
                  class="button button-secondary"
                  type="button"
                  :disabled="正在标读"
                  @click="标为已读(事件详情)"
                >
                  标为已读
                </AdminButton>
                <AdminButton
                  class="button"
                  type="button"
                  :disabled="正在保存备注"
                  @click="保存备注"
                >
                  {{ 正在保存备注 ? '正在保存…' : '保存备注' }}
                </AdminButton>
              </div>
            </template>
            <p v-else>{{ 事件详情.remark || '暂无备注' }}</p>
          </section>
        </div>
      </aside>
    </AdminOverlay>

    <AdminOverlay v-if="患者抽屉 || 患者快照 || 患者抽屉加载 || 患者抽屉错误 || 患者抽屉提示" title="患者资料" drawer close-on-backdrop class="patient-drawer-layer" @close="关闭患者抽屉">
      <aside class="drawer-panel">
        <header class="drawer-header">
          <div>
            <p class="eyebrow">历史档案查阅</p>
            <h2>患者资料</h2>
          </div>
          <button class="text-button" type="button" aria-label="关闭患者资料" @click="关闭患者抽屉">
            关闭
          </button>
        </header>

        <div class="drawer-body">
          <div v-if="患者抽屉加载" class="state-box">正在加载患者资料…</div>
          <template v-else-if="患者抽屉错误">
            <div class="alert alert-error" role="alert">{{ 患者抽屉错误 }}</div>
            <AdminButton class="button" type="button" @click="重新加载患者资料">重新加载患者资料</AdminButton>
          </template>
          <template v-else-if="患者抽屉">
            <dl class="drawer-detail-list">
              <div>
                <dt>姓名</dt>
                <dd>{{ 患者抽屉.name || '未填写姓名' }}</dd>
              </div>
              <div>
                <dt>手机号</dt>
                <dd>{{ 患者抽屉.mobile || '—' }}</dd>
              </div>
              <div>
                <dt>档案状态</dt>
                <dd>
                  {{
                    患者抽屉.isPlaceholder
                      ? '空白占位'
                      : 患者抽屉.deviceLinked
                        ? '已绑定设备'
                        : '历史解绑档案'
                  }}
                </dd>
              </div>
              <div>
                <dt>关联设备</dt>
                <dd>
                  <template v-if="患者抽屉.device">
                    <span class="strong-cell">{{ 患者抽屉.device.name }}</span>
                    <span class="table-subtext">{{ 患者抽屉.device.mac }}</span>
                  </template>
                  <span v-else>未关联设备</span>
                </dd>
              </div>
              <div>
                <dt>患者备注</dt>
                <dd>{{ 患者抽屉.remark || '—' }}</dd>
              </div>
              <div>
                <dt>绑定时间</dt>
                <dd>{{ 患者抽屉.boundAt ? 患者抽屉.boundAt.slice(0, 10) : '—' }}</dd>
              </div>
            </dl>
            <section class="drawer-section">
              <h3>患者标签</h3>
              <div
                v-if="患者抽屉.presetTags.length || 患者抽屉.customTags.length"
                class="patient-tag-list"
              >
                <span
                  v-for="标签 in 患者抽屉.presetTags"
                  :key="`preset-${标签.id}`"
                  class="tag-color-badge"
                  :class="`tag-color-${标签.color}`"
                >
                  {{ 标签.name }}
                </span>
                <span
                  v-for="名称 in 患者抽屉.customTags"
                  :key="`custom-${名称}`"
                  class="patient-custom-tag-chip"
                >
                  {{ 名称 }}
                </span>
              </div>
              <p v-else>暂无标签</p>
            </section>
          </template>
          <template v-else-if="患者快照">
            <div class="alert alert-warning" role="status">{{ 患者抽屉提示 }}</div>
            <dl class="drawer-detail-list">
              <div>
                <dt>患者快照</dt>
                <dd>{{ 患者快照.patientName }}</dd>
              </div>
              <div>
                <dt>手机号快照</dt>
                <dd>{{ 患者快照.patientMobile || '—' }}</dd>
              </div>
              <div>
                <dt>设备 MAC 快照</dt>
                <dd>{{ 患者快照.deviceMac || '—' }}</dd>
              </div>
            </dl>
          </template>
        </div>
      </aside>
    </AdminOverlay>

    <AdminOverlay v-if="全部确认" title="确认全部标为已读" class="abnormal-event-confirm-layer" :busy="正在全部标读" @close="全部确认 = false">
      <section
        class="dialog-card"
      >
        <p class="eyebrow">二次确认</p>
        <h2>确认全部标为已读</h2>
        <p>该操作会将本机构当前全部未读异常事件标为已读，并记录当前账号为阅读人。是否继续？</p>
        <div class="dialog-actions">
          <AdminButton
            class="button button-secondary"
            type="button"
            :disabled="正在全部标读"
            @click="全部确认 = false"
          >
            取消
          </AdminButton>
          <AdminButton
            class="button"
            type="button"
            :disabled="正在全部标读"
            @click="确认全部标为已读"
          >
            {{ 正在全部标读 ? '正在处理…' : '确认全部标为已读' }}
          </AdminButton>
        </div>
      </section>
    </AdminOverlay>
</template>
