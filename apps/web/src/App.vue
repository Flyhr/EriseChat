<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch, type Component } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import ConnectionBanner from './components/ConnectionBanner.vue'
import ToastBridge from './components/ToastBridge.vue'
import SearchDialog from './components/SearchDialog.vue'
import IncomingCallDialog from './components/IncomingCallDialog.vue'
import CallOverlay from './components/CallOverlay.vue'
import { chatWs, type WsState } from './core/ws'
import {
  consumeDesktopNotificationClick,
  setDesktopUnreadTotal,
  subscribeNotificationClick,
} from './core/desktop'
import { isSameServerOrigin, resolveAbsoluteApiBase, resolveWsUrl } from './core/config'
import {
  checkBackgroundNotificationsAvailability,
  consumePendingBackgroundClick,
  getBackgroundNotifyStatus,
  isAndroidBackgroundAvailable,
  setBackgroundConversation,
  startBackgroundNotifications,
  stopBackgroundNotifications,
  subscribeBackgroundNotificationClick,
  type BackgroundNotifyConfig,
  type PendingBackgroundClick,
} from './core/backgroundNotifications'
import { useAuthStore } from './stores/auth'
import { useConversationsStore } from './stores/conversations'
import { useFavoritesStore } from './stores/favorites'
import { useFriendsStore } from './stores/friends'
import { usePresenceStore } from './stores/presence'
import { useSettingsStore } from './stores/settings'
import { useSearchStore } from './stores/search'
import { useCallStore } from './stores/call'
import { useVisualViewport } from './core/useVisualViewport'
import { bottomNavHidden } from './core/bottomNav'
import { NConfigProvider, NMessageProvider } from 'naive-ui'
import { ecThemeOverridesFor } from './core/theme'

// 根组件负责主题、连接、前后台切换和全局浮层。导航由各端布局负责。
// 全局连接横幅按 WS 状态提示断线/重连；在线状态（M3-09）全局订阅。
// F-01：系统通知点击后按会话 ID 打开对应会话；F-02：全局未读数同步到桌面壳（托盘/任务栏）。
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const conversations = useConversationsStore()
const favorites = useFavoritesStore()
const friends = useFriendsStore()
const presence = usePresenceStore()
const settings = useSettingsStore()
const search = useSearchStore()
const call = useCallStore()
const props = defineProps<{ layout: Component }>()
// UI-04 批次3：软键盘适配（只读可视高度，键盘弹出时隐藏底部导航并收紧外壳高度）。
const { keyboardOpen } = useVisualViewport()
const wsState = ref<WsState>(chatWs.state)
let unsubscribe: (() => void) | null = null
let unsubscribeNotificationClick: (() => void) | null = null
let unsubscribeBackgroundClick: (() => void) | null = null
let sessionRefreshTimer: ReturnType<typeof setInterval> | null = null
const SESSION_REFRESH_CHECK_MS = 5 * 60 * 1000

const isBlankLayout = computed(() => route.meta.layout === 'blank')

// 会话详情、空白布局及路由标记的二级页都隐藏底部导航。
const isConversationDetail = computed(() => {
  const conversationId = route.params.conversationId
  return route.name === 'chat' && typeof conversationId === 'string' && conversationId.length > 0
})
const isSubPage = computed(() => route.meta.hideBottomNav === true)
const showBottomNav = computed(
  () =>
    auth.isLoggedIn && !isBlankLayout.value && !isConversationDetail.value && !isSubPage.value,
)

/** F-01：点击系统通知打开对应会话；已在该会话时不重复跳转。 */
function openConversationFromNotification(conversationId: string): void {
  if (!auth.isLoggedIn) return
  if (route.name === 'chat' && route.params.conversationId === conversationId) return
  void router.push({ name: 'chat', params: { conversationId } })
}

/**
 * 通知点击：来源账号与服务器必须完整且仍属当前登录，否则丢弃（升级前缺少来源的旧通知直接失效）。
 * 来源必须是绝对 HTTP(S) 地址（见 isSameServerOrigin）；相对路径只在本机配置里有效。
 * 原生侧冷/热启动统一走缓存，消费一次后清除。
 */
function handleBackgroundClick(click: PendingBackgroundClick): void {
  if (!auth.isLoggedIn) return
  if (!click.userId || !click.serverUrl) return
  if (click.userId !== auth.user?.userId) return
  if (!isSameServerOrigin(click.serverUrl)) return
  openConversationFromNotification(click.conversationId)
}

/** 冷启动点击先由原生缓存；登录与路由就绪后消费一次。 */
async function consumeAndroidPendingClick(): Promise<void> {
  if (!isAndroidBackgroundAvailable() || !auth.isLoggedIn) return
  const click = await consumePendingBackgroundClick()
  if (click) handleBackgroundClick(click)
}

/** 桌面壳：启动、登录或点击信号后各消费一次；未登录时不清空，等登录后按当前账号与服务器校验。 */
async function consumeDesktopPendingClick(): Promise<void> {
  if (!auth.isLoggedIn) return
  const click = await consumeDesktopNotificationClick()
  if (!click) return
  if (click.userId !== auth.user?.userId) return
  if (!isSameServerOrigin(click.serverUrl)) return
  openConversationFromNotification(click.conversationId)
}

/**
 * Android 后台消息提醒：登录态与服务器地址就绪后启动原生前台服务，否则停止。
 * apiBase 必须是绝对地址：原生侧用 OkHttp 直接请求 `/conversations`，相对 `/api` 无法解析。
 */
function backgroundNotifyConfig(): BackgroundNotifyConfig | null {
  if (!auth.isLoggedIn || !auth.accessToken || !auth.user) return null
  return {
    apiBase: resolveAbsoluteApiBase(),
    wsUrl: resolveWsUrl(),
    token: auth.accessToken,
    refreshToken: auth.refreshToken ?? '',
    deviceId: auth.deviceId,
    userId: auth.user.userId,
    // 登录/切账号触发的自动同步不是用户主动开启：服务被终止后不得自动重建。
    userInitiated: false,
  }
}

async function syncAndroidBackgroundNotifications(): Promise<void> {
  if (!isAndroidBackgroundAvailable()) return
  const config = backgroundNotifyConfig()
  if (settings.androidBackgroundNotificationsEnabled && config) {
    const result = await startBackgroundNotifications(config)
    if (!result.started) {
      // 系统通知/渠道被关闭等导致未启动：偏好回到关闭，避免设置页误显示为正在接收。
      if (result.permission === false || result.reason === 'channel_disabled' || result.reason === 'notifications_disabled') {
        await stopBackgroundNotifications()
      }
      settings.setAndroidBackgroundNotificationsEnabled(false)
    }
  } else {
    await stopBackgroundNotifications()
  }
}

/**
 * 恢复前台时复核通知权限、渠道与实际服务状态（覆盖聊天页、设置页等所有已登录页面）。
 * 原生停止不影响 Web 登录态；只有确认服务已不可用时才回退用户偏好。
 */
async function reconcileAndroidBackgroundNotifications(): Promise<void> {
  if (!isAndroidBackgroundAvailable() || !auth.isLoggedIn) return
  if (!settings.androidBackgroundNotificationsEnabled) return
  const availability = await checkBackgroundNotificationsAvailability()
  if (availability && !availability.available) {
    await stopBackgroundNotifications()
    settings.setAndroidBackgroundNotificationsEnabled(false)
    return
  }
  const status = await getBackgroundNotifyStatus()
  if (status !== null && !status.running) {
    settings.setAndroidBackgroundNotificationsEnabled(false)
  }
}

function onVisibilityChange(): void {
  if (document.visibilityState === 'visible') {
    refreshSessionIfNeeded()
    void reconcileAndroidBackgroundNotifications()
  }
}

/** 仅当 access 临近到期且 refresh 可用时续期；单飞与频率控制由 auth store 保证。 */
function refreshSessionIfNeeded(): void {
  void auth.refreshIfNeeded().catch(() => undefined)
}

onMounted(() => {
  // 通话信令与媒体只在登录后接线（Web 浏览器不上报 callCapabilities，收不到来电）。
  call.attach()
  presence.subscribeRealtime()
  // F-17：好友的 REST 全量拉取 + friend.changed 增量推送（登录后/重连 authed 时拉取）。
  friends.subscribeRealtime()
  if (chatWs.state === 'authed') {
    void friends.loadAll().catch(() => undefined)
  }
  unsubscribe = chatWs.on('statechange', (state) => {
    wsState.value = state
    if (state === 'authed') {
      void friends.loadAll().catch(() => undefined)
    }
  })
  // F-01：桌面壳走 preload 回传（新壳消费一次并校验归属，旧壳退回直接跳转），
  // Web 版走浏览器通知点击自定义事件；启动时也主动消费一次冷启动缓存。
  unsubscribeNotificationClick = subscribeNotificationClick(
    openConversationFromNotification,
    () => { void consumeDesktopPendingClick() },
  )
  void consumeDesktopPendingClick()
  // Android：原生前台服务通知点击回传（WebView 内无浏览器 Notification API）。
  // 冷热启动统一走消费入口：事件只通知去消费，避免热启动点击后 pending 残留再次导航。
  unsubscribeBackgroundClick = subscribeBackgroundNotificationClick(() => {
    void consumeAndroidPendingClick()
  })
  void consumeAndroidPendingClick()
  void syncAndroidBackgroundNotifications()
  // 启动恢复后 access 已过期/临近过期时立即续期，之后定时检查。
  refreshSessionIfNeeded()
  sessionRefreshTimer = setInterval(refreshSessionIfNeeded, SESSION_REFRESH_CHECK_MS)
  document.addEventListener('visibilitychange', onVisibilityChange)
  document.addEventListener('keydown', onGlobalKeydown)
})

// Android 后台消息提醒：账号、令牌或服务器地址变化时同步原生前台服务状态。
watch(
  () =>
    [
      auth.user?.userId ?? '',
      auth.accessToken ?? '',
      auth.refreshToken ?? '',
      auth.isLoggedIn ? resolveAbsoluteApiBase() : '',
    ].join('|'),
  () => {
    void syncAndroidBackgroundNotifications()
  },
)

// 令牌刷新后同步 WS 认证信息：后续重连使用新 token；4002 刷新重连由 bootstrap 显式 setAuth 后立即连接。
watch(
  () => auth.accessToken,
  (token) => {
    chatWs.setAuth(token, auth.deviceId)
  },
)

// Android 后台消息提醒：记录当前打开的会话，供原生服务在前台时抑制通知。
watch(
  () => auth.isLoggedIn,
  (loggedIn) => {
    if (loggedIn) {
      void consumeAndroidPendingClick()
      void consumeDesktopPendingClick()
    }
  },
  { immediate: true },
)
watch(
  () => (route.name === 'chat' && typeof route.params.conversationId === 'string'
    ? route.params.conversationId
    : null),
  (conversationId) => {
    setBackgroundConversation(conversationId)
  },
  { immediate: true },
)

// F-26：登录后加载当前账号本地收藏；登出/切账号只清内存（IndexedDB 保留，换账号可见性由 ownerId 过滤）。
watch(
  () => auth.user?.userId ?? '',
  (userId) => {
    if (userId && auth.isLoggedIn) void favorites.loadForUser(userId)
    else favorites.clear()
  },
  { immediate: true },
)

// F-02：会话未读变化时同步到桌面壳（Web/移动端无桌面桥时静默跳过）。
watch(
  () => conversations.totalUnread,
  (count) => setDesktopUnreadTotal(count),
  { immediate: true },
)

// U-08 / 深色主题：外观设置写入根节点属性，由主题文件与 variables.css 的属性选择器
// 覆写 --ec-* token；组件不感知具体取值。index.html 已在首屏前置入保存的主题避免闪烁。
const themeOverrides = computed(() => ecThemeOverridesFor(settings.theme))

watch(
  () => [settings.theme, settings.messageFontSize, settings.listDensity] as const,
  ([theme, font, density]) => {
    document.documentElement.dataset.ecTheme = theme
    document.documentElement.dataset.ecFont = font
    document.documentElement.dataset.ecDensity = density
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (sessionRefreshTimer !== null) {
    clearInterval(sessionRefreshTimer)
    sessionRefreshTimer = null
  }
  document.removeEventListener('visibilitychange', onVisibilityChange)
  document.removeEventListener('keydown', onGlobalKeydown)
  unsubscribe?.()
  unsubscribeNotificationClick?.()
  unsubscribeBackgroundClick?.()
})

/** U-06：桌面端全局快捷键。输入态与已有浮层一律让行，避免抢 Esc 与 @ 面板/预览的方向键。 */
function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)
}

function hasOpenOverlay(): boolean {
  return Boolean(
    document.querySelector(
      '.ec-search-mask, .n-modal, .message-action-menu, .member-card, .ec-emoji-panel',
    ),
  )
}

function onGlobalKeydown(event: KeyboardEvent): void {
  if (!auth.isLoggedIn || isBlankLayout.value || event.defaultPrevented || event.isComposing) return
  const mod = event.ctrlKey || event.metaKey
  const key = event.key.toLowerCase()

  // Ctrl/Cmd+K：全局搜索面板（原先 openGlobal 已实现但无调用点）。
  if (mod && key === 'k') {
    event.preventDefault()
    if (search.isOpen) search.close()
    else search.openGlobal()
    return
  }
  // Ctrl/Cmd+N：跳到联系人页发起聊天。
  if (mod && key === 'n') {
    event.preventDefault()
    void router.push('/contacts')
    return
  }
  // Alt+↑/↓：按会话列表顺序切换会话；避开输入态、浮层与预览的方向键。
  if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
  if (isTypingTarget(event.target) || hasOpenOverlay()) return
  const list = conversations.sorted
  if (list.length === 0) return
  event.preventDefault()
  const current =
    route.name === 'chat' && typeof route.params.conversationId === 'string'
      ? route.params.conversationId
      : null
  const index = current ? list.findIndex((item) => item.conversationId === current) : -1
  const next =
    event.key === 'ArrowDown'
      ? (index + 1) % list.length
      : index <= 0
        ? list.length - 1
        : index - 1
  void router.push({ name: 'chat', params: { conversationId: list[next].conversationId } })
}

function reconnect(): void {
  chatWs.connect()
}
</script>

<template>
  <!-- Naive UI 主题入口：abstract 不渲染额外 DOM，避免影响 scoped 布局与 file:// 加载。 -->
  <NConfigProvider abstract :theme-overrides="themeOverrides">
    <!-- UI-D：全局轻提示桥接到 Naive UI message，独立于主布局之外，不影响 flex 外壳。 -->
    <NMessageProvider>
      <ToastBridge />
    </NMessageProvider>
    <div class="ec-app-root" :class="{ 'ec-app-root--keyboard': keyboardOpen }">
      <ConnectionBanner v-if="auth.isLoggedIn" :state="wsState" @reconnect="reconnect" />
      <RouterView v-if="isBlankLayout" />
      <component :is="props.layout" v-else :show-bottom-nav="showBottomNav && !keyboardOpen && !bottomNavHidden" />
      <!-- 轻提示由 ToastBridge 经 NMessageProvider 统一渲染。 -->
      <!-- F-11：消息搜索面板（全局单例，左导航/聊天顶栏/移动端列表共用）。 -->
      <SearchDialog />
      <!-- 1:1 通话（协议 §3.1）：来电弹窗与通话浮层；Web 浏览器不声明通话能力，正常不会出现。 -->
      <IncomingCallDialog v-if="auth.isLoggedIn" />
      <CallOverlay v-if="auth.isLoggedIn" />
    </div>
  </NConfigProvider>
</template>

<style scoped>
.ec-app-root {
  display: flex;
  flex-direction: column;
  height: 100vh;
  height: 100dvh;
  /* UI-04 批次3：Android 软键盘弹出时用 visualViewport 实时高度，保证输入区可见。 */
  height: var(--ec-vvh, 100dvh);
  overflow: hidden;
}

html[data-ec-ui='android'] .ec-app-root {
  padding-top: var(--ec-safe-top);
}

@media (max-width: 800px) {
  .ec-app-root {
    padding-top: var(--ec-safe-top);
  }
}

/* UI-D P3：≥1200 桌面把应用收为一张浮起卡片（参考图 01~07 的外层画布）。
   1200 以下保持全屏，避免影响窄桌面、Electron 最小窗口与移动端安全区。 */
@media (min-width: 1200px) {
  html[data-ec-ui='web'] .ec-app-root {
    height: calc(var(--ec-vvh, 100dvh) - 24px);
    margin: 12px;
    border: 1px solid var(--ec-border);
    border-radius: var(--ec-radius-lg);
    background: var(--ec-bg-canvas);
    box-shadow: var(--ec-shadow-lg);
  }
}

/* blank 布局（登录页）铺满外壳高度；页面自身仍在内容区居中（计划 §2.2 / §5.7）。 */
.ec-app-root > .login-page {
  flex: 1;
  min-height: 0;
}
</style>
