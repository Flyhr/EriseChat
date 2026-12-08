<script setup lang="ts">
import { computed } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import AppIcon from '../components/AppIcon.vue'
import type { AppIconName } from '../core/icons'
import { useConversationsStore } from '../stores/conversations'
import { useFriendsStore } from '../stores/friends'

const route = useRoute()
const conversations = useConversationsStore()
const friends = useFriendsStore()

interface Destination {
  name: 'chat' | 'contacts' | 'favorites' | 'settings'
  label: string
  icon: AppIconName
  count?: number
  countLabel?: string
}

// 四项等宽；未读数与好友申请数直接来自 store，与列表/通知口径一致。
const destinations = computed<Destination[]>(() => [
  {
    name: 'chat',
    label: '消息',
    icon: 'chat',
    count: conversations.totalUnread,
    countLabel: '条未读',
  },
  {
    name: 'contacts',
    label: '联系人',
    icon: 'contacts',
    count: friends.incomingCount,
    countLabel: '条好友申请',
  },
  { name: 'favorites', label: '收藏', icon: 'star' },
  { name: 'settings', label: '设置', icon: 'settings' },
])

/** 角标上限 99+，与列表/标题的未读口径保持一致。 */
function badgeTextOf(count?: number): string {
  if (!count) return ''
  return count > 99 ? '99+' : String(count)
}

function labelOf(item: Destination): string {
  // 读屏直接报 store 的实际数量；视觉角标才做 99+ 截断。
  if (!item.count) return item.label
  return `${item.label}，${item.count}${item.countLabel ?? ''}`
}
</script>

<template>
  <nav class="android-nav" aria-label="主导航">
    <RouterLink
      v-for="item in destinations"
      :key="item.name"
      :to="{ name: item.name }"
      class="android-nav__link"
      :aria-current="route.name === item.name ? 'page' : undefined"
      :aria-label="labelOf(item)"
    >
      <span class="android-nav__icon">
        <AppIcon :name="item.icon" :size="22" />
        <span v-if="item.count" class="android-nav__badge" aria-hidden="true">
          {{ badgeTextOf(item.count) }}
        </span>
      </span>
      <span class="android-nav__label">{{ item.label }}</span>
    </RouterLink>
  </nav>
</template>

<style scoped>
/* 悬浮式底栏：外侧留白 12px、本体 58px，安全区只在底部补一次（页面不再重复补）。 */
.android-nav {
  /* 页面级 fixed 渐变背板在 .android-layout__body（z-index: 1）的层叠上下文内，会盖住静态底栏；
     底栏提到 2，保证任何列表页的背板都压在底栏之下。 */
  position: relative;
  z-index: 2;
  display: flex;
  flex: none;
  align-items: stretch;
  gap: var(--ec-space-1);
  height: 58px;
  margin: 0 var(--ec-space-3) calc(var(--ec-space-3) + var(--ec-safe-bottom));
  padding: var(--ec-space-1);
  border: 1px solid var(--ec-border-soft);
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface);
  box-shadow: var(--ec-shadow-sm);
}

.android-nav__link {
  position: relative;
  display: flex;
  flex: 1 1 0;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  min-width: 0;
  /* 触控目标高于 44px 下限（58px 本体扣掉上下 4px 内边距）。 */
  min-height: var(--ec-touch-target);
  border-radius: var(--ec-radius-full);
  color: var(--ec-text-tertiary);
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
}

.android-nav__icon {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.android-nav__label {
  font-size: var(--ec-font-size-small);
  line-height: var(--ec-line-height-compact);
  white-space: nowrap;
}

/* 选中：胶囊底 + 双主题导航前景色（浅 5.73:1 / 深 7.98:1）+ 加粗，与 aria-current 同步。 */
.android-nav__link[aria-current='page'] {
  background: var(--ec-row-active-bg);
  color: var(--ec-nav-item-hover-text);
  font-weight: var(--ec-font-weight-semibold);
}

.android-nav__link:active {
  background: var(--ec-surface-hover);
}

.android-nav__link[aria-current='page']:active {
  background: var(--ec-row-active-bg);
}

.android-nav__link:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: calc(-1 * var(--ec-focus-offset));
}

/* 角标与列表未读同一套品牌蓝底白字（两主题约 5.17:1），描边把红点与图标分开。 */
.android-nav__badge {
  position: absolute;
  top: -6px;
  left: 100%;
  min-width: 16px;
  height: 16px;
  margin-inline-start: -10px;
  padding: 0 var(--ec-space-1);
  border: 2px solid var(--ec-surface);
  border-radius: var(--ec-radius-full);
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
  font-size: 10px;
  font-weight: var(--ec-font-weight-semibold);
  line-height: 12px;
  text-align: center;
  white-space: nowrap;
}
</style>
