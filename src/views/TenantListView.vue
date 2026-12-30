<script setup lang="ts">
import AdminButton from '../components/AdminButton.vue';
import AdminOverlay from '../components/AdminOverlay.vue';
import TenantCreateView from './TenantCreateView.vue';
import TenantDetailView from './TenantDetailView.vue';
import { 确认离开表单 } from '../unsaved';
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取机构列表 } from '../api';
import type { Tenant } from '../types';

const 创建弹窗 = ref(false);
const 正在创建 = ref(false);
const 资料机构编号 = ref<number | null>(null);
const 资料弹窗被覆盖 = ref(false);
const 机构列表 = ref<Tenant[]>([]);
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 创建成功 = ref(sessionStorage.getItem('tenant_created') === '1');
const 启用数 = computed(() => 机构列表.value.filter((机构) => 机构.status === 'enabled').length);
const 停用数 = computed(() => 机构列表.value.filter((机构) => 机构.status === 'disabled').length);

if (创建成功.value) {
  sessionStorage.removeItem('tenant_created');
}

async function 加载机构() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 结果 = await 获取机构列表();
    机构列表.value = 结果.items;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构列表加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

async function 请求取消创建() {
  if (!正在创建.value && await 确认离开表单()) 创建弹窗.value = false;
}

function 新建成功(机构: Tenant) {
  机构列表.value = [机构, ...机构列表.value];
  创建成功.value = true;
  创建弹窗.value = false;
}

function 资料更新(机构: Tenant) {
  机构列表.value = 机构列表.value.map((记录) => (记录.id === 机构.id ? 机构 : 记录));
}

function 关闭机构资料() {
  资料机构编号.value = null;
  资料弹窗被覆盖.value = false;
}

onMounted(加载机构);
</script>

<template>
  <section class="page-section tenant-management-page">
    <header class="page-heading">
      <div>
        <p class="eyebrow">机构总览</p>
        <h1>机构管理</h1>
        <p class="helper-text">统一查看并维护平台已开通的机构资料。</p>
      </div>
      <AdminButton class="button button-primary" type="button" @click="创建弹窗 = true">新建机构</AdminButton>
    </header>

    <div v-if="创建成功" class="alert alert-success" role="status">机构创建成功</div>

    <section class="governance-summary tenant-directory-summary" aria-label="机构运营概览">
      <article class="governance-summary-card governance-summary-primary">
        <span>机构目录</span>
        <strong>机构总数 {{ 机构列表.length }}</strong>
        <small>平台已开通机构</small>
      </article>
      <article class="governance-summary-card">
        <span>正常运营</span>
        <strong>启用 {{ 启用数 }}</strong>
        <small>可正常登录的机构</small>
      </article>
      <article class="governance-summary-card">
        <span>风险状态</span>
        <strong>停用 {{ 停用数 }}</strong>
        <small>机构账号登录已冻结</small>
      </article>
    </section>

    <div class="panel governance-panel tenant-directory-panel">
      <header class="governance-panel-heading">
        <div>
          <p class="eyebrow">平台机构目录</p>
          <h2>机构资料与品牌</h2>
          <p class="helper-text">统一查看机构全称、简称、联系人、状态与品牌标识；机构启停在资料弹窗由平台超级管理员二次确认。</p>
        </div>
        <span class="read-only-chip">统一机构目录</span>
      </header>
      <div v-if="正在加载" class="state-box">正在加载机构列表…</div>

      <div v-else-if="加载错误" class="state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <AdminButton class="button" type="button" @click="加载机构">重新加载</AdminButton>
      </div>

      <div v-else-if="机构列表.length === 0" class="empty-state">
        <span class="empty-mark" aria-hidden="true">馆</span>
        <h2>还没有机构</h2>
        <p>暂无机构，请先创建首家机构</p>
        <AdminButton class="button button-primary" type="button" @click="创建弹窗 = true">新建机构</AdminButton>
      </div>

      <div v-else class="table-wrap tenant-directory-wrap">
        <table class="data-table tenant-directory-table" aria-label="机构列表">
          <thead>
            <tr>
              <th scope="col">Logo</th>
              <th scope="col">机构全称</th>
              <th scope="col">机构简称</th>
              <th scope="col">联系人</th>
              <th scope="col">联系人手机号</th>
              <th scope="col">状态</th>
              <th scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="机构 in 机构列表" :key="机构.id">
              <td>
                <img class="table-logo" :src="机构.logoUrl" :alt="`${机构.shortName} Logo`" />
              </td>
              <td class="strong-cell tenant-name-cell" :title="机构.fullName">{{ 机构.fullName }}</td>
              <td class="tenant-short-name-cell">{{ 机构.shortName || '—' }}</td>
              <td>{{ 机构.contactName }}</td>
              <td>{{ 机构.contactMobile }}</td>
              <td>
                <span class="status-badge" :class="`status-${机构.status}`">
                  {{ 机构.status === 'enabled' ? '启用' : '停用' }}
                </span>
              </td>
              <td>
                <button class="text-button" type="button" @click="资料机构编号 = 机构.id">查看资料</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <AdminOverlay v-if="创建弹窗" title="新建机构" wide :busy="正在创建" :approve-close="确认离开表单" @close="创建弹窗 = false">
      <TenantCreateView v-model:busy="正在创建" modal @saved="新建成功" @cancel="请求取消创建" />
    </AdminOverlay>

    <AdminOverlay v-if="资料机构编号 !== null" title="机构资料" wide :covered="资料弹窗被覆盖" @close="关闭机构资料">
      <TenantDetailView :key="资料机构编号" v-model:covered="资料弹窗被覆盖" :tenant-id="资料机构编号" modal @close="关闭机构资料" @updated="资料更新" />
    </AdminOverlay>
  </section>
</template>
