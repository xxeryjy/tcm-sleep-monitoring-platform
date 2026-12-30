import { ref } from 'vue';
import { ApiError, 登录, 获取当前用户 } from './api';
import type { CurrentUser, UserRole } from './types';

export const 当前用户 = ref<CurrentUser | null>(null);
let 已检查会话 = false;

export function 登录后首页(角色: UserRole) {
  return 角色 === 'tenant_admin' || 角色 === 'tenant_viewer' ? '/tenant' : '/workbench';
}

export async function 确认登录状态(强制刷新 = false) {
  if (已检查会话 && !强制刷新) return;
  try {
    const 结果 = await 获取当前用户();
    当前用户.value = 结果?.user ?? null;
  } catch (错误) {
    if (错误 instanceof ApiError && 错误.status === 401) {
      当前用户.value = null;
    } else {
      throw 错误;
    }
  } finally {
    已检查会话 = true;
  }
}

export async function 平台账号登录(账号: string, 密码: string) {
  const 结果 = await 登录(账号, 密码);
  当前用户.value = 结果.user;
  已检查会话 = true;
  return 结果.user;
}

export function 清除当前用户() {
  当前用户.value = null;
  已检查会话 = true;
}
