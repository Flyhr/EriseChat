<script setup lang="ts">
import { watch } from 'vue'
import { RouterView } from 'vue-router'
import { useSettingsStore } from '../stores/settings'
import AndroidNavigation from './AndroidNavigation.vue'

defineProps<{ showBottomNav: boolean }>()

// Capacitor 内置 SystemBars 的 DARK 表示深色背景、浅色图标；浏览器预览没有原生桥。
const settings = useSettingsStore()
const bars = (window as Window & {
  Capacitor?: { Plugins?: { SystemBars?: { setStyle(options: { style: 'DARK' | 'LIGHT' }): Promise<void> } } }
}).Capacitor?.Plugins?.SystemBars
if (bars) {
  watch(
    () => settings.theme,
    (theme) => {
      void bars.setStyle({ style: theme === 'dark' ? 'DARK' : 'LIGHT' }).catch(() => {
        // 旧壳不支持时保留系统默认图标。
      })
    },
    { immediate: true },
  )
}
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
