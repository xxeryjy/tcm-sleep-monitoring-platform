<script setup lang="ts">
import AdminButton from './AdminButton.vue';
import AdminInput from './AdminInput.vue';
import AdminOption from './AdminOption.vue';
import AdminSelect from './AdminSelect.vue';
import { computed, reactive, ref } from 'vue';
import { ApiError, 创建平台账号, 更新平台账号 } from '../api';
import { 当前用户 } from '../auth';
import { 保护未保存表单 } from '../unsaved';
import type { AccountStatus, PlatformAccount, PlatformRole } from '../types';
import type { 平台账号输入 } from '../api';

const 属性 = defineProps<{ account: PlatformAccount | null; modal?: boolean }>();
const 发出 = defineEmits<{ saved: [account?: PlatformAccount]; cancel: [] }>();
const 正在提交 = defineModel<boolean>('busy', { default: false });
const 是编辑 = computed(() => 属性.account !== null);
const 提交错误 = ref('');
const 字段错误 = ref<Record<string, string>>({});

const 表单 = reactive({
  mobile: 属性.account?.mobile ?? '',
  role: 属性.account?.role ?? 'platform_operator' as PlatformRole,
  status: 属性.account?.status ?? 'enabled' as AccountStatus,
});

let 已保存 = false;
保护未保存表单(() => {
  const 原值 = 属性.account;
  return !已保存 && (
    表单.mobile !== (原值?.mobile ?? '') ||
    表单.role !== (原值?.role ?? 'platform_operator') ||
    表单.status !== (原值?.status ?? 'enabled')
  );
});

const 是编辑本人 = computed(() => 是编辑.value && 当前用户.value?.id === 属性.account?.id);
const 不可编辑初始管理员 = computed(() => {
  return 是编辑.value && 属性.account?.username === 'admin' && !属性.account?.mobile;
});

function 删除字段错误(字段: string) {
  if (!字段错误.value[字段]) return;
  const 新错误 = { ...字段错误.value };
  delete 新错误[字段];
  字段错误.value = 新错误;
}

function 校验表单() {
  const 错误: Record<string, string> = {};
  const 手机号 = 表单.mobile.trim();
  if (!不可编辑初始管理员.value) {
    if (!手机号) 错误.mobile = '请填写手机号';
    else if (!/^1[3-9]\d{9}$/.test(手机号)) 错误.mobile = '请输入正确的 11 位手机号';
  }
  字段错误.value = 错误;
  return Object.keys(错误).length === 0;
}

async function 提交保存() {
  if (正在提交.value) return;
  提交错误.value = '';
  if (!校验表单()) return;

  正在提交.value = true;
  try {
    let 已更新账号: PlatformAccount;
    if (!属性.account) {
      const 输入: 平台账号输入 = {
        mobile: 表单.mobile.trim(),
        role: 表单.role,
        status: 表单.status,
      };
      已更新账号 = (await 创建平台账号(输入)).item;
    } else {
      const 输入: Partial<平台账号输入> = {};
      if (!不可编辑初始管理员.value) 输入.mobile = 表单.mobile.trim();
      if (!是编辑本人.value) {
        输入.role = 表单.role;
        输入.status = 表单.status;
      }
      if (!Object.keys(输入).length) {
        提交错误.value = '当前账号没有可保存的修改';
        return;
      }
      已更新账号 = (await 更新平台账号(属性.account.id, 输入)).item;
    }
    已保存 = true;
    发出('saved', 已更新账号);
  } catch (错误) {
    if (错误 instanceof ApiError) {
      提交错误.value = 错误.message;
      if (错误.fieldErrors) 字段错误.value = { ...字段错误.value, ...错误.fieldErrors };
    } else {
      提交错误.value = '平台账号保存失败，请稍后重试';
    }
  } finally {
    正在提交.value = false;
  }
}

</script>

<template>
  <form :class="modal ? 'admin-short-form' : 'panel form-panel'" @submit.prevent="提交保存" novalidate>
    <div v-if="提交错误" class="alert alert-error" role="alert">{{ 提交错误 }}</div>

    <div class="form-grid">
      <div class="field">
        <label for="mobile">手机号<span class="required-mark" aria-hidden="true">*</span></label>
        <AdminInput
          id="mobile"
          v-model="表单.mobile"
          name="mobile"
          type="tel"
          inputmode="numeric"
          maxlength="11"
          placeholder="请输入 11 位手机号"
          :disabled="不可编辑初始管理员"
          :aria-invalid="Boolean(字段错误.mobile)"
          @input="删除字段错误('mobile')"
        />
        <span v-if="字段错误.mobile" class="field-error">{{ 字段错误.mobile }}</span>
      </div>

      <div class="field">
        <label for="role">角色<span class="required-mark" aria-hidden="true">*</span></label>
        <AdminSelect
          id="role"
          v-model="表单.role"
          name="role"
          :disabled="是编辑本人"
          :aria-invalid="Boolean(字段错误.role)"
          @change="删除字段错误('role')"
        >
          <AdminOption value="platform_operator" label="平台运营人员" />
          <AdminOption value="super_admin" label="平台超级管理员" />
        </AdminSelect>
        <span v-if="字段错误.role" class="field-error">{{ 字段错误.role }}</span>
      </div>

      <div class="field">
        <label for="status">状态<span class="required-mark" aria-hidden="true">*</span></label>
        <AdminSelect
          id="status"
          v-model="表单.status"
          name="status"
          :disabled="是编辑本人"
          :aria-invalid="Boolean(字段错误.status)"
          @change="删除字段错误('status')"
        >
          <AdminOption value="enabled" label="启用" />
          <AdminOption value="disabled" label="停用" />
        </AdminSelect>
        <span v-if="字段错误.status" class="field-error">{{ 字段错误.status }}</span>
      </div>
    </div>

    <p v-if="!是编辑" class="form-hint">
      初始密码固定为 888888，账号首次登录后必须修改密码。
    </p>
    <p v-if="是编辑本人" class="form-hint">编辑本人账号时，角色和状态已锁定，避免自我提权或停用自己。</p>

    <footer class="form-actions">
      <AdminButton v-if="modal" class="button button-secondary" type="button" :disabled="正在提交" @click="发出('cancel')">取消</AdminButton>
      <RouterLink v-else class="button" to="/platform-users">取消</RouterLink>
      <AdminButton class="button button-primary" type="submit" :disabled="正在提交">
        {{ 正在提交 ? '正在保存…' : 是编辑 ? '保存修改' : '创建账号' }}
      </AdminButton>
    </footer>
  </form>
</template>
