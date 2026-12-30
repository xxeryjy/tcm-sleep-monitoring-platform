<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 删除平台患者, 获取平台患者列表, 获取机构列表 } from '../api';
import type { ExternalOnlineStatus, PatientDeviceLinkFilter, Tenant, TenantPatient } from '../types';

const 机构列表 = ref<Tenant[]>([]);
const 选中机构编号 = ref('');
const 患者列表 = ref<TenantPatient[]>([]);
const 正在加载机构 = ref(true);
const 正在加载患者 = ref(false);
const 正在删除编号 = ref<number | null>(null);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 选中机构 = computed(
  () => 机构列表.value.find((机构) => String(机构.id) === 选中机构编号.value) ?? null,
);
const 患者关键词 = ref('');
const 设备关联筛选 = ref<PatientDeviceLinkFilter>('all');
const 连接状态筛选 = ref<'all' | ExternalOnlineStatus>('all');
const 删除目标 = ref<TenantPatient | null>(null);
const 筛选后患者 = computed(() => {
  const 关键词 = 患者关键词.value.trim().toLowerCase();
  return 患者列表.value.filter((患者) => {
    if (设备关联筛选.value === 'linked' && !患者.deviceLinked) return false;
    if (设备关联筛选.value === 'unlinked' && 患者.deviceLinked) return false;
    if (连接状态筛选.value !== 'all' && 患者.onlineStatus !== 连接状态筛选.value) return false;
    if (!关键词) return true;
    return [
      患者.name,
      患者.mobile ?? '',
      患者.remark,
      患者.deviceMac ?? '',
    ].join(' ').toLowerCase().includes(关键词);
  });
});
const 未关联数 = computed(() => 患者列表.value.filter((患者) => !患者.deviceLinked).length);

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

async function 加载机构() {
  正在加载机构.value = true;
  加载错误.value = '';
  try {
    机构列表.value = (await 获取机构列表()).items;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '机构列表加载失败，请稍后重试');
  } finally {
    正在加载机构.value = false;
  }
}

async function 加载患者() {
  操作错误.value = '';
  患者列表.value = [];
  if (!选中机构编号.value) return;
  正在加载患者.value = true;
  try {
    患者列表.value = (
      await 获取平台患者列表(Number(选中机构编号.value), { page: 1, pageSize: 100 })
    ).items;
  } catch (错误) {
    操作错误.value = 错误文本(错误, '机构患者档案加载失败，请稍后重试');
  } finally {
    正在加载患者.value = false;
  }
}

async function 切换机构并加载() {
  操作提示.value = '';
  操作错误.value = '';
  患者关键词.value = '';
  设备关联筛选.value = 'all';
  连接状态筛选.value = 'all';
  await 加载患者();
}

function 请求删除患者(患者: TenantPatient) {
  操作错误.value = '';
  操作提示.value = '';
  删除目标.value = 患者;
}

function 筛选患者() {
  操作错误.value = '';
}

function 重置患者筛选() {
  患者关键词.value = '';
  设备关联筛选.value = 'all';
  连接状态筛选.value = 'all';
}

async function 确认删除患者() {
  const 患者 = 删除目标.value;
  if (!选中机构.value || !患者) return;
  正在删除编号.value = 患者.id;
  try {
    await 删除平台患者(患者.id);
    删除目标.value = null;
    操作提示.value = `已删除患者 ${患者.id}，历史记录已保留`;
    await 加载患者();
  } catch (错误) {
    删除目标.value = null;
    操作错误.value = 错误文本(错误, '患者档案删除失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

onMounted(加载机构);
</script>

<template>
  <section class="page-section platform-patient-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台患者档案治理</p>
        <h1>患者管理</h1>
        <p class="helper-text">
          平台超级管理员与平台运营人员可按机构查看、筛选并删除患者档案。删除只移除患者主档，异常、阅读、备注和审计记录继续保留。
        </p>
      </div>
      <span class="read-only-chip">跨机构只读与删档治理</span>
    </header>

    <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

    <section class="governance-summary platform-patient-summary" aria-label="平台患者概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>当前机构</span>
        <strong>{{ 选中机构 ? 选中机构.fullName : '未选择机构' }}</strong>
        <small>按机构隔离查看</small>
      </article>
      <article class="governance-summary-card">
        <span>患者档案</span>
        <strong>患者总数 {{ 患者列表.length }}</strong>
        <small>当前机构全部患者</small>
      </article>
      <article class="governance-summary-card">
        <span>筛选结果</span>
        <strong>当前显示 {{ 筛选后患者.length }}</strong>
        <small>未关联设备 {{ 未关联数 }}</small>
      </article>
    </section>

    <section class="panel governance-panel platform-patient-panel">
      <header class="governance-panel-heading">
        <div>
          <p class="eyebrow">平台患者目录</p>
          <h2>患者筛选与历史留存</h2>
          <p class="helper-text">删除患者前需二次确认；历史异常、阅读、备注与审计记录永久保留。</p>
        </div>
        <span class="read-only-chip">{{ 选中机构 ? '已选择机构' : '请选择机构' }}</span>
      </header>

      <div v-if="正在加载机构" class="state-box">正在加载机构列表…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button" type="button" @click="加载机构">重新加载</AdminButton>
      </div>
      <template v-else>
        <div class="platform-patient-toolbar">
          <div class="patient-filter-field">
            <label for="platform-patient-tenant">按机构查看</label>
            <AdminSelect id="platform-patient-tenant" v-model="选中机构编号" @change="切换机构并加载">
              <AdminOption value="" label="请选择机构" />
              <AdminOption v-for="机构 in 机构列表" :key="机构.id" :value="String(机构.id)" :label="机构.fullName" />
            </AdminSelect>
          </div>
          <div class="patient-filter-field">
            <label for="platform-patient-keyword">患者关键词</label>
            <AdminInput id="platform-patient-keyword" v-model="患者关键词" type="search" placeholder="姓名、手机号、备注或 MAC" />
          </div>
          <div class="patient-filter-field">
            <label for="platform-patient-link">设备关联</label>
            <AdminSelect id="platform-patient-link" v-model="设备关联筛选">
              <AdminOption value="all" label="全部" />
              <AdminOption value="linked" label="已关联设备" />
              <AdminOption value="unlinked" label="未关联设备" />
            </AdminSelect>
          </div>
          <div class="patient-filter-field">
            <label for="platform-patient-online">连接状态</label>
            <AdminSelect id="platform-patient-online" v-model="连接状态筛选">
              <AdminOption value="all" label="全部" />
              <AdminOption value="online" label="在线" />
              <AdminOption value="offline" label="离线" />
              <AdminOption value="unknown" label="未知" />
            </AdminSelect>
          </div>
          <div class="patient-filter-actions platform-patient-filter-actions">
            <AdminButton class="button button-primary" type="button" @click="筛选患者">筛选患者</AdminButton>
            <AdminButton class="button button-secondary" type="button" @click="重置患者筛选">重置筛选</AdminButton>
          </div>
        </div>

        <div class="table-wrap platform-patient-wrap">
          <div v-if="正在加载患者" class="state-box">正在加载患者档案…</div>
          <table v-else class="data-table platform-patient-table platform-patient-governance-table" aria-label="平台患者列表">
            <thead>
              <tr>
                <th scope="col">机构</th>
                <th scope="col">患者</th>
                <th scope="col">手机号</th>
                <th scope="col">备注</th>
                <th scope="col">设备关联</th>
                <th scope="col">设备 MAC</th>
                <th scope="col">连接状态</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="患者 in 筛选后患者" :key="患者.id">
                <td class="platform-patient-tenant-cell" :title="选中机构?.fullName">{{ 选中机构?.fullName || '—' }}</td>
                <td><span class="strong-cell platform-patient-name">{{ 患者.name || '未填写姓名' }}</span></td>
                <td class="platform-patient-mono">{{ 患者.mobile || '—' }}</td>
                <td class="platform-patient-remark" :title="患者.remark || '—'">{{ 患者.remark || '—' }}</td>
                <td>{{ 患者.deviceLinked ? '已关联' : '未关联' }}</td>
                <td class="platform-patient-mono">{{ 患者.deviceMac || '—' }}</td>
                <td>
                  <span class="status-badge" :class="在线状态样式(患者.onlineStatus)">
                    {{ 在线状态文本(患者.onlineStatus) }}
                  </span>
                </td>
                <td>
                  <button
                    class="text-button danger-text"
                    type="button"
                    :disabled="正在删除编号 === 患者.id"
                    @click="请求删除患者(患者)"
                  >
                    {{ 正在删除编号 === 患者.id ? '正在删除…' : '删除' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!选中机构编号">
                <td colspan="8" class="empty-cell">请选择机构查看患者档案</td>
              </tr>
              <tr v-else-if="!患者列表.length">
                <td colspan="8" class="empty-cell">暂无患者档案</td>
              </tr>
              <tr v-else-if="!筛选后患者.length">
                <td colspan="8" class="empty-cell">暂无符合条件的患者档案</td>
              </tr>
            </tbody>
          </table>
        </div>
      </template>
    </section>

    <AdminOverlay v-if="删除目标" title="确认删除平台患者" :busy="正在删除编号 !== null" @close="删除目标 = null">
      <section class="dialog-card">
        <p class="eyebrow">危险操作确认</p>
        <h2>确认删除平台患者</h2>
        <p>将删除患者 {{ 删除目标.name || 删除目标.id }}（{{ 删除目标.mobile || '无手机号' }}）。仅移除患者主档，异常事件、阅读记录、备注和审计日志继续永久保留。</p>
        <div class="dialog-actions">
          <AdminButton class="button button-secondary" type="button" :disabled="正在删除编号 !== null" @click="删除目标 = null">取消</AdminButton>
          <AdminButton class="button button-danger" type="button" :disabled="正在删除编号 !== null" @click="确认删除患者">
            {{ 正在删除编号 !== null ? '正在删除…' : '确认删除' }}
          </AdminButton>
        </div>
      </section>
    </AdminOverlay>
  </section>
</template>