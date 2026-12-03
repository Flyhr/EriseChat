import type { FavoriteItem } from '../types/frames'
import { splitLinks } from './links'

// 收藏页分类：只按收藏快照里的消息类型归类，不新增请求或持久化。
export type FavoriteFilterKind = 'all' | 'media' | 'text' | 'link' | 'file' | 'voice'

export interface FavoriteFilterOption {
  kind: FavoriteFilterKind
  label: string
}

export const FAVORITE_FILTERS: FavoriteFilterOption[] = [
  { kind: 'all', label: '全部' },
  { kind: 'media', label: '图片/视频' },
  { kind: 'text', label: '文本' },
  { kind: 'link', label: '链接' },
  { kind: 'file', label: '文件' },
  { kind: 'voice', label: '语音' },
]

/** 文本里是否至少有一个可识别的 http(s) 链接（与消息渲染用同一套识别规则）。 */
export function textContainsLink(text: string): boolean {
  return splitLinks(text).some((segment) => segment.kind === 'link')
}

/**
 * 判断收藏是否属于某个分类。不可用条目在任何分类下都不显示（含「全部」），
 * 其清理由服务端补写任务负责。
 */
export function favoriteMatchesFilter(item: FavoriteItem, kind: FavoriteFilterKind): boolean {
  if (!item.available || !item.message) return false
  const type = item.message.msgType
  switch (kind) {
    case 'all':
      return true
    case 'media':
      return type === 'image'
    case 'text':
      return type === 'text'
    case 'link':
      return (
        type === 'text' &&
        typeof item.message.content === 'string' &&
        textContainsLink(item.message.content)
      )
    case 'file':
      return type === 'file'
    case 'voice':
      return type === 'voice'
  }
}
