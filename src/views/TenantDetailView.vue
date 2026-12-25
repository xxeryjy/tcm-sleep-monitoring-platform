<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError, 获取机构详情, 更新机构状态 } from '../api';
import { 当前用户 } from '../auth';
import type { Tenant, TenantStatus } from '../types';

const 路由 = useRoute();
const 机构 = ref<Tenant | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作成功 = ref('');
const 待确认状态 = ref<TenantStatus | null>(null);
const 正在更新 = ref(false);
const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');

async function 加载资料() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 编号 = Number(路由.params.id);
    const 结果 = await 获取机构详情(编号);
    机构.value = 结果.item;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构资料加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

function 请求切换状态() {
  if (!机构.value) return;
  操作错误.value = '';
  操作成功.value = '';
  待确认状态.value = 机构.value.status === 'enabled' ? 'disabled' : 'enabled';
}

function 取消切换状态() {
  if (正在更新.value) return;
  待确认状态.value = null;
}

async function 确认切换状态() {
  if (!机构.value || !待确认状态.value) return;
  const 目标状态 = 待确认状态.value;
  正在更新.value = true;
  操作错误.value = '';
  try {
    const 结果 = await 更新机构状态(机构.value.id, 目标状态);
    机构.value = 结果.item;
    待确认状态.value = null;
    操作成功.value = 目标状态 === 'disabled' ? '机构已停用' : '机构已启用';
  } catch (错误) {
    待确认状态.value = null;
    操作错误.value = 错误 instanceof ApiError ? 错误.message : '机构状态更新失败，请稍后重试';
  } finally {
    正在更新.value = false;
  }
}

onMounted(加载资料);
</script>

<template>
  <section class="page-section">
    <header class="page-heading">
      <div>
        <p class="eyebrow">机构档案</p>
        <h1>机构资料</h1>
        <p class="helper-text">查看机构基础信息、品牌标识与联系人资料。</p>
      </div>
      <div class="action-group">
        <button
          v-if="是超级管理员 && 机构"
          class="button"
          type="button"
          @click="请求切换状态"
        >
          {{ 机构.status === 'enabled' ? '停用机构' : '启用机构' }}
        </button>
        <RouterLink class="button" to="/tenants">返回机构列表</RouterLink>
      </div>
    </header>

    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>
    <div v-if="操作成功" class="alert alert-success" role="status">{{ 操作成功 }}</div>

    <div v-if="正在加载" class="panel state-box">正在加载机构资料…</div>

    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <RouterLink class="button" to="/tenants">返回机构列表</RouterLink>
    </div>

    <article v-else-if="机构" class="panel detail-card">
      <header class="detail-hero">
        <div class="detail-logo-wrap">
          <img class="detail-logo" :src="机构.logoUrl" :alt="`${机构.shortName} Logo`" />
        </div>
        <div class="detail-title">
          <p class="eyebrow">机构全称</p>
          <h2>{{ 机构.fullName }}</h2>
          <span class="status-badge" :class="`status-${机构.status}`">
            {{ 机构.status === 'enabled' ? '启用' : '停用' }}
          </span>
        </div>
      </header>

      <dl class="detail-grid">
        <div>
          <dt>机构简称</dt>
          <dd>{{ 机构.shortName }}</dd>
        </div>
        <div>
          <dt>联系人姓名</dt>
          <dd>{{ 机构.contactName }}</dd>
        </div>
        <div>
          <dt>联系人手机号</dt>
          <dd>{{ 机构.contactMobile }}</dd>
        </div>
        <div>
          <dt>机构状态</dt>
          <dd>{{ 机构.status === 'enabled' ? '启用' : '停用' }}</dd>
        </div>
        <div class="detail-wide">
          <dt>备注</dt>
          <dd>{{ 机构.remark || '暂无备注' }}</dd>
        </div>
      </dl>
    </article>

    <div v-if="待确认状态 && 机构" class="dialog-backdrop" @click.self="取消切换状态">
      <section
        class="dialog-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="tenant-status-dialog-title"
      >
        <p class="eyebrow">机构状态确认</p>
        <h2 id="tenant-status-dialog-title">
          {{ 待确认状态 === 'disabled' ? '确认停用机构' : '确认启用机构' }}
        </h2>
        <p>
          {{ 待确认状态 === 'disabled'
            ? `停用 ${机构.fullName} 后，该机构所有在线用户的现有登录会立即失效且无法继续登录。`
            : `启用 ${机构.fullName} 后，该机构账号可重新登录。` }}
        </p>
        <div class="dialog-actions">
          <button class="button" type="button" :disabled="正在更新" @click="取消切换状态">取消</button>
          <button
            class="button button-primary"
            type="button"
            :disabled="正在更新"
            @click="确认切换状态"
          >
            {{ 正在更新
              ? '正在处理…'
              : 待确认状态 === 'disabled' ? '确认停用' : '确认启用' }}
          </button>
        </div>
      </section>
    </div>
  </section>
</template>
