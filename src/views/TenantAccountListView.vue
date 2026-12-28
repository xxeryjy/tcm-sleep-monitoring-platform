<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ApiError, 获取机构工作区 } from '../api';
import { 当前用户 } from '../auth';
import TenantAccountDirectory from '../components/TenantAccountDirectory.vue';
import type { TenantWorkspaceResponse } from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');

async function 加载工作区() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    工作区.value = await 获取机构工作区();
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构账号管理页加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

onMounted(加载工作区);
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
        <RouterLink to="/tenant/accounts">账号管理</RouterLink>
      </nav>

      <div class="account-chip" aria-label="当前登录账号">
        <span class="account-mark" aria-hidden="true">机</span>
        <span>{{ 当前用户?.mobile || 当前用户?.username || '' }}</span>
      </div>
    </header>

    <main class="workspace tenant-workspace">
      <div v-if="正在加载" class="panel state-box">正在加载机构账号管理页…</div>

      <div v-else-if="加载错误" class="panel state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载工作区">重新加载</button>
      </div>

      <section v-else-if="工作区" class="page-section">
        <header class="page-heading">
          <div>
            <p class="eyebrow">机构账号治理</p>
            <h1>账号管理</h1>
            <p class="helper-text">
              管理本机构普通只读账号。账号手机号全平台唯一，所属机构创建后不可修改。
            </p>
          </div>
        </header>

        <TenantAccountDirectory mode="institution" />
      </section>
    </main>

    <footer class="tenant-disclaimer" role="note">
      <span aria-hidden="true">!</span>
      监测数据仅供参考，不作为临床诊断依据
    </footer>
  </div>
</template>
