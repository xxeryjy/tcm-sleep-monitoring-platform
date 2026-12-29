<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  ApiError,
  创建机构普通账号,
  获取平台机构账号列表,
  获取机构账号列表,
  更新机构账号,
  重置机构账号密码,
  设置机构账号平台停用,
} from '../api';
import { 当前用户 } from '../auth';
import type { AccountStatus, TenantAccount, TenantAccountFilters } from '../types';

const props = withDefaults(
  defineProps<{
    mode: 'institution' | 'platform';
    tenantId?: number;
    canManagePlatform?: boolean;
  }>(),
  {
    tenantId: 0,
    canManagePlatform: false,
  },
);

const 状态名称: Record<AccountStatus, string> = {
  enabled: '启用',
  disabled: '停用',
};
const 角色名称: Record<TenantAccount['role'], string> = {
  tenant_admin: '机构管理员',
  tenant_viewer: '普通只读账号',
};

const 状态筛选 = ref<AccountStatus | 'all'>('all');
const 关键词 = ref('');
const 角色筛选 = ref<TenantAccount['role'] | 'all'>('all');
const 创建日期 = ref('');
const 页码 = ref(1);
const 每页数量 = 10;
const 账号列表 = ref<TenantAccount[]>([]);
const 总数 = ref(0);
const 总页数 = ref(1);
const 正在加载 = ref(true);
const 正在操作 = ref(false);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作提示 = ref('');

const 创建对话框显示 = ref(false);
const 创建手机号 = ref('');
const 创建错误 = ref('');
const 编辑目标 = ref<TenantAccount | null>(null);
const 编辑手机号 = ref('');
const 编辑错误 = ref('');
const 重置目标 = ref<TenantAccount | null>(null);
const 重置错误 = ref('');

const 是平台模式 = computed(() => props.mode === 'platform');
const 是本人 = (账号: TenantAccount) => !是平台模式.value && 账号.id === 当前用户.value?.id;
const 当前页平台停用数 = computed(() => 账号列表.value.filter((账号) => 账号.platformDisabled).length);

function 错误文本(错误: unknown, 默认文本: string) {
  return 错误 instanceof ApiError ? 错误.message : 默认文本;
}

async function 加载账号() {
  正在加载.value = true;
  加载错误.value = '';
  const 筛选: TenantAccountFilters = {
    status: 状态筛选.value,
    keyword: 关键词.value.trim(),
    role: 角色筛选.value,
    createdDate: 创建日期.value,
    page: 页码.value,
    pageSize: 每页数量,
  };
  try {
    const 结果 = 是平台模式.value
      ? await 获取平台机构账号列表(props.tenantId, 筛选)
      : await 获取机构账号列表(筛选);
    账号列表.value = 结果.items;
    总数.value = 结果.total;
    页码.value = 结果.page;
    总页数.value = 结果.totalPages;
  } catch (错误) {
    加载错误.value = 错误文本(错误, '机构账号加载失败，请稍后重试');
  } finally {
    正在加载.value = false;
  }
}

async function 查询账号() {
  页码.value = 1;
  await 加载账号();
}

async function 重置筛选() {
  状态筛选.value = 'all';
  关键词.value = '';
  角色筛选.value = 'all';
  创建日期.value = '';
  页码.value = 1;
  await 加载账号();
}

async function 切换状态筛选(状态: AccountStatus | 'all') {
  状态筛选.value = 状态;
  页码.value = 1;
  await 加载账号();
}

async function 翻页(方向: number) {
  const 目标页码 = 页码.value + 方向;
  if (目标页码 < 1 || 目标页码 > 总页数.value) return;
  页码.value = 目标页码;
  await 加载账号();
}

function 打开创建对话框() {
  创建手机号.value = '';
  创建错误.value = '';
  操作错误.value = '';
  创建对话框显示.value = true;
}

async function 提交创建() {
  创建错误.value = '';
  const 手机号 = 创建手机号.value.trim();
  if (!/^1[3-9]\d{9}$/.test(手机号)) {
    创建错误.value = '请输入正确的 11 位手机号';
    return;
  }
  正在操作.value = true;
  try {
    await 创建机构普通账号(手机号);
    创建对话框显示.value = false;
    操作提示.value = '普通账号创建成功，初始密码为 888888，首次登录后必须修改密码';
    await 加载账号();
  } catch (错误) {
    创建错误.value = 错误文本(错误, '普通账号创建失败，请稍后重试');
  } finally {
    正在操作.value = false;
  }
}

function 打开编辑对话框(账号: TenantAccount) {
  编辑目标.value = 账号;
  编辑手机号.value = 账号.mobile;
  编辑错误.value = '';
  操作错误.value = '';
}

async function 提交编辑() {
  const 账号 = 编辑目标.value;
  if (!账号) return;
  编辑错误.value = '';
  const 手机号 = 编辑手机号.value.trim();
  if (!/^1[3-9]\d{9}$/.test(手机号)) {
    编辑错误.value = '请输入正确的 11 位手机号';
    return;
  }
  正在操作.value = true;
  try {
    await 更新机构账号(账号.id, { mobile: 手机号 });
    编辑目标.value = null;
    操作提示.value = '账号信息已更新';
    await 加载账号();
  } catch (错误) {
    编辑错误.value = 错误文本(错误, '账号信息更新失败，请稍后重试');
  } finally {
    正在操作.value = false;
  }
}

async function 切换启停(账号: TenantAccount) {
  const 目标状态: AccountStatus = 账号.status === 'enabled' ? 'disabled' : 'enabled';
  正在操作.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    await 更新机构账号(账号.id, { status: 目标状态 });
    操作提示.value = 目标状态 === 'disabled' ? '账号已停用，现有登录已失效' : '账号已启用';
    await 加载账号();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '账号状态更新失败，请稍后重试');
  } finally {
    正在操作.value = false;
  }
}

function 打开重置对话框(账号: TenantAccount) {
  重置目标.value = 账号;
  重置错误.value = '';
  操作错误.value = '';
  操作提示.value = '';
}

async function 确认重置() {
  const 账号 = 重置目标.value;
  if (!账号) return;
  重置错误.value = '';
  正在操作.value = true;
  try {
    await 重置机构账号密码(账号.id);
    重置目标.value = null;
    操作提示.value = '密码已重置为 888888，原登录已失效';
    await 加载账号();
  } catch (错误) {
    重置错误.value = 错误文本(错误, '密码重置失败，请稍后重试');
  } finally {
    正在操作.value = false;
  }
}

async function 切换平台停用(账号: TenantAccount) {
  if (!props.canManagePlatform) return;
  正在操作.value = true;
  操作错误.value = '';
  操作提示.value = '';
  try {
    const 目标停用 = !账号.platformDisabled;
    await 设置机构账号平台停用(props.tenantId, 账号.id, 目标停用);
    操作提示.value = 目标停用 ? '账号已由平台停用，现有登录已失效' : '平台停用已取消';
    await 加载账号();
  } catch (错误) {
    操作错误.value = 错误文本(错误, '平台停用状态更新失败，请稍后重试');
  } finally {
    正在操作.value = false;
  }
}

onMounted(加载账号);
</script>

<template>
  <div class="tenant-account-directory governance-account-directory" :aria-label="是平台模式 ? '平台机构账号管理' : '机构账号管理'">
    <section class="governance-summary account-governance-summary" aria-label="账号概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>当前结果</span>
        <strong>账号总数 {{ 总数 }}</strong>
        <small>共 {{ 总页数 }} 页可翻阅</small>
      </article>
      <article class="governance-summary-card">
        <span>本页展示</span>
        <strong>本页 {{ 账号列表.length }}</strong>
        <small>每页 {{ 每页数量 }} 个账号</small>
      </article>
      <article class="governance-summary-card">
        <span>平台治理</span>
        <strong>平台停用 {{ 当前页平台停用数 }}</strong>
        <small>平台停用优先级始终有效</small>
      </article>
    </section>

    <div class="patient-notice-stack" aria-live="polite">
      <div v-if="操作提示" class="alert alert-success" role="status">{{ 操作提示 }}</div>
      <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>
    </div>

    <div class="account-toolbar">
      <div class="filter-tabs" role="tablist" aria-label="账号状态筛选">
        <button
          type="button"
          role="tab"
          :aria-selected="状态筛选 === 'all'"
          :class="{ active: 状态筛选 === 'all' }"
          @click="切换状态筛选('all')"
        >
          全部
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="状态筛选 === 'enabled'"
          :class="{ active: 状态筛选 === 'enabled' }"
          @click="切换状态筛选('enabled')"
        >
          启用
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="状态筛选 === 'disabled'"
          :class="{ active: 状态筛选 === 'disabled' }"
          @click="切换状态筛选('disabled')"
        >
          停用
        </button>
      </div>
      <button
        v-if="!是平台模式"
        class="button button-primary"
        type="button"
        @click="打开创建对话框"
      >
        创建普通账号
      </button>
    </div>

    <form class="account-filters" @submit.prevent="查询账号">
      <div class="account-filter-field account-filter-keyword">
        <label for="account-filter-keyword">关键词</label>
        <input
          id="account-filter-keyword"
          v-model="关键词"
          type="search"
          placeholder="请输入账号手机号"
        />
      </div>
      <div class="account-filter-field">
        <label for="account-filter-role">角色</label>
        <select id="account-filter-role" v-model="角色筛选">
          <option value="all">全部角色</option>
          <option value="tenant_admin">机构管理员</option>
          <option value="tenant_viewer">普通只读账号</option>
        </select>
      </div>
      <div class="account-filter-field">
        <label for="account-filter-created-date">创建日期</label>
        <input id="account-filter-created-date" v-model="创建日期" type="date" />
      </div>
      <div class="account-filter-actions">
        <button class="button button-primary" type="submit">查询</button>
        <button class="button" type="button" @click="重置筛选">重置</button>
      </div>
    </form>

    <div class="panel account-table-panel governance-panel account-governance-panel">
      <header class="governance-panel-heading">
        <div>
          <p class="eyebrow">统一账号目录</p>
          <h2>{{ 是平台模式 ? '机构账号查看' : '普通只读账号' }}</h2>
          <p class="helper-text">按状态、手机号、角色和创建日期筛选；机构管理员只维护普通只读账号，平台停用与本人保护规则保持不变。</p>
        </div>
        <span class="read-only-chip">{{ 是平台模式 ? '平台只读' : '仅管理普通账号' }}</span>
      </header>
      <div v-if="正在加载" class="state-box">正在加载机构账号…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载账号">重新加载</button>
      </div>
      <div v-else class="table-wrap account-table-wrap">
        <table class="data-table account-table account-governance-table" aria-label="机构账号列表">
          <thead>
            <tr>
              <th scope="col">账号手机号</th>
              <th scope="col">角色</th>
              <th scope="col">状态</th>
              <th scope="col" class="account-col-secondary">首次改密</th>
              <th scope="col" class="account-col-secondary">创建日期</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="账号 in 账号列表" :key="账号.id">
              <td>
                <span class="strong-cell">{{ 账号.mobile }}</span>
                <span v-if="是本人(账号)" class="table-subtext">当前账号</span>
              </td>
              <td>{{ 角色名称[账号.role] }}</td>
              <td>
                <span
                  v-if="账号.platformDisabled"
                  class="status-badge status-disabled"
                >平台停用</span>
                <span v-else class="status-badge" :class="`status-${账号.status}`">
                  {{ 状态名称[账号.status] }}
                </span>
              </td>
              <td class="account-col-secondary">{{ 账号.mustChangePassword ? '待修改' : '已完成' }}</td>
              <td class="account-col-secondary">{{ 账号.createdAt.slice(0, 10) }}</td>
              <td>
                <div v-if="!是平台模式" class="action-group">
                  <template v-if="是本人(账号)">
                    <button class="text-button" type="button" @click="打开编辑对话框(账号)">编辑</button>
                  </template>
                  <template v-else-if="账号.role === 'tenant_viewer'">
                    <button class="text-button" type="button" @click="打开编辑对话框(账号)">编辑</button>
                    <button
                      v-if="!账号.platformDisabled"
                      class="text-button"
                      type="button"
                      :disabled="正在操作"
                      @click="切换启停(账号)"
                    >
                      {{ 账号.status === 'enabled' ? '停用' : '启用' }}
                    </button>
                    <button
                      class="text-button"
                      type="button"
                      :disabled="正在操作"
                      @click="打开重置对话框(账号)"
                    >
                      重置密码
                    </button>
                  </template>
                  <span v-else class="table-subtext">仅平台可管理</span>
                </div>
                <div v-else-if="canManagePlatform" class="action-group">
                  <button
                    class="text-button"
                    type="button"
                    :disabled="正在操作"
                    @click="切换平台停用(账号)"
                  >
                    {{ 账号.platformDisabled ? '取消平台停用' : '平台停用' }}
                  </button>
                </div>
                <span v-else class="table-subtext">只读查看</span>
              </td>
            </tr>
            <tr v-if="!账号列表.length">
              <td colspan="6" class="empty-cell">暂无符合条件的机构账号</td>
            </tr>
          </tbody>
        </table>
      </div>

      <footer class="account-pagination">
        <span>共 {{ 总数 }} 个账号</span>
        <span>第 {{ 页码 }} / {{ 总页数 }} 页</span>
        <div class="account-pagination-actions">
          <button
            class="button"
            type="button"
            :disabled="正在加载 || 页码 <= 1"
            @click="翻页(-1)"
          >
            上一页
          </button>
          <button
            class="button"
            type="button"
            :disabled="正在加载 || 页码 >= 总页数"
            @click="翻页(1)"
          >
            下一页
          </button>
        </div>
      </footer>
    </div>

    <div v-if="创建对话框显示" class="dialog-backdrop" @click.self="创建对话框显示 = false">
      <section
        class="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-ordinary-account-title"
      >
        <p class="eyebrow">普通只读账号</p>
        <h2 id="create-ordinary-account-title">创建普通账号</h2>
        <p>新账号初始密码为 888888，首次登录后必须修改为 6～64 位密码。</p>
        <form class="form-stack account-dialog-form" @submit.prevent="提交创建">
          <div class="field">
            <label for="create-ordinary-account-mobile">账号手机号</label>
            <input
              id="create-ordinary-account-mobile"
              v-model="创建手机号"
              type="tel"
              inputmode="numeric"
              autocomplete="off"
              placeholder="请输入 11 位手机号"
            />
            <span v-if="创建错误" class="field-error" role="alert">{{ 创建错误 }}</span>
          </div>
          <div class="dialog-actions">
            <button class="button" type="button" :disabled="正在操作" @click="创建对话框显示 = false">取消</button>
            <button class="button button-primary" type="submit" :disabled="正在操作">
              {{ 正在操作 ? '正在创建…' : '确认创建' }}
            </button>
          </div>
        </form>
      </section>
    </div>

    <div v-if="编辑目标" class="dialog-backdrop" @click.self="编辑目标 = null">
      <section
        class="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="edit-tenant-account-title"
      >
        <p class="eyebrow">账号信息</p>
        <h2 id="edit-tenant-account-title">编辑账号</h2>
        <form class="form-stack account-dialog-form" @submit.prevent="提交编辑">
          <div class="field">
            <label for="edit-tenant-account-mobile">账号手机号</label>
            <input id="edit-tenant-account-mobile" v-model="编辑手机号" type="tel" inputmode="numeric" />
          </div>
          <div class="field">
            <label for="edit-tenant-account-role">账号角色</label>
            <select id="edit-tenant-account-role" :value="编辑目标.role" disabled>
              <option :value="编辑目标.role">{{ 角色名称[编辑目标.role] }}</option>
            </select>
          </div>
          <div class="field">
            <label for="edit-tenant-account-status">账号状态</label>
            <select id="edit-tenant-account-status" :value="编辑目标.status" disabled>
              <option :value="编辑目标.status">{{ 状态名称[编辑目标.status] }}</option>
            </select>
          </div>
          <span v-if="编辑错误" class="field-error" role="alert">{{ 编辑错误 }}</span>
          <div class="dialog-actions">
            <button class="button" type="button" :disabled="正在操作" @click="编辑目标 = null">取消</button>
            <button class="button button-primary" type="submit" :disabled="正在操作">
              {{ 正在操作 ? '正在保存…' : '保存修改' }}
            </button>
          </div>
        </form>
      </section>
    </div>

    <div v-if="重置目标" class="dialog-backdrop" @click.self="重置目标 = null">
      <section
        class="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="reset-tenant-account-title"
      >
        <p class="eyebrow">密码重置确认</p>
        <h2 id="reset-tenant-account-title">重置账号密码</h2>
        <p>将 {{ 重置目标.mobile }} 的密码重置为 888888，并立即使其所有现有登录失效。</p>
        <span v-if="重置错误" class="field-error" role="alert">{{ 重置错误 }}</span>
        <div class="dialog-actions">
          <button class="button" type="button" :disabled="正在操作" @click="重置目标 = null">取消</button>
          <button class="button button-primary" type="button" :disabled="正在操作" @click="确认重置">
            {{ 正在操作 ? '正在重置…' : '确认重置' }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
