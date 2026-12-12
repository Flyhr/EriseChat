import { mountClient } from './bootstrap'
import AndroidLayout from './android/AndroidLayout.vue'
import './styles/pages/android-new-group.css'

mountClient(AndroidLayout, {
  login: () => import('./android/pages/AndroidLogin.vue'),
  chat: () => import('./android/pages/AndroidChat.vue'),
  contacts: () => import('./android/pages/AndroidContacts.vue'),
  favorites: () => import('./android/pages/AndroidFavorites.vue'),
  settings: () => import('./android/pages/AndroidSettings.vue'),
  join: () => import('./android/pages/AndroidJoinGroup.vue'),
  newGroup: () => import('./android/pages/AndroidNewGroup.vue'),
  favoriteDetail: () => import('./android/pages/AndroidFavoriteDetail.vue'),
})
