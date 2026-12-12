import type { Conversation, ConversationMember, Message, MessageContent } from '../types/frames'

/** 仅识别服务端通话记录的编号和文案组合，普通聊天文本不触发回拨入口。 */
export function callRecordKind(
  message: Pick<Message, 'clientMsgId' | 'msgType' | 'content'>,
): 'audio' | 'video' | undefined {
  if (message.msgType !== 'text' || typeof message.content !== 'string') return
  if (!/^call-[0-9a-f]{32}$/.test(message.clientMsgId ?? '')) return
  const record = /^(语音|视频)通话 · (?:已拒绝|未接听|未接通|已取消|连接中断|(?:\d+:)?\d{2}:\d{2}(?: · 连接中断)?)$/.exec(message.content)
  if (record) return record[1] === '语音' ? 'audio' : 'video'
}

// 群聊展示工具（M3-08，纯函数，便于单测）：系统消息文案兜底、成员排序、成员数与会话标签。
// 文案与排序规则对齐 protocol/protocol.md §4.3/§4.5 与 docs/internal-plan.md §4.6。

/** 系统事件兜底文案（服务端 content.text 缺失时使用；protocol.md §4.3 的五个事件）。 */
export const SYSTEM_EVENT_FALLBACK: Readonly<Record<string, string>> = {
  'group.created': '群聊已创建',
  'member.joined': '有新成员加入群聊',
  'member.left': '有成员退出群聊',
  'member.removed': '有成员被移出群聊',
  'owner.transferred': '群主已转让',
}

/**
 * system 消息展示文案：优先 content.text（服务端已带操作者/被邀请人描述）；
 * 缺失时按 content.event 兜底；未知事件或异常数据回退「系统消息」。
 */
export function systemMessageText(content: MessageContent | null | undefined): string {
  if (content === null || content === undefined) return '系统消息'
  if (typeof content === 'string') return content.length > 0 ? content : '系统消息'
  if ('text' in content && content.text) return content.text
  if ('event' in content) return SYSTEM_EVENT_FALLBACK[content.event] ?? '系统消息'
  return '系统消息'
}

/** 成员排序：群主排最前，其余按昵称 zh-CN 排序，昵称相同再按 userId（结果稳定，不改入参）。 */
export function sortMembers(members: readonly ConversationMember[]): ConversationMember[] {
  return [...members].sort((left, right) => {
    if (left.role !== right.role) return left.role === 'owner' ? -1 : 1
    const byName = left.displayName.localeCompare(right.displayName, 'zh-CN')
    return byName !== 0 ? byName : left.userId.localeCompare(right.userId)
  })
}

/** 成员数徽标文案（如「3 人」）；非法/负数按 0 处理。 */
export function memberCountLabel(count: number): string {
  const safe = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0
  return `${safe} 人`
}

/** 会话展示标签：群聊 = 群名（成员数），单聊不加成员数（由调用方补对方昵称）。 */
export function conversationLabel(
  conversation: Pick<Conversation, 'type' | 'title' | 'members'>,
): string {
  if (conversation.type === 'group') {
    const name = conversation.title.trim() || '群聊'
    return `${name}（${conversation.members.length}）`
  }
  return conversation.title.trim() || '单聊会话'
}

/**
 * 是否可把群主转让给目标成员（F-24）：群聊、自己是群主、目标在本群且不是自己。
 * 仅用于 UI 是否展示「转让」入口；最终权限以服务端校验为准（非群主/非成员返回 FORBIDDEN）。
 */
export function canTransferOwner(
  conversation: Pick<Conversation, 'type' | 'members'>,
  selfUserId: string,
  targetUserId: string,
): boolean {
  if (conversation.type !== 'group') return false
  if (!selfUserId || selfUserId === targetUserId) return false
  const self = conversation.members.find((member) => member.userId === selfUserId)
  if (!self || self.role !== 'owner') return false
  return conversation.members.some((member) => member.userId === targetUserId)
}
