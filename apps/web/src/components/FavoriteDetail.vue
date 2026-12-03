<script setup lang="ts">
// 收藏详情内容（F-38 扩展，2026-11-23）：Android 独立页与 Web 弹窗共用。
// 只负责展示快照内容（文本 / 图片 / 文件 / 语音）与文件下载；转发、删除入口在 FavoriteDetailActions。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Avatar from './Avatar.vue'
import AppIcon from './AppIcon.vue'
import { filesApi } from '../api/files'
import { formatFileSize } from '../core/attachments'
import { getOrLoadBlobUrl } from '../core/blobCache'
import { friendlyError } from '../core/errorMessages'
import { favoriteTypeLabel } from '../core/favorites'
import { formatSessionTime } from '../core/sessionFormat'
import { showToast } from '../core/toast'
import { formatDuration } from '../core/voice'
import type { FavoriteItem } from '../types/frames'

const props = defineProps<{ item: FavoriteItem }>()

const message = computed(() => props.item.message)
const msgType = computed(() => message.value?.msgType ?? 'text')
const available = computed(() => props.item.available && Boolean(message.value))
const typeLabel = computed(() => favoriteTypeLabel(props.item))
const favoritedText = computed(() => formatSessionTime(props.item.favoritedAt))

const text = computed(() => {
  const content = message.value?.content
  return typeof content === 'string' ? content : ''
})

interface FileLike {
  fileId: string
  name?: string
  size?: number
  mime?: string
  durationMs?: number
}

const file = computed<FileLike | null>(() => {
  const content = message.value?.content
  if (!content || typeof content === 'string') return null
  const record = content as unknown as FileLike
  return typeof record.fileId === 'string' ? record : null
})

const secondsOf = computed(() => {
  const duration = file.value?.durationMs
  return typeof duration === 'number' && duration > 0 ? formatDuration(duration) : ''
})

const mediaUrl = ref('')
const mediaLoading = ref(false)
const mediaFailed = ref(false)

watch(
  () => [msgType.value, file.value?.fileId] as const,
  async ([type, fileId]) => {
    mediaUrl.value = ''
    mediaFailed.value = false
    if (!fileId || (type !== 'image' && type !== 'voice')) return
    mediaLoading.value = true
    try {
      mediaUrl.value = await getOrLoadBlobUrl(fileId, () => filesApi.downloadBlob(fileId))
    } catch {
      mediaFailed.value = true
    } finally {
      mediaLoading.value = false
    }
  },
  { immediate: true },
)

// 文件按需下载：打开详情不预取整份附件，点击「下载」时才走与聊天一致的鉴权下载。
const savingFile = ref(false)

async function saveFile(): Promise<void> {
  const current = file.value
  if (!current || savingFile.value) return
  savingFile.value = true
  try {
    const url = mediaUrl.value || (await getOrLoadBlobUrl(current.fileId, () => filesApi.downloadBlob(current.fileId)))
    mediaUrl.value = url
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = current.name ?? '附件'
    anchor.click()
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    savingFile.value = false
  }
}

onBeforeUnmount(() => {
  mediaUrl.value = ''
})
</script>

<template>
  <section class="favorite-detail" :aria-label="available ? `收藏详情：${item.senderName}` : '收藏详情'">
    <header v-if="available" class="favorite-detail__head">
      <Avatar
        :display-name="item.senderName"
        :file-id="item.senderAvatarFileId ?? undefined"
        :size="44"
      />
      <div class="favorite-detail__who">
        <p class="favorite-detail__sender">{{ item.senderName }}</p>
        <p class="favorite-detail__meta">{{ typeLabel }} · {{ favoritedText }}</p>
      </div>
    </header>

    <div class="favorite-detail__body">
      <template v-if="!available">
        <p class="favorite-detail__empty">原消息不可用</p>
      </template>

      <template v-else-if="msgType === 'text'">
        <p class="favorite-detail__text">{{ text }}</p>
      </template>

      <template v-else-if="msgType === 'image'">
        <p v-if="mediaLoading" class="favorite-detail__hint">正在加载图片…</p>
        <p v-else-if="mediaFailed" class="favorite-detail__hint">图片加载失败</p>
        <img v-else-if="mediaUrl" class="favorite-detail__image" :src="mediaUrl" :alt="file?.name ?? '收藏图片'" />
      </template>

      <template v-else-if="msgType === 'voice'">
        <p v-if="mediaLoading" class="favorite-detail__hint">正在加载语音…</p>
        <p v-else-if="mediaFailed" class="favorite-detail__hint">语音加载失败</p>
        <div v-else class="favorite-detail__voice">
          <audio v-if="mediaUrl" :src="mediaUrl" controls preload="metadata" />
          <span v-if="secondsOf" class="favorite-detail__duration">{{ secondsOf }}</span>
        </div>
      </template>

      <template v-else-if="msgType === 'file'">
        <div class="favorite-detail__file">
          <span class="favorite-detail__file-icon"><AppIcon name="file" :size="20" /></span>
          <div class="favorite-detail__file-info">
            <p class="favorite-detail__file-name">{{ file?.name ?? '附件' }}</p>
            <p v-if="file?.size" class="favorite-detail__file-size">{{ formatFileSize(file.size) }}</p>
          </div>
          <button
            type="button"
            class="favorite-detail__download"
            :disabled="savingFile"
            @click="saveFile"
          >
            {{ savingFile ? '下载中…' : '下载' }}
          </button>
        </div>
      </template>
    </div>

    <footer v-if="available" class="favorite-detail__foot">
      <p class="favorite-detail__source">来自 {{ item.conversationTitle }}</p>
    </footer>
  </section>
</template>

<style scoped src="../styles/pages/favorite-detail.css"></style>
