import { ref } from 'vue'

// 页面级临时隐藏 Android 底栏：仅用于占满整屏的操作态（例如收藏多选），
// 由页面自行开启，离开页面必须复位，避免底栏永久消失。
export const bottomNavHidden = ref(false)
