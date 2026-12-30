import { createRouter, createWebHistory } from 'vue-router';
import AppShell from './components/AppShell.vue';
import { 当前用户, 确认登录状态, 登录后首页 } from './auth';
import type { UserRole } from './types';
import LoginView from './views/LoginView.vue';

const 路由 = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: AppShell,
      meta: { requiresAuth: true },
      children: [
        { path: '', redirect: '/workbench' },
        {
          path: 'workbench',
          name: 'platform-workbench',
          component: () => import('./views/PlatformWorkbenchView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'devices',
          name: 'devices',
          component: () => import('./views/DeviceCatalogView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants',
          name: 'tenants',
          component: () => import('./views/TenantListView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants/new',
          name: 'tenant-create',
          component: () => import('./views/TenantCreateView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants/:id',
          name: 'tenant-detail',
          component: () => import('./views/TenantDetailView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'patients',
          name: 'patients',
          component: () => import('./views/PlatformPatientManagementView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'preset-tags',
          name: 'preset-tags',
          component: () => import('./views/PlatformPresetTagsView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'abnormal-rules',
          name: 'abnormal-rules',
          component: () => import('./views/AbnormalRulesView.vue'),
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'platform-users',
          name: 'platform-users',
          component: () => import('./views/PlatformAccountListView.vue'),
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'platform-users/new',
          name: 'platform-user-create',
          component: () => import('./views/PlatformAccountFormView.vue'),
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'platform-users/:id/edit',
          name: 'platform-user-edit',
          component: () => import('./views/PlatformAccountFormView.vue'),
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'audit-logs',
          name: 'audit-logs',
          component: () => import('./views/AuditLogView.vue'),
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'tenant',
          name: 'tenant-workspace',
          component: () => import('./views/TenantWorkspaceView.vue'),
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/devices',
          name: 'tenant-devices',
          component: () => import('./views/TenantDevicesView.vue'),
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/patients',
          name: 'tenant-patients',
          component: () => import('./views/TenantPatientsView.vue'),
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/patients/:id/report',
          name: 'tenant-patient-report',
          component: () => import('./views/TenantPatientReportView.vue'),
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/abnormal-events',
          name: 'tenant-abnormal-events',
          component: () => import('./views/TenantAbnormalEventsView.vue'),
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/accounts',
          name: 'tenant-accounts',
          component: () => import('./views/TenantAccountListView.vue'),
          meta: { roles: ['tenant_admin'] },
        },
        {
          path: 'account/password',
          name: 'account-password',
          component: () => import('./views/AccountPasswordView.vue'),
        },
      ],
    },
    {
      path: '/change-password',
      name: 'change-password',
      component: () => import('./views/ChangePasswordView.vue'),
      meta: { requiresAuth: true },
    },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
});

路由.beforeEach(async (目标) => {
  await 确认登录状态();
  const 需要登录 = 目标.matched.some((记录) => 记录.meta.requiresAuth);
  if (需要登录 && !当前用户.value) {
    return { name: 'login', query: { redirect: 目标.fullPath } };
  }

  if (当前用户.value?.mustChangePassword && 目标.name !== 'change-password' && 目标.name !== 'login') {
    return { name: 'change-password' };
  }
  if (目标.name === 'change-password') {
    if (!当前用户.value) return { name: 'login' };
    if (!当前用户.value.mustChangePassword) return 登录后首页(当前用户.value.role);
  }
  if (目标.name === 'login' && 当前用户.value) {
    return 当前用户.value.mustChangePassword
      ? { name: 'change-password' }
      : 登录后首页(当前用户.value.role);
  }

  const 允许角色 = 目标.meta.roles as UserRole[] | undefined;
  if (允许角色 && 当前用户.value && !允许角色.includes(当前用户.value.role)) {
    return 登录后首页(当前用户.value.role);
  }
  return true;
});

export default 路由;
