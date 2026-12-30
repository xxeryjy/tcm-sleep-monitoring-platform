import { onBeforeUnmount, onMounted, ref } from 'vue';
import { onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import { 当前用户 } from './auth';

const 表单判定 = new Set<() => boolean>();
export const 放弃确认显示 = ref(false);
let 待决定: Promise<boolean> | undefined;
let 完成确认: ((允许: boolean) => void) | undefined;

export function 有未保存修改() {
  return [...表单判定].some((有修改) => 有修改());
}

export function 确认离开表单() {
  if (!有未保存修改()) return true;
  if (待决定) return 待决定;
  放弃确认显示.value = true;
  待决定 = new Promise<boolean>((完成) => { 完成确认 = 完成; });
  return 待决定;
}

export function 结束放弃确认(允许: boolean) {
  放弃确认显示.value = false;
  完成确认?.(允许);
  待决定 = undefined;
  完成确认 = undefined;
}

export function 保护未保存表单(有修改: () => boolean) {
  onMounted(() => 表单判定.add(有修改));
  onBeforeUnmount(() => 表单判定.delete(有修改));
  const 拦截 = () => 当前用户.value && 有修改() ? 确认离开表单() : true;
  onBeforeRouteLeave(拦截);
  onBeforeRouteUpdate(拦截);
}
