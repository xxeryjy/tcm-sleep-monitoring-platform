<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import PlatformAccountForm from '../components/PlatformAccountForm.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminDate from '../components/AdminDate.vue';
import AdminInput from '../components/AdminInput.vue';
import AdminOption from '../components/AdminOption.vue';
import AdminSelect from '../components/AdminSelect.vue';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取平台账号列表, 更新平台账号 } from '../api';
import { 当前用户 } from '../auth';
import type { AccountStatus, PlatformAccount, PlatformRole } from '../types';

const 角色名称: Record<PlatformRole, string> = {
  super_admin: '平台超级管理员',
  platform_operator: '平台运营人员',
};
const 状态名称: Record<AccountStatus, string> = {
  enabled: '启用',
  disabled: '停用',
};

const 账号列表 = ref<PlatformAccount[]>([]);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 账号表单 = ref<{ mode: 'create' } | { mode: 'edit'; item: PlatformAccount } | null>(null);
const 正在保存编辑 = ref(false);
const 待确认账号 = ref<PlatformAccount | null>(null);
const 正在更新 = ref(false);
const 创建成功 = ref(sessionStorage.getItem('platform_account_created') === '1');
const 修改成功 = ref(sessionStorage.getItem('platform_account_updated') === '1');
const 关键词 = ref('');
const 角色筛选 = ref<PlatformRole | 'all'>('all');
const 状态筛选 = ref<AccountStatus | 'all'>('all');
const 创建日期 = ref('');
const 当前页码 = ref(1);
const 每页数量 = 10;
const 是平台运营 = computed(() => 当前用户.value?.role === 'platform_operator');
const 启用数 = computed(() => 账号列表.value.filter((账号) => 账号.status === 'enabled').length);
const 停用数 = computed(() => 账号列表.value.filter((账号) => 账号.status === 'disabled').length);
const 筛选后账号 = computed(() => {
  const 搜索词 = 关键词.value.trim().toLowerCase();
  return 账号列表.value.filter((账号) => {
    if (角色筛选.value !== 'all' && 账号.role !== 角色筛选.value) return false;
    if (状态筛选.value !== 'all' && 账号.status !== 状态筛选.value) return false;
    if (创建日期.value && 账号.createdAt.slice(0, 10) !== 创建日期.value) return false;
    if (!搜索词) return true;
    return [登录账号(账号), 账号.username, 角色名称[账号.role], 状态名称[账号.status]]
      .join(' ')
      .toLowerCase()
      .includes(搜索词);
  });
});
const 总页数 = computed(() => Math.max(1, Math.ceil(筛选后账号.value.length / 每页数量)));
const 当前页账号 = computed(() => {
  const 起始 = (当前页码.value - 1) * 每页数量;
  return 筛选后账号.value.slice(起始, 起始 + 每页数量);
});

if (创建成功.value) sessionStorage.removeItem('platform_account_created');
if (修改成功.value) sessionStorage.removeItem('platform_account_updated');

function 登录账号(账号: PlatformAccount) {
  return 账号.mobile || 账号.username;
}

async function 加载账号() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 结果 = await 获取平台账号列表();
    账号列表.value = 结果.items;
    if (当前页码.value > 总页数.value) 当前页码.value = 总页数.value;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '平台账号加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

function 查询账号() {
  当前页码.value = 1;
}

function 重置筛选() {
  关键词.value = '';
  角色筛选.value = 'all';
  状态筛选.value = 'all';
  创建日期.value = '';
  当前页码.value = 1;
}

function 翻页(方向: -1 | 1) {
  const 目标 = 当前页码.value + 方向;
  if (目标 < 1 || 目标 > 总页数.value) return;
  当前页码.value = 目标;
}

function 保存账号表单(账号?: PlatformAccount) {
  if (!账号) return;
  const 是新建 = 账号表单.value?.mode === 'create';
  账号列表.value = 是新建 ? [...账号列表.value, 账号] : 账号列表.value.map((记录) => (记录.id === 账号.id ? 账号 : 记录));
  if (当前页码.value > 总页数.value) 当前页码.value = 总页数.value;
  创建成功.value = 是新建;
  修改成功.value = !是新建;
  账号表单.value = null;
}

function 关闭账号表单() {
  if (!正在保存编辑.value) 账号表单.value = null;
}

function 请求切换状态(账号: PlatformAccount) {
  if (是平台运营.value || 账号.id === 当前用户.value?.id) return;
  操作错误.value = '';
  待确认账号.value = 账号;
}

function 取消切换状态() {
  if (正在更新.value) return;
  待确认账号.value = null;
}

async function 确认切换状态() {
  const 账号 = 待确认账号.value;
  if (!账号) return;
  const 目标状态: AccountStatus = 账号.status === 'enabled' ? 'disabled' : 'enabled';
  正在更新.value = true;
  操作错误.value = '';
  try {
    const 结果 = await 更新平台账号(账号.id, { status: 目标状态 });
    账号列表.value = 账号列表.value.map((记录) => (记录.id === 结果.item.id ? 结果.item : 记录));
    待确认账号.value = null;
  } catch (错误) {
    操作错误.value = 错误 instanceof ApiError ? 错误.message : '账号状态更新失败，请稍后重试';
  } finally {
    正在更新.value = false;
  }
}

onMounted(加载账号);
</script>

<template>
  <section class="page-section platform-account-governance-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台内部账号</p>
        <h1>平台账号</h1>
        <p class="helper-text">
          平台超级管理员可创建、编辑和启停平台账号；平台运营人员仅只读查看。编辑本人时角色与状态锁定，不能停用自己。
        </p>
      </div>
      <AdminButton v-if="!是平台运营" class="button button-primary" type="button" @click="账号表单 = { mode: 'create' }">新建账号</AdminButton>
      <span v-else class="read-only-chip">平台账号只读查看</span>
    </header>

    <div v-if="创建成功" class="alert alert-success" role="status">平台账号创建成功</div>
    <div v-if="修改成功" class="alert alert-success" role="status">平台账号修改成功</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

    <section class="governance-summary platform-account-summary" aria-label="平台账号概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>账号目录</span>
        <strong>账号总数 {{ 账号列表.length }}</strong>
        <small>{{ 是平台运营 ? '当前角色只读查看' : '平台内部账号统一管理' }}</small>
      </article>
      <article class="governance-summary-card">
        <span>启用账号</span>
        <strong>启用 {{ 启用数 }}</strong>
        <small>可正常登录平台管理端</small>
      </article>
      <article class="governance-summary-card">
        <span>停用账号</span>
        <strong>停用 {{ 停用数 }}</strong>
        <small>现有会话与再次登录均受限</small>
      </article>
      <article class="governance-summary-card">
        <span>当前筛选</span>
        <strong>当前显示 {{ 当前页账号.length }}</strong>
        <small>共 {{ 筛选后账号.length }} 条，第 {{ 当前页码 }} / {{ 总页数 }} 页</small>
      </article>
    </section>

    <section class="panel governance-panel platform-account-panel">
      <header class="governance-panel-heading">
        <div>
          <p class="eyebrow">平台治理账号</p>
          <h2>内部账号目录</h2>
          <p class="helper-text">按登录账号、角色、状态和创建日期筛选；启停账号需二次确认。</p>
        </div>
        <span class="read-only-chip">{{ 是平台运营 ? '只读模式' : '可维护账号' }}</span>
      </header>

      <form class="platform-account-filters" @submit.prevent="查询账号">
        <div class="account-filter-field account-filter-keyword">
          <label for="platform-account-keyword">关键词</label>
          <AdminInput id="platform-account-keyword" v-model="关键词" type="search" placeholder="登录账号、角色或状态" />
        </div>
        <div class="account-filter-field">
          <label for="platform-account-role">角色</label>
          <AdminSelect id="platform-account-role" v-model="角色筛选">
            <AdminOption value="all" label="全部角色" />
            <AdminOption value="super_admin" label="平台超级管理员" />
            <AdminOption value="platform_operator" label="平台运营人员" />
          </AdminSelect>
        </div>
        <div class="account-filter-field">
          <label for="platform-account-status">状态</label>
          <AdminSelect id="platform-account-status" v-model="状态筛选">
            <AdminOption value="all" label="全部状态" />
            <AdminOption value="enabled" label="启用" />
            <AdminOption value="disabled" label="停用" />
          </AdminSelect>
        </div>
        <div class="account-filter-field">
          <label for="platform-account-created">创建日期</label>
          <AdminDate id="platform-account-created" v-model="创建日期" type="date" />
        </div>
        <div class="platform-account-filter-actions">
          <AdminButton class="button button-primary" type="submit">查询</AdminButton>
          <AdminButton class="button button-secondary" type="button" @click="重置筛选">重置</AdminButton>
        </div>
      </form>

      <div v-if="正在加载" class="state-box">正在加载平台账号…</div>
      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button button-primary" type="button" @click="加载账号">重新加载</AdminButton>
      </div>
      <template v-else>
        <div class="table-wrap platform-account-wrap">
          <table class="data-table platform-account-table" aria-label="平台账号列表">
            <thead>
              <tr>
                <th scope="col">登录账号</th>
                <th scope="col">角色</th>
                <th scope="col">状态</th>
                <th scope="col">创建日期</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="账号 in 当前页账号" :key="账号.id">
                <td>
                  <span class="strong-cell platform-account-identity">{{ 登录账号(账号) }}</span>
                  <span v-if="账号.id === 当前用户?.id" class="table-subtext">当前账号</span>
                </td>
                <td>{{ 角色名称[账号.role] }}</td>
                <td>
                  <span class="status-badge" :class="`status-${账号.status}`">
                    {{ 状态名称[账号.status] }}
                  </span>
                </td>
                <td>{{ 账号.createdAt.slice(0, 10) }}</td>
                <td>
                  <div v-if="!是平台运营" class="action-group platform-account-actions">
                    <button class="text-button" type="button" @click="账号表单 = { mode: 'edit', item: 账号 }">编辑</button>
                    <button
                      v-if="账号.id !== 当前用户?.id"
                      class="text-button"
                      type="button"
                      @click="请求切换状态(账号)"
                    >
                      {{ 账号.status === 'enabled' ? '停用' : '启用' }}
                    </button>
                  </div>
                  <span v-else class="table-subtext">只读查看</span>
                </td>
              </tr>
              <tr v-if="!当前页账号.length">
                <td colspan="5" class="empty-cell">暂无符合条件的平台账号</td>
              </tr>
            </tbody>
          </table>
        </div>

        <footer class="account-pagination platform-account-pagination">
          <span>共 {{ 筛选后账号.length }} 个账号</span>
          <span>第 {{ 当前页码 }} / {{ 总页数 }} 页</span>
          <div class="account-pagination-actions">
            <AdminButton class="button button-secondary" type="button" :disabled="当前页码 <= 1" @click="翻页(-1)">上一页</AdminButton>
            <AdminButton class="button button-secondary" type="button" :disabled="当前页码 >= 总页数" @click="翻页(1)">下一页</AdminButton>
          </div>
        </footer>
      </template>
    </section>

    <AdminOverlay v-if="账号表单" :title="账号表单.mode === 'edit' ? '编辑平台账号' : '新建平台账号'" :busy="正在保存编辑" @close="关闭账号表单">
      <section class="dialog-card">
        <h2>{{ 账号表单.mode === 'edit' ? '编辑平台账号' : '新建平台账号' }}</h2>
        <p v-if="账号表单.mode === 'edit'">当前账号：{{ 登录账号(账号表单.item) }}</p>
        <PlatformAccountForm v-model:busy="正在保存编辑" :account="账号表单.mode === 'edit' ? 账号表单.item : null" modal @saved="保存账号表单" @cancel="关闭账号表单" />
      </section>
    </AdminOverlay>

    <AdminOverlay v-if="待确认账号" :title="待确认账号?.status === 'enabled' ? '确认停用账号' : '确认启用账号'" :busy="正在更新" @close="取消切换状态">
      <section class="dialog-card">
        <p class="eyebrow">账号状态确认</p>
        <h2 id="account-status-dialog-title">
          {{ 待确认账号.status === 'enabled' ? '确认停用账号' : '确认启用账号' }}
        </h2>
        <p>
          {{ 待确认账号.status === 'enabled'
            ? `停用 ${登录账号(待确认账号)} 后，该账号现有登录会立即失效且无法继续登录。`
            : `启用 ${登录账号(待确认账号)} 后，该账号可重新登录。` }}
        </p>
        <div class="dialog-actions">
          <AdminButton class="button" type="button" :disabled="正在更新" @click="取消切换状态">取消</AdminButton>
          <AdminButton class="button button-primary" type="button" :disabled="正在更新" @click="确认切换状态">
            {{ 正在更新 ? '正在处理…' : 待确认账号.status === 'enabled' ? '确认停用' : '确认启用' }}
          </AdminButton>
        </div>
      </section>
    </AdminOverlay>
  </section>
</template>
