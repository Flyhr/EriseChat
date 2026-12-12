<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import ContactActionPage from '../../components/ContactActionPage.vue'
import GroupCreateForm from '../../components/GroupCreateForm.vue'
import type { Conversation } from '../../types/frames'

// Android 独立页（AGENTS §14.5）：不再使用弹窗，底栏由 App.vue 在该路由隐藏。
const router = useRouter()
const form = ref<InstanceType<typeof GroupCreateForm> | null>(null)
const submitting = ref(false)

function submit(): void {
  void form.value?.submit()
}

function onCreated(conversation: Conversation): void {
  void router.replace({ name: 'chat', params: { conversationId: conversation.conversationId } })
}
</script>

<template>
  <ContactActionPage
    title="新建群聊"
    :action="submitting ? '创建中…' : '创建群聊'"
    :busy="submitting"
    fallback="chat"
    @submit="submit"
  >
    <GroupCreateForm ref="form" @busy="submitting = $event" @created="onCreated" />
  </ContactActionPage>
</template>
