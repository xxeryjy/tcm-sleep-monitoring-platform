<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取审计记录 } from '../api';
import type { AuditLog, PlatformRole } from '../types';

const 角色名称: Record<PlatformRole, string> = {
  super_admin: '平台超级管理员',
  platform_operator: '平台运营人员',
};
const 状态名称: Record<string, string> = {
  enabled: '启用',
  disabled: '停用',
};

const 记录列表 = ref<AuditLog[]>([]);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 操作人数 = computed(() => new Set(记录列表.value.map((记录) => 记录.actorAccount)).size);
const 操作类型数 = computed(() => new Set(记录列表.value.map((记录) => 记录.action)).size);

function 角色文本(值: unknown) {
  return typeof 值 === 'string' ? 角色名称[值 as PlatformRole] ?? 值 : '未知角色';
}

function 状态文本(值: unknown) {
  return typeof 值 === 'string' ? 状态名称[值] ?? 值 : '未知状态';
}

function 操作类型(记录: AuditLog) {
  switch (记录.action) {
    case 'platform_account.created':
      return '创建平台账号';
    case 'platform_account.updated':
      return '编辑平台账号';
    case 'platform_account.role_changed':
      return '变更账号角色';
    case 'platform_account.status_changed':
      return 记录.details.afterStatus === 'disabled' ? '停用账号' : '启用账号';
    case 'platform_account.password_changed':
      return '修改账号密码';
    case 'tenant.status_changed':
      return 记录.details.afterStatus === 'disabled' ? '停用机构' : '启用机构';
    default:
      return 记录.action;
  }
}

function 变更内容(记录: AuditLog) {
  const 详情 = 记录.details;
  switch (记录.action) {
    case 'platform_account.created':
      return `角色：${角色文本(详情.role)}；状态：${状态文本(详情.status)}`;
    case 'platform_account.role_changed':
      return `${角色文本(详情.beforeRole)} → ${角色文本(详情.afterRole)}`;
    case 'platform_account.status_changed':
      return `${状态文本(详情.beforeStatus)} → ${状态文本(详情.afterStatus)}`;
    case 'platform_account.password_changed':
      return 详情.firstLogin ? '首次登录修改初始密码' : '修改本人密码';
    case 'platform_account.updated':
      return '修改账号手机号';
    case 'tenant.status_changed':
      return `${状态文本(详情.beforeStatus)} → ${状态文本(详情.afterStatus)}`;
    default:
      return Object.keys(详情).length ? JSON.stringify(详情) : '—';
  }
}

function 格式化时间(时间: string) {
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(时间));
}

async function 加载记录() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 结果 = await 获取审计记录();
    记录列表.value = 结果.items;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '操作审计加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

onMounted(加载记录);
</script>

<template>
  <section class="page-section audit-governance-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台操作留痕</p>
        <h1>操作审计</h1>
        <p class="helper-text">查看平台内部账号创建、账号编辑、角色变更及启停等操作记录。</p>
      </div>
    </header>

    <section class="governance-summary audit-summary" aria-label="操作审计概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>审计记录</span>
        <strong>审计记录 {{ 记录列表.length }}</strong>
        <small>按操作时间倒序展示</small>
      </article>
      <article class="governance-summary-card">
        <span>操作人</span>
        <strong>操作人 {{ 操作人数 }}</strong>
        <small>平台内部账号留痕</small>
      </article>
      <article class="governance-summary-card">
        <span>操作类型</span>
        <strong>操作类型 {{ 操作类型数 }}</strong>
        <small>长内容安全换行展示</small>
      </article>
    </section>

    <div class="panel governance-panel audit-panel">
      <div v-if="正在加载" class="state-box">正在加载操作审计…</div>

      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button" type="button" @click="加载记录">重新加载</AdminButton>
      </div>

      <div v-else-if="记录列表.length === 0" class="empty-state">
        <span class="empty-mark" aria-hidden="true">审</span>
        <h2>暂无操作审计</h2>
        <p>平台内部账号和角色操作发生后会记录在这里。</p>
      </div>

      <div v-else class="table-wrap audit-table-wrap">
        <table class="data-table audit-table audit-governance-table" aria-label="操作审计记录">
          <thead>
            <tr>
              <th scope="col">操作时间</th>
              <th scope="col">操作人</th>
              <th scope="col">操作对象</th>
              <th scope="col">操作类型</th>
              <th scope="col">变更内容</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="记录 in 记录列表" :key="记录.id">
              <td>{{ 格式化时间(记录.createdAt) }}</td>
              <td>
                <span class="strong-cell">{{ 记录.actorAccount }}</span>
                <span class="table-subtext">{{ 角色文本(记录.actorRole) }}</span>
              </td>
              <td class="audit-target-cell">{{ 记录.targetAccount || '—' }}</td>
              <td>{{ 操作类型(记录) }}</td>
              <td class="audit-change-cell">{{ 变更内容(记录) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  </section>
</template>
