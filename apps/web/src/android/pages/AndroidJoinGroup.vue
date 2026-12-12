<script setup lang="ts">
// 恢复重建：Android 入群页复用 Web 入群页（响应式布局在 ≤800 下即为单列）。
// 空白布局没有 AndroidLayout，这里补上同款渐变背板，与其余二级页一致。
import JoinGroupPage from '../../pages/JoinGroup.vue'
</script>

<template>
  <main class="android-join-page">
    <JoinGroupPage />
  </main>
</template>

<style scoped>
.android-join-page {
  display: flex;
  flex: 1;
  min-height: 0;
  background-color: var(--ec-bg-canvas);
  background-image: var(--ec-ambient-gradient);
}

.android-join-page :deep(.join-page) {
  flex: 1;
  min-height: 0;
  background: transparent;
}
</style>
