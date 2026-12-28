<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../api';
import { 平台账号登录 } from '../auth';

const 路由 = useRouter();
const 当前路由 = useRoute();
const 账号 = ref('');
const 密码 = ref('');
const 错误信息 = ref('');
const 正在登录 = ref(false);
const 已修改密码 = 当前路由.query.passwordChanged === '1';

onMounted(() => {
  document.title = '统一登录 · 睡眠监护平台';
});

async function 提交登录() {
  错误信息.value = '';
  if (!账号.value.trim() || !密码.value) {
    错误信息.value = '请输入账号和密码';
    return;
  }
  正在登录.value = true;
  try {
    const 用户 = await 平台账号登录(账号.value.trim(), 密码.value);
    const 首页 = ['tenant_admin', 'tenant_viewer'].includes(用户.role) ? '/tenant' : '/tenants';
    await 路由.replace(用户.mustChangePassword ? '/change-password' : 首页);
  } catch (错误) {
    错误信息.value = 错误 instanceof ApiError ? 错误.message : '登录失败，请稍后重试';
  } finally {
    正在登录.value = false;
  }
}
</script>

<template>
  <main class="login-page">
    <section class="login-story" aria-label="平台简介">
      <div class="story-brand">
        <span class="story-seal" aria-hidden="true">中</span>
        <div>
          <strong>中医馆睡眠监护平台</strong>
          <span>PLATFORM CONSOLE</span>
        </div>
      </div>
      <div class="story-content">
        <p class="eyebrow">一体化运营总后台</p>
        <h2>一个后台，统筹多机构睡眠监护。</h2>
        <p>集中维护机构资料与品牌信息，为后续机构账号、设备与运营管理建立统一入口。</p>
      </div>
      <div class="story-ornament" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </section>

    <section class="login-entry">
      <div class="login-card">
        <p class="eyebrow">统一账号入口</p>
        <h1>平台管理端登录</h1>
        <p class="helper-text">平台内部账号或机构管理员请使用对应账号与密码登录。</p>

        <div v-if="已修改密码" class="alert alert-success login-alert" role="status">
          密码修改成功，请重新登录
        </div>

        <form class="form-stack" @submit.prevent="提交登录">
          <div class="field">
            <label for="username">账号</label>
            <input
              id="username"
              v-model="账号"
              name="username"
              type="text"
              autocomplete="username"
              placeholder="请输入账号或手机号"
            />
          </div>

          <div class="field">
            <label for="password">密码</label>
            <input
              id="password"
              v-model="密码"
              name="password"
              type="password"
              autocomplete="current-password"
              placeholder="请输入登录密码"
            />
          </div>

          <div v-if="错误信息" class="alert alert-error" role="alert">{{ 错误信息 }}</div>

          <button class="button button-primary button-block" type="submit" :disabled="正在登录">
            {{ 正在登录 ? '正在登录…' : '登录' }}
          </button>
        </form>
      </div>
      <p class="login-footnote">中医馆睡眠监护平台 · 统一账号入口</p>
    </section>
  </main>
</template>
