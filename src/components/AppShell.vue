<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError, 获取机构工作区, 退出登录 } from '../api';
import { 当前用户, 清除当前用户, 登录后首页 } from '../auth';
import AppIcon from './AppIcon.vue';
import type { IconName } from './AppIcon.vue';
import { 有未保存修改 } from '../unsaved';
import ConfirmDialog from './ConfirmDialog.vue';
import AdminOverlay from './AdminOverlay.vue';
import PasswordChangeForm from './PasswordChangeForm.vue';
import type { TenantWorkspaceResponse } from '../types';

interface 导航项 {
  label: string;
  to: string;
  图标: IconName;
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
const 账号菜单显示 = ref(false);
const 修改密码弹窗 = ref(false);
const 正在修改密码 = ref(false);
const 账号菜单区域 = ref<HTMLElement | null>(null);
const 账号菜单按钮 = ref<HTMLButtonElement | null>(null);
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
const 机构简称 = computed(() => 工作区.value?.tenant.shortName || '机构');
const 机构全称 = computed(() => 工作区.value?.tenant.fullName || '机构管理端');
const 机构首字 = computed(() => 机构简称.value.slice(0, 1) || '机');
const 主页路径 = computed(() => 当前用户.value ? 登录后首页(当前用户.value.role) : '/');

const 页面标题 = computed(() => {
  const 标题表: Record<string, string> = {
    'platform-workbench': '平台工作台',
    tenants: '机构管理',
    'tenant-create': '新建机构',
    'tenant-detail': '机构资料',
    devices: '设备目录',
    patients: '患者管理',
    'preset-tags': '预设标签',
    'abnormal-rules': '异常规则',
    'platform-users': '平台账号',
    'platform-user-create': '新建平台账号',
    'platform-user-edit': '编辑平台账号',
    'audit-logs': '操作审计',
    'tenant-workspace': '机构工作台',
    'tenant-devices': '设备管理',
    'tenant-patients': '患者档案',
    'tenant-patient-report': '睡眠报告详情',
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
      items: [{ label: '平台工作台', to: '/workbench', 图标: 'workbench' }],
    },
    {
      title: '机构与患者',
      items: [
        { label: '机构管理', to: '/tenants', 图标: 'organization' },
        { label: '设备目录', to: '/devices', 图标: 'device' },
        { label: '患者管理', to: '/patients', 图标: 'patient' },
        { label: '预设标签', to: '/preset-tags', 图标: 'tag' },
      ],
    },
  ];
  if (是超级管理员.value) {
    分组.push({
      title: '平台治理',
      items: [
        { label: '异常规则', to: '/abnormal-rules', 图标: 'rule' },
        { label: '平台账号', to: '/platform-users', 图标: 'account' },
        { label: '操作审计', to: '/audit-logs', 图标: 'audit' },
      ],
    });
  } else {
    分组.push({
      title: '账号查看',
      items: [{ label: '平台账号', to: '/platform-users', 图标: 'account' }],
    });
  }
  return 分组;
});

const 机构导航组 = computed<导航组[]>(() => {
  const 分组: 导航组[] = [
    {
      title: '睡眠监护',
      items: [
        { label: '机构工作台', to: '/tenant', 图标: 'workbench' },
        { label: '设备管理', to: '/tenant/devices', 图标: 'device' },
        { label: '患者档案', to: '/tenant/patients', 图标: 'patient' },
        { label: '异常事件', to: '/tenant/abnormal-events', 图标: 'alert' },
      ],
    },
  ];
  if (是机构管理员.value) {
    分组.push({
      title: '机构管理',
      items: [{ label: '账号管理', to: '/tenant/accounts', 图标: 'account' }],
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

function 关闭账号菜单(恢复焦点 = false) {
  账号菜单显示.value = false;
  if (恢复焦点) 账号菜单按钮.value?.focus();
}

function 点击账号菜单外部(事件: MouseEvent) {
  if (事件.target instanceof Node && !账号菜单区域.value?.contains(事件.target)) 关闭账号菜单();
}

function 打开修改密码() {
  关闭账号菜单(true);
  修改密码弹窗.value = true;
}

function 关闭修改密码() {
  if (!正在修改密码.value) 修改密码弹窗.value = false;
}

function 请求退出登录() {
  关闭账号菜单(true);
  退出错误.value = '';
  if (有未保存修改()) 退出确认显示.value = true;
  else void 确认退出登录();
}

async function 确认退出登录() {
  if (正在退出.value) return;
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
  () => { 更新页面标题(); 关闭账号菜单(); },
  { immediate: true },
);

onMounted(() => {
  更新窄屏状态();
  window.addEventListener('resize', 更新窄屏状态);
  document.addEventListener('click', 点击账号菜单外部);
});

onBeforeUnmount(() => {
  window.removeEventListener('resize', 更新窄屏状态);
  document.removeEventListener('click', 点击账号菜单外部);
});
</script>

<template>
  <div
    class="unified-shell admin-theme"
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
                :aria-label="菜单.label"
                :data-tooltip="侧栏收起 ? 菜单.label : undefined"
                @click="navigate"
              >
                <span class="sidebar-nav-icon"><AppIcon :name="菜单.图标" /></span>
                <span class="sidebar-nav-label">{{ 菜单.label }}</span>
              </a>
            </RouterLink>
          </section>
        </nav>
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
          <AppIcon :name="侧栏收起 ? 'expand' : 'collapse'" />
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

        <div ref="账号菜单区域" class="topbar-actions ui-account-area" @keydown.esc.stop="关闭账号菜单(true)">
          <button ref="账号菜单按钮" class="ui-account-trigger" type="button" aria-label="账号菜单" aria-controls="shell-account-actions" :aria-expanded="账号菜单显示" @click="账号菜单显示 = !账号菜单显示">
            <span class="shell-account-mark"><AppIcon name="patient" /></span>
            <span class="ui-account-name">{{ 账号标识 }}</span>
            <AppIcon name="down" />
          </button>
          <div v-show="账号菜单显示" id="shell-account-actions" class="ui-account-popover">
            <div class="ui-account-identity"><strong>{{ 账号标识 }}</strong><small>{{ 角色名称 }}</small></div>
            <button type="button" @click="打开修改密码"><AppIcon name="key" />修改密码</button>
            <button class="ui-account-signout" type="button" :disabled="正在退出" @click="请求退出登录"><AppIcon name="logout" />退出登录</button>
          </div>
        </div>
      </header>

      <main class="app-workspace">
        <div v-if="退出错误 && !退出确认显示" class="alert alert-error" role="alert">{{ 退出错误 }}</div>
        <RouterView />
      </main>

      <footer v-if="是机构端" class="tenant-disclaimer" role="note">
        <span aria-hidden="true">!</span>
        监测数据仅供参考，不作为临床诊断依据
      </footer>
    </div>

    <AdminOverlay v-if="修改密码弹窗" title="修改密码" :busy="正在修改密码" @close="关闭修改密码">
      <section class="dialog-card">
        <h2>修改密码</h2>
        <p>修改成功后，需要使用新密码重新登录。</p>
        <PasswordChangeForm v-model:busy="正在修改密码" modal @cancel="关闭修改密码" />
      </section>
    </AdminOverlay>

    <ConfirmDialog v-if="退出确认显示" title="放弃未保存的修改？" confirm-label="放弃修改并退出" cancel-label="继续编辑" :busy="正在退出" :error="退出错误" @cancel="退出确认显示 = false" @confirm="确认退出登录">
      退出登录后，本次填写的内容不会保留。
    </ConfirmDialog>
  </div>
</template>
