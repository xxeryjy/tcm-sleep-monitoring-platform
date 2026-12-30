<script setup lang="ts">
import AdminOverlay from '../components/AdminOverlay.vue';
import AdminButton from '../components/AdminButton.vue';
import AdminInput from '../components/AdminInput.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError, 创建机构管理员, 获取机构详情, 更新机构状态 } from '../api';
import TenantAccountDirectory from '../components/TenantAccountDirectory.vue';
import { 当前用户 } from '../auth';
import type { Tenant, TenantStatus } from '../types';

const 属性 = defineProps<{ tenantId?: number; modal?: boolean }>();
const 覆盖资料 = defineModel<boolean>('covered', { default: false });
const 发出 = defineEmits<{ close: []; updated: [机构: Tenant] }>();
const 路由 = useRoute();
const 机构 = ref<Tenant | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 操作错误 = ref('');
const 操作成功 = ref('');
const 待确认状态 = ref<TenantStatus | null>(null);
const 正在更新 = ref(false);
const 管理员弹窗 = ref(false);
const 账号操作弹窗 = ref(false);
const 管理员手机号 = ref('');
const 管理员字段错误 = ref('');
const 管理员提交错误 = ref('');
const 管理员创建成功 = ref(false);
const 正在创建管理员 = ref(false);
const 账号目录版本 = ref(0);
const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');

watch([管理员弹窗, 待确认状态, 账号操作弹窗], ([创建, 状态确认, 账号操作]) => {
  覆盖资料.value = 创建 || Boolean(状态确认) || 账号操作;
});

function 打开管理员弹窗() {
  管理员手机号.value = '';
  管理员字段错误.value = '';
  管理员提交错误.value = '';
  管理员创建成功.value = false;
  管理员弹窗.value = true;
}

function 关闭管理员弹窗() {
  if (!正在创建管理员.value) 管理员弹窗.value = false;
}

async function 加载资料() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 编号 = 属性.tenantId ?? Number(路由.params.id);
    const 结果 = await 获取机构详情(编号);
    机构.value = 结果.item;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构资料加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

function 请求切换状态() {
  if (!机构.value) return;
  操作错误.value = '';
  操作成功.value = '';
  待确认状态.value = 机构.value.status === 'enabled' ? 'disabled' : 'enabled';
}

function 取消切换状态() {
  if (正在更新.value) return;
  待确认状态.value = null;
}

async function 确认切换状态() {
  if (!机构.value || !待确认状态.value) return;
  const 目标状态 = 待确认状态.value;
  正在更新.value = true;
  操作错误.value = '';
  try {
    const 结果 = await 更新机构状态(机构.value.id, 目标状态);
    机构.value = 结果.item;
    发出('updated', 结果.item);
    待确认状态.value = null;
    操作成功.value = 目标状态 === 'disabled' ? '机构已停用' : '机构已启用';
  } catch (错误) {
    待确认状态.value = null;
    操作错误.value = 错误 instanceof ApiError ? 错误.message : '机构状态更新失败，请稍后重试';
  } finally {
    正在更新.value = false;
  }
}

async function 提交创建管理员() {
  if (!机构.value || 正在创建管理员.value) return;
  管理员字段错误.value = '';
  管理员提交错误.value = '';
  管理员创建成功.value = false;
  const 手机号 = 管理员手机号.value.trim();
  if (!手机号) {
    管理员字段错误.value = '请填写管理员手机号';
    return;
  }
  if (!/^1[3-9]\d{9}$/.test(手机号)) {
    管理员字段错误.value = '请输入正确的 11 位手机号';
    return;
  }

  正在创建管理员.value = true;
  try {
    await 创建机构管理员(机构.value.id, 手机号);
    管理员弹窗.value = false;
    管理员创建成功.value = true;
    账号目录版本.value += 1;
  } catch (错误) {
    if (错误 instanceof ApiError) {
      管理员字段错误.value = 错误.fieldErrors?.mobile ?? '';
      管理员提交错误.value = 错误.message;
    } else {
      管理员提交错误.value = '机构管理员创建失败，请稍后重试';
    }
  } finally {
    正在创建管理员.value = false;
  }
}

onMounted(加载资料);
</script>

<template>
  <section class="page-section tenant-detail-page" :class="{ 'dialog-card tenant-detail-modal-body': modal }">
    <header class="page-heading">
      <div>
        <p class="eyebrow">机构档案</p>
        <h2 v-if="modal">机构资料</h2>
        <h1 v-else>机构资料</h1>
        <p class="helper-text">查看机构基础信息、品牌标识与联系人资料。</p>
      </div>
      <div class="action-group">
        <AdminButton
          v-if="是超级管理员 && 机构"
          class="button"
          type="button"
          @click="请求切换状态"
        >
          {{ 机构.status === 'enabled' ? '停用机构' : '启用机构' }}
        </AdminButton>
        <AdminButton v-if="modal" class="button" type="button" @click="发出('close')">关闭</AdminButton>
        <RouterLink v-else class="button" to="/tenants">返回机构列表</RouterLink>
      </div>
    </header>

    <div v-if="操作错误" class="alert alert-error" role="alert">{{ 操作错误 }}</div>
    <div v-if="操作成功" class="alert alert-success" role="status">{{ 操作成功 }}</div>

    <div v-if="正在加载" class="panel state-box">正在加载机构资料…</div>

    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <AdminButton v-if="modal" class="button" type="button" @click="加载资料">重新加载</AdminButton>
      <RouterLink v-else class="button" to="/tenants">返回机构列表</RouterLink>
    </div>

    <section v-else-if="机构" class="panel detail-card tenant-detail-overview" aria-label="机构详情概览">
      <header class="detail-hero">
        <div class="detail-logo-wrap">
          <img class="detail-logo" :src="机构.logoUrl" :alt="`${机构.shortName} Logo`" />
        </div>
        <div class="detail-title">
          <p class="eyebrow">机构全称</p>
          <h2 :title="机构.fullName">{{ 机构.fullName }}</h2>
          <span class="status-badge" :class="`status-${机构.status}`">
            {{ 机构.status === 'enabled' ? '启用' : '停用' }}
          </span>
        </div>
      </header>

      <dl class="detail-grid">
        <div>
          <dt>机构简称</dt>
          <dd>{{ 机构.shortName }}</dd>
        </div>
        <div>
          <dt>联系人姓名</dt>
          <dd>{{ 机构.contactName }}</dd>
        </div>
        <div>
          <dt>联系人手机号</dt>
          <dd>{{ 机构.contactMobile }}</dd>
        </div>
        <div>
          <dt>机构状态</dt>
          <dd>{{ 机构.status === 'enabled' ? '启用' : '停用' }}</dd>
        </div>
        <div class="detail-wide">
          <dt>备注</dt>
          <dd>{{ 机构.remark || '暂无备注' }}</dd>
        </div>
      </dl>
    </section>

    <section
      v-if="是超级管理员 && 机构 && !正在加载"
      class="panel tenant-admin-panel"
      aria-labelledby="tenant-admin-title"
    >
      <header class="tenant-admin-heading">
        <div>
          <p class="eyebrow">机构账号</p>
          <h2 id="tenant-admin-title">机构管理员</h2>
          <p class="helper-text">
            为 {{ 机构.shortName }} 开通机构管理员。新账号初始密码为 888888，首次登录后必须修改密码。
          </p>
        </div>
        <AdminButton class="button button-primary" type="button" @click="打开管理员弹窗">创建机构管理员</AdminButton>
      </header>
      <div v-if="管理员创建成功" class="alert alert-success tenant-admin-alert" role="status">
        机构管理员创建成功
      </div>
    </section>

    <AdminOverlay v-if="管理员弹窗 && 机构" title="创建机构管理员" :busy="正在创建管理员" @close="关闭管理员弹窗">
      <section class="dialog-card">
        <h2>创建机构管理员</h2>
        <p class="helper-text">为 {{ 机构.shortName }} 开通机构管理员。首次登录时需修改初始密码。</p>
        <form class="admin-short-form" novalidate @submit.prevent="提交创建管理员">
          <div v-if="管理员提交错误" class="alert alert-error" role="alert">{{ 管理员提交错误 }}</div>
          <div class="field">
            <label for="tenant-admin-mobile">管理员手机号</label>
            <AdminInput
              id="tenant-admin-mobile"
              v-model="管理员手机号"
              name="tenantAdminMobile"
              type="tel"
              inputmode="numeric"
              autocomplete="off"
              placeholder="请输入 11 位手机号"
              :aria-invalid="Boolean(管理员字段错误)"
              :aria-describedby="管理员字段错误 ? 'tenant-admin-mobile-error' : undefined"
              @input="管理员字段错误 = ''"
            />
            <span
              v-if="管理员字段错误"
              id="tenant-admin-mobile-error"
              class="field-error"
            >{{ 管理员字段错误 }}</span>
          </div>
          <div class="dialog-actions">
            <AdminButton class="button" type="button" :disabled="正在创建管理员" @click="关闭管理员弹窗">取消</AdminButton>
            <AdminButton class="button button-primary" type="submit" :disabled="正在创建管理员">
              {{ 正在创建管理员 ? '正在创建…' : '创建机构管理员' }}
            </AdminButton>
          </div>
        </form>
      </section>
    </AdminOverlay>

    <section
      v-if="机构 && !正在加载"
      class="panel tenant-account-panel"
      aria-labelledby="tenant-account-title"
    >
      <header class="tenant-admin-heading">
        <div>
          <p class="eyebrow">账号治理</p>
          <h2 id="tenant-account-title">机构账号</h2>
          <p class="helper-text">
            查看当前机构全部账号。平台运营人员仅可只读查看；平台超级管理员可停用任意机构账号，平台停用优先于机构侧状态。
          </p>
        </div>
      </header>
      <TenantAccountDirectory
        :refresh-version="账号目录版本"
        v-model:covered="账号操作弹窗"
        mode="platform"
        :tenant-id="机构.id"
        :can-manage-platform="是超级管理员"
      />
    </section>

    <AdminOverlay v-if="待确认状态 && 机构" :title="待确认状态 === 'disabled' ? '确认停用机构' : '确认启用机构'" :busy="正在更新" @close="取消切换状态">
      <section
        class="dialog-card"
      >
        <p class="eyebrow">机构状态确认</p>
        <h2 id="tenant-status-dialog-title">
          {{ 待确认状态 === 'disabled' ? '确认停用机构' : '确认启用机构' }}
        </h2>
        <p>
          {{ 待确认状态 === 'disabled'
            ? `停用 ${机构.fullName} 后，该机构所有在线用户的现有登录会立即失效且无法继续登录。`
            : `启用 ${机构.fullName} 后，该机构账号可重新登录。` }}
        </p>
        <div class="dialog-actions">
          <AdminButton class="button" type="button" :disabled="正在更新" @click="取消切换状态">取消</AdminButton>
          <AdminButton
            class="button button-primary"
            type="button"
            :disabled="正在更新"
            @click="确认切换状态"
          >
            {{ 正在更新
              ? '正在处理…'
              : 待确认状态 === 'disabled' ? '确认停用' : '确认启用' }}
          </AdminButton>
        </div>
      </section>
    </AdminOverlay>
  </section>
</template>
