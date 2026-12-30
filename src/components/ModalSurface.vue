<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';

const 发出 = defineEmits<{ cancel: [] }>();
const 弹窗 = ref<HTMLDialogElement | null>(null);
let 原焦点: HTMLElement | null = null;

onMounted(() => {
  原焦点 = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  弹窗.value?.showModal();
});

onBeforeUnmount(() => {
  弹窗.value?.close();
  原焦点?.focus();
});
</script>

<template>
  <dialog ref="弹窗" class="modal-surface" @cancel.prevent="发出('cancel')">
    <slot />
  </dialog>
</template>
