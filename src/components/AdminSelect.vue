<script setup lang="ts">
import { ElSelect } from 'element-plus';
import 'element-plus/es/components/select/style/css';
</script>

<template>
  <ElSelect class="admin-select" popper-class="admin-el-popover" :empty-values="[null, undefined]">
    <slot />
  </ElSelect>
</template>
