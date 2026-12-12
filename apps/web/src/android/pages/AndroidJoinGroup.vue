<script setup lang="ts">
import JoinGroupPage from '../../pages/JoinGroup.vue'
</script>

<template>
  <main class="android-join-page">
    <JoinGroupPage />
  </main>
</template>

<style scoped>
/* 邀请链接使用空白布局，联系人入口继承 AndroidLayout 背板。 */
.android-join-page {
  display: flex;
  flex: 1;
  min-height: 0;
  height: 100%;
  background-color: var(--ec-bg-canvas);
  background-image: var(--ec-ambient-gradient);
}
</style>
