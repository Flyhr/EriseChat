// 图标名称（UI-01）：只声明 AppIcon 可用的图标 key，具体图形由 AppIcon.vue 映射 Phosphor 组件。
// 单独放 core/ 是为了类型可被其它组件/页面 import（SFC setup 块不能直接 export 类型）。

export type AppIconName =
  | 'chat'
  | 'contacts'
  | 'groups'
  | 'settings'
  | 'search'
  | 'plus'
  | 'image'
  | 'file'
  | 'paperclip'
  | 'emoji'
  | 'close'
  | 'more'
  | 'send'
  | 'download'
  | 'user'
  | 'logout'
  | 'check'
  | 'forward'
  | 'delete'
  | 'back'
  | 'mute'
  | 'pin'
  | 'edit'
  // 设置中心分类图标：通知 / 外观 / 连接 / 账号安全。
  | 'bell'
  | 'palette'
  | 'link'
  | 'shield'
  // F-26：收藏入口。
  | 'star'
  // F-28：语音消息（录音 / 播放 / 暂停）。
  | 'mic'
  | 'play'
  | 'pause'
  // 1:1 通话：语音呼叫 / 视频呼叫。
  | 'phone'
  | 'video'
  // 收藏分类抽屉：展开 / 收起。
  | 'caretDown'
  // 收藏分类抽屉的小节标题图标。
  | 'squaresFour'
  // F-35：文件消息按扩展名区分类型图标。
  | 'filePdf'
  | 'fileDoc'
  | 'fileXls'
  | 'filePpt'
  | 'fileZip'
  | 'fileAudio'
  | 'fileVideo'
  | 'fileImage'

export interface AppIconShape {
  paths?: string[]
  circles?: { cx: number; cy: number; r: number }[]
}

// 历史自绘图形：仅 filePdf/fileDoc 等 F-35 新增图标未在此登记（只由 Phosphor 提供），
// 因此类型放宽为 Partial；本表已不参与渲染，保留仅用于追溯旧图形数据。
export const APP_ICONS: Partial<Record<AppIconName, AppIconShape>> = {
  chat: { paths: ['M4.5 5.5h15v10h-8.2l-3.6 3.2v-3.2H4.5v-10Z'] },
  contacts: {
    paths: ['M12 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M5 20c0-3 3.1-5.5 7-5.5s7 2.5 7 5.5'],
  },
  groups: {
    paths: [
      'M9.5 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
      'M3 19.5c0-2.8 2.9-5 6.5-5s6.5 2.2 6.5 5',
      'M15.5 5.4a2.8 2.8 0 0 1 0 5.2',
      'M16.8 14.9c2.2.6 3.7 2.6 3.7 5.1',
    ],
  },
  settings: {
    paths: [
      'M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z',
    ],
    circles: [{ cx: 12, cy: 12, r: 3 }],
  },
  search: { paths: ['M20 20l-3.8-3.8'], circles: [{ cx: 11, cy: 11, r: 6.5 }] },
  plus: { paths: ['M12 5v14', 'M5 12h14'] },
  image: {
    paths: ['M4.5 5.5h15v13h-15v-13Z', 'M4.5 15l4.3-4.3 3.2 3.2 2.9-2.9 5 5.1'],
    circles: [{ cx: 9, cy: 9, r: 1.2 }],
  },
  file: { paths: ['M7 3.5h6.5L18 8v12.5H7V3.5Z', 'M13.5 3.5V8H18'] },
  paperclip: { paths: ['M9 12.5l5.3-5.3a3 3 0 1 1 4.2 4.2l-6.6 6.6a4.5 4.5 0 1 1-6.4-6.4l6.2-6.2'] },
  emoji: {
    paths: ['M8.8 14.2a4.2 4.2 0 0 0 6.4 0', 'M9.2 9.6h.01', 'M14.8 9.6h.01'],
    circles: [{ cx: 12, cy: 12, r: 8 }],
  },
  close: { paths: ['M6.5 6.5l11 11', 'M17.5 6.5l-11 11'] },
  more: {
    circles: [
      { cx: 5.5, cy: 12, r: 1.1 },
      { cx: 12, cy: 12, r: 1.1 },
      { cx: 18.5, cy: 12, r: 1.1 },
    ],
  },
  send: { paths: ['M4 11.7l15.5-7-5.2 15.3-3.1-6-7.2-2.3Z'] },
  download: { paths: ['M12 4v11', 'M7.5 11.5L12 16l4.5-4.5', 'M5 19.5h14'] },
  user: {
    paths: ['M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z', 'M5 20c0-3.3 3.1-6 7-6s7 2.7 7 6'],
  },
  logout: { paths: ['M15 4h4v16h-4', 'M4 12h11', 'M11.5 8.5L15 12l-3.5 3.5'] },
  check: { paths: ['M5 12.5l4.5 4.5L19 6.5'] },
  back: { paths: ['M15 5l-7 7 7 7'] },
  // F-10：免打扰（斜线喇叭）与置顶（图钉）。
  mute: {
    paths: ['M4 9.5h4l5-4v13l-5-4H4v-5Z', 'M16.5 9.5l5 5', 'M21.5 9.5l-5 5'],
  },
  pin: { paths: ['M9 4h6l-1 6 3.5 3.5H6.5L10 10 9 4Z', 'M12 13.5V20'] },
  // F-14：编辑群资料（铅笔）。
  edit: { paths: ['M4 20h4L18.5 9.5l-4-4L4 16v4Z', 'M14.5 5.5l4 4'] },
  bell: {
    paths: [
      'M6.5 9.5a5.5 5.5 0 0 1 11 0c0 3 .7 4.5 1.8 5.7H4.7C5.8 14 6.5 12.5 6.5 9.5Z',
      'M10 18.5a2.2 2.2 0 0 0 4 0',
    ],
  },
  palette: {
    paths: [
      'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 9 9c0 2.4-2 3.6-3.9 3.6h-1.9a2.1 2.1 0 0 0-1.5 3.6c.6.6.2 1.8-.8 1.8Z',
    ],
    circles: [
      { cx: 8.5, cy: 10, r: 1.1 },
      { cx: 12, cy: 7.6, r: 1.1 },
      { cx: 15.5, cy: 9.8, r: 1.1 },
    ],
  },
  link: {
    paths: [
      'M10.2 13.8a4 4 0 0 0 5.6 0l2.2-2.2a4 4 0 1 0-5.6-5.6l-1.3 1.3',
      'M13.8 10.2a4 4 0 0 0-5.6 0l-2.2 2.2a4 4 0 1 0 5.6 5.6l1.3-1.3',
    ],
  },
  shield: {
    paths: [
      'M12 3.5 5 6.2v5c0 4.1 2.9 7.5 7 8.8 4.1-1.3 7-4.7 7-8.8v-5L12 3.5Z',
      'M9.2 12l2.1 2.1 3.7-3.9',
    ],
  },
  star: { paths: ['M12 3.9l2.5 5 5.5.8-4 3.9.9 5.5-4.9-2.6-4.9 2.6.9-5.5-4-3.9 5.5-.8L12 3.9Z'] },
  mic: {
    paths: [
      'M12 3.5a2.5 2.5 0 0 0-2.5 2.5v5a2.5 2.5 0 0 0 5 0V6A2.5 2.5 0 0 0 12 3.5Z',
      'M6.5 11.5a5.5 5.5 0 0 0 11 0',
      'M12 17v3.5',
      'M9 20.5h6',
    ],
  },
  play: { paths: ['M8 5.5v13l11-6.5-11-6.5Z'] },
  pause: { paths: ['M9 5.5v13', 'M15 5.5v13'] },
}
