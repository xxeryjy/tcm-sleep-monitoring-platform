<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取机构工作区, 获取机构设备, 导入机构设备清单, 删除机构设备 } from '../api';
import { 当前用户 } from '../auth';
import type {
  ExternalDataState,
  ExternalOnlineStatus,
  TenantDevice,
  TenantDeviceImportResponse,
  TenantWorkspaceResponse,
} from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 设备列表 = ref<TenantDevice[]>([]);
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 正在加载 = ref(true);
const 正在导入 = ref(false);
const 加载错误 = ref('');
const 导入错误 = ref('');
const 导入结果 = ref<TenantDeviceImportResponse | null>(null);
const 删除错误 = ref('');
const 操作提示 = ref('');
const 正在删除编号 = ref<number | null>(null);
const 选中文件 = ref<File | null>(null);
const 文件输入 = ref<HTMLInputElement | null>(null);
const 外部数据状态 = ref<ExternalDataState | null>(null);
const 在线排序 = ref<'default' | 'desc' | 'asc'>('default');

const 设备概览 = computed(() => ({
  total: 设备列表.value.length,
  online: 设备列表.value.filter((设备) => 设备.onlineStatus === 'online').length,
  offline: 设备列表.value.filter((设备) => 设备.onlineStatus === 'offline').length,
  unknown: 设备列表.value.filter((设备) => 设备.onlineStatus === 'unknown').length,
  occupied: 设备列表.value.filter((设备) => Boolean(设备.patient && !设备.patient.isPlaceholder)).length,
}));

const 排序后设备列表 = computed(() => {
  if (在线排序.value === 'default') return 设备列表.value;
  return [...设备列表.value].sort((左, 右) => {
    const 左时间 = 左.lastOnlineAt ? Date.parse(左.lastOnlineAt) : null;
    const 右时间 = 右.lastOnlineAt ? Date.parse(右.lastOnlineAt) : null;
    if (左时间 === null && 右时间 === null) return 右.id - 左.id;
    if (左时间 === null) return 1;
    if (右时间 === null) return -1;
    if (左时间 === 右时间) return 右.id - 左.id;
    return 在线排序.value === 'asc' ? 左时间 - 右时间 : 右时间 - 左时间;
  });
});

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

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

async function 加载设备列表() {
  const 结果 = await 获取机构设备();
  设备列表.value = 结果.items;
  外部数据状态.value = 结果.externalData;
}

async function 加载页面() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const [工作区数据] = await Promise.all([获取机构工作区(), 加载设备列表()]);
    工作区.value = 工作区数据;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '机构设备页面加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

function 选择导入文件(事件: Event) {
  const 输入 = 事件.target as HTMLInputElement;
  选中文件.value = 输入.files?.[0] ?? null;
  导入错误.value = '';
  导入结果.value = null;
}

async function 提交导入() {
  导入错误.value = '';
  导入结果.value = null;
  删除错误.value = '';
  操作提示.value = '';
  if (!选中文件.value) {
    导入错误.value = '请选择要导入的 CSV 文件';
    return;
  }
  正在导入.value = true;
  try {
    const 结果 = await 导入机构设备清单(选中文件.value);
    导入结果.value = 结果;
    外部数据状态.value = 结果.externalData;
    选中文件.value = null;
    if (文件输入.value) 文件输入.value.value = '';
    await 加载设备列表();
  } catch (错误) {
    导入错误.value = 错误文本(错误, '机构设备导入失败，请检查文件内容');
  } finally {
    正在导入.value = false;
  }
}

async function 删除单个设备(设备: TenantDevice) {
  删除错误.value = '';
  操作提示.value = '';
  正在删除编号.value = 设备.id;
  try {
    await 删除机构设备(设备.id);
    操作提示.value = `已删除设备 ${设备.mac}，设备占用已释放`;
    await 加载设备列表();
  } catch (错误) {
    删除错误.value = 错误文本(错误, '删除设备失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

onMounted(加载页面);
</script>

<template>
  <div v-if="正在加载" class="panel state-box workbench-state-panel" role="status" aria-live="polite">
    <span class="loading-indicator" aria-hidden="true"></span>
    <strong>正在加载机构设备…</strong>
    <span class="helper-text">正在同步本机构设备占用与外部在线状态</span>
  </div>

  <div v-else-if="加载错误" class="panel state-box workbench-state-panel">
    <div class="empty-mark" aria-hidden="true">!</div>
    <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
    <p class="helper-text">页面未显示正常零值，请确认服务恢复后重试。</p>
    <button class="button button-primary" type="button" @click="加载页面">重新加载</button>
  </div>

  <section v-else class="page-section device-management-page">
    <header class="page-heading device-page-heading">
      <div>
        <p class="eyebrow">机构设备资产</p>
        <h1>机构设备</h1>
        <p class="helper-text">
          {{
            是机构管理员
              ? '统一查看本机构设备占用、在线状态与患者关联；可批量导入或释放本机构设备。'
              : '当前账号仅可只读查看本机构已导入设备，不提供导入或删除入口。'
          }}
        </p>
      </div>
      <span v-if="工作区" class="read-only-chip">
        {{ 是机构管理员 ? 工作区.tenant.shortName : `${工作区.tenant.shortName} · 只读` }}
      </span>
    </header>

    <section class="device-summary-strip" aria-label="机构设备概览">
      <article class="panel device-summary-card">
        <span>设备总数</span>
        <strong>{{ 设备概览.total }}</strong>
        <small>台</small>
      </article>
      <article class="panel device-summary-card device-summary-online">
        <span>在线设备</span>
        <strong>{{ 外部数据状态?.status === 'unavailable' ? '--' : 设备概览.online }}</strong>
        <small>台</small>
      </article>
      <article class="panel device-summary-card">
        <span>离线设备</span>
        <strong>{{ 外部数据状态?.status === 'unavailable' ? '--' : 设备概览.offline }}</strong>
        <small>台</small>
      </article>
      <article class="panel device-summary-card">
        <span>已关联患者</span>
        <strong>{{ 设备概览.occupied }}</strong>
        <small>人</small>
      </article>
    </section>

    <div class="device-feedback-stack" aria-live="polite">
      <div
        v-if="外部数据状态?.status === 'unavailable'"
        class="alert alert-warning device-external-alert"
        role="alert"
      >
        <strong>外部设备状态降级：</strong>
        {{ 外部数据状态.message || '外部设备数据暂时不可用，在线状态暂显示为未知' }}
      </div>
      <div v-if="操作提示" class="alert alert-success device-external-alert" role="status">
        {{ 操作提示 }}
      </div>
      <div v-if="删除错误" class="alert alert-error device-external-alert" role="alert">
        {{ 删除错误 }}
      </div>
    </div>

    <section
      v-if="是机构管理员"
      class="panel device-import-panel device-import-card"
      aria-label="机构设备清单批量导入"
    >
      <div class="device-import-copy">
        <p class="eyebrow">批量导入</p>
        <h2>导入设备清单</h2>
        <p class="helper-text">
          上传 UTF-8 编码的 CSV 文件，请包含 MAC 列；无效、重复或已被占用的行会逐行忽略，不阻断其余有效行。
        </p>
        <div class="device-import-rules">
          <span>仅导入总后台已存在设备</span>
          <span>已占用设备保持机构隔离</span>
          <span>导入后自动生成空白占位患者</span>
        </div>
      </div>
      <div class="device-import-controls">
        <div class="device-import-file">
          <label for="tenant-device-import-file">导入设备清单</label>
          <input
            id="tenant-device-import-file"
            ref="文件输入"
            type="file"
            accept=".csv,text/csv"
            @change="选择导入文件"
          />
          <span class="helper-text">{{ 选中文件 ? `已选择：${选中文件.name}` : '选择包含 MAC 列的 CSV 文件' }}</span>
        </div>
        <button
          class="button button-primary"
          type="button"
          :disabled="正在导入 || !选中文件"
          @click="提交导入"
        >
          {{ 正在导入 ? '正在导入…' : '导入设备' }}
        </button>
      </div>
      <div v-if="导入错误" class="alert alert-error device-import-result" role="alert">
        {{ 导入错误 }}
      </div>
      <div v-if="导入结果" class="device-import-result">
        <div class="alert alert-success" role="status">
          成功导入 {{ 导入结果.importedCount }} 台，忽略 {{ 导入结果.ignoredCount }} 行
        </div>
        <div v-if="导入结果.ignoredRows.length" class="import-ignored-list">
          <strong>忽略行明细</strong>
          <ul aria-label="忽略行明细">
            <li v-for="项 in 导入结果.ignoredRows" :key="项.line">
              第 {{ 项.line }} 行（{{ 项.mac || '空 MAC' }}）：{{ 项.message }}
            </li>
          </ul>
        </div>
      </div>
    </section>

    <section class="panel account-table-panel device-list-panel">
      <header class="device-list-heading">
        <div>
          <p class="eyebrow">设备清单</p>
          <h2>本机构设备</h2>
          <p class="helper-text">只展示本机构导入记录，其他机构占用设备不会出现在列表中。</p>
        </div>
        <div class="device-table-toolbar">
          <label for="tenant-device-online-sort">按最后在线时间排序</label>
          <select id="tenant-device-online-sort" v-model="在线排序">
            <option value="default">默认排序</option>
            <option value="desc">最后在线时间由近到远</option>
            <option value="asc">最后在线时间由远到近</option>
          </select>
        </div>
      </header>

      <div class="table-wrap device-table-wrap">
        <table class="data-table device-table device-asset-table" aria-label="机构设备列表">
          <thead>
            <tr>
              <th scope="col">MAC</th>
              <th scope="col">型号</th>
              <th scope="col">设备名称</th>
              <th scope="col">患者状态</th>
              <th scope="col">患者手机号</th>
              <th scope="col">在线状态</th>
              <th scope="col">最后在线时间</th>
              <th scope="col">导入时间</th>
              <th v-if="是机构管理员" scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="设备 in 排序后设备列表" :key="设备.id">
              <td><span class="strong-cell device-mac-cell">{{ 设备.mac }}</span></td>
              <td>{{ 设备.model }}</td>
              <td class="device-name-cell">{{ 设备.name }}</td>
              <td>
                <span v-if="设备.patient?.isPlaceholder" class="table-subtext">空白占位</span>
                <span v-else-if="设备.patient">已绑定</span>
                <span v-else class="table-subtext">暂无患者</span>
              </td>
              <td>
                <span v-if="设备.patient?.mobile">{{ 设备.patient.mobile }}</span>
                <span v-else class="table-subtext">—</span>
              </td>
              <td>
                <span class="status-badge" :class="在线状态样式(设备.onlineStatus)">
                  {{ 在线状态文本(设备.onlineStatus) }}
                </span>
              </td>
              <td class="device-time-cell">
                <span v-if="设备.lastOnlineTime">{{ 设备.lastOnlineTime }}</span>
                <span v-else class="table-subtext">—</span>
              </td>
              <td>{{ 设备.createdAt.slice(0, 10) }}</td>
              <td v-if="是机构管理员">
                <button
                  class="text-button danger-text"
                  type="button"
                  :disabled="正在删除编号 === 设备.id"
                  @click="删除单个设备(设备)"
                >
                  {{ 正在删除编号 === 设备.id ? '正在删除…' : '删除' }}
                </button>
              </td>
            </tr>
            <tr v-if="!排序后设备列表.length">
              <td :colspan="是机构管理员 ? 9 : 8" class="empty-cell">
                <div class="device-empty-cell">
                  <strong>暂无已导入设备</strong>
                  <span class="helper-text">
                    {{ 是机构管理员 ? '可在上方导入本机构可用的设备清单。' : '当前机构尚未导入设备。' }}
                  </span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </section>
</template>
