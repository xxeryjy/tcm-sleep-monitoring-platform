<script setup lang="ts">
import { computed } from 'vue';
import { ElDatePicker } from 'element-plus';
import 'element-plus/es/components/date-picker/style/css';

const 属性 = withDefaults(defineProps<{ type?: 'date' | 'month'; clearable?: boolean }>(), { type: 'date', clearable: true });
const 格式 = computed(() => 属性.type === 'month' ? 'YYYY-MM' : 'YYYY-MM-DD');
</script>

<template>
  <ElDatePicker
    class="admin-date"
    :type="type"
    :clearable="clearable"
    :format="格式"
    :value-format="格式"
    :value-on-clear="''"
    :placeholder="type === 'month' ? '选择月份' : '选择日期'"
    popper-class="admin-el-popover admin-el-date-panel"
  />
</template>
