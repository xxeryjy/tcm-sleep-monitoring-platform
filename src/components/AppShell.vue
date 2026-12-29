<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, 获取机构工作区, 退出登录 } from '../api';
import { 当前用户, 清除当前用户 } from '../auth';
import type { TenantWorkspaceResponse } from '../types';

interface 导航项 {
  label: string;
  to: string;
  图标: string;
}

interface 导航组 {
  title: string;
  items: 导航项[];
}

const 路由 = useRoute();
const 导航 = useRouter();
const 是机构端 = computed(() =>
  ['tenant_admin', 'tenant_viewer'].includes(当前用户.value?.role ?? ''),
);
const 是机构管理员 = computed(() => 当前用户.value?.role === 'tenant_admin');
const 是超级管理员 = computed(() => 当前用户.value?.role === 'super_admin');
const 工作区 = ref<TenantWorkspaceResponse | null>(null);
const 品牌加载错误 = ref('');
const 侧栏收起 = ref(false);
const 窄屏 = ref(false);
let 已手动切换侧栏 = false;
const 退出确认显示 = ref(false);
const 退出错误 = ref('');
const 正在退出 = ref(false);

const 角色名称 = computed(() => {
  if (当前用户.value?.role === 'super_admin') return '平台超级管理员';
  if (当前用户.value?.role === 'platform_operator') return '平台运营人员';
  if (当前用户.value?.role === 'tenant_admin') return '机构管理员';
  return '机构普通只读账号';
});
const 账号标识 = computed(() => 当前用户.value?.mobile || 当前用户.value?.username || '');
const 账号首字 = computed(() =>
  是机构端.value ? (是机构管理员.value ? '机' : '只') : 是超级管理员.value ? '管' : '运',
);
const 机构简称 = computed(() => 工作区.value?.tenant.shortName || '机构');
const 机构全称 = computed(() => 工作区.value?.tenant.fullName || '机构管理端');
const 机构首字 = computed(() => 机构简称.value.slice(0, 1) || '机');
const 主页路径 = computed(() => (是机构端.value ? '/tenant' : '/tenants'));

const 页面标题 = computed(() => {
  const 标题表: Record<string, string> = {
    'platform-workbench': '平台工作台',
    tenants: '机构管理',
    'tenant-create': '新建机构',
    'tenant-detail': '机构资料',
    devices: '设备目录',
    patients: '患者管理',
    'preset-tags': '标签模板',
    'abnormal-rules': '异常规则',
    'platform-users': '平台账号',
    'platform-user-create': '新建平台账号',
    'platform-user-edit': '编辑平台账号',
    'audit-logs': '操作审计',
    'tenant-workspace': '机构工作台',
    'tenant-devices': '设备管理',
    'tenant-patients': '患者管理',
    'tenant-patient-report': '睡眠报告',
    'tenant-abnormal-events': '异常事件',
    'tenant-accounts': '账号管理',
    'account-password': '修改密码',
  };
  return 标题表[String(路由.name ?? '')] ?? '管理端';
});

const 面包屑 = computed<[{ label: string; to: string }, { label: string }]>(() => [
  {
    label: 是机构端.value ? '机构管理端' : '平台管理端',
    to: 主页路径.value,
  },
  { label: 页面标题.value },
]);

const 平台导航组 = computed<导航组[]>(() => {
  const 分组: 导航组[] = [
    {
      title: '运营总览',
      items: [{ label: '平台工作台', to: '/workbench', 图标: '台' }],
    },
    {
      title: '机构与患者',
      items: [
        { label: '机构管理', to: '/tenants', 图标: '机' },
        { label: '设备目录', to: '/devices', 图标: '设' },
        { label: '患者管理', to: '/patients', 图标: '患' },
        { label: '标签模板', to: '/preset-tags', 图标: '签' },
      ],
    },
  ];
  if (是超级管理员.value) {
    分组.push({
      title: '平台治理',
      items: [
        { label: '异常规则', to: '/abnormal-rules', 图标: '规' },
        { label: '平台账号', to: '/platform-users', 图标: '号' },
        { label: '操作审计', to: '/audit-logs', 图标: '审' },
      ],
    });
  } else {
    分组.push({
      title: '账号查看',
      items: [{ label: '平台账号', to: '/platform-users', 图标: '号' }],
    });
  }
  return 分组;
});

const 机构导航组 = computed<导航组[]>(() => {
  const 分组: 导航组[] = [
    {
      title: '睡眠监护',
      items: [
        { label: '机构工作台', to: '/tenant', 图标: '台' },
        { label: '设备管理', to: '/tenant/devices', 图标: '设' },
        { label: '患者管理', to: '/tenant/patients', 图标: '患' },
        { label: '异常事件', to: '/tenant/abnormal-events', 图标: '警' },
      ],
    },
  ];
  if (是机构管理员.value) {
    分组.push({
      title: '机构管理',
      items: [{ label: '账号管理', to: '/tenant/accounts', 图标: '号' }],
    });
  }
  return 分组;
});

const 当前导航组 = computed(() => (是机构端.value ? 机构导航组.value : 平台导航组.value));

function 是当前菜单(路径: string) {
  if (路径 === '/tenants') return 路由.path === '/tenants' || 路由.path.startsWith('/tenants/');
  if (路径 === '/platform-users') return 路由.path.startsWith('/platform-users');
  if (路径 === '/tenant/patients') return 路由.path === '/tenant/patients' || 路由.path.startsWith('/tenant/patients/');
  return 路由.path === 路径;
}

function 更新窄屏状态() {
  const 新窄屏 = window.innerWidth < 1024;
  窄屏.value = 新窄屏;
  if (!已手动切换侧栏) 侧栏收起.value = 新窄屏;
}

function 切换侧栏() {
  已手动切换侧栏 = true;
  侧栏收起.value = !侧栏收起.value;
}

async function 加载机构品牌() {
  if (!是机构端.value) {
    工作区.value = null;
    品牌加载错误.value = '';
    return;
  }
  try {
    工作区.value = await 获取机构工作区();
    品牌加载错误.value = '';
  } catch (错误) {
    工作区.value = null;
    品牌加载错误.value = 错误 instanceof ApiError ? 错误.message : '机构品牌加载失败';
  }
}

function 打开退出确认() {
  退出错误.value = '';
  退出确认显示.value = true;
}

async function 确认退出登录() {
  退出错误.value = '';
  正在退出.value = true;
  try {
    await 退出登录();
    清除当前用户();
    退出确认显示.value = false;
    await 导航.replace({ name: 'login' });
  } catch (错误) {
    退出错误.value = 错误 instanceof ApiError ? 错误.message : '退出登录失败，请稍后重试';
  } finally {
    正在退出.value = false;
  }
}

function 更新页面标题() {
  if (!当前用户.value) {
    document.title = '睡眠监护平台';
    return;
  }
  if (是机构端.value) {
    const 品牌 = 工作区.value?.tenant.shortName || '机构';
    document.title = `${品牌} · ${页面标题.value} · 睡眠监护平台`;
    return;
  }
  document.title = `${页面标题.value} · 睡眠监护平台`;
}

watch(
  () => 当前用户.value?.role,
  async () => {
    await 加载机构品牌();
  },
  { immediate: true },
);

watch(
  [() => 当前用户.value?.role, () => 工作区.value?.tenant.shortName, () => 路由.name],
  更新页面标题,
  { immediate: true },
);

onMounted(() => {
  更新窄屏状态();
  window.addEventListener('resize', 更新窄屏状态);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', 更新窄屏状态);
});
</script>

<template>
  <div
    class="unified-shell"
    :class="{ 'sidebar-collapsed': 侧栏收起, 'shell--night-ledger-platform': !是机构端, 'shell--night-ledger-tenant': 是机构端 }"
  >
    <aside class="app-sidebar" aria-label="侧栏导航">
      <div class="sidebar-brand" aria-label="侧栏品牌">
        <template v-if="是机构端">
          <img
            v-if="工作区"
            class="sidebar-logo"
            :src="工作区.tenant.logoUrl"
            :alt="`${机构简称} Logo`"
          />
          <span v-else class="sidebar-seal" aria-hidden="true">{{ 机构首字 }}</span>
          <span class="sidebar-brand-copy">
            <strong>{{ 机构简称 }}睡眠监护</strong>
            <small>{{ 机构全称 }}</small>
          </span>
        </template>
        <template v-else>
          <span class="sidebar-brand-mark" aria-hidden="true">
            <i></i><i></i><i></i><i></i>
          </span>
          <span class="sidebar-brand-copy">
            <strong>睡眠监护平台</strong>
            <small>平台管理端</small>
          </span>
        </template>
      </div>

      <div class="sidebar-nav-scroll">
        <nav :aria-label="是机构端 ? '机构端主导航' : '平台端主导航'">
          <section v-for="分组 in 当前导航组" :key="分组.title" class="sidebar-nav-group">
            <p class="sidebar-nav-title">{{ 分组.title }}</p>
            <RouterLink
              v-for="菜单 in 分组.items"
              :key="菜单.to"
              v-slot="{ href, navigate }"
              :to="菜单.to"
              custom
            >
              <a
                :href="href"
                class="sidebar-nav-item"
                :class="{ 'is-active': 是当前菜单(菜单.to) }"
                :aria-current="是当前菜单(菜单.to) ? 'page' : undefined"
                :title="侧栏收起 ? 菜单.label : undefined"
                @click="navigate"
              >
                <span class="sidebar-nav-icon" aria-hidden="true">{{ 菜单.图标 }}</span>
                <span class="sidebar-nav-label">{{ 菜单.label }}</span>
              </a>
            </RouterLink>
          </section>
        </nav>
      </div>

      <div class="sidebar-account">
        <span class="sidebar-account-mark" aria-hidden="true">{{ 账号首字 }}</span>
        <span class="sidebar-account-copy">
          <strong>{{ 账号标识 }}</strong>
          <small>{{ 角色名称 }}</small>
        </span>
      </div>
    </aside>

    <div class="app-stage">
      <header class="app-topbar">
        <button
          class="sidebar-toggle"
          type="button"
          :aria-label="侧栏收起 ? '展开侧栏' : '收起侧栏'"
          :aria-expanded="!侧栏收起"
          @click="切换侧栏"
        >
          <span aria-hidden="true">{{ 侧栏收起 ? '☰' : '‹' }}</span>
        </button>

        <div class="topbar-context">
          <div class="topbar-brand" aria-label="顶栏品牌">
            <template v-if="是机构端">
              <strong>{{ 机构全称 }}</strong>
              <span>机构管理端</span>
            </template>
            <template v-else>
              <strong>平台管理端</strong>
              <span>睡眠监护平台</span>
            </template>
          </div>
          <nav class="breadcrumbs" aria-label="面包屑">
            <ol>
              <li>
                <RouterLink :to="面包屑[0].to">{{ 面包屑[0].label }}</RouterLink>
              </li>
              <li aria-hidden="true">/</li>
              <li aria-current="page">{{ 面包屑[1].label }}</li>
            </ol>
          </nav>
        </div>

        <div class="topbar-actions">
          <div class="shell-account" aria-label="当前登录账号">
            <span class="shell-account-mark" aria-hidden="true">{{ 账号首字 }}</span>
            <span class="shell-account-copy">
              <strong>{{ 账号标识 }}</strong>
              <small v-if="!是机构管理员 && 是机构端" class="read-only-chip">只读账号</small>
            </span>
          </div>
          <RouterLink class="topbar-action" to="/account/password">修改密码</RouterLink>
          <button class="topbar-action" type="button" @click="打开退出确认">退出登录</button>
        </div>
      </header>

      <main class="app-workspace">
        <RouterView />
      </main>

      <footer v-if="是机构端" class="tenant-disclaimer" role="note">
        <span aria-hidden="true">!</span>
        监测数据仅供参考，不作为临床诊断依据
      </footer>
    </div>

    <div v-if="退出确认显示" class="dialog-backdrop" @click.self="退出确认显示 = false">
      <section
        class="dialog-card shell-confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="确认退出登录"
      >
        <p class="eyebrow">会话安全</p>
        <h2>退出当前账号</h2>
        <p>退出后将返回登录页，当前会话立即失效；未提交的页面输入不会保留。</p>
        <div v-if="退出错误" class="alert alert-error" role="alert">{{ 退出错误 }}</div>
        <div class="dialog-actions">
          <button class="button button-secondary" type="button" :disabled="正在退出" @click="退出确认显示 = false">
            取消
          </button>
          <button class="button button-primary" type="button" :disabled="正在退出" @click="确认退出登录">
            {{ 正在退出 ? '正在退出…' : '确认退出' }}
          </button>
        </div>
      </section>
    </div>
  </div>
</template>
