// 设置页逻辑：Web 与 Android 设置页共用的页面逻辑，模板绑定由各页自行渲染。
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { authApi } from '../api/auth'
import { blocksApi, type BlockedUser } from '../api/blocks'
import { filesApi } from '../api/files'
import { sessionsApi, type SessionInfo } from '../api/sessions'
import { usersApi, type PrivacySettings } from '../api/users'
import { fetchVersionManifest, type VersionArtifact } from '../api/version'
import AppDialog from '../components/AppDialog.vue'
import AppIcon from '../components/AppIcon.vue'
import Avatar from '../components/Avatar.vue'
import ComingSoonHint from '../components/ComingSoonHint.vue'
import SettingsGroup from '../components/settings/SettingsGroup.vue'
import SettingsRow from '../components/settings/SettingsRow.vue'
import SettingsSwitch from '../components/settings/SettingsSwitch.vue'
import {
  checkDesktopUpdate,
  downloadDesktopUpdate,
  installDesktopUpdate,
  isDesktopShell,
  subscribeDesktopUpdateProgress,
} from '../core/desktop'
import type { AppIconName } from '../core/icons'
import { chatWs, type WsState } from '../core/ws'
import { clearAllData } from '../core/db'
import {
  getServerUrl,
  resetServerUrl,
  resolveAbsoluteApiBase,
  resolveApiBase,
  resolveServerOrigin,
  resolveWsUrl,
  setServerUrl,
} from '../core/config'
import { friendlyError } from '../core/errorMessages'
import { isNativeShell } from '../core/externalLink'
import { compressImageFile } from '../core/imageCompress'
import { changePasswordFormError } from '../core/passwordRules'
import { formatLastSeen, formatSessionTime, shortDeviceLabel } from '../core/sessionFormat'
import { showToast } from '../core/toast'
import { platformArtifactOf, updatePromptOf, webUpdateOf } from '../core/update'
import { APP_VERSION } from '../core/version'
import { ensureNotificationPermission, playIncomingSound } from '../core/notify'
import { downloadAndInstallApk, isAndroidUpdaterAvailable, subscribeApkUpdateProgress } from '../core/updateAndroid'
import {
  getBackgroundNotifyStatus,
  isAndroidBackgroundAvailable,
  startBackgroundNotifications,
  stopBackgroundNotifications,
  subscribeBackgroundStateChange,
} from '../core/backgroundNotifications'
import type { BackgroundNotifyStartResult, BackgroundNotifyStatus } from '../core/backgroundNotifications'
import { useAuthStore } from '../stores/auth'
import { useConversationsStore } from '../stores/conversations'
import { useDraftsStore } from '../stores/drafts'
import { useFriendsStore } from '../stores/friends'
import { useMessagesStore } from '../stores/messages'
import { useSettingsStore } from '../stores/settings'

export function useSettingsPage() {
// 设置中心（SET-01 重构）：按「个人资料 / 账号与安全 / 通知与提醒 / 外观 / 连接与关于」分节。
// 桌面为左侧分类导航 + 右侧内容面板；移动端为分组列表 → 进入分节详情（带返回），
// 与 Slack / Telegram / 微信 / iOS 设置的分组列表形态一致。只展示真实可用的能力：
// 消息字号、会话密度与深浅色主题均已做成真设置，只展示真实可用的能力，不提供假开关、不发假请求。
const router = useRouter()
const auth = useAuthStore()
const conversations = useConversationsStore()
const messages = useMessagesStore()
const settings = useSettingsStore()
const friends = useFriendsStore()
const drafts = useDraftsStore()

// U-08：外观设置的可选值；as const 让 value 收窄为 store 的联合类型。
const fontSizeOptions = [
  { value: 'small', label: '小' },
  { value: 'medium', label: '标准' },
  { value: 'large', label: '大' },
] as const
const densityOptions = [
  { value: 'comfortable', label: '舒适' },
  { value: 'compact', label: '紧凑' },
] as const

type SectionId = 'profile' | 'account' | 'privacy' | 'notifications' | 'appearance' | 'connection'

interface SettingsSection {
  id: SectionId
  label: string
  title: string
  icon: AppIconName
}

// 分类元数据是导航、移动端列表与内容标题的唯一来源：增删分类只改这一处。
const SECTIONS: SettingsSection[] = [
  {
    id: 'profile',
    label: '个人资料',
    title: '个人资料',
    icon: 'user',
  },
  {
    id: 'account',
    label: '账号与安全',
    title: '账号与安全',
    icon: 'shield',
  },
  {
    id: 'privacy',
    label: '隐私',
    title: '隐私',
    icon: 'shield',
  },
  {
    id: 'notifications',
    label: '通知与提醒',
    title: '通知与提醒',
    icon: 'bell',
  },
  {
    id: 'appearance',
    label: '外观',
    title: '外观',
    icon: 'palette',
  },
  {
    id: 'connection',
    label: '连接与关于',
    title: '连接与关于',
    icon: 'link',
  },
]

const WS_STATE_LABELS: Record<WsState, string> = {
  idle: '未连接',
  connecting: '连接中…',
  authed: '已连接',
  reconnecting: '重连中…',
  closed: '已断开',
}

/** ≤800 首次进入显示分类列表（移动端设置首页），桌面默认选中个人资料；不做 resize 布局监听。 */
const isNarrowAtMount =
  typeof window !== 'undefined' && window.matchMedia('(max-width: 800px)').matches
const activeSectionId = ref<SectionId | null>(isNarrowAtMount ? null : 'profile')
const currentSection = computed<SettingsSection>(
  () => SECTIONS.find((section) => section.id === activeSectionId.value) ?? SECTIONS[0],
)
const contentEl = ref<HTMLElement | null>(null)
/** 首页分类列表根节点：子页返回后把焦点还给来源入口。 */
const indexEl = ref<HTMLElement | null>(null)
/** 打开分节的入口元素；账号卡与列表行都可能打开 account，返回时按实际入口归还焦点。 */
let indexTriggerEl: HTMLElement | null = null

function openSection(id: SectionId, trigger?: Event): void {
  const target = trigger?.currentTarget
  indexTriggerEl = target instanceof HTMLElement ? target : null
  activeSectionId.value = id
  void nextTick(() => {
    contentEl.value?.scrollTo({ top: 0 })
    contentEl.value?.querySelector<HTMLElement>('.settings-content__title')?.focus()
  })
}

async function goBackToIndex(): Promise<void> {
  const trigger = indexTriggerEl
  activeSectionId.value = null
  await nextTick()
  ;(trigger ?? indexEl.value?.querySelector<HTMLElement>('.settings-index__group button'))?.focus()
}

// Android 后台消息提醒：偏好（用户意图）与实际服务状态分开显示，避免「开关为开」被误认为正在接收。
const androidBackgroundAvailable = isAndroidBackgroundAvailable()
const backgroundStatus = ref<BackgroundNotifyStatus | null>(null)
const backgroundStopped = ref(false)
/** 读取原生状态失败：保留未知状态，不据此关闭用户偏好，允许重试。 */
const backgroundStatusUnknown = ref(false)
let backgroundStatusUnsubscribe: (() => void) | null = null
const backgroundStatusText = computed(() => {
  if (!androidBackgroundAvailable) return ''
  if (backgroundStatusUnknown.value) return '状态未知，请重试'
  const status = backgroundStatus.value
  if (status?.blockedReason === 'channel_disabled') return '系统新消息通知渠道已关闭'
  if (status?.blockedReason === 'notifications_disabled') return '系统通知权限未开启'
  if (status?.conversationSyncFailed) return '会话同步失败，请重新开启提醒'
  if (status?.running) return status.connected ? '正在接收新消息' : '正在连接'
  switch (status?.stopReason) {
    case 'foreground_service_timeout': return '后台时限已到，请重新开启'
    case 'kicked': return '在线设备数已达上限，请检查登录设备'
    case 'auth_failed':
    case 'auth_closed': return '登录已失效，请重新登录'
    case 'protocol_mismatch': return '版本不兼容，请检查更新'
    case 'foreground_start_failed': return '后台服务启动失败，请重新开启'
  }
  if (backgroundStopped.value) return '后台消息提醒已停止'
  return settings.androidBackgroundNotificationsEnabled ? '正在连接' : '后台消息提醒已关闭'
})

// 「下载客户端」入口只在网页端出现：桌面壳与 Android 壳内不需要再下安装包。
const showDownloadEntry = computed(() => !isDesktopShell() && !isNativeShell())

// 桌面通知开关请求进行中（防止重复点击/重复申请权限）。
const notificationBusy = ref(false)

// C1b：拉黑名单（设置里的解除拉黑入口；拉黑操作在联系人资料卡）。
const blockedUsers = ref<BlockedUser[]>([])
const blockedLoading = ref(false)
const unblockingId = ref('')

async function loadBlocked(force = false): Promise<void> {
  if (blockedLoading.value) return
  if (!force && blockedUsers.value.length > 0) return
  blockedLoading.value = true
  try {
    const result = await blocksApi.list()
    blockedUsers.value = result.blocks
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    blockedLoading.value = false
  }
}

async function unblockUser(item: BlockedUser): Promise<void> {
  unblockingId.value = item.userId
  try {
    await blocksApi.unblock(item.userId)
    blockedUsers.value = blockedUsers.value.filter((user) => user.userId !== item.userId)
    showToast('已解除拉黑', 'success')
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    unblockingId.value = ''
  }
}

// 打开分节时才拉取隐私设置与拉黑列表（与其它分节的按需加载一致；拉黑名单已并入隐私分节）。
watch(activeSectionId, (next) => {
  if (next !== 'privacy') return
  void loadBlocked()
  if (!privacySettings.value) void loadPrivacy()
})

// 隐私设置：是否允许陌生人直接发送消息（默认关闭；关闭时陌生人在我回复前只能发 1 条）。
const privacySettings = ref<PrivacySettings | null>(null)
const privacyBusy = ref(false)

async function loadPrivacy(): Promise<void> {
  if (privacyBusy.value) return
  privacyBusy.value = true
  try {
    privacySettings.value = await usersApi.privacy()
  } catch {
    showToast('隐私设置加载失败，请稍后重试', 'error')
  } finally {
    privacyBusy.value = false
  }
}

async function savePrivacy(allowStrangerMessages: boolean): Promise<void> {
  if (privacyBusy.value) return
  const previous = privacySettings.value?.allowStrangerMessages ?? false
  privacyBusy.value = true
  privacySettings.value = { allowStrangerMessages }
  try {
    privacySettings.value = await usersApi.updatePrivacy(allowStrangerMessages)
  } catch {
    privacySettings.value = { allowStrangerMessages: previous }
    showToast('隐私设置保存失败，请稍后重试', 'error')
  } finally {
    privacyBusy.value = false
  }
}
// Android 前台服务后台消息提醒：仅原生壳内可用。
const backgroundBusy = ref(false)

const wsState = ref<WsState>(chatWs.state)
let unsubscribeWs: (() => void) | null = null
unsubscribeWs = chatWs.on('statechange', (state) => {
  wsState.value = state
})
onBeforeUnmount(() => {
  unsubscribeWs?.()
})

const savedServerUrl = ref(getServerUrl())
const serverUrlInput = ref(savedServerUrl.value)
const serverMessage = ref('')
const savingServer = ref(false)
const switchingServer = ref(false)
const currentServerLabel = ref(savedServerUrl.value || '与当前页面同源')

const logoutConfirmOpen = ref(false)
const loggingOut = ref(false)

/**
 * 保存服务器地址：
 * - origin 未变化：只断开并按新地址重连，保留登录态；
 * - origin 变化：先隔离旧登录态（断连 → 清令牌/WS 认证 → 清会话/消息缓存 → 回登录页），
 *   新服务器的 HTTP/WS 请求不会带上旧令牌。
 */
function saveServer(): void {
  if (savingServer.value || switchingServer.value) return
  const previousOrigin = resolveServerOrigin()
  const value = serverUrlInput.value.trim()
  if (value.length > 0 && !setServerUrl(value)) {
    serverMessage.value = '地址无效：需以 http:// 或 https:// 开头'
    return
  }
  if (value.length === 0) {
    resetServerUrl()
  }
  serverMessage.value = ''
  savedServerUrl.value = getServerUrl()
  currentServerLabel.value = savedServerUrl.value || '与当前页面同源'
  serverUrlInput.value = savedServerUrl.value
  const nextOrigin = resolveServerOrigin()
  if (previousOrigin !== nextOrigin) {
    void switchServer()
    return
  }
  savingServer.value = true
  if (chatWs.state !== 'idle' && chatWs.state !== 'closed') {
    chatWs.disconnect(1000, 'server url changed')
  }
  chatWs.connect()
  savingServer.value = false
  showToast('服务器地址已保存，正在重新连接', 'success')
}

/** 服务器 origin 变化：断开旧连接、清空旧登录态与缓存，回登录页重新登录（F-34）。 */
async function switchServer(): Promise<void> {
  switchingServer.value = true
  try {
    chatWs.disconnect(1000, 'server switched')
    // 新服务器的 HTTP/WS 请求不得携带旧令牌：清内存令牌与 WS 认证。
    chatWs.setAuth(null, null)
    auth.clearSession()
    conversations.clear()
    friends.clear()
    messages.clear()
    drafts.clear()
    await clearAllData()
    showToast('服务器已切换，请重新登录', 'success')
    await router.replace({ name: 'login', query: { notice: '服务器地址已切换，请重新登录' } })
  } finally {
    switchingServer.value = false
  }
}

/** 断线后手动重连（与全局 ConnectionBanner 的「重试」能力一致）。 */
function reconnect(): void {
  chatWs.connect()
}

const updateChecking = ref(false)
const latestVersion = ref('')
const updateAvailable = ref(false)
const updateMessage = ref('')
const updateArtifact = ref<VersionArtifact | null>(null)
/** 桌面端：双清单一致、可走应用内下载安装（P2 起由主进程判定）。 */
const desktopCanInstall = ref(false)
/** 桌面端：安装包已下载，等待用户确认重启安装。 */
const desktopDownloaded = ref(false)
/** 桌面端：应用内更新不可用时的同源 HTTPS 下载页。 */
const desktopManualUrl = ref('')
const updateDownloading = ref(false)
const updateProgress = ref(0)
let stopUpdateProgress: (() => void) | null = null

function clearUpdateProgressListener(): void {
  stopUpdateProgress?.()
  stopUpdateProgress = null
}

/**
 * 检查更新（F-29）：桌面壳交给主进程按当前服务器检查并可下载安装；
 * 浏览器按当前部署的 Web 构建版本（webVersion）提示刷新；Android 壳按 APK 产物版本提示更新。
 * 三端都只看自己平台的版本，服务端总版本或另一平台升版不得触发误报（2026-11-12）。
 */
async function checkForUpdate(): Promise<void> {
  if (updateChecking.value || updateDownloading.value) return
  updateChecking.value = true
  updateMessage.value = ''
  updateArtifact.value = null
  desktopCanInstall.value = false
  desktopDownloaded.value = false
  desktopManualUrl.value = ''
  try {
    if (isDesktopShell()) {
      const response = await checkDesktopUpdate()
      if (!response.ok || !response.result) {
        updateAvailable.value = false
        updateMessage.value = response.message ?? '检查更新失败，请稍后重试'
        return
      }
      latestVersion.value = response.result.latestVersion
      updateAvailable.value = response.result.available
      desktopCanInstall.value = response.result.canInstall
      desktopManualUrl.value = response.result.manualUrl
      updateMessage.value = !response.result.available
        ? '已是最新版本'
        : response.result.canInstall
          ? `发现新版本 v${response.result.latestVersion}，可下载并安装`
          : `发现新版本 v${response.result.latestVersion}，${response.result.reason ?? '请手动下载'}`
      return
    }

    const manifest = await fetchVersionManifest()
    // 按 Capacitor 原生桥判断 Android，而不是主机名：生产 Web 经 localhost 打开时也是 localhost，
    // 用 isPackagedShell() 会误判成 Android，跳过 webVersion 甚至提示下载 APK。
    if (!isNativeShell()) {
      const web = webUpdateOf(manifest, APP_VERSION)
      latestVersion.value = web.latest
      updateAvailable.value = web.available
      updateMessage.value = web.available
        ? '服务端已部署新的 Web 版本，刷新页面即可获取最新版'
        : '已是最新版本'
      return
    }

    const prompt = updatePromptOf(manifest, APP_VERSION, 'android')
    latestVersion.value = prompt.latest
    updateAvailable.value = prompt.available
    const artifact = platformArtifactOf(manifest, 'android')
    if (prompt.available && artifact && isAndroidUpdaterAvailable()) {
      updateArtifact.value = artifact
      updateMessage.value = `发现新版本 v${prompt.latest}，可下载并安装`
    } else {
      updateMessage.value = prompt.available ? `发现新版本 v${prompt.latest}，请到下载页更新` : '已是最新版本'
    }
  } catch (error) {
    updateAvailable.value = false
    updateMessage.value = friendlyError(error)
  } finally {
    updateChecking.value = false
  }
}

/** 桌面端：下载更新（P2）。下载完成后不自动安装，等用户确认「重启并安装」。 */
async function startDesktopDownload(): Promise<void> {
  if (!desktopCanInstall.value || desktopDownloaded.value || updateDownloading.value) return
  updateDownloading.value = true
  updateProgress.value = 0
  updateMessage.value = '正在下载更新…'
  clearUpdateProgressListener()
  stopUpdateProgress = subscribeDesktopUpdateProgress((progress) => {
    updateProgress.value = progress.percent
  })
  try {
    const downloaded = await downloadDesktopUpdate()
    if (!downloaded.ok) {
      updateMessage.value = downloaded.message ?? '下载更新失败，请稍后重试'
      return
    }
    desktopDownloaded.value = true
    updateMessage.value = '下载完成，点击「重启并安装」完成更新'
  } finally {
    updateDownloading.value = false
    clearUpdateProgressListener()
  }
}

/** 桌面端：主进程校验 SHA-256 后静默安装并重启（P2）。 */
async function confirmDesktopInstall(): Promise<void> {
  if (!desktopDownloaded.value || updateDownloading.value) return
  updateDownloading.value = true
  updateMessage.value = '正在安装，应用将重启…'
  try {
    const installed = await installDesktopUpdate()
    if (!installed.ok) {
      desktopDownloaded.value = false
      updateMessage.value = installed.message ?? '安装更新失败，请重新下载'
    }
  } finally {
    updateDownloading.value = false
  }
}

onBeforeUnmount(() => {
  clearUpdateProgressListener()
})

/** 下载并安装 Android 更新（F-29-05）：插件下载校验后调起系统安装器。 */
async function downloadAndInstallAndroidUpdate(): Promise<void> {
  const artifact = updateArtifact.value
  if (!artifact || updateDownloading.value) return
  updateDownloading.value = true
  updateProgress.value = 0
  updateMessage.value = '正在下载更新，完成后将打开系统安装器…'
  clearUpdateProgressListener()
  stopUpdateProgress = subscribeApkUpdateProgress((progress) => {
    updateProgress.value = progress.percent
  })
  try {
    let absoluteUrl = artifact.url
    try {
      absoluteUrl = new URL(artifact.url, resolveApiBase()).toString()
    } catch {
      // 相对地址无法解析时保持原样，由插件报错。
    }
    const result = await downloadAndInstallApk({
      url: absoluteUrl,
      sha256: artifact.sha256,
      size: artifact.size,
    })
    updateMessage.value = result.ok
      ? '下载完成，请在系统安装器中确认安装（首次需允许「安装未知应用」）'
      : (result.message ?? '下载更新失败，请稍后重试')
  } finally {
    updateDownloading.value = false
    clearUpdateProgressListener()
  }
}

/** 退出登录：自绘弹窗二次确认 → 请求服务端注销（失败也继续）→ 断连清缓存回登录页。 */
async function confirmLogout(): Promise<void> {
  if (loggingOut.value) return
  loggingOut.value = true
  try {
    // access 过期或临近过期时先续期，确保注销请求能撤销当前会话。
    await auth.refreshIfNeeded().catch(() => false)
    if (auth.accessToken) {
      try {
        await authApi.logout()
      } catch {
        // token 已过期/网络异常时服务端会话可能已失效；本地清理照常进行。
      }
    }
  } finally {
    chatWs.disconnect(1000, 'logout')
    auth.clearSession()
    conversations.clear()
    messages.clear()
    void clearAllData()
    logoutConfirmOpen.value = false
    await router.replace({ name: 'login' })
    loggingOut.value = false
  }
}

// ==================== F-13：账号密码与登录设备 ====================

/** 是否已设置密码（null=加载中/未知；来自 GET /api/me 的 hasPassword）。 */
const hasPassword = ref<boolean | null>(null)
const passwordDialogOpen = ref(false)
const passwordSaving = ref(false)
const passwordError = ref('')
const oldPassword = ref('')
const newPasswordInput = ref('')
const confirmPassword = ref('')
const passwordVisible = ref(false)

async function loadPasswordState(): Promise<void> {
  try {
    const profile = await usersApi.me()
    hasPassword.value = profile.hasPassword ?? false
  } catch {
    // 失败时保持未知：不阻塞其它设置项，改密入口仍可点（服务端会再校验）。
    hasPassword.value = null
  }
}

function openPasswordDialog(): void {
  passwordDialogOpen.value = true
  passwordError.value = ''
  oldPassword.value = ''
  newPasswordInput.value = ''
  confirmPassword.value = ''
  passwordVisible.value = false
}

function closePasswordDialog(): void {
  if (passwordSaving.value) return
  passwordDialogOpen.value = false
}

async function submitPasswordChange(): Promise<void> {
  if (passwordSaving.value) return
  const currentHasPassword = hasPassword.value === true
  const formError = changePasswordFormError({
    hasPassword: currentHasPassword,
    oldPassword: oldPassword.value,
    newPassword: newPasswordInput.value,
    confirmPassword: confirmPassword.value,
  })
  if (formError) {
    passwordError.value = formError
    return
  }

  passwordSaving.value = true
  passwordError.value = ''
  try {
    await authApi.changePassword({
      oldPassword: currentHasPassword ? oldPassword.value : undefined,
      newPassword: newPasswordInput.value,
    })
    hasPassword.value = true
    passwordDialogOpen.value = false
    showToast(currentHasPassword ? '密码已修改' : '密码已设置', 'success')
  } catch (error) {
    passwordError.value = friendlyError(error)
  } finally {
    passwordSaving.value = false
  }
}

/** 登录设备列表最多展示的条数（服务端已按最近活跃倒序）。 */
const MAX_VISIBLE_SESSIONS = 5

const sessions = ref<SessionInfo[]>([])
const visibleSessions = computed(() => sessions.value.slice(0, MAX_VISIBLE_SESSIONS))
const sessionsLoading = ref(false)
const sessionsError = ref('')
const sessionsLoaded = ref(false)
const kickingSessionId = ref<string | null>(null)
const kickTarget = ref<SessionInfo | null>(null)

async function loadSessions(force = false): Promise<void> {
  if (sessionsLoading.value || (sessionsLoaded.value && !force)) return
  sessionsLoading.value = true
  sessionsError.value = ''
  try {
    sessions.value = await sessionsApi.list()
    sessionsLoaded.value = true
  } catch (error) {
    sessionsError.value = friendlyError(error)
  } finally {
    sessionsLoading.value = false
  }
}

function askKickSession(session: SessionInfo): void {
  kickTarget.value = session
}

async function confirmKickSession(): Promise<void> {
  const target = kickTarget.value
  if (!target || kickingSessionId.value) return
  kickingSessionId.value = target.sessionId
  try {
    await sessionsApi.kick(target.sessionId)
    kickTarget.value = null
    showToast('已退出该设备', 'success')
    await loadSessions(true)
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    kickingSessionId.value = null
  }
}

// 进入「账号与安全」时懒加载密码状态与登录设备；进入「通知与提醒」时刷新后台提醒实际状态。
watch(activeSectionId, (next) => {
  if (next === 'notifications' && androidBackgroundAvailable) {
    void loadBackgroundStatus()
    return
  }
  if (next !== 'account') return
  void loadPasswordState()
  void loadSessions()
})

/** 切换桌面通知：Web 版先申请浏览器通知权限；被拒绝/不支持时提示且保持关闭。 */
async function toggleDesktopNotifications(): Promise<void> {
  if (notificationBusy.value) return
  if (settings.desktopNotificationsEnabled) {
    settings.setDesktopNotificationsEnabled(false)
    return
  }
  notificationBusy.value = true
  try {
    if (!isDesktopShell()) {
      const permission = await ensureNotificationPermission()
      if (permission !== 'granted') {
        showToast(
          permission === 'denied'
            ? '浏览器已拒绝通知权限，请在站点设置中允许后重试'
            : '当前浏览器不支持系统通知',
          'error',
        )
        return
      }
    }
    settings.setDesktopNotificationsEnabled(true)
    showToast('桌面通知已开启', 'success')
  } finally {
    notificationBusy.value = false
  }
}

/** 开启失败的提示：按权限、系统通知状态与启动前置条件映射，不写成功状态。 */
function backgroundStartFailureMessage(result: BackgroundNotifyStartResult): string {
  if (result.permission === false) return '通知权限未开启'
  switch (result.reason) {
    case 'notifications_disabled':
      return '系统通知已关闭，请在系统设置中开启'
    case 'channel_disabled':
      return '消息通知渠道已关闭，请在系统设置中开启'
    case 'server_unconfigured':
      return '请先配置有效的服务器地址后再开启'
    default:
      return '后台消息提醒开启失败'
  }
}

/**
 * 切换 Android 后台消息提醒：开启时先请求通知权限，再启动原生前台服务；
 * 授权失败或未配置服务器时保持关闭并提示，不写成功状态。
 */
async function toggleAndroidBackgroundNotifications(): Promise<void> {
  if (backgroundBusy.value) return
  if (settings.androidBackgroundNotificationsEnabled) {
    backgroundBusy.value = true
    try {
      await stopBackgroundNotifications()
      settings.setAndroidBackgroundNotificationsEnabled(false)
      backgroundStopped.value = false
      backgroundStatus.value = { running: false, connected: false }
      showToast('后台消息提醒已关闭', 'success')
    } finally {
      backgroundBusy.value = false
    }
    return
  }
  if (!auth.isLoggedIn || !auth.accessToken || !auth.user) {
    showToast('请先登录', 'error')
    return
  }
  backgroundBusy.value = true
  try {
    const result = await startBackgroundNotifications({
      // 原生侧用 OkHttp 直接请求，必须是绝对地址（相对 /api 无法解析）。
      apiBase: resolveAbsoluteApiBase(),
      wsUrl: resolveWsUrl(),
      token: auth.accessToken,
      refreshToken: auth.refreshToken ?? '',
      deviceId: auth.deviceId,
      userId: auth.user.userId,
      // 设置页开关是用户明确操作：服务被终止后允许用户在下次操作时重新开启。
      userInitiated: true,
    })
    if (!result.started) {
      showToast(backgroundStartFailureMessage(result), 'error')
      return
    }
    settings.setAndroidBackgroundNotificationsEnabled(true)
    backgroundStopped.value = false
    showToast('后台消息提醒已开启', 'success')
    // 状态以原生实际连接为准，避免页面写入与真实状态不一致。
    void loadBackgroundStatus()
  } finally {
    backgroundBusy.value = false
  }
}

/** 合并原生状态写入：运行中清除停止态；否则在偏好仍开启时回退，避免页面长期显示过期状态。 */
function applyBackgroundStatus(status: BackgroundNotifyStatus): void {
  backgroundStatusUnknown.value = false
  backgroundStatus.value = status
  if (status.running) {
    backgroundStopped.value = false
    return
  }
  if (settings.androidBackgroundNotificationsEnabled && !backgroundBusy.value) {
    // 服务未运行（被踢/认证失败/超时/系统回收）：偏好回到关闭，需用户在前台重新开启。
    settings.setAndroidBackgroundNotificationsEnabled(false)
    backgroundStopped.value = true
  }
}

/** 读取原生服务的实际状态；读取失败保留未知状态，不把用户偏好改成关闭。 */
async function loadBackgroundStatus(): Promise<void> {
  if (!androidBackgroundAvailable) return
  const status = await getBackgroundNotifyStatus()
  if (status === null) {
    backgroundStatusUnknown.value = true
    return
  }
  applyBackgroundStatus(status)
}

/** 状态未知时的手动重试入口。 */
function retryBackgroundStatus(): void {
  void loadBackgroundStatus()
}

function refreshVisibleNotificationStatus(): void {
  if (document.visibilityState === 'visible') void loadBackgroundStatus()
}

onMounted(() => {
  if (androidBackgroundAvailable) {
    void loadBackgroundStatus()
    backgroundStatusUnsubscribe = subscribeBackgroundStateChange(applyBackgroundStatus)
    document.addEventListener('visibilitychange', refreshVisibleNotificationStatus)
  }
})

onBeforeUnmount(() => {
  backgroundStatusUnsubscribe?.()
  document.removeEventListener('visibilitychange', refreshVisibleNotificationStatus)
  backgroundStatusUnsubscribe = null
})

/** 切换提示音（即时生效并持久化）。 */
function toggleSound(): void {
  settings.setSoundEnabled(!settings.soundEnabled)
}

/** 试听提示音：必须在用户点击回调里调用，满足浏览器自动播放策略。 */
function previewSound(): void {
  playIncomingSound()
}

// F-12：个人资料（头像 + 昵称）。头像先压缩（最长边 512、≤200KB）再上传，暂存 fileId；
// 「保存资料」一次 PATCH 提交变更（昵称/头像任一变化），成功即刷新本机登录用户与会话成员展示。
const PROFILE_AVATAR_MAX_EDGE = 512
const PROFILE_AVATAR_MAX_BYTES = 200 * 1024
const displayNameInput = ref(auth.user?.displayName ?? '')
const avatarFileIdInput = ref<string | null>(auth.user?.avatarFileId ?? null)
const avatarUploading = ref(false)
const profileSaving = ref(false)
const profileError = ref('')
const avatarInputEl = ref<HTMLInputElement | null>(null)

const displayNameLength = ref(displayNameInput.value.trim().length)
/** 是否有未保存的资料改动（昵称 trim 后比较，头像按 fileId 比较）。 */
const profileDirty = ref(false)

function refreshProfileDirty(): void {
  const nameChanged = displayNameInput.value.trim() !== (auth.user?.displayName ?? '')
  const avatarChanged = (avatarFileIdInput.value ?? null) !== (auth.user?.avatarFileId ?? null)
  profileDirty.value = nameChanged || avatarChanged
}

displayNameInput.value = auth.user?.displayName ?? ''
avatarFileIdInput.value = auth.user?.avatarFileId ?? null
displayNameLength.value = displayNameInput.value.trim().length

function onDisplayNameInput(): void {
  displayNameLength.value = displayNameInput.value.trim().length
  refreshProfileDirty()
}

function triggerAvatarPick(): void {
  if (avatarUploading.value || profileSaving.value) return
  avatarInputEl.value?.click()
}

/** 选择头像：校验图片类型 → 压缩 → 上传 → 暂存 fileId（点「保存资料」才写回服务端）。 */
async function onAvatarPicked(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  if (!file.type.startsWith('image/')) {
    showToast('头像仅支持图片文件（png/jpeg/gif/webp）', 'error')
    return
  }

  avatarUploading.value = true
  profileError.value = ''
  try {
    const compressed = await compressImageFile(file, {
      maxEdge: PROFILE_AVATAR_MAX_EDGE,
      targetBytes: PROFILE_AVATAR_MAX_BYTES,
    })
    const uploaded = await filesApi.upload(compressed)
    avatarFileIdInput.value = uploaded.fileId
    refreshProfileDirty()
    showToast('头像已上传，点击「保存资料」生效', 'info')
  } catch (error) {
    profileError.value = friendlyError(error)
  } finally {
    avatarUploading.value = false
  }
}

/** 保存资料：按变更字段组请求（两项都无变化时不发请求）。 */
async function saveProfile(): Promise<void> {
  if (profileSaving.value || avatarUploading.value) return
  const trimmedName = displayNameInput.value.trim()
  if (trimmedName.length < 1 || trimmedName.length > 32) {
    profileError.value = '昵称长度应为 1~32 个字符'
    return
  }

  const patch: { displayName?: string; avatarFileId?: string } = {}
  if (trimmedName !== (auth.user?.displayName ?? '')) patch.displayName = trimmedName
  const nextAvatarFileId = avatarFileIdInput.value ?? undefined
  if (nextAvatarFileId !== (auth.user?.avatarFileId ?? undefined)) {
    if (nextAvatarFileId) patch.avatarFileId = nextAvatarFileId
  }
  if (patch.displayName === undefined && patch.avatarFileId === undefined) {
    profileDirty.value = false
    return
  }

  profileSaving.value = true
  profileError.value = ''
  try {
    const profile = await authApi.updateProfile(patch)
    auth.applyProfile({
      userId: profile.userId,
      email: profile.email,
      displayName: profile.displayName,
      avatarFileId: profile.avatarFileId,
      role: profile.role,
    })
    conversations.patchSelfProfile({
      displayName: profile.displayName,
      avatarFileId: profile.avatarFileId,
    })
    displayNameInput.value = profile.displayName
    avatarFileIdInput.value = profile.avatarFileId ?? null
    displayNameLength.value = profile.displayName.trim().length
    refreshProfileDirty()
    showToast('资料已更新', 'success')
  } catch (error) {
    profileError.value = friendlyError(error)
  } finally {
    profileSaving.value = false
  }
}

  return {
router,
  auth,
  conversations,
  messages,
  settings,
  friends,
  drafts,
  fontSizeOptions,
  densityOptions,
  SECTIONS,
  WS_STATE_LABELS,
  isNarrowAtMount,
  activeSectionId,
  currentSection,
  contentEl,
  indexEl,
  androidBackgroundAvailable,
  backgroundStatus,
  backgroundStopped,
  backgroundStatusUnknown,
  backgroundStatusUnsubscribe,
  backgroundStatusText,
  showDownloadEntry,
  notificationBusy,
  blockedUsers,
  blockedLoading,
  unblockingId,
  privacySettings,
  privacyBusy,
  backgroundBusy,
  wsState,
  unsubscribeWs,
  savedServerUrl,
  serverUrlInput,
  serverMessage,
  savingServer,
  switchingServer,
  currentServerLabel,
  logoutConfirmOpen,
  loggingOut,
  updateChecking,
  latestVersion,
  updateAvailable,
  updateMessage,
  updateArtifact,
  desktopCanInstall,
  desktopDownloaded,
  desktopManualUrl,
  updateDownloading,
  updateProgress,
  stopUpdateProgress,
  hasPassword,
  passwordDialogOpen,
  passwordSaving,
  passwordError,
  oldPassword,
  newPasswordInput,
  confirmPassword,
  passwordVisible,
  MAX_VISIBLE_SESSIONS,
  sessions,
  visibleSessions,
  sessionsLoading,
  sessionsError,
  sessionsLoaded,
  kickingSessionId,
  kickTarget,
  PROFILE_AVATAR_MAX_EDGE,
  PROFILE_AVATAR_MAX_BYTES,
  displayNameInput,
  avatarFileIdInput,
  avatarUploading,
  profileSaving,
  profileError,
  avatarInputEl,
  displayNameLength,
  profileDirty,
  openSection,
  goBackToIndex,
  loadBlocked,
  unblockUser,
  loadPrivacy,
  savePrivacy,
  saveServer,
  switchServer,
  reconnect,
  clearUpdateProgressListener,
  checkForUpdate,
  startDesktopDownload,
  confirmDesktopInstall,
  downloadAndInstallAndroidUpdate,
  confirmLogout,
  loadPasswordState,
  openPasswordDialog,
  closePasswordDialog,
  submitPasswordChange,
  loadSessions,
  askKickSession,
  confirmKickSession,
  toggleDesktopNotifications,
  backgroundStartFailureMessage,
  toggleAndroidBackgroundNotifications,
  applyBackgroundStatus,
  loadBackgroundStatus,
  retryBackgroundStatus,
  toggleSound,
  previewSound,
  refreshProfileDirty,
  onDisplayNameInput,
  triggerAvatarPick,
  onAvatarPicked,
  saveProfile
  }
}
