<script setup lang="ts">
import AppDialog from '../components/AppDialog.vue'
import AppIcon from '../components/AppIcon.vue'
import Avatar from '../components/Avatar.vue'
import EmptyState from '../components/EmptyState.vue'
import FavoriteDetailDialog from '../components/FavoriteDetailDialog.vue'
import FavoriteFilters from '../components/FavoriteFilters.vue'
import { formatSessionTime } from '../core/sessionFormat'
import { useFavoritesPage } from '../ui/useFavoritesPage'

const {
  favorites,
  pendingDelete,
  deleting,
  filterKind,
  detailItem,
  visibleItems,
  typeLabelOf,
  summaryOf,
  openOriginal,
  openDetail,
  closeDetail,
  askDelete,
  closeDelete,
  confirmDelete,
  refresh,
  importLegacy,
} = useFavoritesPage()
</script>

<template>
  <main class="favorites-page">
    <header class="favorites-page__header">
      <div>
        <h2 class="favorites-page__title">收藏</h2>
        <p v-if="favorites.loaded" class="favorites-page__count">
          {{ favorites.count }} 条收藏（同步到当前账号）
        </p>
      </div>
    </header>

    <div v-if="favorites.legacyCount > 0" class="favorites-page__legacy">
      <p class="favorites-page__legacy-text">
        检测到旧版本地收藏 {{ favorites.legacyCount }} 条（仅存于本机，未同步到当前服务器）。
      </p>
      <button
        class="favorites-page__legacy-button"
        type="button"
        :disabled="favorites.importing"
        @click="importLegacy"
      >
        {{ favorites.importing ? '导入中…' : '导入到当前服务器' }}
      </button>
    </div>

    <!-- 分类栏不能插进下面的 v-if / v-else-if 链，否则会把列表整段吃掉。 -->
    <FavoriteFilters v-if="favorites.loaded && favorites.count > 0" v-model="filterKind" />

    <p v-if="!favorites.loaded && favorites.loading" class="favorites-page__loading">正在读取收藏…</p>

    <template v-else-if="favorites.error">
      <EmptyState icon="star" title="收藏加载失败" :description="favorites.error" />
      <div class="favorites-page__retry">
        <button class="favorites-page__legacy-button" type="button" @click="refresh">重试</button>
      </div>
    </template>

    <EmptyState
      v-else-if="favorites.count === 0"
      icon="star"
      title="还没有收藏"
      description="在消息上右键（移动端长按）打开操作菜单，点击「收藏」即可保存到当前账号。"
    />

    <EmptyState
      v-else-if="filterKind !== 'all' && visibleItems.length === 0"
      icon="star"
      title="该分类下还没有收藏"
      description="换个分类试试。"
    />

    <ul v-else class="favorites-page__list">
      <li
        v-for="item in visibleItems"
        :key="item.messageId"
        class="favorite-item"
        :class="{ 'favorite-item--unavailable': !item.available }"
      >
        <div
          class="favorite-item__main"
          role="button"
          tabindex="0"
          @click="openDetail(item)"
          @keydown.enter.prevent="openDetail(item)"
          @keydown.space.prevent="openDetail(item)"
        >
          <Avatar
            :display-name="item.available ? item.senderName : '?'"
            :avatar-file-id="item.senderAvatarFileId ?? undefined"
            :size="36"
          />
          <div class="favorite-item__body">
            <p class="favorite-item__meta">
              <span class="favorite-item__sender">{{ item.available ? item.senderName : '未知发送者' }}</span>
              <span class="favorite-item__type">{{ typeLabelOf(item) }}</span>
            </p>
            <p class="favorite-item__text">{{ summaryOf(item) }}</p>
            <p class="favorite-item__source">
              <span class="favorite-item__conversation">{{ item.conversationTitle || '会话' }}</span>
              <span>收藏于 {{ formatSessionTime(item.favoritedAt) }}</span>
            </p>
          </div>
        </div>
        <div class="favorite-item__actions">
          <button
            v-if="item.available"
            class="favorite-item__button"
            type="button"
            @click="openOriginal(item)"
          >
            <AppIcon name="chat" :size="14" />
            <span>打开原会话</span>
          </button>
          <button
            class="favorite-item__button favorite-item__button--danger"
            type="button"
            @click="askDelete(item)"
          >
            删除
          </button>
        </div>
      </li>
    </ul>

    <FavoriteDetailDialog
      v-if="detailItem"
      :item="detailItem"
      @close="closeDetail"
      @deleted="closeDetail"
    />

    <AppDialog
      :open="pendingDelete !== null"
      title="删除收藏"
      :message="`确定删除「${pendingDelete ? summaryOf(pendingDelete) : ''}」这条收藏吗？`"
      confirm-text="删除"
      tone="danger"
      :busy="deleting"
      @confirm="confirmDelete"
      @cancel="closeDelete"
    />
  </main>
</template>

<style scoped src="../styles/pages/favorites.css"></style>
