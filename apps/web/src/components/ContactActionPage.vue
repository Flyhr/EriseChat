<script setup lang="ts">
import { useRouter } from 'vue-router'
import AppIcon from './AppIcon.vue'

const props = defineProps<{
  title: string
  action?: string
  busy?: boolean
  disabled?: boolean
  fallback?: 'chat' | 'contacts'
}>()
defineEmits<{ submit: [] }>()
const router = useRouter()

function goBack(): void {
  if (props.busy) return
  if (router.options.history.state.back) router.back()
  else void router.replace({ name: props.fallback ?? 'contacts' })
}
</script>

<template>
  <section class="contact-action">
    <header class="contact-action__header">
      <button class="contact-action__back" type="button" aria-label="返回" :disabled="busy" @click="goBack">
        <AppIcon name="back" :size="20" />
      </button>
      <h1 class="contact-action__title">{{ title }}</h1>
    </header>
    <div class="contact-action__body">
      <slot />
    </div>
    <footer v-if="action" class="contact-action__footer">
      <button
        class="contact-action__submit"
        type="button"
        :disabled="busy || disabled"
        @click="$emit('submit')"
      >
        {{ action }}
      </button>
    </footer>
  </section>
</template>

<style scoped>
.contact-action {
  display: flex;
  flex: 1;
  flex-direction: column;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  min-height: 0;
  background: transparent;
}

.contact-action__header {
  display: flex;
  flex: none;
  gap: var(--ec-space-2);
  align-items: center;
  padding: var(--ec-space-2) var(--ec-space-3);
  background: var(--ec-header-bg);
}

.contact-action__back {
  display: grid;
  flex: none;
  width: var(--ec-touch-target);
  height: var(--ec-touch-target);
  place-items: center;
  border: none;
  border-radius: var(--ec-radius-full);
  background: var(--ec-surface);
  box-shadow: var(--ec-shadow-sm);
  color: var(--ec-text-primary);
  cursor: pointer;
}

.contact-action__back:disabled {
  cursor: default;
  opacity: 0.45;
}

.contact-action__back:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: var(--ec-focus-offset);
}

.contact-action__title {
  margin: 0;
  color: var(--ec-text-primary);
  font-size: var(--ec-font-size-page-title);
  font-weight: var(--ec-font-weight-semibold);
}

.contact-action__body {
  flex: 1;
  min-height: 0;
  padding: var(--ec-space-2) var(--ec-space-4) var(--ec-space-3);
  overflow-y: auto;
}

.contact-action__footer {
  flex: none;
  padding: var(--ec-space-2) var(--ec-space-4) calc(var(--ec-space-3) + var(--ec-safe-bottom));
}

.contact-action__submit {
  width: 100%;
  min-height: var(--ec-touch-target);
  border: none;
  border-radius: var(--ec-radius-input);
  background: var(--ec-brand-600);
  color: var(--ec-text-inverse);
  font-size: var(--ec-font-size-body);
  font-weight: var(--ec-font-weight-semibold);
  cursor: pointer;
}

.contact-action__submit:disabled {
  cursor: progress;
  opacity: 0.6;
}

.contact-action__submit:focus-visible {
  outline: var(--ec-focus-width) solid var(--ec-focus-ring);
  outline-offset: var(--ec-focus-offset);
}

/* 桌面表单最大宽度取两列会话列表，窄屏按可用宽度铺满。 */
@media (min-width: 801px) {
  .contact-action__body,
  .contact-action__footer {
    width: min(100%, calc(2 * var(--ec-list-width)));
    margin-inline: auto;
  }

  .contact-action__body {
    padding-top: var(--ec-space-6);
  }
}

.contact-action :deep(.contact-field) {
  width: 100%;
  min-height: var(--ec-touch-target);
  padding: var(--ec-space-2) var(--ec-space-3);
  border: 1px solid var(--ec-border);
  border-radius: var(--ec-radius-input);
  background: var(--ec-surface);
  color: var(--ec-text-primary);
}

.contact-action :deep(.contact-field:focus) {
  border-color: var(--ec-brand-600);
  outline-offset: calc(-1 * var(--ec-focus-width));
}

.contact-action :deep(.contact-feedback) {
  margin: var(--ec-space-3) 0;
  font-size: var(--ec-font-size-secondary);
  color: var(--ec-text-secondary);
}

.contact-action :deep(.contact-feedback[role="alert"]) {
  color: var(--ec-danger);
}
</style>
