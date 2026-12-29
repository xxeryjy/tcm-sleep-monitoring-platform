import { createRouter, createWebHistory } from 'vue-router';
import AppShell from './components/AppShell.vue';
import { 当前用户, 确认登录状态 } from './auth';
import type { UserRole } from './types';
import AbnormalRulesView from './views/AbnormalRulesView.vue';
import AccountPasswordView from './views/AccountPasswordView.vue';
import AuditLogView from './views/AuditLogView.vue';
import ChangePasswordView from './views/ChangePasswordView.vue';
import DeviceCatalogView from './views/DeviceCatalogView.vue';
import PlatformWorkbenchView from './views/PlatformWorkbenchView.vue';
import LoginView from './views/LoginView.vue';
import PlatformAccountFormView from './views/PlatformAccountFormView.vue';
import PlatformAccountListView from './views/PlatformAccountListView.vue';
import PlatformPatientManagementView from './views/PlatformPatientManagementView.vue';
import PlatformPresetTagsView from './views/PlatformPresetTagsView.vue';
import TenantCreateView from './views/TenantCreateView.vue';
import TenantAccountListView from './views/TenantAccountListView.vue';
import TenantDetailView from './views/TenantDetailView.vue';
import TenantDevicesView from './views/TenantDevicesView.vue';
import TenantAbnormalEventsView from './views/TenantAbnormalEventsView.vue';
import TenantPatientsView from './views/TenantPatientsView.vue';
import TenantPatientReportView from './views/TenantPatientReportView.vue';
import TenantListView from './views/TenantListView.vue';
import TenantWorkspaceView from './views/TenantWorkspaceView.vue';

function 登录后首页(角色: UserRole) {
  return ['tenant_admin', 'tenant_viewer'].includes(角色)
    ? { name: 'tenant-workspace' }
    : { name: 'tenants' };
}

const 路由 = createRouter({
  history: createWebHistory(),
  routes: [
    {
      path: '/',
      component: AppShell,
      meta: { requiresAuth: true },
      children: [
        { path: '', redirect: '/tenants' },
        {
          path: 'workbench',
          name: 'platform-workbench',
          component: PlatformWorkbenchView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'devices',
          name: 'devices',
          component: DeviceCatalogView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants',
          name: 'tenants',
          component: TenantListView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants/new',
          name: 'tenant-create',
          component: TenantCreateView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'tenants/:id',
          name: 'tenant-detail',
          component: TenantDetailView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'patients',
          name: 'patients',
          component: PlatformPatientManagementView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'preset-tags',
          name: 'preset-tags',
          component: PlatformPresetTagsView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'abnormal-rules',
          name: 'abnormal-rules',
          component: AbnormalRulesView,
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'platform-users',
          name: 'platform-users',
          component: PlatformAccountListView,
          meta: { roles: ['super_admin', 'platform_operator'] },
        },
        {
          path: 'platform-users/new',
          name: 'platform-user-create',
          component: PlatformAccountFormView,
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'platform-users/:id/edit',
          name: 'platform-user-edit',
          component: PlatformAccountFormView,
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'audit-logs',
          name: 'audit-logs',
          component: AuditLogView,
          meta: { roles: ['super_admin'] },
        },
        {
          path: 'tenant',
          name: 'tenant-workspace',
          component: TenantWorkspaceView,
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/devices',
          name: 'tenant-devices',
          component: TenantDevicesView,
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/patients',
          name: 'tenant-patients',
          component: TenantPatientsView,
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/patients/:id/report',
          name: 'tenant-patient-report',
          component: TenantPatientReportView,
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/abnormal-events',
          name: 'tenant-abnormal-events',
          component: TenantAbnormalEventsView,
          meta: { roles: ['tenant_admin', 'tenant_viewer'] },
        },
        {
          path: 'tenant/accounts',
          name: 'tenant-accounts',
          component: TenantAccountListView,
          meta: { roles: ['tenant_admin'] },
        },
        {
          path: 'account/password',
          name: 'account-password',
          component: AccountPasswordView,
        },
      ],
    },
    {
      path: '/change-password',
      name: 'change-password',
      component: ChangePasswordView,
      meta: { requiresAuth: true },
    },
    { path: '/login', name: 'login', component: LoginView },
    { path: '/:pathMatch(.*)*', redirect: '/tenants' },
  ],
});

路由.beforeEach(async (目标) => {
  await 确认登录状态();
  const 需要登录 = 目标.matched.some((记录) => 记录.meta.requiresAuth);
  if (需要登录 && !当前用户.value) {
    return { name: 'login' };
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
