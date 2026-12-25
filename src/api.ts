import type {
  AuditLogListResponse,
  LoginResponse,
  MeResponse,
  PlatformAccountListResponse,
  PlatformAccountResponse,
  PlatformRole,
  AccountStatus,
  TenantAccountResponse,
  TenantDetailResponse,
  TenantListResponse,
  TenantStatus,
  TenantWorkspaceResponse,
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

export function 修改密码(currentPassword: string, newPassword: string) {
  return 请求<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  });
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

export function 更新机构状态(编号: number, 状态: TenantStatus) {
  return 请求<TenantDetailResponse>(`/api/tenants/${编号}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 状态 }),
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

export function 获取审计记录() {
  return 请求<AuditLogListResponse>('/api/audit-logs');
}
