<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useLocale } from '@/core/i18n.js'
import PaymentNotificationItem from '@/shared/components/PaymentNotificationItem.vue'
import { paymentNotificationService } from '@/shared/services/payment-notifications.js'

const props = defineProps({ admin: { type: Boolean, default: false } })
const { t } = useLocale()
const router = useRouter()
const items = ref([])
const page = ref(1)
const lastPage = ref(1)
const total = ref(0)
const unreadCount = ref(0)
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const sectionPath = computed(() => (props.admin ? '/admin/payments' : '/dashboard'))

async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await paymentNotificationService.list({
      admin: props.admin,
      page: page.value,
      perPage: 20,
    })
    items.value = result.data
    lastPage.value = result.meta.last_page
    total.value = result.meta.total
    unreadCount.value = result.unread_count
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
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

async function openNotification(item) {
  if (!item.read_at) await markRead(item)
  if (item.data?.url) await router.push(item.data.url)
}

async function changePage(nextPage) {
  if (nextPage < 1 || nextPage > lastPage.value || loading.value) return
  page.value = nextPage
  await load()
}

onMounted(load)
</script>

<template>
  <section class="admin-page payment-notification-history">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t(admin ? 'Administration' : 'Your workspace') }}</span>
        <h1>{{ t('notifications.historyTitle') }}</h1>
        <p>{{ t('notifications.historyDescription', { count: unreadCount }) }}</p>
      </div>
      <RouterLink :to="sectionPath" class="payment-notification-back">
        <i class="pi pi-arrow-left" aria-hidden="true"></i>{{ t('notifications.backToPanel') }}
      </RouterLink>
    </div>

    <Message v-if="error" severity="error" :closable="false" role="alert">
      {{ t(error) }}
      <Button text :label="t('notifications.tryAgain')" @click="load" />
    </Message>

    <section class="admin-surface payment-notification-history-list" :aria-busy="loading">
      <div v-if="loading" class="payment-notification-history-state" role="status">
        {{ t('notifications.loading') }}
      </div>
      <div v-else-if="items.length === 0" class="payment-notification-history-state">
        <i class="pi pi-bell-slash" aria-hidden="true"></i>
        <h2>{{ t('notifications.empty') }}</h2>
      </div>
      <ul v-else>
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
      <footer v-if="total > 0" class="payment-notification-pagination">
        <span>{{ t('notifications.pageOf', { page, lastPage, total }) }}</span>
        <div>
          <Button
            text
            severity="secondary"
            :label="t('notifications.previous')"
            :disabled="page <= 1 || loading"
            @click="changePage(page - 1)"
          />
          <Button
            text
            severity="secondary"
            :label="t('notifications.next')"
            :disabled="page >= lastPage || loading"
            @click="changePage(page + 1)"
          />
        </div>
      </footer>
    </section>
  </section>
</template>

<style scoped>
.payment-notification-history .page-heading {
  align-items: end;
  gap: 18px;
}

.payment-notification-history .page-heading p {
  max-width: 600px;
}

.payment-notification-back {
  display: inline-flex;
  min-height: 44px;
  align-items: center;
  gap: 8px;
  color: var(--p-primary-700);
  font-size: 13px;
  font-weight: 600;
  text-decoration: none;
}

.payment-notification-back:hover {
  text-decoration: underline;
}

.payment-notification-history-list {
  padding: 22px clamp(16px, 3vw, 30px);
}

.payment-notification-history-list ul {
  margin: 0;
  padding: 0;
  list-style: none;
}

.payment-notification-history-state {
  display: grid;
  min-height: 210px;
  place-content: center;
  gap: 10px;
  color: var(--app-text-muted);
  text-align: center;
}

.payment-notification-history-state i {
  font-size: 28px;
}

.payment-notification-history-state h2 {
  margin: 0;
  font-size: 16px;
}

.payment-notification-pagination {
  position: static;
  inset: auto;
  display: flex;
  min-height: 64px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  width: auto;
  border-top: 1px solid var(--app-surface-border);
  color: var(--app-text-muted);
  font-size: 12px;
}

.payment-notification-pagination > div {
  display: flex;
  gap: 4px;
}

@media (max-width: 600px) {
  .payment-notification-history .page-heading {
    align-items: start;
    flex-direction: column;
  }

  .payment-notification-pagination {
    align-items: start;
    flex-direction: column;
    padding: 12px 0;
  }

  .payment-notification-pagination > div {
    width: 100%;
    justify-content: space-between;
  }
}
</style>
