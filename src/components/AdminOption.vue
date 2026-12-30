<script setup lang="ts">
import { ElOption } from 'element-plus';

defineProps<{ value: string | number | boolean; label: string }>();
</script>

<template>
  <ElOption :value="value" :label="label" :data-admin-option="String(value)" />
</template>
