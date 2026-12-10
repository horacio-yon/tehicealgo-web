<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Popover from 'primevue/popover'
import { useLocale } from '@/core/i18n.js'
import { paymentNotificationService } from '@/shared/services/payment-notifications.js'
import PaymentNotificationItem from './PaymentNotificationItem.vue'

const props = defineProps({ admin: { type: Boolean, default: false } })
const { t } = useLocale()
const router = useRouter()
const popover = ref()
const items = ref([])
const unreadCount = ref(0)
const loading = ref(false)
const busy = ref(false)
const isOpen = ref(false)
const error = ref('')
const historyPath = computed(() =>
  props.admin ? '/admin/notifications' : '/dashboard/notifications',
)
let latestRequest = 0

async function loadRecent() {
  const request = ++latestRequest
  loading.value = true
  error.value = ''
  try {
    const result = await paymentNotificationService.list({ admin: props.admin, perPage: 5 })
    if (request !== latestRequest) return
    items.value = result.data
    unreadCount.value = result.unread_count
  } catch (failure) {
    if (request === latestRequest) error.value = failure.message
  } finally {
    if (request === latestRequest) loading.value = false
  }
}

async function refreshCount() {
  const request = ++latestRequest
  try {
    const result = await paymentNotificationService.list({ admin: props.admin, perPage: 1 })
    if (request === latestRequest) unreadCount.value = result.unread_count
  } catch {
    // The bell remains available; opening it retries and exposes the error state.
  }
}

async function markRead(item) {
  if (item.read_at || busy.value) return
  busy.value = true
  try {
    const result = await paymentNotificationService.markRead(item.id, props.admin)
    item.read_at = new Date().toISOString()
    unreadCount.value = result.unread_count
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

async function markAllRead() {
  if (unreadCount.value === 0 || busy.value) return
  busy.value = true
  try {
    const result = await paymentNotificationService.markAllRead(props.admin)
    items.value.forEach((item) => {
      item.read_at ||= new Date().toISOString()
    })
    unreadCount.value = result.unread_count
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

async function openNotification(item) {
  if (!item.read_at) await markRead(item)
  popover.value?.hide()
  if (item.data?.url) await router.push(item.data.url)
}

function onPopoverShow() {
  isOpen.value = true
  loadRecent()
}

function onPopoverHide() {
  isOpen.value = false
}

onMounted(refreshCount)
onBeforeUnmount(() => {
  latestRequest++
})
</script>

<template>
  <button
    class="payment-notification-trigger"
    type="button"
    :aria-label="t('notifications.toggle', { count: unreadCount })"
    aria-controls="payment-notification-panel"
    :aria-expanded="isOpen"
    aria-haspopup="dialog"
    @click="popover.toggle($event)"
  >
    <i class="pi pi-bell" aria-hidden="true"></i>
    <span v-if="unreadCount" class="payment-notification-count" aria-hidden="true">
      {{ unreadCount > 99 ? '99+' : unreadCount }}
    </span>
  </button>
  <Popover
    ref="popover"
    :pt="{ root: { class: 'payment-notification-popover' } }"
    @show="onPopoverShow"
    @hide="onPopoverHide"
  >
    <section
      id="payment-notification-panel"
      class="payment-notification-panel"
      :aria-label="t('notifications.title')"
    >
      <header class="payment-notification-header">
        <h2><i class="pi pi-bell" aria-hidden="true"></i>{{ t('notifications.title') }}</h2>
        <span v-if="unreadCount" class="payment-notification-new-count">
          {{ t('notifications.newCount', { count: unreadCount }) }}
        </span>
      </header>
      <button
        v-if="unreadCount"
        class="payment-notification-mark-all"
        type="button"
        :disabled="busy"
        @click="markAllRead"
      >
        {{ t('notifications.markAllRead') }}
      </button>
      <p v-if="error" class="payment-notification-error" role="alert">
        {{ t(error) }}
        <button type="button" @click="loadRecent">{{ t('notifications.tryAgain') }}</button>
      </p>
      <div v-else-if="loading" class="payment-notification-state" role="status">
        {{ t('notifications.loading') }}
      </div>
      <div v-else-if="items.length === 0" class="payment-notification-state">
        {{ t('notifications.empty') }}
      </div>
      <ul v-else class="payment-notification-list">
        <li v-for="item in items" :key="item.id">
          <PaymentNotificationItem
            :item="item"
            :admin="admin"
            :busy="busy"
            @open="openNotification"
            @read="markRead"
          />
        </li>
      </ul>
      <footer class="payment-notification-footer">
        <RouterLink :to="historyPath" @click="popover.hide()">
          {{ t('notifications.viewAll') }}
        </RouterLink>
      </footer>
    </section>
  </Popover>
</template>

<style scoped>
.payment-notification-trigger {
  position: relative;
  display: grid;
  width: 44px;
  height: 44px;
  flex: 0 0 44px;
  place-items: center;
  border: 1px solid transparent;
  border-radius: 10px;
  background: transparent;
  color: var(--p-text-muted-color);
  font-size: 18px;
  cursor: pointer;
}

.payment-notification-trigger:hover {
  border-color: var(--app-surface-border);
  background: var(--app-surface-card);
  color: var(--p-text-color);
}

.payment-notification-trigger:focus-visible,
.payment-notification-mark-all:focus-visible,
.payment-notification-footer a:focus-visible {
  outline: 2px solid var(--p-primary-500);
  outline-offset: 2px;
}

.payment-notification-count,
.payment-notification-new-count {
  display: inline-flex;
  min-width: 19px;
  height: 19px;
  align-items: center;
  justify-content: center;
  padding: 0 5px;
  border-radius: 999px;
  background: #c74665;
  color: #fff;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.payment-notification-count {
  position: absolute;
  top: 1px;
  right: 1px;
}

:global(.payment-notification-popover .p-popover-content) {
  width: min(380px, calc(100vw - 24px));
  padding: 16px;
}

.payment-notification-panel {
  color: var(--p-text-color);
}

.payment-notification-header {
  display: flex;
  min-height: 32px;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.payment-notification-header h2 {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  font-size: 15px;
  font-weight: 700;
}

.payment-notification-mark-all {
  min-height: 40px;
  padding: 4px 0;
  border: 0;
  background: transparent;
  color: var(--p-text-muted-color);
  font-size: 12px;
  text-align: left;
  cursor: pointer;
}

.payment-notification-mark-all:hover:not(:disabled),
.payment-notification-footer a:hover {
  color: var(--p-primary-700);
  text-decoration: underline;
}

.payment-notification-mark-all:disabled {
  opacity: 0.55;
  cursor: wait;
}

.payment-notification-list {
  max-height: min(440px, 58vh);
  margin: 8px 0 0;
  padding: 0;
  overflow-x: hidden;
  overflow-y: auto;
  list-style: none;
}

.payment-notification-list > li {
  display: block;
  min-width: 0;
}

.payment-notification-state,
.payment-notification-error {
  padding: 24px 8px;
  color: var(--app-text-muted);
  font-size: 13px;
  text-align: center;
}

.payment-notification-error {
  color: var(--p-red-600);
}

.payment-notification-error button {
  display: block;
  margin: 8px auto 0;
  border: 0;
  background: none;
  color: inherit;
  text-decoration: underline;
  cursor: pointer;
}

.payment-notification-footer {
  position: static;
  inset: auto;
  display: flex;
  min-height: 48px;
  align-items: end;
  justify-content: center;
  border-top: 1px solid var(--app-surface-border);
  width: auto;
}

.payment-notification-footer a {
  padding: 11px 8px 0;
  color: var(--p-text-muted-color);
  font-size: 13px;
  font-weight: 650;
  text-decoration: none;
}

@media (max-width: 480px) {
  :global(.payment-notification-popover .p-popover-content) {
    width: min(360px, calc(100vw - 20px));
    padding: 12px;
  }
}
</style>
