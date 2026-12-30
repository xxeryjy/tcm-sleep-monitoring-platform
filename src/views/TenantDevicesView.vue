<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取机构工作区, 获取机构设备, 导入机构设备清单, 删除机构设备 } from '../api';
import ConfirmDialog from '../components/ConfirmDialog.vue';
import AppIcon from '../components/AppIcon.vue';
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
const 导入后列表刷新失败 = ref(false);
const 正在刷新导入后列表 = ref(false);
const 删除错误 = ref('');
const 操作提示 = ref('');
const 正在删除编号 = ref<number | null>(null);
const 待移除设备 = ref<TenantDevice | null>(null);
const 搜索词 = ref('');
const 导入弹窗打开 = ref(false);
const 搜索条件 = computed(() => 搜索词.value.trim().toLowerCase());

function 打开移除确认(设备: TenantDevice) {
  删除错误.value = '';
  待移除设备.value = 设备;
}
const 选中文件 = ref<File | null>(null);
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
  const 结果 = 搜索条件.value ? 设备列表.value.filter((设备) =>
    设备.mac.toLowerCase().includes(搜索条件.value) || 设备.name.toLowerCase().includes(搜索条件.value),
  ) : 设备列表.value;
  if (在线排序.value === 'default') return 结果;
  return [...结果].sort((左, 右) => {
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
  导入后列表刷新失败.value = false;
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
}

function 打开导入弹窗() {
  选中文件.value = null;
  导入错误.value = '';
  导入弹窗打开.value = true;
}

function 关闭导入弹窗() {
  if (正在导入.value) return;
  选中文件.value = null;
  导入错误.value = '';
  导入弹窗打开.value = false;
}

async function 刷新导入后列表() {
  if (正在刷新导入后列表.value) return;
  正在刷新导入后列表.value = true;
  try {
    await 加载设备列表();
  } catch {
    导入后列表刷新失败.value = true;
  } finally {
    正在刷新导入后列表.value = false;
  }
}

async function 提交导入() {
  if (正在导入.value || 正在刷新导入后列表.value) return;
  导入错误.value = '';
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
    导入弹窗打开.value = false;
    await 刷新导入后列表();
  } catch (错误) {
    导入错误.value = 错误文本(错误, '机构设备导入失败，请检查文件内容');
  } finally {
    正在导入.value = false;
  }
}

async function 确认移除设备() {
  const 设备 = 待移除设备.value;
  if (!设备 || 正在删除编号.value !== null) return;
  删除错误.value = '';
  操作提示.value = '';
  正在删除编号.value = 设备.id;
  try {
    await 删除机构设备(设备.id);
    待移除设备.value = null;
    操作提示.value = `已从本机构移除设备 ${设备.mac}，设备占用已释放`;
    await 加载设备列表();
  } catch (错误) {
    删除错误.value = 错误文本(错误, '移除设备失败，请稍后重试');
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
    <AdminButton class="button button-primary" type="button" @click="加载页面">重新加载</AdminButton>
  </div>

  <section v-else class="page-section device-management-page">
    <header class="page-heading device-page-heading">
      <div>
        <p class="eyebrow">机构设备资产</p>
        <h1>设备管理</h1>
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
    </div>

    <section class="panel account-table-panel device-list-panel">
      <header class="device-list-heading ui-device-heading">
        <div>
          <p class="eyebrow">设备清单</p>
          <h2>本机构设备</h2>
          <p class="helper-text">只展示本机构导入记录，其他机构占用设备不会出现在列表中。</p>
        </div>
        <div class="device-table-toolbar ui-list-toolbar">
          <label class="ui-search-field">
            <span class="visually-hidden">搜索设备</span>
            <AppIcon name="search" />
            <AdminInput v-model="搜索词" type="search" placeholder="设备名称或 MAC" />
          </label>
          <AdminButton v-if="搜索条件" type="button" class="button button-secondary" @click="搜索词 = ''">清除搜索</AdminButton>
          <label for="tenant-device-online-sort">按最后在线时间排序</label>
          <AdminSelect id="tenant-device-online-sort" v-model="在线排序">
            <AdminOption value="default" label="默认排序" />
            <AdminOption value="desc" label="最后在线时间由近到远" />
            <AdminOption value="asc" label="最后在线时间由远到近" />
          </AdminSelect>
          <AdminButton v-if="是机构管理员" type="button" class="button button-primary" aria-haspopup="dialog" :disabled="正在刷新导入后列表" @click="打开导入弹窗">
            导入设备
          </AdminButton>
        </div>
      </header>

      <section v-if="导入结果" class="device-import-result tenant-device-import-result" aria-label="机构设备导入结果">
        <div class="alert alert-success" role="status">
          成功导入 {{ 导入结果.importedCount }} 台，忽略 {{ 导入结果.ignoredCount }} 行
        </div>
        <div v-if="导入后列表刷新失败" class="alert alert-warning device-import-refresh" role="alert">
          <span>设备已导入，列表刷新失败。无需再次上传文件。</span>
          <AdminButton class="button button-secondary" type="button" :disabled="正在导入 || 正在刷新导入后列表" @click="刷新导入后列表">
            {{ 正在刷新导入后列表 ? '正在刷新列表…' : '重试刷新列表' }}
          </AdminButton>
        </div>
        <p v-else-if="正在刷新导入后列表" class="helper-text" role="status">正在刷新设备列表…</p>
        <div v-if="导入结果.ignoredRows.length" class="import-ignored-list">
          <strong>忽略行明细</strong>
          <ul aria-label="忽略行明细">
            <li v-for="项 in 导入结果.ignoredRows" :key="项.line">
              第 {{ 项.line }} 行（{{ 项.mac || '空 MAC' }}）：{{ 项.message }}
            </li>
          </ul>
        </div>
      </section>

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
                  @click="打开移除确认(设备)"
                >
                  从本机构移除
                </button>
              </td>
            </tr>
            <tr v-if="!排序后设备列表.length">
              <td :colspan="是机构管理员 ? 9 : 8" class="empty-cell">
                <div class="device-empty-cell">
                  <strong>{{ 搜索条件 ? '未找到匹配的设备' : '暂无已导入设备' }}</strong>
                  <span class="helper-text">
                    {{ 搜索条件 ? '试试其他设备名称或 MAC，或清除搜索。' : 是机构管理员 ? '可在上方导入本机构可用的设备清单。' : '当前机构尚未导入设备。' }}
                  </span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <AdminOverlay v-if="是机构管理员 && 导入弹窗打开" title="导入设备清单" :busy="正在导入" @close="关闭导入弹窗">
      <section class="dialog-card tenant-device-import-dialog">
        <h2>导入设备清单</h2>
        <p class="helper-text">上传 UTF-8 编码的 CSV 文件，表头须包含 MAC 列。无效、重复或已被占用的行会被忽略，其余有效行照常导入。</p>
        <form class="admin-short-form" @submit.prevent="提交导入">
          <div class="device-import-file">
            <label for="tenant-device-import-file">导入设备清单</label>
            <input id="tenant-device-import-file" type="file" accept=".csv,text/csv" :disabled="正在导入" @change="选择导入文件" />
          </div>
          <p class="helper-text">设备须已在平台设备目录中。导入后会自动生成空白占位患者。</p>
          <div v-if="导入错误" class="alert alert-error" role="alert">{{ 导入错误 }}</div>
          <div class="dialog-actions">
            <AdminButton class="button button-secondary" type="button" :disabled="正在导入" @click="关闭导入弹窗">取消</AdminButton>
            <AdminButton class="button button-primary" type="submit" :disabled="正在导入 || !选中文件">
              {{ 正在导入 ? '正在导入…' : '确认导入' }}
            </AdminButton>
          </div>
        </form>
      </section>
    </AdminOverlay>
    <ConfirmDialog v-if="待移除设备" title="从本机构移除设备" confirm-label="确认移除" :busy="正在删除编号 !== null" :error="删除错误" danger @confirm="确认移除设备" @cancel="待移除设备 = null">
      将从当前机构移除「{{ 待移除设备.name }}」（MAC：{{ 待移除设备.mac }}），释放设备占用。已有的患者关联会解除，患者档案和全局目录中的设备不会删除。
    </ConfirmDialog>
  </section>
</template>
