<script setup lang="ts">
import { computed } from 'vue';
import { ElDialog, ElDrawer } from 'element-plus';
import 'element-plus/es/components/dialog/style/css';
import 'element-plus/es/components/drawer/style/css';

const 属性 = defineProps<{ title: string; drawer?: boolean; wide?: boolean; busy?: boolean; closeOnBackdrop?: boolean; covered?: boolean; approveClose?: () => boolean | Promise<boolean> }>();
const 发出 = defineEmits<{ close: [] }>();
const 浮层 = computed(() => 属性.drawer ? ElDrawer : ElDialog);
const 版式 = computed(() => 属性.drawer
  ? { size: 'min(100%, 580px)', withHeader: false }
  : { width: 属性.wide ? 'min(100% - 32px, 960px)' : 'min(100% - 32px, 468px)', alignCenter: true });

async function 请求关闭(完成: () => void) {
  if (属性.busy || 属性.covered) return;
  if (!属性.approveClose || await 属性.approveClose()) 完成();
}
</script>

<template>
  <component
    :is="浮层"
    v-bind="版式"
    class="admin-app-overlay"
    :modal-class="covered ? 'admin-el-scrim admin-el-scrim-covered' : 'admin-el-scrim'"
    :title="title"
    :model-value="true"
    :show-close="false"
    :close-on-click-modal="Boolean(closeOnBackdrop && !busy && !covered)"
    :close-on-press-escape="!busy && !covered"
    :before-close="请求关闭"
    append-to-body
    @update:model-value="(打开: boolean) => { if (!打开) 发出('close'); }"
  >
    <template v-if="!drawer" #header><span aria-hidden="true" /></template>
    <slot />
  </component>
</template>
