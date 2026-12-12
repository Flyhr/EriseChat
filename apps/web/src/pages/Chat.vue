<script lang="ts">
import { defineComponent } from 'vue'
import AppDialog from '../components/AppDialog.vue'
import AppIcon from '../components/AppIcon.vue'
import ChatDetailsPanel from '../components/ChatDetailsPanel.vue'
import ChatHeader from '../components/ChatHeader.vue'
import ContactProfile from '../components/ContactProfile.vue'
import ConversationList from '../components/ConversationList.vue'
import EmojiPanel from '../components/EmojiPanel.vue'
import ForwardDialog from '../components/ForwardDialog.vue'
import EmptyState from '../components/EmptyState.vue'
import ImagePreview from '../components/ImagePreview.vue'
import MessageActionMenu from '../components/MessageActionMenu.vue'
import MessageList from '../components/MessageList.vue'
import NoticeBar from '../components/NoticeBar.vue'
import SendBox from '../components/SendBox.vue'
import { useChatPage } from '../ui/useChatPage'

export default defineComponent({
  components: {
    AppDialog,
    AppIcon,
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
  },
  setup() {
    return useChatPage()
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
      :remark-of="remarkOfFriend"
      @select="selectConversation"
      @select-user="openUserPreview"
      @update:filter="changeListFilter"
      @create="openContacts"
    />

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
              :peer-read-seq="peerReadSeqForDisplay"
              :show-read-receipt="!isGroup"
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

<style scoped>
.chat-page {
  display: grid;
  grid-template-columns: var(--ec-list-width) minmax(0, 1fr);
  height: 100%;
  min-height: 0;
  background: var(--ec-bg-canvas);
}

/* 拖拽投放覆盖层（F-06）：绝对定位覆盖整个聊天页，pointer-events:none 让事件继续落到根容器。 */
.chat-page__drop {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--ec-space-6);
  background: var(--ec-drop-overlay);
  border: 2px dashed var(--ec-brand-500);
  border-radius: var(--ec-radius-panel);
  pointer-events: none;
}

.chat-page__drop-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--ec-space-2);
  max-width: 360px;
  padding: var(--ec-space-5) var(--ec-space-6);
  text-align: center;
  color: var(--ec-brand-600);
  background: var(--ec-surface);
  border-radius: var(--ec-radius-panel);
  box-shadow: var(--ec-shadow-lg);
}

.chat-page__drop-text {
  margin: 0;
  font-size: var(--ec-font-size-page-title);
  font-weight: var(--ec-font-weight-semibold);
}

.chat-page__drop-hint {
  margin: 0;
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
}

/* 移动端没有拖拽操作，不做投放提示。 */
@media (max-width: 800px) {
  .chat-page__drop {
    display: none;
  }
}

/* UI-01/UI-02/UI-04：801~1199 窗口（含 Electron 最小 960×640）会话列表收窄，避免挤压主区域。 */
@media (max-width: 1199px) {
  .chat-page {
    grid-template-columns: 260px minmax(0, 1fr);
  }}

/* F-36：群置顶消息条（位于顶栏与消息区之间，不参与消息滚动）。 */
.chat-page__pinned {
  display: flex;
  flex: none;
  align-items: center;
  gap: var(--ec-space-2);
  padding: var(--ec-space-1) var(--ec-space-2) var(--ec-space-1) var(--ec-space-3);
  background: var(--ec-brand-050);
  border-bottom: 1px solid var(--ec-border);
}

.chat-page__pinned-main {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--ec-space-2);
  min-width: 0;
  padding: var(--ec-space-1) 0;
  color: var(--ec-brand-600);
  font-size: var(--ec-font-size-small);
  text-align: left;
  background: none;
  border: 0;
  cursor: pointer;
}

.chat-page__pinned-text {
  overflow: hidden;
  color: var(--ec-text-primary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-page__pinned-clear {
  display: grid;
  flex: none;
  place-items: center;
  width: 24px;
  height: 24px;
  color: var(--ec-text-secondary);
  background: none;
  border: 0;
  border-radius: var(--ec-radius-sm, 6px);
  cursor: pointer;
}

.chat-page__pinned-clear:hover {
  color: var(--ec-text-primary);
  background: var(--ec-surface-hover);
}

.chat-page__main {
  position: relative;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
}

/* 内联搜索结果点击用户：第三栏资料预览（替换聊天内容，返回后回到原会话）。 */
.chat-page__profile {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.chat-page__profile-header {
  display: flex;
  flex: none;
  gap: var(--ec-space-3);
  align-items: center;
  padding: var(--ec-space-3) var(--ec-space-4);
  border-bottom: 1px solid var(--ec-border-soft);
}

.chat-page__profile-title {
  margin: 0;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-body);
  font-weight: var(--ec-font-weight-semibold);
}

.chat-page__profile .contact-profile {
  min-height: 0;
}

/* 聊天主区内容行：消息/输入区占剩余宽度，群成员面板固定宽度并列在右侧。 */
.chat-page__content {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}

.chat-page__chat {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  /* 渐变上移到顶栏以下的整块聊天容器：typing 预留区、消息区、输入区共用同一背景，
     消除原来因 .message-list 独占渐变而在顶栏下方产生的浅色缝隙。 */
  background: var(--ec-chat-gradient);
}

/* 底部输入区容器：为悬浮 Emoji 面板提供定位基准（面板绝对定位，不占文档流高度）。 */
.chat-page__composer {
  position: relative;
  flex: none;
}

/* F-40：多选操作条（选择时替换输入区；固定在消息区底部，不覆盖消息）。 */
.chat-page__selection-bar {
  display: flex;
  flex: none;
  gap: var(--ec-space-3);
  align-items: center;
  justify-content: space-between;
  padding: var(--ec-space-3) var(--ec-space-4);
  padding-bottom: calc(var(--ec-space-3) + env(safe-area-inset-bottom, 0px));
  background: var(--ec-surface);
  border-top: 1px solid var(--ec-border);
}

.chat-page__selection-count {
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
}

.chat-page__selection-actions {
  display: flex;
  gap: var(--ec-space-2);
}

.chat-page__selection-btn {
  min-width: 72px;
  height: 34px;
  padding: 0 var(--ec-space-4);
  color: var(--ec-text-inverse);
  font-weight: 600;
  background: var(--ec-brand-600);
  border: none;
  border-radius: var(--ec-radius-input);
  cursor: pointer;
}

.chat-page__selection-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
}

.chat-page__selection-btn--ghost {
  color: var(--ec-text-secondary);
  font-weight: 400;
  background: transparent;
  border: 1px solid var(--ec-border);
}

/* 悬浮表情面板：锚定在发送框上方，开合不会改变消息区高度、不挤动聊天内容。 */
.chat-page__emoji {
  position: absolute;
  bottom: calc(100% + var(--ec-space-2));
  left: var(--ec-space-4);
  z-index: 20;
}

/* U-09：慢反馈提示走全局 .ec-state-text / .ec-state-slow，不再单独定义。 */

/* U-01：切会话/首屏的伪消息骨架，行高与真实消息行接近，避免加载完成时跳动。 */
.chat-page__loading {
  display: flex;
  flex-direction: column;
  gap: var(--ec-space-5);
  padding: var(--ec-space-6) var(--ec-space-4);
}

/* 首屏历史请求失败：只留一行说明与重试入口，不再继续闪骨架。 */
.chat-page__loading-failed {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--ec-space-2);
}

.chat-page__loading-row {
  display: flex;
  gap: var(--ec-space-3);
  align-items: flex-start;
}

.chat-page__loading-row--self {
  flex-direction: row-reverse;
  margin-left: auto;
}

.chat-page__loading-avatar {
  width: 40px;
  height: 40px;
  border-radius: var(--ec-radius-full);
}

.chat-page__loading-lines {
  display: flex;
  flex-direction: column;
  gap: var(--ec-space-2);
  width: min(280px, 60%);
}

.chat-page__loading-line {
  height: 14px;
}

.chat-page__loading-line--short {
  width: 60%;
}

/* 预留固定高度，避免「输入中」提示出现/消失时消息列表明显跳动（M3-09）。 */
.chat-page__typing {
  margin: 0;
  min-height: 18px;
  padding: 0 var(--ec-space-4);
  color: var(--ec-text-secondary);
  font-size: var(--ec-font-size-secondary);
  line-height: 18px;
}

/* ≤800：移动单栏布局——无会话显示列表，有会话显示聊天详情（返回按钮回到列表）。 */
@media (max-width: 800px) {
  .chat-page {
    display: flex;
    flex-direction: column;
  }

  .chat-page__list {
    width: 100%;
    border-right: none;
  }

  .chat-page--conversation .chat-page__list {
    display: none;
  }

  .chat-page__main {
    flex: 1;
    min-height: 0;
  }

  .chat-page:not(.chat-page--conversation) .chat-page__main {
    display: none;
  }

  /* 群成员面板在窄屏占满全宽：顶栏保留（可关闭面板/返回），聊天列让位。 */
  .chat-page--members .chat-page__list {
    display: none;
  }

  .chat-page__content--members .chat-page__chat {
    display: none;
  }

  .chat-page__emoji {
    right: var(--ec-space-3);
    left: var(--ec-space-3);
    width: auto;
  }
}

/* F-18：编辑消息弹窗内的多行输入与计数。 */
.chat-page__edit-form {
  display: flex;
  flex-direction: column;
  gap: var(--ec-space-2);
}

.chat-page__edit-input {
  width: 100%;
  min-height: 120px;
  padding: var(--ec-space-2) var(--ec-space-3);
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-input);
  background: var(--ec-surface);
  color: var(--ec-text-primary);
  font: inherit;
  line-height: 1.5;
  resize: vertical;
}

.chat-page__edit-input:focus-visible {
  border-color: var(--ec-brand-500);
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: 1px;
}

.chat-page__edit-meta {
  display: flex;
  justify-content: flex-end;
  color: var(--ec-text-tertiary);
  font-size: var(--ec-font-size-small);
}

.chat-page__edit-error {
  margin: 0;
  color: var(--ec-danger);
  font-size: var(--ec-font-size-secondary);
}
.chat-page__locate {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--ec-space-3);
  margin: 0 var(--ec-space-4);
  padding: var(--ec-space-2) var(--ec-space-3);
  background: var(--ec-brand-050);
  color: var(--ec-brand-600);
  border-radius: var(--ec-radius-panel);
  font-size: 12px;
}

.chat-page__inline-action {
  flex: none;
  padding: 4px var(--ec-space-3);
  border: 1px solid var(--ec-brand-600);
  border-radius: var(--ec-radius-input);
  background: var(--ec-surface);
  color: var(--ec-brand-600);
  font-size: 12px;
  cursor: pointer;
}

.chat-page__inline-action:hover {
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
}
</style>
