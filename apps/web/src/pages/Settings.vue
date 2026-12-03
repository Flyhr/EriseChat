<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { authApi } from '../api/auth'
import { blocksApi, type BlockedUser } from '../api/blocks'
import { filesApi } from '../api/files'
import { sessionsApi, type SessionInfo } from '../api/sessions'
import { usersApi, type PrivacySettings } from '../api/users'
import { fetchVersionManifest, type VersionArtifact } from '../api/version'
import AppDialog from '../components/AppDialog.vue'
import AppIcon from '../components/AppIcon.vue'
import Avatar from '../components/Avatar.vue'
import ComingSoonHint from '../components/ComingSoonHint.vue'
import SettingsGroup from '../components/settings/SettingsGroup.vue'
import SettingsRow from '../components/settings/SettingsRow.vue'
import SettingsSwitch from '../components/settings/SettingsSwitch.vue'
import {
  checkDesktopUpdate,
  downloadDesktopUpdate,
  installDesktopUpdate,
  isDesktopShell,
  subscribeDesktopUpdateProgress,
} from '../core/desktop'
import type { AppIconName } from '../core/icons'
import { chatWs, type WsState } from '../core/ws'
import { clearAllData } from '../core/db'
import {
  getServerUrl,
  resetServerUrl,
  resolveAbsoluteApiBase,
  resolveApiBase,
  resolveServerOrigin,
  resolveWsUrl,
  setServerUrl,
} from '../core/config'
import { friendlyError } from '../core/errorMessages'
import { isNativeShell } from '../core/externalLink'
import { compressImageFile } from '../core/imageCompress'
import { changePasswordFormError } from '../core/passwordRules'
import { formatLastSeen, formatSessionTime, shortDeviceLabel } from '../core/sessionFormat'
import { showToast } from '../core/toast'
import { platformArtifactOf, updatePromptOf, webUpdateOf } from '../core/update'
import { APP_VERSION } from '../core/version'
import { ensureNotificationPermission, playIncomingSound } from '../core/notify'
import { downloadAndInstallApk, isAndroidUpdaterAvailable, subscribeApkUpdateProgress } from '../core/updateAndroid'
import {
  getBackgroundNotifyStatus,
  isAndroidBackgroundAvailable,
  startBackgroundNotifications,
  stopBackgroundNotifications,
  subscribeBackgroundStateChange,
} from '../core/backgroundNotifications'
import type { BackgroundNotifyStartResult, BackgroundNotifyStatus } from '../core/backgroundNotifications'
import { useAuthStore } from '../stores/auth'
import { useConversationsStore } from '../stores/conversations'
import { useDraftsStore } from '../stores/drafts'
import { useFriendsStore } from '../stores/friends'
import { useMessagesStore } from '../stores/messages'
import { useSettingsStore } from '../stores/settings'

import { useSettingsPage } from '../ui/useSettingsPage'

const {
  router,
  auth,
  conversations,
  messages,
  settings,
  friends,
  drafts,
  fontSizeOptions,
  densityOptions,
  SECTIONS,
  WS_STATE_LABELS,
  isNarrowAtMount,
  activeSectionId,
  currentSection,
  contentEl,
  androidBackgroundAvailable,
  backgroundStatus,
  backgroundStopped,
  backgroundStatusUnknown,
  backgroundStatusUnsubscribe,
  backgroundStatusText,
  showDownloadEntry,
  notificationBusy,
  blockedUsers,
  blockedLoading,
  unblockingId,
  privacySettings,
  privacyBusy,
  backgroundBusy,
  wsState,
  unsubscribeWs,
  savedServerUrl,
  serverUrlInput,
  serverMessage,
  savingServer,
  switchingServer,
  currentServerLabel,
  logoutConfirmOpen,
  loggingOut,
  updateChecking,
  latestVersion,
  updateAvailable,
  updateMessage,
  updateArtifact,
  desktopCanInstall,
  desktopDownloaded,
  desktopManualUrl,
  updateDownloading,
  updateProgress,
  stopUpdateProgress,
  hasPassword,
  passwordDialogOpen,
  passwordSaving,
  passwordError,
  oldPassword,
  newPasswordInput,
  confirmPassword,
  passwordVisible,
  MAX_VISIBLE_SESSIONS,
  sessions,
  visibleSessions,
  sessionsLoading,
  sessionsError,
  sessionsLoaded,
  kickingSessionId,
  kickTarget,
  PROFILE_AVATAR_MAX_EDGE,
  PROFILE_AVATAR_MAX_BYTES,
  displayNameInput,
  avatarFileIdInput,
  avatarUploading,
  profileSaving,
  profileError,
  avatarInputEl,
  displayNameLength,
  profileDirty,
  openSection,
  goBackToIndex,
  loadBlocked,
  unblockUser,
  loadPrivacy,
  savePrivacy,
  saveServer,
  switchServer,
  reconnect,
  clearUpdateProgressListener,
  checkForUpdate,
  startDesktopDownload,
  confirmDesktopInstall,
  downloadAndInstallAndroidUpdate,
  confirmLogout,
  loadPasswordState,
  openPasswordDialog,
  closePasswordDialog,
  submitPasswordChange,
  loadSessions,
  askKickSession,
  confirmKickSession,
  toggleDesktopNotifications,
  backgroundStartFailureMessage,
  toggleAndroidBackgroundNotifications,
  applyBackgroundStatus,
  loadBackgroundStatus,
  retryBackgroundStatus,
  toggleSound,
  previewSound,
  refreshProfileDirty,
  onDisplayNameInput,
  triggerAvatarPick,
  onAvatarPicked,
  saveProfile,
} = useSettingsPage()

</script>

<template>
  <main
    class="settings-page"
    :class="{ 'settings-page--detail': activeSectionId !== null }"
  >
    <!-- 移动端首页标题栏（桌面隐藏；进入分节详情后由内容头部的返回栏替代） -->
    <header class="settings-mobile-bar">
      <h1 class="settings-mobile-bar__title">设置</h1>
    </header>

    <div class="settings-layout">
      <!-- 桌面：分类导航 -->
      <aside class="settings-nav">
        <div class="settings-nav__head">
          <h1 class="settings-nav__heading">设置</h1>
        </div>
        <nav class="settings-nav__items" aria-label="设置分类">
          <button
            v-for="section in SECTIONS"
            :key="section.id"
            type="button"
            class="settings-nav__item"
            :class="{ 'settings-nav__item--active': section.id === activeSectionId }"
            :aria-current="section.id === activeSectionId ? 'page' : undefined"
            @click="openSection(section.id)"
          >
            <AppIcon :name="section.icon" :size="18" />
            <span class="settings-nav__label">{{ section.label }}</span>
          </button>
        </nav>
        <div class="settings-nav__foot">
          <span>EriseChat {{ APP_VERSION }}</span>
          <RouterLink v-if="showDownloadEntry" class="settings-nav__link" to="/download">下载客户端</RouterLink>
        </div>
      </aside>

      <!-- 移动端：分组分类列表（点击进入分节详情） -->
      <section class="settings-index" aria-label="设置分类">
        <p class="settings-index__eyebrow">账号</p>
        <button type="button" class="settings-index__account" @click="openSection('account')">
          <Avatar
            :display-name="auth.user?.displayName ?? ''"
            :avatar-file-id="auth.user?.avatarFileId"
            :size="52"
          />
          <span class="settings-index__account-text">
            <span class="settings-index__account-name">{{ auth.user?.displayName ?? '未登录' }}</span>
            <span class="settings-index__account-email">{{ auth.user?.email }}</span>
          </span>
          <AppIcon class="settings-index__chevron" name="back" :size="18" />
        </button>

        <p class="settings-index__eyebrow">设置</p>
        <nav class="settings-index__group" aria-label="设置项">
          <button
            v-for="section in SECTIONS"
            :key="section.id"
            type="button"
            class="settings-index__item"
            @click="openSection(section.id)"
          >
            <span class="settings-index__icon" aria-hidden="true">
              <AppIcon :name="section.icon" :size="18" />
            </span>
            <span class="settings-index__item-text">
              <span class="settings-index__label">{{ section.label }}</span>
            </span>
            <AppIcon class="settings-index__chevron" name="back" :size="18" />
          </button>
        </nav>

        <p class="settings-index__foot">
          版本 {{ APP_VERSION }}
          <template v-if="showDownloadEntry">
            · <RouterLink class="settings-nav__link" to="/download">下载客户端</RouterLink>
          </template>
        </p>
      </section>

      <!-- 桌面右侧 / 移动端详情：当前分节内容 -->
      <section ref="contentEl" class="settings-content">
        <header class="settings-content__header">
          <button
            type="button"
            class="settings-content__back"
            aria-label="返回设置列表"
            @click="goBackToIndex"
          >
            <AppIcon name="back" :size="20" />
          </button>
          <div class="settings-content__heading">
            <h2 class="settings-content__title">{{ currentSection.title }}</h2>
          </div>
        </header>

        <!-- 个人资料 -->
        <div v-if="activeSectionId === 'profile'" class="settings-content__body">
          <SettingsGroup title="资料">
            <SettingsRow label="头像">
              <Avatar
                :display-name="displayNameInput || auth.user?.displayName || ''"
                :avatar-file-id="avatarFileIdInput ?? undefined"
                :size="40"
              />
              <button
                type="button"
                class="settings-btn settings-btn--secondary"
                :disabled="avatarUploading || profileSaving"
                @click="triggerAvatarPick"
              >
                {{ avatarUploading ? '上传中…' : '更换头像' }}
              </button>
              <input
                ref="avatarInputEl"
                type="file"
                class="settings-avatar-input"
                accept="image/png,image/jpeg,image/gif,image/webp"
                aria-label="选择头像图片"
                @change="onAvatarPicked"
              />
            </SettingsRow>
            <SettingsRow label="昵称" vertical>
              <div class="settings-field">
                <input
                  v-model="displayNameInput"
                  class="settings-input"
                  type="text"
                  maxlength="32"
                  placeholder="1~32 个字符"
                  aria-label="昵称"
                  @input="onDisplayNameInput"
                />
                <span class="settings-field__count">{{ displayNameLength }}/32</span>
              </div>
              <p v-if="profileError" class="settings-field__error" role="alert">{{ profileError }}</p>
            </SettingsRow>
          </SettingsGroup>

          <div class="settings-actions">
            <span v-if="profileDirty" class="settings-actions__hint" role="status">有未保存的修改</span>
            <button
              type="button"
              class="settings-btn settings-btn--primary"
              :disabled="!profileDirty || profileSaving || avatarUploading"
              @click="saveProfile"
            >
              {{ profileSaving ? '保存中…' : '保存资料' }}
            </button>
          </div>
        </div>

        <!-- 账号与安全 -->
        <div v-else-if="activeSectionId === 'account'" class="settings-content__body">
          <SettingsGroup title="当前账号">
            <div class="settings-account">
              <Avatar
                :display-name="auth.user?.displayName ?? ''"
                :avatar-file-id="auth.user?.avatarFileId"
                :size="48"
              />
              <span class="settings-account__text">
                <span class="settings-account__name">{{ auth.user?.displayName ?? '未登录' }}</span>
                <span class="settings-account__email">{{ auth.user?.email }}</span>
              </span>
            </div>
          </SettingsGroup>

          <SettingsGroup title="账号信息">
            <SettingsRow label="邮箱">
              <span class="settings-value">{{ auth.user?.email }}</span>
            </SettingsRow>
            <SettingsRow label="账号角色">
              <span class="settings-value">{{ auth.user?.role === 'admin' ? '管理员' : '成员' }}</span>
            </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title="密码">
            <SettingsRow label="登录密码">
              <button
                type="button"
                class="settings-btn settings-btn--secondary"
                @click="openPasswordDialog"
              >
                {{ hasPassword ? '修改密码' : '设置密码' }}
              </button>
            </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title="登录设备">
            <SettingsRow v-if="sessionsLoading" label="正在加载登录设备…">
              <span class="settings-value">请稍候</span>
            </SettingsRow>
            <SettingsRow v-else-if="sessionsError" label="登录设备加载失败" :hint="sessionsError">
              <button
                type="button"
                class="settings-btn settings-btn--secondary"
                @click="loadSessions(true)"
              >
                重试
              </button>
            </SettingsRow>
            <SettingsRow v-else-if="sessions.length === 0" label="暂无登录设备">
              <span class="settings-value">—</span>
            </SettingsRow>
            <template v-else>
              <SettingsRow
                v-for="session in visibleSessions"
                :key="session.sessionId"
                :label="shortDeviceLabel(session.deviceId)"
                :hint="`登录：${formatSessionTime(session.createdAt)} · 最近活跃：${formatLastSeen(session.lastSeenAt)}`"
              >
                <span v-if="session.current" class="settings-value settings-value--badge">
                  当前设备
                </span>
                <button
                  v-else
                  type="button"
                  class="settings-btn settings-btn--danger"
                  :disabled="kickingSessionId === session.sessionId"
                  @click="askKickSession(session)"
                >
                  {{ kickingSessionId === session.sessionId ? '退出中…' : '退出该设备' }}
                </button>
              </SettingsRow>
            </template>
          </SettingsGroup>

          <SettingsGroup title="登录">
            <SettingsRow label="退出登录" tone="danger">
              <button
                type="button"
                class="settings-btn settings-btn--danger"
                :disabled="loggingOut"
                @click="logoutConfirmOpen = true"
              >
                {{ loggingOut ? '退出中…' : '退出登录' }}
              </button>
            </SettingsRow>
          </SettingsGroup>
        </div>

        <!-- 隐私：陌生人消息开关（默认关闭时陌生人在我回复前只能发 1 条）+ 拉黑名单解除入口 -->
        <div v-else-if="activeSectionId === 'privacy'" class="settings-content__body">
          <SettingsGroup title="隐私设置">
            <SettingsRow label="允许陌生人向我发送消息">
              <SettingsSwitch
                :model-value="privacySettings?.allowStrangerMessages ?? false"
                label="允许陌生人向我发送消息"
                :disabled="privacyBusy"
                @update:model-value="savePrivacy"
              />
            </SettingsRow>
          </SettingsGroup>
          <SettingsGroup title="拉黑名单">
            <SettingsRow v-if="blockedLoading && blockedUsers.length === 0" label="加载中…" />
            <SettingsRow v-else-if="blockedUsers.length === 0" label="暂无拉黑用户" />
            <template v-else>
              <SettingsRow v-for="item in blockedUsers" :key="item.userId" :label="item.displayName">
                <button
                  type="button"
                  class="settings-text-btn"
                  :disabled="unblockingId === item.userId"
                  @click="unblockUser(item)"
                >
                  {{ unblockingId === item.userId ? '解除中…' : '解除拉黑' }}
                </button>
              </SettingsRow>
            </template>
          </SettingsGroup>
        </div>

        <!-- 通知与提醒 -->
        <div v-else-if="activeSectionId === 'notifications'" class="settings-content__body">
          <SettingsGroup title="消息提醒">
            <SettingsRow v-if="!androidBackgroundAvailable" label="桌面通知">
              <SettingsSwitch
                :model-value="settings.desktopNotificationsEnabled"
                label="桌面通知"
                :disabled="notificationBusy"
                @update:model-value="toggleDesktopNotifications"
              />
            </SettingsRow>
            <SettingsRow v-else label="后台消息提醒" :hint="backgroundStatusText">
              <button
                v-if="backgroundStatusUnknown"
                type="button"
                class="settings-text-btn"
                @click="retryBackgroundStatus"
              >
                重试
              </button>
              <SettingsSwitch
                :model-value="settings.androidBackgroundNotificationsEnabled"
                label="后台消息提醒"
                :disabled="backgroundBusy"
                @update:model-value="toggleAndroidBackgroundNotifications"
              />
            </SettingsRow>
            <SettingsRow label="提示音">
              <button type="button" class="settings-text-btn" @click="previewSound">试听</button>
              <SettingsSwitch
                :model-value="settings.soundEnabled"
                label="提示音"
                @update:model-value="toggleSound"
              />
            </SettingsRow>
          </SettingsGroup>
        </div>

        <!-- 外观 -->
        <div v-else-if="activeSectionId === 'appearance'" class="settings-content__body">
          <SettingsGroup title="主题模式">
            <div class="settings-themes" role="group" aria-label="主题模式">
              <button
                type="button"
                class="settings-theme"
                :class="{ 'settings-theme--active': settings.theme === 'azure' }"
                :aria-pressed="settings.theme === 'azure'"
                @click="settings.setTheme('azure')"
              >
                <span class="settings-theme__preview settings-theme__preview--light" aria-hidden="true" />
                <span class="settings-theme__meta">
                  <span class="settings-theme__name">浅色</span>
                </span>
                <AppIcon v-if="settings.theme === 'azure'" class="settings-theme__check" name="check" :size="18" />
              </button>
              <button
                type="button"
                class="settings-theme"
                :class="{ 'settings-theme--active': settings.theme === 'dark' }"
                :aria-pressed="settings.theme === 'dark'"
                @click="settings.setTheme('dark')"
              >
                <span class="settings-theme__preview settings-theme__preview--dark" aria-hidden="true" />
                <span class="settings-theme__meta">
                  <span class="settings-theme__name">深色</span>
                </span>
                <AppIcon v-if="settings.theme === 'dark'" class="settings-theme__check" name="check" :size="18" />
              </button>
            </div>
          </SettingsGroup>
          <!-- UI-D P3：参考图 05 的其余外观信息卡。只读展示当前值，不提供无后端支持的假入口。 -->
          <section class="settings-appearance" aria-label="外观信息">
            <div class="settings-appearance__card">
              <div class="settings-appearance__info">
                <h3 class="settings-appearance__name">聊天背景</h3>
                <p class="settings-appearance__desc">柔和蓝白渐变（默认）</p>
              </div>
              <span class="settings-appearance__swatch" aria-hidden="true" />
            </div>
            <div class="settings-appearance__card">
              <div class="settings-appearance__info">
                <h3 class="settings-appearance__name">消息文字大小</h3>
                <p class="settings-appearance__desc">聊天正文与会话摘要</p>
              </div>
              <div class="settings-appearance__options" role="group" aria-label="消息文字大小">
                <button
                  v-for="option in fontSizeOptions"
                  :key="option.value"
                  type="button"
                  class="settings-appearance__option"
                  :class="{ 'settings-appearance__option--active': settings.messageFontSize === option.value }"
                  :aria-pressed="settings.messageFontSize === option.value"
                  @click="settings.setMessageFontSize(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
            <div class="settings-appearance__card">
              <div class="settings-appearance__info">
                <h3 class="settings-appearance__name">会话列表密度</h3>
                <p class="settings-appearance__desc">会话行高与留白</p>
              </div>
              <div class="settings-appearance__options" role="group" aria-label="会话列表密度">
                <button
                  v-for="option in densityOptions"
                  :key="option.value"
                  type="button"
                  class="settings-appearance__option"
                  :class="{ 'settings-appearance__option--active': settings.listDensity === option.value }"
                  :aria-pressed="settings.listDensity === option.value"
                  @click="settings.setListDensity(option.value)"
                >
                  {{ option.label }}
                </button>
              </div>
            </div>
          </section>
        </div>

        <!-- 连接与关于 -->
        <div v-else class="settings-content__body">
          <SettingsGroup title="连接">
            <SettingsRow label="连接状态">
              <span class="settings-conn" :class="`settings-conn--${wsState}`">
                <span class="settings-conn__dot" aria-hidden="true" />
                <span role="status">{{ WS_STATE_LABELS[wsState] }}</span>
              </span>
              <button
                v-if="wsState !== 'authed'"
                type="button"
                class="settings-text-btn"
                @click="reconnect"
              >
                重新连接
              </button>
            </SettingsRow>
            <SettingsRow label="服务器地址" vertical>
              <div class="settings-field">
                <input
                  v-model="serverUrlInput"
                  class="settings-input"
                  type="url"
                  placeholder="https://chat.example.com 或 http://127.0.0.1:6580"
                  aria-label="服务器地址"
                />
                <button
                  type="button"
                  class="settings-btn settings-btn--primary"
                  :disabled="savingServer || switchingServer"
                  @click="saveServer"
                >
                  {{ switchingServer ? '切换中…' : '保存' }}
                </button>
              </div>
              <p class="settings-field__hint">当前：{{ currentServerLabel }}</p>
              <p class="settings-field__hint">切换服务器地址会退出当前登录，需要在新服务器重新登录。</p>
              <p v-if="serverMessage" class="settings-field__error" role="alert">{{ serverMessage }}</p>
            </SettingsRow>
          </SettingsGroup>

          <SettingsGroup title="关于">
            <SettingsRow label="版本" :hint="isDesktopShell() ? 'Windows 桌面客户端' : isNativeShell() ? 'Android 客户端' : 'Web 客户端'">
              <span class="settings-value">{{ APP_VERSION }}</span>
            </SettingsRow>
            <SettingsRow label="检查更新" :hint="latestVersion ? `最新版本 v${latestVersion}` : '从当前服务器获取最新版本'">
              <button type="button" class="settings-btn" :disabled="updateChecking" @click="checkForUpdate">
                {{ updateChecking ? '检查中…' : '检查更新' }}
              </button>
            </SettingsRow>
            <p v-if="updateMessage" class="settings-field__hint" role="status">{{ updateMessage }}</p>
            <SettingsRow
              v-if="isDesktopShell() && updateAvailable && desktopCanInstall"
              label="安装更新"
              :hint="desktopDownloaded ? '下载完成，重启后安装新版本' : '下载完成后需确认安装'"
            >
              <button
                type="button"
                class="settings-btn settings-btn--primary"
                :disabled="updateDownloading"
                @click="desktopDownloaded ? confirmDesktopInstall() : startDesktopDownload()"
              >
                {{
                  updateDownloading
                    ? desktopDownloaded
                      ? '安装中…'
                      : `下载中 ${updateProgress}%`
                    : desktopDownloaded
                      ? '重启并安装'
                      : '下载更新'
                }}
              </button>
            </SettingsRow>
            <SettingsRow
              v-if="isDesktopShell() && updateAvailable && !desktopCanInstall && desktopManualUrl"
              label="手动更新"
              hint="在浏览器中打开同源下载页"
            >
              <a class="settings-link" :href="desktopManualUrl" target="_blank" rel="noreferrer">打开下载页</a>
            </SettingsRow>
            <SettingsRow
              v-if="!isDesktopShell() && isNativeShell() && updateAvailable && updateArtifact"
              label="安装更新"
              :hint="updateDownloading ? `下载中 ${updateProgress}%` : '下载完成后将打开系统安装器'"
            >
              <button
                type="button"
                class="settings-btn settings-btn--primary"
                :disabled="updateDownloading"
                @click="downloadAndInstallAndroidUpdate"
              >
                {{ updateDownloading ? `下载中 ${updateProgress}%` : '下载并安装' }}
              </button>
            </SettingsRow>
            <SettingsRow v-if="showDownloadEntry" label="下载客户端">
              <RouterLink class="settings-link" to="/download">前往下载页</RouterLink>
            </SettingsRow>
          </SettingsGroup>
        </div>
      </section>
    </div>

    <AppDialog
      :open="passwordDialogOpen"
      :title="hasPassword ? '修改密码' : '设置密码'"
      confirm-text="保存"
      :busy="passwordSaving"
      @confirm="submitPasswordChange"
      @cancel="closePasswordDialog"
    >
      <div class="settings-password-form">
        <label v-if="hasPassword" class="settings-password-form__field">
          <span class="settings-password-form__label">当前密码</span>
          <input
            v-model="oldPassword"
            class="settings-input"
            type="password"
            autocomplete="current-password"
            aria-label="当前密码"
          />
        </label>
        <label class="settings-password-form__field">
          <span class="settings-password-form__label">新密码（8~128 个字符）</span>
          <div class="settings-password-form__row">
            <input
              v-model="newPasswordInput"
              class="settings-input"
              :type="passwordVisible ? 'text' : 'password'"
              autocomplete="new-password"
              minlength="8"
              maxlength="128"
              aria-label="新密码"
            />
            <button
              type="button"
              class="settings-password-form__toggle"
              :aria-label="passwordVisible ? '隐藏密码' : '显示密码'"
              :aria-pressed="passwordVisible"
              @click="passwordVisible = !passwordVisible"
            >
              {{ passwordVisible ? '隐藏' : '显示' }}
            </button>
          </div>
        </label>
        <label class="settings-password-form__field">
          <span class="settings-password-form__label">确认新密码</span>
          <input
            v-model="confirmPassword"
            class="settings-input"
            :type="passwordVisible ? 'text' : 'password'"
            autocomplete="new-password"
            maxlength="128"
            aria-label="确认新密码"
          />
        </label>
        <p v-if="passwordError" class="settings-field__error" role="alert">{{ passwordError }}</p>
      </div>
    </AppDialog>

    <AppDialog
      :open="Boolean(kickTarget)"
      title="退出该设备"
      :message="
        kickTarget
          ? `将退出 ${shortDeviceLabel(kickTarget.deviceId)} 的登录，该设备会被立即断开。`
          : ''
      "
      confirm-text="退出该设备"
      tone="danger"
      :busy="Boolean(kickingSessionId)"
      @confirm="confirmKickSession"
      @cancel="kickTarget = null"
    />

    <AppDialog
      :open="logoutConfirmOpen"
      title="退出登录"
      message="退出后本机将清除登录态与本地缓存，需要重新登录才能继续聊天。"
      confirm-text="退出登录"
      tone="danger"
      :busy="loggingOut"
      @confirm="confirmLogout"
      @cancel="logoutConfirmOpen = false"
    />
  </main>
</template>

<style scoped src="../styles/pages/settings.css"></style>
