<script setup lang="ts">
import { computed, onBeforeUnmount } from 'vue'
import type { Message, ReactionSummary, VoiceContent } from '../types/frames'
import type { PendingMessage, PendingStatus } from '../stores/messages'
import { callRecordKind, systemMessageText } from '../core/groupChat'
import { hasSelfMention, splitRichText } from '../core/mentions'
import { isNativeShell, openExternalUrl } from '../core/externalLink'
import { reactionGlyph, reactionLabel } from '../core/reactions'
import { replyCardText } from '../core/replyPreview'
import Avatar from './Avatar.vue'
import AppIcon from './AppIcon.vue'
import MessageAttachment from './MessageAttachment.vue'
import VoiceMessagePlayer from './VoiceMessagePlayer.vue'

// 消息气泡（纯展示，UI-02 批次2 按 D-05 调整）：自己蓝底白字、对方白底描边；时间与状态移到气泡下方；
// 群聊他人消息左侧 32px 字母头像 + 昵称。文本只用插值渲染（自动转义），禁止 v-html（protocol.md §4.3）。
// pending 消息显示「发送中/失败重发」；system 消息居中灰字，不带气泡。
// F-09/F-18：桌面右键 / 移动端长按打开消息操作菜单（回复/撤回/编辑）；气泡内展示引用摘要，点击引用条定位。
// F-18：已撤回消息只显示灰色占位文案，不渲染内容/附件；编辑过的消息在时间旁标「已编辑」。
const props = withDefaults(
  defineProps<{
    message: Message | PendingMessage
    self?: boolean
    status?: PendingStatus
  /** 手动重发进行中：徽标原地保持可见，避免「消失又出现」的闪烁。 */
  retrying?: boolean
    /** 单聊已读回执（M3-09）：仅自己发出的最新一条展示；群聊不展示。 */
    receipt?: 'read' | 'unread'
    /** Android 单聊用单勾表示未读、双勾表示已读，其他端保留文字。 */
    receiptIcon?: boolean
    redialEnabled?: boolean
    /** 群聊中展示发送者头像与昵称（非自己消息）。 */
    showSender?: boolean
    senderName?: string
    /** 发送者头像 files.id（F-23）；缺省时回退首字母头像。 */
    senderAvatarFileId?: string
    /** Android 会话页：两侧消息都展示头像（自己的消息用 selfDisplayName / selfAvatarFileId）。 */
    showAvatar?: boolean
    /** 自己的头像 files.id（仅 showAvatar 时用于自己的消息）。 */
    selfAvatarFileId?: string
    /** 是否群聊（F-18：撤回占位文案区分「对方」/「{昵称}」）。 */
    isGroup?: boolean
    /** F-09：被引用消息发送者昵称（群聊展示「昵称：摘要」；单聊可留空）。 */
    replySenderName?: string
    /** F-25：会话成员昵称（用于把文本中的「@昵称」识别为提及并高亮）。 */
    mentionNames?: readonly string[]
    /** F-25：当前用户昵称（用于「提到你」标记；空串不标记）。 */
    selfDisplayName?: string
    /** F-40：多选模式下行可点选（点击整行切换选中，气泡内交互暂时禁用）。 */
    selectable?: boolean
    /** F-40：当前是否已选中。 */
    selected?: boolean
    /** UI-D P2-B：断线期间 pending 消息展示「消息待发送」而非「发送中」。 */
    offline?: boolean
    /** C3：服务端权威的回应摘要（含本人选择）；空数组表示没有回应。 */
    reactions?: readonly ReactionSummary[]
  }>(),
  {
    self: false,
    showSender: false,
    senderName: '',
    senderAvatarFileId: undefined,
    showAvatar: false,
    selfAvatarFileId: undefined,
    receiptIcon: false,
    replySenderName: '',
    isGroup: false,
    mentionNames: () => [],
    selfDisplayName: '',
    selectable: false,
    selected: false,
    offline: false,
    reactions: () => [],
  },
)

const emit = defineEmits<{
  redial: [kind: 'audio' | 'video']
  retry: []
  /** 图片加载完成（父级在用户停留底部时重新滚到底）。 */
  imageLoaded: []
  /** F-08：请求打开图片预览（由会话页统一管理多图切换与 blob 加载）。 */
  'preview-image': [messageId: string]
  /** F-18：请求打开消息操作菜单（桌面右键 / 移动端长按 500ms），position 为视口坐标。 */
  'open-actions': [messageId: string, position: { x: number; y: number }]
  /** F-09：点击引用条，请求定位到被引用的消息。 */
  'jump-to-message': [messageId: string]
  /** F-40：多选模式下切换该消息的选中状态。 */
  'toggle-select': [messageId: string]
  /** C3：点击回应条切换自己在该消息上的表情（同一表情再次点击即取消）。 */
  'toggle-reaction': [messageId: string, emoji: string]
}>()

/** C3：已撤回的消息不展示回应；其余按服务端摘要渲染。 */
const reactionItems = computed(() =>
  recalled.value ? [] : (props.reactions ?? []).filter((reaction) => reaction.count > 0),
)

/** 回应只针对已落库消息；pending 消息没有 messageId，也不会渲染回应条。 */
const reactionTargetId = computed(() => ('messageId' in props.message ? props.message.messageId : ''))

/** F-28：语音消息内容（{ fileId, durationMs }）；非语音/已撤回时为空。 */
const voiceContent = computed<VoiceContent | null>(() => {
  if (props.message.msgType !== 'voice') return null
  const content = props.message.content
  if (typeof content !== 'object' || content === null) return null
  if (!('durationMs' in content) || !('fileId' in content)) return null
  return content as VoiceContent
})

const contentText = computed(() => {
  const content = props.message.content
  if (typeof content === 'string') return content
  if ('name' in content) return content.name
  if ('durationMs' in content) return '[语音]'
  return content.text ?? '[系统消息]'
})

/**
 * 文本消息富文本分段（F-07 链接 + F-25 提及；仅字符串内容参与，附件名与 system 消息不参与）。
 * 链接与提及均以文本节点渲染，禁止 v-html（protocol.md §4.3）。
 */
const richSegments = computed(() =>
  typeof props.message.content === 'string'
    ? splitRichText(props.message.content, props.mentionNames, props.selfDisplayName)
    : [],
)

/** F-25：当前消息是否提到了自己（仅文本消息，用于气泡角标「提到你」）。 */
const selfMentioned = computed(
  () =>
    props.selfDisplayName !== '' &&
    typeof props.message.content === 'string' &&
    hasSelfMention(props.message.content, props.selfDisplayName),
)

/** system 消息：居中灰字、无气泡/头像，不参与附件/时间/状态渲染。 */
const isSystem = computed(() => props.message.msgType === 'system')

const systemText = computed(() => systemMessageText(props.message.content))

/** F-18：已撤回（deletedAt 非空）只渲染占位文案。 */
const recalled = computed(
  () => 'deletedAt' in props.message && typeof props.message.deletedAt === 'number',
)

const recalledText = computed(() => {
  if (!recalled.value) return ''
  if (props.self) return '你撤回了一条消息'
  if (props.showSender && props.senderName) return `${props.senderName} 撤回了一条消息`
  return '对方撤回了一条消息'
})

/** F-18：编辑过的消息在时间旁标「已编辑」。 */
const edited = computed(
  () => 'editedAt' in props.message && typeof props.message.editedAt === 'number',
)
const recordKind = computed(() =>
  props.redialEnabled && !edited.value && !props.selectable ? callRecordKind(props.message) : undefined,
)

/** 仅 image/file 且 content 为 FileContent 时用附件组件渲染；异常数据回退文本。 */
const showAttachment = computed(() => {
  if (props.message.msgType !== 'image' && props.message.msgType !== 'file') return false
  const content = props.message.content
  return typeof content === 'object' && content !== null && 'fileId' in content
})

/**
 * 图片 / 文件 / 语音直接贴在消息行里，不套气泡：去掉底色、描边与内边距。
 * 撤回态仍用气泡承载「已撤回」文案，避免媒体消失后没有落点。
 */
const plainBubble = computed(
  () => !recalled.value && (showAttachment.value || voiceContent.value !== null),
)

/** pending 消息没有 messageId，用 clientMsgId 兜底，作为预览条目的稳定键。 */
function messageKeyOf(message: Message | PendingMessage): string {
  return 'messageId' in message ? message.messageId : message.clientMsgId
}

/** F-08 批次3：预览状态提升到 Chat.vue，气泡只上报「需要预览哪条消息」；blob URL 由会话页加载/缓存。 */
function onPreview(): void {
  // F-18：已撤回的图片不再提供预览。
  if (recalled.value) return
  emit('preview-image', messageKeyOf(props.message))
}

/**
 * F-07：外部链接点击。Web/Electron 不拦截，保留 <a target="_blank"> 的默认行为
 * （桌面壳由 setWindowOpenHandler 交给系统浏览器）；Android 壳内 WebView 不支持新窗口，
 * 改为调 @capacitor/browser 用系统浏览器打开，避免「点了没反应」。
 */
function onLinkClick(href: string, event: MouseEvent): void {
  if (!isNativeShell()) return
  event.preventDefault()
  void openExternalUrl(href)
}

/** F-09：引用摘要（已落库消息取服务端 reply；pending 用本地 replyPreview，不可跳转）。 */
const replyInfo = computed<{ messageId: string; text: string } | null>(() => {
  if ('messageId' in props.message) {
    const reply = props.message.reply
    if (!reply) return null
    return {
      messageId: reply.messageId,
      text: replyCardText(reply, props.replySenderName || undefined),
    }
  }
  const preview = props.message.replyPreview
  return preview ? { messageId: '', text: replyCardText(preview) } : null
})

/** 可回复的消息 ID：pending 尚未落库（无 messageId），不提供回复入口。 */
function repliableMessageId(): string {
  return 'messageId' in props.message ? props.message.messageId : ''
}

const LONG_PRESS_MS = 500
let longPressTimer: number | null = null

function clearLongPress(): void {
  if (longPressTimer !== null) {
    window.clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

/** F-18：打开操作菜单（回复/撤回/编辑由父级按窗口与身份过滤）。 */
function openActions(position: { x: number; y: number }): void {
  const messageId = repliableMessageId()
  if (!messageId || recalled.value) return
  emit('open-actions', messageId, position)
}

/** 桌面：右键气泡打开操作菜单（system 消息不提供）。 */
function onContextMenu(event: MouseEvent): void {
  if (props.selectable) return
  if (isSystem.value || !repliableMessageId()) return
  event.preventDefault()
  openActions({ x: event.clientX, y: event.clientY })
}

/** F-40：多选模式下点击整行切换选中；非多选模式保持原有气泡内交互。 */
function onRowClick(): void {
  if (!props.selectable) return
  const messageId = repliableMessageId()
  if (!messageId) return
  emit('toggle-select', messageId)
}

/** 移动端：长按 500ms 打开操作菜单；滚动/抬起/取消时清除计时器。 */
function onPointerDown(event: PointerEvent): void {
  if (props.selectable) return
  // 鼠标不参与长按：桌面端只由右键（contextmenu）打开菜单，按住左键 500ms 不再弹出。
  // 手指与触控笔保留长按（手机没有右键，禁用后就没有入口了）。
  if (event.pointerType === 'mouse') return
  if (event.button !== 0 || isSystem.value || !repliableMessageId()) return
  // F-28-06：语音播放器内的按下（播放键、进度条拖拽）不触发长按菜单，
  // 否则长按拖拽进度条会弹出「回复/收藏」。
  if (event.target instanceof Element && event.target.closest('.voice-player')) return
  clearLongPress()
  const target = event.currentTarget instanceof HTMLElement ? event.currentTarget : null
  longPressTimer = window.setTimeout(() => {
    longPressTimer = null
    const rect = target?.getBoundingClientRect()
    openActions(rect ? { x: rect.left + rect.width / 2, y: rect.top } : { x: 0, y: 0 })
  }, LONG_PRESS_MS)
}

function onPointerEnd(): void {
  clearLongPress()
}

onBeforeUnmount(clearLongPress)

const timeText = computed(() =>
  new Date(props.message.createdAt).toLocaleTimeString('zh-CN', {
    hour: '2-digit',
    minute: '2-digit',
  }),
)
</script>

<template>
  <div v-if="isSystem" class="message-system">
    <span class="message-system__text">{{ systemText }}</span>
  </div>
  <div
    v-else
    class="message-row"
    :class="{
      'message-row--self': self,
      'message-row--sender': showSender,
      'message-row--selectable': selectable,
      'message-row--selected': selected,
    }"
    :role="selectable ? 'checkbox' : undefined"
    :aria-checked="selectable ? selected : undefined"
    :tabindex="selectable ? 0 : undefined"
    @click="onRowClick"
    @keydown.space.prevent="onRowClick"
  >
    <span v-if="selectable" class="message-row__check" :class="{ 'message-row__check--on': selected }" aria-hidden="true">
      <AppIcon v-if="selected" name="check" :size="12" />
    </span>
    <Avatar
      v-if="showSender || showAvatar"
      class="message-row__avatar"
      :display-name="self ? selfDisplayName || '我' : senderName || '?'"
      :avatar-file-id="self ? selfAvatarFileId : senderAvatarFileId"
      :size="showAvatar ? 40 : 32"
    />
    <div class="message-row__body">
      <span v-if="showSender && senderName" class="message-row__sender">{{ senderName }}</span>
      <div
        class="message-bubble"
        :class="{
          'message-bubble--self': self,
          'message-bubble--sending': status === 'sending' && !retrying,
          'message-bubble--recalled': recalled,
          'message-bubble--plain': plainBubble,
        }"
        @contextmenu="onContextMenu"
        @pointerdown="onPointerDown"
        @pointerup="onPointerEnd"
        @pointerleave="onPointerEnd"
        @pointercancel="onPointerEnd"
      >
        <div v-if="replyInfo && !recalled" class="message-bubble__reply">
          <button
            v-if="replyInfo.messageId"
            class="message-bubble__reply-button"
            type="button"
            @click="emit('jump-to-message', replyInfo.messageId)"
          >
            {{ replyInfo.text }}
          </button>
          <span v-else class="message-bubble__reply-text">{{ replyInfo.text }}</span>
        </div>
        <p v-if="recalled" class="message-bubble__recalled">{{ recalledText }}</p>
        <MessageAttachment
          v-else-if="showAttachment"
          :message="message"
          @preview="onPreview"
          @loaded="emit('imageLoaded')"
        />
        <VoiceMessagePlayer
          v-else-if="voiceContent"
          :file-id="voiceContent.fileId"
          :duration-ms="voiceContent.durationMs"
        />
        <button
          v-else-if="recordKind"
          type="button"
          class="message-bubble__call"
          :class="{ 'message-bubble__call--missed': !self && /未接听|未接通|已取消/.test(contentText) }"
          :aria-label="(self ? '呼出，' : '呼入，') + contentText + '，重新拨打'"
          @click="emit('redial', recordKind)"
        >
          <AppIcon :name="recordKind === 'audio' ? 'phone' : 'video'" :size="18" />
          <span>{{ contentText.replace(/^[^·]+ · /, '') }}</span>
        </button>
        <p v-else class="message-bubble__text">
          <template v-if="richSegments.length > 0">
            <template v-for="(segment, index) in richSegments" :key="index">
              <a
                v-if="segment.kind === 'link'"
                class="message-bubble__link"
                :href="segment.href"
                target="_blank"
                rel="noopener noreferrer"
                @click="onLinkClick(segment.href, $event)"
                >{{ segment.value }}</a
              >
              <span
                v-else-if="segment.kind === 'mention'"
                class="message-bubble__mention"
                :class="{ 'message-bubble__mention--self': segment.self }"
                >{{ segment.value }}</span
              >
              <template v-else>{{ segment.value }}</template>
            </template>
          </template>
          <template v-else>{{ contentText }}</template>
        </p>
        <!-- UI-D P2-B：时间与已读回执内嵌气泡右下（参考图 01/09），外部只保留状态反馈。 -->
        <div v-if="!recalled && !plainBubble" class="message-bubble__footer">
          <time class="message-bubble__time">{{ timeText }}</time>
          <span
            v-if="receipt"
            class="message-bubble__receipt"
            :class="[
              `message-bubble__receipt--${receipt}`,
              { 'message-bubble__receipt--icon': receiptIcon },
            ]"
            :role="receiptIcon ? 'img' : undefined"
            :aria-label="receiptIcon ? (receipt === 'read' ? '已读' : '未读') : undefined"
          >
            <AppIcon v-if="receiptIcon" :name="receipt === 'read' ? 'checks' : 'check'" :size="16" />
            <template v-else>{{ receipt === 'read' ? '已读' : '未读' }}</template>
          </span>
        </div>
      </div>
      <!-- C3：回应条（气泡/媒体卡下方、时间元信息上方）；多选模式下让位给整行点选。 -->
      <div v-if="reactionItems.length > 0 && !selectable" class="message-reactions" role="group" aria-label="消息表情回应">
        <button
          v-for="reaction in reactionItems"
          :key="reaction.emoji"
          type="button"
          class="message-reactions__item"
          :class="{ 'message-reactions__item--mine': reaction.mine }"
          :aria-label="`${reactionLabel(reaction.emoji)}，${reaction.count} 人`"
          :aria-pressed="reaction.mine"
          :title="reactionLabel(reaction.emoji)"
          @click.stop="emit('toggle-reaction', reactionTargetId, reaction.emoji)"
        >
          <span class="message-reactions__glyph" aria-hidden="true">{{ reactionGlyph(reaction.emoji) }}</span>
          <span class="message-reactions__count">{{ reaction.count }}</span>
        </button>
      </div>
      <div class="message-row__meta">
        <!-- 媒体消息不套气泡，时间与已读回执改到媒体下方同一行。 -->
        <template v-if="plainBubble">
          <time class="message-row__time">{{ timeText }}</time>
          <span
            v-if="receipt"
            class="message-row__receipt"
            :class="`message-row__receipt--${receipt}`"
            :role="receiptIcon ? 'img' : undefined"
            :aria-label="receiptIcon ? (receipt === 'read' ? '已读' : '未读') : undefined"
          >
            <AppIcon v-if="receiptIcon" :name="receipt === 'read' ? 'checks' : 'check'" :size="16" />
            <template v-else>{{ receipt === 'read' ? '已读' : '未读' }}</template>
          </span>
        </template>
        <span v-if="selfMentioned" class="message-row__mention-badge">提到你</span>
        <span v-if="edited" class="message-row__edited">已编辑</span>
        <span v-if="status === 'sending' && !retrying" class="message-row__pending">
          <span v-if="showAvatar && !offline" role="img" aria-label="发送中"><AppIcon name="clock" :size="16" /></span>
          <template v-else>{{ offline ? '等待网络，恢复后自动发送' : '发送中…' }}</template>
        </span>
      </div>
    </div>
    <!-- 发送失败：气泡外侧图标徽标，点击直接重发（不再在页脚写整句提示）。
         放在 body 之后：自己消息行是 row-reverse，后置节点才会落在气泡左侧。 -->
    <button
      v-if="(status === 'failed' || retrying) && !selectable"
      :class="['message-row__retry', { 'is-retrying': retrying }]"
      :disabled="retrying"
      type="button"
      aria-label="发送失败，点击重新发送"
      title="发送失败，点击重新发送"
      @click.stop="emit('retry')"
    >
      <span class="message-row__retry-dot" aria-hidden="true">!</span>
    </button>
  </div>
</template>

<style scoped>
/* UI-D P2-B：气泡内时间与已读回执；自己气泡用半透明白字，对方用次要文字色。 */
.message-bubble__footer {
  display: flex;
  gap: 6px;
  align-items: center;
  justify-content: flex-end;
  margin-top: 2px;
  font-size: 11px;
  line-height: 1.3;
}

.message-bubble__time,
.message-bubble__receipt {
  color: var(--ec-text-tertiary);
}

.message-bubble__receipt--read {
  font-weight: var(--ec-font-weight-medium);
}

/* 单双勾的可读性不依赖透明度，媒体与文本回执均居中。 */
.message-bubble__receipt--icon,
.message-row__receipt[role="img"] {
  display: inline-flex;
  align-items: center;
}

.message-bubble--self .message-bubble__time,
.message-bubble--self .message-bubble__receipt {
  color: var(--ec-text-on-self-soft);
}

.message-system {
  display: flex;
  justify-content: center;
  padding: 0 var(--ec-space-2);
}

.message-system__text {
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
  text-align: center;
  word-break: break-word;
}

.message-row {
  display: flex;
  gap: var(--ec-space-2);
  align-items: flex-start;
}

/* 自己消息靠右：行方向反转，meta 右对齐。 */
.message-row--self {
  flex-direction: row-reverse;
}

/* F-40 多选：整行可点击，行前圆形勾选框；气泡内交互（预览/播放/引用跳转）暂时禁用，避免误触。 */
.message-row--selectable {
  padding: 2px 4px;
  margin: 0 -4px;
  border-radius: var(--ec-radius-panel);
  cursor: pointer;
}

.message-row--selectable:hover {
  background: var(--ec-surface-hover);
}

.message-row--selectable:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: var(--ec-focus-offset);
}

.message-row--selected,
.message-row--selected:hover {
  background: var(--ec-brand-050);
}

.message-row--selectable .message-bubble,
.message-row--selectable .message-bubble * {
  pointer-events: none;
}

.message-row__check {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  margin-top: 12px;
  color: var(--ec-text-inverse);
  background: var(--ec-surface);
  border: 1.5px solid var(--ec-border);
  border-radius: 50%;
}

.message-row__check--on {
  background: var(--ec-brand-600);
  border-color: var(--ec-brand-600);
}

.message-row__avatar {
  margin-top: 2px;
}

.message-row__body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  /* 气泡宽度：上限 640px / 85%（原 520px / 78%，约 65 个半角字符），长段落每行约 80 字符。 */
  max-width: min(640px, 85%);
  min-width: 0;
}

.message-row--self .message-row__body {
  align-items: flex-end;
}

.message-row__sender {
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
}

/* 「澄蓝」主题：气泡 18px 大圆角 + 单侧 6px 尾角；自己为蓝色渐变白字，对方为白底冷蓝描边。 */
.message-bubble {
  max-width: 100%;
  padding: var(--ec-bubble-padding);
  border: 1px solid var(--ec-bubble-other-border);
  border-radius: var(--ec-radius-bubble) var(--ec-radius-bubble) var(--ec-radius-bubble)
    var(--ec-radius-bubble-tail);
  background: var(--ec-bubble-other);
  color: var(--ec-text-primary);
  box-shadow: var(--ec-shadow-bubble);
}

.message-bubble--self {
  border-color: var(--ec-bubble-self-border);
  border-radius: var(--ec-radius-bubble) var(--ec-radius-bubble) var(--ec-radius-bubble-tail)
    var(--ec-radius-bubble);
  background: var(--ec-bubble-self-bg);
  color: var(--ec-text-inverse);
  box-shadow: var(--ec-shadow-bubble-self);
}

/* 图片/文件/语音：去掉气泡底色、描边、内边距与投影，内容直接贴在消息行里。 */
.message-bubble--plain {
  padding: 0;
  border: none;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
}

/* 自己消息的 plain 气泡不再继承蓝底白字。 */
.message-bubble--plain.message-bubble--self {
  background: transparent;
  color: var(--ec-text-primary);
}

.message-bubble--sending {
  opacity: 0.75;
}

.message-bubble__text {
  margin: 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  word-break: break-word;
}

/* 链接：对方气泡用品牌色，自己蓝底白字气泡继承文字色；下划线补偿 offset 保证可辨识。 */
.message-bubble__link {
  color: var(--ec-brand-600);
  text-decoration: underline;
  text-underline-offset: 2px;
}

.message-bubble--self .message-bubble__link {
  color: inherit;
}

/* F-25 提及：普通 @ 用品牌色轻底；提到自己时用品牌主色加重高亮。 */
.message-bubble__mention {
  padding: 0 2px;
  border-radius: 4px;
  color: var(--ec-brand-600);
  background: var(--ec-brand-050);
}

.message-bubble__mention--self {
  color: var(--ec-text-inverse);
  background: var(--ec-brand-600);
  font-weight: 600;
}

.message-bubble--self .message-bubble__mention {
  color: inherit;
  background: var(--ec-bubble-self-overlay);
}

.message-bubble--self .message-bubble__mention--self {
  color: var(--ec-brand-600);
  background: var(--ec-surface);
}

/* 「提到你」角标：与「已编辑」同处 meta 行，仅文本消息且确实提到自己时出现。 */
.message-row__mention-badge {
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 16px;
  color: var(--ec-brand-600);
  background: var(--ec-brand-050);
}

.message-row__meta {
  display: flex;
  gap: var(--ec-space-2);
  align-items: center;
  justify-content: flex-end;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-small);
}

/* U-02：发送状态 → 已读回执的颜色变化走过渡，不产生布局位移。 */
.message-row__meta,
.message-row__meta * {
  transition: color var(--ec-transition-base) var(--ec-ease);
}

.message-row__time {
  color: var(--ec-text-tertiary);
}

.message-row__receipt--read {
  color: var(--ec-brand-600);
}

/* 发送失败：气泡外侧图标徽标（微信/Telegram 式）。视觉 20px、热区 44px，点击直接重发。 */
.message-row__retry {
  flex: none;
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  align-self: center;
  margin-inline: var(--ec-space-1);
  border: none;
  background: transparent;
  cursor: pointer;
}

.message-row__retry-dot {
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  border-radius: var(--ec-radius-full);
  background: var(--ec-danger);
  color: var(--ec-text-inverse);
  font-size: 13px;
  font-weight: 700;
  line-height: 1;
}

.message-row__retry:hover .message-row__retry-dot {
  filter: brightness(0.92);
}

.message-row__retry:focus-visible {
  border-radius: var(--ec-radius-full);
  outline: 2px solid var(--ec-focus-ring);
  outline-offset: 2px;
}

/* 手动重发进行中：徽标原地留白，避免「消失又出现」的闪烁。 */
.message-row__retry.is-retrying {
  cursor: progress;
  opacity: 0.55;
}

/* F-09：引用条（气泡内上方），点击跳转被引用消息；pending 本地预览不可点击。 */
.message-bubble__reply {
  margin-bottom: 6px;
  padding: 5px 10px;
  border-left: 3px solid var(--ec-brand-500);
  border-radius: var(--ec-radius-sm);
  background: var(--ec-surface-hover);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
  text-align: left;
}

/* 媒体消息（plain）不套气泡，引用块回到浅色样式。 */
.message-bubble--self:not(.message-bubble--plain) .message-bubble__reply {
  border-left-color: var(--ec-text-inverse);
  background: var(--ec-bubble-self-overlay-soft);
  color: inherit;
}

.message-bubble__reply-button,
.message-bubble__reply-text {
  display: block;
  width: 100%;
  overflow: hidden;
  padding: 0;
  border: none;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.message-bubble__reply-button {
  cursor: pointer;
}

.message-bubble__reply-button:focus-visible {
  border-radius: 4px;
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: 2px;
}

/* F-09：点击引用条定位后短暂高亮被引用的消息气泡。 */
.message-row--highlight .message-bubble {
  outline: 2px solid var(--ec-brand-500);
  outline-offset: 2px;
}

/* F-18：已撤回消息占位（灰色虚线，不渲染原文/附件）。 */
.message-bubble--recalled {
  border-style: dashed;
  border-color: var(--ec-border);
  background: var(--ec-surface-hover);
  color: var(--ec-text-secondary);
  box-shadow: none;
}

.message-bubble--self.message-bubble--recalled {
  background: var(--ec-surface-hover);
  color: var(--ec-text-secondary);
}

.message-bubble__recalled {
  margin: 0;
  font-style: italic;
}

.message-row__edited {
  color: var(--ec-text-tertiary);
}

/* ≤800：窄屏下气泡最大宽放宽，圆角同步收一档。 */
@media (max-width: 800px) {
  .message-row__body {
    max-width: 84%;
  }

  .message-bubble {
    border-radius: var(--ec-radius-bubble-mobile) var(--ec-radius-bubble-mobile)
      var(--ec-radius-bubble-mobile) var(--ec-radius-bubble-tail-mobile);
  }

  .message-bubble--self {
    border-radius: var(--ec-radius-bubble-mobile) var(--ec-radius-bubble-mobile)
      var(--ec-radius-bubble-tail-mobile) var(--ec-radius-bubble-mobile);
  }
}

/* C3：回应条。自己一侧右对齐；窄屏允许换行，不改变气泡宽度与媒体卡布局。 */
.message-reactions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--ec-space-1);
  margin-top: var(--ec-space-1);
}

.message-row--self .message-reactions {
  justify-content: flex-end;
}

.message-reactions__item {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 24px;
  padding: 0 var(--ec-space-2);
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface);
  color: var(--ec-text-secondary);
  font: inherit;
  font-size: var(--ec-font-size-secondary);
  line-height: 1;
  cursor: pointer;
  transition: background var(--ec-transition-fast) var(--ec-ease);
}

.message-reactions__item:hover {
  background: var(--ec-surface-hover);
}

.message-reactions__item--mine {
  border-color: var(--ec-brand-600);
  background: var(--ec-brand-050);
  color: var(--ec-brand-600);
}

.message-reactions__item:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: 1px;
}

.message-reactions__glyph {
  font-size: 14px;
  line-height: 1;
}

.message-reactions__count {
  font-variant-numeric: tabular-nums;
}

</style>
