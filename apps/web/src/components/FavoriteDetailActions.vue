<script setup lang="ts">
// 收藏详情的「更多」操作入口（F-38，2026-11-24）：由宿主放在「收藏详情」标题行最右侧。
import { nextTick, onBeforeUnmount, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'

const props = defineProps<{ available: boolean }>()
const emit = defineEmits<{ forward: []; delete: [] }>()

const menuButton = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const menuOpen = ref(false)
const menuPosition = ref({ top: 0, left: 0 })

function openMenu(): void {
  const rect = menuButton.value?.getBoundingClientRect()
  const width = 132
  const left = Math.min(
    Math.max(8, window.innerWidth - width - 8),
    Math.max(8, (rect?.right ?? window.innerWidth) - width),
  )
  const top = (rect?.bottom ?? 56) + 6
  menuPosition.value = { top, left }
  menuOpen.value = true
  // 先聚焦菜单容器而不是第一项：鼠标打开时不该出现厚重的焦点环，键盘用户在项间用 Tab 移动。
  void nextTick(() => menuRef.value?.focus())
}

function closeMenu(restoreFocus = false): void {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (restoreFocus) menuButton.value?.focus()
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!menuOpen.value) return
  const target = event.target as Node | null
  if (target && (menuRef.value?.contains(target) || menuButton.value?.contains(target))) return
  closeMenu()
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (!menuOpen.value) return
  if (event.key === 'Escape') {
    event.stopPropagation()
    closeMenu(true)
  }
}

watch(menuOpen, (open) => {
  if (open) {
    document.addEventListener('pointerdown', onDocumentPointerDown, true)
    document.addEventListener('keydown', onDocumentKeydown)
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
    document.removeEventListener('keydown', onDocumentKeydown)
  }
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeydown)
})
</script>

<template>
  <button
    ref="menuButton"
    type="button"
    class="favorite-detail__more"
    aria-label="更多操作"
    aria-haspopup="menu"
    :aria-expanded="menuOpen"
    @click="menuOpen ? closeMenu() : openMenu()"
  >
    <AppIcon name="more" :size="20" />
  </button>

  <Teleport to="body">
    <div
      v-if="menuOpen"
      ref="menuRef"
      class="favorite-detail__menu"
      role="menu"
      tabindex="-1"
      aria-label="收藏操作"
      :style="{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }"
    >
      <button
        type="button"
        class="favorite-detail__menu-item"
        role="menuitem"
        :disabled="!props.available"
        @click="closeMenu(); emit('forward')"
      >
        转发
      </button>
      <button
        type="button"
        class="favorite-detail__menu-item favorite-detail__menu-item--danger"
        role="menuitem"
        @click="closeMenu(); emit('delete')"
      >
        删除
      </button>
    </div>
  </Teleport>
</template>

<style scoped src="../styles/pages/favorite-detail.css"></style>
