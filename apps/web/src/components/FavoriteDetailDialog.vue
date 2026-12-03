<script setup lang="ts">
// Web / Windows 收藏详情（F-38 扩展，2026-11-23）：居中弹窗，内容与 Android 独立页共用。
import { computed } from 'vue'
import AppDialog from './AppDialog.vue'
import FavoriteDetail from './FavoriteDetail.vue'
import FavoriteDetailActions from './FavoriteDetailActions.vue'
import ForwardDialog from './ForwardDialog.vue'
import type { FavoriteItem } from '../types/frames'
import { useAuthStore } from '../stores/auth'
import { useFavoriteDetail } from '../ui/useFavoriteDetail'

const props = defineProps<{ item: FavoriteItem }>()
const emit = defineEmits<{ close: []; deleted: [] }>()

const auth = useAuthStore()
const {
  forwardOpen,
  forwardMessages,
  forwardBatchId,
  deleteOpen,
  deleting,
  openForward,
  closeForward,
  onForwarded,
  askDelete,
  cancelDelete,
  confirmDeleteThen,
} = useFavoriteDetail(() => props.item)

// 不可用旧收藏没有发送者，删除确认改用通用文案。
const deleteMessage = computed(() =>
  props.item.available
    ? `确定删除「${props.item.senderName}」的这条收藏吗？`
    : '确定删除这条收藏吗？',
)

async function confirmDeleteAndLeave(): Promise<void> {
  await confirmDeleteThen(() => emit('deleted'))
}
</script>

<template>
  <div class="favorite-detail-dialog" role="dialog" aria-modal="true" aria-label="收藏详情">
    <button
      type="button"
      class="favorite-detail-dialog__scrim"
      aria-label="关闭收藏详情"
      @click="emit('close')"
    />
    <div class="favorite-detail-dialog__panel">
      <div class="favorite-detail-dialog__head">
        <h2 class="favorite-detail-dialog__title">收藏详情</h2>
        <FavoriteDetailActions
          :available="item.available"
          @forward="openForward"
          @delete="askDelete"
        />
      </div>
      <FavoriteDetail :item="item" />
    </div>

    <ForwardDialog
      :open="forwardOpen"
      :messages="forwardMessages"
      :self-user-id="auth.user?.userId ?? ''"
      :batch-id="forwardBatchId"
      @close="closeForward"
      @forwarded="onForwarded"
    />
    <AppDialog
      :open="deleteOpen"
      title="删除收藏"
      :message="deleteMessage"
      tone="danger"
      confirm-text="删除"
      :busy="deleting"
      @cancel="cancelDelete"
      @confirm="confirmDeleteThen(() => emit('deleted'))"
    />
  </div>
</template>

<style scoped src="../styles/pages/favorite-detail.css"></style>
