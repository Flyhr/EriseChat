<script setup lang="ts">
import { computed } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import AndroidNavigation from './AndroidNavigation.vue'

defineProps<{ showBottomNav: boolean }>()

const route = useRoute()

// 三个一级列表页共享一张渐变背板（画板 01-messages / 03-contacts / 04-favorites 取样一致）；
// 会话详情、设置与二级页面沿用各自画布，避免聊天内容的可读性依赖背板。
const listRoutes = new Set(['chat', 'contacts', 'favorites'])
const showBackdrop = computed(() => {
  const name = route.name
  if (typeof name !== 'string' || !listRoutes.has(name)) return false
  return !(name === 'chat' && route.params.conversationId)
})
</script>

<template>
  <div class="android-layout">
    <div v-if="showBackdrop" class="android-layout__backdrop" aria-hidden="true"></div>
    <main class="android-layout__body">
      <RouterView />
    </main>
    <AndroidNavigation v-if="showBottomNav" />
  </div>
</template>

<style scoped>
/* 画布由 body 提供（styles/global.css），列表页的背板由下方 fixed 元素绘制。 */
.android-layout {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

/* 固定背板：列表滚动时背景不动，内容与底栏周边共用一张连续渐变。 */
.android-layout__backdrop {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: var(--ec-android-backdrop);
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
