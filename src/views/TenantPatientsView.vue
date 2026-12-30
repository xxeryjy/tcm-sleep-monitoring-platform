<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import { ElButton, ElDrawer, ElDropdown, ElDropdownItem, ElDropdownMenu, ElInput, ElMessageBox } from 'element-plus';
import type { InputInstance } from 'element-plus';
import 'element-plus/es/components/button/style/css';
import 'element-plus/es/components/drawer/style/css';
import 'element-plus/es/components/dropdown/style/css';
import 'element-plus/es/components/input/style/css';
import 'element-plus/es/components/message-box/style/css';
import AppIcon from '../components/AppIcon.vue';
import { useRoute, useRouter } from 'vue-router';
import {
  ApiError,
  删除机构患者,
  更新机构患者,
  更新机构患者标签,
  获取机构工作区,
  获取机构患者列表,
  获取机构患者详情,
  获取患者最新日报,
} from '../api';
import { 当前用户 } from '../auth';
import PatientProfileDrawer from '../components/PatientProfileDrawer.vue';
import type {
  ExternalDataState,
  ExternalOnlineStatus,
  PatientDeviceLinkFilter,
  PatientOnlineFilter,
  PatientPresetTag,
  PatientSort,
  TenantPatient,
  TenantPatientSummary,
  TenantWorkspaceResponse,
} from '../types';

const 路由 = useRoute();
const 导航 = useRouter();
const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 患者列表 = ref<TenantPatient[]>([]);
const 可用预设标签 = ref<PatientPresetTag[]>([]);
const 仅当日报告 = ref(false);
const 统计 = ref<TenantPatientSummary>({ total: 0, linked: 0, unlinked: 0 });
const 分页 = ref({ page: 1, pageSize: 10, totalPages: 1 });
const 外部数据状态 = ref<ExternalDataState | null>(null);
const 外部日报状态 = ref<ExternalDataState | null>(null);
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');
const 姓名筛选 = ref('');
const 手机号筛选 = ref('');
const MAC筛选 = ref('');
const 设备关联筛选 = ref<PatientDeviceLinkFilter>('all');
const 连接状态筛选 = ref<PatientOnlineFilter>('all');
const 预设标签筛选 = ref<number | ''>('');
const 患者排序 = ref<PatientSort>('boundAt_desc');
const 每页数量 = ref(10);
const 当前页码 = ref(1);
const 编辑抽屉打开 = ref(false);
const 编辑姓名输入 = ref<InputInstance | null>(null);
const 编辑错误 = ref('');
const 编辑提示 = ref('');
const 正在确认关闭 = ref(false);
const 编辑患者 = ref<TenantPatient | null>(null);
const 编辑姓名 = ref('');
const 编辑备注 = ref('');
const 编辑预设标签编号 = ref<number[]>([]);
const 编辑自定义标签 = ref<string[]>([]);
const 自定义标签输入 = ref('');
const 标签提示 = ref('');
const 标签错误 = ref('');
const 正在保存 = ref(false);
const 正在保存标签 = ref(false);
const 正在删除编号 = ref<number | null>(null);
const 标签有修改 = computed(() => {
  const 患者 = 编辑患者.value;
  if (!患者) return false;
  const 原预设 = new Set(患者.presetTags.map((标签) => 标签.id));
  const 原自定义 = new Set(患者.customTags);
  return 自定义标签输入.value.trim() !== '' ||
    原预设.size !== 编辑预设标签编号.value.length || 编辑预设标签编号.value.some((id) => !原预设.has(id)) ||
    原自定义.size !== 编辑自定义标签.value.length || 编辑自定义标签.value.some((名称) => !原自定义.has(名称));
});
const 编辑有修改 = computed(() => Boolean(编辑患者.value && (
  编辑姓名.value !== 编辑患者.value.name || 编辑备注.value !== 编辑患者.value.remark || 标签有修改.value
)));
const 档案抽屉显示 = ref(false);
const 档案抽屉患者 = ref<TenantPatient | null>(null);
const 档案抽屉加载 = ref(false);
const 档案抽屉错误 = ref('');
const 页码文本 = computed(() => `第 ${分页.value.page} / ${分页.value.totalPages} 页`);

const 允许排序: PatientSort[] = [
  'boundAt_desc',
  'name_asc',
  'name_desc',
  'recentScore_desc',
  'recentScore_asc',
];
const 允许每页数量 = [2, 5, 10, 20];

function 单值查询(值: unknown) {
  if (Array.isArray(值)) return typeof 值[0] === 'string' ? 值[0] : '';
  return typeof 值 === 'string' ? 值 : '';
}

function 从路由恢复筛选() {
  仅当日报告.value = 单值查询(路由.query.reportOnly) === '1';
  姓名筛选.value = 单值查询(路由.query.name);
  手机号筛选.value = 单值查询(路由.query.mobile);
  MAC筛选.value = 单值查询(路由.query.mac);
  const 关联 = 单值查询(路由.query.deviceLinked);
  设备关联筛选.value = ['all', 'linked', 'unlinked'].includes(关联)
    ? (关联 as PatientDeviceLinkFilter)
    : 'all';
  const 在线 = 单值查询(路由.query.onlineStatus);
  连接状态筛选.value = ['all', 'online', 'offline', 'unknown'].includes(在线)
    ? (在线 as PatientOnlineFilter)
    : 'all';
  const 标签编号 = Number(单值查询(路由.query.presetTagId));
  预设标签筛选.value = Number.isInteger(标签编号) && 标签编号 > 0 ? 标签编号 : '';
  const 排序 = 单值查询(路由.query.sort);
  患者排序.value = 允许排序.includes(排序 as PatientSort) ? (排序 as PatientSort) : 'boundAt_desc';
  const 每页 = Number(单值查询(路由.query.pageSize));
  每页数量.value = 允许每页数量.includes(每页) ? 每页 : 10;
  const 页码 = Number(单值查询(路由.query.page));
  当前页码.value = Number.isInteger(页码) && 页码 > 0 ? 页码 : 1;
}

从路由恢复筛选();

function 当前列表查询() {
  const 查询: Record<string, string> = {};
  if (仅当日报告.value) 查询.reportOnly = '1';
  if (姓名筛选.value.trim()) 查询.name = 姓名筛选.value.trim();
  if (手机号筛选.value.trim()) 查询.mobile = 手机号筛选.value.trim();
  if (MAC筛选.value.trim()) 查询.mac = MAC筛选.value.trim();
  if (设备关联筛选.value !== 'all') 查询.deviceLinked = 设备关联筛选.value;
  if (连接状态筛选.value !== 'all') 查询.onlineStatus = 连接状态筛选.value;
  if (预设标签筛选.value) 查询.presetTagId = String(预设标签筛选.value);
  if (患者排序.value !== 'boundAt_desc') 查询.sort = 患者排序.value;
  if (每页数量.value !== 10) 查询.pageSize = String(每页数量.value);
  if (当前页码.value > 1) 查询.page = String(当前页码.value);
  return 查询;
}

async function 同步地址栏() {
  await 导航.replace({ path: '/tenant/patients', query: 当前列表查询() });
}

function 报告路由(患者: TenantPatient) {
  return {
    name: 'tenant-patient-report',
    params: { id: 患者.id },
    query: { return: 路由.fullPath.startsWith('/tenant/patients') ? 路由.fullPath : '/tenant/patients' },
  };
}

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

function 日报评分文本(患者: TenantPatient) {
  return 患者.reportAvailable && 患者.latestReport ? String(患者.latestReport.score) : '--';
}

function 日报提示(患者: TenantPatient) {
  if (!患者.deviceLinked) return '未关联设备，历史报告不可回溯';
  if (患者.reportMessage) return 患者.reportMessage;
  if (外部日报状态.value?.status === 'unavailable') return '日报数据暂不可用';
  return '暂无日报';
}

function 绑定日期(绑定时间: string | null) {
  return 绑定时间 ? 绑定时间.slice(0, 10) : '—';
}

function 患者标签预览(患者: TenantPatient) {
  const 全部标签 = [
    ...患者.presetTags.map((标签) => ({
      key: `preset-${标签.id}`,
      name: 标签.name,
      kind: 'preset' as const,
      color: 标签.color,
    })),
    ...患者.customTags.map((名称) => ({
      key: `custom-${名称}`,
      name: 名称,
      kind: 'custom' as const,
      color: null,
    })),
  ];
  const 可见 = 全部标签.slice(0, 3);
  const 隐藏 = 全部标签.slice(3);
  return {
    可见,
    剩余: 隐藏.length,
    隐藏名称: 隐藏.map((标签) => 标签.name).join('、'),
  };
}

async function 加载患者列表() {
  const 结果 = await 获取机构患者列表({
    reportOnly: 仅当日报告.value,
    name: 姓名筛选.value.trim(),
    mobile: 手机号筛选.value.trim(),
    mac: MAC筛选.value.trim(),
    deviceLinked: 设备关联筛选.value,
    onlineStatus: 连接状态筛选.value,
    presetTagId: 预设标签筛选.value || undefined,
    sort: 患者排序.value,
    page: 当前页码.value,
    pageSize: 每页数量.value,
  });
  患者列表.value = 结果.items;
  可用预设标签.value = 结果.tagOptions;
  统计.value = 结果.summary;
  分页.value = { page: 结果.page, pageSize: 结果.pageSize, totalPages: 结果.totalPages };
  当前页码.value = 结果.page;
  外部数据状态.value = 结果.externalData;
  外部日报状态.value = 结果.reportData;
  await 同步地址栏();
}

async function 查看报告(患者: TenantPatient) {
  if (!患者.reportAvailable || !患者.latestReport) return;
  const 详情请求 = await 获取患者最新日报(患者.id);
  if (!详情请求.available || !详情请求.report) {
    操作错误.value = 详情请求.message || '暂无可用睡眠报告';
    await 加载患者列表();
    return;
  }
  await 同步地址栏();
  await 导航.push(报告路由(患者));
}

async function 加载页面() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const [工作区数据] = await Promise.all([获取机构工作区(), 加载患者列表()]);
    工作区.value = 工作区数据;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '患者档案页面加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

async function 执行列表操作(重置页码 = false) {
  操作错误.value = '';
  if (重置页码) 当前页码.value = 1;
  try {
    await 加载患者列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '患者列表加载失败，请稍后重试');
  }
}

async function 重试列表操作() {
  操作错误.value = '';
  await 执行列表操作(false);
}

async function 更改排序或每页数量() {
  await 执行列表操作(true);
}

async function 翻页(方向: -1 | 1) {
  const 目标页码 = 分页.value.page + 方向;
  if (目标页码 < 1 || 目标页码 > 分页.value.totalPages) return;
  当前页码.value = 目标页码;
  await 执行列表操作();
}

async function 移除当日报告筛选() {
  仅当日报告.value = false;
  await 执行列表操作(true);
}

async function 重置筛选() {
  仅当日报告.value = false;
  姓名筛选.value = '';
  手机号筛选.value = '';
  MAC筛选.value = '';
  设备关联筛选.value = 'all';
  连接状态筛选.value = 'all';
  预设标签筛选.value = '';
  患者排序.value = 'boundAt_desc';
  每页数量.value = 10;
  await 执行列表操作(true);
}

function 打开编辑(患者: TenantPatient) {
  编辑患者.value = 患者;
  编辑姓名.value = 患者.name;
  编辑备注.value = 患者.remark;
  编辑预设标签编号.value = 患者.presetTags.map((标签) => 标签.id);
  编辑自定义标签.value = [...患者.customTags];
  自定义标签输入.value = '';
  标签提示.value = '';
  标签错误.value = '';
  编辑错误.value = '';
  编辑提示.value = '';
  操作错误.value = '';
  操作提示.value = '';
  编辑抽屉打开.value = true;
}

function 清理编辑() {
  if (编辑抽屉打开.value) return;
  编辑患者.value = null;
  编辑预设标签编号.value = [];
  编辑自定义标签.value = [];
  自定义标签输入.value = '';
  标签提示.value = '';
  标签错误.value = '';
  编辑错误.value = '';
  编辑提示.value = '';
}

async function 请求关闭编辑(完成关闭 = () => { 编辑抽屉打开.value = false; }) {
  if (正在保存.value || 正在保存标签.value || 正在确认关闭.value) return;
  if (!编辑有修改.value) {
    完成关闭();
    return;
  }
  正在确认关闭.value = true;
  const 确认放弃 = await ElMessageBox.confirm('关闭后，尚未保存的资料或标签会丢失。', '放弃未保存的修改？', {
    customClass: 'admin-el-confirm',
    confirmButtonText: '放弃修改',
    cancelButtonText: '继续编辑',
    autofocus: false,
    closeOnClickModal: false,
  }).then(() => true, () => false);
  正在确认关闭.value = false;
  if (确认放弃) 完成关闭();
}

async function 打开档案抽屉(患者: TenantPatient) {
  档案抽屉显示.value = true;
  档案抽屉患者.value = 患者;
  档案抽屉加载.value = true;
  档案抽屉错误.value = '';
  try {
    const 结果 = await 获取机构患者详情(患者.id);
    档案抽屉患者.value = 结果.item;
  } catch (错误) {
    档案抽屉错误.value = 错误文本(错误, '患者档案加载失败，请稍后重试');
  } finally {
    档案抽屉加载.value = false;
  }
}

function 关闭档案抽屉() {
  档案抽屉显示.value = false;
  档案抽屉患者.value = null;
  档案抽屉加载.value = false;
  档案抽屉错误.value = '';
}

function 从档案抽屉编辑() {
  const 患者 = 档案抽屉患者.value;
  关闭档案抽屉();
  if (患者) 打开编辑(患者);
}

function 添加自定义标签() {
  标签提示.value = '';
  标签错误.value = '';
  const 名称 = 自定义标签输入.value.trim();
  if (!名称) {
    标签错误.value = '请输入自定义标签';
    return;
  }
  if (名称.length > 24) {
    标签错误.value = '自定义标签不能超过 24 个字符';
    return;
  }
  if (编辑自定义标签.value.includes(名称)) {
    标签错误.value = '该自定义标签已存在';
    return;
  }
  编辑自定义标签.value.push(名称);
  自定义标签输入.value = '';
}

function 移除自定义标签(名称: string) {
  编辑自定义标签.value = 编辑自定义标签.value.filter((标签) => 标签 !== 名称);
  标签提示.value = '';
  标签错误.value = '';
}

async function 保存患者标签() {
  if (!编辑患者.value || 正在保存.value || 正在保存标签.value) return;
  正在保存标签.value = true;
  标签提示.value = '';
  标签错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 结果 = await 更新机构患者标签(编辑患者.value.id, {
      presetTagIds: [...编辑预设标签编号.value],
      customTags: [...编辑自定义标签.value],
    });
    编辑患者.value = 结果.item;
    编辑预设标签编号.value = 结果.item.presetTags.map((标签) => 标签.id);
    编辑自定义标签.value = [...结果.item.customTags];
    自定义标签输入.value = '';
    编辑提示.value = '';
    标签提示.value = '患者标签已保存';
    await 加载患者列表();
  } catch (错误) {
    标签错误.value = 错误文本(错误, '患者标签保存失败，请稍后重试');
  } finally {
    正在保存标签.value = false;
  }
}

async function 保存患者() {
  if (!编辑患者.value || 正在保存.value || 正在保存标签.value) return;
  正在保存.value = true;
  编辑错误.value = '';
  编辑提示.value = '';
  操作错误.value = '';
  try {
    const 结果 = await 更新机构患者(编辑患者.value.id, {
      name: 编辑姓名.value.trim(),
      remark: 编辑备注.value.trim(),
    });
    编辑患者.value = 结果.item;
    编辑姓名.value = 结果.item.name;
    编辑备注.value = 结果.item.remark;
    if (标签有修改.value) 编辑提示.value = '基本资料已保存，标签尚未保存。';
    else 编辑抽屉打开.value = false;
    操作提示.value = '患者档案已保存';
    await 加载患者列表();
  } catch (错误) {
    const 文案 = 错误文本(错误, '患者档案保存失败，请稍后重试');
    if (编辑抽屉打开.value) 编辑错误.value = 文案;
    else 操作错误.value = 文案;
  } finally {
    正在保存.value = false;
  }
}

async function 请求删除患者(患者: TenantPatient) {
  if (正在删除编号.value !== null) return;
  const 已确认 = await ElMessageBox.confirm(
    `将移除「${患者.name || '未填写姓名'}」${患者.mobile ? `（${患者.mobile}）` : `（档案编号 ${患者.id}）`}的患者档案。历史异常、阅读记录、备注和审计日志会保留，设备不会从设备管理中移除。`,
    '删除患者档案',
    {
      customClass: 'admin-el-confirm admin-el-confirm-danger',
      confirmButtonText: '确认删除',
      cancelButtonText: '取消',
      autofocus: false,
      closeOnClickModal: false,
      type: 'warning',
    },
  ).then(() => true, () => false);
  if (已确认) await 删除患者(患者);
}

async function 删除患者(患者: TenantPatient) {
  if (正在删除编号.value !== null) return;
  正在删除编号.value = 患者.id;
  操作错误.value = '';
  操作提示.value = '';
  try {
    await 删除机构患者(患者.id);
    操作提示.value = `已删除患者 ${患者.id}，历史记录已保留`;
    if (编辑患者.value?.id === 患者.id) 编辑患者.value = null;
    if (档案抽屉患者.value?.id === 患者.id) 关闭档案抽屉();
    await 加载患者列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '患者档案删除失败，请稍后重试');
  } finally {
    正在删除编号.value = null;
  }
}

onMounted(加载页面);
</script>

<template>
  <div v-if="正在加载" class="panel state-box workbench-state-panel" role="status" aria-live="polite">
    <span class="loading-indicator" aria-hidden="true"></span>
    <strong>正在加载患者档案…</strong>
    <span class="helper-text">正在读取本机构患者、设备关联和报告状态</span>
  </div>

  <div v-else-if="加载错误" class="panel state-box workbench-state-panel">
    <div class="empty-mark" aria-hidden="true">!</div>
    <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
    <p class="helper-text">页面未显示正常零值，请确认服务恢复后重试。</p>
    <AdminButton class="button button-primary" type="button" @click="加载页面">重新加载</AdminButton>
  </div>

  <section v-else class="page-section patient-management-page admin-patient-page">
    <header class="page-heading patient-page-heading">
      <div>
        <p class="eyebrow">患者全周期档案</p>
        <h1>患者档案</h1>
        <p class="helper-text">
          {{
            是机构管理员
              ? '查找、筛选并维护本机构患者姓名、备注与标签；手机号由设备侧绑定同步，始终只读。'
              : '当前仅可只读查看本机构患者档案、设备状态与报告入口，不提供任何写入操作。'
          }}
        </p>
      </div>
      <span class="read-only-chip">{{ 是机构管理员 ? '可维护档案' : '只读查看' }}</span>
    </header>

    <div class="patient-notice-stack" aria-live="polite">
      <div
        v-if="外部数据状态?.status === 'unavailable'"
        class="alert alert-warning patient-notice"
        role="alert"
      >
        {{ 外部数据状态.message || '外部设备数据暂时不可用，连接状态暂显示为未知' }}
      </div>
      <div
        v-if="外部日报状态?.status === 'unavailable'"
        class="alert alert-warning patient-notice"
        role="alert"
      >
        {{ 外部日报状态.message || '外部日报数据暂时不可用，请稍后重试' }}
      </div>
      <div v-if="操作提示" class="alert alert-success patient-notice" role="status">
        {{ 操作提示 }}
      </div>
      <div v-if="操作错误" class="patient-operation-error">
        <div class="alert alert-error patient-notice" role="alert">{{ 操作错误 }}</div>
        <AdminButton class="button button-secondary" type="button" @click="重试列表操作">重试加载</AdminButton>
      </div>
    </div>

    <section class="panel patient-list-panel">
      <div class="patient-summary" aria-label="患者统计">
        <span>总数 {{ 统计.total }}</span>
        <span>关联设备 {{ 统计.linked }}</span>
        <span>未关联设备 {{ 统计.unlinked }}</span>
      </div>

      <div class="patient-filters" aria-label="患者筛选和排序">
        <div class="patient-filter-field">
          <label for="patient-filter-name">按姓名筛选</label>
          <AdminInput id="patient-filter-name" v-model="姓名筛选" type="search" />
        </div>
        <div class="patient-filter-field">
          <label for="patient-filter-mobile">按手机号筛选</label>
          <AdminInput id="patient-filter-mobile" v-model="手机号筛选" type="search" />
        </div>
        <div class="patient-filter-field">
          <label for="patient-filter-mac">按 MAC 筛选</label>
          <AdminInput id="patient-filter-mac" v-model="MAC筛选" type="search" />
        </div>
        <div class="patient-filter-field">
          <label for="patient-filter-link">设备关联</label>
          <AdminSelect id="patient-filter-link" v-model="设备关联筛选">
            <AdminOption value="all" label="全部" />
            <AdminOption value="linked" label="已关联设备" />
            <AdminOption value="unlinked" label="未关联设备" />
          </AdminSelect>
        </div>
        <div class="patient-filter-field">
          <label for="patient-filter-online">连接状态</label>
          <AdminSelect id="patient-filter-online" v-model="连接状态筛选">
            <AdminOption value="all" label="全部" />
            <AdminOption value="online" label="在线" />
            <AdminOption value="offline" label="离线" />
            <AdminOption value="unknown" label="未知" />
          </AdminSelect>
        </div>
        <div class="patient-filter-field">
          <label for="patient-filter-preset-tag">按预设标签筛选</label>
          <AdminSelect id="patient-filter-preset-tag" v-model="预设标签筛选">
            <AdminOption value="" label="全部" />
            <AdminOption v-for="标签 in 可用预设标签" :key="标签.id" :value="标签.id" :label="标签.name" />
          </AdminSelect>
        </div>
        <div class="patient-filter-field">
          <label for="patient-sort">患者排序</label>
          <AdminSelect id="patient-sort" v-model="患者排序" @change="更改排序或每页数量">
            <AdminOption value="boundAt_desc" label="默认：绑定时间降序" />
            <AdminOption value="name_asc" label="姓名升序" />
            <AdminOption value="name_desc" label="姓名降序" />
            <AdminOption value="recentScore_desc" label="最近评分从高到低" />
            <AdminOption value="recentScore_asc" label="最近评分从低到高" />
          </AdminSelect>
        </div>
        <div class="patient-filter-field">
          <label for="patient-page-size">每页数量</label>
          <AdminSelect id="patient-page-size" v-model.number="每页数量" @change="更改排序或每页数量">
            <AdminOption :value="2" label="2" />
            <AdminOption :value="5" label="5" />
            <AdminOption :value="10" label="10" />
            <AdminOption :value="20" label="20" />
          </AdminSelect>
        </div>
        <div class="patient-filter-actions">
          <AdminButton class="button button-primary" type="button" @click="执行列表操作(true)">查询</AdminButton>
          <AdminButton class="button button-secondary" type="button" @click="重置筛选">重置筛选</AdminButton>
        </div>
      </div>

      <div v-if="仅当日报告" aria-label="已启用筛选">
        <AdminButton class="button button-secondary" type="button" aria-label="移除当日有报告筛选" @click="移除当日报告筛选">
          当日有报告 <span aria-hidden="true">×</span>
        </AdminButton>
      </div>

      <div class="table-wrap patient-table-wrap">
        <table class="data-table patient-table" aria-label="患者列表">
          <thead>
            <tr>
              <th scope="col">患者</th>
              <th scope="col">标签</th>
              <th scope="col">备注</th>
              <th scope="col">设备</th>
              <th scope="col">连接状态</th>
              <th scope="col">最近报告</th>
              <th scope="col">绑定时间</th>
              <th v-if="是机构管理员" scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="患者 in 患者列表" :key="患者.id">
              <td class="patient-identity-cell">
                <button
                  class="patient-name-button"
                  type="button"
                  :title="患者.name || '未填写姓名'"
                  @click="打开档案抽屉(患者)"
                >
                  {{ 患者.name || '未填写姓名' }}
                </button>
                <span class="patient-mobile-readonly">{{ 患者.mobile || '—' }}</span>
                <span v-if="患者.isPlaceholder" class="table-subtext">空白占位</span>
              </td>
              <td class="patient-tags-cell">
                <template v-if="患者.presetTags.length || 患者.customTags.length">
                  <div class="patient-tag-list">
                    <template v-for="标签 in 患者标签预览(患者).可见" :key="标签.key">
                      <span
                        v-if="标签.kind === 'preset'"
                        class="tag-color-badge patient-preview-tag"
                        :class="`tag-color-${标签.color}`"
                        :title="标签.name"
                      >
                        {{ 标签.name }}
                      </span>
                      <span
                        v-else
                        class="patient-custom-tag-chip patient-preview-tag"
                        :title="标签.name"
                      >
                        {{ 标签.name }}
                      </span>
                    </template>
                    <span
                      v-if="患者标签预览(患者).剩余 > 0"
                      class="patient-tag-more"
                      :title="患者标签预览(患者).隐藏名称"
                      :aria-label="`还有 ${患者标签预览(患者).剩余} 个标签：${患者标签预览(患者).隐藏名称}`"
                    >
                      +{{ 患者标签预览(患者).剩余 }}
                    </span>
                  </div>
                </template>
                <span v-else class="table-subtext">—</span>
              </td>
              <td>
                <span class="patient-remark-preview" :title="患者.remark || '—'">
                  {{ 患者.remark || '—' }}
                </span>
              </td>
              <td class="patient-device-cell">
                <span class="status-badge" :class="患者.deviceLinked ? 'status-enabled' : 'status-unknown'">
                  {{ 患者.deviceLinked ? '已关联' : '未关联' }}
                </span>
                <span class="table-subtext">{{ 患者.deviceMac || '—' }}</span>
              </td>
              <td>
                <span class="status-badge" :class="在线状态样式(患者.onlineStatus)">
                  {{ 在线状态文本(患者.onlineStatus) }}
                </span>
              </td>
              <td class="patient-report-cell">
                <template v-if="患者.reportAvailable && 患者.latestReport">
                  <span class="strong-cell">{{ 日报评分文本(患者) }}</span>
                  <span class="table-subtext">{{ 患者.latestReport.date }}</span>
                  <button class="text-button" type="button" @click="查看报告(患者)">
                    查看报告
                  </button>
                </template>
                <template v-else>
                  <span class="strong-cell">--</span>
                  <span class="table-subtext">{{ 日报提示(患者) }}</span>
                  <button class="text-button" type="button" disabled>查看报告</button>
                </template>
              </td>
              <td>{{ 绑定日期(患者.boundAt) }}</td>
              <td v-if="是机构管理员" class="patient-row-actions">
                <button class="text-button" type="button" @click="打开编辑(患者)">编辑</button>
                <ElDropdown trigger="click" popper-class="admin-el-popover" @command="请求删除患者(患者)">
                  <button class="text-button admin-row-more" type="button" aria-label="更多操作" :disabled="正在删除编号 === 患者.id">
                    <AppIcon name="more" />
                  </button>
                  <template #dropdown>
                    <ElDropdownMenu>
                      <ElDropdownItem class="admin-el-delete" command="delete">删除</ElDropdownItem>
                    </ElDropdownMenu>
                  </template>
                </ElDropdown>
              </td>
            </tr>
            <tr v-if="!患者列表.length">
              <td :colspan="是机构管理员 ? 8 : 7" class="empty-cell">
                <div class="patient-empty-cell">
                  <strong>暂无符合条件的患者档案</strong>
                  <span class="helper-text">可调整筛选条件，或点击上方“重置筛选”恢复全部患者。</span>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div class="patient-pagination" aria-label="患者分页">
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

  <ElDrawer
    v-if="是机构管理员"
    v-model="编辑抽屉打开"
    title="编辑患者档案"
    class="admin-el-drawer"
    modal-class="admin-el-scrim"
    :size="'min(100%, 560px)'"
    :close-on-click-modal="false"
    :close-on-press-escape="!正在确认关闭"
    :before-close="请求关闭编辑"
    append-to-body
    destroy-on-close
    @open-auto-focus="编辑姓名输入?.focus()"
    @closed="清理编辑"
  >
    <template v-if="编辑患者" #header="{ titleId }">
      <div class="admin-patient-drawer-title">
        <h2 :id="titleId">编辑患者档案</h2>
        <p>{{ 编辑患者.name || '未填写姓名' }}</p>
      </div>
    </template>
    <div v-if="编辑患者" class="admin-patient-form">
      <form class="admin-patient-fields" @submit.prevent="保存患者">
        <div class="field">
          <label for="patient-edit-name">患者姓名</label>
          <ElInput id="patient-edit-name" ref="编辑姓名输入" v-model="编辑姓名" />
        </div>
        <p class="admin-patient-readonly">手机号（只读）：{{ 编辑患者.mobile || '—' }}</p>
        <div class="field">
          <label for="patient-edit-remark">备注</label>
          <ElInput id="patient-edit-remark" v-model="编辑备注" type="textarea" :rows="3" />
        </div>
        <div v-if="编辑错误" class="alert alert-error" role="alert">{{ 编辑错误 }}</div>
        <div v-if="编辑提示" class="alert alert-success" role="status">{{ 编辑提示 }}</div>
      </form>
      <section class="patient-tag-editor" aria-label="患者标签">
        <div>
          <h3>患者标签</h3>
          <p class="helper-text">预设标签可多选；自定义标签仅属于当前患者，最多 24 个字符。</p>
        </div>
        <fieldset class="patient-preset-tag-options">
          <legend>本机构预设标签</legend>
          <p v-if="!可用预设标签.length" class="helper-text">当前没有可选择的启用标签</p>
          <label v-for="标签 in 可用预设标签" :key="标签.id" class="patient-tag-option">
            <input v-model="编辑预设标签编号" type="checkbox" :value="标签.id" />
            <span class="tag-color-badge" :class="`tag-color-${标签.color}`">{{ 标签.name }}</span>
          </label>
        </fieldset>
        <div class="patient-custom-tag-editor">
          <label for="patient-custom-tag">自定义标签</label>
          <div class="patient-custom-tag-input-row">
            <ElInput
              id="patient-custom-tag"
              v-model="自定义标签输入"
              type="text"
              maxlength="24"
              placeholder="输入当前患者专属标签"
              @keyup.enter="添加自定义标签"
            />
            <ElButton @click="添加自定义标签">添加自定义标签</ElButton>
          </div>
          <div v-if="编辑自定义标签.length" class="patient-custom-tag-list" aria-label="当前患者自定义标签">
            <span v-for="名称 in 编辑自定义标签" :key="名称" class="patient-custom-tag-chip">
              <span>{{ 名称 }}</span>
              <button
                type="button"
                :aria-label="`移除自定义标签 ${名称}`"
                @click="移除自定义标签(名称)"
              >
                移除
              </button>
            </span>
          </div>
        </div>
        <div v-if="标签错误" class="field-error" role="alert">{{ 标签错误 }}</div>
        <div v-if="标签提示" class="alert alert-success" role="status">{{ 标签提示 }}</div>
        <div class="patient-edit-actions">
          <ElButton type="primary" plain :loading="正在保存标签" :disabled="正在保存" @click="保存患者标签">保存标签</ElButton>
        </div>
      </section>
    </div>
    <template #footer>
      <ElButton :disabled="正在保存 || 正在保存标签" @click="请求关闭编辑()">取消</ElButton>
      <ElButton type="primary" :loading="正在保存" :disabled="正在保存标签" @click="保存患者">保存资料</ElButton>
    </template>
  </ElDrawer>

  <PatientProfileDrawer
    v-if="档案抽屉显示"
    :patient="档案抽屉患者"
    :loading="档案抽屉加载"
    :error="档案抽屉错误"
    :can-edit="是机构管理员"
    :report-to="档案抽屉患者 ? 报告路由(档案抽屉患者) : undefined"
    @close="关闭档案抽屉"
    @edit="从档案抽屉编辑"
  />
</template>
