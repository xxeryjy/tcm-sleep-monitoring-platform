<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import { onMounted, ref } from 'vue';
import { ApiError, 获取机构工作区 } from '../api';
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
  <div v-if="正在加载" class="panel state-box">正在加载机构账号管理页…</div>

  <div v-else-if="加载错误" class="panel state-box">
    <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
    <AdminButton class="button" type="button" @click="加载工作区">重新加载</AdminButton>
  </div>

  <section v-else-if="工作区" class="page-section tenant-account-page">
    <header class="page-heading tenant-account-heading">
      <div>
        <h1>账号管理</h1>
        <p class="helper-text">查看本机构成员，创建或维护普通只读账号。</p>
      </div>
    </header>

    <TenantAccountDirectory mode="institution" />
  </section>
</template>
