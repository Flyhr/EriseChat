<script setup lang="ts">
import { h, ref } from 'vue'
import { useRouter } from 'vue-router'
import { NDropdown } from 'naive-ui'
import { usersApi, type UserProfile } from '../api/users'
import { friendlyError } from '../core/errorMessages'
import { isInviteTokenLike } from '../core/inviteToken'
import AppDialog from './AppDialog.vue'
import AppIcon from './AppIcon.vue'
import Avatar from './Avatar.vue'

const emit = defineEmits<{
  'create-group': []
  'request-friend': [user: UserProfile]
  'open-requests': []
}>()
const router = useRouter()
const options = [
  { key: 'create', label: '新建群聊', icon: () => h(AppIcon, { name: 'groups' }) },
  { key: 'join', label: '加入群聊', icon: () => h(AppIcon, { name: 'link' }) },
  { key: 'friend', label: '添加好友', icon: () => h(AppIcon, { name: 'user' }) },
]
const menuOpen = ref(false)
const dialogOpen = ref(false)
const joining = ref(false)
const input = ref('')
const error = ref('')
const searching = ref(false)
const results = ref<UserProfile[] | null>(null)

function select(key: string): void {
  if (key === 'create') {
    emit('create-group')
    return
  }
  joining.value = key === 'join'
  dialogOpen.value = true
}

function closeDialog(): void {
  dialogOpen.value = false
  input.value = ''
  error.value = ''
  results.value = null
}

// 仅提取邀请标识，预览和确认加入仍由当前服务器处理，不打开粘贴的外部网址。
function previewInvite(value: string): void {
  const token = /^(?:https?:\/\/[^/?#\s]+)?\/join\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(value)?.[1]
  if (!isInviteTokenLike(token)) {
    error.value = '请输入有效的群邀请链接'
    return
  }
  closeDialog()
  void router.push({ name: 'join', params: { token } })
}

async function submit(): Promise<void> {
  if (!dialogOpen.value || searching.value) return
  const value = input.value.trim()
  if (joining.value) return previewInvite(value)
  if (!value) {
    error.value = '请输入昵称或邮箱'
    return
  }
  searching.value = true
  error.value = ''
  try {
    results.value = (await usersApi.search(value)).users
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    searching.value = false
  }
}

function chooseUser(user: UserProfile): void {
  closeDialog()
  if (user.relation === 'incoming') emit('open-requests')
  else emit('request-friend', user)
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

  <AppDialog
    :open="dialogOpen"
    :title="joining ? '加入群聊' : '添加好友'"
    :confirm-text="joining ? '查看群聊' : searching ? '搜索中…' : '搜索'"
    :busy="searching"
    @cancel="closeDialog"
    @confirm="submit"
  >
    <form @submit.prevent="submit">
      <input
        v-model="input"
        class="contacts-add__input"
        autofocus
        autocomplete="off"
        :readonly="searching"
        :maxlength="joining ? undefined : 64"
        :placeholder="joining ? '粘贴群邀请链接' : '输入昵称或完整邮箱'"
        :aria-label="joining ? '群邀请链接' : '昵称或完整邮箱'"
        :enterkeyhint="joining ? 'go' : 'search'"
        @input="error = ''; results = null"
      />
    </form>
    <p v-if="error" class="contacts-add__error" role="alert">{{ error }}</p>
    <p v-else-if="results?.length === 0" class="contacts-add__empty" role="status">未找到用户</p>
    <ul v-else-if="results" class="contacts-add__results" aria-label="用户搜索结果">
      <li v-for="user in results" :key="user.userId">
        <button
          type="button"
          class="contacts-add__user"
          :disabled="searching || user.relation === 'friend' || user.relation === 'outgoing'"
          @click="chooseUser(user)"
        >
          <Avatar :display-name="user.displayName" :avatar-file-id="user.avatarFileId ?? undefined" :size="36" />
          <span class="contacts-add__name">{{ user.displayName }}</span>
          <span v-if="user.relation === 'friend'">已是好友</span>
          <span v-else-if="user.relation === 'outgoing'">已申请</span>
          <span v-else-if="user.relation === 'incoming'">查看申请</span>
          <span v-else>添加</span>
        </button>
      </li>
    </ul>
  </AppDialog>
</template>

<style scoped>
.contacts-add__input {
  width: 100%;
  min-height: var(--ec-touch-target);
  padding-inline: var(--ec-space-3);
  border: 1px solid var(--ec-border-strong);
  border-radius: var(--ec-radius-md);
  background: var(--ec-surface);
  color: var(--ec-text-primary);
}

.contacts-add__input:focus {
  border-color: var(--ec-brand-500);
}

/* 弹窗正文可滚动，焦点环内收一个描边宽度，避免在边缘被裁切。 */
.contacts-add__input:focus-visible,
.contacts-add__user:focus-visible {
  outline-offset: calc(-1 * var(--ec-focus-width));
}

.contacts-add__results,
.contacts-add__error,
.contacts-add__empty {
  margin: var(--ec-space-3) 0 0;
  padding: 0;
  list-style: none;
  color: var(--ec-text-secondary);
}

.contacts-add__error {
  color: var(--ec-danger);
}

.contacts-add__user {
  display: flex;
  align-items: center;
  gap: var(--ec-space-2);
  width: 100%;
  min-height: var(--ec-touch-target);
  padding: var(--ec-space-2);
  border: none;
  border-radius: var(--ec-radius-md);
  background: transparent;
  color: var(--ec-brand-600);
}

.contacts-add__user:disabled {
  color: var(--ec-text-secondary);
}

.contacts-add__user:enabled:is(:hover, :focus-visible) {
  background: var(--ec-surface-hover);
}

.contacts-add__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--ec-text-primary);
}
</style>
