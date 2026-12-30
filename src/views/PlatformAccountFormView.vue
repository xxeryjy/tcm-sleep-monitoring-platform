<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, 获取平台账号列表 } from '../api';
import PlatformAccountForm from '../components/PlatformAccountForm.vue';
import type { PlatformAccount } from '../types';

const 路由 = useRoute();
const 导航 = useRouter();
const 编号 = computed(() => (路由.params.id ? Number(路由.params.id) : null));
const 是编辑 = computed(() => 编号.value !== null);
const 原账号 = ref<PlatformAccount | null>(null);
const 正在加载 = ref(是编辑.value);
const 加载错误 = ref('');

async function 加载账号() {
  if (!是编辑.value || !编号.value) {
    正在加载.value = false;
    return;
  }
  try {
    const 结果 = await 获取平台账号列表();
    原账号.value = 结果.items.find((记录) => 记录.id === 编号.value) ?? null;
    if (!原账号.value) 加载错误.value = '平台账号不存在或已被移除';
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '平台账号加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

async function 保存完成() {
  sessionStorage.setItem(是编辑.value ? 'platform_account_updated' : 'platform_account_created', '1');
  await 导航.push('/platform-users');
}

onMounted(加载账号);
</script>

<template>
  <section class="page-section">
    <header class="page-heading">
      <div>
        <p class="eyebrow">平台内部账号</p>
        <h1>{{ 是编辑 ? '编辑平台账号' : '新建平台账号' }}</h1>
        <p class="helper-text">维护平台内部账号手机号、角色和启停状态。</p>
      </div>
      <RouterLink class="button" to="/platform-users">返回平台账号</RouterLink>
    </header>

    <div v-if="正在加载" class="panel state-box">正在加载平台账号…</div>

    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <RouterLink class="button" to="/platform-users">返回平台账号</RouterLink>
    </div>

    <PlatformAccountForm v-else :account="原账号" @saved="保存完成" />
  </section>
</template>
