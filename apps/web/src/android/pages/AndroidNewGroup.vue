<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import AppIcon from '../../components/AppIcon.vue'
import GroupCreateForm from '../../components/GroupCreateForm.vue'
import type { Conversation } from '../../types/frames'

// Android 独立页（AGENTS §14.5）：不再使用弹窗，底栏由 App.vue 在该路由隐藏。
const router = useRouter()
const form = ref<InstanceType<typeof GroupCreateForm> | null>(null)
const submitting = ref(false)

function goBack(): void {
  // 提交中不允许离开：服务端可能随后创建成功，用户会错过成功跳转或失败提示。
  if (submitting.value) return
  // 只有站内上一页才回退；直接进入该页（无路由历史）时回会话列表。
  const back = router.options.history.state.back
  if (typeof back === 'string' && back.length > 0) router.back()
  else void router.replace({ name: 'chat' })
}

function submit(): void {
  void form.value?.submit()
}

function onCreated(conversation: Conversation): void {
  void router.replace({ name: 'chat', params: { conversationId: conversation.conversationId } })
}
</script>

<template>
  <main class="new-group-page">
    <header class="new-group-page__header">
      <button
        class="new-group-page__back"
        type="button"
        aria-label="返回"
        :disabled="submitting"
        @click="goBack"
      >
        <AppIcon name="back" :size="20" />
      </button>
      <h1 class="new-group-page__title">新建群聊</h1>
    </header>

    <div class="new-group-page__body">
      <GroupCreateForm ref="form" @busy="submitting = $event" @created="onCreated" />
    </div>

    <footer class="new-group-page__footer">
      <button
        class="new-group-page__submit"
        type="button"
        :disabled="submitting"
        @click="submit"
      >
        {{ submitting ? '创建中…' : '创建群聊' }}
      </button>
    </footer>
  </main>
</template>

<style scoped src="../../styles/pages/android-new-group.css"></style>
