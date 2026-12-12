<script lang="ts">
import { defineComponent } from 'vue'
import AppDialog from '../components/AppDialog.vue'
import SearchInput from '../components/SearchInput.vue'
import AppIcon from '../components/AppIcon.vue'
import Avatar from '../components/Avatar.vue'
import ContactProfile from '../components/ContactProfile.vue'
import ContactsAddMenu from '../components/ContactsAddMenu.vue'
import EmptyState from '../components/EmptyState.vue'
import InlineSearchResults from '../components/InlineSearchResults.vue'
import NewGroupDialog from '../components/NewGroupDialog.vue'
import PresenceDot from '../components/PresenceDot.vue'
import { useContactsPage } from '../ui/useContactsPage'

export default defineComponent({
  components: {
    AppDialog,
    SearchInput,
    AppIcon,
    Avatar,
    ContactProfile,
    ContactsAddMenu,
    EmptyState,
    InlineSearchResults,
    NewGroupDialog,
    PresenceDot,
  },
  setup: () => useContactsPage(),
})
</script>

<template>
  <main class="contacts-page" :class="{ 'contacts-page--profile': selectedUser }">
    <aside class="contacts-page__list">
      <header class="contacts-page__header">
        <SearchInput
          v-model="searchQuery"
          class="contacts-page__searchbox"
          :placeholder="searchPrompt"
          :aria-label="searchPrompt"
          :maxlength="64"
          @escape="clearKeyword"
        />
        <ContactsAddMenu
          v-slot="{ expanded }"
          @create-group="newGroupOpen = true"
        >
          <button
            type="button"
            class="contacts-page__add"
            aria-label="添加"
            title="添加"
            aria-haspopup="menu"
            :aria-expanded="expanded"
          >
            <AppIcon name="plus" :size="18" />
          </button>
        </ContactsAddMenu>
      </header>

      <div
        v-if="!searchKeyword"
        class="contacts-page__tabs"
        role="tablist"
        aria-label="联系人视图"
      >
        <button
          type="button"
          role="tab"
          class="contacts-page__tab"
          :class="{ 'contacts-page__tab--active': tab === 'friends' }"
          :aria-selected="tab === 'friends'"
          @click="switchTab('friends')"
        >
          好友
        </button>
        <button
          type="button"
          role="tab"
          class="contacts-page__tab"
          :class="{ 'contacts-page__tab--active': tab === 'groups' }"
          :aria-selected="tab === 'groups'"
          @click="switchTab('groups')"
        >
          群聊
        </button>
        <button
          type="button"
          role="tab"
          class="contacts-page__tab"
          :class="{ 'contacts-page__tab--active': tab === 'requests' }"
          :aria-selected="tab === 'requests'"
          @click="switchTab('requests')"
        >
          申请
          <span v-if="incomingCount > 0" class="contacts-page__tab-badge">{{ incomingCount }}</span>
        </button>
      </div>

      <!-- 好友 -->
      <div v-if="!searchKeyword && tab === 'friends'" class="contacts-page__section">
        <p v-if="friendLoadError" class="contacts-page__error" role="alert">{{ friendLoadError }}</p>
        <div
          v-if="friends.loading && friends.friends.length === 0"
          ref="loadingRef"
          class="contacts-page__loading"
          role="status"
          aria-label="联系人加载中"
          aria-busy="true"
        >
          <div v-for="index in 5" :key="index" class="contacts-page__loading-row">
            <div class="ec-skeleton contacts-page__loading-avatar" />
            <div class="ec-skeleton contacts-page__loading-line" />
          </div>
        </div>
        <template v-for="group in friends.groupedFriends" :key="group.groupName ?? '__ungrouped'">
          <h3 class="contacts-page__group">{{ group.groupName ?? '未分组' }}</h3>
          <ul class="contacts-page__results">
            <li v-for="friend in group.friends" :key="friend.userId">
              <button
                type="button"
                class="contacts-page__result"
                :class="{ 'contacts-page__result--active': selectedUser?.userId === friend.userId }"
                @click="selectFriend(friend)"
              >
                <Avatar
                  :display-name="friends.displayNameOf(friend.userId)"
                  :size="36"
                  :avatar-file-id="friend.avatarFileId ?? undefined"
                />
                <span class="contacts-page__result-info">
                  <span class="contacts-page__result-name">
                    <PresenceDot :online="presence.stateOf(friend.userId)" />
                    {{ friends.displayNameOf(friend.userId) }}
                  </span>
                  <span class="contacts-page__result-email">{{ friend.email }}</span>
                </span>
              </button>
            </li>
          </ul>
        </template>
        <EmptyState
          v-if="!friends.loading && friends.friends.length === 0"
          icon="contacts"
          title="还没有好友"
          description="在顶部搜索框按昵称或完整邮箱查找同事，发送好友申请。"
        />
      </div>

      <div v-else-if="tab === 'groups'" class="contacts-page__section">
        <p v-if="groupLoadError" class="contacts-page__hint" role="alert">
          {{ groupLoadError }}
          <button type="button" class="contacts-page__request-btn" @click="loadConversations">重试</button>
        </p>
        <template v-for="section in groupSections" :key="section.label">
          <h3 class="contacts-page__group">{{ section.label }} · {{ section.groups.length }}</h3>
          <ul class="contacts-page__results">
            <li v-for="group in section.groups" :key="group.conversationId">
              <button type="button" class="contacts-page__result" @click="openGroup(group)">
                <Avatar :display-name="group.title" :avatar-file-id="group.avatarFileId ?? undefined" :size="36" />
                <span class="contacts-page__result-info">
                  <span class="contacts-page__result-name">
                    <span class="contacts-page__result-label">{{ group.title }}</span>
                  </span>
                  <span class="contacts-page__result-meta">{{ group.members.length }} 人</span>
                </span>
              </button>
            </li>
          </ul>
        </template>
        <template v-if="!groupLoadError && groupSections.length === 0">
          <p v-if="conversations.loading" class="contacts-page__hint" role="status">正在加载群聊…</p>
          <EmptyState v-else icon="groups" :title="searchQuery.trim() ? '未找到群聊' : '还没有群聊'" />
        </template>
      </div>

      <!-- 申请 -->
      <div v-else-if="!searchKeyword && tab === 'requests'" class="contacts-page__section">
        <p v-if="requestError" class="contacts-page__error" role="alert">{{ requestError }}</p>
        <h3 class="contacts-page__group">收到的申请</h3>
        <p v-if="friends.incoming.length === 0" class="contacts-page__hint">暂无收到的好友申请。</p>
        <ul v-else class="contacts-page__requests">
          <li v-for="request in friends.incoming" :key="request.requestId" class="contacts-page__request">
            <span class="contacts-page__request-info">
              <strong class="contacts-page__request-name">{{ request.fromDisplayName }}</strong>
              <span v-if="request.message" class="contacts-page__request-message">{{ request.message }}</span>
            </span>
            <span class="contacts-page__request-actions">
              <button
                type="button"
                class="contacts-page__request-btn contacts-page__request-btn--primary"
                :disabled="requestBusyId === request.requestId"
                @click="acceptRequest(request)"
              >
                接受
              </button>
              <button
                type="button"
                class="contacts-page__request-btn"
                :disabled="requestBusyId === request.requestId"
                @click="rejectRequest(request)"
              >
                拒绝
              </button>
            </span>
          </li>
        </ul>

        <h3 class="contacts-page__group">发出的申请</h3>
        <p v-if="friends.outgoing.length === 0" class="contacts-page__hint">暂无发出的好友申请。</p>
        <ul v-else class="contacts-page__requests">
          <li v-for="request in friends.outgoing" :key="request.requestId" class="contacts-page__request">
            <span class="contacts-page__request-info">
              <strong class="contacts-page__request-name">{{ request.toDisplayName }}</strong>
              <span class="contacts-page__request-message">等待对方处理</span>
            </span>
            <span class="contacts-page__request-actions">
              <button
                type="button"
                class="contacts-page__request-btn"
                :disabled="requestBusyId === request.requestId"
                @click="cancelRequest(request)"
              >
                撤销
              </button>
            </span>
          </li>
        </ul>
      </div>

      <!-- 搜索：联系人 + 聊天信息（陌生人单独分类，默认不展示）；与消息页结果区同样占满列表区 -->
      <div v-else class="contacts-page__section contacts-page__section--search">
        <InlineSearchResults
          :query="searchKeyword"
          :category="searchCategory"
          :loading="searchLoading"
          :error="searchError"
          :conversations="[]"
          :contacts="contactMatches"
          :strangers="strangerMatches"
          :messages="messageMatches"
          :self-user-id="selfUserId"
          :active-user-id="selectedUser?.userId ?? ''"
          show-relation-actions
          @update:category="setSearchCategory"
          @select-user="selectSearchUser"
          @select-message="selectSearchMessage"
          @request-friend="requestSearchFriend"
        />
      </div>
    </aside>

    <section class="contacts-page__profile">
      <div class="contacts-page__profile-header">
        <button type="button" class="contacts-page__back-list" @click="clearSelection">
          <AppIcon name="back" :size="18" />
          返回
        </button>
        <h3 class="contacts-page__profile-title">联系人资料</h3>
      </div>
      <EmptyState v-if="tab === 'groups'" icon="groups" title="选择群聊" />
      <ContactProfile
        v-else
        :user="selectedUser"
        :presence="selectedPresence"
        :busy="Boolean(selectedUser && busyUserId === selectedUser.userId)"
        :friend="selectedFriend"
        :relation="selectedRelation"
        :saving="savingFriendId === selectedUser?.userId"
        :removing="Boolean(
          removingFriendBusy && removingFriend && selectedFriend && removingFriend.userId === selectedFriend.userId,
        )"
        :blocked="Boolean(selectedUser && blockedUserIds.includes(selectedUser.userId))"
        :block-busy="blockBusyUserId === selectedUser?.userId"
        @start-chat="startDirectChat"
        @send-request="askRequest"
        @update-friend="saveFriend"
        @remove-friend="askRemoveFriend"
        @toggle-block="toggleBlock"
      />
    </section>

    <NewGroupDialog :open="newGroupOpen" @close="newGroupOpen = false" @created="openGroup" />

    <AppDialog
      :open="Boolean(removingFriend)"
      :title="`删除好友 ${removingFriend ? friends.displayNameOf(removingFriend.userId) : ''}`"
      message="删除后将解除好友关系，聊天记录仍会保留。确定删除？"
      tone="danger"
      confirm-text="删除"
      :busy="removingFriendBusy"
      @cancel="removingFriend = null"
      @confirm="confirmRemoveFriend"
    />
  </main>
</template>

<style scoped src="../styles/pages/contacts.css"></style>
