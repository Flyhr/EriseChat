<script setup lang="ts">
import { RouterView } from 'vue-router'
import AndroidNavigation from './AndroidNavigation.vue'

defineProps<{ showBottomNav: boolean }>()
</script>

<template>
  <div class="android-layout">
    <div class="android-layout__ambient" aria-hidden="true" />
    <main class="android-layout__body">
      <RouterView />
    </main>
    <AndroidNavigation v-if="showBottomNav" />
  </div>
</template>

<style scoped>
/* 三个一级列表页共享一张固定在视口上的渐变背板；深色由 --ec-ambient-gradient 关闭。 */
.android-layout__ambient {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-color: var(--ec-bg-canvas);
  background-image: var(--ec-ambient-gradient);
}

.android-layout {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.android-layout__body {
  position: relative;
  z-index: 1;
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
</style>
