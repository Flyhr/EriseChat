<script setup lang="ts">
// Android 收藏详情（F-38 扩展，2026-11-23）：独立页面，进入时隐藏底栏。
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppDialog from '../../components/AppDialog.vue'
import AppIcon from '../../components/AppIcon.vue'
import EmptyState from '../../components/EmptyState.vue'
import FavoriteDetail from '../../components/FavoriteDetail.vue'
import FavoriteDetailActions from '../../components/FavoriteDetailActions.vue'
import ForwardDialog from '../../components/ForwardDialog.vue'
import { useAuthStore } from '../../stores/auth'
import { useFavoritesStore } from '../../stores/favorites'
import { useFavoriteDetail } from '../../ui/useFavoriteDetail'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const favorites = useFavoritesStore()

const messageId = computed(() => String(route.params.messageId ?? ''))
const item = computed(
  () => favorites.items.find((entry) => entry.messageId === messageId.value) ?? null,
)
const loading = ref(!favorites.loaded)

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
} = useFavoriteDetail(() => item.value)

onMounted(async () => {
  const userId = auth.user?.userId
  if (!favorites.loaded && userId) await favorites.loadForUser(userId)
  loading.value = false
})

function goBack(): void {
  const back = router.options.history.state.back
  if (typeof back === 'string' && back.length > 0) router.back()
  else void router.replace({ name: 'favorites' })
}

// 不可用旧收藏没有发送者，删除确认改用通用文案。
const deleteMessage = computed(() =>
  item.value?.available
    ? `确定删除「${item.value.senderName}」的这条收藏吗？`
    : '确定删除这条收藏吗？',
)
</script>

<template>
  <main class="favorite-detail-page">
    <header class="favorite-detail-page__head">
      <button type="button" class="favorite-detail-page__back" aria-label="返回" @click="goBack">
        <AppIcon name="back" :size="20" />
      </button>
      <h1 class="favorite-detail-page__title">收藏详情</h1>
      <FavoriteDetailActions
        v-if="item"
        :available="item.available"
        @forward="openForward"
        @delete="askDelete"
      />
    </header>

    <div class="favorite-detail-page__body">
      <p v-if="loading" class="favorite-detail-page__hint">正在加载…</p>
      <FavoriteDetail v-else-if="item" :item="item" />
      <EmptyState v-else icon="star" title="收藏不存在" description="这条收藏可能已被删除。" />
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
      @confirm="confirmDeleteThen(goBack)"
    />
  </main>
</template>

<style scoped src="../../styles/pages/favorite-detail.css"></style>
