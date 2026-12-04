<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { FAVORITE_FILTERS, type FavoriteFilterKind } from '../core/favoriteFilter'

// 收藏分类（Android 与 Web / Windows 共用）。
// scroll：单行横向滚动，放不下时右侧出现「⋯」下拉菜单（Web / Windows）。
// drawer：收起固定显示前 4 个，箭头展开整块面板（当前分类 + 三列其余分类），每行最多 3 个（Android）。
const props = withDefaults(
  defineProps<{ modelValue: FavoriteFilterKind; variant?: 'scroll' | 'drawer' }>(),
  { variant: 'scroll' },
)
const emit = defineEmits<{ 'update:modelValue': [value: FavoriteFilterKind] }>()

const HEADER_COUNT = 4
const DRAWER_ID = 'favorite-filters-drawer'

const rootRef = ref<HTMLElement | null>(null)
const rowRef = ref<HTMLElement | null>(null)
const moreRef = ref<HTMLElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const toggleRef = ref<HTMLElement | null>(null)
const panelCloseRef = ref<HTMLElement | null>(null)
const overflowing = ref(false)
const menuOpen = ref(false)
const expanded = ref(false)
let observer: ResizeObserver | null = null

const activeOption = computed(() => FAVORITE_FILTERS.find((option) => option.kind === props.modelValue))
const restOptions = computed(() => FAVORITE_FILTERS.filter((option) => option.kind !== props.modelValue))

const headerOptions = computed(() => {
  const head = FAVORITE_FILTERS.slice(0, HEADER_COUNT)
  const active = FAVORITE_FILTERS.find((option) => option.kind === props.modelValue)
  if (!active || head.includes(active)) return head
  // 从抽屉里选中的分类提升到收起行，避免选完就看不到当前分类。
  return [...head.slice(0, HEADER_COUNT - 1), active]
})

function measure(): void {
  const row = rowRef.value
  if (!row) {
    overflowing.value = false
    return
  }
  overflowing.value = row.scrollWidth > row.clientWidth + 1
}

function focusChip(kind: FavoriteFilterKind): void {
  void nextTick(() => {
    rootRef.value?.querySelector<HTMLButtonElement>(`[data-filter-kind="${kind}"]`)?.focus()
  })
}

function select(kind: FavoriteFilterKind): void {
  emit('update:modelValue', kind)
  menuOpen.value = false
  if (props.variant === 'drawer' && expanded.value) {
    expanded.value = false
    focusChip(kind)
  }
}

function closeMenu(restoreFocus = false): void {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (restoreFocus) void nextTick(() => moreRef.value?.focus())
}

function closeDrawer(restoreFocus = false): void {
  if (!expanded.value) return
  expanded.value = false
  if (restoreFocus) void nextTick(() => toggleRef.value?.focus())
}

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null
  if (target && (moreRef.value?.contains(target) || menuRef.value?.contains(target))) return
  closeMenu()
}

function onDocumentKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenu(true)
}

function onDrawerPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null
  if (target && rootRef.value?.contains(target)) return
  closeDrawer()
}

function onDrawerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeDrawer(true)
}

watch(menuOpen, (open) => {
  if (open) {
    document.addEventListener('pointerdown', onDocumentPointerDown)
    document.addEventListener('keydown', onDocumentKeydown)
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDown)
    document.removeEventListener('keydown', onDocumentKeydown)
  }
})

watch(expanded, (open) => {
  if (open) {
    document.addEventListener('pointerdown', onDrawerPointerDown)
    document.addEventListener('keydown', onDrawerKeydown)
    void nextTick(() => panelCloseRef.value?.focus())
  } else {
    document.removeEventListener('pointerdown', onDrawerPointerDown)
    document.removeEventListener('keydown', onDrawerKeydown)
  }
})

onMounted(() => {
  if (props.variant === 'drawer') return
  measure()
  if (typeof ResizeObserver !== 'undefined' && rowRef.value) {
    observer = new ResizeObserver(measure)
    observer.observe(rowRef.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeydown)
  document.removeEventListener('pointerdown', onDrawerPointerDown)
  document.removeEventListener('keydown', onDrawerKeydown)
})
</script>

<template>
  <div ref="rootRef" class="favorite-filters" :class="`favorite-filters--${variant}`">
    <template v-if="variant === 'drawer'">
      <div class="favorite-filters__bar" :inert="expanded || undefined">
        <div class="favorite-filters__row" role="tablist" aria-label="收藏分类">
          <button
            v-for="option in headerOptions"
            :key="option.kind"
            type="button"
            role="tab"
            :data-filter-kind="option.kind"
            :aria-selected="props.modelValue === option.kind"
            class="favorite-filters__chip"
            :class="{ 'favorite-filters__chip--active': props.modelValue === option.kind }"
            @click="select(option.kind)"
          >
            {{ option.label }}
          </button>
        </div>

        <button
          v-if="FAVORITE_FILTERS.length > HEADER_COUNT"
          ref="toggleRef"
          class="favorite-filters__toggle"
          type="button"
          aria-label="展开全部分类"
          :aria-expanded="expanded"
          :aria-controls="DRAWER_ID"
          @click="expanded = true"
        >
          <AppIcon name="caretDown" :size="18" weight="bold" />
        </button>
      </div>

      <template v-if="expanded">
        <div class="favorite-filters__scrim" @click="closeDrawer()" />
        <div
          :id="DRAWER_ID"
          class="favorite-filters__panel"
          role="group"
          aria-label="收藏分类"
        >
          <div class="favorite-filters__panel-head">
            <button
              type="button"
              class="favorite-filters__panel-tile favorite-filters__panel-tile--current"
              aria-current="true"
              @click="select(props.modelValue)"
            >
              {{ activeOption?.label }}
            </button>
            <button
              ref="panelCloseRef"
              type="button"
              class="favorite-filters__panel-close"
              aria-label="收起分类"
              :aria-controls="DRAWER_ID"
              @click="closeDrawer(true)"
            >
              <span class="favorite-filters__chevron--up">
                <AppIcon name="caretDown" :size="18" weight="bold" />
              </span>
            </button>
          </div>

          <p class="favorite-filters__panel-title">
            <AppIcon name="squaresFour" :size="16" />
            分类
          </p>

          <div class="favorite-filters__panel-grid" role="tablist" aria-label="其他分类">
            <button
              v-for="option in restOptions"
              :key="option.kind"
              type="button"
              role="tab"
              :aria-selected="false"
              class="favorite-filters__panel-tile"
              @click="select(option.kind)"
            >
              {{ option.label }}
            </button>
          </div>
        </div>
      </template>
    </template>

    <template v-else>
      <div ref="rowRef" class="favorite-filters__row" role="tablist" aria-label="收藏分类">
        <button
          v-for="option in FAVORITE_FILTERS"
          :key="option.kind"
          type="button"
          role="tab"
          :aria-selected="props.modelValue === option.kind"
          class="favorite-filters__chip"
          :class="{ 'favorite-filters__chip--active': props.modelValue === option.kind }"
          @click="select(option.kind)"
        >
          {{ option.label }}
        </button>
      </div>

      <button
        v-if="overflowing"
        ref="moreRef"
        class="favorite-filters__more"
        type="button"
        aria-label="全部分组"
        aria-haspopup="menu"
        :aria-expanded="menuOpen"
        @click="menuOpen = !menuOpen"
      >
        <AppIcon name="more" :size="16" />
      </button>

      <div v-if="menuOpen" ref="menuRef" class="favorite-filters__menu" role="menu" aria-label="收藏分类">
        <button
          v-for="option in FAVORITE_FILTERS"
          :key="option.kind"
          type="button"
          role="menuitem"
          class="favorite-filters__menu-item"
          :class="{ 'favorite-filters__menu-item--active': props.modelValue === option.kind }"
          @click="select(option.kind)"
        >
          {{ option.label }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.favorite-filters {
  position: relative;
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  padding: 0 var(--ec-space-4) var(--ec-space-2);
}

.favorite-filters__row {
  display: flex;
  flex: 1 1 auto;
  gap: 8px;
  overflow-x: auto;
  scrollbar-width: none;
}

.favorite-filters__row::-webkit-scrollbar {
  display: none;
}

.favorite-filters__chip {
  flex: none;
  height: 32px;
  padding: 0 var(--ec-space-3);
  border: 1px solid var(--ec-border-soft);
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
  cursor: pointer;
}

.favorite-filters__chip--active {
  border-color: var(--ec-brand-600);
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
  font-weight: var(--ec-font-weight-semibold);
}

.favorite-filters__chip:focus-visible,
.favorite-filters__more:focus-visible,
.favorite-filters__toggle:focus-visible,
.favorite-filters__panel-tile:focus-visible,
.favorite-filters__panel-close:focus-visible,
.favorite-filters__menu-item:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: var(--ec-focus-offset);
}

.favorite-filters__more,
.favorite-filters__toggle {
  flex: none;
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 1px solid var(--ec-border-soft);
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface);
  color: var(--ec-text-secondary);
  cursor: pointer;
}

.favorite-filters__menu {
  position: absolute;
  top: calc(100% - var(--ec-space-1));
  right: var(--ec-space-4);
  z-index: 40;
  min-width: 132px;
  padding: var(--ec-space-1);
  border: 1px solid var(--ec-border-soft);
  border-radius: var(--ec-radius-panel);
  background: var(--ec-surface);
  box-shadow: var(--ec-shadow-md);
}

.favorite-filters__menu-item {
  display: block;
  width: 100%;
  min-height: 40px;
  padding: 0 var(--ec-space-3);
  border: none;
  border-radius: var(--ec-radius-sm);
  background: transparent;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-body);
  text-align: left;
  cursor: pointer;
}

.favorite-filters__menu-item:hover {
  background: var(--ec-surface-hover);
}

.favorite-filters__menu-item--active {
  color: var(--ec-nav-item-hover-text);
  font-weight: var(--ec-font-weight-semibold);
}

/* Android 抽屉：收起行 + 向下展开的整块面板。 */
.favorite-filters--drawer {
  /* 面板与遮罩要盖住后面的收藏列表：列表自身 z-index 1，这里必须更高。 */
  z-index: 2;
  flex-direction: column;
  align-items: stretch;
}

.favorite-filters__bar {
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  min-width: 0;
}

/* 收起行沿用单行横向滚动：360px 放得下 4 个，更窄时第 4 个可滑出，不压到右侧箭头。 */
.favorite-filters--drawer .favorite-filters__row {
  min-width: 0;
}

.favorite-filters__chevron--up {
  display: block;
  transform: rotate(180deg);
}

/* 抽屉：整块面板从分类行位置向下展开，盖住列表上方；列表本身不移位。 */
.favorite-filters__panel {
  position: absolute;
  top: calc(-1 * var(--ec-space-2));
  left: var(--ec-space-2);
  right: var(--ec-space-2);
  z-index: 30;
  padding: var(--ec-space-2) var(--ec-space-2) var(--ec-space-3);
  border-radius: 0 0 var(--ec-radius-panel) var(--ec-radius-panel);
  background: var(--ec-bg-canvas);
  box-shadow: var(--ec-shadow-md);
  animation: favorite-drawer-in var(--ec-transition-base) var(--ec-ease);
}

.favorite-filters__scrim {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  z-index: 20;
  height: 100vh;
  background: var(--ec-scrim);
  opacity: 0.3;
  touch-action: none;
  animation: favorite-scrim-in var(--ec-transition-base) var(--ec-ease);
}

.favorite-filters__panel-head {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: center;
  gap: var(--ec-space-2);
}

.favorite-filters__panel-tile {
  display: grid;
  place-items: center;
  min-height: var(--ec-touch-target);
  padding: 0 var(--ec-space-2);
  border: none;
  border-radius: var(--ec-radius-sm);
  background: var(--ec-surface);
  color: var(--ec-nav-item-hover-text);
  font-size: var(--ec-font-size-body);
  font-weight: var(--ec-font-weight-medium);
  cursor: pointer;
}

.favorite-filters__panel-tile--current {
  font-weight: var(--ec-font-weight-semibold);
}

.favorite-filters__panel-close {
  grid-column: 3;
  justify-self: end;
  display: grid;
  place-items: center;
  width: 36px;
  height: 36px;
  border: none;
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface-hover);
  color: var(--ec-text-secondary);
  cursor: pointer;
}

.favorite-filters__panel-title {
  display: flex;
  align-items: center;
  gap: var(--ec-space-1);
  margin: var(--ec-space-3) 0 var(--ec-space-2);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
}

.favorite-filters__panel-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--ec-space-2);
}

@keyframes favorite-drawer-in {
  from {
    opacity: 0;
    transform: translateY(-4px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}

@keyframes favorite-scrim-in {
  from {
    opacity: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .favorite-filters__panel,
  .favorite-filters__scrim {
    animation: none;
  }
}
</style>
