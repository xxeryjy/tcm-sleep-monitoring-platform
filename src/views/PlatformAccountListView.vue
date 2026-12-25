<script setup lang="ts">
import { onMounted, ref } from 'vue';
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
const 待确认账号 = ref<PlatformAccount | null>(null);
const 正在更新 = ref(false);
const 创建成功 = ref(sessionStorage.getItem('platform_account_created') === '1');
const 修改成功 = ref(sessionStorage.getItem('platform_account_updated') === '1');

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
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '平台账号加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

function 请求切换状态(账号: PlatformAccount) {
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
  <section class="page-section">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台内部账号</p>
        <h1>平台账号</h1>
        <p class="helper-text">管理平台超级管理员与运营人员账号、角色及启停状态。</p>
      </div>
      <RouterLink class="button button-primary" to="/platform-users/new">新建账号</RouterLink>
    </header>

    <div v-if="创建成功" class="alert alert-success" role="status">平台账号创建成功</div>
    <div v-if="修改成功" class="alert alert-success" role="status">平台账号修改成功</div>
    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>

    <div class="panel">
      <div v-if="正在加载" class="state-box">正在加载平台账号…</div>

      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载账号">重新加载</button>
      </div>

      <div v-else class="table-wrap">
        <table class="data-table" aria-label="平台账号列表">
          <thead>
            <tr>
              <th scope="col">登录账号</th>
              <th scope="col">角色</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="账号 in 账号列表" :key="账号.id">
              <td class="strong-cell">{{ 登录账号(账号) }}</td>
              <td>{{ 角色名称[账号.role] }}</td>
              <td>
                <span class="status-badge" :class="`status-${账号.status}`">
                  {{ 状态名称[账号.status] }}
                </span>
              </td>
              <td>
                <div class="action-group">
                  <RouterLink class="text-link" :to="`/platform-users/${账号.id}/edit`">编辑</RouterLink>
                  <button
                    v-if="账号.id !== 当前用户?.id"
                    class="text-button"
                    type="button"
                    @click="请求切换状态(账号)"
                  >
                    {{ 账号.status === 'enabled' ? '停用' : '启用' }}
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <div v-if="待确认账号" class="dialog-backdrop" @click.self="取消切换状态">
      <section class="dialog-card" role="dialog" aria-modal="true" aria-labelledby="account-status-dialog-title">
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
          <button class="button" type="button" :disabled="正在更新" @click="取消切换状态">取消</button>
          <button class="button button-primary" type="button" :disabled="正在更新" @click="确认切换状态">
            {{ 正在更新
              ? '正在处理…'
              : 待确认账号.status === 'enabled' ? '确认停用' : '确认启用' }}
          </button>
        </div>
      </section>
    </div>
  </section>
</template>
