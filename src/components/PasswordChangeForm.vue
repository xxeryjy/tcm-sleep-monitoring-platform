<script setup lang="ts">
import AdminButton from './AdminButton.vue';
import AdminInput from './AdminInput.vue';
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ApiError, 修改密码 } from '../api';
import { 清除当前用户 } from '../auth';
import { 保护未保存表单 } from '../unsaved';

const 属性 = defineProps<{ modal?: boolean }>();
const 发出 = defineEmits<{ cancel: [] }>();
const 正在提交 = defineModel<boolean>('busy', { default: false });
const 路由 = useRouter();
const 表单 = reactive({
  currentPassword: '',
  newPassword: '',
  confirmPassword: '',
});
const 字段错误 = ref<Record<string, string>>({});
const 提交错误 = ref('');
let 已保存 = false;
if (!属性.modal) 保护未保存表单(() => !已保存 && Object.values(表单).some(Boolean));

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
  if (正在提交.value) return;
  提交错误.value = '';
  if (!校验表单()) return;

  正在提交.value = true;
  try {
    await 修改密码(表单.currentPassword, 表单.newPassword);
    已保存 = true;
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
  <form class="form-stack password-change-form" :class="{ 'admin-short-form': modal }" @submit.prevent="提交修改" novalidate>
    <div class="field">
      <label for="currentPassword">原密码</label>
      <AdminInput
        id="currentPassword"
        v-model="表单.currentPassword"
        name="currentPassword"
        type="password"
        autocomplete="current-password"
        :autofocus="modal"
        :aria-invalid="Boolean(字段错误.currentPassword)"
        @input="删除字段错误('currentPassword')"
      />
      <span v-if="字段错误.currentPassword" class="field-error">{{ 字段错误.currentPassword }}</span>
    </div>

    <div class="field">
      <label for="newPassword">新密码</label>
      <AdminInput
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
      <AdminInput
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

    <div :class="modal ? 'dialog-actions' : ''">
      <AdminButton v-if="modal" class="button button-secondary" type="button" :disabled="正在提交" @click="发出('cancel')">取消</AdminButton>
      <AdminButton class="button button-primary" :class="{ 'button-block': !modal }" type="submit" :disabled="正在提交">
        {{ 正在提交 ? '正在修改…' : '确认修改' }}
      </AdminButton>
    </div>
  </form>
</template>
