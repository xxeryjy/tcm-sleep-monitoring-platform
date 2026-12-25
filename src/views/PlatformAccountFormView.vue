<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, 创建平台账号, 获取平台账号列表, 更新平台账号 } from '../api';
import { 当前用户 } from '../auth';
import type { AccountStatus, PlatformAccount, PlatformRole } from '../types';
import type { 平台账号输入 } from '../api';

const 路由 = useRoute();
const 导航 = useRouter();
const 编号 = computed(() => (路由.params.id ? Number(路由.params.id) : null));
const 是编辑 = computed(() => 编号.value !== null);
const 原账号 = ref<PlatformAccount | null>(null);
const 正在加载 = ref(是编辑.value);
const 加载错误 = ref('');
const 提交错误 = ref('');
const 字段错误 = ref<Record<string, string>>({});
const 正在提交 = ref(false);

const 表单 = reactive({
  mobile: '',
  role: 'platform_operator' as PlatformRole,
  status: 'enabled' as AccountStatus,
});

const 是编辑本人 = computed(() => 是编辑.value && 当前用户.value?.id === 编号.value);
const 不可编辑初始管理员 = computed(() => {
  return 是编辑.value && 原账号.value?.username === 'admin' && !原账号.value?.mobile;
});

function 删除字段错误(字段: string) {
  if (!字段错误.value[字段]) return;
  const 新错误 = { ...字段错误.value };
  delete 新错误[字段];
  字段错误.value = 新错误;
}

async function 加载账号() {
  if (!是编辑.value || !编号.value) {
    正在加载.value = false;
    return;
  }
  try {
    const 结果 = await 获取平台账号列表();
    const 账号 = 结果.items.find((记录) => 记录.id === 编号.value);
    if (!账号) {
      加载错误.value = '平台账号不存在或已被移除';
      return;
    }
    原账号.value = 账号;
    表单.mobile = 账号.mobile ?? '';
    表单.role = 账号.role;
    表单.status = 账号.status;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '平台账号加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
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
  提交错误.value = '';
  if (!校验表单()) return;

  正在提交.value = true;
  try {
    if (!是编辑.value || !编号.value) {
      const 输入: 平台账号输入 = {
        mobile: 表单.mobile.trim(),
        role: 表单.role,
        status: 表单.status,
      };
      await 创建平台账号(输入);
      sessionStorage.setItem('platform_account_created', '1');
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
      await 更新平台账号(编号.value, 输入);
      sessionStorage.setItem('platform_account_updated', '1');
    }
    await 导航.push('/platform-users');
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

    <form v-else class="panel form-panel" @submit.prevent="提交保存" novalidate>
      <div v-if="提交错误" class="alert alert-error" role="alert">{{ 提交错误 }}</div>

      <div class="form-grid">
        <div class="field">
          <label for="mobile">手机号<span class="required-mark" aria-hidden="true">*</span></label>
          <input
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
          <select
            id="role"
            v-model="表单.role"
            name="role"
            :disabled="是编辑本人"
            :aria-invalid="Boolean(字段错误.role)"
            @change="删除字段错误('role')"
          >
            <option value="platform_operator">平台运营人员</option>
            <option value="super_admin">平台超级管理员</option>
          </select>
          <span v-if="字段错误.role" class="field-error">{{ 字段错误.role }}</span>
        </div>

        <div class="field">
          <label for="status">状态<span class="required-mark" aria-hidden="true">*</span></label>
          <select
            id="status"
            v-model="表单.status"
            name="status"
            :disabled="是编辑本人"
            :aria-invalid="Boolean(字段错误.status)"
            @change="删除字段错误('status')"
          >
            <option value="enabled">启用</option>
            <option value="disabled">停用</option>
          </select>
          <span v-if="字段错误.status" class="field-error">{{ 字段错误.status }}</span>
        </div>
      </div>

      <p v-if="!是编辑" class="form-hint">
        初始密码固定为 888888，账号首次登录后必须修改密码。
      </p>
      <p v-if="是编辑本人" class="form-hint">编辑本人账号时，角色和状态已锁定，避免自我提权或停用自己。</p>

      <footer class="form-actions">
        <RouterLink class="button" to="/platform-users">取消</RouterLink>
        <button class="button button-primary" type="submit" :disabled="正在提交">
          {{ 正在提交 ? '正在保存…' : 是编辑 ? '保存修改' : '创建账号' }}
        </button>
      </footer>
    </form>
  </section>
</template>
