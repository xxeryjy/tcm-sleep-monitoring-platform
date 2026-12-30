<script setup lang="ts">
import { ElConfigProvider } from 'element-plus';
import 中文 from 'element-plus/es/locale/lang/zh-cn';
import ConfirmDialog from './components/ConfirmDialog.vue';
import { 放弃确认显示, 结束放弃确认 } from './unsaved';
</script>

<template>
  <ElConfigProvider :locale="中文">
    <RouterView />
    <ConfirmDialog v-if="放弃确认显示" title="放弃未保存的修改？" confirm-label="放弃修改" cancel-label="继续编辑" @confirm="结束放弃确认(true)" @cancel="结束放弃确认(false)">
      离开此页面后，本次填写的内容不会保留。
    </ConfirmDialog>
  </ElConfigProvider>
</template>
