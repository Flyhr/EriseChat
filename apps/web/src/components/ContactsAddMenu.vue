<script setup lang="ts">
import { h, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NDropdown } from 'naive-ui'
import AppIcon from './AppIcon.vue'

const emit = defineEmits<{ 'create-group': [] }>()
const router = useRouter()
const options = [
  { key: 'create', label: '新建群聊', icon: () => h(AppIcon, { name: 'groups' }) },
  { key: 'join', label: '加入群聊', icon: () => h(AppIcon, { name: 'link' }) },
  { key: 'friend', label: '添加好友', icon: () => h(AppIcon, { name: 'user' }) },
]
const menuOpen = ref(false)

function select(key: string): void {
  if (key === 'create') emit('create-group')
  else void router.push({ name: key === 'join' ? 'join-group' : 'add-friend' })
}
</script>

<template>
  <NDropdown
    v-model:show="menuOpen"
    trigger="click"
    placement="bottom-end"
    size="huge"
    :options="options"
    @select="select"
  >
    <slot :expanded="menuOpen" />
  </NDropdown>
</template>
