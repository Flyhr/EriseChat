// 新建群聊弹窗（Web 与桌面）：外壳只负责标题、确认按钮与关闭方式，
// 字段与提交逻辑在 GroupCreateForm（与 Android 独立页共用同一份）。
<script setup lang="ts">
import { ref, watch } from 'vue'
import type { Conversation } from '../types/frames'
import GroupCreateForm from './GroupCreateForm.vue'
import AppDialog from './AppDialog.vue'

const props = defineProps<{ open: boolean }>()
const emit = defineEmits<{ close: []; created: [conversation: Conversation] }>()

const form = ref<InstanceType<typeof GroupCreateForm> | null>(null)
const submitting = ref(false)

watch(
  () => props.open,
  (open) => {
    if (open) form.value?.reset()
  },
)

function submit(): void {
  void form.value?.submit()
}

function onCreated(conversation: Conversation): void {
  emit('created', conversation)
  emit('close')
}
</script>

<template>
  <AppDialog
    :open="open"
    title="新建群聊"
    confirm-text="创建群聊"
    :busy="submitting"
    wide
    @confirm="submit"
    @cancel="emit('close')"
  >
    <GroupCreateForm
      ref="form"
      @busy="submitting = $event"
      @created="onCreated"
    />
  </AppDialog>
</template>
