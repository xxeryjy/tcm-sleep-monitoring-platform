import type {
  AuditLogListResponse,
  LoginResponse,
  MeResponse,
  PlatformAccountListResponse,
  PlatformWorkbenchOverviewResponse,
  PlatformAccountResponse,
  PlatformRole,
  AccountStatus,
  TenantAccountListResponse,
  TenantAccountResponse,
  TenantAccountFilters,
  DeviceDeleteResponse,
  DeviceImportResponse,
  DeviceListResponse,
  DeviceResponse,
  TenantDetailResponse,
  TenantListResponse,
  TenantStatus,
  TenantWorkspaceResponse,
  TenantWorkbenchOverviewResponse,
  TenantDeviceListResponse,
  TenantDeviceImportResponse,
  TenantDeviceDeleteResponse,
  PatientTagUpdateInput,
  TenantPatientDeleteResponse,
  TenantPatientFilters,
  TenantPatientListResponse,
  TenantPatientResponse,
  PlatformPatientDeleteResponse,
  PatientReportEntryResponse,
  PatientSleepReportResponse,
  SleepReportPeriod,
  AbnormalRuleListResponse,
  AbnormalRuleUpdateResponse,
  PresetTagDeleteResponse,
  PresetTagInput,
  PresetTagListResponse,
  PresetTagResponse,
  AbnormalEventFilters,
  AbnormalEventListResponse,
  AbnormalEventResponse,
  AbnormalEventReadResponse,
} from './types';

export class ApiError extends Error {
  status: number;
  code: string;
  fieldErrors?: Record<string, string>;

  constructor(status: number, code: string, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

async function 请求<T>(地址: string, 配置: RequestInit = {}): Promise<T> {
  let 响应: Response;
  try {
    响应 = await fetch(地址, {
      credentials: 'same-origin',
      ...配置,
    });
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', '无法连接服务，请确认应用已启动后重试');
  }

  let 数据: Record<string, unknown> = {};
  const 内容类型 = 响应.headers.get('content-type') ?? '';
  if (内容类型.includes('application/json')) {
    try {
      数据 = await 响应.json();
    } catch {
      数据 = {};
    }
  }

  if (!响应.ok) {
    throw new ApiError(
      响应.status,
      typeof 数据.code === 'string' ? 数据.code : 'REQUEST_FAILED',
      typeof 数据.message === 'string' ? 数据.message : '操作失败，请稍后重试',
      数据.fieldErrors && typeof 数据.fieldErrors === 'object'
        ? (数据.fieldErrors as Record<string, string>)
        : undefined,
    );
  }

  return 数据 as T;
}

export function 登录(账号: string, 密码: string) {
  return 请求<LoginResponse>('/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 账号, password: 密码 }),
  });
}

export async function 获取当前用户() {
  try {
    return await 请求<MeResponse>('/api/auth/me');
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 401) return null;
    throw 错误;
  }
}

export function 退出登录() {
  return 请求<{ ok: boolean }>('/api/auth/logout', {
    method: 'POST',
  });
}

export function 修改密码(currentPassword: string, newPassword: string) {
  return 请求<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export function 获取平台工作台概览() {
  return 请求<PlatformWorkbenchOverviewResponse>('/api/platform/workbench/overview');
}

export function 获取机构列表() {
  return 请求<TenantListResponse>('/api/tenants');
}

export function 获取机构详情(编号: number) {
  return 请求<TenantDetailResponse>(`/api/tenants/${编号}`);
}

export function 创建机构(表单: FormData) {
  return 请求<TenantDetailResponse>('/api/tenants', {
    method: 'POST',
    body: 表单,
  });
}

function 构造机构账号查询(筛选: TenantAccountFilters = {}) {
  const 参数 = new URLSearchParams();
  if (筛选.status && 筛选.status !== 'all') 参数.set('status', 筛选.status);
  if (筛选.keyword) 参数.set('keyword', 筛选.keyword);
  if (筛选.role && 筛选.role !== 'all') 参数.set('role', 筛选.role);
  if (筛选.createdDate) 参数.set('createdDate', 筛选.createdDate);
  if (筛选.page) 参数.set('page', String(筛选.page));
  if (筛选.pageSize) 参数.set('pageSize', String(筛选.pageSize));
  const 查询 = 参数.toString();
  return 查询 ? `?${查询}` : '';
}

export function 获取机构账号列表(筛选?: TenantAccountFilters) {
  return 请求<TenantAccountListResponse>(`/api/tenant/accounts${构造机构账号查询(筛选)}`);
}

export function 创建机构普通账号(输入: { mobile: string; name: string }) {
  return 请求<TenantAccountResponse>('/api/tenant/accounts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新机构账号(
  编号: number,
  输入: Partial<{ mobile: string; name: string; status: AccountStatus; role: 'tenant_admin' | 'tenant_viewer' }>,
) {
  return 请求<TenantAccountResponse>(`/api/tenant/accounts/${编号}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 重置机构账号密码(编号: number) {
  return 请求<TenantAccountResponse>(`/api/tenant/accounts/${编号}/reset-password`, {
    method: 'POST',
  });
}

export function 获取平台机构账号列表(机构编号: number, 筛选?: TenantAccountFilters) {
  return 请求<TenantAccountListResponse>(
    `/api/tenants/${机构编号}/accounts${构造机构账号查询(筛选)}`,
  );
}

export function 设置机构账号平台停用(机构编号: number, 账号编号: number, disabled: boolean) {
  return 请求<TenantAccountResponse>(
    `/api/tenants/${机构编号}/accounts/${账号编号}/platform-disabled`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ disabled }),
    },
  );
}

export function 创建机构管理员(机构编号: number, mobile: string) {
  return 请求<TenantAccountResponse>(`/api/tenants/${机构编号}/admins`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mobile }),
  });
}

export function 获取机构工作区() {
  return 请求<TenantWorkspaceResponse>('/api/tenant/workspace');
}

export function 获取机构工作台概览() {
  return 请求<TenantWorkbenchOverviewResponse>('/api/tenant/workbench/overview');
}

export function 更新机构状态(编号: number, 状态: TenantStatus) {
  return 请求<TenantDetailResponse>(`/api/tenants/${编号}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 状态 }),
  });
}

export interface 设备输入 {
  mac: string;
  model: string;
  name: string;
}

export function 获取设备目录() {
  return 请求<DeviceListResponse>('/api/devices');
}

export function 新增设备(输入: 设备输入) {
  return 请求<DeviceResponse>('/api/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新设备(编号: number, 输入: Partial<设备输入>) {
  return 请求<DeviceResponse>('/api/devices/' + 编号, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 删除全局设备(编号: number) {
  return 请求<DeviceDeleteResponse>(`/api/devices/${编号}`, {
    method: 'DELETE',
  });
}

export function 导入设备清单(文件: File) {
  const 表单 = new FormData();
  表单.append('file', 文件);
  return 请求<DeviceImportResponse>('/api/devices/import', {
    method: 'POST',
    body: 表单,
  });
}

export function 获取机构设备() {
  return 请求<TenantDeviceListResponse>('/api/tenant/devices');
}

export function 导入机构设备清单(文件: File) {
  const 表单 = new FormData();
  表单.append('file', 文件);
  return 请求<TenantDeviceImportResponse>('/api/tenant/devices/import', {
    method: 'POST',
    body: 表单,
  });
}

export function 删除机构设备(编号: number) {
  return 请求<TenantDeviceDeleteResponse>(`/api/tenant/devices/${编号}`, {
    method: 'DELETE',
  });
}

function 构造患者查询(筛选: TenantPatientFilters = {}) {
  const 参数 = new URLSearchParams();
  if (筛选.reportOnly) 参数.set('reportOnly', '1');
  if (筛选.name) 参数.set('name', 筛选.name);
  if (筛选.mobile) 参数.set('mobile', 筛选.mobile);
  if (筛选.mac) 参数.set('mac', 筛选.mac);
  if (筛选.deviceLinked && 筛选.deviceLinked !== 'all') {
    参数.set('deviceLinked', 筛选.deviceLinked);
  }
  if (筛选.onlineStatus && 筛选.onlineStatus !== 'all') {
    参数.set('onlineStatus', 筛选.onlineStatus);
  }
  if (筛选.presetTagId) 参数.set('presetTagId', String(筛选.presetTagId));
  if (筛选.sort) 参数.set('sort', 筛选.sort);
  if (筛选.page) 参数.set('page', String(筛选.page));
  if (筛选.pageSize) 参数.set('pageSize', String(筛选.pageSize));
  const 查询 = 参数.toString();
  return 查询 ? `?${查询}` : '';
}

export function 获取机构患者列表(筛选?: TenantPatientFilters) {
  return 请求<TenantPatientListResponse>(`/api/tenant/patients${构造患者查询(筛选)}`);
}

export function 获取患者最新日报(编号: number) {
  return 请求<PatientReportEntryResponse>(`/api/tenant/patients/${编号}/report`);
}

export function 获取患者睡眠报告(
  编号: number,
  查询: { period: SleepReportPeriod; date?: string },
) {
  const 参数 = new URLSearchParams({ period: 查询.period });
  if (查询.date) 参数.set('date', 查询.date);
  return 请求<PatientSleepReportResponse>(
    `/api/tenant/patients/${编号}/report?${参数.toString()}`,
  );
}
export function 更新机构患者(编号: number, 输入: { name?: string; remark?: string }) {
  return 请求<TenantPatientResponse>(`/api/tenant/patients/${编号}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新机构患者标签(编号: number, 输入: PatientTagUpdateInput) {
  return 请求<TenantPatientResponse>(`/api/tenant/patients/${编号}/tags`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 删除机构患者(编号: number) {
  return 请求<TenantPatientDeleteResponse>(`/api/tenant/patients/${编号}`, {
    method: 'DELETE',
  });
}
function 构造平台患者查询(机构编号: number, 筛选: TenantPatientFilters = {}) {
  const 基础查询 = 构造患者查询(筛选);
  const 参数 = new URLSearchParams(基础查询);
  参数.set('tenantId', String(机构编号));
  return `?${参数.toString()}`;
}

export function 获取平台患者列表(机构编号: number, 筛选?: TenantPatientFilters) {
  return 请求<TenantPatientListResponse>(
    `/api/platform/patients${构造平台患者查询(机构编号, 筛选)}`,
  );
}

export function 删除平台患者(编号: number) {
  return 请求<PlatformPatientDeleteResponse>(`/api/platform/patients/${编号}`, {
    method: 'DELETE',
  });
}

export interface 平台账号输入 {
  mobile: string;
  role: PlatformRole;
  status: AccountStatus;
}

export function 获取平台账号列表() {
  return 请求<PlatformAccountListResponse>('/api/platform-users');
}

export function 创建平台账号(输入: 平台账号输入) {
  return 请求<PlatformAccountResponse>('/api/platform-users', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新平台账号(
  编号: number,
  输入: Partial<平台账号输入>,
) {
  return 请求<PlatformAccountResponse>(`/api/platform-users/${编号}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 获取平台默认标签模板() {
  return 请求<PresetTagListResponse>('/api/platform/preset-tags/template');
}

export function 新增平台默认标签模板(输入: PresetTagInput) {
  return 请求<PresetTagResponse>('/api/platform/preset-tags/template', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新平台默认标签模板(编号: number, 输入: Partial<PresetTagInput>) {
  return 请求<PresetTagResponse>(`/api/platform/preset-tags/template/${编号}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 获取机构预设标签(机构编号: number) {
  return 请求<PresetTagListResponse>(`/api/tenants/${机构编号}/preset-tags`);
}

export function 新增机构预设标签(机构编号: number, 输入: PresetTagInput) {
  return 请求<PresetTagResponse>(`/api/tenants/${机构编号}/preset-tags`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 更新机构预设标签(
  机构编号: number,
  标签编号: number,
  输入: Partial<PresetTagInput>,
) {
  return 请求<PresetTagResponse>(`/api/tenants/${机构编号}/preset-tags/${标签编号}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(输入),
  });
}

export function 删除机构预设标签(机构编号: number, 标签编号: number) {
  return 请求<PresetTagDeleteResponse>(`/api/tenants/${机构编号}/preset-tags/${标签编号}`, {
    method: 'DELETE',
  });
}
export function 获取机构异常规则(机构编号: number) {
  return 请求<AbnormalRuleListResponse>(`/api/tenants/${机构编号}/abnormal-rules`);
}

export function 更新机构异常规则(机构编号: number, 规则编号: string, enabled: boolean) {
  return 请求<AbnormalRuleUpdateResponse>(
    `/api/tenants/${机构编号}/abnormal-rules/${规则编号}`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled }),
    },
  );
}

export function 获取机构患者详情(编号: number) {
  return 请求<TenantPatientResponse>(`/api/tenant/patients/${编号}`);
}

function 构造异常事件查询(筛选: AbnormalEventFilters = {}) {
  const 参数 = new URLSearchParams();
  if (筛选.status) 参数.set('status', 筛选.status);
  if (筛选.keyword) 参数.set('keyword', 筛选.keyword);
  if (筛选.ruleCode) 参数.set('ruleCode', 筛选.ruleCode);
  if (筛选.startDate) 参数.set('startDate', 筛选.startDate);
  if (筛选.endDate) 参数.set('endDate', 筛选.endDate);
  if (筛选.sort) 参数.set('sort', 筛选.sort);
  if (筛选.page) 参数.set('page', String(筛选.page));
  if (筛选.pageSize) 参数.set('pageSize', String(筛选.pageSize));
  const 查询 = 参数.toString();
  return 查询 ? `?${查询}` : '';
}

export function 获取机构异常事件列表(筛选?: AbnormalEventFilters) {
  return 请求<AbnormalEventListResponse>(`/api/tenant/abnormal-events${构造异常事件查询(筛选)}`);
}

export function 获取机构异常事件详情(编号: number) {
  return 请求<AbnormalEventResponse>(`/api/tenant/abnormal-events/${编号}`);
}

export function 标记机构异常事件已读(编号: number) {
  return 请求<AbnormalEventReadResponse>(`/api/tenant/abnormal-events/${编号}/read`, {
    method: 'POST',
  });
}

export function 批量标记机构异常事件已读(ids: number[]) {
  return 请求<AbnormalEventReadResponse>('/api/tenant/abnormal-events/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids }),
  });
}

export function 全部标记机构异常事件已读() {
  return 请求<AbnormalEventReadResponse>('/api/tenant/abnormal-events/read-all', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirmed: true }),
  });
}

export function 更新机构异常事件备注(编号: number, remark: string) {
  return 请求<AbnormalEventResponse>(`/api/tenant/abnormal-events/${编号}/remark`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ remark }),
  });
}

export function 获取审计记录() {
  return 请求<AuditLogListResponse>('/api/audit-logs');
}
