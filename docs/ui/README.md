# EriseChat UI 更新文档（现行）

> **状态**：现行｜**更新**：2026-11-12｜**依据**：截至 `b1e6ce7` 的最近 35 条提交 + 当前 `apps/web/src` 源码
> **硬约束**：`AGENTS.md` §14（界面与 UI 约束）｜**运行 / 构建 / 逐项验收**：`docs/web.md`
> **注意**：`docs/deprecated/` 下全部旧截图与验收包已废弃，**不得再作为 UI 判断依据**（见 §7）。

## 1. 文档定位

本文件是 UI 的**唯一现行说明文档**，回答三件事：现在长什么样、最近改了什么、还要做什么。

- 必须遵守 / 禁止的约束 → `AGENTS.md` §14
- 运行、构建、部署、逐项验收 → `docs/web.md`（尤其 §7 验收清单）
- 协议帧与表结构 → `protocol/`
- 本文件只做现状记录与索引，**不是**计划、验收报告或交互规格，不重复定义硬约束。

## 2. 最近 UI 变更（按 git 提交批次）

> 旧截图停留在 UI-00~UI-05 / UI-D 中途，与下列提交后的界面已不一致。本节依据 git 提交与当前源码，不依据截图。提交时间以 `git log` 为准，此处只按提交先后归组。

| 批次 | 代表性提交 | 变更要点 |
|---|---|---|
| UI-D P0 / P1 依赖与主题层 | `abfaf11`、`a821b20` | 引入 Naive UI / Phosphor / VueUse（均 MIT）；新增 `styles/themes/azure.css` 与 `index.html` 的 `data-ec-theme="azure"`，`core/theme.ts` 把色板映射为 Naive UI `themeOverrides`；主题层只做结构预留 |
| UI-D P2-A 信息密度 | `835da93` | 桌面导航、会话列表、消息顶栏补齐信息密度：筛选 tab（全部 / 未读 / 群聊）、发起聊天、顶栏搜索与更多入口 |
| UI-D P2-B 气泡与输入区 | `30f2486` | 气泡 14px 圆角 + 6px 尾角、时间与已读内嵌、连续消息分组、日期分隔、紧凑输入区、断线待发送提示 |
| UI-D P3 外观与浮起卡片 | `d6fae44` | 外观设置信息卡、群成员分区标题、表情面板搜索、移动端欢迎语、空状态、≥1200 桌面外层浮起卡片 |
| UI-D P4 组件库替换 | `5ca694d`、`b948788`、`9d761a8` | `NSwitch` / `NModal` / `NMessageProvider` + `ToastBridge` / `NInput` / `NDrawer` / `NCard` / `NFlex` 渐进替换，保持原 props、emit、默认插槽与焦点归还契约，调用方零改动 |
| UI-D 视觉修正 | `65518d4` → `7071b06`（回退）→ `cd711dc` | 顶栏下方浅色缝隙：把 `--ec-chat-gradient` 上移到 `.chat-page__chat` 共同容器，`.message-list` 改透明；`ChatHeader` 与 `SendBox` 保持不变 |
| F-35 媒体消息 | `50a1685`、`2469071`、`7dc873b`、`cec13af`、`f9f53ed`、`c56f4c5` | 图片 / 文件 / 语音**不再套气泡**，媒体卡走 `--ec-media-*` token、文件按类型显示矢量图标；上传队列按会话并发（全局上限 3）、不支持的文件不入队；语音播放器图标居中与圆角修正、清理未定义 token |
| F-41 群成员 | `e37cfca`、`4fe0031`、`ed7acaf`、`994c417`、`e77608a`、`f45c0ed` | 群成员资料浮窗（发消息 / 加好友）；列表多列网格后回退单列紧凑行、去分隔线、默认 15 人；在线人数并入成员标题；修复弹窗内输入框无法输入、群名上限收紧为 50 字符 |
| 真实头像 | `68a443b` | 顶栏、消息气泡、收藏页改用真实头像，不再只用首字母占位 |
| 左导航与账号入口 | `ec9012c`、`dbde6bb`、`9b3cd1d` | 左上角由「E + EriseChat」改为头像 + 昵称，点击弹 `AccountCard` 浮窗；移除底部账号卡与连接状态；头像 28→40px；紧凑栏只显示头像 |
| 输入区与气泡尺寸 | `df775dd` | 输入框默认 3 行、最高 5 行后滚动；气泡上限 `640px / 85%`；**鼠标左键长按不再弹菜单**，只保留右键，手指 / 触控笔仍保留长按 |
| 其他 | `0fbdd33`、`10a3982`、`b1e6ce7` | Android 壳外链改走系统浏览器；草稿孤儿清理与超限修复；提交信息规范改为 `类型：简述`、不写任务编号 |
| P0 优化落地 | 2026-11-12 | 加载态骨架 + `aria-busy`、动效 token 落地、术语统一「联系人」、硬编码色值回收与 token 审计（详见 §5） |
| P1 落地 | 2026-11-12 | 全局快捷键、全局搜索入口打通、外观字号 / 密度真设置、首屏 1 秒慢反馈、消息行 hover「⋯」（详见 §5） |
| P1 收口 | 2026-11-12 | 搜索统一为全局面板并加消息 / 联系人 / 群三类 tab；状态反馈抽出 `.ec-state-*` 共享样式与文案规范（§3.7） |
| P2 深色主题解冻 | 2026-11-12（仅文档） | 撤销 UI-D 冻结（`AGENTS.md` §14.2），新增完整实施规格 §9 |
| P2 深色主题实现 | 2026-11-12 | 新增 `dark.css` 色板、主题设置与首屏预置、Naive UI overrides 按主题切换、设置页开放浅色 / 深色入口；静态对比度 / 构建 / 体积校验通过（详见 §9） |
| 导航 hover 反馈 | 2026-11-12 | 左侧主导航原 hover 底色与导航底仅 1.016:1、几乎不可辨；新增导航专用 `--ec-nav-item-hover-bg` / `--ec-nav-item-hover-text` 并在两套主题分别定义，hover 时底色与文字/图标色同时变化，不引入位移 |
| 动效规则固化 | 2026-11-12（**仅规则与文档**） | `AGENTS.md` §14.6 阈值翻倍至 200 / 520 KB，新增 §14.9 固化加载反馈与动效规范；批次 4 主线定为 `motion`，不做清单收窄；不改代码，目视 / 多端验收暂缓至代码修改完成后 |
| 动效批次 4 落地 | 2026-11-12 | 引入 `motion`（走 `motion/mini` 入口，MIT，gzip +5.2 KB）；新增 `core/motion.ts` 与 `LoadingDots.vue`；补齐 `--ec-ease-in` / `--ec-ease-in-out` / `--ec-motion-stagger(-max)`；首屏骨架受控入场、三处三点加载反馈、深色首屏预置底色（详见 §5「批次 4」） |
| 批次 B 三屏与阅读路径 | `58155e5`、`4a900d3`、`8bcb485`、`3759aea`、`77e1fac`、`c7f22df` | 主题收敛为中性表面（去聊天渐变/光晕/气泡投影）、双主题对比度重定；会话行状态区分与草稿/失败摘要；一级导航收为四项；群资料/成员/文件收进 `ChatDetailsPanel`，顶栏「更多」接通搜索/文件/免打扰/群资料；进入会话落点与阅读锚点（`core/readingPosition.ts`）、未读分隔与「查看未读起点」；输入区 1/2 行起、5 行封顶与软键盘锚点；消息菜单方向键（详见 §5「批次 B」） |
| 批次 C3 消息表情回应 | `9253332`、`3902c7e`、`ddd0bfc` | 消息操作菜单顶部常用表情行（方向键与 Esc、焦点归还沿用菜单语义）；气泡与媒体卡下方回应条（人数 + 本人选中态，点击切换或取消）；设置 / 移除以服务端返回的权威摘要为准，同一消息提交期间去重、切会话或切账号后丢弃迟到响应；多选模式隐藏回应条，回应条增减按阅读锚点补偿 |
| 登录页服务器预设下拉 | `2dc48ef`、`72b3fea`、`c6e5f31` | 打包态登录页删除服务器地址输入、保存并检测与清除，改为预设下拉（服务器 / 本机调试 / 设置页切过的当前地址）；选择即生效，浮层展开、点外部与 Esc 收起、焦点归还；触控尺寸 token 提到全局，桌面端下拉恢复 44px |
| Android 聊天详情页顶栏与输入区 | `a407932`、`808ff66` | 会话页透出渐变背板，顶栏与输入条改半透明条；基础态输入收成单行胶囊 + 左右 44px 圆钮，复杂态回落原卡片；新增 `--ec-chrome-surface`（详见 §5） |
| Android 消息气泡与日期分组 | `cae30ad`、`28fb486` | 气泡 18px 圆角、双向外置头像底部对齐、接收侧半透明白 + 发送侧品牌渐变、日期去胶囊；新增 `--ec-bubble-*` 与 `--ec-radius-bubble-android`（详见 §5） |
| Android 聊天页头像与上下栏调整 | `cae30ad`、`ffbcddc` | 顶栏与消息头像统一为 40px，上下栏外层透明，展开的「更多」菜单覆盖消息区 |
| Android 设置页视觉对齐 | `91bff0e`、`10fa5ba` | 设置首页去标题栏、页面承接布局渐变；账号卡与分类卡改联系人页同款白卡（实底、14px 圆角、无描边），去掉分类行副标题；二级页顶栏半透明 + 模糊（详见 §5） |
| Android 聊天详情页已读回执勾 | `7d9447d`、`c7c3a24` | 单聊已读回执由「已读 / 未读」文字改为参考图同款勾形图标（13px、未读降透明度），时间仍在气泡内（详见 §5） |
| Android 二级页视觉统一 | `4832c8e` | 新建群聊、收藏详情、设置分节详情、加入群聊页统一透出渐变背板与半透明页头；设置分节进入后隐藏底栏，返回恢复（详见 §5） |
| Android 消息与设置精修 | 2026-12-13 | 收紧首页、连续消息分组、回执单双勾、通话记录回拨、深色头像与系统栏、设置摘要 |

## 3. 当前 UI 基线

### 3.1 页面与组件

- **页面**：`Chat.vue`（三栏核心）、`Login.vue`（注册 / 验证码 / 密码 / 找回密码 4 模式 + 壳内服务器地址）、`Contacts.vue` + `ContactProfile.vue`、`Settings.vue`（分区设置）、`Favorites.vue`；`Admin.vue` / `Download.vue` 为占位。
- **会话与聊天**：`ConversationList/Item`、`ChatHeader`、`MessageList/Bubble`、`SendBox`、`MessageAttachment`、`VoiceMessagePlayer`、`MessageActionMenu`、`EmojiPanel`、`ForwardDialog`、`ImagePreview`、`EmptyState`、`UnreadBadge`、`PresenceDot`、`Avatar`。
- **全局壳**：`SideNav`、`MobileTabBar`、`ConnectionBanner`、`ToastBridge`、`AccountCard`。
- **群与搜索**：`NewGroupDialog`、`GroupMembersPanel`、`MemberProfileCard`、`ConversationFilesPanel`、`SearchDialog`、`SearchInput`、`SearchResultItem`。

### 3.2 设计 token 与主题

- `styles/variables.css` 集中全部 `--ec-*`：品牌色（`#2563eb`）、**中性表面（批次 B：聊天底单色、无渐变/光晕）**、文本三级对比、边框（`--ec-border` 装饰分隔 / `--ec-border-strong` 必要控件轮廓）、媒体卡 `--ec-media-*`、Inter / YaHei 字体栈、4px 基数间距 `--ec-space-1..8`、圆角（气泡 14px + 尾角 6px）、阴影（**只用于菜单与浮层**）、`--ec-transition-fast/base/slow`（120 / 160 / 200ms）、四档布局宽、`--ec-safe-top/bottom`；文件末尾保留旧 `--color-*` 兼容别名。
- **动效 token（批次 4）**：`--ec-ease`（入场，强缓出）、`--ec-ease-in`（退出）、`--ec-ease-in-out`（页面内位移 / 展开收起）、`--ec-motion-stagger`（60ms）、`--ec-motion-stagger-max`（200ms）。CSS 过渡直接引用；JS 动效经 `core/motion.ts` 读取同一组 token（不另立数值），`prefers-reduced-motion` 由 `global.css` 全局降级 + 封装层二次兜底。
- U-04 后新增语义色与尺寸 token（聚焦外圈、拖拽遮罩、日期胶囊底、浮标投影、主题预览渐变、断线横幅橙系、蓝色气泡叠加色、气泡内边距与移动端圆角、命中高亮底、半透明胶囊底、`--ec-vvh` 回退基线），颜色类在 `styles/themes/azure.css` 双写；组件内不再写裸色值（`Avatar.vue` 的 JS 哈希色板与 `core/imageCompress.ts` 的 canvas 填充色属数据资产例外）。
- `styles/themes/azure.css` + `data-ec-theme="azure"` 提供「澄蓝」浅色主题，`core/theme.ts` 映射 Naive UI `themeOverrides`。
- **深色主题已实现（2026-11-12）**：新增 `styles/themes/dark.css` 覆写全部语义 token；设置页提供浅色 / 深色两个可点击入口，主题存本机 `localStorage`（`erisechat.settings.theme`），`index.html` 首屏预置避免闪烁，`App.vue` 写 `data-ec-theme` 并切换 Naive UI overrides。不做系统主题自动跟随。实施规格见 §9，约束见 `AGENTS.md` §14.2。
- 左侧主导航 hover 使用专用 token `--ec-nav-item-hover-bg` / `--ec-nav-item-hover-text`（浅色 `#e4e9f2` / `#1d4ed8`，深色 `#24395c` / `#bfdbfe`），不再复用 `--ec-surface-hover`；图标为 Phosphor `currentColor`，随文字色一起变化。
- **选中与 hover 的区分（批次 B）**：导航与会话行都以「品牌竖条 + 主色/加粗文字 + 选中底色」标识选中，hover 只改中性底与文字色；两者底色明度接近（会话行选中 `#e4eefe` vs hover `#f1f5f9`），不靠底色深浅单独区分，避免触屏或强光下误判。
- `AppIcon.vue` 统一 Phosphor 线性图标；禁止用 emoji 充当结构图标、禁止位图图标。

### 3.3 响应式与多端

四档断点集中在 `variables.css`：≤800 单栏 + 底部导航 + 安全区 + 软键盘适配；801–1199 导航收为 72px 图标栏、右侧面板覆盖式；1200–1439 标准三栏（导航 172 / 列表 300 / 抽屉 288）；≥1440 宽屏放大。Web / Electron（最小 960×640、托盘、单实例）/ Capacitor（Android API 26、edge-to-edge 状态栏在 Web 层补）共用一套 `apps/web` 代码。

### 3.4 无障碍

178 处 `aria-`、79 处 `role`、40 处 `:focus-visible`（2026-11-12 基线，批次 B 后未重新统计）；`AppDialog` / `DrawerShell` / `MessageActionMenu` / `AccountCard` 具备 Esc、焦点 trap 与归还；`prefers-reduced-motion` 降级；hover 仅在精确指针下生效。

### 3.5 体积阈值

入口共享 chunk gzip **≤200 KB**、全站 JS+CSS gzip **≤520 KB**（见 `AGENTS.md` §14.6）。2026-12-13 消息与设置精修后，Web / Electron 入口均为 **107.05 KB**，全站均为 **318.99 KB**；Android 入口 **104.66 KB**，全站 **342.12 KB**。全站按 `dist/*` 下每个 JS 和 CSS 文件分别用 zlib gzip 压缩后求和。相较上一批，Web / Electron 增加 11.60 KB，Android 增加 29.89 KB，未引入新依赖。

### 3.6 已具备的交互能力

文本 / 图片 / 文件 / 语音 / 系统消息；撤回与编辑占位；链接识别与安全打开；`@` 提及高亮；引用回复与历史定位；右键 / 长按菜单（回复 / 撤回 / 编辑 / 转发 / 收藏 / 置顶 / 多选）；消息表情回应（菜单表情行 + 气泡下回应条，设置 / 替换 / 取消）；自定义表情与长按删除；草稿防抖与切会话 flush；未读角标 / 标为未读 / 单聊已读回执；全局搜索与会话内搜索；会话置顶、群置顶消息、免打扰；桌面与 Android 通知、提示音、托盘未读闪烁；首字母头像占位与群头像；空状态、Toast、断线横幅、友好错误文案；Enter 发送 / Shift+Enter 换行 / 输入法组合保护；贴底与「有新消息」浮标；上传进度 / 取消 / 重试、拖拽投放；图片预览缩放；typing 提示。

### 3.7 状态反馈规范（U-09）

共享样式在 `styles/global.css` 的 `.ec-state-*`，**不新增通用状态组件**（`AGENTS.md` §12.3 拒绝提前抽象）：

| 类 | 用途 |
|---|---|
| `.ec-state-text` | 加载 / 空 / 慢的提示文字，统一字号、颜色与行高 |
| `.ec-state-slow` | 慢反馈提示（居中） |
| `.ec-state-retry` | 重试 / 重连按钮，统一尺寸、圆角、hover 与焦点环 |

约定：提示一行内、只说状态与下一步操作，不写原因或实现细节（§14.1）；容器用 `role="status"` / `role="alert"`；慢反馈统一超过 1 秒才出现，避免快速加载时闪烁；失败态必须提供可点击的重试入口。已接入首屏加载慢提示、消息发送失败重发、断线横幅重连与上传队列操作按钮；空态仍由 `EmptyState.vue` 承载。

## 4. 现行约束索引

完整可执行的约束在 `AGENTS.md` §14，本表只做索引：

| 主题 | 约束要点 | 位置 |
|---|---|---|
| 界面文案 | 禁止解释性文档；只留操作标签、输入提示、状态与错误反馈 | §2.13 / §14.1 |
| Token 纪律 | 组件不写死色值与魔法数字；新增 token 必须 grep 校验使用点（写错名会静默失效） | §14.2 |
| 主题层 | 「澄蓝」为默认、深色已实现；设置页显式选择、不做系统自动跟随；新增/修改主题须满足对比度与审计前置（规格见 §9） | §14.2 |
| 图标 | `AppIcon.vue` + Phosphor 线性集；禁止 emoji 作结构图标、禁止位图图标 | §14.2 |
| 媒体消息 | 图片 / 文件 / 语音不套气泡，媒体卡颜色只走 `--ec-media-*` | §14.3 |
| 消息操作菜单 | 鼠标只右键触发；手指 / 触控笔保留长按 | §14.4 |
| 响应式 | 四档断点统一、安全区、三端一套代码 | §14.5 |
| 体积 | ≤200 KB / ≤520 KB gzip | §14.6 |
| UI 文档 | 本文件为唯一现行说明；`docs/deprecated/` 全部废弃，不作为依据 | §14.7 |
| 加载反馈与动效 | 曲线 / 时长 / 动画属性 / reduced-motion / 消息流禁令 / 依赖口径（主线 `motion`） | §14.9 |

## 5. 已知缺口与优化路线

> UI 优化的实施记录见本节，待执行的验收见 §6。原专项计划已作为过程记录归档。

2026-11-12 UI 评审结论：功能覆盖已接近成熟 IM，差距集中在**反馈打磨**、**桌面效率**与**看得见的未完成感**，而非缺功能。**其中 P0 已于同日落地，见下节。**

### P0 已落地（2026-11-12）

| 项 | 落地内容 |
|---|---|
| U-01 加载态 | 全局 `.ec-skeleton` 静态骨架（不做循环动画，天然满足 reduced-motion）；`Chat.vue` 消息首屏、`ConversationList.vue` 会话列表、`Contacts.vue` 好友首屏各补骨架，容器加 `aria-busy` 与 `role="status"`；「加载更多」分页按钮文案保留 |
| U-02 动效 | `--ec-transition-*` / `--ec-ease` 用于 `ec-enter`（待发送消息、日期分隔线、置顶条）与 `ec-fade`（会话列表切换）、已读回执颜色过渡；动画只在 `prefers-reduced-motion: no-preference` 下生效；抽屉与 Toast 已由 Naive UI 接管，不重复添加 |
| U-03 术语 | `Chat.vue` / `MemberProfileCard.vue` 与 `docs/web.md` / `docs/mobile.md` / `docs/project-overview.md` 统一「联系人」；`docs/mobile.md` 底栏由「四项」更正为实际五项（含收藏）；`grep -rn "通讯录" apps/web/src` 为空 |
| U-04 token | 回收气泡内边距与移动端圆角、拖拽遮罩、聚焦外圈、日期胶囊底、浮标投影、主题预览渐变、断线横幅橙系、蓝色气泡叠加色等；新增 token 在 `variables.css` 与 `themes/azure.css` 双写；修复 6 个静默失效引用（`--ec-bg-surface`、`--ec-font-size-base`、`--ec-font-size-caption`、`--ec-radius-small`、`--ec-transition-ease`、`--ec-warning-soft`）；审计结果「未定义引用：无」 |

> 校验：`cd apps/web && npm run build`（含 `vue-tsc --noEmit`）通过；入口 chunk gzip **83.81 KB**（≤100）、全站 JS+CSS gzip **255.98 KB**（≤260）。未运行测试（§11.2），未做目视验收（U-05 待授权）。

### P1 进度（2026-11-12）

| 项 | 状态 | 落地内容 |
|---|---|---|
| 全局快捷键 | 已落地 | `App.vue` 挂全局 keydown：Ctrl/Cmd+K 全局搜索、Ctrl/Cmd+N 发起聊天、Alt+↑/↓ 切会话；输入态、IME、已有浮层与预览方向键一律让行，Esc 仍由各组件自行处理 |
| 搜索呈现 | 已落地 | 全局搜索面板按消息 / 联系人 / 群聊切换，展示分类结果和计数。消息结果定位原文，联系人和群聊结果打开相应会话 |
| 外观假设置 | 已落地（方案 A） | 消息文字大小（小 12 / 标准 14 / 大 16px）与会话列表密度（舒适 72 / 紧凑 56px）做成真设置，写入 `html[data-ec-font]` / `data-ec-density` 由 `variables.css` 覆写 token；设置存本机 `localStorage`，深色主题随后已实现（§9） |
| 状态族 | **部分** | 首屏加载超过 1 秒才显示「仍在加载消息…」，避免快速加载时提示闪烁；空态、断线横幅、上传失败重试、发送失败重发沿用既有实现。**剩余**：统一状态组件与文案长度规范 |
| 操作可发现性 | 已移除（2026-11-17） | 消息行 hover / focus 的「⋯」按钮按用户要求删除：菜单只由桌面右键（`contextmenu`）与触屏长按 500ms 触发，气泡内不再常驻入口 |

> P1 收口校验：`npm run build`（含 `vue-tsc --noEmit`）通过；入口 chunk gzip 85.05 KB（≤100）、全站 JS+CSS gzip 257.29 KB（≤260，余量约 2.7 KB）；token 审计无未定义引用。未运行测试（§11.2），未做目视验收。

### P2 进度

- **深色主题**：**已实现（2026-11-12）**——`AGENTS.md` §14.2 已改为「已实现 + 主题变更前置条件」，设置页开放浅色 / 深色入口，色板与切换链路见 §9。静态对比度（14 组）、token 审计、构建与体积校验已通过；四档宽度 / 缩放 / 真机目视验收仍待按 §11.4 授权执行。
- **字号与消息密度可调**：已随 U-08 方案 A 落地（见 P1 进度表），从 P2 待办中移除。
- **群已读明细 F-20**（`AGENTS.md` §10 唯一 P2 待办）：仍需协议与功能评估，未排期。

### 批次 4 动效已落地（2026-11-12）

| 项 | 落地内容 |
|---|---|
| U-15 曲线与时长 | `variables.css` 新增 `--ec-ease-in`（退出）、`--ec-ease-in-out`（页面内位移）、`--ec-motion-stagger` 60ms、`--ec-motion-stagger-max` 200ms；`ImagePreview` 缩放与 `SendBox` 位移过渡改用 `--ec-ease-in-out`，入场仍用 `--ec-ease` |
| U-16 动画基座 | 新增 `core/motion.ts`：`enter()` / `loop()` 两个入口，曲线与时长读取 CSS token（不另立数值）；`prefers-reduced-motion` 在本层兜底；句柄 `cancel()` 供卸载清理；保留 `ENGINE = 'waapi'` 零依赖降级分支。依赖 `motion` 只走 `motion/mini` 入口（gzip 5.2 KB） |
| U-17 骨架入场 | `Chat` / `ConversationList` / `Contacts` 首屏骨架逐行淡入并上移 8px，行间错峰按元素数压缩到 ≤200ms；真实消息行、会话行、好友行不加 stagger（§14.9 消息流禁令） |
| U-18 三点反馈 | 新增 `LoadingDots.vue`（`role="status"`、卸载取消在途动画），接入「加载更早消息」「文件面板加载更多」「搜索加载更多」；`min-height: 1.5em` 对齐正文行盒，避免「文案 → 三点」时按钮高度跳动；reduced-motion 下静态三点 + 文案 |
| U-19 深色不闪白 | `index.html` 首屏预置画布底色与 `color-scheme`，消除样式表加载前的白帧；主题切换仍只切 `data-ec-theme` 属性，不做全屏淡入淡出 |

> 校验：`npm run build`（含 `vue-tsc --noEmit`）通过；入口 chunk gzip **92.8 KB**、全站 JS+CSS gzip **263.2 KB**（≤200 / ≤520）；token 审计无未定义引用。**未运行测试（§11.2）**；目视 / 多端验收仍按裁决暂缓，待按 §11.4 申请。

### 批次 B 已落地（2026-11-14）

| 项 | 落地内容 |
|---|---|
| B1 主题收敛 | 聊天底由三段渐变 + 品牌光晕改为单一中性表面；顶栏实色、气泡/媒体卡/输入区去投影（阴影只留菜单与浮层）；双主题重定文本三级与边框：浅色正文 17.7:1 / 次级 7.7:1 / 元信息 5.0:1，深色 16.6:1 / 9.7:1 / 6.5:1；新增 `--ec-border-strong`（浅 3.4:1、深 4.9:1）承载必要控件轮廓，`--ec-border` 只作分隔线 |
| B1 会话行 | 选中改纯色底 + 品牌竖条 + 加粗标题，hover 用中性浅底；摘要第二层按「发送失败 → 草稿 → 最近消息」显示；会话行、⋯ 按钮、筛选页签与发起聊天补键盘焦点环；桌面行高统一 72 / 56（去掉 64 中间档） |
| B1 导航 | 一级入口收为消息 / 联系人 / 收藏 / 设置，群聊改为「消息」页内筛选（`/chat?group=all` 仍有效并高亮「消息」）；好友申请计数在桌面与手机都归「联系人」 |
| B2 详情容器 | 新增 `ChatDetailsPanel.vue`：群资料与成员、共享文件统一容器，负责页签、关闭与焦点归还；≥1200 侧栏 / 801~1199 覆盖层（宽 260 + 遮罩）/ ≤800 全屏；顶栏「更多」接通搜索、文件、免打扰与群资料，删除不可操作的占位；Esc 统一为「先关表情与详情，再退出会话」 |
| B2 阅读路径 | 新增 `core/readingPosition.ts`（按账号 + 服务器作用域、最近 40 条裁剪）；进入会话按「指定消息 → 上次浏览 → 首条未读 → 最新」落点；未读起点未加载时给「查看未读起点」，已加载时插入「以下是未读消息」分隔；`MessageList` 用首条可见消息 ID + 偏移恢复（前插、图片解码、会话切换），高度差补偿保留为退路；列表筛选与滚动位置返回恢复 |
| B3 输入与键盘 | 输入框手机 1 行 / 桌面 2 行起、5 行封顶后框内滚动，断点与软键盘变化时重算；消息区尺寸变化时贴底保持贴底、历史位置按锚点恢复；输入法组合与 compositionend 后的补发 Enter 不发送；消息操作菜单补 ↑/↓/Home/End |

> 校验：`npm run build` 与 `npm run build:file` 顺序通过（含 `vue-tsc --noEmit`）；`dist/web` 用 `/assets/*`、`dist/file` 用 `./assets/*`；入口 gzip **93.30 KB**、全站 js+css **266.90 KB**（zlib 实测）；token 审计无未定义引用。**未运行 Vitest / E2E / 真机**；四档宽度、缩放、软键盘与阅读锚点漂移的目视/实测待执行，见 §6 与 `docs/web.md` §7 第 50~53 项。

### Android 新建群聊独立页（2026-11-20）

- 会话快捷区「发起群聊」与联系人页「发起群聊」都进入 `/new-group` 独立页；Web 与 Windows 继续使用共用 `GroupCreateForm` 的弹窗外壳，两端共用同一份校验与提交入口。
- 页面由页头返回、共用表单和底部主按钮组成，沿用二级页隐藏底栏的规则。返回目标按路由已有上一条记录判断，直接进入时回到会话列表；提交期间页头返回禁用，避免请求在途时离开而错过成功跳转或失败提示。
- 表单删除说明性文案：群名改用占位符「群名称」，搜索框改用「搜索成员」，移除「至少选择 1 位成员」提示；保留「已选成员（N）」、结果列表与「没有找到匹配的用户」。
- 深色验收：错误提示改用表面底 + 危险色文字（**5.73:1**），已选成员改用行激活底 + 导航前景色（**7.98:1**），均 ≥4.5:1。
- 真机（360×791）覆盖两个入口各自返回原页、直接进入回会话列表、提交期间返回禁用、深色下校验失败与已选成员；三份构建均通过（含 `vue-tsc`）。
- 待复核：软键盘弹出、长成员列表滚动、服务端建群失败分支、320px 窄屏与滚动位置保留。
- 提交：`8a5b202`（独立页与文案精简）、`c278c9a`（输入框表面色）、`ed7d34d`（返回目标与深色对比度）。

### Android 联系人列表（2026-11-20）

- 顶部为左置搜索图标的胶囊输入框与圆形「新建群聊」按钮：搜索框与消息页共用同一套尺寸与表面（44px 触控高度、12px 内边距、表面底细描边、聚焦换品牌描边、输入字号 14px），按钮同为 44px 且进入既有 `/new-group` 路由；搜索范围与跳转沿用原实现。
- 页签「好友 / 申请」使用 `--ec-touch-target` 作最小高度（实测 44px 触控区），选中项品牌蓝底白字、未选中白底细描边；选中态角标改为表面底 + 导航前景色（深色下约 11.2:1）；角标与真实数量继续沿用原逻辑。
- 好友行改为白卡：14px 圆角、40px 头像、15px 名称与 11px 邮箱；行高交给共用移动端样式（舒适 68px / 紧凑 56px，实测紧凑渲染 57px），不再硬编码；名称与邮箱均单行省略，长备注不再撑高行。
- 在线状态沿用 `presence.stateOf`：已知在线 / 离线显示文字与色点（在线 `rgb(4,120,87)`、离线 `rgb(71,84,103)`），未知只保留中性色点、不显示文字。
- 真机（360×791，A 账号）与 360/390/400 三档：行宽 344/374/384、页面横向溢出 0；深色行底 `rgb(22,34,58)`、名称 `rgb(241,245,249)`、搜索底同色，选中页签仍为品牌蓝白字。
- 待复核：申请角标（当前账号申请数为 0，仅有空态）、列表末项滚动、软键盘弹出、320px 极窄屏。

### Android 收藏页本地搜索（2026-11-21）

- 收藏页顶部加左置搜索图标的胶囊输入框（`SearchInput`，44px 触控高度、`--ec-radius-full`、表面底细描边、占位「搜索收藏」），「刷新」按钮保持在标题行右侧。
- 搜索只过滤当前账号已加载的收藏：关键词 `trim` 后按不区分大小写的子串匹配发送人、现有摘要、会话名称与类型标签，沿用原排序；不新增请求、watcher、缓存或持久化。
- 关键词非空时先排除「原消息不可用」条目，避免已失效内容继续出现在结果里；清空关键词恢复完整列表（含不可用条目）。
- 空态分两级：有收藏但无匹配显示「没有匹配的收藏 / 换个关键词试试。」，整体无收藏仍是「还没有收藏」。
- 保留原有加载、失败重试、刷新、旧收藏导入、删除确认与 `jumpMessageId` 定位；样式仅限 Android 调用处。
- 搜索样式集中在 `styles/pages/android-favorites.css`（44px、左置图标、`--ec-space-3` 内边距、表面底、细描边、轻阴影、正文字号），聚焦沿用 `--ec-brand-500` 描边；「刷新」默认与悬停统一用 `--ec-nav-item-hover-text`，深色对比度约 11.2:1（原约 3.6:1）。
- 待复核：「还没有收藏」空态、媒体类摘要（图片 / 文件 / 语音）、收藏在搜索态下变为不可用的实时退出（当前需刷新）、320px 窄屏与深色截图。

### Android 收藏卡片视觉（2026-11-23）

- 收藏列表改为卡片：`--ec-surface` 底、`--ec-radius-panel` 圆角、12px 内边距卡片间距 8px，页面底色 `--ec-bg-canvas`；头部标题与「刷新」左右对齐，刷新为 44px 触控的文字按钮。
- 卡片层级：头像 36px（未知发送者不再用「?」占位，不可用条目改图形占位）→ 发送人 15px/600 + 类型小胶囊（`--ec-brand-050` 底、`--ec-nav-item-hover-text` 字）→ 摘要 13px 两行截断 → 来源会话单行省略 + 收藏时间 12px 固定右侧 → 「打开原会话 / 删除」两个 44px 触控按钮右对齐。
- 不可用条目只显示「原消息不可用」与删除入口，不再展示已失效的发送者、摘要、来源会话与时间；搜索排除规则不变。
- 深浅主题与 320 / 360 / 390px 宽度已量测：卡片宽 288 / 328 / 358，页面无横向溢出；深色卡片 `--ec-surface`、标题与摘要保持可读对比度。
- 待复核：媒体类摘要、列表末项与软键盘、条目在搜索态下变为不可用的实时退出（仍需刷新）。

### 收藏详情（2026-11-23）

- 收藏卡片可点击进入详情：Android 为独立页面 `/favorites/:messageId`（隐藏底部导航，返回按路由历史或回收藏列表），Web / Windows 为居中弹窗；两端共用 `components/FavoriteDetail.vue` 与 `ui/useFavoriteDetail.ts`。
- 详情按收藏快照展示：文本显示全文；图片显示原图；语音可播放并显示时长；文件显示名称、大小与下载入口；`available === false` 时只显示「原消息不可用」。底部显示「来自 {来源会话}」。
- 旧收藏（无快照）且原消息不可访问时，详情只保留正文区的「原消息不可用」与「更多」菜单里的删除：发送者、收藏时间、来源会话与读屏名称都不再出现。
- 详情动作收进头部右侧的「更多」按钮（`...`，44×44、`aria-haspopup="menu"`）：点开后是固定定位浮层菜单「转发 / 删除」，沿用 `--ec-surface`、`--ec-border-soft`、`--ec-radius-panel`、`--ec-shadow-md`，不可用条目的「转发」置灰；`Esc` 或点外部关闭，键盘 ↑/↓/Home/End 切换项。
- Web 卡片主区是 `role="button"` + `Enter` / `Space` 打开，鼠标点击与键盘一致；Android 卡片点击进入详情，长按仍是操作菜单。
- 详情按选中的收藏 ID 从当前收藏 store 派生：同账号其他设备删除该收藏后，列表刷新会同时关闭详情，不再显示已删除内容。
- 文件详情的「下载」走既有鉴权下载（先取 blob 再触发保存），下载中按钮禁用并显示「下载中…」，失败用 toast 提示。
- 同一收藏重开转发面板复用原 `batchId` 与 `clientMsgId`，只有切换到另一条收藏才开启新批次。
- 待复核：图片 / 语音 / 文件在真机的实际加载与解码、深色主题截图、详情页软键盘与焦点归还。

### 收藏分类（2026-11-24）

- 搜索框下方新增一行分类胶囊：`全部 / 图片/视频 / 文本 / 链接 / 文件 / 语音`，沿用 `--ec-surface`、`--ec-border-soft`、`--ec-brand-600`，选中项品牌底 + 反白字，与消息页筛选胶囊一致。
- 一行放不下时右侧出现「…」按钮（`aria-haspopup="menu"`），点开浮层列出全部分类；`Esc` 或点外部关闭，焦点归还按钮。Android 与 Web / Windows 共用 `components/FavoriteFilters.vue` 与 `core/favoriteFilter.ts`。
- 归类依据收藏快照的消息类型：`图片/视频` = image（当前无视频消息），`文本` = text，`链接` = 文本中含 http(s) 链接（同一段文本仍留在「文本」类），`文件` = file，`语音` = voice。
- 分类与搜索是交集：先按分类过滤，再在结果里匹配关键词；Web / Windows 暂未提供收藏搜索框，分类单独生效。
- 无匹配时显示「该分类下还没有收藏 / 换个分类试试。」；「原消息不可用」的旧收藏不再出现在任何分类，服务启动时由 `PurgeUnavailableAsync` 删除（补写后仍无快照即视为无法恢复）。

### Android 收藏页视觉对齐（2026-11-25）

- 浅色整页原用页面级 `::before` 固定渐变背板（粉紫 → 浅蓝 → 薄荷）；2026-12-09 已上移为布局层共享背板，三个一级页共用，见下节。
- 搜索胶囊为半透明表面 + `backdrop-filter: blur(14px)`，44px、左置图标、品牌聚焦描边；2026-12-09 起表面改由 `--ec-search-*` token 提供并扩展到消息、联系人页，见下节。
- 列表由卡片改为透明紧凑行：44px 圆头像 + 15px/600 昵称 + 13px 单行摘要；消息类型、来源会话与收藏时间只在收藏详情展示。
- 分类胶囊降权为透明底、当前项品牌色，触达仍为 44px；「更多」下拉入口不再带白底与阴影（2026-11-28 已改回玻璃胶囊，见下节）。
- 列表整页滚动并隐藏滚动条；多选时沿用负边距高亮行与半透明工具条，底栏仍隐藏。
- 实测（真机 360 / 390）：无横向溢出、长标题单行省略、末项不被底栏遮挡；软键盘弹出后可视区高 489px 且列表无跳动。对比度：浅色标题 16.1、摘要 ≥6.2、分类 5.8~6.2、当前分类 5.1~6.1；深色标题 16.3、摘要 10.0、当前分类 12.6。
- 待复核：「…」分类下拉在深色的观感、状态栏与渐变衔接是否需要壳层配合。

### Android 收藏分类下拉抽屉（2026-11-28）

- 收起状态固定显示前 4 个分类（玻璃胶囊，与消息、联系人页一致），行末是 44px 玻璃箭头按钮（`--ec-touch-target`，`PhCaretDown` 18px bold，避免 16px regular 的细笔画在 3x 屏上发虚）。
- 收起行按消息页筛选的密度铺开：14px（`--ec-font-size-body`）、500 字重、左右 12px、间距 8px 且 `justify-content: space-between`，四个胶囊占满 276px 可用宽度（实测 54 / 88 / 54 / 54，x=16 / 79 / 175 / 238，末项收在 292px、距箭头 8px），不再挤在左侧留出空档；320px 窄屏超出时行内横向滚动。
- 展开后是**整块抽屉面板**：`position: absolute`、`top: -8px`（贴住搜索框下沿）、左右各 8px（宽 344px）、底部 14px 圆角、底色 `--ec-bg-canvas` + `--ec-shadow-md`，覆盖收藏列表上方但不改变列表位置；`z-index: 30` 高于列表，收起行在展开期间 `inert`。
- 面板内容对齐参考图：首行只放**当前分类**（1/3 宽白色块，`--ec-nav-item-hover-text`、600，`aria-current="true"`），右侧是 36px 圆形收起按钮（浅底 + 上箭头）；下方「分类」小节标题（`squaresFour` 图标 + 12px `--ec-text-secondary`）；其余 5 个分类按 **3 列**白色块排列（两行 3+2），块高 44px、圆角 `--ec-radius-sm`、文字 `--ec-nav-item-hover-text`。
- 面板下方用 `--ec-scrim` 30% 透明度（等效约 13.5%）的遮罩压暗列表，点遮罩收起；遮罩与面板都 `touch-action: none`，展开时列表不可滚动。
- 从面板选中分类后自动收起，并把该分类提升到收起行（替换第 4 项），焦点落到该分类；Esc / 收起按钮关闭后焦点回到箭头。
- 动效按 §14.9：面板 160ms 上移 4px + 淡入、遮罩同步淡入，只动 `transform` / `opacity`，不做高度动画；`prefers-reduced-motion` 下两者均关闭。
- 实测（PKB110，azure / dark）：面板 344×196.5 @ (8, 92)，首行分类块 104×44，网格块 104×44、行距 8；展开前后第一张卡片 `top` 都是 148px（列表零位移）；Esc 关闭后焦点为 `.favorite-filters__toggle`，点收起按钮同样回到箭头，选中分类后焦点落在对应的收起行胶囊；深色面板 `#0b1220` + 分类块 `#16223a` 分层正常。
- 实现：`apps/web/src/components/FavoriteFilters.vue` 的 `variant: 'scroll' | 'drawer'`（默认 `scroll`，`apps/web/src/android/pages/AndroidFavorites.vue` 传 `drawer`）；`AppIcon` 新增 `caretDown`（`PhCaretDown`）、`squaresFour`（`PhSquaresFour`）与可选 `weight`（默认 `regular`）。Web / Windows 收藏页仍是原来的「⋯」菜单 + 横向滚动。
- 本节取代同日早先的浮窗版（328×112、两行 4+2 小胶囊）；截图：`docs/test/fav-drawer-panel-*.png`（本地保留，不入库）。

### Android 收藏分类胶囊与消息页对齐（2026-12-09）

- 收起行胶囊改为与消息页筛选胶囊同规格：32px 高、`--ec-surface` 白底 + `--ec-border-soft` 描边、12px（`--ec-font-size-secondary`）、500 字重、左右 16px 内边距、间距 8px 且左对齐；当前分类保持品牌实底反白。
- 行末抽屉箭头同步回落到组件默认 32×32 白底圆钮（去掉玻璃底与阴影），箭头图标仍为 18px bold；展开面板、选中提升、焦点归还与 Esc 行为沿用 2026-11-28 抽屉实现，面板样式不变。
- 收起行外边距改为 4 / 16 / 12，行高由 44 降为 32；收起行总高仍为 48px，收藏列表首行位置不变。
- 360px 宽下 4 个分类 + 箭头的估算占用约 281 / 288px，可完整显示；320px 下收起行横向滚动，箭头不压缩。本轮按用户要求只做构建验证，未做真机复验。

### Android 三页渐变背景与搜索表面统一（2026-12-09）

- 背景改由布局层统一提供：`apps/web/src/android/AndroidLayout.vue` 首个子节点 `.android-layout__ambient`（`position: fixed; inset: 0; z-index: 0; pointer-events: none`）以 `--ec-bg-canvas` + `--ec-ambient-gradient` 铺满视口；`.android-layout__body` 的 z-index 1 与底栏 z-index 2 不变，渐变与底栏、安全区连续。
- 新增 token `--ec-ambient-gradient`：浅色为四角 radial（左上 `#e2f3fe`、右上 `#eae8ff`、左下 `#f1eef9`、右下 `#d2f3f0`）叠在 `#eef3fe → #eff2fc → #e7f2f7` 基底上；深色为 `none`，回落到 `--ec-bg-canvas`。值写在 `styles/variables.css`，`themes/azure.css` 与 `themes/dark.css` 同步登记。
- 三个一级列表页透出背板：消息页 `.chat-page:not(.chat-page--conversation)` 与 `.chat-page__list`、联系人 `.contacts-page` 与 `.contacts-page__list`、收藏 `.favorites-page` 均改为透明；收藏页删除原页面级 `::before` 渐变与 `> *` 层叠块，分类抽屉的 `z-index: 2` 保留。聊天详情与设置页背景本轮不动。
- 搜索表面 token 化：新增 `--ec-search-surface` / `--ec-search-surface-focus`（浅色 66% / 82% 白，深色 68% / 84% 深蓝）。三页统一 44px、左放大镜、`backdrop-filter: blur(14px) saturate(120%)`，常态不设描边；Naive UI 自带边框层置透明，只在聚焦时显示一条品牌描边。消息页搜索与右侧「+」由 40 提到 44，收藏页硬编码 rgba 与深色覆盖删除。
- 联系人「好友 / 申请」页签与消息页筛选胶囊拉平：高度 44 → 32px、间距 12 → 8px，行内边距 4 / 16 / 12，行总高 56 → 48px。
- 渐变上直接显示的文字改用 `--ec-text-secondary`（消息预览与时间、联系人分组标题、收藏「原消息不可用」），白色表面内部仍用 tertiary。按四角采样计算：primary 14.78–15.62:1、secondary 6.40–6.77:1，均 ≥4.5；tertiary 4.14–4.38 仅用于白卡 / 胶囊内部。
- 本轮不动：联系人白卡与 tabs、消息筛选胶囊、收藏分类胶囊、白色底栏、聊天详情顶栏（按用户“这批放在聊天详情顶栏之前”）。
- 验证：`npm run build:android`、`npm run build`、`npm run build:file` 通过；PKB110 真机 360dp 三页浅色、收藏页深色、390dp 三页浅色与收藏页软键盘截图见 `docs/test/verify-data/android-bg-*.png`（本地保留，不入库）。软键盘弹出时底栏按既有 `keyboardOpen` 逻辑隐藏；三页 computed 背景均透明、搜索均为 44px 且同为 search token。

### Android 聊天详情页顶栏与输入区外壳（2026-12-12）

- 会话页正文与输入条透出布局层渐变背板：`.chat-page--conversation` 与 `.chat-page__chat` 底色置透明；本批只做顶栏与输入区外壳，消息区气泡、头像与日期胶囊留待下一批。
- 顶栏改为半透明条：`--ec-chrome-surface` + `backdrop-filter: blur(18px) saturate(140%)`，底边 1px `--ec-border-soft`，高度自适应；返回、电话、视频、更多改为 44px 白色圆钮（`--ec-surface` + `--ec-shadow-sm`），标题 17px、副标题 12px。
- 输入区外层改半透明条底；基础态收成单行：44px 高半透明胶囊（`--ec-search-surface` 白 66% + 1px `--ec-border-soft`）内嵌输入框与附件/表情入口，左麦克风、右发送为 44px 独立圆钮（发送品牌实底、禁用半透明）。附件、回复、录音、上传状态等复杂态回落原卡片布局，功能不变；胶囊最多增高到 65px 后内部滚动。
- 新增 token `--ec-chrome-surface`（浅色 `rgb(255 255 255 / 42%)`、深色 `rgb(17 27 45 / 62%)`），随主题切换；发送圆钮沿用 `--ec-brand-600`。实现位于 `apps/web/src/styles/pages/android-chat.css` 的 `.chat-page--conversation` 覆盖段（含 `:has()` 基础态判定）与 `apps/web/src/components/SendBox.vue` 新增的稳定类名锚点，Web / Windows 输入区不受影响。
- 实测（PKB110 真机，360dp / 390dp）：顶栏 61px、输入胶囊 46px、左右圆钮 44px 与安全区贴合；软键盘弹出后输入条浮在 IME 上方（视口 489px）；深色顶栏与输入条呈半透明深底；多行输入、表情面板与回复态回退正常。截图：`docs/test/shots/28-chat-real-light.png`、`29-chat-real-dark.png`、`30-chat-real-390.png`、`31-chat-real-keyboard.png`（本地保留，不入库）。
- 已知差异：参考图的消息区气泡、时间胶囊、群成员/在线态与输入区图标细节尚未逐项复刻；本批仅对齐顶栏与输入区外壳。
- 构建：`npm run build:android` / `build` / `build:file` 通过；Android 入口 gzip 99.11 kB、全站 js+css gzip 311.34 kB，均低于阈值。

### Android 消息气泡与日期分组对齐（2026-12-12）

- 气泡对齐参考图：接收 / 发送气泡统一 18px 圆角且无尾角，关闭投影；接收侧改半透明白表面 + 1px 柔和描边，发送侧改品牌蓝渐变，不再用纯色块。新增 token `--ec-bubble-other-surface`、`--ec-bubble-other-border-soft`、`--ec-bubble-self-surface`、`--ec-radius-bubble-android`，两套主题分别登记。
- 头像改外置并底部对齐：接收、发送头像都移到气泡外侧（32px，`align-self: flex-end` + `margin-bottom: 6px`），与气泡间距 8px，行距 14px；群聊保留昵称在气泡上方（12px `--ec-text-secondary`）。发送侧头像取群成员真实头像，单聊发送头像同样展示。
- 日期分组去掉胶囊底与描边，改居中纯文字（12px `--ec-text-secondary`）；时间与已读回执仍在气泡内右下角。媒体消息卡不套气泡的既有规则保持不变。
- 实现：`MessageBubble.vue` 新增 `showAvatar` / `selfAvatarFileId`，`MessageList.vue` 新增 `showAvatars` 并按成员表取发送者头像后传给主列表与待发送列表，`AndroidChat.vue` 传 `:show-avatars="true"`；样式在 `apps/web/src/styles/pages/android-chat.css` 的会话页覆盖段。Web / Windows 未传新 props，渲染不变。
- 实测（PKB110 真机）：群聊「冒烟测试群」360dp 浅色 `36-chat-group-b.png` / `37-chat-group-both.png`、深色 `39-chat-group-dark.png`、390dp `40-chat-group-390.png`；单聊 `35-chat-batchb-v1.png`。几何：接收气泡 [52,251,156,58] + 头像 [12,274,32,32]，发送气泡 [166,326,142,58] + 头像 [316,349,32,32]，两侧头像底均比气泡底高 3px；390dp 无溢出，深色顶栏 / 气泡 / 日期层级正常。
- 已知差异：已读回执仍为「已读 / 未读」文字（参考图为勾，下一小节已改为勾形图标），时间仍在气泡内；本批只对齐气泡、头像与日期分组，未改消息区之外。
- 构建：`npm run build:android` / `build` / `build:file` 通过；Android 入口 gzip 103.07 kB、全站 js+css gzip 311.74 kB，均低于阈值。
- 截图均本地保留、不入库（`docs/test/shots/`）。

### Android 聊天页头像与上下栏调整（2026-12-12）

- 顶栏头像由 36px、收发双方的消息头像由 32px 统一调至 40px，保留消息头像底部对齐。Web 和 Windows 沿用原尺寸。
- 顶栏和输入区去掉整条半透明底色、模糊和分隔线，沿用消息区渐变背景。保留圆形按钮、输入胶囊、复杂输入状态的卡片和底部安全区。
- 「更多」展开时提高顶栏层级，使菜单显示在消息上方；真机复核菜单 z-index 30、矩形 [180,96,168,142]、覆盖消息区（`53-chat-more-menu.png`），顶栏头像 40px、返回 / 更多 44px 与透明底也已复核。上两批真机截图记录的是调整前的样式。

### Android 设置页视觉对齐（2026-12-12）

- 设置首页对齐参考图与列表页主题：移除页内「设置」标题栏，页面背景透明、承接布局层四角渐变；账号卡与分类卡改成与联系人页一致的白卡（`--ec-surface` 实底、`--ec-radius-panel` 14px 圆角、无描边），账号卡只留 56px 头像、18px 名称与箭头；分类行去掉副标题，行高 64px、图标 36px、标题 17px，行间保留细分隔线；Web / Windows 设置页不受影响。
- 实现：`AndroidSettings.vue` 根类增加 `settings-page--android`，账号卡头像 56px、删除邮箱与「演示账号」副标题、删除分类行说明；`useSettingsPage.ts` 的 `SettingsSection` 移除 `hint`；新增 `apps/web/src/styles/pages/android-settings.css`（页面透明、≤800px 隐藏标题栏、白卡与行样式、二级页 sticky 顶栏半透明 + 模糊）；不新增 token，复用 `--ec-surface` / `--ec-radius-panel`。
- 实测（PKB110 真机）：浅色 360dp `48-settings-light-360-v2.png`（最终形态；`42` 为半透明卡中间版，已废弃）、浅色 390dp `50-settings-light-390-v2.png`、深色 360dp `49-settings-dark-360-v2.png`；几何：账号卡 72px、头像 56px、分类行 64px、底栏 58px；二级页 `45-settings-detail-light.png` 顶栏 sticky 60px、`rgba(255,255,255,.42)` + 模糊。
- 构建：三份构建与 `vue-tsc --noEmit` 通过；Android 入口 gzip 103.08 kB、全站 311.88 kB；Web / Electron 全站 307.04 kB。
- 已知差异：二级页表单与列表内容仍用共享组件原样式，本批只统一设置外壳与二级页顶栏；改动未提交。

### Android 聊天详情页已读回执勾（2026-12-12）

- 参考图 `docs/ui/pictures/聊天界面.png`（400×783）复核：接收与发送气泡的右下角都在气泡内显示时间（如 12:28 / 12:30），发送侧时间后跟单个勾；据此本批不调整时间位置，只把回执文字换成勾。
- 实现：`MessageBubble.vue` 新增 `receiptIcon` prop，为真时回执渲染 `AppIcon name="check" :size="13"`，未读回执透明度 0.55，保留 `role="img"` 与「已读 / 未读」朗读；`MessageList.vue` 新增 `receiptIcons` 透传；`AndroidChat.vue` 对单聊启用。群聊仍不显示回执；Web / Windows 不传该 prop，保持文字。
- 真机（PKB110，360×791）已读态：回执 `message-bubble__receipt--read` + `--icon`，13×13、opacity 1、aria-label「已读」，浅色 `52-chat-receipt-read-light.png`、深色 `54-chat-receipt-read-dark.png`；初始未读态为 `--unread` + `--icon`、opacity 0.55（`51-chat-receipt-unread.png`）。对端账号上报已读后服务端 `conversation_members.last_read_seq` 双方均为 10。
- 构建：`npm run build:android` / `build` / `build:file` 通过（含 `vue-tsc`）；Android 入口 gzip 103.08 kB、全站 js+css 311.38 kB；Web / Electron 全站 306.55 kB。
- 本批改动集中在 `MessageBubble.vue`、`MessageList.vue`、`AndroidChat.vue` 三个文件，已提交（`7d9447d`、`c7c3a24`）。

### Android 二级页视觉统一（2026-12-13）

- 页面外壳与一级页对齐：新建群聊、收藏详情、设置分节详情与加入群聊页统一透出布局层渐变背板（`--ec-ambient-gradient` + `--ec-bg-canvas`），深色主题沿用 `--ec-bg-canvas` 画布；对应页面不再自带实底背景。加入群聊页为空白布局，由 `AndroidJoinGroup.vue` 外层补同款背板，卡片样式不变。
- 页头统一为半透明 chrome 条（`--ec-chrome-surface` + `backdrop-filter: blur(14px) saturate(120%)`）：新建群聊、收藏详情、设置分节详情共用 44px 白色圆钮返回（`--ec-surface` + `--ec-shadow-sm`）、标题 20px、内边距 8 / 12、间距 8；加入群聊页无页头，仅补背板。
- 设置分节详情按二级页处理：进入分节后隐藏底部导航，返回设置列表或离开页面时恢复（复用 `core/bottomNav.ts`，与收藏多选互不冲突）。
- 实现位置：`apps/web/src/styles/pages/android-new-group.css`、`apps/web/src/styles/pages/favorite-detail.css`、`apps/web/src/styles/pages/android-settings.css`、`apps/web/src/android/pages/AndroidSettings.vue`、`apps/web/src/android/pages/AndroidJoinGroup.vue`。Web / Windows 不受影响。
- 实测（PKB110 真机 360dp）：浅色 `docs/test/shots/64-settings-index-light-v2.png`、`65-settings-detail-light-v2.png`、`66-new-group-light-v2.png`、`67-favorite-detail-light-v2.png`、`68-join-light-v2.png`；深色 `69-settings-detail-dark-v2.png`、`70-new-group-dark-v2.png`、`71-favorite-detail-dark-v2.png`、`72-join-dark-v2.png`。设置列表 → 详情 → 返回的底栏显隐已逐级验证（显示 / 隐藏 / 恢复）。
- 构建：`npm run build:android` / `build` / `build:file` 通过；Android 入口 gzip 103.08 kB、Web / Electron 入口 105.74 kB，均低于阈值。
- 已知范围：仅统一二级页外壳与页头；新建群聊表单、收藏详情卡片、设置分节内容沿用共享组件样式，参考图未提供二级页，未逐项复刻。

### Android 消息与设置精修（2026-12-13）

- 右上角加号提供单聊、群聊两项。消息首页从上到下依次为搜索、置顶快捷入口、分组筛选和会话列表。仅在「全部」且有置顶会话时显示快捷入口，上滑后分组停在搜索框下方。搜索时隐藏快捷入口和分组。
- 三端联系人页右上角「＋」依次展示「新建群聊」「加入群聊」「添加好友」。建群沿用各端既有流程。添加好友与加入群聊各用独立路由，Android 与新建群聊共用返回栏、可滚动表单区和底部操作区，进入时隐藏底部导航。
- 好友搜索、选择对象和填写附言在同一页完成，从联系人资料发起申请时直接带入对象。群邀请先在页内预览，修改链接后清空预览，键盘回车只查看群聊，加入须点击确认。
- 保留返回圆钮与 40px 头像，右侧操作图标去掉常驻底色，点击区域仍为 44px。短文本和时间同行，空间不足时将时间和回执整体移至下一行。
- 同一发送者相邻消息间隔不超过两分钟且序号连续时，组首展示群昵称，组尾展示头像。日期、未读线、撤回、通话、系统消息和分页渲染边界会断组。待发送消息独立展示。
- 单聊本人最新一条消息用单勾表示未读、双勾表示已读，媒体与文本一致。未知时隐藏回执。发送中显示时钟，离线保留提示。
- 通话记录与普通单行消息等高，左侧图标区分语音和视频，文字只显示状态或时长。回拨按钮保留 44px 触控区域，读屏标签保留通话类型和方向，点按后需确认拨打。
- Android 深色首字头像混入深色表面，系统栏图标跟随主题。设置首页展示账号邮箱、提醒状态、主题与版本。红点反映当前页面手动检查更新的结果。
- Web 和 Windows 聊天页与 Android 共用 `ui/useChatPage.ts`，各自保留布局。首次可见且加载完成时确认进入前的消息，保留「新消息」分隔和未读起点。翻看历史时新消息需贴底才确认。搜索直达历史消息不会因切回前台而补报整段历史。
- 切换会话后关闭「更多」并丢弃迟到的头像请求。群聊默认头像按群名取色，不随人数变化。「更多」支持方向键、Home、End 和 Esc，短屏下可滚动。
- PKB110 的 EriseChat Dev 已查看消息首页、置顶入口、单聊、群聊、菜单、键盘和设置，并检查添加好友、加入群聊两页的进入和返回。外观页切换深色后已恢复浅色。Web、Windows 与其他屏幕尺寸仍需目视验收。
- Android 置顶快捷入口与会话行共用未读角标，手动标记显示 1，免打扰另显示静音图标。单聊在线状态未知时隐藏副标题，群聊仍显示成员数。
- 三端联系人新增「群聊」页签，按当前群主角色分组，按群名本地筛选。进入群聊后返回保留原页签。消息搜索可在面板内按昵称和备注选人，起止日期并排显示，仍需输入消息关键词。
- Android「通知与提醒」展示系统通知权限、渠道关闭及会话同步异常。预览可选择完整、仅发送人或隐藏发送人和内容，默认仅显示发送人。PKB110 已检查切换、重新进入和恢复原设置，以及联系人群聊、发送人选择、聊天返回和单聊顶栏（历史验收时默认完整，默认值后改为仅显示发送人）。系统通知未授权；新默认值下的真机投递待本轮验收。
- gzip 体积（入口及预加载 JS / 全部 JS 与 CSS，按文件压缩后求和）为 Android 145.32 / 347.22 kB，Web 146.42 / 344.57 kB，Windows 146.42 / 344.57 kB。

### 会话未读角标（2026-11-21）

- 会话行右侧不再用「未读」文字标注手标未读，统一显示未读数量角标：有真实未读时显示真实条数（≥100 显示 99+），已全部已读再手标未读时显示 **1**；取消手标后若仍有真实未读，角标继续显示真实条数，全部已读则角标消失。
- 角标沿用 `UnreadBadge`（品牌蓝实底、白字、`role="img"`），三端共用同一实现；读屏文案按场景区分：纯手标未读播报「已标为未读」，有真实未读时播报「N 条未读」。手标未读仍只影响本账号的未读筛选，不改已读游标。

### 范围外（不因对标而建议）

E2EE、iPhone 客户端、系统级离线推送、管理员页（`AGENTS.md` §2 / §5 / §10 明确排除或移出）。Reaction 若需要属协议增量，是功能决策而非 UI 债。

## 6. 待办验收清单

`docs/web.md` §7 已有 43 项功能验收；以下**目视 / 多端验收仍未执行**，建议并入 M6 内测：

- [ ] 1440 / 1200 / 900 / 390 四档宽度逐档对照当前构建（旧九图已废弃，需重新截图）
- [ ] 100% / 125% 缩放，检查设置分组卡圆角、行分割线、纵向控件对齐
- [ ] 亮色主题正文对比度 ≥4.5:1，分割线与交互状态可辨
- [ ] Android 安全区（`--ec-safe-top/bottom`）、软键盘弹出、底部导航
- [ ] Toast / 搜索框 / 弹窗的实际渲染，以及 Esc 与焦点归还交互
- [ ] F-39 后台提醒 N01~N12 真机验收，见 [Android 真机清单](../mobile.md#571-后台消息提醒专项验收f-39)
- [ ] 动效专项验收。确认首屏加载、切会话和切主题无闪白，骨架过渡无跳动，长列表滚动无明显掉帧，减少动态效果模式无循环与位移动画，卸载时取消在途动画。复核发送、补拉、贴底和已读行为
- [ ] 每次 UI 改动后 `cd apps/web && npm run build`（含 `vue-tsc --noEmit`），复核体积阈值
- [ ] 深色主题：静态对比度、token 审计与构建已通过；四档宽度 / 缩放 / Android 安全区与切换后草稿、连接状态的目视验收仍待执行
- [ ] 批次 B 目视与实测：390 / 900 / 1200 / 1440px、800 / 801px 边界、浅深色、100% / 125% 缩放与系统大字体；同一组合成会话核对长昵称、未读、免打扰、草稿、发送失败与群聊；前插历史、新消息与图片解码后的锚点漂移 ≤8 CSS px；缓存命中切会话至首屏可读 P95 ≤250ms、本地发送回显 P95 ≤100ms；软键盘弹出后输入框与发送按钮可见、贴底与历史位置均不跳

> 按 `AGENTS.md` §11.2 默认不运行测试；需要执行时按 §11.4 先申请范围与耗时。

## 7. 废弃资产登记

旧 UI 资产于 2026-11-12 标记废弃。历次归档清单与原因见 `docs/deprecated/README.md`。

| 归档路径 | 原路径 | 内容 |
|---|---|---|
| `docs/deprecated/ui/` | `docs/ui/` | 旧 `README.md`、`chat-theme-preview.png`、`screens-before/`、`screens-after*/`，155 文件约 11 MB |
| `docs/deprecated/EriseChat_UI_交互验收包_V1.1/` | 同名原路径 | 离线交互工作台、九张参考图、静态 / 交互 HTML、`UI-验收标准.md`，34 文件约 11 MB |

- 归档目录整体由 `.gitignore` 排除，不入库；其中 3 个 markdown 文件头部已加「已废弃」横幅。
- 废弃原因：截图停留在旧界面状态；参考包 V1.1 早期即注明「仅作视觉方向与交互路径参考，组件位置、尺寸、文案、演示数据均不直接采用」。
- **替代关系**：旧 `docs/ui/README.md` → 本文件；`UI-验收标准.md` → `docs/web.md` §7 + `AGENTS.md` §14；改造前后截图 → 不再保留基线，需要时按当前构建重新截图。
- 归档文件不删除、不改写内容（仅追加横幅），保留原始字节供追溯。

## 8. 维护约定

- 每次较大 UI 改动后更新本文件 §2（变更）与 §3（基线），保持「文档 = 当前源码」。
- 约束变更先改 `AGENTS.md` §14，再同步本文件 §4；界面文案规则变更须同时检查 §2.13。
- 新截图、对比图、验收包一律放本地且不入库（`AGENTS.md` §4），不得写回 `docs/ui/`。
- 需要废弃本文件时，同样移入 `docs/deprecated/` 并加废弃横幅，再在此路径新建现行版。

## 9. 深色主题实施规格（文档已解冻，实现待后续）

> **状态（2026-11-12）**：深色主题**已实现**。冻结条款已撤销，`Settings.vue` 开放浅色 / 深色两个可点击入口。本章保留为实施规格与验收依据；静态校验（14 组对比度、token 审计、构建与体积）已通过，四档宽度 / 缩放 / 真机目视验收仍待按 `AGENTS.md` §11.4 授权执行。
> 硬约束见 `AGENTS.md` §14.2；本章是实施规格，不替代硬规则。

### 9.1 主题变更前置条件（实现时已满足静态部分；新增或修改主题仍须逐项复核）

1. **token 审计**：已通过，`apps/web/src` 内 `--ec-*` 定义/引用对比结果为「无未定义引用」；组件内无裸色值（`Avatar.vue` 的 JS 哈希色板与 `core/imageCompress.ts` 的 canvas 填充色属数据资产例外）。
2. **主题文件**：已新增 `styles/themes/dark.css`，用 `html[data-ec-theme='dark']` 覆写 §9.2 列出的全部语义 token；`variables.css` 的 `:root` 保持浅色回退基线。
3. **对比度**：正文与背景 ≥4.5:1、组件边界 ≥3:1；14 组关键色对静态校验全部达标（正文 13.62:1、次要文字 7.87:1、白字气泡 5.17:1、组件边框 3.17:1 等）。弱分割线 `--ec-border-soft` 属装饰性、不承载边界信息，按视觉层次单独判断。
4. **构建与目视**：`npm run build` 已通过、体积阈值未越；四档宽度 + 100%/125% 缩放 + Android 安全区下两套主题的目视验收**仍待按 §11.4 授权执行**。

### 9.2 必须覆写的 token 清单

以 `styles/variables.css` / `styles/themes/azure.css` 的实际定义为准，按类别：

| 类别 | token |
|---|---|
| 品牌与状态 | `--ec-brand-050/100/500/600/700`、`--ec-success`、`--ec-online`、`--ec-danger`、`--ec-warning`、`--ec-warning-border/surface/strong`、`--ec-warning-soft` |
| 文本 | `--ec-text-primary/secondary/tertiary`、`--ec-text-inverse`、`--ec-text-on-self-soft`、`--ec-disabled` |
| 表面与背景 | `--ec-bg-canvas`、`--ec-surface`、`--ec-surface-hover`、`--ec-list-bg`、`--ec-nav-bg`、`--ec-chat-bg-a/b/c/d`、`--ec-chat-glow-a/b`、`--ec-chat-gradient`、`--ec-header-bg` |
| 边框与分隔 | `--ec-border`、`--ec-border-soft`、`--ec-border-strong`、`--ec-bubble-other-border`、`--ec-bubble-self-border` |
| 气泡与媒体 | `--ec-bubble-other`、`--ec-bubble-self`、`--ec-bubble-self-bg`、`--ec-media-surface/hover`、`--ec-media-border`、`--ec-media-icon-surface`、`--ec-media-track`、`--ec-bubble-self-overlay`、`--ec-bubble-self-overlay-soft` |
| 阴影与遮罩 | `--ec-shadow-*` 全组、`--ec-shadow-bubble/self`、`--ec-shadow-media`、`--ec-shadow-badge`、`--ec-composer-shadow`、`--ec-scrim`、`--ec-overlay`、`--ec-overlay-border`、`--ec-overlay-hover` |
| 焦点与选中 | `--ec-focus-ring`、`--ec-focus-shadow`、`--ec-row-active-bg`、`--ec-drop-overlay`、`--ec-date-badge-bg` |
| 预览示意 | `--ec-theme-preview-light/dark`（设置页色卡，两套主题下都要保持可辨） |

> 新增 token 必须同时写入 `variables.css`（回退基线）与 `themes/dark.css`（主题覆写），并 grep 校验使用点——CSS 自定义属性写错名会静默失效。尺寸 / 间距 / 圆角 / 动效类 token 不需要按主题覆写。

### 9.3 主题切换机制

- `core/theme.ts` 由静态 `ecThemeOverrides` 改为按当前主题返回 Naive UI `themeOverrides`；`App.vue` 用 computed 传给 `NConfigProvider`，避免组件库控件在深色下仍是浅色。
- `index.html` 的静态 `data-ec-theme="azure"` 改为运行时驱动：在 `stores/settings.ts` 增加 `theme: 'azure' | 'dark'`（枚举白名单校验、本机 localStorage、不同步服务端），`App.vue` watch 写 `document.documentElement.dataset.ecTheme`；`main.ts` 同时引入两套主题 CSS。
- 参考 U-08 已落地的 `html[data-ec-font]` / `data-ec-density` 覆写方式，保持「组件不感知具体取值」。
- **不做**系统主题自动跟随（避免引入 `matchMedia` 监听与首屏闪烁），仅提供显式选择；若后续要做须单独评估。

### 9.4 设置页入口规格

- 「主题模式」保留浅色与深色两张卡；移除深色卡上的「即将上线」灰显与 `aria-disabled`，改为可点击、可键盘聚焦，选中态沿用现有 `check` 图标与 `role="status"`。
- 界面文案按 §14.1 只留操作标签「浅色」「深色」，不写原理或说明；说明放 `docs/`。
- 切换后立即生效（无需刷新），且不影响已加载消息、输入草稿与连接状态。
- 入口放开必须与 §9.1 前置条件、§9.5 验收**同批代码改动**一起落地，不允许先给可点入口再补主题。

### 9.5 验收清单

- [x] 两套主题下 `--ec-*` 定义/引用审计均无未定义引用，无组件裸色值
- [x] 正文对比度 ≥4.5:1；组件边界 ≥3:1（14 组静态校验全部达标）
- [ ] 媒体卡、日期胶囊、半透明顶栏、图片预览遮罩、断线横幅、主题预览色卡在深色下不糊成一片（待目视）
- [ ] Naive UI 控件（弹窗、开关、输入框、消息提示）随主题切换（代码已接 `ecThemeOverridesFor`，待目视）
- [ ] 会话列表、聊天页、设置页、登录页、收藏页在 1440/1200/900/390 四档与 100%/125% 缩放下无错位（待目视）
- [ ] Android 安全区与状态栏、软键盘弹出在深色下正常（待真机）
- [x] `npm run build` 通过；入口 85.23 KB、全站 257.92 KB gzip，均在阈值内
- [ ] 切换主题不丢草稿、不断线、不改变已读游标（待交互验收）

### 9.6 风险与回滚

- **CSS 变量静默失效**：深色下某个 token 漏覆写不会报错，只会沿用浅色值 → 逐 token 对照 + grep 校验。
- **半透明与叠加色**：`--ec-header-bg`、`--ec-bubble-self-overlay*` 在深色底上可能失去层次 → 单独目视。
- **Naive UI 主题 overrides**：组件库控件未跟随会形成「局部浅色」→ 优先修 `core/theme.ts`。
- **体积**：新增一套主题 CSS 与设置字段后复核阈值。
- **回滚**：改动只在 `apps/web` 前端样式与设置层，无协议帧、库表、服务端改动；按提交粒度 revert 即可，不影响用户数据。
