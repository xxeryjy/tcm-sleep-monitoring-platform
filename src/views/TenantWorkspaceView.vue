<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ApiError, 获取机构工作区 } from '../api';
import { 当前用户 } from '../auth';
import type { TenantWorkspaceResponse } from '../types';

const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 正在加载 = ref(true);
const 加载错误 = ref('');
const 免责声明 = '监测数据仅供参考，不作为临床诊断依据';

async function 加载工作区() {
  正在加载.value = true;
  加载错误.value = '';
  try {
    工作区.value = await 获取机构工作区();
  } catch (错误) {
    加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构工作区加载失败，请稍后重试';
  } finally {
    正在加载.value = false;
  }
}

onMounted(加载工作区);
</script>

<template>
  <div class="app-shell tenant-shell">
    <header class="topbar">
      <div class="brand" aria-label="机构品牌">
        <img
          v-if="工作区"
          class="tenant-brand-logo"
          :src="工作区.tenant.logoUrl"
          :alt="`${工作区.tenant.shortName} Logo`"
        />
        <span v-else class="brand-seal" aria-hidden="true">机</span>
        <span class="brand-copy">
          <strong>{{ 工作区 ? `${工作区.tenant.shortName}睡眠监护` : '机构睡眠监护' }}</strong>
          <small>机构管理端</small>
        </span>
      </div>

      <nav class="main-nav" aria-label="机构主导航">
        <RouterLink to="/tenant">机构工作台</RouterLink>
        <RouterLink to="/tenant/devices">设备管理</RouterLink>
        <RouterLink to="/tenant/patients">患者管理</RouterLink>
        <RouterLink to="/tenant/abnormal-events">异常事件</RouterLink>
        <RouterLink v-if="是机构管理员" to="/tenant/accounts">账号管理</RouterLink>
      </nav>

      <div class="account-chip" aria-label="当前登录账号">
        <span class="account-mark" aria-hidden="true">{{ 是机构管理员 ? '机' : '只' }}</span>
        <span>{{ 当前用户?.mobile || 当前用户?.username || '' }}</span>
        <span v-if="!是机构管理员" class="read-only-chip">只读账号</span>
      </div>
    </header>

    <main class="workspace tenant-workspace">
      <div v-if="正在加载" class="panel state-box">正在加载机构工作区…</div>

      <div v-else-if="加载错误" class="panel state-box">
        <div class="alert alert-error" role="alert">{{ 加载错误 }}</div>
        <button class="button" type="button" @click="加载工作区">重新加载</button>
      </div>

      <section v-else-if="工作区" class="page-section">
        <header class="page-heading">
          <div>
            <p class="eyebrow">机构专属空间</p>
            <h1>{{ 是机构管理员 ? '机构管理端' : '机构只读工作区' }}</h1>
            <p class="helper-text">
              {{
                是机构管理员
                  ? `当前已进入 ${工作区.tenant.fullName} 的机构工作区。`
                  : `当前以只读账号身份访问 ${工作区.tenant.fullName}，仅可查看机构信息。`
              }}
            </p>
          </div>
        </header>

        <section class="panel tenant-welcome" aria-label="机构工作区概览">
          <div>
            <p class="eyebrow">所属机构</p>
            <h2>{{ 工作区.tenant.fullName }}</h2>
            <p class="helper-text">
              工作区品牌按机构简称展示，机构数据仅在当前登录账号所属机构范围内访问{{
                是机构管理员 ? '，普通账号只能只读查看。' : '，当前账号不具备任何写入权限。'
              }}
            </p>
          </div>
          <dl class="tenant-summary">
            <div>
              <dt>机构简称</dt>
              <dd>{{ 工作区.tenant.shortName }}</dd>
            </div>
            <div>
              <dt>联系人</dt>
              <dd>{{ 工作区.tenant.contactName }}</dd>
            </div>
            <div>
              <dt>机构状态</dt>
              <dd>{{ 工作区.tenant.status === 'enabled' ? '启用' : '停用' }}</dd>
            </div>
          </dl>
        </section>
      </section>
    </main>

    <footer class="tenant-disclaimer" role="note">
      <span aria-hidden="true">!</span>
      {{ 免责声明 }}
    </footer>
  </div>
</template>
