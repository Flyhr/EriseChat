<script setup lang="ts">
import { RouterView } from 'vue-router'
import SideNav from '../components/SideNav.vue'
import MobileTabBar from '../components/MobileTabBar.vue'

// Web / Electron 外壳：左侧一级导航 + 内容区 + ≤800 底部导航。
// 导航显隐由 App.vue 统一判断（登录态、会话详情、二级页、软键盘），这里只负责布局。
defineProps<{ showBottomNav: boolean }>()
</script>

<template>
  <div class="ec-app-shell">
    <SideNav />
    <main class="ec-app-main">
      <RouterView />
    </main>
    <MobileTabBar v-if="showBottomNav" />
  </div>
</template>

<style scoped>
.ec-app-shell {
  display: grid;
  flex: 1;
  grid-template-columns: auto minmax(0, 1fr);
  min-height: 0;
}

.ec-app-main {
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}

/* ≤800（UI-04）：单列外壳 + 底部导航行；主导航 SideNav 由自身媒体查询隐藏。 */
@media (max-width: 800px) {
  .ec-app-shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr) auto;
  }
}
</style>
