<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppIcon from './AppIcon.vue'
import { MAX_TEXT_LENGTH } from '../core/config'
import { ALLOWED_EXTENSIONS, formatFileSize } from '../core/attachments'
import { uploadStatusText, type PendingImageItem, type UploadItem } from '../core/uploadQueue'
import { insertAtCursor } from '../core/emoji'
import { filterMentionCandidates, findMentionToken, insertMention } from '../core/mentions'
import type { MentionCandidateMember, MentionToken } from '../core/mentions'
import { filesOfClipboard, normalizeDroppedFile } from '../core/fileDrop'
import { replyCardText, type ReplyPreviewLike } from '../core/replyPreview'
import { mapRecorderError, startVoiceRecording, type VoiceRecorderHandle } from '../core/recorder'
import { formatDuration } from '../core/voice'
import { claimVoicePlayback, releaseVoicePlayback } from '../core/voicePlayer'

// 发送框（纯展示 + 本地输入）：文本只 emit send，附件只 emit file-selected；
// 上传、压缩、发送状态机由 pages/Chat.vue 与 stores/messages.ts 负责。
// Enter 发送、Shift+Enter 换行；服务端文本上限 4096 字符，输入框与发送入口双重拦截（M3-00 N10）。
// M3-07：附件按钮 → 选择文件（支持多选数组）→ emit file-selected；上传中禁用发送与再次选择。
// F-06：textarea 粘贴剪贴板文件（截图/复制的文件）时拦截默认文本粘贴，走同一上传链路。
// M3-09：输入非空时 emit typing（由父组件按会话做 3 秒节流后发 typing 帧）。
// UI-02（计划 §5.5）：附件/表情图标化（AppIcon 内联 SVG）、自动增高到约 180px 后内部滚动、
// 中文输入法组合期间 Enter 不误发、emoji 由父组件抽屉选择后调用 insertEmoji 插入光标处。
const emit = defineEmits<{
  send: [text: string]
  'file-selected': [files: File[]]
  typing: []
  /** 点击「表情」按钮：由 Chat 页切换 Emoji 抽屉（互斥逻辑在页面层）。 */
  'pick-emoji': []
  /** 输入文本变化（含清空）：由 Chat 页写入草稿存储（F-04）。 */
  'draft-change': [text: string]
  /** F-09：取消当前回复引用。 */
  'cancel-reply': []
  /** F-28：录音完成，交由父组件上传并以 voice 消息发送。 */
  'send-voice': [payload: { blob: Blob; durationMs: number }]
  /** F-28：录音失败/过短等提示，由父组件用 toast 展示。 */
  'voice-error': [message: string]
  /** F-35：附件上传队列——取消上传中项。 */
  'cancel-upload': [id: string]
  /** F-35：附件上传队列——单项重试失败项。 */
  'retry-upload': [id: string]
  /** F-35：附件上传队列——移出等待项。 */
  'dismiss-upload': [id: string]
  /** C2a：多图预览——移除一张待发送图片。 */
  'remove-pending-image': [id: string]
  /** C2a：多图预览——前移（step=-1）/后移（step=1）。 */
  'move-pending-image': [payload: { id: string; step: number }]
  /** C2a：确认发送预览中的全部图片，由父组件生成相册批次并入队。 */
  'send-pending-images': []
  /** C2a：放弃当前预览。 */
  'cancel-pending-images': []
}>()

const props = withDefaults(
  defineProps<{
    /** 附件上传中：禁用输入、发送与附件按钮，并显示「上传中…」。 */
    uploading?: boolean
    /** 最近一次附件选择的错误文案（类型/大小/上传失败）；为空不显示。 */
    uploadError?: string | null
    /** Emoji 抽屉是否已打开（仅用于按钮 aria-expanded）。 */
    emojiOpen?: boolean
    /** 当前会话 id（F-04）：变化时用 initialDraft 重置输入框内容。 */
    conversationId?: string
    /** 当前会话的初始草稿（F-04）：仅作为切换会话时的恢复值，输入后由 draft-change 回传。 */
    initialDraft?: string
    /** F-09：当前回复目标摘要（空 = 未回复），显示在输入框上方的引用条。 */
    replyTo?: ReplyPreviewLike | null
    /** F-25：群聊 @ 成员候选（空数组 = 单聊/不启用，不弹候选面板）。 */
    mentionCandidates?: MentionCandidateMember[]
    /** F-35：附件上传队列（等待/上传中/已发送/失败/已取消逐项展示）。 */
    uploadItems?: UploadItem[]
    /** C2a：已选择但尚未确认发送的图片（预览/排序/移除后确认）。 */
    pendingImages?: PendingImageItem[]
  }>(),
  {
    uploading: false,
    uploadError: null,
    emojiOpen: false,
    conversationId: '',
    initialDraft: '',
    replyTo: null,
    mentionCandidates: () => [],
    uploadItems: () => [],
    pendingImages: () => [],
  },
)

/** 输入框可见行数（批次 B3）：手机从 1 行起、桌面从 2 行起；手机最多 3 行、桌面最多 5 行，超出在框内滚动。
 *  行高取自 CSS（见 .send-box__input），断点沿用全站 800px。 */
function textareaMaxRows(): number {
  if (typeof window === 'undefined') return 5
  return window.matchMedia('(max-width: 800px)').matches ? 3 : 5
}

function textareaMinRows(): number {
  if (typeof window === 'undefined') return 2
  return window.matchMedia('(max-width: 800px)').matches ? 1 : 2
}

/** 输入文本（F-04）：挂载时按所在会话的草稿初始化，切换会话时由 watch(conversationId) 重置。 */
const text = ref(props.initialDraft ?? '')
const fileInput = ref<HTMLInputElement | null>(null)
const input = ref<HTMLTextAreaElement | null>(null)
const length = computed(() => text.value.length)
const atLimit = computed(() => length.value >= MAX_TEXT_LENGTH)
/** 与服务端白名单一致的 accept（仅影响选择框过滤，真正校验在 attachments.ts）。 */
const accept = ALLOWED_EXTENSIONS.join(',')

// F-28：录音状态。点击麦克风开始，输入区切换为录音条（计时/取消/发送）；Esc 取消。
const recording = ref<VoiceRecorderHandle | null>(null)
const recordingElapsed = ref(0)
/** 等待麦克风授权/设备启动期间为 true：避免连续点击创建多个录音句柄。 */
const recordingStarting = ref(false)
const recordingStopping = ref(false)
const recordingActive = computed(() => recording.value !== null)
/** 浏览器是否具备录音能力（无麦克风权限时点击仍会提示，由 recorder 映射错误文案）。 */
const voiceSupported = computed(
  () =>
    typeof MediaRecorder !== 'undefined' &&
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getUserMedia === 'function',
)
let recordingTimer: number | null = null
let recordingStartedAt = 0
/** 录音/试听操作令牌：切换会话或卸载时递增，迟到的启动/停止结果直接作废。 */
let voiceSession = 0

/** 让所有在途的录音启动/停止失效（切会话、卸载、取消后调用）。 */
function invalidateVoiceSession(): void {
  voiceSession += 1
  recordingStarting.value = false
  recordingStopping.value = false
}

// C2b：录音结束后先进试听，用户确认「发送」才交给父组件；取消/重录不入队。
interface VoicePreview {
  blob: Blob
  durationMs: number
  url: string
  autoStopped: boolean
}
const voicePreview = ref<VoicePreview | null>(null)
const previewPlaying = ref(false)
let previewAudio: HTMLAudioElement | null = null
const previewActive = computed(() => voicePreview.value !== null)

/** 停止试听并交还全局播放权（暂停、重录、发送、切换会话或卸载时调用）。 */
function stopPreviewPlayback(): void {
  if (previewAudio) previewAudio.pause()
  previewPlaying.value = false
  releaseVoicePlayback(stopPreviewPlayback)
}

/** 释放试听音频与对象 URL（取消、重录、发送、切换会话或卸载时调用）。 */
function clearVoicePreview(): void {
  stopPreviewPlayback()
  previewAudio = null
  if (voicePreview.value) URL.revokeObjectURL(voicePreview.value.url)
  voicePreview.value = null
}

async function togglePreviewPlayback(): Promise<void> {
  const preview = voicePreview.value
  if (!preview) return
  if (!previewAudio) {
    previewAudio = new Audio(preview.url)
    previewAudio.addEventListener('ended', () => {
      previewPlaying.value = false
      if (previewAudio) previewAudio.currentTime = 0
      releaseVoicePlayback(stopPreviewPlayback)
    })
  }
  if (previewPlaying.value) {
    stopPreviewPlayback()
    return
  }
  // 与聊天里的语音消息共用全局单路播放：开始试听前先停掉正在播放的语音。
  claimVoicePlayback(stopPreviewPlayback)
  try {
    await previewAudio.play()
    previewPlaying.value = true
  } catch {
    releaseVoicePlayback(stopPreviewPlayback)
    emit('voice-error', '试听失败，请重试')
  }
}

/** 确认发送：把录音交给父组件上传并以 voice 消息发送。 */
function sendVoicePreview(): void {
  const preview = voicePreview.value
  if (!preview || props.uploading) return
  const payload = { blob: preview.blob, durationMs: preview.durationMs }
  clearVoicePreview()
  emit('send-voice', payload)
}

/** 重录：丢弃本次录音并重新开始。 */
function recordAgain(): void {
  if (props.uploading) return
  clearVoicePreview()
  void startRecording()
}

function clearRecordingTimer(): void {
  if (recordingTimer !== null) {
    window.clearInterval(recordingTimer)
    recordingTimer = null
  }
}

function onRecordingKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  cancelRecording()
}

function onPreviewKeydown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  event.preventDefault()
  clearVoicePreview()
}

watch(recordingActive, (active) => {
  if (active) document.addEventListener('keydown', onRecordingKeydown, true)
  else document.removeEventListener('keydown', onRecordingKeydown, true)
})

watch(previewActive, (active) => {
  if (active) document.addEventListener('keydown', onPreviewKeydown, true)
  else document.removeEventListener('keydown', onPreviewKeydown, true)
})

async function startRecording(): Promise<void> {
  if (recording.value || props.uploading || recordingStopping.value || recordingStarting.value) return
  if (!voiceSupported.value) {
    emit('voice-error', '当前环境不支持录音')
    return
  }
  closeMention()
  const session = voiceSession
  // 等待授权/设备启动期间禁止再次进入，避免两次点击各自创建一个录音句柄。
  recordingStarting.value = true
  try {
    const handle = await startVoiceRecording()
    // 等待麦克风授权期间切换了会话/卸载：迟到的句柄直接取消，不要登记到输入区。
    if (session !== voiceSession) {
      handle.cancel()
      return
    }
    recordingStarting.value = false
    recording.value = handle
    recordingStartedAt = Date.now()
    recordingElapsed.value = 0
    clearRecordingTimer()
    recordingTimer = window.setInterval(() => {
      recordingElapsed.value = Math.min(Date.now() - recordingStartedAt, 60_000)
      if (recordingElapsed.value >= 60_000) void finishRecording(true)
    }, 200)
  } catch (error) {
    if (session !== voiceSession) return
    recordingStarting.value = false
    emit('voice-error', mapRecorderError(error))
  }
}

async function finishRecording(autoStop = false): Promise<void> {
  const handle = recording.value
  if (!handle || recordingStopping.value) return
  const session = voiceSession
  recordingStopping.value = true
  clearRecordingTimer()
  try {
    const result = await handle.stop()
    // 停止期间切换了会话/卸载：丢弃结果，不再创建试听。
    if (session !== voiceSession) return
    recording.value = null
    if (result.durationMs < 1_000 || result.blob.size === 0) {
      emit('voice-error', '录音时间太短（至少 1 秒）')
      return
    }
    // C2b：停止后先进入试听，发送由用户确认；达到 60 秒上限时同样只进入试听。
    clearVoicePreview()
    voicePreview.value = {
      blob: result.blob,
      durationMs: Math.min(result.durationMs, 60_000),
      url: URL.createObjectURL(result.blob),
      autoStopped: autoStop || handle.autoStopped,
    }
  } catch {
    if (session !== voiceSession) return
    recording.value = null
    emit('voice-error', '录音结束失败，请重试')
  } finally {
    if (session === voiceSession) {
      recordingStopping.value = false
      recordingElapsed.value = 0
    }
  }
}

function cancelRecording(): void {
  const handle = recording.value
  if (!handle) return
  recording.value = null
  clearRecordingTimer()
  recordingElapsed.value = 0
  invalidateVoiceSession()
  handle.cancel()
}

/** 切换会话/卸载时放弃录音与试听：让迟到的启动/停止结果失效，并取消录音句柄。 */
function abandonVoiceInput(): void {
  invalidateVoiceSession()
  const handle = recording.value
  recording.value = null
  clearRecordingTimer()
  recordingElapsed.value = 0
  handle?.cancel()
  clearVoicePreview()
}

/** 依据内容调整 textarea 高度：手机 1 行 / 桌面 2 行起，手机最多 3 行、桌面最多 5 行，超过后改为内部滚动。 */
function resizeInput(): void {
  const el = input.value
  if (!el) return
  // 行高按实际计算值取，避免主题/字号变化后行数上限失配（'normal' 时退回 21px）。
  const lineHeight = Number.parseFloat(window.getComputedStyle(el).lineHeight) || 21
  const minHeight = lineHeight * textareaMinRows()
  const maxHeight = lineHeight * textareaMaxRows()
  el.style.height = 'auto'
  const contentHeight = el.scrollHeight
  el.style.height = `${Math.min(Math.max(contentHeight, minHeight), maxHeight)}px`
  el.style.overflowY = contentHeight > maxHeight ? 'auto' : 'hidden'
}

/** 断点切换、软键盘弹出与旋转都会改变可视高度：重算输入框高度（手机 1 行 / 桌面 2 行）。 */
let resizeFrame = 0

function onViewportResize(): void {
  if (resizeFrame) return
  resizeFrame = window.requestAnimationFrame(() => {
    resizeFrame = 0
    resizeInput()
  })
}

// 输入法组合状态（批次 B3）：候选选词阶段的 Enter 只用于确认候选，不发送消息。
const composing = ref(false)
let compositionEndedAt = 0

function onCompositionStart(): void {
  composing.value = true
}

function onCompositionEnd(): void {
  composing.value = false
  compositionEndedAt = Date.now()
}

/** 供 Chat 页在 Emoji 抽屉选择表情后调用：插入到当前光标处并保持焦点，不发送。 */function insertEmoji(emoji: string): void {
  const el = input.value
  const caret = el?.selectionStart ?? text.value.length
  const result = insertAtCursor(text.value, caret, emoji)
  text.value = result.text
  void nextTick(() => {
    el?.focus()
    el?.setSelectionRange(result.caret, result.caret)
    resizeInput()
  })
}

function focusInput(): void {
  input.value?.focus()
}

defineExpose({ insertEmoji, focusInput })

// F-25：@ 成员选择面板状态（纯前端文本约定：选中后把「@昵称 」写回输入框，不额外发帧）。
const field = ref<HTMLElement | null>(null)
const mentionToken = ref<MentionToken | null>(null)
const mentionActiveIndex = ref(0)
/** 候选面板是否打开（光标处于未完成的 @ 片段内且有候选成员）。 */
const mentionOpen = computed(() => mentionToken.value !== null)
const mentionQuery = computed(() => mentionToken.value?.query ?? '')
const mentionList = computed(() =>
  mentionToken.value ? filterMentionCandidates(props.mentionCandidates, mentionToken.value.query) : [],
)
/** 输入框 aria-activedescendant：把当前高亮项告诉读屏器。 */
const mentionActiveId = computed(() => {
  if (!mentionOpen.value || mentionList.value.length === 0) return undefined
  const index = Math.min(mentionActiveIndex.value, mentionList.value.length - 1)
  const member = mentionList.value[index]
  return member ? mentionOptionId(member.userId) : undefined
})

function mentionOptionId(userId: string): string {
  return `send-box-mention-${userId}`
}

/** 依据当前光标重新计算 @ 片段与候选；无候选/单聊/输入法组合时关闭面板。 */
function updateMentionState(): void {
  const el = input.value
  if (!el || props.uploading || props.mentionCandidates.length === 0 || el.disabled) {
    mentionToken.value = null
    mentionActiveIndex.value = 0
    return
  }
  const token = findMentionToken(text.value, el.selectionStart ?? text.value.length)
  if (!token) {
    mentionToken.value = null
    mentionActiveIndex.value = 0
    return
  }
  mentionToken.value = token
  const list = filterMentionCandidates(props.mentionCandidates, token.query)
  if (mentionActiveIndex.value >= list.length) mentionActiveIndex.value = 0
}

function closeMention(): void {
  mentionToken.value = null
  mentionActiveIndex.value = 0
}

function moveMention(step: number): void {
  const total = mentionList.value.length
  if (total === 0) return
  mentionActiveIndex.value = (mentionActiveIndex.value + step + total) % total
}

/** 选中候选项：替换 @ 片段为「@昵称 」，光标置其后并保持焦点，不发送消息。 */
function selectMention(member: MentionCandidateMember): void {
  const token = mentionToken.value
  if (!token) return
  const el = input.value
  const caret = el?.selectionStart ?? text.value.length
  const result = insertMention(text.value, { ...token, end: caret }, member)
  text.value = result.text
  closeMention()
  void nextTick(() => {
    el?.focus()
    el?.setSelectionRange(result.caret, result.caret)
    resizeInput()
    updateMentionState()
  })
}

function selectActiveMention(): void {
  const member = mentionList.value[mentionActiveIndex.value]
  if (member) selectMention(member)
}

/** 键盘：面板打开时 ↑/↓ 移动、Enter/Tab 选中、Esc 关闭；面板打开时 Enter 不发送消息。 */
function onKeydown(event: KeyboardEvent): void {
  // 输入法组合中（含 Safari/Android 的 keyCode 229）一律不处理 Enter。
  if (event.isComposing || event.keyCode === 229 || composing.value) return

  if (mentionOpen.value) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      moveMention(event.key === 'ArrowDown' ? 1 : -1)
      return
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault()
      selectActiveMention()
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      closeMention()
      return
    }
  }

  if (event.key === 'Enter' && !event.shiftKey) {
    // 部分输入法在 compositionend 后立刻补发 Enter：短窗口内视为确认候选，不发送。
    if (Date.now() - compositionEndedAt < 40) return
    event.preventDefault()
    submit()
    return
  }
  if (event.key === 'Escape' && props.replyTo) {
    emit('cancel-reply')
  }
}

/** 点击输入框外关闭候选面板（点击面板内部由 mousedown.prevent 保持焦点，不关闭）。 */
function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target as Node | null
  if (target && field.value?.contains(target)) return
  closeMention()
}

watch(mentionOpen, (open) => {
  if (open) document.addEventListener('pointerdown', onDocumentPointerDown, true)
  else document.removeEventListener('pointerdown', onDocumentPointerDown, true)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onRecordingKeydown, true)
  document.removeEventListener('keydown', onPreviewKeydown, true)
  window.removeEventListener('resize', onViewportResize)
  window.visualViewport?.removeEventListener('resize', onViewportResize)
  if (resizeFrame) window.cancelAnimationFrame(resizeFrame)
  resizeFrame = 0
  abandonVoiceInput()
})

// 切换会话/成员变化时关闭面板，避免把上一个会话的候选带过去；录音与试听随会话切换失效。
watch(
  () => props.conversationId,
  () => {
    closeMention()
    abandonVoiceInput()
  },
)
watch(
  () => props.mentionCandidates,
  () => {
    if (mentionOpen.value) updateMentionState()
  },
)

// 草稿（F-04）：切换会话时用父组件传入的 initialDraft 重置输入框；输入变化统一回传父组件持久化。
watch(
  () => props.conversationId,
  () => {
    text.value = props.initialDraft ?? ''
    void nextTick(resizeInput)
  },
)

watch(text, (value) => {
  emit('draft-change', value)
})

onMounted(() => {
  // 手机 1 行 / 桌面 2 行由脚本统一设置（rows 属性只是首帧占位）。
  void nextTick(resizeInput)
  window.addEventListener('resize', onViewportResize)
  window.visualViewport?.addEventListener('resize', onViewportResize)
})

function submit(): void {
  if (recording.value) return
  const value = text.value.trim()
  if (!value || value.length > MAX_TEXT_LENGTH) return
  // 移动端点发送时按钮会抢走焦点、软键盘随之收起；记下焦点并在清空后还回输入框。
  const hadFocus = document.activeElement === input.value
  emit('send', value)
  // 清空后由 watch(text) 回传空串，父组件据此删除草稿（发送成功即清）。
  text.value = ''
  void nextTick(() => {
    resizeInput()
    if (hadFocus) input.value?.focus({ preventScroll: true })
  })
}

function pickFile(): void {
  fileInput.value?.click()
}

function onFileChange(event: Event): void {
  const inputEl = event.target as HTMLInputElement
  const files = Array.from(inputEl.files ?? [])
  inputEl.value = ''
  if (files.length > 0) emit('file-selected', files)
}

/**
 * 粘贴上传（F-06）：剪贴板含文件（如 Win+Shift+S 截图）时拦截文件名的默认文本粘贴，
 * 走与附件按钮相同的上传链路；纯文本粘贴保持默认行为。
 */
function onPaste(event: ClipboardEvent): void {
  const files = filesOfClipboard(event.clipboardData)
  if (files.length === 0) return
  event.preventDefault()
  emit('file-selected', files.map((file) => normalizeDroppedFile(file)))
}

/** 输入变化（M3-09）：非空且未超上限时通知父组件发送 typing（父组件负责 3 秒节流）。 */
function onInput(): void {
  resizeInput()
  updateMentionState()
  if (props.uploading) return
  const value = text.value.trim()
  if (value.length === 0 || value.length > MAX_TEXT_LENGTH) return
  emit('typing')
}
</script>

<template>
  <form class="send-box" @submit.prevent="submit">
    <div ref="field" class="send-box__field" :class="{ 'send-box__field--error': Boolean(uploadError) }">
      <!-- C2a：多图预览条；确认前可调整顺序或移除，确认后整批进入上传队列。 -->
      <div v-if="pendingImages.length > 0" class="send-box__pending" role="list" aria-label="待发送图片">
        <div
          v-for="(image, index) in pendingImages"
          :key="image.id"
          class="send-box__pending-item"
          role="listitem"
        >
          <img :src="image.previewUrl" :alt="image.name" class="send-box__pending-thumb" />
          <div class="send-box__pending-tools">
            <button
              class="send-box__pending-tool"
              type="button"
              title="前移"
              aria-label="前移"
              :disabled="index === 0"
              @click="emit('move-pending-image', { id: image.id, step: -1 })"
            >
              <AppIcon name="back" :size="13" />
            </button>
            <button
              class="send-box__pending-tool"
              type="button"
              title="后移"
              aria-label="后移"
              :disabled="index === pendingImages.length - 1"
              @click="emit('move-pending-image', { id: image.id, step: 1 })"
            >
              <AppIcon name="back" :size="13" class="send-box__pending-arrow-next" />
            </button>
            <button
              class="send-box__pending-tool"
              type="button"
              title="移除"
              aria-label="移除"
              @click="emit('remove-pending-image', image.id)"
            >
              <AppIcon name="close" :size="13" />
            </button>
          </div>
        </div>
        <div class="send-box__pending-bar">
          <span class="send-box__pending-count">{{ pendingImages.length }} 张图片</span>
          <button class="send-box__pending-cancel" type="button" @click="emit('cancel-pending-images')">
            取消
          </button>
          <button class="send-box__pending-send" type="button" @click="emit('send-pending-images')">发送</button>
        </div>
      </div>
      <!-- F-35：附件上传队列；逐项真实进度，等待可移除、上传中可取消、失败可单项重试。 -->
      <div v-if="uploadItems.length > 0" class="send-box__uploads" role="list" aria-label="附件上传队列">
        <div
          v-for="item in uploadItems"
          :key="item.id"
          class="send-box__upload"
          :class="`send-box__upload--${item.status}`"
          role="listitem"
        >
          <div class="send-box__upload-main">
            <span class="send-box__upload-name" :title="item.fileName">{{ item.fileName }}</span>
            <span class="send-box__upload-meta">
              {{ formatFileSize(item.size) }} · {{ uploadStatusText(item) }}
            </span>
          </div>
          <div
            v-if="item.status === 'uploading'"
            class="send-box__upload-track"
            role="progressbar"
            :aria-valuemin="0"
            :aria-valuemax="100"
            :aria-valuenow="item.progress"
            :aria-label="`${item.fileName} 上传进度`"
          >
            <span class="send-box__upload-bar" :style="{ width: `${item.progress}%` }" />
          </div>
          <div class="send-box__upload-actions">
            <button
              v-if="item.status === 'pending'"
              class="send-box__upload-action ec-state-retry"
              type="button"
              @click="emit('dismiss-upload', item.id)"
            >
              移除
            </button>
            <button
              v-else-if="item.status === 'uploading'"
              class="send-box__upload-action ec-state-retry"
              type="button"
              @click="emit('cancel-upload', item.id)"
            >
              取消
            </button>
            <template v-else-if="item.status === 'failed'">
              <button
                class="send-box__upload-action send-box__upload-action--retry ec-state-retry"
                type="button"
                @click="emit('retry-upload', item.id)"
              >
                重试
              </button>
              <button
                class="send-box__upload-action ec-state-retry"
                type="button"
                @click="emit('dismiss-upload', item.id)"
              >
                移除
              </button>
            </template>
            <button
              v-else-if="item.status === 'cancelled'"
              class="send-box__upload-action ec-state-retry"
              type="button"
              @click="emit('dismiss-upload', item.id)"
            >
              移除
            </button>
          </div>
          <p v-if="item.status === 'failed' && item.error" class="send-box__upload-error">
            {{ item.error }}
          </p>
        </div>
      </div>
      <div v-if="replyTo" class="send-box__reply">
        <span class="send-box__reply-text">{{ replyCardText(replyTo) }}</span>
        <button
          class="send-box__reply-cancel"
          type="button"
          title="取消回复"
          aria-label="取消回复"
          @click="emit('cancel-reply')"
        >
          <AppIcon name="close" :size="14" />
        </button>
      </div>
      <!-- F-25：@ 成员候选面板，绝对定位在输入卡上方；↑/↓ 移动、Enter/Tab 选中、Esc 关闭。 -->
      <div
        v-if="mentionOpen"
        class="send-box__mentions"
        role="listbox"
        aria-label="选择要提及的成员"
        :aria-activedescendant="mentionActiveId"
      >
        <button
          v-for="(member, index) in mentionList"
          :id="mentionOptionId(member.userId)"
          :key="member.userId"
          type="button"
          role="option"
          class="send-box__mention"
          :class="{ 'send-box__mention--active': index === mentionActiveIndex }"
          :aria-selected="index === mentionActiveIndex"
          @mousedown.prevent
          @click="selectMention(member)"
        >
          <span class="send-box__mention-name">{{ member.displayName }}</span>
          <span class="send-box__mention-role">{{ member.role === 'owner' ? '群主' : '成员' }}</span>
        </button>
        <p v-if="mentionList.length === 0" class="send-box__mention-empty">
          {{ mentionQuery ? `没有匹配「${mentionQuery}」的成员` : '没有可提及的成员' }}
        </p>
      </div>
      <!-- F-28：录音中把输入区切换为录音条（计时/取消/发送），Esc 取消。 -->
      <div v-if="recordingActive" class="send-box__recording" role="status" aria-live="polite">
        <span class="send-box__recording-dot" aria-hidden="true" />
        <span class="send-box__recording-time">{{ formatDuration(recordingElapsed) }}</span>
        <span class="send-box__recording-hint">录音中，Esc 取消</span>
        <span class="send-box__spacer" />
        <button
          class="send-box__icon"
          type="button"
          title="取消录音"
          aria-label="取消录音"
          :disabled="recordingStopping"
          @click="cancelRecording"
        >
          <AppIcon name="close" :size="18" />
        </button>
        <button
          class="send-box__send"
          type="button"
          :disabled="recordingStopping"
          @click="finishRecording(false)"
        >
          发送
        </button>
      </div>
      <!-- C2b：录音结束后先试听，确认后才发送；Esc 取消。 -->
      <div v-else-if="voicePreview" class="send-box__voice-preview" role="status" aria-live="polite">
        <button
          class="send-box__icon"
          type="button"
          :title="previewPlaying ? '暂停试听' : '播放试听'"
          :aria-label="previewPlaying ? '暂停试听' : '播放试听'"
          @click="togglePreviewPlayback"
        >
          <AppIcon :name="previewPlaying ? 'pause' : 'play'" :size="18" />
        </button>
        <span class="send-box__recording-time">{{ formatDuration(voicePreview.durationMs) }}</span>
        <span class="send-box__recording-hint">
          {{ voicePreview.autoStopped ? '已达 60 秒上限' : '试听确认后发送' }}
        </span>
        <span class="send-box__spacer" />
        <button class="send-box__text-btn" type="button" :disabled="uploading" @click="recordAgain">重录</button>
        <button
          class="send-box__icon"
          type="button"
          title="取消语音"
          aria-label="取消语音"
          :disabled="uploading"
          @click="clearVoicePreview"
        >
          <AppIcon name="close" :size="18" />
        </button>
        <button class="send-box__send" type="button" :disabled="uploading" @click="sendVoicePreview">
          发送
        </button>
      </div>
      <template v-else>
      <textarea
        ref="input"
        v-model="text"
        class="send-box__input"
        rows="1"
        :maxlength="MAX_TEXT_LENGTH"
        :disabled="uploading"
        placeholder="输入消息"
        aria-label="消息输入框"
        :aria-activedescendant="mentionActiveId"
        @input="onInput"
        @keydown="onKeydown"
        @compositionstart="onCompositionStart"
        @compositionend="onCompositionEnd"
        @keyup="updateMentionState"
        @click="updateMentionState"
        @focus="updateMentionState"
        @paste="onPaste"
      />
      <!-- 工具栏与正文同处一个输入框：图标放在输入框下侧，分隔线用浅色避免抢视觉。 -->
      <div class="send-box__toolbar">
        <button
          class="send-box__icon"
          type="button"
          title="发送图片或文件"
          aria-label="发送图片或文件"
          :disabled="uploading"
          @click="pickFile"
        >
          <AppIcon name="paperclip" :size="18" />
        </button>
        <input
          ref="fileInput"
          class="send-box__file"
          type="file"
          :accept="accept"
          multiple
          :disabled="uploading"
          @change="onFileChange"
        />
        <button
          class="send-box__icon"
          type="button"
          title="插入表情"
          aria-label="插入表情"
          aria-haspopup="dialog"
          :aria-expanded="emojiOpen"
          :disabled="uploading"
          data-emoji-trigger
          @click="emit('pick-emoji')"
        >
          <AppIcon name="emoji" :size="18" />
        </button>
        <button
          v-if="voiceSupported"
          class="send-box__icon send-box__icon--mic"
          type="button"
          title="录制语音消息"
          aria-label="录制语音消息"
          :disabled="uploading || recordingStarting || recordingStopping"
          @click="startRecording"
        >
          <AppIcon name="mic" :size="18" />
        </button>
        <span v-if="uploading" class="send-box__status">上传中…</span>
        <span v-else-if="uploadError" class="send-box__status send-box__status--error">
          {{ uploadError }}
        </span>
        <span class="send-box__spacer" />
        <span
          v-show="length > 0"
          class="send-box__counter"
          :class="{ 'send-box__counter--limit': atLimit }"
        >
          {{ length }}/{{ MAX_TEXT_LENGTH }}
        </span>
        <button
          class="send-box__send send-box__send--icon"
          type="submit"
          aria-label="发送消息"
          :disabled="uploading || !text.trim()"
          @pointerdown.prevent
        >
          <AppIcon name="send" :size="18" />
        </button>
      </div>
      </template>
    </div>
  </form>
</template>

<style scoped>
.send-box {
  display: block;
  flex-shrink: 0;
  /* 去掉输入条外部白底与顶部分割线：聊天区渐变背景直接透出，只保留输入框自身边框。 */
  /* UI-D P2-B：收紧外部留白，让输入条更贴近参考图的紧凑形态。 */
  padding: 6px var(--ec-space-4) var(--ec-space-3);
  background: transparent;
}

.send-box__icon {
  display: grid;
  flex: none;
  width: 32px;
  height: 32px;
  place-items: center;
  border: none;
  border-radius: var(--ec-radius-sm);
  background: transparent;
  color: var(--ec-text-secondary);
  cursor: pointer;
  transition:
    background var(--ec-transition-fast) var(--ec-ease),
    color var(--ec-transition-fast) var(--ec-ease);
}

/* 悬停效果仅在鼠标精确指针设备生效，触屏不产生粘滞 hover。 */
@media (hover: hover) and (pointer: fine) {
.send-box__icon:hover:not(:disabled) {
  background: var(--ec-brand-050);
  color: var(--ec-brand-600);
}
}

.send-box__icon:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* 隐藏原生文件选择框，仅通过附件按钮触发 */
.send-box__file {
  display: none;
}

.send-box__field {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  /* UI-D P2-B：紧凑输入条（工具按钮与输入框同卡），去掉过大留白。 */
  padding: 8px 10px 6px 14px;
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-composer);
  background: var(--ec-surface);
  box-shadow: var(--ec-composer-shadow);
  transition:
    border-color var(--ec-transition-fast) var(--ec-ease),
    box-shadow var(--ec-transition-fast) var(--ec-ease);
}

.send-box__field:focus-within {
  border-color: var(--ec-brand-500);
  box-shadow:
    var(--ec-composer-shadow),
    var(--ec-focus-shadow);
}

.send-box__field--error {
  border-color: var(--ec-danger);
}

/* F-25：@ 成员候选面板（绝对定位在输入卡上方，不推动聊天内容）。 */
.send-box__mentions {
  position: absolute;
  right: 0;
  bottom: calc(100% + var(--ec-space-2));
  left: 0;
  z-index: 30;
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 240px;
  padding: var(--ec-space-1);
  overflow-y: auto;
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-panel);
  background: var(--ec-surface);
  box-shadow: var(--ec-shadow-lg);
}

.send-box__mention {
  display: flex;
  gap: var(--ec-space-2);
  align-items: center;
  justify-content: space-between;
  padding: var(--ec-space-2) var(--ec-space-3);
  border: none;
  border-radius: var(--ec-radius-sm);
  background: transparent;
  color: var(--ec-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.send-box__mention--active {
  background: var(--ec-brand-050);
  color: var(--ec-brand-600);
}

@media (hover: hover) and (pointer: fine) {
  .send-box__mention:hover {
    background: var(--ec-brand-050);
    color: var(--ec-brand-600);
  }
}

.send-box__mention-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-box__mention-role {
  flex: none;
  color: var(--ec-text-tertiary);
  font-size: var(--ec-font-size-small);
}

.send-box__mention-empty {
  margin: 0;
  padding: var(--ec-space-3);
  color: var(--ec-text-tertiary);
  font-size: var(--ec-font-size-small);
  text-align: center;
}

/* F-09：回复引用条（输入框左上角），点击 × 或按 Esc 取消。 */
.send-box__reply {
  display: flex;
  gap: var(--ec-space-2);
  align-items: center;
  margin-bottom: var(--ec-space-1);
  padding: 5px 10px;
  border-left: 3px solid var(--ec-brand-500);
  border-radius: var(--ec-radius-sm);
  background: var(--ec-brand-050);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
}

.send-box__reply-text {
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-box__reply-cancel {
  display: grid;
  flex: none;
  width: 20px;
  height: 20px;
  place-items: center;
  padding: 0;
  border: none;
  border-radius: var(--ec-radius-full);
  background: transparent;
  color: var(--ec-text-secondary);
  cursor: pointer;
}

@media (hover: hover) and (pointer: fine) {
.send-box__reply-cancel:hover {
  background: var(--ec-surface-hover);
  color: var(--ec-text-primary);
}
}

.send-box__input {
  width: 100%;
  /* 桌面 2 行起、最多 5 行（批次 B3），超过 5 行由 resizeInput 切为内部滚动；
     手机起始 1 行见下方 ≤800 覆盖。行高变化时像素上下限跟着变，避免与脚本行数失配。 */
  min-height: calc(var(--ec-line-height-body, 1.5) * 1em * 2);
  max-height: calc(var(--ec-line-height-body, 1.5) * 1em * 5);
  padding: 0;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: var(--ec-text-primary);
  font: inherit;
  line-height: var(--ec-line-height-body, 1.5);
  overflow-y: hidden;
}

.send-box__input::placeholder {
  color: var(--ec-text-tertiary);
}

.send-box__input:disabled {
  cursor: not-allowed;
}

.send-box__toolbar {
  display: flex;
  gap: 2px;
  /* 与正文同处一个输入框、无分隔线；固定最小高度避免首字输入抖动。 */
  min-height: 32px;
  align-items: center;
  padding-top: 2px;
  line-height: 16px;
}

.send-box__spacer {
  flex: 1 1 auto;
}

.send-box__counter {
  margin-left: auto;
  color: var(--ec-text-tertiary);
  font-size: var(--ec-font-size-small);
}

.send-box__counter--limit {
  color: var(--ec-danger);
}

.send-box__status {
  overflow: hidden;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.send-box__status--error {
  color: var(--ec-danger);
}

.send-box__send {
  flex: none;
  height: 34px;
  margin-left: var(--ec-space-1);
  padding: 0 var(--ec-space-5);
  border: none;
  border-radius: var(--ec-radius-full);
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
  font-size: var(--ec-font-size-small);
  font-weight: var(--ec-font-weight-semibold);
  cursor: pointer;
  transition:
    background var(--ec-transition-fast) var(--ec-ease),
    transform var(--ec-transition-fast) var(--ec-ease-in-out);
}

/* 悬停效果仅在鼠标精确指针设备生效，触屏不产生粘滞 hover。 */
@media (hover: hover) and (pointer: fine) {
.send-box__send:hover:not(:disabled) {
  background: var(--ec-brand-700);
}
}

.send-box__send:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

/* UI-D P2-B：主色方形发送按钮（参考图）；录音条的「发送」文字按钮保持原样。 */
.send-box__send--icon {
  display: grid;
  width: 34px;
  padding: 0;
  place-items: center;
  border-radius: var(--ec-radius-sm);
}

/* UI-05 移动端输入条：大圆角输入卡（工具按钮与输入框同卡），发送按钮改为圆角胶囊；
   底部补 safe-area，避免被系统手势条遮挡。 */
@media (max-width: 800px) {
  .send-box {
    padding: var(--ec-space-2) var(--ec-space-3)
      calc(var(--ec-space-2) + env(safe-area-inset-bottom));
  }

  .send-box__field {
    gap: 2px;
    padding: var(--ec-space-2) var(--ec-space-3) var(--ec-space-1);
    border-radius: var(--ec-radius-mobile-input);
  }

  .send-box__input {
    /* 批次 B3：手机输入框从 1 行起、最多 3 行（工具栏另占 44px，输入区整体仍可点）。 */
    min-height: calc(var(--ec-line-height-body, 1.5) * 1em);
    max-height: calc(var(--ec-line-height-body, 1.5) * 1em * 3);
  }

  /* F-25：移动端候选面板全宽、限制高度，触屏行高 ≥44px。 */
  .send-box__mentions {
    max-height: 200px;
  }

  .send-box__mention {
    min-height: var(--ec-touch-target);
  }

  .send-box__toolbar {
    gap: var(--ec-space-1);
    min-height: var(--ec-touch-target);
    padding-top: 0;
  }

  /* UI-04 批次4：触屏点按目标 ≥44×44（桌面保持紧凑）。 */
  .send-box__icon {
    width: var(--ec-touch-target);
    height: var(--ec-touch-target);
  }

  .send-box__send:not(.send-box__send--icon) {
    height: var(--ec-size-mobile-send);
    padding: 0 var(--ec-space-4);
    border-radius: var(--ec-radius-full);
    font-size: var(--ec-font-size-secondary);
  }

  /* 发送按钮是纯图标：不要套用上面的横向内边距，否则 34px 宽减掉左右 16px 会把图标压扁。 */
  .send-box__send--icon {
    width: var(--ec-size-mobile-send);
    height: var(--ec-size-mobile-send);
    padding: 0;
    border-radius: var(--ec-radius-full);
  }

  /* F-28：移动端录音条与输入区同高，方便单手触达。 */
  .send-box__recording {
    min-height: var(--ec-touch-target);
  }
}

/* F-28：录音条（替代输入区的临时状态）。 */
.send-box__recording {
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  min-height: 64px;
  padding: 0 var(--ec-space-2);
}

.send-box__recording-dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--ec-danger);
  animation: send-box-recording-blink 1.2s ease-in-out infinite;
}

.send-box__recording-time {
  flex: none;
  font-size: var(--ec-font-size-body);
  font-weight: 600;
  color: var(--ec-text-primary);
  font-variant-numeric: tabular-nums;
}

.send-box__recording-hint {
  min-width: 0;
  overflow: hidden;
  font-size: var(--ec-font-size-small);
  color: var(--ec-text-tertiary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* C2b：录音试听条与录音条同高，播放/重录/取消/发送一行排布。 */
.send-box__voice-preview {
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  min-height: 64px;
  padding: 0 var(--ec-space-2);
}

/* 纯文字次级操作（重录）：与图标按钮同一触达高度，但不抢发送按钮。 */
.send-box__text-btn {
  flex: none;
  padding: 0 var(--ec-space-1);
  border: none;
  border-radius: var(--ec-radius-sm);
  background: transparent;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
  cursor: pointer;
}

.send-box__text-btn:hover {
  color: var(--ec-text-primary);
}

.send-box__text-btn:disabled {
  cursor: not-allowed;
  opacity: 0.6;
}

@keyframes send-box-recording-blink {
  0%,
  100% {
    opacity: 1;
  }
  50% {
    opacity: 0.3;
  }
}

@media (prefers-reduced-motion: reduce) {
  .send-box__recording-dot {
    animation: none;
  }
}

/* C2a：多图预览条（确认前调整顺序/移除）。缩略图固定 56px，跨断点不跳。 */
.send-box__pending {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ec-space-2);
  align-items: center;
  margin-bottom: var(--ec-space-2);
  padding-bottom: var(--ec-space-2);
  border-bottom: 1px solid var(--ec-border);
}

.send-box__pending-item {
  position: relative;
  flex: none;
  width: 64px;
  height: 64px;
}

.send-box__pending-thumb {
  display: block;
  width: 64px;
  height: 64px;
  border-radius: var(--ec-radius-sm);
  object-fit: cover;
  background: var(--ec-bg-canvas);
}

.send-box__pending-tools {
  position: absolute;
  right: 2px;
  bottom: 2px;
  display: flex;
  gap: 2px;
}

.send-box__pending-tool {
  display: grid;
  width: 18px;
  height: 18px;
  padding: 0;
  place-items: center;
  border: none;
  border-radius: var(--ec-radius-sm);
  background: color-mix(in srgb, var(--ec-surface) 82%, transparent);
  color: var(--ec-text-secondary);
  cursor: pointer;
}

.send-box__pending-tool:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.send-box__pending-arrow-next {
  transform: scaleX(-1);
}

.send-box__pending-bar {
  display: flex;
  gap: var(--ec-space-2);
  align-items: center;
  margin-left: auto;
}

.send-box__pending-count {
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
}

.send-box__pending-cancel,
.send-box__pending-send {
  padding: 4px 12px;
  border-radius: var(--ec-radius-input);
  font-size: var(--ec-font-size-small);
  cursor: pointer;
}

.send-box__pending-cancel {
  border: 1px solid var(--ec-border);
  background: transparent;
  color: var(--ec-text-secondary);
}

.send-box__pending-send {
  border: 1px solid transparent;
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
}

.send-box__pending-cancel:focus-visible,
.send-box__pending-send:focus-visible,
.send-box__pending-tool:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: var(--ec-focus-offset);
}

/* F-35：附件上传队列（逐项状态 + 真实进度条）。 */
.send-box__uploads {
  display: flex;
  flex-direction: column;
  gap: var(--ec-space-2);
  max-height: 40vh;
  margin-bottom: var(--ec-space-2);
  overflow-y: auto;
}

.send-box__upload {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--ec-space-2) var(--ec-space-3);
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-input);
  background: var(--ec-surface-hover);
}

.send-box__upload--sent {
  opacity: 0.7;
}

.send-box__upload-main {
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  min-width: 0;
}

.send-box__upload-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--ec-font-size-small);
  color: var(--ec-text-primary);
}

.send-box__upload-meta {
  flex: none;
  font-size: var(--ec-font-size-small);
  color: var(--ec-text-secondary);
}

.send-box__upload-track {
  position: relative;
  height: 4px;
  border-radius: 999px;
  background: var(--ec-border);
  overflow: hidden;
}

.send-box__upload-bar {
  display: block;
  height: 100%;
  border-radius: inherit;
  background: var(--ec-brand-600);
  transition: width 120ms ease;
}

.send-box__upload-actions {
  display: flex;
  gap: var(--ec-space-1);
  justify-content: flex-end;
}

/* U-09：尺寸、圆角、hover 与焦点环统一由 .ec-state-retry 提供。 */
.send-box__upload-action {
  color: var(--ec-text-secondary);
}

.send-box__upload-action:hover {
  color: var(--ec-text-primary);
}

.send-box__upload-action--retry {
  color: var(--ec-brand-600);
  font-weight: 600;
}

.send-box__upload-error {
  margin: 0;
  font-size: var(--ec-font-size-small);
  color: var(--ec-danger);
}
</style>
