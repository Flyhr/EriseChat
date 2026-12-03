<script lang="ts">
import { computed, defineComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppDialog from '../../components/AppDialog.vue'
import AppIcon from '../../components/AppIcon.vue'
import Avatar from '../../components/Avatar.vue'
import EmptyState from '../../components/EmptyState.vue'
import FavoriteFilters from '../../components/FavoriteFilters.vue'
import ForwardDialog from '../../components/ForwardDialog.vue'
import SearchInput from '../../components/SearchInput.vue'
import { useRouter } from 'vue-router'
import { showToast } from '../../core/toast'
import { favoriteMatchesFilter, type FavoriteFilterKind } from '../../core/favoriteFilter'
import { MAX_FORWARD_COUNT } from '../../core/forward'
import { bottomNavHidden } from '../../core/bottomNav'
import { useAuthStore } from '../../stores/auth'
import type { FavoriteItem, Message } from '../../types/frames'
import { useFavoritesPage } from '../../ui/useFavoritesPage'

const LONG_PRESS_MS = 500

export default defineComponent({
  components: {
    AppDialog,
    AppIcon,
    Avatar,
    EmptyState,
    FavoriteFilters,
    ForwardDialog,
    SearchInput,
  },
  setup() {
    const page = useFavoritesPage()
    const auth = useAuthStore()
    const router = useRouter()
    // 本批只做本地过滤：搜索词是页面局部状态，数据仍来自同一份 store，跟随刷新与删除更新。
    const keyword = ref('')
    const filterKind = ref<FavoriteFilterKind>('all')
    const searchTerm = computed(() => keyword.value.trim().toLowerCase())
    const searching = computed(() => searchTerm.value.length > 0)
    const categoryActive = computed(() => filterKind.value !== 'all')
    const filteredItems = computed(() => {
      const term = searchTerm.value
      return page.favorites.items.filter((item) => {
        // 分类先过滤（不可用条目在任何分类下都不显示），再叠加关键词。
        if (!favoriteMatchesFilter(item, filterKind.value)) return false
        if (!term) return true
        const fields = [item.senderName, page.summaryOf(item), item.conversationTitle, page.typeLabelOf(item)]
        return fields.some((field) => field.toLowerCase().includes(term))
      })
    })

    // 长按菜单：转发 / 删除 / 多选。菜单只由长按与右键打开，卡片本身不做点击跳转。
    const menu = ref<{ item: FavoriteItem; x: number; y: number } | null>(null)
    let pressTimer: ReturnType<typeof setTimeout> | null = null
    let pressOrigin = { x: 0, y: 0 }
    let suppressTap = false
    // 键盘/读屏入口：菜单关闭时把焦点还给卡片内的操作按钮。
    let menuTrigger: HTMLElement | null = null
    const menuRef = ref<HTMLElement | null>(null)

    const menuStyle = computed(() => {
      if (!menu.value) return {}
      const width = 132
      const height = 156
      const left = Math.min(Math.max(8, menu.value.x - width / 2), window.innerWidth - width - 8)
      const top = Math.min(menu.value.y + 8, window.innerHeight - height - 8)
      return { left: `${left}px`, top: `${top}px` }
    })

    function clearPress(): void {
      if (pressTimer) {
        clearTimeout(pressTimer)
        pressTimer = null
      }
    }

    function openMenu(item: FavoriteItem, x: number, y: number): void {
      suppressTap = true
      menu.value = { item, x, y }
    }

    // 键盘与读屏入口：卡片内的操作按钮打开同一菜单，焦点落在首个可用项。
    function openMenuForCard(item: FavoriteItem, card: HTMLElement | null): void {
      const rect = card?.getBoundingClientRect()
      menuTrigger = card?.querySelector<HTMLElement>('.favorite-item__more') ?? null
      openMenu(item, rect ? rect.right - 24 : window.innerWidth / 2, rect ? rect.top + 32 : window.innerHeight / 2)
      void nextTick(() => {
        menuRef.value?.querySelector<HTMLElement>('.favorite-menu__item:not(:disabled)')?.focus()
      })
    }

    // 菜单动作统一先收起菜单，并清掉「长按后吞掉一次点击」的标记；Esc 收起时把焦点还给入口按钮。
    function closeMenu(restoreFocus = false): void {
      menu.value = null
      suppressTap = false
      const trigger = menuTrigger
      menuTrigger = null
      if (restoreFocus && trigger) void nextTick(() => trigger.focus())
    }

    function onTriggerClick(event: MouseEvent, item: FavoriteItem): void {
      openMenuForCard(item, (event.currentTarget as HTMLElement).closest<HTMLElement>('.favorite-item'))
    }

    function onTriggerKeydown(event: KeyboardEvent, item: FavoriteItem): void {
      if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
      event.preventDefault()
      openMenuForCard(item, (event.currentTarget as HTMLElement).closest<HTMLElement>('.favorite-item'))
    }

    function onMenuKeydown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.preventDefault()
      closeMenu(true)
    }

    // 鼠标右键：按光标位置打开同一菜单，取代原生的系统菜单。
    function onCardContextMenu(event: MouseEvent, item: FavoriteItem): void {
      event.preventDefault()
      menuTrigger = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('.favorite-item__more') ?? null
      openMenu(item, event.clientX, event.clientY)
    }

    function onDocumentKeydown(event: KeyboardEvent): void {
      if (event.key !== 'Escape' || !menu.value) return
      event.preventDefault()
      closeMenu(true)
    }

    function onCardPointerDown(event: PointerEvent, item: FavoriteItem): void {
      if (selecting.value || event.pointerType === 'mouse') return
      pressOrigin = { x: event.clientX, y: event.clientY }
      clearPress()
      const { clientX, clientY } = event
      pressTimer = setTimeout(() => {
        pressTimer = null
        openMenu(item, clientX, clientY)
      }, LONG_PRESS_MS)
    }

    function onCardPointerMove(event: PointerEvent): void {
      if (!pressTimer) return
      if (Math.abs(event.clientX - pressOrigin.x) > 10 || Math.abs(event.clientY - pressOrigin.y) > 10) {
        clearPress()
      }
    }

    function onCardPointerUp(): void {
      clearPress()
    }

    function onCardClick(item: FavoriteItem): void {
      if (suppressTap) {
        suppressTap = false
        return
      }
      if (menu.value) {
        closeMenu()
        return
      }
      if (selecting.value) {
        toggleSelect(item)
        return
      }
      // 非多选态：点卡片进入收藏详情（2026-11-23）。
      void router.push({ name: 'favorite-detail', params: { messageId: item.messageId } })
    }

    function onDocumentPointerDown(event: PointerEvent): void {
      if (!menu.value) return
      const target = event.target as HTMLElement | null
      if (target?.closest('.favorite-menu')) return
      menu.value = null
    }

    // 多选：批量转发与批量删除都在选中态操作，退出后回到普通列表。
    const selecting = ref(false)
    const selected = ref<string[]>([])
    const batchDeleteOpen = ref(false)
    const batchDeleting = ref(false)
    const forwardMessages = ref<Message[]>([])
    const forwardBatchId = ref(0)
    // 弹窗显隐与批次数据分开：关闭时 keepBatch 保留同一批的幂等键与失败项，重新打开只重试未成功项。
    const forwardOpen = ref(false)

    const allSelected = computed(
      () =>
        filteredItems.value.length > 0 &&
        filteredItems.value.every((item) => selected.value.includes(item.messageId)),
    )

    // 多选是占满整屏的操作态：暂时隐藏底栏，退出选中或离开页面时复位。
    watch(selecting, (value) => {
      bottomNavHidden.value = value
    })

    function toggleSelect(item: FavoriteItem): void {
      selected.value = selected.value.includes(item.messageId)
        ? selected.value.filter((id) => id !== item.messageId)
        : [...selected.value, item.messageId]
    }

    function toggleSelectAll(): void {
      selected.value = allSelected.value ? [] : filteredItems.value.map((item) => item.messageId)
    }

    function cancelSelect(): void {
      selecting.value = false
      selected.value = []
    }

    function menuForward(): void {
      const item = menu.value?.item
      menu.value = null
      if (item) forwardFavorites([item])
    }

    function menuDelete(): void {
      const item = menu.value?.item
      menu.value = null
      if (item) page.askDelete(item)
    }

    function menuSelect(): void {
      const item = menu.value?.item
      menu.value = null
      selecting.value = true
      selected.value = item ? [item.messageId] : []
    }

    function forwardFavorites(items: FavoriteItem[]): void {
      const messages = items.map((item) => item.message).filter((message): message is Message => Boolean(message))
      if (messages.length === 0) {
        showToast('这条收藏没有可转发的内容', 'info')
        return
      }
      forwardMessages.value = messages
      forwardBatchId.value += 1
      forwardOpen.value = true
    }

    function batchForward(): void {
      forwardFavorites(selectedItems.value.filter((item) => item.available))
    }

    const selectedItems = computed(() =>
      page.favorites.items.filter((item) => selected.value.includes(item.messageId)),
    )

    function onForwardClose(): void {
      forwardOpen.value = false
      forwardMessages.value = []
    }

    function onForwarded(): void {
      onForwardClose()
      cancelSelect()
      showToast('已转发', 'success')
    }

    async function confirmBatchDelete(): Promise<void> {
      if (batchDeleting.value) return
      batchDeleting.value = true
      try {
        const ids = [...selected.value]
        for (const id of ids) await page.favorites.remove(id)
        showToast(`已删除 ${ids.length} 条收藏`, 'success')
        batchDeleteOpen.value = false
        cancelSelect()
      } catch (error) {
        showToast(error instanceof Error ? error.message : '删除收藏失败', 'error')
      } finally {
        batchDeleting.value = false
      }
    }

    onMounted(() => {
      document.addEventListener('pointerdown', onDocumentPointerDown, true)
      document.addEventListener('keydown', onDocumentKeydown)
    })
    onBeforeUnmount(() => {
      document.removeEventListener('pointerdown', onDocumentPointerDown, true)
      document.removeEventListener('keydown', onDocumentKeydown)
      clearPress()
      bottomNavHidden.value = false
    })

    return {
      ...page,
      auth,
      keyword,
      filterKind,
      categoryActive,
      filteredItems,
      searching,
      menu,
      menuRef,
      menuStyle,
      onCardPointerDown,
      onCardPointerMove,
      onCardPointerUp,
      onCardClick,
      onCardContextMenu,
      onTriggerClick,
      onTriggerKeydown,
      onMenuKeydown,
      onForwardClose,
      onForwarded,
      forwardOpen,
      menuForward,
      menuDelete,
      menuSelect,
      selecting,
      selected,
      batchDeleteOpen,
      batchDeleting,
      confirmBatchDelete,
      cancelSelect,
      batchForward,
      forwardMessages,
      forwardBatchId,
      toggleSelect,
      allSelected,
      toggleSelectAll,
    }
  },
})
</script>

<template>
  <main class="favorites-page">
    <div v-if="selecting" class="favorites-page__selection">
      <button class="favorites-page__selection-text" type="button" @click="cancelSelect">
        取消
      </button>
      <span class="favorites-page__selection-count">已选 {{ selected.length }}</span>
      <button class="favorites-page__selection-text" type="button" @click="toggleSelectAll">
        {{ allSelected ? '取消全选' : '全选' }}
      </button>
      <button
        class="favorites-page__selection-icon"
        type="button"
        aria-label="转发所选收藏"
        title="转发"
        :disabled="selected.length === 0"
        @click="batchForward"
      >
        <AppIcon name="forward" :size="20" />
      </button>
      <button
        class="favorites-page__selection-icon favorites-page__selection-icon--danger"
        type="button"
        aria-label="删除所选收藏"
        title="删除"
        :disabled="selected.length === 0"
        @click="batchDeleteOpen = true"
      >
        <AppIcon name="delete" :size="20" />
      </button>
    </div>

    <div v-if="!selecting" class="favorites-page__search">
      <SearchInput v-model="keyword" leading-icon placeholder="搜索收藏" aria-label="搜索收藏" />
    </div>

    <FavoriteFilters v-if="!selecting" v-model="filterKind" variant="drawer" />

    <div v-if="favorites.legacyCount > 0 && !selecting" class="favorites-page__legacy">
      <p class="favorites-page__legacy-text">
        检测到旧版本地收藏 {{ favorites.legacyCount }} 条（仅存于本机，未同步到当前服务器）。
      </p>
      <button
        class="favorites-page__legacy-button"
        type="button"
        :disabled="favorites.importing"
        @click="importLegacy"
      >
        {{ favorites.importing ? '导入中…' : '导入到当前服务器' }}
      </button>
    </div>

    <p v-if="!favorites.loaded && favorites.loading" class="favorites-page__loading">正在读取收藏…</p>

    <template v-else-if="favorites.error">
      <EmptyState icon="star" title="收藏加载失败" :description="favorites.error" />
      <div class="favorites-page__retry">
        <button class="favorites-page__legacy-button" type="button" @click="refresh">重试</button>
      </div>
    </template>

    <EmptyState
      v-else-if="favorites.count === 0"
      icon="star"
      title="还没有收藏"
      description="在消息上右键（移动端长按）打开操作菜单，点击「收藏」即可保存到当前账号。"
    />

    <EmptyState
      v-else-if="(searching || categoryActive) && filteredItems.length === 0"
      icon="star"
      :title="searching ? '没有匹配的收藏' : '该分类下还没有收藏'"
      :description="searching ? '换个关键词试试。' : '换个分类试试。'"
    />

    <ul v-else class="favorites-page__list">
      <li
        v-for="item in filteredItems"
        :key="item.messageId"
        class="favorite-item"
        :class="{
          'favorite-item--unavailable': !item.available,
          'favorite-item--selected': selected.includes(item.messageId),
          'favorite-item--selecting': selecting,
        }"
        @pointerdown="onCardPointerDown($event, item)"
        @pointermove="onCardPointerMove"
        @pointerup="onCardPointerUp"
        @pointercancel="onCardPointerUp"
        @pointerleave="onCardPointerUp"
        @contextmenu="onCardContextMenu($event, item)"
        @click="onCardClick(item)"
      >
        <span
          v-if="selecting"
          class="favorite-item__check"
          :class="{ 'favorite-item__check--on': selected.includes(item.messageId) }"
          aria-hidden="true"
        >
          <AppIcon v-if="selected.includes(item.messageId)" name="check" :size="14" />
        </span>
        <template v-if="item.available">
          <!-- 列表只留「圆头像 + 标题 + 单行摘要」；类型、来源与收藏时间在收藏详情展示。 -->
          <div class="favorite-item__main">
            <Avatar
              :display-name="item.senderName"
              :avatar-file-id="item.senderAvatarFileId ?? undefined"
              :size="44"
            />
            <div class="favorite-item__body">
              <p class="favorite-item__title">{{ item.senderName }}</p>
              <p class="favorite-item__summary">{{ summaryOf(item) }}</p>
            </div>
          </div>
          <div class="favorite-item__actions">
            <button class="favorite-item__button" type="button" @click="openOriginal(item)">
              <AppIcon name="chat" :size="14" />
              <span>打开原会话</span>
            </button>
          </div>
        </template>
        <div v-else class="favorite-item__main favorite-item__main--unavailable">
          <span class="favorite-item__unavailable-icon" aria-hidden="true">
            <AppIcon name="star" :size="18" />
          </span>
          <p class="favorite-item__unavailable">原消息不可用</p>
        </div>
        <button
          class="favorite-item__more"
          type="button"
          :aria-label="`更多操作：${item.senderName || '收藏'}`"
          :tabindex="selecting ? -1 : 0"
          @pointerdown.stop
          @click.stop="onTriggerClick($event, item)"
          @keydown="onTriggerKeydown($event, item)"
        >
          <AppIcon name="more" :size="18" />
        </button>
      </li>
    </ul>

    <div
      v-if="menu"
      ref="menuRef"
      class="favorite-menu"
      role="menu"
      aria-label="收藏操作"
      :style="menuStyle"
      @keydown="onMenuKeydown"
    >
      <button
        class="favorite-menu__item"
        type="button"
        role="menuitem"
        :disabled="!menu.item.available"
        @click="menuForward"
      >
        转发
      </button>
      <button class="favorite-menu__item" type="button" role="menuitem" @click="menuSelect">多选</button>
      <button
        class="favorite-menu__item favorite-menu__item--danger"
        type="button"
        role="menuitem"
        @click="menuDelete"
      >
        删除
      </button>
    </div>

    <AppDialog
      :open="pendingDelete !== null"
      title="删除收藏"
      :message="`确定删除「${pendingDelete ? summaryOf(pendingDelete) : ''}」这条收藏吗？`"
      confirm-text="删除"
      tone="danger"
      :busy="deleting"
      @confirm="confirmDelete"
      @cancel="closeDelete"
    />

    <AppDialog
      :open="batchDeleteOpen"
      title="删除收藏"
      :message="`确定删除选中的 ${selected.length} 条收藏吗？`"
      confirm-text="删除"
      tone="danger"
      :busy="batchDeleting"
      @confirm="confirmBatchDelete"
      @cancel="batchDeleteOpen = false"
    />

    <ForwardDialog
      v-if="forwardMessages.length > 0"
      :open="forwardOpen"
      :messages="forwardMessages"
      :self-user-id="auth.user?.userId ?? ''"
      :batch-id="forwardBatchId"
      @close="onForwardClose"
      @forwarded="onForwarded"
    />
  </main>
</template>

<style scoped src="../../styles/pages/favorites.css"></style>
<style scoped src="../../styles/pages/android-favorites.css"></style>
