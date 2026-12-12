<script lang="ts">
import { computed, defineComponent, ref, watch } from 'vue'
import { NDropdown } from 'naive-ui'
import { useRouter } from 'vue-router'
import AppDialog from '../../components/AppDialog.vue'
import AppIcon from '../../components/AppIcon.vue'
import Avatar from '../../components/Avatar.vue'
import ChatDetailsPanel from '../../components/ChatDetailsPanel.vue'
import ChatHeader from '../../components/ChatHeader.vue'
import ContactProfile from '../../components/ContactProfile.vue'
import ConversationList from '../../components/ConversationList.vue'
import EmojiPanel from '../../components/EmojiPanel.vue'
import ForwardDialog from '../../components/ForwardDialog.vue'
import EmptyState from '../../components/EmptyState.vue'
import ImagePreview from '../../components/ImagePreview.vue'
import MessageActionMenu from '../../components/MessageActionMenu.vue'
import MessageList from '../../components/MessageList.vue'
import NoticeBar from '../../components/NoticeBar.vue'
import SendBox from '../../components/SendBox.vue'
import UnreadBadge from '../../components/UnreadBadge.vue'
import { conversationTitle, otherMemberOf } from '../../core/conversationTitle'
import { groupAvatarFileIdOf } from '../../core/groupAvatar'
import type { Conversation } from '../../types/frames'
import { useChatPage } from '../../ui/useChatPage'

export default defineComponent({
  components: {
    NDropdown,
    AppDialog,
    AppIcon,
    Avatar,
    ChatDetailsPanel,
    ChatHeader,
    ContactProfile,
    ConversationList,
    EmojiPanel,
    ForwardDialog,
    EmptyState,
    ImagePreview,
    MessageActionMenu,
    MessageList,
    NoticeBar,
    SendBox,
    UnreadBadge,
  },
  setup() {
    const page = useChatPage()
    const router = useRouter()
    const redialKind = ref<'audio' | 'video' | null>(null)
    watch(page.activeId, () => { redialKind.value = null })
    function confirmRedial(): void {
      const kind = redialKind.value
      redialKind.value = null
      if (kind && page.callEnabled.value) page.startCall(kind)
    }
    // 快捷区仅展示用户主动置顶的会话，沿用原顺序，可横向滑动查看；
    // 不额外请求、不另建缓存，超出屏宽的部分由容器自身滚动。
    const shortcutConversations = computed(() =>
      page.conversations.sorted.filter((conversation: Conversation) => conversation.pinned),
    )
    function shortcutTitle(conversation: Conversation): string {
      return conversationTitle(conversation, page.selfUserId.value, {
        groupStyle: 'plain',
        remarkOf: page.remarkOfFriend,
      })
    }
    function shortcutAvatarName(conversation: Conversation): string {
      return conversation.type === 'group'
        ? conversation.title
        : otherMemberOf(conversation, page.selfUserId.value)?.displayName ?? conversation.title
    }
    // 与普通列表同一取值规则：单聊取对方成员头像，群聊取群头像。
    function shortcutAvatarFileId(conversation: Conversation): string | undefined {
      return (
        otherMemberOf(conversation, page.selfUserId.value)?.avatarFileId ??
        groupAvatarFileIdOf(conversation) ??
        undefined
      )
    }
    function shortcutAriaLabel(conversation: Conversation, unread: number): string {
      const labels = [shortcutTitle(conversation)]
      if (conversation.muted) labels.push('免打扰')
      if (unread > 0) labels.push(`${unread} 条未读`)
      else if (conversation.markedUnread) labels.push('已标为未读')
      return labels.join('，')
    }
    function createChat(key: string): void {
      if (key === 'group') void router.push({ name: 'new-group' })
      else page.openContacts()
    }
    return {
      ...page,
      redialKind,
      confirmRedial,
      createChat,
      shortcutConversations,
      shortcutTitle,
      shortcutAvatarName,
      shortcutAvatarFileId,
      shortcutAriaLabel,
    }
  },
})
</script>

<template>
  <main
    class="chat-page"
    :class="{
      'chat-page--conversation': Boolean(activeId) || Boolean(previewUser),
      'chat-page--members': asideOpen,
    }"
  >
    <ConversationList
      class="chat-page__list"
      :conversations="conversations.sorted"
      :self-user-id="selfUserId"
      :active-id="activeId"
      :loading="conversations.loading"
      :filter="listFilter"
      leading-search-icon
      show-direct-filter
      :remark-of="remarkOfFriend"
      @select="selectConversation"
      @select-user="openUserPreview"
      @update:filter="changeListFilter"
    >
      <template #create>
        <NDropdown
          trigger="click"
          placement="bottom-end"
          size="huge"
          :options="[{ key: 'direct', label: '发起单聊' }, { key: 'group', label: '发起群聊' }]"
          @select="createChat"
        >
          <button type="button" class="ec-conversation-list__create" aria-label="发起聊天" aria-haspopup="menu">
            <AppIcon name="plus" :size="18" />
          </button>
        </NDropdown>
      </template>
      <template #shortcuts="{ unreadOf }">
        <ul v-if="shortcutConversations.length" class="android-shortcuts" aria-label="置顶会话">
          <li
            v-for="conversation in shortcutConversations"
            :key="conversation.conversationId"
            class="android-shortcuts__cell"
          >
            <button
              type="button"
              class="android-shortcuts__item android-shortcuts__item--conversation"
              :aria-label="shortcutAriaLabel(conversation, unreadOf(conversation.conversationId))"
              @click="selectConversation(conversation.conversationId)"
            >
              <span class="android-shortcuts__avatar">
                <Avatar
                  :display-name="shortcutTitle(conversation)"
                  :seed="shortcutAvatarName(conversation)"
                  :avatar-file-id="shortcutAvatarFileId(conversation)"
                  :size="44"
                />
                <!-- 与会话行一致，手动标记只补显示值，不计入真实未读。读屏由整个按钮提供。 -->
                <UnreadBadge
                  class="android-shortcuts__badge"
                  :count="Math.max(unreadOf(conversation.conversationId), conversation.markedUnread ? 1 : 0)"
                  aria-hidden="true"
                />
                <span v-if="conversation.muted" class="android-shortcuts__muted">
                  <AppIcon name="mute" :size="13" />
                </span>
              </span>
              <span class="android-shortcuts__name">{{ shortcutTitle(conversation) }}</span>
            </button>
          </li>
        </ul>
      </template>
    </ConversationList>

    <section
      class="chat-page__main"
      @dragenter="onDragEnter"
      @dragover="onDragOver"
      @dragleave="onDragLeave"
      @drop="onDrop"
    >
      <NoticeBar v-if="pageNotice" :text="pageNotice" action-label="知道了" @action="pageNotice = ''" />
      <NoticeBar
        v-if="call.remoteRing && !call.snapshot"
        :text="call.remoteRingText"
        tone="warning"
        action-label="知道了"
        @action="call.dismissRemoteRing()"
      />

      <template v-if="previewUser">
        <div class="chat-page__profile">
          <header class="chat-page__profile-header">
            <button type="button" class="chat-page__inline-action" @click="closeUserPreview">
              <AppIcon name="back" :size="16" />
              返回
            </button>
            <h2 class="chat-page__profile-title">联系人资料</h2>
          </header>
          <ContactProfile
            :user="previewUser"
            :presence="previewPresence"
            :friend="previewFriend"
            :relation="previewRelation"
            :saving="savingPeerFriend"
            :removing="removingPeerBusy"
            :blocked="peerBlocked"
            :block-busy="peerBlockBusy"
            :show-block="true"
            @start-chat="startPreviewChat"
            @send-request="requestPreviewFriend"
            @update-friend="savePeerFriend"
            @remove-friend="askRemovePeerFriend"
            @toggle-block="togglePeerBlock"
            @preview-avatar="openAvatarPreview"
          />
        </div>
      </template>
      <template v-else-if="activeConversation">
        <ChatHeader
          :key="activeId ?? undefined"
          ref="headerRef"
          :title="activeTitle"
          :is-group="isGroup"
          :member-count="memberCount"
          :peer-presence="peerPresence"
          :avatar-file-id="headerAvatarFileId"
          :avatar-size="40"
          :avatar-name="headerAvatarName"
          :muted="activeConversation.muted"
          :show-back="true"
          :call-enabled="callEnabled"
          :call-allowed="callAllowed"
          @open-group="toggleGroupDrawer"
          @open-files="toggleFilesPanel"
          @toggle-mute="toggleMute"
          @call-audio="startCall('audio')"
          @call-video="startCall('video')"
          @open-profile="openPeerProfile"
          @back="backToList"
          @search="openConversationSearch"
        />
        <!-- F-36：群置顶消息条——全员可见，点击定位原消息；仅群主可取消置顶。 -->
        <div v-if="isGroup && pinnedMessage" class="chat-page__pinned ec-enter">
          <button
            type="button"
            class="chat-page__pinned-main"
            :aria-label="`查看置顶消息：${pinnedText}`"
            @click="onJumpToMessage(pinnedMessage.messageId)"
          >
            <AppIcon name="pin" :size="16" />
            <span class="chat-page__pinned-text">{{ pinnedText }}</span>
          </button>
          <button
            v-if="canManagePinned"
            type="button"
            class="chat-page__pinned-clear"
            title="取消置顶"
            aria-label="取消置顶"
            @click="clearPinnedMessage"
          >
            <AppIcon name="close" :size="14" />
          </button>
        </div>
        <div class="chat-page__content" :class="{ 'chat-page__content--members': asideOpen }">
          <div class="chat-page__chat" :aria-busy="!activeLoaded">
            <div
              v-if="!activeLoaded"
              ref="loadingRef"
              class="chat-page__loading"
              role="status"
              :aria-label="initialLoadFailed ? '消息加载失败' : '消息加载中'"
              :aria-busy="!initialLoadFailed"
            >
              <template v-if="!initialLoadFailed">
                <div
                  v-for="index in 3"
                  :key="index"
                  class="chat-page__loading-row"
                  :class="{ 'chat-page__loading-row--self': index === 2 }"
                >
                  <div class="ec-skeleton chat-page__loading-avatar" />
                  <div class="chat-page__loading-lines">
                    <div class="ec-skeleton chat-page__loading-line" />
                    <div class="ec-skeleton chat-page__loading-line chat-page__loading-line--short" />
                  </div>
                </div>
              </template>
              <div v-else class="chat-page__loading-failed">
                <p class="ec-state-text" role="alert">消息加载失败</p>
                <button type="button" class="chat-page__inline-action" @click="retryInitialLoad">
                  重试
                </button>
              </div>
              <p
                v-if="slowLoading && !initialLoadFailed"
                class="ec-state-text ec-state-slow"
                role="status"
              >
                仍在加载消息…
              </p>
            </div>
            <p v-if="activeId" class="chat-page__typing" aria-live="polite">{{ typingText }}</p>
            <div v-if="locateMode" class="chat-page__locate">
              <span>{{ locateRequesting ? '正在定位历史消息…' : '正在查看历史位置（不是最新消息）' }}</span>
              <button type="button" class="chat-page__inline-action" @click="backToLatest">回到最新</button>
            </div>
            <!-- 批次 B2：未读起点不在已加载消息里时，先展示近期消息并给出入口。 -->
            <div v-else-if="unreadJumpSeq !== null" class="chat-page__locate">
              <span>进入时有 {{ unreadJumpCount }} 条未读</span>
              <button
                type="button"
                class="chat-page__inline-action"
                :disabled="locateRequesting"
                @click="jumpToUnreadStart"
              >
                查看未读起点
              </button>
            </div>
            <MessageList
              ref="messageListRef"
              :messages="displayMessages"
              :pending="displayPending"
              :self-user-id="selfUserId"
              :conversation-id="activeId"
              :members="activeConversation.members"
              :is-group="isGroup"
              :show-avatars="true"
              :peer-read-seq="peerReadSeqForDisplay"
              :show-read-receipt="!isGroup"
              :receipt-icons="true"
              :redial-enabled="callEnabled && !isGroup"
              @redial="redialKind = $event"
              :has-more="displayHasMore"
              :loading="activeLoadingHistory"
              :mention-names="mentionNames"
              :self-display-name="selfDisplayName"
              :locate-mode="locateMode"
              :locate-has-older="locateWindow?.hasOlder ?? false"
              :locate-has-newer="locateWindow?.hasNewer ?? false"
              :initial-anchor="initialAnchor"
              :unread-start-id="unreadStartId"
              :selecting="selecting"
              :selected-ids="selectedMessageIds"
              @load-more="loadMoreMessages"
              @retry="retryMessage"
              @near-bottom-change="onNearBottomChange"
              @preview-image="onPreviewImage"
              @open-actions="onOpenActions"
              @jump-to-message="onJumpToMessage"
              @toggle-select="toggleSelected"
              @toggle-reaction="onToggleReaction"
            />
            <div v-if="selecting" class="chat-page__selection-bar" role="region" aria-label="多选操作">
              <span class="chat-page__selection-count">
                已选 {{ selectedMessageIds.length }}/{{ MAX_FORWARD_MESSAGES }} 条
              </span>
              <div class="chat-page__selection-actions">
                <button
                  type="button"
                  class="chat-page__selection-btn"
                  :disabled="!canForwardSelection"
                  @click="openMultiForward"
                >
                  转发
                </button>
                <button
                  type="button"
                  class="chat-page__selection-btn chat-page__selection-btn--ghost"
                  @click="exitSelecting"
                >
                  取消
                </button>
              </div>
            </div>
            <div v-if="!selecting" class="chat-page__composer">
              <!-- 悬浮表情面板：不占文档流，开合不会让聊天内容整体上移。 -->
              <EmojiPanel
                v-if="activeDrawer === 'emoji'"
                class="chat-page__emoji"
                @pick="onEmojiPick"
                @pick-custom="onPickCustomEmoji"
              />
              <SendBox
                ref="sendBoxRef"
                :conversation-id="activeId ?? ''"
                :initial-draft="activeId ? drafts.draftOf(activeId) : ''"
                :uploading="singleShotBusy || visibleQueueBusy"
                :upload-error="uploadError"
                :upload-items="visibleUploadItems"
                :pending-images="pendingImages"
                :emoji-open="activeDrawer === 'emoji'"
                :reply-to="replyTarget?.preview ?? null"
                :mention-candidates="mentionCandidates"
                @send="sendMessage"
                @draft-change="onDraftChange"
                @file-selected="handleFileSelected"
                @remove-pending-image="removePendingImage"
                @move-pending-image="movePendingImage"
                @send-pending-images="sendPendingImages"
                @cancel-pending-images="clearPendingImages"
                @cancel-upload="cancelUpload"
                @retry-upload="retryUpload"
                @dismiss-upload="dismissUpload"
                @send-voice="handleVoiceRecorded"
                @voice-error="onVoiceError"
                @typing="sendTyping"
                @pick-emoji="toggleEmojiDrawer"
                @cancel-reply="cancelReply"
              />
            </div>
          </div>
          <!-- 801~1199 覆盖式详情面板的遮罩；≥1200 推挤与 ≤800 全宽时由详情容器隐藏。 -->
          <ChatDetailsPanel
            :open="asideOpen"
            :conversation="activeConversation"
            :self-user-id="selfUserId"
            :tab="asideTab"
            :trigger="detailsTrigger"
            @close="closeDetails"
            @update:tab="switchAsideTab"
            @updated="onGroupUpdated"
            @left="onLeftGroup"
            @open-chat="onOpenMemberChat"
            @locate-message="onLocateFromDetails"
          />
        </div>
      </template>
      <EmptyState
        v-else-if="activeId && conversations.loaded"
        icon="chat"
        title="会话不存在或无权访问"
        description="请从左侧选择已有会话，或到「联系人」重新发起聊天。"
      />
      <EmptyState
        v-else
        icon="chat"
        title="选择会话开始聊天"
        description="选择一个会话开始聊天"
      />
      <!-- 拖拽投放提示（F-06）：仅拖拽含文件且已选择会话时出现在聊天主区；移动端由 CSS 隐藏。 -->
      <div v-if="dragActive" class="chat-page__drop" aria-hidden="true">
        <div class="chat-page__drop-card">
          <AppIcon name="paperclip" :size="28" />
          <p class="chat-page__drop-text">松开以发送到当前会话</p>
          <p class="chat-page__drop-hint">支持图片、PDF、TXT、Office 文档、ZIP（单次最多 10 个）</p>
        </div>
      </div>
    </section>
    <ImagePreview
      :open="previewOpen"
      :items="previewItems"
      :index="previewIndex"
      :loading="previewLoading"
      @close="closePreview"
      @update:index="onPreviewIndex"
    />
    <ImagePreview
      v-if="avatarPreview"
      :open="true"
      :items="avatarPreview.items"
      :index="avatarPreview.index"
      @close="avatarPreview = null"
    />
    <AppDialog
      :open="redialKind !== null"
      :title="redialKind === 'video' ? '发起视频通话？' : '发起语音通话？'"
      :message="activeTitle"
      confirm-text="拨打"
      @confirm="confirmRedial"
      @cancel="redialKind = null"
    />
    <MessageActionMenu
      :open="Boolean(actionMenu)"
      :message="actionMenuMessage"
      :self-user-id="selfUserId"
      :is-group="isGroup"
      :sender-name="actionMenuSenderName"
      :favorited="actionMenuMessage ? favorites.isFavorited(actionMenuMessage.messageId) : false"
      :can-manage-pinned="canManagePinned"
      :pinned="Boolean(
        actionMenuMessage &&
          pinnedMessage &&
          actionMenuMessage.messageId === pinnedMessage.messageId,
      )"
      :position="actionMenu ? { x: actionMenu.x, y: actionMenu.y } : { x: 0, y: 0 }"
      :self-reaction="actionMenuSelfReaction"
      @select="onActionSelect"
      @react="onReactionSelect"
      @close="actionMenu = null"
    />
    <AppDialog
      :open="Boolean(recallTarget)"
      title="撤回消息"
      message="撤回后双方都会看到「已撤回」且不可恢复，确定撤回吗？"
      tone="danger"
      confirm-text="撤回"
      :busy="recallSubmitting"
      @confirm="confirmRecall"
      @cancel="recallTarget = null"
    />
    <AppDialog
      :open="Boolean(editTarget)"
      title="编辑消息"
      confirm-text="保存"
      :busy="editSubmitting"
      wide
      @confirm="confirmEdit"
      @cancel="closeEditDialog"
    >
      <div class="chat-page__edit-form">
        <textarea
          v-model="editContent"
          class="chat-page__edit-input"
          :maxlength="MAX_TEXT_LENGTH"
          rows="4"
          aria-label="编辑消息内容"
        />
        <div class="chat-page__edit-meta">
          <span>{{ editContent.length }}/{{ MAX_TEXT_LENGTH }}</span>
        </div>
        <p v-if="editError" class="chat-page__edit-error" role="alert">{{ editError }}</p>
      </div>
    </AppDialog>
    <ForwardDialog
      :open="forwardOpen"
      :messages="forwardMessages"
      :self-user-id="selfUserId"
      :batch-id="forwardBatchId"
      :remark-of="remarkOfFriend"
      @close="onForwardClose"
      @forwarded="onForwarded"
    />
    <AppDialog
      :open="Boolean(removingPeerFriend)"
      :title="`删除好友 ${removingPeerFriend ? friends.displayNameOf(removingPeerFriend.userId) : ''}`"
      message="删除后将解除好友关系，聊天记录仍会保留。确定删除？"
      tone="danger"
      confirm-text="删除"
      :busy="removingPeerBusy"
      @cancel="removingPeerFriend = null"
      @confirm="confirmRemovePeerFriend"
    />
  </main>
</template>

<style scoped src="../../styles/pages/chat.css"></style>
<!-- Android 专属视觉：只在本调用处覆盖共用组件样式（见文件头注释）。 -->
<style scoped src="../../styles/pages/android-chat.css"></style>
