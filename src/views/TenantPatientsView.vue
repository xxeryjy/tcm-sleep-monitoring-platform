<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  ApiError,
  删除机构患者,
  更新机构患者,
  更新机构患者标签,
  获取机构工作区,
  获取机构患者列表,
  获取患者最新日报,
} from '../api';
import { 当前用户 } from '../auth';
import type {
  ExternalDataState,
  ExternalOnlineStatus,
  PatientDeviceLinkFilter,
  PatientPresetTag,
  PatientOnlineFilter,
  PatientSort,
  TenantPatient,
  TenantPatientSummary,
  TenantWorkspaceResponse,
} from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 患者列表 = ref<TenantPatient[]>([]);
const 可用预设标签 = ref<PatientPresetTag[]>([]);
const 统计 = ref<TenantPatientSummary>({ total: 0, linked: 0, unlinked: 0 });
const 分页 = ref({ page: 1, pageSize: 10, totalPages: 1 });
const 外部数据状态 = ref<ExternalDataState | null>(null);
const 外部日报状态 = ref<ExternalDataState | null>(null);
const 报告入口提示 = ref('');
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
const 免责声明 = '监测数据仅供参考，不作为临床诊断依据';
const 页码文本 = computed(() => `第 ${分页.value.page} / ${分页.value.totalPages} 页`);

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
  if (患者.reportMessage) return 患者.reportMessage;
  if (外部日报状态.value?.status === 'unavailable') return '日报数据暂不可用';
  return '暂无日报';
}

function 绑定日期(绑定时间: string | null) {
  return 绑定时间 ? 绑定时间.slice(0, 10) : '—';
}

async function 加载患者列表() {
  const 结果 = await 获取机构患者列表({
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
}

async function 查看报告(患者: TenantPatient) {
  报告入口提示.value = '';
  if (!患者.reportAvailable || !患者.latestReport) return;
  try {
    const 结果 = await 获取患者最新日报(患者.id);
    if (!结果.available || !结果.report) {
      报告入口提示.value = 结果.message || '暂无日报';
      await 加载患者列表();
      return;
    }
    报告入口提示.value = `已读取 ${结果.report.date} 日报，${结果.report.score} 分；报告详情页尚未开放`;
  } catch (错误) {
    报告入口提示.value = 错误文本(错误, '睡眠日报读取失败，请稍后重试');
  }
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

async function 更改排序或每页数量() {
  await 执行列表操作(true);
}

async function 翻页(方向: -1 | 1) {
  const 目标页码 = 分页.value.page + 方向;
  if (目标页码 < 1 || 目标页码 > 分页.value.totalPages) return;
  当前页码.value = 目标页码;
  await 执行列表操作();
}

async function 重置筛选() {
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
  操作错误.value = '';
  操作提示.value = '';
}

function 取消编辑() {
  编辑患者.value = null;
  编辑预设标签编号.value = [];
  编辑自定义标签.value = [];
  自定义标签输入.value = '';
  标签提示.value = '';
  标签错误.value = '';
  操作错误.value = '';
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
  if (!编辑患者.value) return;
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
    标签提示.value = '患者标签已保存';
    await 加载患者列表();
  } catch (错误) {
    标签错误.value = 错误文本(错误, '患者标签保存失败，请稍后重试');
  } finally {
    正在保存标签.value = false;
  }
}

async function 保存患者() {
  if (!编辑患者.value) return;
  正在保存.value = true;
  操作错误.value = '';
  try {
    await 更新机构患者(编辑患者.value.id, {
      name: 编辑姓名.value.trim(),
      remark: 编辑备注.value.trim(),
    });
    编辑患者.value = null;
    操作提示.value = '患者档案已保存';
    await 加载患者列表();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '患者档案保存失败，请稍后重试');
  } finally {
    正在保存.value = false;
  }
}

async function 删除患者(患者: TenantPatient) {
  正在删除编号.value = 患者.id;
  操作错误.value = '';
  操作提示.value = '';
  try {
    await 删除机构患者(患者.id);
    操作提示.value = `已删除患者 ${患者.id}，历史记录已保留`;
    if (编辑患者.value?.id === 患者.id) 编辑患者.value = null;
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
  <div class="app-shell tenant-shell">
    <header class="topbar">
      <div class="brand" aria-label="机构品牌">
        <img
          v-if="工作区"
          class="tenant-brand-logo"
          :src="工作区.tenant.logoUrl"
          :alt="`${工作区.tenant.shortName} Logo`"
        />
        <span v-else class="brand-seal" aria-hidden="true">机</span>
        <span class="brand-copy">
          <strong>{{ 工作区 ? `${工作区.tenant.shortName}睡眠监护` : '机构睡眠监护' }}</strong>
          <small>机构管理端</small>
        </span>
      </div>

      <nav class="main-nav" aria-label="机构主导航">
        <RouterLink to="/tenant">机构工作台</RouterLink>
        <RouterLink to="/tenant/devices">设备管理</RouterLink>
        <RouterLink to="/tenant/patients">患者管理</RouterLink>
        <RouterLink to="/tenant/abnormal-events">异常事件</RouterLink>
        <RouterLink v-if="是机构管理员" to="/tenant/accounts">账号管理</RouterLink>
      </nav>

      <div class="account-chip" aria-label="当前登录账号">
        <span class="account-mark" aria-hidden="true">{{ 是机构管理员 ? '机' : '只' }}</span>
        <span>{{ 当前用户?.mobile || 当前用户?.username || '' }}</span>
        <span v-if="!是机构管理员" class="read-only-chip">只读账号</span>
      </div>
    </header>

    <main class="workspace tenant-workspace">
      <div v-if="正在加载" class="panel state-box">正在加载患者档案…</div>

      <div v-else-if="加载错误" class="panel state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载页面">重新加载</button>
      </div>

      <section v-else class="page-section">
        <header class="page-heading">
          <div>
            <p class="eyebrow">患者全周期档案</p>
            <h1>患者档案</h1>
            <p class="helper-text">
              {{
                是机构管理员
                  ? '维护患者姓名、备注和标签，按本机构预设标签筛选患者；手机号由设备侧绑定同步，只读展示。'
                  : '当前账号仅可只读查看本机构患者档案与标签。'
              }}
            </p>
          </div>
        </header>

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
        <div v-if="报告入口提示" class="alert alert-success patient-notice" role="status">
          {{ 报告入口提示 }}
        </div>
        <div v-if="操作提示" class="alert alert-success patient-notice" role="status">
          {{ 操作提示 }}
        </div>
        <div v-if="操作错误" class="alert alert-error patient-notice" role="alert">
          {{ 操作错误 }}
        </div>

        <section
          v-if="是机构管理员 && 编辑患者"
          class="panel patient-edit-panel"
          aria-label="编辑患者档案"
        >
          <div class="patient-edit-heading">
            <div>
              <p class="eyebrow">档案维护</p>
              <h2>编辑患者档案</h2>
            </div>
            <button class="text-button" type="button" @click="取消编辑">关闭</button>
          </div>
          <div class="patient-edit-grid">
            <div class="form-field">
              <label for="patient-edit-name">患者姓名</label>
              <input id="patient-edit-name" v-model="编辑姓名" type="text" />
            </div>
            <div class="form-field">
              <span class="field-label">手机号</span>
              <p class="readonly-value">手机号（只读）：{{ 编辑患者.mobile || '—' }}</p>
            </div>
            <div class="form-field patient-edit-remark">
              <label for="patient-edit-remark">备注</label>
              <textarea id="patient-edit-remark" v-model="编辑备注" rows="3"></textarea>
            </div>
          </div>
          <div class="patient-edit-actions">
            <button class="button" type="button" :disabled="正在保存" @click="保存患者">
              {{ 正在保存 ? '正在保存…' : '保存' }}
            </button>
            <button class="button button-secondary" type="button" :disabled="正在保存" @click="取消编辑">
              取消
            </button>
          </div>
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
                <input
                  id="patient-custom-tag"
                  v-model="自定义标签输入"
                  type="text"
                  maxlength="24"
                  placeholder="输入当前患者专属标签"
                  @keyup.enter="添加自定义标签"
                />
                <button class="button button-secondary" type="button" @click="添加自定义标签">
                  添加自定义标签
                </button>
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
              <button class="button" type="button" :disabled="正在保存标签" @click="保存患者标签">
                {{ 正在保存标签 ? '正在保存…' : '保存标签' }}
              </button>
            </div>
          </section>
        </section>

        <section class="panel patient-list-panel">
          <div class="patient-summary" aria-label="患者统计">
            <span>总数 {{ 统计.total }}</span>
            <span>关联设备 {{ 统计.linked }}</span>
            <span>未关联设备 {{ 统计.unlinked }}</span>
          </div>

          <div class="patient-filters" aria-label="患者筛选和排序">
            <div class="patient-filter-field">
              <label for="patient-filter-name">按姓名筛选</label>
              <input id="patient-filter-name" v-model="姓名筛选" type="search" />
            </div>
            <div class="patient-filter-field">
              <label for="patient-filter-mobile">按手机号筛选</label>
              <input id="patient-filter-mobile" v-model="手机号筛选" type="search" />
            </div>
            <div class="patient-filter-field">
              <label for="patient-filter-mac">按 MAC 筛选</label>
              <input id="patient-filter-mac" v-model="MAC筛选" type="search" />
            </div>
            <div class="patient-filter-field">
              <label for="patient-filter-link">设备关联</label>
              <select id="patient-filter-link" v-model="设备关联筛选">
                <option value="all">全部</option>
                <option value="linked">已关联设备</option>
                <option value="unlinked">未关联设备</option>
              </select>
            </div>
            <div class="patient-filter-field">
              <label for="patient-filter-online">连接状态</label>
              <select id="patient-filter-online" v-model="连接状态筛选">
                <option value="all">全部</option>
                <option value="online">在线</option>
                <option value="offline">离线</option>
                <option value="unknown">未知</option>
              </select>
            </div>
            <div class="patient-filter-field">
              <label for="patient-filter-preset-tag">按预设标签筛选</label>
              <select id="patient-filter-preset-tag" v-model="预设标签筛选">
                <option value="">全部</option>
                <option v-for="标签 in 可用预设标签" :key="标签.id" :value="标签.id">
                  {{ 标签.name }}
                </option>
              </select>
            </div>
            <div class="patient-filter-field">
              <label for="patient-sort">患者排序</label>
              <select id="patient-sort" v-model="患者排序" @change="更改排序或每页数量">
                <option value="boundAt_desc">默认：绑定时间降序</option>
                <option value="name_asc">姓名升序</option>
                <option value="name_desc">姓名降序</option>
                <option value="recentScore_desc">最近评分从高到低</option>
                <option value="recentScore_asc">最近评分从低到高</option>
              </select>
            </div>
            <div class="patient-filter-field">
              <label for="patient-page-size">每页数量</label>
              <select id="patient-page-size" v-model.number="每页数量" @change="更改排序或每页数量">
                <option :value="2">2</option>
                <option :value="5">5</option>
                <option :value="10">10</option>
                <option :value="20">20</option>
              </select>
            </div>
            <div class="patient-filter-actions">
              <button class="button" type="button" @click="执行列表操作(true)">查询</button>
              <button class="button button-secondary" type="button" @click="重置筛选">重置筛选</button>
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table patient-table" aria-label="患者列表">
              <thead>
                <tr>
                  <th scope="col">姓名</th>
                  <th scope="col">手机号</th>
                  <th scope="col">备注</th>
                  <th scope="col">标签</th>
                  <th scope="col">设备关联</th>
                  <th scope="col">设备 MAC</th>
                  <th scope="col">连接状态</th>
                  <th scope="col">最近评分</th>
                  <th scope="col">绑定时间</th>
                  <th v-if="是机构管理员" scope="col">操作</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="患者 in 患者列表" :key="患者.id">
                  <td>
                    <span class="strong-cell">{{ 患者.name || '未填写姓名' }}</span>
                    <span v-if="患者.isPlaceholder" class="table-subtext">空白占位</span>
                  </td>
                  <td>{{ 患者.mobile || '—' }}</td>
                  <td>{{ 患者.remark || '—' }}</td>
                  <td class="patient-tags-cell">
                    <div v-if="患者.presetTags.length || 患者.customTags.length" class="patient-tag-list">
                      <span
                        v-for="标签 in 患者.presetTags"
                        :key="`preset-${标签.id}`"
                        class="tag-color-badge"
                        :class="`tag-color-${标签.color}`"
                      >
                        {{ 标签.name }}
                      </span>
                      <span v-for="名称 in 患者.customTags" :key="`custom-${名称}`" class="patient-custom-tag-chip">
                        {{ 名称 }}
                      </span>
                    </div>
                    <span v-else>—</span>
                  </td>
                  <td>{{ 患者.deviceLinked ? '已关联' : '未关联' }}</td>
                  <td>{{ 患者.deviceMac || '—' }}</td>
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
                    <button
                      class="text-button danger-text"
                      type="button"
                      :disabled="正在删除编号 === 患者.id"
                      @click="删除患者(患者)"
                    >
                      {{ 正在删除编号 === 患者.id ? '正在删除…' : '删除' }}
                    </button>
                  </td>
                </tr>
                <tr v-if="!患者列表.length">
                  <td :colspan="是机构管理员 ? 10 : 9" class="empty-cell">暂无符合条件的患者档案</td>
                </tr>
              </tbody>
            </table>
          </div>

          <div class="patient-pagination" aria-label="患者分页">
            <span>{{ 页码文本 }}</span>
            <button
              class="button button-secondary"
              type="button"
              :disabled="分页.page <= 1"
              @click="翻页(-1)"
            >
              上一页
            </button>
            <button
              class="button button-secondary"
              type="button"
              :disabled="分页.page >= 分页.totalPages"
              @click="翻页(1)"
            >
              下一页
            </button>
          </div>
        </section>
      </section>
    </main>

    <footer class="tenant-disclaimer" role="note">
      <span aria-hidden="true">!</span>
      {{ 免责声明 }}
    </footer>
  </div>
</template>
