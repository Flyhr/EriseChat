// 收藏详情（F-38 扩展，2026-11-23）：单条收藏的转发与删除流程。
// 详情两端共用同一份快照内容；转发复用 ForwardDialog + POST /api/messages/forward，
// 服务端仍按原消息鉴权（收藏快照只用于查看，不能作为转发授权）。
import { ref } from 'vue'
import type { FavoriteItem, Message } from '../types/frames'
import { useFavoritesStore } from '../stores/favorites'
import { useConversationsStore } from '../stores/conversations'
import { showToast } from '../core/toast'

export function useFavoriteDetail(getItem: () => FavoriteItem | null) {
  const favorites = useFavoritesStore()
  const forwardOpen = ref(false)
  const forwardMessages = ref<Message[]>([])
  const forwardBatchId = ref(0)
  const deleteOpen = ref(false)
  const deleting = ref(false)

  async function openForward(): Promise<void> {
    const message = getItem()?.message
    if (!message) {
      showToast('原消息不可用，无法转发', 'info')
      return
    }
    // 收藏详情不在会话页，转发面板依赖已加载的会话列表（与 Android 收藏页同一处理）。
    const conversations = useConversationsStore()
    if (!conversations.loaded) await conversations.load()
    // 同一批消息重开沿用 batchId，保留已成功项与幂等键；只有换批次才递增。
    const sameBatch =
      forwardMessages.value.length === 1 && forwardMessages.value[0]?.messageId === message.messageId
    forwardMessages.value = [message]
    if (!sameBatch) forwardBatchId.value += 1
    forwardOpen.value = true
  }

  function closeForward(keepBatch: boolean): void {
    forwardOpen.value = false
    if (!keepBatch) {
      forwardMessages.value = []
      forwardBatchId.value = 0
    }
  }

  function onForwarded(): void {
    closeForward(false)
    showToast('已转发 1 条收藏', 'success')
  }

  async function confirmDeleteThen(after: () => void): Promise<void> {
    const current = getItem()
    if (!current || deleting.value) return
    deleting.value = true
    try {
      await favorites.remove(current.messageId)
      deleteOpen.value = false
      showToast('已删除收藏', 'success')
      after()
    } catch (error) {
      showToast(error instanceof Error ? error.message : '删除收藏失败', 'error')
    } finally {
      deleting.value = false
    }
  }

  return {
    forwardOpen,
    forwardMessages,
    forwardBatchId,
    deleteOpen,
    deleting,
    openForward,
    closeForward,
    onForwarded,
    askDelete: () => {
      if (getItem()) deleteOpen.value = true
    },
    cancelDelete: () => {
      deleteOpen.value = false
    },
    confirmDeleteThen,
  }
}
