<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import type { Conversation } from '../types/frames'
import { groupAvatarFileIdOf } from '../core/groupAvatar'
import { systemMessageText } from '../core/groupChat'
import { conversationTitle } from '../core/conversationTitle'
import { truncateText } from '../core/text'
import { isVoiceContent, voicePreviewText } from '../core/voice'
import AppIcon from './AppIcon.vue'
import Avatar from './Avatar.vue'
import UnreadBadge from './UnreadBadge.vue'
import { usePresenceStore } from '../stores/presence'
import { useDraftsStore } from '../stores/drafts'
import { useMessagesStore } from '../stores/messages'

// 会话列表项（UI-02 批次1，计划 §5.2）：行高桌面 72 / 紧凑 56 / 移动 68；头像 44；
// 选中底色 + 左侧 3px 品牌色指示条 + 加粗标题；hover 中性浅底；标题单行、摘要一行、时间与未读角标保留。
// 批次 B1：摘要第二层按「发送失败 → 草稿 → 最近消息」显示，状态不靠额外彩色 badge 表达。
// F-10：右侧「⋯」按钮 / 桌面右键打开小菜单，可切换置顶与免打扰；状态变化交给父组件调 store。
const props = defineProps<{
  conversation: Conversation
  /** 当前登录用户 ID：用于单聊时找出对方昵称 */
  selfUserId?: string
  active?: boolean
  /** 未读条数（0 或未传且未手标未读时不展示角标；会话被选中时由父组件传 0） */
  unread?: number
  /** 好友备注取值：返回非空时优先作为会话标题显示。 */
  remarkOf?: (userId: string) => string | undefined
}>()

const emit = defineEmits<{
  select: [conversationId: string]
  /** F-10：请求父组件更新本人成员设置（置顶/免打扰）。 */
  'update-settings': [
    payload: {
      conversationId: string
      settings: { pinned?: boolean; muted?: boolean; markedUnread?: boolean }
    },
  ]
}>()

const otherMember = computed(() => {
  if (props.conversation.type === 'group') return undefined
  return props.conversation.members.find((member) => member.userId !== props.selfUserId)
})

const title = computed(() =>
  conversationTitle(props.conversation, props.selfUserId, {
    fallback: '单聊会话',
    remarkOf: props.remarkOf,
  }),
)

// F-23：群聊优先展示群头像；单聊仍展示对方个人头像。
const avatarFileId = computed(
  () => otherMember.value?.avatarFileId ?? groupAvatarFileIdOf(props.conversation),
)
/** 头像首字母/配色固定用账号原昵称（群聊用群名），不随好友备注变化。 */
const avatarName = computed(() =>
  props.conversation.type === 'group'
    ? props.conversation.title.trim() || '群聊'
    : otherMember.value?.displayName ?? title.value,
)

// UI-D P2：单聊头像右下在线点。未知状态不显示（v1 无初始查询，不能把「未知」画成离线）。
const presence = usePresenceStore()
const peerOnline = computed(
  () =>
    props.conversation.type !== 'group' &&
    presence.stateOf(otherMember.value?.userId) === true,
)

const preview = computed(() => {
  const message = props.conversation.lastMessage
  if (!message) return '暂无消息'

  switch (message.msgType) {
    case 'image':
      return '[图片]'
    case 'file':
      return typeof message.content === 'object' &&
        message.content !== null &&
        'name' in message.content
        ? `[文件] ${String(message.content.name)}`
        : '[文件]'
    case 'voice':
      return isVoiceContent(message.content)
        ? voicePreviewText(message.content.durationMs)
        : '[语音]'
    case 'system':
      return truncate(systemMessageText(message.content))
    default:
      return typeof message.content === 'string' ? truncate(message.content) : '暂无消息'
  }
})

const timeText = computed(() => formatTime(props.conversation.lastMessage?.createdAt ?? props.conversation.createdAt))

// 未读角标：手标「未读」且实际已全部已读时按 1 条显示，其余沿用真实未读条数；
// 读屏只在这种「纯手标」场景换成「已标为未读」，有真实未读时继续播报真实条数。
const realUnread = computed(() => props.unread ?? 0)
const badgeCount = computed(() => Math.max(realUnread.value, props.conversation.markedUnread ? 1 : 0))
const badgeLabel = computed(() => (realUnread.value > 0 ? undefined : '已标为未读'))

// 批次 B1：摘要第二层的状态来源——草稿取本机会话草稿，发送失败取待发队列里 status=failed 的条数。
const drafts = useDraftsStore()
const messages = useMessagesStore()
const draftText = computed(() => drafts.draftOf(props.conversation.conversationId).trim())
const failedCount = computed(
  () => messages.pendingOf(props.conversation.conversationId).filter((item) => item.status === 'failed').length,
)

const menuOpen = ref(false)
const rowRef = ref<HTMLElement | null>(null)
const mainButton = ref<HTMLButtonElement | null>(null)
const menuRef = ref<HTMLElement | null>(null)
const menuPosition = ref({ top: 0, left: 0 })
const MENU_WIDTH = 168
const LONG_PRESS_MS = 500

let longPressTimer: ReturnType<typeof setTimeout> | null = null
let longPressOrigin: { x: number; y: number } | null = null
let suppressClick = false
// 菜单打开时点击其他元素只关闭菜单：外部 pointerdown 后吞掉紧随的一次 click，避免误入被点会话。
let swallowNextClick = false
let swallowResetTimer: ReturnType<typeof setTimeout> | null = null

function onSwallowClick(event: MouseEvent): void {
  if (!swallowNextClick) return
  swallowNextClick = false
  stopSwallowingClick()
  event.stopPropagation()
  event.preventDefault()
}

function stopSwallowingClick(): void {
  document.removeEventListener('click', onSwallowClick, true)
  if (swallowResetTimer !== null) {
    clearTimeout(swallowResetTimer)
    swallowResetTimer = null
  }
}

function swallowNextOutsideClick(): void {
  swallowNextClick = true
  document.addEventListener('click', onSwallowClick, true)
  if (swallowResetTimer !== null) clearTimeout(swallowResetTimer)
  // 兜底：拖拽等没有跟进 click 的情况下自动失效，避免吃掉后续正常点击。
  swallowResetTimer = setTimeout(() => {
    swallowNextClick = false
    stopSwallowingClick()
  }, 600)
}

function clearLongPress(): void {
  if (longPressTimer !== null) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
  longPressOrigin = null
}

/** 菜单出现在指定坐标（手指 / 鼠标位置）；超出视口时向内收，底部放不下就翻到上方。 */
function placeMenu(anchor: { x: number; y: number }): void {
  const left = Math.max(8, Math.min(anchor.x, window.innerWidth - MENU_WIDTH - 8))
  menuPosition.value = { top: anchor.y + 8, left }
  menuOpen.value = true
  void nextTick(() => {
    const rect = menuRef.value?.getBoundingClientRect()
    if (rect && rect.bottom > window.innerHeight - 8) {
      menuPosition.value = { top: Math.max(8, anchor.y - rect.height - 8), left }
    }
    menuRef.value?.querySelector<HTMLButtonElement>('[role="menuitem"]')?.focus()
  })
}

/** 无坐标时（键盘触发）贴当前行右侧弹出。 */
function openMenuAt(x?: number, y?: number): void {
  if (typeof window === 'undefined') return
  if (typeof x === 'number' && typeof y === 'number') {
    placeMenu({ x, y })
    return
  }
  const rect = rowRef.value?.getBoundingClientRect()
  if (!rect) return
  placeMenu({ x: Math.max(8, rect.right - MENU_WIDTH - 8), y: rect.top + 8 })
}

function closeMenu(returnFocus = true): void {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (returnFocus) mainButton.value?.focus()
}

/** 触屏 / 触控笔长按 500ms 打开菜单；鼠标不走长按，仍用右键。 */
function onRowPointerDown(event: PointerEvent): void {
  if (event.pointerType === 'mouse') return
  clearLongPress()
  suppressClick = false
  longPressOrigin = { x: event.clientX, y: event.clientY }
  longPressTimer = setTimeout(() => {
    longPressTimer = null
    const origin = longPressOrigin
    longPressOrigin = null
    if (!origin) return
    suppressClick = true
    openMenuAt(origin.x, origin.y)
  }, LONG_PRESS_MS)
}

function onRowPointerMove(event: PointerEvent): void {
  if (!longPressOrigin) return
  if (
    Math.abs(event.clientX - longPressOrigin.x) > 10 ||
    Math.abs(event.clientY - longPressOrigin.y) > 10
  ) {
    clearLongPress()
  }
}

function onRowClick(): void {
  if (suppressClick) {
    suppressClick = false
    return
  }
  emit('select', props.conversation.conversationId)
}

/** 键盘：Shift+F10 或菜单键打开同一菜单。 */
function onMainKeydown(event: KeyboardEvent): void {
  if ((event.key === 'F10' && event.shiftKey) || event.key === 'ContextMenu') {
    event.preventDefault()
    openMenuAt()
  }
}

function togglePinned(): void {
  emit('update-settings', {
    conversationId: props.conversation.conversationId,
    settings: { pinned: !props.conversation.pinned },
  })
  closeMenu()
}

function toggleMuted(): void {
  emit('update-settings', {
    conversationId: props.conversation.conversationId,
    settings: { muted: !props.conversation.muted },
  })
  closeMenu()
}

/** 标记/取消「标为未读」：只影响本账号未读筛选，不改已读游标（F-10 扩展）。 */
function toggleMarkedUnread(): void {
  emit('update-settings', {
    conversationId: props.conversation.conversationId,
    settings: { markedUnread: !props.conversation.markedUnread },
  })
  closeMenu()
}

function onContextMenu(event: MouseEvent): void {
  openMenuAt(event.clientX, event.clientY)
}

function onDocumentPointerDown(event: PointerEvent): void {
  if (!menuOpen.value) return
  const target = event.target as Node | null
  if (target && menuRef.value?.contains(target)) return
  closeMenu(false)
  swallowNextOutsideClick()
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key === 'Escape') closeMenu()
}

watch(menuOpen, (open) => {
  if (typeof document === 'undefined') return
  if (open) {
    document.addEventListener('pointerdown', onDocumentPointerDown, true)
    document.addEventListener('keydown', onDocumentKeyDown)
  } else {
    document.removeEventListener('pointerdown', onDocumentPointerDown, true)
    document.removeEventListener('keydown', onDocumentKeyDown)
  }
})

onBeforeUnmount(() => {
  if (typeof document === 'undefined') return
  document.removeEventListener('pointerdown', onDocumentPointerDown, true)
  document.removeEventListener('keydown', onDocumentKeyDown)
})

function truncate(text: string, max = 80): string {
  return truncateText(text.replace(/\s+/g, ' ').trim(), max)
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  if (sameDay) return `${hh}:${mm}`
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${month}-${day} ${hh}:${mm}`
}
</script>

<template>
  <div
    ref="rowRef"
    class="conversation-item"
    :class="{ 'conversation-item--active': active }"
    @contextmenu.prevent="onContextMenu"
    @pointerdown="onRowPointerDown"
    @pointermove="onRowPointerMove"
    @pointerup="clearLongPress"
    @pointercancel="clearLongPress"
    @pointerleave="clearLongPress"
  >
    <button
      ref="mainButton"
      type="button"
      class="conversation-item__main"
      :aria-current="active ? 'true' : undefined"
      aria-haspopup="menu"
      :aria-expanded="menuOpen"
      @click="onRowClick"
      @keydown="onMainKeydown"
    >
      <span class="conversation-item__avatar">
        <Avatar :display-name="title" :seed="avatarName" :avatar-file-id="avatarFileId ?? undefined" :size="44" />
        <span v-if="peerOnline" class="conversation-item__online" role="img" aria-label="在线" />
      </span>
      <span class="conversation-item__body">
        <span class="conversation-item__title">{{ title }}</span>
        <span
          class="conversation-item__preview"
          :class="{ 'conversation-item__preview--failed': failedCount > 0 }"
        >
          <template v-if="failedCount > 0">{{ failedCount }} 条发送失败</template>
          <template v-else-if="draftText">
            <span class="conversation-item__draft">[草稿]</span> {{ truncate(draftText) }}
          </template>
          <template v-else>{{ preview }}</template>
        </span>
      </span>
      <span class="conversation-item__meta">
        <span class="conversation-item__time">{{ timeText }}</span>
        <span class="conversation-item__flags">
          <AppIcon
            v-if="conversation.muted"
            name="mute"
            :size="13"
            class="conversation-item__flag"
            role="img"
            aria-label="免打扰"
          />
          <AppIcon
            v-if="conversation.pinned"
            name="pin"
            :size="13"
            class="conversation-item__flag"
            role="img"
            aria-label="已置顶"
          />
          <UnreadBadge :count="badgeCount" :label="badgeLabel" />
        </span>
      </span>
    </button>

    <Teleport to="body">
      <div
        v-if="menuOpen"
        ref="menuRef"
        class="conversation-menu"
        role="menu"
        :style="{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }"
      >
        <button type="button" role="menuitem" class="conversation-menu__item" @click="togglePinned">
          <AppIcon name="pin" :size="16" />
          <span>{{ conversation.pinned ? '取消置顶' : '置顶会话' }}</span>
        </button>
        <button type="button" role="menuitem" class="conversation-menu__item" @click="toggleMuted">
          <AppIcon name="mute" :size="16" />
          <span>{{ conversation.muted ? '取消免打扰' : '消息免打扰' }}</span>
        </button>
        <button type="button" role="menuitem" class="conversation-menu__item" @click="toggleMarkedUnread">
          <AppIcon :name="conversation.markedUnread ? 'check' : 'bell'" :size="16" />
          <span>{{ conversation.markedUnread ? '标为已读' : '标为未读' }}</span>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
/* UI-D P2：头像在线点 + 会话行分隔线，参考图 01/08 的列表密度。 */
.conversation-item__avatar {
  position: relative;
  display: inline-flex;
  flex: none;
}

.conversation-item__online {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 11px;
  height: 11px;
  border: 2px solid var(--ec-list-bg);
  border-radius: var(--ec-radius-full);
  background: var(--ec-online);
}

.conversation-item {
  border-bottom: 1px solid var(--ec-border-soft);
}

.conversation-item {
  position: relative;
  display: flex;
  align-items: stretch;
  width: 100%;
  min-height: var(--ec-row-height);
  transition: background var(--ec-transition-fast) var(--ec-ease);
  /* 长按用于打开会话菜单，禁止原生文本选择与系统复制菜单。 */
  -webkit-user-select: none;
  user-select: none;
  -webkit-touch-callout: none;
  -webkit-tap-highlight-color: transparent;
}

/* 悬停效果仅在鼠标精确指针设备生效，触屏不产生粘滞 hover。 */
@media (hover: hover) and (pointer: fine) {
  .conversation-item:hover:not(.conversation-item--active) {
    background: var(--ec-surface-hover);
  }
}

.conversation-item--active {
  /* 批次 B1：选中行改为纯色底（原横向渐变），靠品牌竖条与加粗标题共同标识。 */
  background: var(--ec-row-active-bg);
}

/* 选中会话左侧 3px 品牌色指示条（计划 §5.2）。 */
.conversation-item--active::before {
  position: absolute;
  top: var(--ec-space-2);
  bottom: var(--ec-space-2);
  left: 0;
  width: 3px;
  border-radius: 0 var(--ec-radius-full) var(--ec-radius-full) 0;
  background: var(--ec-brand-600);
  content: '';
}

.conversation-item__main {
  display: flex;
  flex: 1;
  gap: var(--ec-space-3);
  align-items: center;
  min-width: 0;
  padding: var(--ec-space-2) var(--ec-space-2) var(--ec-space-2) var(--ec-space-4);
  border: none;
  background: transparent;
  text-align: left;
  cursor: pointer;
}

/* 键盘 Tab 到会话行时给出可见焦点（≥3:1），与选中底色相互独立。 */
.conversation-item__main:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: calc(var(--ec-focus-offset) * -1);
  border-radius: var(--ec-radius-sm);
}

.conversation-item__body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow: hidden;
}

.conversation-item__title {
  overflow: hidden;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-body);
  font-weight: var(--ec-font-weight-semibold);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conversation-item__preview {
  overflow: hidden;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 发送失败：文字 + 危险色，不新增彩色 badge；读屏由整行文本读出。 */
.conversation-item__preview--failed {
  color: var(--ec-danger);
  font-weight: var(--ec-font-weight-medium);
}

.conversation-item__draft {
  color: var(--ec-brand-600);
  font-weight: var(--ec-font-weight-medium);
}

.conversation-item__meta {
  display: flex;
  flex: none;
  flex-direction: column;
  gap: var(--ec-space-1);
  align-items: flex-end;
  align-self: stretch;
  justify-content: center;
}

.conversation-item__time {
  color: var(--ec-text-tertiary);
  font-size: var(--ec-font-size-small);
}

.conversation-item__flags {
  display: flex;
  gap: 4px;
  align-items: center;
}

.conversation-item__flag {
  color: var(--ec-text-tertiary);
}

/* 菜单：Teleport 到 body 后用 fixed 定位，避免被会话列表滚动容器裁剪。 */
.conversation-menu {
  position: fixed;
  z-index: 60;
  display: flex;
  flex-direction: column;
  width: 168px;
  padding: var(--ec-space-1);
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-md);
  background: var(--ec-surface);
  box-shadow: var(--ec-shadow-lg);
}

.conversation-menu__item {
  display: flex;
  gap: var(--ec-space-2);
  align-items: center;
  width: 100%;
  padding: var(--ec-space-2) var(--ec-space-3);
  border: none;
  border-radius: var(--ec-radius-sm);
  background: transparent;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-secondary);
  text-align: left;
  cursor: pointer;
}

@media (hover: hover) and (pointer: fine) {
  .conversation-menu__item:hover {
    background: var(--ec-surface-hover);
  }
}

.conversation-menu__item:focus-visible {
  outline: 2px solid var(--ec-focus-ring);
  outline-offset: 1px;
}

/* ≤800：移动单栏列表行高由 token 控制（UI-05 移动端密度），压缩内边距。
   桌面两档密度统一由 --ec-row-height 提供（舒适 72 / 紧凑 56），不再另设 64 档。 */
@media (max-width: 800px) {
  .conversation-item {
    min-height: var(--ec-row-min-height-mobile);
    border-bottom: 1px solid var(--ec-border);
  }

  .conversation-item:last-child {
    border-bottom: none;
  }

  .conversation-item__title {
    font-size: var(--ec-font-size-mobile-list-title);
  }

  .conversation-item__preview {
    font-size: var(--ec-font-size-mobile-list-sub);
  }
}
</style>
