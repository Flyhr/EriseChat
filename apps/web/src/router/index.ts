import { createRouter, createWebHashHistory, createWebHistory, type RouteRecordRaw } from 'vue-router'
import type { Component } from 'vue'
import { chatWs } from '../core/ws'
import { isConversationIdLike } from '../core/desktop'
import { isInviteTokenLike } from '../core/inviteToken'
import { useAuthStore } from '../stores/auth'

/** 一级页面：Web 与 Android 各自注入自己的实现，路由表共用。 */
export type ClientPage = () => Promise<{ default: Component }>

export interface ClientPages {
  login: ClientPage
  chat: ClientPage
  contacts: ClientPage
  favorites: ClientPage
  settings: ClientPage
  join: ClientPage
  // Android 二级页：Android 入口注入自己的实现；Web 不注入时回落为同一文件。
  newGroup?: ClientPage
  favoriteDetail?: ClientPage
}

// 路由表（docs/project-overview.md §7.2）；页面组件懒加载，减小首屏体积。
// Electron 打包态由 file:// 加载 index.html：history 模式在 file 协议下无法工作（路径即文件路径），
// 使用 hash 路由（file:///…/index.html#/login）；Web 部署仍用 history 模式保持正常 URL。
const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:'

/** 登录态存在但尚未建连时补建（如刷新后从 localStorage 恢复登录态直达受保护页；M2-03）。 */
function ensureChatConnection(auth: ReturnType<typeof useAuthStore>): void {
  if (auth.accessToken === null) return
  if (chatWs.state === 'idle' || chatWs.state === 'closed') {
    chatWs.setAuth(auth.accessToken, auth.deviceId)
    chatWs.connect()
  }
}

export function createClientRouter(pages: ClientPages) {
  const routes: RouteRecordRaw[] = [
    { path: '/', redirect: '/chat' },
    // /login 使用 blank 布局（无左侧导航，登录页视觉不变；UI-01）。
    { path: '/login', name: 'login', component: pages.login, meta: { layout: 'blank' } },
    { path: '/chat/:conversationId?', name: 'chat', component: pages.chat },
    { path: '/contacts', name: 'contacts', component: pages.contacts },
    {
      path: '/contacts/add-friend',
      name: 'add-friend',
      component: () => import('../components/AddFriendPage.vue'),
      meta: { hideBottomNav: true },
    },
    { path: '/contacts/join-group', name: 'join-group', component: pages.join, meta: { hideBottomNav: true } },
    { path: '/favorites', name: 'favorites', component: pages.favorites },
    { path: '/settings', name: 'settings', component: pages.settings },
    // 群邀请链接落地页（C1c）：blank 布局，登录后确认加入；未登录时守卫把令牌带进登录页。
    { path: '/join/:token', name: 'join', component: pages.join, meta: { layout: 'blank' } },
    // Android 二级页：独立界面，不显示底部导航（AGENTS 2.13）。
    {
      path: '/new-group',
      name: 'new-group',
      meta: { hideBottomNav: true },
      component: pages.newGroup ?? (() => import('../android/pages/AndroidNewGroup.vue')),
    },
    {
      path: '/favorites/:messageId',
      name: 'favorite-detail',
      meta: { hideBottomNav: true },
      component: pages.favoriteDetail ?? (() => import('../android/pages/AndroidFavoriteDetail.vue')),
    },
    { path: '/admin', name: 'admin', component: () => import('../pages/Admin.vue') },
    { path: '/download', name: 'download', component: () => import('../pages/Download.vue') },
    { path: '/:pathMatch(.*)*', redirect: '/chat' },
  ]

  const router = createRouter({
    history: isFileProtocol ? createWebHashHistory() : createWebHistory(),
    routes,
  })

  // 登录守卫（M2-02）：未登录访问非 /login 一律回登录页；已登录访问 /login 直接进聊天。
  // 守卫在 app.use(pinia)/app.use(router) 后的首次导航时执行，此时 pinia 已激活。
  router.beforeEach((to) => {
    const auth = useAuthStore()
    if (!auth.isLoggedIn && to.name !== 'login') {
      // 未登录直达会话链接：只把格式校验过的会话 ID 带到登录页，不接受任意重定向 URL。
      // 会话访问权仍由服务端在加载会话时校验，前端不预判权限。
      const conversationId = to.name === 'chat' ? to.params.conversationId : undefined
      const target = isConversationIdLike(conversationId) ? conversationId : null
      // 群邀请链接同理：只带格式合法的令牌，登录成功后回到落地页由用户确认加入。
      const joinToken = to.name === 'join' ? to.params.token : undefined
      const inviteToken = isInviteTokenLike(joinToken) ? joinToken : null
      const query = target ? { conversationId: target } : inviteToken ? { join: inviteToken } : {}
      return { name: 'login', query }
    }
    if (auth.isLoggedIn && to.name === 'login') {
      return { name: 'chat' }
    }
    if (auth.isLoggedIn) ensureChatConnection(auth)
    return true
  })

  return router
}
