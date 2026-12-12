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
  | 'checks'
  | 'clock'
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
  | 'caretLeft'
  | 'caretRight'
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
