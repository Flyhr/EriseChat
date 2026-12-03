import { mountClient } from './bootstrap'
import WebLayout from './ui/WebLayout.vue'

mountClient(WebLayout, {
  login: () => import('./pages/Login.vue'),
  chat: () => import('./pages/Chat.vue'),
  contacts: () => import('./pages/Contacts.vue'),
  favorites: () => import('./pages/Favorites.vue'),
  settings: () => import('./pages/Settings.vue'),
  join: () => import('./pages/JoinGroup.vue'),
})
