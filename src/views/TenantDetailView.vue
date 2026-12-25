<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { ApiError, 获取机构详情 } from '../api';
import type { Tenant } from '../types';

const 路由 = useRoute();
const 机构 = ref<Tenant | null>(null);
const 正在加载 = ref(true);
const 加载错误 = ref('');

async function 加载资料() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    const 编号 = Number(路由.params.id);
    const 结果 = await 获取机构详情(编号);
    机构.value = 结果.item;
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构资料加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

onMounted(加载资料);
</script>

<template>
  <section class="page-section">
    <header class="page-heading">
      <div>
        <p class="eyebrow">机构档案</p>
        <h1>机构资料</h1>
        <p class="helper-text">查看机构基础信息、品牌标识与联系人资料。</p>
      </div>
      <RouterLink class="button" to="/tenants">返回机构列表</RouterLink>
    </header>

    <div v-if="正在加载" class="panel state-box">正在加载机构资料…</div>

    <div v-else-if="加载错误" class="panel state-box">
      <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
      <RouterLink class="button" to="/tenants">返回机构列表</RouterLink>
    </div>

    <article v-else-if="机构" class="panel detail-card">
      <header class="detail-hero">
        <div class="detail-logo-wrap">
          <img class="detail-logo" :src="机构.logoUrl" :alt="`${机构.shortName} Logo`" />
        </div>
        <div class="detail-title">
          <p class="eyebrow">机构全称</p>
          <h2>{{ 机构.fullName }}</h2>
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
    </article>
  </section>
</template>
