<script setup lang="ts">
import PasswordChangeForm from '../components/PasswordChangeForm.vue';
</script>

<template>
  <main class="login-page login-page--night-ledger">
    <section class="login-story" aria-label="账号安全说明">
      <div class="story-brand">
        <span class="story-mark" aria-hidden="true">
          <i></i><i></i><i></i><i></i>
        </span>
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
        <p class="eyebrow">账号安全</p>
        <h1>修改初始密码</h1>
        <p class="helper-text">为保护账号，首次登录必须更换初始密码。保存后请使用新密码登录。</p>
        <PasswordChangeForm />
      </div>
      <p class="login-footnote">中医馆睡眠监护平台 · 账号安全</p>
    </section>
  </main>
</template>
