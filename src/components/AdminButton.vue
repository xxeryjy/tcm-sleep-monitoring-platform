<script setup lang="ts">
import { ElButton } from 'element-plus';
import 'element-plus/es/components/button/style/css';

withDefaults(defineProps<{ type?: 'button' | 'submit' | 'reset' }>(), { type: 'submit' });
</script>

<template>
  <ElButton class="admin-button" :native-type="type"><slot /></ElButton>
</template>
