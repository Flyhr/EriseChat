import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { favoriteMatchesFilter, type FavoriteFilterKind } from '../core/favoriteFilter'
import { friendlyError } from '../core/errorMessages'
import { showToast } from '../core/toast'
import { truncateText } from '../core/text'
import { voicePreviewText } from '../core/voice'
import { useFavoritesStore } from '../stores/favorites'
import type { FavoriteItem } from '../types/frames'

// 收藏页逻辑：Web 与 Android 收藏页共用（服务端事实源，同账号跨设备同步）。
// 只展示仍可访问的原消息；已撤回或失去会话访问权的条目显示「原消息不可用」且只能删除。
export function useFavoritesPage() {
  const router = useRouter()
  const favorites = useFavoritesStore()

  const pendingDelete = ref<FavoriteItem | null>(null)
  const deleting = ref(false)
  const refreshing = ref(false)
  const filterKind = ref<FavoriteFilterKind>('all')
  const detailItem = ref<FavoriteItem | null>(null)

  const visibleItems = computed(() =>
    favorites.items.filter((item) => favoriteMatchesFilter(item, filterKind.value)),
  )

  /** 类型标签：文本 / 图片 / 文件 / 语音；不可用条目统一显示「不可用」。 */
  function typeLabelOf(item: FavoriteItem): string {
    if (!item.available || !item.message) return '不可用'
    if (item.message.msgType === 'image') return '图片'
    if (item.message.msgType === 'file') return '文件'
    if (item.message.msgType === 'voice') return '语音'
    return '文本'
  }

  /** 一行摘要：文本截断；图片/文件/语音给占位；不可用条目隐藏正文与文件名。 */
  function summaryOf(item: FavoriteItem): string {
    if (!item.available || !item.message) return '原消息不可用'
    const message = item.message
    if (message.msgType === 'image') return '[图片]'
    if (message.msgType === 'file') {
      return typeof message.content === 'object' && message.content && 'name' in message.content
        ? `[文件] ${message.content.name}`
        : '[文件]'
    }
    if (message.msgType === 'voice') {
      return typeof message.content === 'object' && message.content && 'durationMs' in message.content
        ? voicePreviewText(message.content.durationMs)
        : '[语音]'
    }
    const text = (typeof message.content === 'string' ? message.content : '').replace(/\s+/g, ' ').trim()
    return text.length === 0 ? '[空文本]' : truncateText(text, 90)
  }

  /** 打开原会话并定位到该消息（仅可用条目；定位复用 F-37 按目标加载上下文）。 */
  function openOriginal(item: FavoriteItem): void {
    if (!item.available) return
    void router.push({
      name: 'chat',
      params: { conversationId: item.conversationId },
      query: { jumpMessageId: item.messageId },
    })
  }

  function openDetail(item: FavoriteItem): void {
    detailItem.value = item
  }

  function closeDetail(): void {
    detailItem.value = null
  }

  function askDelete(item: FavoriteItem): void {
    pendingDelete.value = item
  }

  function closeDelete(): void {
    if (!deleting.value) pendingDelete.value = null
  }

  async function confirmDelete(): Promise<void> {
    const item = pendingDelete.value
    if (!item) return
    deleting.value = true
    try {
      await favorites.remove(item.messageId)
      showToast('已删除收藏')
      pendingDelete.value = null
      if (detailItem.value?.messageId === item.messageId) closeDetail()
    } catch (error) {
      showToast(friendlyError(error), 'error')
    } finally {
      deleting.value = false
    }
  }

  async function refresh(): Promise<void> {
    if (refreshing.value) return
    refreshing.value = true
    try {
      await favorites.refresh()
    } catch (error) {
      showToast(friendlyError(error), 'error')
    } finally {
      refreshing.value = false
    }
  }

  /** 旧版本地收藏导入当前服务器：成功标记已迁移，失败条目保留并告知结果。 */
  async function importLegacy(): Promise<void> {
    try {
      const result = await favorites.importLegacy()
      if (result.failed > 0) {
        showToast(
          `已导入 ${result.imported} 条，${result.failed} 条失败（失败条目已保留，可稍后重试）`,
          result.imported > 0 ? 'info' : 'error',
        )
      } else {
        showToast(`已导入 ${result.imported} 条收藏到当前服务器`)
      }
    } catch (error) {
      showToast(friendlyError(error), 'error')
    }
  }

  onMounted(() => {
    if (!favorites.loaded) {
      void refresh()
      void favorites.loadLegacy()
    }
  })

  return {
    favorites,
    pendingDelete,
    deleting,
    refreshing,
    filterKind,
    detailItem,
    visibleItems,
    typeLabelOf,
    summaryOf,
    openOriginal,
    openDetail,
    closeDetail,
    askDelete,
    closeDelete,
    confirmDelete,
    refresh,
    importLegacy,
  }
}
