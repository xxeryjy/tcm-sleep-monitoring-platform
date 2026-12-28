<script setup lang="ts">
import { computed } from 'vue';
import { 当前用户 } from '../auth';

const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');
const 账号名称 = computed(() => 当前用户.value?.mobile || 当前用户.value?.username || '');
const 账号标记 = computed(() => (是超级管理员.value ? '管' : '运'));
</script>

<template>
  <div class="app-shell">
    <header class="topbar">
      <RouterLink class="brand" to="/tenants" aria-label="返回机构管理">
        <span class="brand-seal" aria-hidden="true">中</span>
        <span class="brand-copy">
          <strong>睡眠监护平台</strong>
          <small>平台管理端</small>
        </span>
      </RouterLink>

      <nav class="main-nav" aria-label="主导航">
        <RouterLink to="/workbench">平台工作台</RouterLink>
        <RouterLink to="/tenants">机构管理</RouterLink>
        <RouterLink to="/devices">设备目录</RouterLink>
        <RouterLink to="/patients">患者管理</RouterLink>
        <RouterLink to="/preset-tags">标签模板</RouterLink>
        <RouterLink v-if="是超级管理员" to="/abnormal-rules">异常规则</RouterLink>
        <RouterLink v-if="是超级管理员" to="/platform-users">平台账号</RouterLink>
        <RouterLink v-if="是超级管理员" to="/audit-logs">操作审计</RouterLink>
      </nav>

      <div class="account-chip" aria-label="当前登录账号">
        <span class="account-mark" aria-hidden="true">{{ 账号标记 }}</span>
        <span>{{ 账号名称 }}</span>
      </div>
    </header>

    <main class="workspace">
      <RouterView />
    </main>
  </div>
</template>
