<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, 修改密码 } from '../api';
import { 清除当前用户 } from '../auth';

const 路由 = useRouter();
const 表单 = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});
const 字段错误 = ref<Record<string, string>>({});
const 提交错误 = ref('');
const 正在提交 = ref(false);

function 删除字段错误(字段: string) {
  if (!字段错误.value[字段]) return;
  const 新错误 = { ...字段错误.value };
  delete 新错误[字段];
  字段错误.value = 新错误;
}

function 校验表单() {
  const 错误: Record<string, string> = {};
  if (!表单.currentPassword) 错误.currentPassword = '请输入原密码';
  if (!表单.newPassword) 错误.newPassword = '请输入新密码';
  else if (表单.newPassword.length < 6 || 表单.newPassword.length > 64) {
    错误.newPassword = '新密码长度必须为 6～64 位';
  } else if (表单.newPassword === 表单.currentPassword) {
    错误.newPassword = '新密码不能与原密码相同';
  }
  if (!表单.confirmPassword) 错误.confirmPassword = '请再次输入新密码';
  else if (表单.confirmPassword !== 表单.newPassword) {
    错误.confirmPassword = '两次输入的新密码不一致';
  }
  字段错误.value = 错误;
  return Object.keys(错误).length === 0;
}

async function 提交修改() {
  提交错误.value = '';
  if (!校验表单()) return;

  正在提交.value = true;
  try {
    await 修改密码(表单.currentPassword, 表单.newPassword);
    清除当前用户();
    await 路由.replace({ name: 'login', query: { passwordChanged: '1' } });
  } catch (错误) {
    if (错误 instanceof ApiError) {
      if (错误.fieldErrors) {
        字段错误.value = { ...字段错误.value, ...错误.fieldErrors };
      } else {
        提交错误.value = 错误.message;
      }
    } else {
      提交错误.value = '密码修改失败，请稍后重试';
    }
  } finally {
    正在提交.value = false;
  }
}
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
        <p>新密码长度需为 6～64 位，修改成功后当前会话会失效，请使用新密码重新登录。</p>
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

        <form class="form-stack" @submit.prevent="提交修改" novalidate>
          <div class="field">
            <label for="currentPassword">原密码</label>
            <input
              id="currentPassword"
              v-model="表单.currentPassword"
              name="currentPassword"
              type="password"
              autocomplete="current-password"
              :aria-invalid="Boolean(字段错误.currentPassword)"
              @input="删除字段错误('currentPassword')"
            />
            <span v-if="字段错误.currentPassword" class="field-error">{{ 字段错误.currentPassword }}</span>
          </div>

          <div class="field">
            <label for="newPassword">新密码</label>
            <input
              id="newPassword"
              v-model="表单.newPassword"
              name="newPassword"
              type="password"
              autocomplete="new-password"
              placeholder="请输入 6～64 位新密码"
              :aria-invalid="Boolean(字段错误.newPassword)"
              @input="删除字段错误('newPassword')"
            />
            <span v-if="字段错误.newPassword" class="field-error">{{ 字段错误.newPassword }}</span>
          </div>

          <div class="field">
            <label for="confirmPassword">确认新密码</label>
            <input
              id="confirmPassword"
              v-model="表单.confirmPassword"
              name="confirmPassword"
              type="password"
              autocomplete="new-password"
              placeholder="请再次输入新密码"
              :aria-invalid="Boolean(字段错误.confirmPassword)"
              @input="删除字段错误('confirmPassword')"
            />
            <span v-if="字段错误.confirmPassword" class="field-error">{{ 字段错误.confirmPassword }}</span>
          </div>

          <div v-if="提交错误" class="alert alert-error" role="alert">{{ 提交错误 }}</div>

          <button class="button button-primary button-block" type="submit" :disabled="正在提交">
            {{ 正在提交 ? '正在修改…' : '确认修改' }}
          </button>
        </form>
      </div>
      <p class="login-footnote">中医馆睡眠监护平台 · 账号安全</p>
    </section>
  </main>
</template>
