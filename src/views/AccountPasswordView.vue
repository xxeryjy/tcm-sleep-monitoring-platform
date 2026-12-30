<script setup lang="ts">
import PasswordChangeForm from '../components/PasswordChangeForm.vue';
</script>

<template>
  <section class="page-section password-page">
    <header class="page-heading">
      <div>
        <h1>修改密码</h1>
        <p class="helper-text">保存后会退出当前账号，请使用新密码重新登录。</p>
      </div>
    </header>

    <section class="panel password-panel" aria-label="修改本人密码">
      <PasswordChangeForm />
    </section>
  </section>
</template>
