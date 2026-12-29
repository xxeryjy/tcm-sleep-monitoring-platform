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
  <main class="login-page login-page--night-ledger">
    <section class="login-story" aria-label="平台简介">
      <div class="story-brand">
        <span class="story-mark" aria-hidden="true">
          <i></i><i></i><i></i><i></i>
        </span>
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
      <div class="story-night-ribbon" aria-hidden="true">
        <div class="story-night-head">
          <span>夜间监测窗</span>
          <strong>22:00 — 06:00</strong>
        </div>
        <div class="story-night-stages">
          <i class="stage-awake"></i>
          <i class="stage-rem"></i>
          <i class="stage-light"></i>
          <i class="stage-deep"></i>
          <i class="stage-light"></i>
          <i class="stage-awake"></i>
        </div>
        <svg class="story-night-traces" viewBox="0 0 720 74" preserveAspectRatio="none">
          <path class="story-trace-heart" d="M0 38 L42 38 L52 37 L62 44 L72 28 L84 39 L96 38 L132 38 L144 36 L154 43 L166 27 L178 39 L192 38 L236 38 L246 36 L258 45 L270 30 L282 38 L298 38 L340 38 L352 35 L365 44 L378 26 L392 39 L408 38 L452 38 L463 36 L475 45 L487 28 L501 38 L518 38 L560 38 L570 36 L582 44 L594 29 L606 38 L622 38 L664 38 L676 36 L688 43 L700 31 L712 38 L720 38" />
          <path class="story-trace-resp" d="M0 52 C36 51 48 42 84 44 C122 47 136 59 176 56 C214 53 230 39 270 42 C310 45 328 60 366 57 C406 54 420 40 462 42 C502 44 520 58 558 56 C598 54 612 41 654 42 C680 43 700 48 720 50" />
        </svg>
        <div class="story-night-events">
          <i style="left: 16%"></i>
          <i style="left: 43%"></i>
          <i style="left: 68%"></i>
          <i style="left: 86%"></i>
        </div>
        <div class="story-night-ticks">
          <span>22:00</span>
          <span>00:00</span>
          <span>02:00</span>
          <span>04:00</span>
          <span>06:00</span>
        </div>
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
