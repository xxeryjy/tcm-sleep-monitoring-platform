<script lang="ts">
const 图形 = {
  workbench: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  organization: 'M3 21h18 M5 21V9l7-5 7 5v12 M9 21v-5h6v5 M12 8v4 M10 10h4',
  device: 'M3 5h18v12H3z M8 21h8 M12 17v4 M6 11h3l2-3 2 5 2-2h3',
  patient: 'M12 4a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2',
  tag: 'M3 4h8l10 10-7 7L3 10z M7.5 8h.01',
  rule: 'M5 3v7m0 4v7 M12 3v12m0 4v2 M19 3v4m0 4v10 M2 10h6m1 5h6m1-8h6',
  account: 'M4 5h16v14H4z M13 9h4m-4 4h4m-8-4a1 1 0 1 0 0 2 1 1 0 0 0 0-2z M7 15a2 2 0 0 1 4 0',
  audit: 'M5 3h10l4 4v14H5z M14 3v5h5 M8 12h8m-8 4h8',
  alert: 'M4 18h16l-2-4V10a6 6 0 0 0-12 0v4z M10 21h4',
  collapse: 'M3 4h18v16H3z M9 4v16 M16 9l-3 3 3 3',
  expand: 'M3 4h18v16H3z M9 4v16 M13 9l3 3-3 3',
  down: 'm6 9 6 6 6-6',
  key: 'M8 11a4 4 0 1 1 4-4l9 9v4h-4v-3h-3v-3l-3-3a4 4 0 0 1-3 0z',
  logout: 'M10 4H4v16h6 M10 12h11m-4-4 4 4-4 4',
  search: 'M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M15 15l6 6',
  left: 'm15 6-6 6 6 6',
  right: 'm9 6 6 6-6 6',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  close: 'm6 6 12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  addAccount: 'M9 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M3 20v-2a4 4 0 0 1 4-4h4 M18 12v8m-4-4h8',
};
export type IconName = keyof typeof 图形;
</script>

<script setup lang="ts">
defineProps<{ name: IconName }>();
</script>

<template>
  <svg class="app-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
    <path :d="图形[name]" />
  </svg>
</template>
