<script setup lang="ts">
import PasswordChangeForm from '../components/PasswordChangeForm.vue';
</script>

<template>
  <section class="page-section password-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">账号与会话安全</p>
        <h1>修改密码</h1>
        <p class="helper-text">修改本人密码必须验证原密码，新密码需为 6～64 位；成功后当前会话和其他标签页的既有会话都会失效。</p>
      </div>
    </header>

    <section class="panel password-panel" aria-label="修改本人密码">
      <div class="password-panel-heading">
        <p class="eyebrow">安全验证</p>
        <h2>更新登录密码</h2>
        <p class="helper-text">完成后需要使用新密码重新登录。</p>
      </div>
      <PasswordChangeForm />
    </section>
  </section>
</template>
