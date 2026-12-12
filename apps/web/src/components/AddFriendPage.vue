<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { usersApi, type UserProfile } from '../api/users'
import { friendlyError } from '../core/errorMessages'
import { useFriendsStore } from '../stores/friends'
import ContactActionPage from './ContactActionPage.vue'
import Avatar from './Avatar.vue'

type Target = Pick<UserProfile, 'userId' | 'displayName' | 'avatarFileId'>
const router = useRouter()
const friends = useFriendsStore()
const input = ref('')
const error = ref('')
const searching = ref(false)
const results = ref<UserProfile[] | null>(null)
const message = ref('')
const sending = ref(false)
const messageLimit = 100

// 资料页和联系人搜索可直接带入对象，昵称和头像无需写入地址栏。
const { friendId, friendName, friendAvatar } = router.options.history.state
const target = ref<Target | null>(
  typeof friendId === 'string' && typeof friendName === 'string'
    ? { userId: friendId, displayName: friendName, avatarFileId: typeof friendAvatar === 'string' ? friendAvatar : undefined }
    : null,
)

async function search(): Promise<void> {
  if (searching.value) return
  const value = input.value.trim()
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
  if (user.relation === 'incoming') {
    void router.replace({ name: 'contacts', query: { tab: 'requests' } })
    return
  }
  target.value = user
}

function changeUser(): void {
  target.value = null
  message.value = ''
  error.value = ''
}

async function send(): Promise<void> {
  if (!target.value || sending.value) return
  sending.value = true
  error.value = ''
  try {
    await friends.sendRequest(target.value.userId, message.value.trim() || undefined)
    if (router.currentRoute.value.name === 'add-friend') {
      if (router.options.history.state.back) router.back()
      else await router.replace({ name: 'contacts' })
    }
  } catch (cause) {
    error.value = friendlyError(cause)
  } finally {
    sending.value = false
  }
}
</script>

<template>
  <ContactActionPage
    title="添加好友"
    :action="target ? (sending ? '发送中…' : '发送申请') : undefined"
    :busy="sending"
    @submit="send"
  >
    <template v-if="target">
      <div class="contacts-add__user">
        <Avatar :display-name="target.displayName" :avatar-file-id="target.avatarFileId ?? undefined" :size="44" />
        <strong class="contacts-add__name">{{ target.displayName }}</strong>
        <button type="button" class="contacts-add__change" :disabled="sending" @click="changeUser">更换</button>
      </div>
      <label class="contacts-add__label" for="friend-message">申请附言（可选）</label>
      <textarea
        id="friend-message"
        v-model="message"
        class="contact-field"
        rows="3"
        placeholder="介绍一下自己"
        :maxlength="messageLimit"
        :readonly="sending"
      />
    </template>
    <form v-else class="contacts-add__search" @submit.prevent="search">
      <input
        v-model="input"
        class="contact-field"
        type="search"
        autocomplete="off"
        :readonly="searching"
        maxlength="64"
        placeholder="输入昵称或完整邮箱"
        aria-label="昵称或完整邮箱"
        enterkeyhint="search"
        @input="error = ''; results = null"
      />
      <button class="contacts-add__search-button" type="submit" :disabled="searching">
        {{ searching ? '搜索中…' : '搜索' }}
      </button>
    </form>
    <p v-if="error" class="contact-feedback" role="alert">{{ error }}</p>
    <p v-else-if="results?.length === 0" class="contact-feedback" role="status">未找到用户</p>
    <ul v-else-if="!target && results" class="contacts-add__results" aria-label="用户搜索结果">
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
  </ContactActionPage>
</template>

<style scoped>
.contacts-add__search {
  display: flex;
  gap: var(--ec-space-2);
}

.contacts-add__search input {
  min-width: 0;
}

.contacts-add__search-button {
  flex: none;
  padding: 0 var(--ec-space-4);
  border: none;
  border-radius: var(--ec-radius-input);
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
}

.contacts-add__label {
  display: block;
  margin: var(--ec-space-4) 0 var(--ec-space-2);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
}

.contacts-add__change {
  min-height: var(--ec-touch-target);
  border: none;
  background: transparent;
  color: var(--ec-brand-600);
}

.contacts-add__results {
  margin: var(--ec-space-3) 0 0;
  padding: 0;
  list-style: none;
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
  background: var(--ec-surface);
  color: var(--ec-brand-600);
}

.contacts-add__results li + li {
  margin-top: var(--ec-space-1);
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
