// 联系人页逻辑：Web 与 Android 联系人页共用的页面逻辑，模板绑定由各页自行渲染。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { blocksApi } from '../api/blocks'
import type { UserProfile } from '../api/users'
import type { Conversation, Message } from '../types/frames'
import type { Friend, FriendRequest } from '../types/frames'
import AppDialog from '../components/AppDialog.vue'
import SearchInput from '../components/SearchInput.vue'
import AppIcon from '../components/AppIcon.vue'
import Avatar from '../components/Avatar.vue'
import ContactProfile from '../components/ContactProfile.vue'
import EmptyState from '../components/EmptyState.vue'
import InlineSearchResults from '../components/InlineSearchResults.vue'
import NewGroupDialog from '../components/NewGroupDialog.vue'
import PresenceDot from '../components/PresenceDot.vue'
import { friendlyError } from '../core/errorMessages'
import { useInlineSearch } from '../core/inlineSearch'
import { enter, type MotionHandle } from '../core/motion'
import { showToast } from '../core/toast'
import { useConversationsStore } from '../stores/conversations'
import { useFriendsStore } from '../stores/friends'
import { usePresenceStore } from '../stores/presence'

export function useContactsPage() {

type ContactsTab = 'friends' | 'requests'

/** 资料区所需的最小用户信息（UserProfile 结构兼容；邮箱仅好友与本人有值）。 */
interface ContactUser {
  userId: string
  displayName: string
  email?: string
  avatarFileId?: string | null
}

const MESSAGE_MAX_LENGTH = 100

const router = useRouter()
const conversations = useConversationsStore()
const presence = usePresenceStore()
const friends = useFriendsStore()

const tab = ref<ContactsTab>('friends')

// 搜索态（内联搜索：联系人 + 聊天信息；陌生人单独分类，默认不展示）
const {
  query: searchQuery,
  keyword: searchKeyword,
  category: searchCategory,
  loading: searchLoading,
  error: searchError,
  selfUserId,
  contactMatches,
  strangerMatches,
  messageMatches,
  clear: clearSearch,
  setCategory: setSearchCategory,
  updateUserRelation,
} = useInlineSearch()

// 选中与操作态
const selectedUser = ref<ContactUser | null>(null)
const busyUserId = ref('')
const newGroupOpen = ref(false)

// 拉黑（C1b）：拉黑是有方向的关系，页面只维护「被我拉黑」的用户 ID 集合。
const blockedUserIds = ref<string[]>([])
const blockBusyUserId = ref('')

// 好友加载 / 编辑
const friendLoadError = ref('')
const savingFriendId = ref('')
const removingFriend = ref<Friend | null>(null)
const removingFriendBusy = ref(false)

// 申请处理
const requestBusyId = ref('')
const requestError = ref('')

// 加好友弹窗
const requestTarget = ref<ContactUser | null>(null)
const requestMessage = ref('')
const requestSubmitting = ref(false)
const requestDialogError = ref('')

const incomingCount = computed(() => friends.incomingCount)

const selectedFriend = computed<Friend | null>(() => {
  const userId = selectedUser.value?.userId
  if (!userId) return null
  return friends.friends.find((friend) => friend.userId === userId) ?? null
})

const selectedPresence = computed(() => presence.stateOf(selectedUser.value?.userId))

const selectedRelation = computed<'friend' | 'outgoing' | 'incoming' | null>(() => {
  if (!selectedUser.value) return null
  if (selectedFriend.value) return 'friend'
  const userId = selectedUser.value.userId
  const result =
    contactMatches.value.find((item) => item.userId === userId) ??
    strangerMatches.value.find((item) => item.userId === userId)
  return result?.relation ?? null
})

// ---------------------------------------------------------------------------
// 好友列表
// ---------------------------------------------------------------------------

function selectFriend(friend: Friend): void {
  selectedUser.value = {
    userId: friend.userId,
    displayName: friend.displayName,
    email: friend.email,
    avatarFileId: friend.avatarFileId ?? null,
  }
}

function clearSelection(): void {
  selectedUser.value = null
}

async function ensureFriendsLoaded(): Promise<void> {
  friendLoadError.value = ''
  try {
    await friends.ensureLoaded()
  } catch (error) {
    friendLoadError.value = friendlyError(error)
  }
}

function switchTab(next: ContactsTab): void {
  tab.value = next
  clearSelection()
  requestError.value = ''
  if (next === 'friends') {
    void ensureFriendsLoaded()
  }
}

// U-17：好友首屏骨架一次性入场（5 行，受控 stagger）；真实好友行不加 stagger
// （AGENTS.md §14.9 消息流禁令），切换页签重新出现时重播。
const loadingRef = ref<HTMLElement | null>(null)
let loadingMotion: MotionHandle | null = null

const showFriendsSkeleton = computed(
  () => tab.value === 'friends' && friends.loading && friends.friends.length === 0,
)

function playSkeletonEntrance(): void {
  const container = loadingRef.value
  if (!container) return
  loadingMotion?.cancel()
  loadingMotion = enter(Array.from(container.children), { stagger: true })
}

onMounted(playSkeletonEntrance)
onBeforeUnmount(() => {
  loadingMotion?.cancel()
  loadingMotion = null
})

watch(
  showFriendsSkeleton,
  (show) => {
    if (show) playSkeletonEntrance()
    else loadingMotion?.cancel()
  },
  { flush: 'post' },
)

// ---------------------------------------------------------------------------
// 内联搜索（联系人 + 聊天信息，陌生人单独分类）
// ---------------------------------------------------------------------------

function clearKeyword(): void {
  clearSearch()
}

function searchUserOf(userId: string): UserProfile | undefined {
  return (
    contactMatches.value.find((item) => item.userId === userId) ??
    strangerMatches.value.find((item) => item.userId === userId)
  )
}

function selectSearchUser(user: UserProfile): void {
  selectedUser.value = user
}

function requestSearchFriend(userId: string): void {
  const user = searchUserOf(userId)
  if (user) askRequest(user)
}

/** 点聊天信息：跳到对应会话并定位到该消息（与全局搜索面板同一跳转方式）。 */
async function selectSearchMessage(message: Message): Promise<void> {
  await router.push({
    name: 'chat',
    params: { conversationId: message.conversationId },
    query: { jumpSeq: String(message.seq), jumpMessageId: message.messageId },
  })
}

// ---------------------------------------------------------------------------
// 好友申请
// ---------------------------------------------------------------------------

function askRequest(user: ContactUser): void {
  requestTarget.value = user
  requestMessage.value = ''
  requestDialogError.value = ''
}

async function confirmRequest(): Promise<void> {
  const target = requestTarget.value
  if (!target) return
  const message = requestMessage.value.trim()
  if (message.length > MESSAGE_MAX_LENGTH) {
    requestDialogError.value = `附言不能超过 ${MESSAGE_MAX_LENGTH} 个字符`
    return
  }

  requestSubmitting.value = true
  requestDialogError.value = ''
  try {
    const result = await friends.sendRequest(target.userId, message || undefined)
    updateUserRelation(target.userId, result.autoAccepted ? 'friend' : 'outgoing')
    requestTarget.value = null
  } catch (error) {
    requestDialogError.value = friendlyError(error)
  } finally {
    requestSubmitting.value = false
  }
}

async function acceptRequest(request: FriendRequest): Promise<void> {
  requestBusyId.value = request.requestId
  requestError.value = ''
  try {
    await friends.accept(request.requestId)
  } catch (error) {
    requestError.value = friendlyError(error)
  } finally {
    requestBusyId.value = ''
  }
}

async function rejectRequest(request: FriendRequest): Promise<void> {
  requestBusyId.value = request.requestId
  requestError.value = ''
  try {
    await friends.reject(request.requestId)
  } catch (error) {
    requestError.value = friendlyError(error)
  } finally {
    requestBusyId.value = ''
  }
}

async function cancelRequest(request: FriendRequest): Promise<void> {
  requestBusyId.value = request.requestId
  requestError.value = ''
  try {
    await friends.cancel(request.requestId)
  } catch (error) {
    requestError.value = friendlyError(error)
  } finally {
    requestBusyId.value = ''
  }
}

// ---------------------------------------------------------------------------
// 好友备注 / 删除
// ---------------------------------------------------------------------------

async function saveFriend(payload: { userId: string; remark?: string; groupName?: string }): Promise<void> {
  savingFriendId.value = payload.userId
  try {
    await friends.updateFriend(payload.userId, {
      remark: payload.remark,
      groupName: payload.groupName,
    })
    showToast('好友备注已保存', 'success')
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    savingFriendId.value = ''
  }
}

function askRemoveFriend(friend: Friend): void {
  removingFriend.value = friend
}

async function confirmRemoveFriend(): Promise<void> {
  const friend = removingFriend.value
  if (!friend) return
  removingFriendBusy.value = true
  try {
    await friends.removeFriend(friend.userId)
    if (selectedUser.value?.userId === friend.userId) {
      clearSelection()
    }
    removingFriend.value = null
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    removingFriendBusy.value = false
  }
}

// ---------------------------------------------------------------------------
// 拉黑（C1b）
// ---------------------------------------------------------------------------

async function ensureBlocksLoaded(): Promise<void> {
  try {
    const result = await blocksApi.list()
    blockedUserIds.value = result.blocks.map((item) => item.userId)
  } catch {
    // 拉黑列表加载失败不阻塞联系人页：资料卡按未拉黑展示，真正操作时服务端仍会校验。
  }
}

async function toggleBlock(user: ContactUser): Promise<void> {
  if (blockBusyUserId.value) return
  const blocked = blockedUserIds.value.includes(user.userId)
  blockBusyUserId.value = user.userId
  try {
    if (blocked) {
      await blocksApi.unblock(user.userId)
      blockedUserIds.value = blockedUserIds.value.filter((userId) => userId !== user.userId)
      showToast('已解除拉黑', 'success')
    } else {
      await blocksApi.block(user.userId)
      blockedUserIds.value = [...blockedUserIds.value, user.userId]
      showToast('已拉黑：双方不能私聊、申请好友或邀请入群', 'success')
    }
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    blockBusyUserId.value = ''
  }
}

// ---------------------------------------------------------------------------
// 会话与建群
// ---------------------------------------------------------------------------

async function startDirectChat(user: ContactUser): Promise<void> {
  if (busyUserId.value) return
  busyUserId.value = user.userId
  try {
    const conversation = await conversations.createDirect(user.userId)
    await router.push({ name: 'chat', params: { conversationId: conversation.conversationId } })
  } catch (error) {
    showToast(friendlyError(error), 'error')
  } finally {
    busyUserId.value = ''
  }
}

async function onGroupCreated(conversation: Conversation): Promise<void> {
  await router.push({ name: 'chat', params: { conversationId: conversation.conversationId } })
}

void ensureFriendsLoaded()
void ensureBlocksLoaded()
// 内联搜索的聊天信息行要用会话标题与成员昵称（SearchResultItem 从会话 store 取），
// 联系人页不加载会话列表时会退化成会话 ID 与「未知用户」，这里幂等补齐。
void conversations.load().catch(() => undefined)

  return {
  MESSAGE_MAX_LENGTH,
  router,
  conversations,
  presence,
  friends,
  tab,
  selectedUser,
  busyUserId,
  newGroupOpen,
  blockedUserIds,
  blockBusyUserId,
  friendLoadError,
  savingFriendId,
  removingFriend,
  removingFriendBusy,
  requestBusyId,
  requestError,
  requestTarget,
  requestMessage,
  requestSubmitting,
  requestDialogError,
  incomingCount,
  selectedFriend,
  selectedPresence,
  selectedRelation,
  loadingRef,
  loadingMotion,
  showFriendsSkeleton,
  selectFriend,
  clearSelection,
  ensureFriendsLoaded,
  switchTab,
  playSkeletonEntrance,
  clearKeyword,
  searchUserOf,
  selectSearchUser,
  requestSearchFriend,
  selectSearchMessage,
  askRequest,
  confirmRequest,
  acceptRequest,
  rejectRequest,
  cancelRequest,
  saveFriend,
  askRemoveFriend,
  confirmRemoveFriend,
  ensureBlocksLoaded,
  toggleBlock,
  startDirectChat,
  onGroupCreated,
  searchQuery,
  searchKeyword,
  searchCategory,
  searchLoading,
  searchError,
  selfUserId,
  contactMatches,
  strangerMatches,
  messageMatches,
  clearSearch,
  setSearchCategory,
  updateUserRelation
  }
}
