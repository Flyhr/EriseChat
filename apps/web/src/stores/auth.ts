import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, setAccessTokenProvider, setSessionRefresher } from '../core/http'
import { clearBlobCache } from '../core/blobCache'
import { readStorage, removeStorage, writeStorage } from '../core/safeStorage'
import { authApi, type AuthUser } from '../api/auth'

/** deviceId localStorage key（与 core/ws.ts 共用同一 key，保证 REST 会话与 WS auth 设备标识一致）。 */
const DEVICE_ID_STORAGE_KEY = 'erisechat.deviceId'
/** 登录态持久化 key：内部信任模型下允许存 localStorage（token 不写日志、不打印）。 */
const SESSION_STORAGE_KEY = 'erisechat.session'
/** access 剩余有效期低于该值时提前续期（默认 JWT 3 天，避免频繁刷新）。 */
const REFRESH_LEAD_MS = 60 * 60 * 1000

interface StoredSession {
  accessToken: string
  /** 过期时间（UTC 毫秒） */
  expiresAt: number
  user: AuthUser
  /** 刷新令牌（旧版本存储没有该字段，读取时按不可用处理） */
  refreshToken?: string
  /** 刷新令牌过期时间（UTC 毫秒） */
  refreshExpiresAt?: number
}

/** 读取或生成稳定的设备标识（同一设备重连复用，protocol.md §4.1）。 */
function readOrCreateDeviceId(): string {
  const existing = readStorage(DEVICE_ID_STORAGE_KEY)
  if (existing) return existing
  const created = `web-${crypto.randomUUID()}`
  if (!writeStorage(DEVICE_ID_STORAGE_KEY, created)) {
    // 隐私模式等场景 localStorage 不可用：退化为固定值，不阻塞使用。
    return 'web-unknown'
  }
  return created
}

/** 清空持久化登录态（不抛异常）。 */
function clearStoredSession(): void {
  removeStorage(SESSION_STORAGE_KEY)
}

interface StoredSessionOwner {
  accessToken: string
  refreshToken?: string
}

/** 读取 localStorage 中当前会话的归属标识；不存在或结构非法返回 null。 */
function readStoredOwner(): StoredSessionOwner | null {
  const raw = readStorage(SESSION_STORAGE_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof parsed !== 'object' || parsed === null) return null
    if (typeof parsed.accessToken !== 'string' || parsed.accessToken.length === 0) return null
    return {
      accessToken: parsed.accessToken,
      refreshToken:
        typeof parsed.refreshToken === 'string' && parsed.refreshToken.length > 0
          ? parsed.refreshToken
          : undefined,
    }
  } catch {
    return null
  }
}

/**
 * 当前存储是否仍属于本标签页会话：同会话其它标签页并发刷新会写入同一个 refreshToken，
 * accessToken 不同但 refreshToken 相同仍视为同一会话；被同设备重新登录替换后两者都不同。
 */
function storedSessionMatches(
  stored: StoredSessionOwner,
  ownerAccessToken: string | null,
  ownerRefreshToken: string | null,
): boolean {
  if (ownerAccessToken !== null && stored.accessToken === ownerAccessToken) return true
  return ownerRefreshToken !== null && stored.refreshToken === ownerRefreshToken
}

function storageBelongsTo(ownerAccessToken: string | null, ownerRefreshToken: string | null): boolean {
  const stored = readStoredOwner()
  return stored === null || storedSessionMatches(stored, ownerAccessToken, ownerRefreshToken)
}

/** 仅当存储仍存在且属于本会话时才写回，避免其它标签页注销清理后旧标签页把旧会话写回存储。 */
function canPersistStoredSession(ownerAccessToken: string | null, ownerRefreshToken: string | null): boolean {
  const stored = readStoredOwner()
  return stored !== null && storedSessionMatches(stored, ownerAccessToken, ownerRefreshToken)
}

/** 从 localStorage 恢复登录态；access 未过期或 refresh 仍有效时保留，否则清空并返回 null。 */
function readStoredSession(): StoredSession | null {
  try {
    const raw = readStorage(SESSION_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof parsed !== 'object' || parsed === null) {
      clearStoredSession()
      return null
    }
    const token = parsed.accessToken
    const expiresAtMs = parsed.expiresAt
    const storedUser = parsed.user
    if (typeof token !== 'string' || token.length === 0 || typeof expiresAtMs !== 'number') {
      clearStoredSession()
      return null
    }
    if (
      typeof storedUser !== 'object' ||
      storedUser === null ||
      typeof (storedUser as { userId?: unknown }).userId !== 'string'
    ) {
      clearStoredSession()
      return null
    }
    const storedRefreshToken =
      typeof parsed.refreshToken === 'string' && parsed.refreshToken.length > 0
        ? parsed.refreshToken
        : undefined
    const storedRefreshExpiresAt =
      typeof parsed.refreshExpiresAt === 'number' && Number.isFinite(parsed.refreshExpiresAt)
        ? parsed.refreshExpiresAt
        : undefined
    const now = Date.now()
    const accessValid = expiresAtMs > now
    const refreshValid =
      storedRefreshToken !== undefined &&
      storedRefreshExpiresAt !== undefined &&
      storedRefreshExpiresAt > now
    if (!accessValid && !refreshValid) {
      clearStoredSession()
      return null
    }
    return {
      accessToken: token,
      expiresAt: expiresAtMs,
      user: storedUser as AuthUser,
      ...(storedRefreshToken !== undefined ? { refreshToken: storedRefreshToken } : {}),
      ...(storedRefreshExpiresAt !== undefined ? { refreshExpiresAt: storedRefreshExpiresAt } : {}),
    }
  } catch {
    clearStoredSession()
    return null
  }
}

// 登录态（M2-02：token/user/expiresAt 持久化到 localStorage，启动时恢复并校验过期；
// 401 由 core/http 回调 → 应用入口清会话并跳 /login）。
export const useAuthStore = defineStore('auth', () => {
  const restored = readStoredSession()
  const accessToken = ref<string | null>(restored?.accessToken ?? null)
  const user = ref<AuthUser | null>(restored?.user ?? null)
  const expiresAt = ref<number>(restored?.expiresAt ?? 0)
  const refreshToken = ref<string | null>(restored?.refreshToken ?? null)
  const refreshExpiresAt = ref<number>(restored?.refreshExpiresAt ?? 0)
  /** 本机稳定设备标识（注册/登录/WS auth 复用；已持久化）。 */
  const deviceId = ref<string>(readOrCreateDeviceId())
  let refreshPromise: Promise<boolean> | null = null

  // access 与 refresh 任一仍可用即已登录；与启动恢复、refreshSession 的清理条件一致。
  const isLoggedIn = computed(
    () =>
      accessToken.value !== null &&
      (expiresAt.value > Date.now() ||
        (refreshToken.value !== null && refreshExpiresAt.value > Date.now())),
  )
  const isAdmin = computed(() => user.value?.role === 'admin')

  function sessionPayload(): StoredSession | null {
    if (accessToken.value === null || user.value === null) return null
    return {
      accessToken: accessToken.value,
      expiresAt: expiresAt.value,
      user: user.value,
      ...(refreshToken.value !== null ? { refreshToken: refreshToken.value } : {}),
      ...(refreshExpiresAt.value > 0 ? { refreshExpiresAt: refreshExpiresAt.value } : {}),
    }
  }

  /** 写入失败（localStorage 不可用）时仅保留内存态；刷新后需重新登录。 */
  function persistSession(): void {
    const payload = sessionPayload()
    if (payload) writeStorage(SESSION_STORAGE_KEY, JSON.stringify(payload))
  }

  function setSession(
    token: string,
    nextUser: AuthUser,
    expiresAtMs: number,
    nextRefreshToken: string | null = null,
    nextRefreshExpiresAtMs = 0,
  ): void {
    accessToken.value = token
    user.value = nextUser
    expiresAt.value = expiresAtMs
    refreshToken.value = nextRefreshToken
    refreshExpiresAt.value = nextRefreshExpiresAtMs
    // 新登录不再复用上一会话仍在途的刷新任务。
    refreshPromise = null
    persistSession()
  }

  /** F-12：资料更新后写回内存与持久化登录态（token/过期时间不变）。 */
  function applyProfile(nextUser: AuthUser): void {
    user.value = { ...nextUser }
    if (accessToken.value === null || expiresAt.value <= 0) return
    // 存储已被其它标签页的新登录替换或注销清理时不写回，避免旧标签页恢复旧会话。
    if (canPersistStoredSession(accessToken.value, refreshToken.value)) persistSession()
  }

  /** 只清属于本标签页的持久化会话；已被同设备新登录替换的旧标签页不得删除新存储。 */
  function clearOwnedStoredSession(): void {
    if (accessToken.value === null) return
    if (storageBelongsTo(accessToken.value, refreshToken.value)) clearStoredSession()
  }

  function clearSession(): void {
    // 先按本标签页持有的会话判断归属，再清内存。
    clearOwnedStoredSession()
    accessToken.value = null
    user.value = null
    expiresAt.value = 0
    refreshToken.value = null
    refreshExpiresAt.value = 0
    refreshPromise = null
    // 退出登录/被踢/切换账号：释放鉴权图片的 blob URL，避免新账号看到上一账号内容（M3-07）。
    clearBlobCache()
  }

  /** 刷新令牌被服务端明确拒绝（401 等 4xx，不含超时/限流）；其余 dns/网络/5xx 属暂时性错误。 */
  function isRefreshRejected(error: unknown): boolean {
    return (
      error instanceof ApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429
    )
  }

  async function runRefreshSession(): Promise<boolean> {
    const tokenAtStart = accessToken.value
    const refreshTokenAtStart = refreshToken.value
    const refreshExpiresAtAtStart = refreshExpiresAt.value
    const userAtStart = user.value
    if (tokenAtStart === null || userAtStart === null) {
      clearSession()
      return false
    }
    if (refreshTokenAtStart === null || refreshExpiresAtAtStart <= Date.now()) {
      // 没有可用的 refresh：按明确失效清掉本标签页仍持有的会话。
      clearSession()
      return false
    }
    try {
      const result = await authApi.refreshTokens({
        refreshToken: refreshTokenAtStart,
        deviceId: deviceId.value,
      })
      // 刷新期间本标签页已退出或切换账号：不得用旧响应覆盖新的登录态。
      if (accessToken.value !== tokenAtStart || refreshToken.value !== refreshTokenAtStart) {
        return false
      }
      accessToken.value = result.accessToken
      expiresAt.value = result.expiresAt
      refreshToken.value = result.refreshToken || refreshTokenAtStart
      refreshExpiresAt.value = result.refreshExpiresAt
      user.value = userAtStart
      // 同浏览器其它标签页已写入新登录会话或注销清理时只更新本标签页内存，不写回旧会话存储。
      if (canPersistStoredSession(tokenAtStart, refreshTokenAtStart)) persistSession()
      return true
    } catch (error) {
      // 网络/5xx/超时等暂时性错误：保留 refreshToken 与会话，交给下次定时或请求重试。
      if (!isRefreshRejected(error)) throw error
      // 明确失效：只清理仍属于本标签页的会话（被替换的旧标签页只清内存，保留新登录存储）。
      if (accessToken.value === tokenAtStart && refreshToken.value === refreshTokenAtStart) {
        clearSession()
      }
      return false
    }
  }

  /** 单飞刷新：并发调用复用同一个 Promise，避免同一标签页重复请求 /auth/refresh。 */
  function refreshSession(): Promise<boolean> {
    if (refreshPromise) return refreshPromise
    const task = runRefreshSession().finally(() => {
      if (refreshPromise === task) refreshPromise = null
    })
    refreshPromise = task
    return task
  }

  /** 启动/定时/回到前台时调用：access 临近过期且 refresh 可用才刷新，否则不发请求。 */
  function refreshIfNeeded(): Promise<boolean> {
    const now = Date.now()
    if (accessToken.value === null) return Promise.resolve(false)
    const refreshUsable = refreshToken.value !== null && refreshExpiresAt.value > now
    if (!refreshUsable || expiresAt.value - now > REFRESH_LEAD_MS) return Promise.resolve(false)
    return refreshSession()
  }

  // core/http 通过 provider 读取 token，避免 core 反向依赖 store（project-overview.md §10）。
  setAccessTokenProvider(() => accessToken.value)
  // 普通接口 401 时由 core/http 调用单飞刷新；返回 false 表示本标签页会话已明确失效。
  setSessionRefresher(refreshSession)

  return {
    accessToken,
    user,
    expiresAt,
    refreshToken,
    refreshExpiresAt,
    deviceId,
    isLoggedIn,
    isAdmin,
    setSession,
    applyProfile,
    clearSession,
    refreshSession,
    refreshIfNeeded,
  }
})
