<script setup lang="ts">
import PasswordChangeForm from '../components/PasswordChangeForm.vue';
</script>

<template>
  <main class="login-page">
    <section class="login-story" aria-label="账号安全说明">
      <div class="story-brand">
        <span class="story-seal" aria-hidden="true">安</span>
        <div>
          <strong>中医馆睡眠监护平台</strong>
          <span>ACCOUNT SECURITY</span>
        </div>
      </div>
      <div class="story-content">
        <p class="eyebrow">首次登录保护</p>
        <h2>先更新初始密码，再进入管理端。</h2>
        <p>新密码长度需为 6～64 位，修改成功后当前会话及其他既有会话都会失效，请使用新密码重新登录。</p>
      </div>
      <div class="story-ornament" aria-hidden="true">
        <span></span>
        <span></span>
        <span></span>
      </div>
    </section>

    <section class="login-entry">
      <div class="login-card">
        <p class="eyebrow">账号安全</p>
        <h1>修改初始密码</h1>
        <p class="helper-text">首次登录必须修改默认密码，修改后当前会话会立即失效。</p>
        <PasswordChangeForm />
      </div>
      <p class="login-footnote">中医馆睡眠监护平台 · 账号安全</p>
    </section>
  </main>
</template>
