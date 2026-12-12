import { computed, ref, toRaw } from 'vue'
import { defineStore } from 'pinia'
import type { Conversation, Message } from '../types/frames'
import { conversationsApi } from '../api/conversations'
import { sortConversations } from '../core/conversationSort'
import { chatWs } from '../core/ws'
import { unreadCount } from '../core/sync'
import { deleteRecord, getConversations, saveConversation, STORE_CONVERSATIONS } from '../core/db'
import { readStorage, removeStorage, writeStorage } from '../core/safeStorage'
import { syncBackgroundConversations } from '../core/backgroundNotifications'
import { useAuthStore } from './auth'

/** 本地已读游标持久化 key：用于页面内即时展示与服务端上报兜底；服务端 last_read_seq 是事实源（read.update）。 */
const READ_SEQ_STORAGE_KEY = 'erisechat.readSeq'

/** 被移出/退出群聊后的缓存清理回调（messages store 注册；避免两个 store 循环 import）。 */
type ConversationRemovedHandler = (conversationId: string) => void

function readStoredReadSeq(): Record<string, number> {
  try {
    const raw = readStorage(READ_SEQ_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, unknown> | null
    if (typeof parsed !== 'object' || parsed === null) return {}
    const result: Record<string, number> = {}
    for (const [conversationId, seq] of Object.entries(parsed)) {
      if (typeof seq === 'number' && Number.isFinite(seq) && seq > 0) result[conversationId] = seq
    }
    return result
  } catch {
    return {}
  }
}

function persistReadSeq(map: Record<string, number>): void {
  // 存储不可用（隐私模式等）时仅内存记录，不影响使用。
  writeStorage(READ_SEQ_STORAGE_KEY, JSON.stringify(map))
}

/** 把会话快照写入 IndexedDB（只做缓存，不改变服务端事实源）。 */
function persistConversations(conversations: readonly Conversation[]): void {
  for (const conversation of conversations) {
    void saveConversation(conversation).catch(() => {
      // 缓存写入失败不影响主流程（下一次加载会重试）。
    })
  }
}

// 会话列表状态：按 conversationId upsert 合并（conv.updated 推送 / 本地新建共用），
// 展示顺序由 sorted 统一计算（最近消息时间倒序，无消息按创建时间）。
export const useConversationsStore = defineStore('conversations', () => {
  const items = ref<Conversation[]>([])
  const loading = ref(false)
  /** 是否已成功从服务端加载过列表（避免重复拉取；强制刷新用 load(true)）。 */
  const loaded = ref(false)
  /** 本地已读游标，用于即时清零与断线补报。 */
  const lastReadSeqByConversation = ref<Record<string, number>>(readStoredReadSeq())
  /** 单聊只有一位对端；实时回执可能在首个会话快照之前到达。 */
  const peerReadSeq = new Map<string, number>()
  /** 最近一次收到 removedConversationIds 的会话（Chat 页据此跳回 /chat 并提示；消费后调用 clearRemovedNotice 清空）。 */
  const lastRemovedConversationId = ref<string | null>(null)
  /** 最近一批被移出/退出的会话 ID（同一帧可能包含多个）。 */
  const removedConversationIds = ref<string[]>([])
  /** 当前正在查看的会话（Chat 页监听路由写入；提示音/通知据此判断是否正在看该会话）。 */
  const activeConversationId = ref<string | null>(null)
  const removedHandlers: ConversationRemovedHandler[] = []
  let unsubscribeFrame: (() => void) | null = null
  let unsubscribeState: (() => void) | null = null
  let cacheRestored = false
  /** 已收到服务端数据的会话 id（REST 列表或 conv.updated）；IndexedDB 缓存快照不算，冷启动清标记需以服务端结果为准。 */
  const serverSyncedIds = ref<Record<string, true>>({})

  /** 展示顺序（F-10）：置顶优先，组内按最近消息时间倒序（core/conversationSort 纯函数）。 */
  const sorted = computed(() => sortConversations(items.value))

  /** 较迟返回的 REST 或推送快照不能用旧摘要和未读数覆盖新状态，单聊回执单独取最大值。 */
  function mergeSnapshot(snapshot: Conversation, current?: Conversation): Conversation {
    const stale = current && (snapshot.lastSeq < current.lastSeq ||
      (snapshot.lastSeq === current.lastSeq && snapshot.lastReadSeq < current.lastReadSeq))
    const conversation = stale ? toRaw(current) : snapshot
    if (conversation.type !== 'direct') return conversation
    const id = conversation.conversationId
    const latest = Math.max(peerReadSeq.get(id) ?? -1, snapshot.peerReadSeq ?? -1)
    if (latest < 0) return conversation
    peerReadSeq.set(id, latest)
    return conversation.peerReadSeq === latest ? conversation : { ...conversation, peerReadSeq: latest }
  }

  // 列表行与总角标按同一份快照查找，避免每一行都重新遍历整个会话列表。
  const conversationsById = computed(() => new Map(items.value.map((item) => [item.conversationId, item])))

  function upsert(conversations: readonly Conversation[]): void {
    if (conversations.length === 0) return
    const byId = new Map(conversationsById.value)
    const updates = conversations.map((item) => mergeSnapshot(item, byId.get(item.conversationId)))
    for (const conversation of updates) byId.set(conversation.conversationId, conversation)
    items.value = [...byId.values()]
    persistConversations(updates)
  }

  function markServerSynced(conversations: readonly Conversation[]): void {
    if (conversations.length === 0) return
    const next = { ...serverSyncedIds.value }
    for (const conversation of conversations) next[conversation.conversationId] = true
    serverSyncedIds.value = next
  }

  /** 冷启动缓存快照不代表服务端事实；进入会话清除「标为未读」需等该会话收到首个服务端结果。 */
  function isServerSynced(conversationId: string): boolean {
    return serverSyncedIds.value[conversationId] === true
  }

  function getById(conversationId: string): Conversation | undefined {
    return conversationsById.value.get(conversationId)
  }

  /**
   * F-12：本机资料（昵称/头像）更新后，同步所有会话 members 中自己的条目，
   * 让会话列表/群成员面板/消息发送者名立即刷新；不写服务端、不广播（服务端仍是事实源）。
   */
  function patchSelfProfile(patch: { displayName?: string; avatarFileId?: string }): void {
    const selfUserId = useAuthStore().user?.userId
    if (!selfUserId) return
    if (patch.displayName === undefined && patch.avatarFileId === undefined) return

    let anyChanged = false
    const nextItems = items.value.map((conversation) => {
      let changed = false
      const members = conversation.members.map((member) => {
        if (member.userId !== selfUserId) return member
        const nextDisplayName = patch.displayName !== undefined ? patch.displayName : member.displayName
        const nextAvatarFileId = patch.avatarFileId !== undefined ? patch.avatarFileId : member.avatarFileId
        if (nextDisplayName === member.displayName && nextAvatarFileId === member.avatarFileId) return member
        changed = true
        return { ...member, displayName: nextDisplayName, avatarFileId: nextAvatarFileId }
      })
      if (!changed) return conversation
      anyChanged = true
      return { ...conversation, members }
    })
    if (anyChanged) items.value = nextItems
  }

  /** 会话未读数以服务端按收件人统计的 unread 为准。 */
  function unreadOf(conversationId: string): number {
    const conversation = getById(conversationId)
    if (!conversation) return 0
    const localRead = lastReadSeqByConversation.value[conversationId] ?? 0
    return unreadCount(conversation.unread, conversation.lastSeq, Math.max(localRead, conversation.lastReadSeq))
  }

  /**
   * 全部会话的未读总数（F-02）：左导航徽标与桌面托盘/任务栏指示共用。
   * 逐会话复用 unreadOf（服务端 last_read_seq 与本地游标取较大值），不使用未读消息明细。
   */
  const totalUnread = computed(() => {
    let total = 0
    for (const conversation of items.value) {
      total += unreadOf(conversation.conversationId)
    }
    return total
  })

  /**
   * 标记会话已读（打开会话/在会话内收到新消息时调用）：更新本地游标用于即时展示，
   * 并上报服务端 read.update（protocol.md §4.6）——服务端 last_read_seq 是事实源，
   * 重新登录/换设备后未读数以它为准（否则每次登录都会把历史消息算成未读）。
   */
  function markRead(conversationId: string, seq: number): void {
    if (!Number.isFinite(seq) || seq <= 0) return
    if (seq <= (lastReadSeqByConversation.value[conversationId] ?? 0)) return
    lastReadSeqByConversation.value = {
      ...lastReadSeqByConversation.value,
      [conversationId]: seq,
    }
    persistReadSeq(lastReadSeqByConversation.value)
    reportReadSeq(conversationId, seq)
  }

  /**
   * 上报已读游标到服务端（M3-05 read.update）：连接未认证时静默跳过，
   * 认证成功后的 flushReadSeq 会补报，不阻塞页面交互。
   */
  function reportReadSeq(conversationId: string, seq: number): void {
    if (chatWs.state !== 'authed') return
    chatWs.send({ type: 'read.update', conversationId, lastReadSeq: seq })
  }

  /**
   * 认证成功（首次/重连）后补报：把本地领先服务端快照的已读游标逐个上报一次，
   * 覆盖「上报时连接尚未认证 / 已读后断线重连」的场景。
   */
  function flushReadSeq(): void {
    if (chatWs.state !== 'authed') return
    for (const [conversationId, seq] of Object.entries(lastReadSeqByConversation.value)) {
      const conversation = getById(conversationId)
      if (!conversation) continue
      if (seq > (conversation.lastReadSeq ?? 0)) {
        chatWs.send({ type: 'read.update', conversationId, lastReadSeq: seq })
      }
    }
  }

  /** 分别同步本人其他设备的阅读进度和单聊对方的回执。 */
  function handleReadUpdated(conversationId: string, userId: string, lastReadSeq: number): void {
    if (!conversationId || !userId || !Number.isFinite(lastReadSeq)) return
    // 多端已读（F-22）：本人其他连接推进的已读游标同步到本端，只增不减并持久化（不再上报，避免循环）。
    if (userId === useAuthStore().user?.userId) {
      if (lastReadSeq <= (lastReadSeqByConversation.value[conversationId] ?? 0)) return
      lastReadSeqByConversation.value = {
        ...lastReadSeqByConversation.value,
        [conversationId]: lastReadSeq,
      }
      persistReadSeq(lastReadSeqByConversation.value)
      return
    }
    if (lastReadSeq <= (peerReadSeq.get(conversationId) ?? 0)) return
    peerReadSeq.set(conversationId, lastReadSeq)
    const conversation = getById(conversationId)
    if (conversation?.type === 'direct') {
      conversation.peerReadSeq = lastReadSeq
      persistConversations([toRaw(conversation)])
    }
  }

  /** 缺少单聊对方游标时隐藏回执，避免误报未读。 */
  function peerReadSeqOf(conversationId: string, userId: string): number | undefined {
    const conversation = getById(conversationId)
    if (conversation?.type !== 'direct' || userId === useAuthStore().user?.userId) return undefined
    return conversation.members.some((member) => member.userId === userId) ? conversation.peerReadSeq : undefined
  }

  /**
   * 会话已读水位：本地游标与服务端 last_read_seq 取较大值。
   * 换设备/清缓存后本地游标为 0，只有合并服务端水位才不会把已读消息重新当成未读；
   * 同时用于判断是否值得再次上报（避免重复 read.update）。
   */
  function readSeqOf(conversationId: string): number {
    const local = lastReadSeqByConversation.value[conversationId] ?? 0
    const server = getById(conversationId)?.lastReadSeq ?? 0
    return Math.max(local, server)
  }

  /**
   * 收到一条新消息后更新会话摘要（列表预览/排序用）：
   * 仅更新已在列表中的会话；只有 seq 更大的消息才更新 lastMessage（补拉到的旧消息不覆盖最新消息，M3-00 N5）。
   */
  function applyMessage(conversationId: string, message: Message): void {
    const index = items.value.findIndex((item) => item.conversationId === conversationId)
    if (index < 0) return
    const current = items.value[index]
    if (message.seq <= current.lastSeq) return
    // message.new 先于 conv.updated 时沿用当前显示计数，防止已清零的旧角标短暂重现。
    const next: Conversation = {
      ...toRaw(current),
      unread: unreadOf(conversationId),
      lastSeq: message.seq,
      lastMessage: toRaw(message),
    }
    items.value[index] = next
    persistConversations([next])
  }

  /**
   * 启动/刷新时从 IndexedDB 恢复会话快照（先渲染缓存，再由 load() 拉服务端最新列表）。
   * 只恢复、不改变 loaded 标记，因此随后的 load() 仍会请求服务端。
   */
  async function restoreFromCache(): Promise<void> {
    if (cacheRestored) return
    cacheRestored = true
    try {
      const cached = await getConversations()
      if (cached.length > 0 && items.value.length === 0) {
        items.value = cached.map((item) => mergeSnapshot(item))
      }
    } catch (error) {
      console.warn('[conversations] 读取本地缓存失败', error)
    }
  }

  /** 注册「会话被移出/退出」的缓存清理回调（messages store 在初始化时注册一次）。 */
  function onConversationRemoved(handler: ConversationRemovedHandler): void {
    if (!removedHandlers.includes(handler)) removedHandlers.push(handler)
  }

  /**
   * 处理 conv.updated.removedConversationIds（protocol.md §4.5）：
   * 从列表移除、清本地已读游标与 IndexedDB 会话缓存，并通知 messages store 清消息缓存；
   * 记录 lastRemovedConversationId 供 Chat 页跳转/提示。
   */
  function handleRemovedConversations(conversationIds: readonly string[]): void {
    const removed = conversationIds.filter(
      (conversationId) => typeof conversationId === 'string' && conversationId.length > 0,
    )
    if (removed.length === 0) return

    const removedSet = new Set(removed)
    items.value = items.value.filter((item) => !removedSet.has(item.conversationId))

    const nextReadSeq = { ...lastReadSeqByConversation.value }
    for (const conversationId of removed) delete nextReadSeq[conversationId]
    lastReadSeqByConversation.value = nextReadSeq
    persistReadSeq(nextReadSeq)

    for (const conversationId of removed) {
      peerReadSeq.delete(conversationId)
      void deleteRecord(STORE_CONVERSATIONS, conversationId).catch(() => {
        // 缓存删除失败不影响主流程（下次全量加载会覆盖）。
      })
    }

    removedConversationIds.value = removed
    lastRemovedConversationId.value = removed[removed.length - 1] ?? null

    for (const conversationId of removed) {
      for (const handler of removedHandlers) {
        try {
          handler(conversationId)
        } catch (error) {
          console.warn('[conversations] 清理被移除会话缓存失败', error)
        }
      }
    }
  }

  /** 清除「被移出/退出」提示状态（Chat 页处理完跳转后调用）。 */
  function clearRemovedNotice(): void {
    lastRemovedConversationId.value = null
    removedConversationIds.value = []
  }

  /** 从服务端加载当前用户会话列表（幂等：已加载且非强制时直接返回）。 */
  async function load(force = false): Promise<void> {
    if (loading.value) return
    if (loaded.value && !force) return
    loading.value = true
    try {
      const list = await conversationsApi.list()
      const snapshots = list.map((item) => mergeSnapshot(item, getById(item.conversationId)))
      items.value = snapshots
      markServerSynced(list)
      loaded.value = true
      persistConversations(snapshots)
    } finally {
      loading.value = false
    }
  }

  /**
   * 与指定用户发起单聊（服务端按 direct_key 去重，已存在时返回原会话）。
   * 成功后写入列表；sorted 按时间排序，新会话自然置顶。
   */
  async function createDirect(userId: string): Promise<Conversation> {
    const conversation = await conversationsApi.create({ type: 'direct', memberIds: [userId] })
    upsert([conversation])
    return conversation
  }

  /** 创建群聊（M3-08）：成功后写入列表并返回会话（调用方负责跳转）。 */
  async function createGroup(title: string, memberIds: string[]): Promise<Conversation> {
    const conversation = await conversationsApi.createGroup(title, memberIds)
    upsert([conversation])
    return conversation
  }

  /**
   * 订阅 WS `conv.updated`：会话信息变化时 upsert；被移出/退出时按 removedConversationIds 清理
   * （protocol.md §4.5；重复调用只注册一次）。
   */
  function subscribeRealtime(): () => void {
    if (unsubscribeFrame !== null) return unsubscribeFrame
    unsubscribeFrame = chatWs.on('frame', (frame) => {
      // 单聊对端回执及本人跨端已读同步。
      if (frame.type === 'read.updated') {
        handleReadUpdated(frame.conversationId, frame.userId, frame.lastReadSeq)
        return
      }
      if (frame.type !== 'conv.updated') return
      if (frame.removedConversationIds && frame.removedConversationIds.length > 0) {
        handleRemovedConversations(frame.removedConversationIds)
      }
      markServerSynced(frame.conversations)
      upsert(frame.conversations)
    })
    // 认证成功（首次/重连）后补报已读游标，避免服务端 last_read_seq 长期滞后导致重新登录误报未读。
    unsubscribeState = chatWs.on('statechange', (state) => {
      if (state === 'authed') flushReadSeq()
    })
    return unsubscribeFrame
  }

  function clear(): void {
    items.value = []
    loaded.value = false
    cacheRestored = false
    serverSyncedIds.value = {}
    // 清除本地已读游标（含 localStorage），避免账号切换后沿用上一位用户的已读状态（M3-00）。
    lastReadSeqByConversation.value = {}
    peerReadSeq.clear()
    lastRemovedConversationId.value = null
    removedConversationIds.value = []
    activeConversationId.value = null
    removeStorage(READ_SEQ_STORAGE_KEY)
    if (unsubscribeFrame) {
      unsubscribeFrame()
      unsubscribeFrame = null
    }
    if (unsubscribeState) {
      unsubscribeState()
      unsubscribeState = null
    }
  }

  /** 当前用户是否对该会话免打扰（F-10）；未加载/未设置时为 false。 */
  function isMuted(conversationId: string): boolean {
    return getById(conversationId)?.muted === true
  }

  /**
   * 更新当前用户的会话成员设置（F-10）：PATCH 服务端后以响应更新 store。
   * 服务端不广播该设置；失败时抛出 ApiError 由调用方提示。
   */
  async function setMemberSettings(
    conversationId: string,
    settings: { pinned?: boolean; muted?: boolean; markedUnread?: boolean },
  ): Promise<Conversation> {
    const updated = await conversationsApi.updateMemberSettings(conversationId, settings)
    upsert([updated])
    if (settings.muted !== undefined) {
      // 免打扰直接影响原生通知决策：复用插件入口同步已确认的会话状态（不影响其它字段）。
      syncBackgroundConversations([
        {
          conversationId: updated.conversationId,
          title: updated.title,
          muted: updated.muted ?? false,
          members: updated.members.map((member) => ({
            userId: member.userId,
            displayName: member.displayName,
          })),
        },
      ])
    }
    return updated
  }

  /**
   * 打开会话时自动清除「标为未读」个人标记（F-10 扩展）：只 PATCH markedUnread=false，
   * 不推进 last_read_seq、不撤销对端已读回执；失败静默（下次打开仍可清除）。
   */
  async function clearMarkedUnread(conversationId: string): Promise<void> {
    const conversation = getById(conversationId)
    if (!conversation?.markedUnread) return
    try {
      const updated = await conversationsApi.updateMemberSettings(conversationId, {
        markedUnread: false,
      })
      upsert([updated])
    } catch {
      // 打开会话属于被动清理：失败不阻塞阅读，保留标记等待下次重试。
    }
  }

  /** Chat 页监听路由变化时写入，供 messages store 判断提示音/通知是否需要提醒。 */
  function setActiveConversation(conversationId: string | null): void {
    activeConversationId.value = conversationId
  }

  return {
    items,
    sorted,
    loading,
    loaded,
    activeConversationId,
    lastRemovedConversationId,
    removedConversationIds,
    upsert,
    applyMessage,
    getById,
    isServerSynced,
    patchSelfProfile,
    unreadOf,
    isMuted,
    setMemberSettings,
    clearMarkedUnread,
    totalUnread,
    markRead,
    readSeqOf,
    peerReadSeqOf,
    restoreFromCache,
    onConversationRemoved,
    handleRemovedConversations,
    clearRemovedNotice,
    setActiveConversation,
    load,
    createDirect,
    createGroup,
    subscribeRealtime,
    clear,
  }
})
