<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { inviteLinksApi, type GroupInvitePreview } from '../api/inviteLinks'
import { resolveServerOrigin } from '../core/config'
import { friendlyError } from '../core/errorMessages'
import { isInviteTokenLike } from '../core/inviteToken'
import { showToast } from '../core/toast'
import { useAuthStore } from '../stores/auth'
import ContactActionPage from '../components/ContactActionPage.vue'
import Avatar from '../components/Avatar.vue'
import { useConversationsStore } from '../stores/conversations'

// 群邀请链接落地页（C1c）：登录后由用户确认再加入；服务端负责有效期、撤销、发起人权限、
// 拉黑与群容量校验，页面只展示预览与结果。令牌不写入日志、不展示明文。
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const conversations = useConversationsStore()

// 令牌跟随当前路由：同一应用内从 /join/A 切到 /join/B 会复用本组件，不能只在挂载时读一次。
const direct = computed(() => route.name === 'join')
const link = ref('')
const pastedToken = ref('')
const token = computed(() => direct.value ? String(route.params.token ?? '') : pastedToken.value)
const loading = ref(false)
const joining = ref(false)
const preview = ref<GroupInvitePreview | null>(null)
const errorMessage = ref('')
// 预览请求序号：切换链接后旧请求返回时直接丢弃，不能覆盖新链接的加载态与预览。
let previewRequest = 0

watch(token, () => void loadPreview(), { immediate: true })

async function loadPreview(): Promise<void> {
  const currentToken = token.value
  const request = ++previewRequest
  preview.value = null
  errorMessage.value = ''
  loading.value = false
  if (!direct.value && !currentToken) return
  if (!isInviteTokenLike(currentToken)) {
    errorMessage.value = '邀请链接无效'
    return
  }
  loading.value = true
  try {
    const result = await inviteLinksApi.preview(currentToken)
    if (request !== previewRequest) return
    preview.value = result
  } catch (error) {
    if (request !== previewRequest) return
    errorMessage.value = friendlyError(error)
  } finally {
    if (request === previewRequest) loading.value = false
  }
}

/** 兑换发起时的登录身份；响应回来时用于判断期间是否退出登录、被踢、切换账号或服务器。 */
interface JoinSession {
  token: string | null
  userId: string
  origin: string
}

function captureSession(): JoinSession {
  return { token: auth.accessToken, userId: auth.user?.userId ?? '', origin: resolveServerOrigin() }
}

function isSameSession(session: JoinSession): boolean {
  return (
    auth.accessToken === session.token &&
    (auth.user?.userId ?? '') === session.userId &&
    resolveServerOrigin() === session.origin
  )
}

async function join(): Promise<void> {
  if (joining.value) return
  // 兑换绑定点击时的令牌：地址已切到别的链接时不得沿用旧预览的令牌。
  const currentToken = token.value
  if (!isInviteTokenLike(currentToken)) return
  const session = captureSession()
  if (!session.token) return
  joining.value = true
  try {
    const conversation = await inviteLinksApi.join(currentToken)
    // 迟到的成功响应：期间已退出登录/被踢/切换账号或服务器，或地址已切到别的链接时，
    // 不得把旧会话写回缓存（upsert 会写 IndexedDB），也不再提示与跳转。
    if (!isSameSession(session) || currentToken !== token.value) return
    conversations.upsert([conversation])
    showToast('已加入群聊', 'success')
    await router.replace({ name: 'chat', params: { conversationId: conversation.conversationId } })
  } catch (error) {
    if (!isSameSession(session) || currentToken !== token.value) return
    showToast(friendlyError(error), 'error')
  } finally {
    joining.value = false
  }
}

function openConversation(): void {
  if (!preview.value) return
  void router.replace({ name: 'chat', params: { conversationId: preview.value.conversationId } })
}

const action = computed(() => {
  if (joining.value) return '加入中…'
  if (loading.value) return '正在查看…'
  if (preview.value?.alreadyMember) return '进入群聊'
  if (preview.value && !preview.value.revoked && !preview.value.expired) return '加入群聊'
  return direct.value ? '回到消息' : '查看群聊'
})

function submit(): void {
  if (loading.value || joining.value) return
  const group = preview.value
  if (group?.alreadyMember) return openConversation()
  if (group && !group.revoked && !group.expired) {
    void join()
    return
  }
  if (direct.value) {
    void router.replace({ name: 'chat' })
    return
  }
  // 只取邀请标识，始终通过当前服务器预览，绝不打开粘贴的网址。
  const value = link.value.trim()
  const id = /^(?:https?:\/\/[^/?#\s]+)?\/join\/([^/?#\s]+)\/?(?:[?#].*)?$/i.exec(value)?.[1]
  if (!isInviteTokenLike(id)) {
    errorMessage.value = '请输入有效的群邀请链接'
    return
  }
  if (id === pastedToken.value) void loadPreview()
  else pastedToken.value = id
}

function clearPreview(): void {
  pastedToken.value = ''
  errorMessage.value = ''
  preview.value = null
}
</script>

<template>
  <ContactActionPage
    title="加入群聊"
    :action="action"
    :fallback="direct ? 'chat' : 'contacts'"
    :busy="joining"
    :disabled="loading"
    @submit="submit"
  >
    <!-- 键盘只触发预览，加入必须显式点击页面底部的确认按钮。 -->
    <form v-if="!direct" @submit.prevent="!preview && submit()">
      <input
        v-model="link"
        class="contact-field"
        type="text"
        autocomplete="off"
        autocapitalize="off"
        :spellcheck="false"
        :readonly="joining"
        placeholder="粘贴群邀请链接"
        aria-label="群邀请链接"
        enterkeyhint="go"
        @input="clearPreview"
      />
    </form>
    <p v-if="errorMessage" class="contact-feedback" role="alert">{{ errorMessage }}</p>
    <template v-else-if="preview">
      <section class="group-preview" aria-label="群聊信息">
        <Avatar :display-name="preview.title" :size="44" />
        <div>
          <h2>{{ preview.title }}</h2>
          <p>群主 {{ preview.creatorDisplayName }} · {{ preview.memberCount }}/{{ preview.maxMembers }} 人</p>
        </div>
      </section>
      <p v-if="preview.alreadyMember" class="contact-feedback">你已在该群聊中</p>
      <p v-else-if="preview.revoked" class="contact-feedback" role="alert">邀请链接已撤销</p>
      <p v-else-if="preview.expired" class="contact-feedback" role="alert">邀请链接已过期</p>
    </template>
  </ContactActionPage>
</template>

<style scoped>
.group-preview {
  display: flex;
  align-items: center;
  gap: var(--ec-space-3);
  padding: var(--ec-space-3);
  border-radius: var(--ec-radius-panel);
  background: var(--ec-surface);
  overflow-wrap: anywhere;
}

form + .group-preview {
  margin-top: var(--ec-space-3);
}

.group-preview h2 {
  margin: 0;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-body);
}

.group-preview p {
  margin: var(--ec-space-1) 0 0;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
}
</style>
