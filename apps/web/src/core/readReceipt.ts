// 已读回执纯逻辑（M3-09）：
// 1) 会话首次打开或贴底后，根据可见性和加载进度判断是否上报；
// 2) 单聊「已读/未读」状态计算（只展示自己发出的最新一条）。
// 抽成纯函数便于单测（M3-09 提交 4），不依赖 Vue/DOM。
import type { Message } from '../types/frames'

export interface ReadAdvanceContext {
  /** 当前页面是否可见（document.visibilityState === 'visible'）。 */
  visible: boolean
  /** 消息列表是否停留在底部（用户已看到最新消息）。 */
  atBottom: boolean
  /** 首次打开时可在首条未读处确认进入前的消息。 */
  opening?: boolean
  /** 当前会话历史是否已加载（避免首屏加载前误推进）。 */
  loaded: boolean
  /** 当前打开的会话 ID；为空表示未进入任何会话。 */
  conversationId: string | null
  /** 会话最新 seq（推进目标）。 */
  lastSeq: number
  /** 已记录/已上报的最大已读 seq（避免重复上报）。 */
  reportedSeq: number
}

/** 初次进入后，必须回到最新位置才能确认后续消息。 */
export function shouldAdvanceRead(context: ReadAdvanceContext): boolean {
  if (!context.visible || !context.loaded || (!context.opening && !context.atBottom)) return false
  if (context.conversationId === null || context.conversationId.length === 0) return false
  if (!Number.isFinite(context.lastSeq) || context.lastSeq <= 0) return false
  return context.lastSeq > context.reportedSeq
}

/** 单聊回执状态：对端已读游标 >= 消息 seq 视为已读。 */
export type ReadReceiptState = 'read' | 'unread'

export function readStateOf(
  peerReadSeq: number | null | undefined,
  seq: number,
): ReadReceiptState | undefined {
  if (typeof peerReadSeq !== 'number' || !Number.isFinite(peerReadSeq)) return undefined
  return peerReadSeq >= seq ? 'read' : 'unread'
}

/** 自己发出的最新一条消息（单聊只在该条展示已读/未读）；无自身消息返回 undefined。 */
export function lastOwnMessageOf(
  messages: readonly Message[],
  selfUserId: string | undefined,
): Message | undefined {
  if (!selfUserId) return undefined
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message?.senderId === selfUserId) return message
  }
  return undefined
}
