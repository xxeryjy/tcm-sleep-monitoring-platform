<script setup lang="ts">
import AdminButton from './AdminButton.vue';
import { useId } from 'vue';
import ModalSurface from './ModalSurface.vue';

const 属性 = withDefaults(defineProps<{
  title: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  error?: string;
  danger?: boolean;
}>(), { cancelLabel: '取消', busy: false, error: '', danger: false });
const 发出 = defineEmits<{ confirm: []; cancel: [] }>();
const 标识 = useId();

function 取消() {
  if (!属性.busy) 发出('cancel');
}
</script>

<template>
  <ModalSurface class="dialog-card action-confirm-dialog" :aria-labelledby="`${标识}-title`" :aria-describedby="`${标识}-description`" @cancel="取消">
    <h2 :id="`${标识}-title`">{{ title }}</h2>
    <p :id="`${标识}-description`"><slot /></p>
    <div v-if="error" class="alert alert-error" role="alert">{{ error }}</div>
    <div class="dialog-actions">
      <AdminButton autofocus class="button button-secondary" type="button" :disabled="busy" @click="取消">{{ cancelLabel }}</AdminButton>
      <AdminButton class="button" :class="danger ? 'button-danger' : 'button-primary'" type="button" :disabled="busy" @click="发出('confirm')">
        {{ busy ? '正在处理…' : confirmLabel }}
      </AdminButton>
    </div>
  </ModalSurface>
</template>
