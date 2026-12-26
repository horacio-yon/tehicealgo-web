<script setup>
import { computed } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'

const props = defineProps({
  item: { type: Object, required: true },
  admin: { type: Boolean, default: false },
  compact: { type: Boolean, default: false },
  busy: { type: Boolean, default: false },
})
const emit = defineEmits(['open', 'read'])
const { t, locale } = useLocale()
const data = computed(() => props.item.data || {})
const product = computed(() => {
  if (data.value.product_type === 'pass' && data.value.product_key) {
    return t(`plan.${data.value.product_key}`)
  }

  return data.value.product_name || t('Template')
})
const amount = computed(() =>
  formatPrice(
    { amount_minor: data.value.amount_minor, currency: data.value.currency },
    locale.value === 'es' ? 'es-PE' : 'en-US',
  ),
)
const title = computed(() => {
  const key =
    data.value.event === 'project_expiry_reminder'
      ? 'notifications.projectExpiryTitle'
      : ['project_addon_purchased', 'project_addon_pending'].includes(data.value.event)
        ? data.value.event === 'project_addon_pending'
          ? 'notifications.projectAddonPendingTitle'
          : 'notifications.projectAddonTitle'
        : data.value.event === 'template_purchased'
          ? 'notifications.templateTitle'
          : data.value.event === 'pass_renewed'
            ? 'notifications.passRenewedTitle'
            : data.value.event === 'pass_change_scheduled'
              ? 'notifications.passScheduledTitle'
              : data.value.event === 'pass_upgraded'
                ? 'notifications.passUpgradedTitle'
                : data.value.event === 'payment_review_required'
                  ? 'notifications.reviewTitle'
                  : 'notifications.passActivatedTitle'

  return t(key, { product: product.value })
})
const description = computed(() => {
  const key =
    data.value.event === 'project_expiry_reminder'
      ? 'notifications.projectExpiryBody'
      : ['project_addon_purchased', 'project_addon_pending'].includes(data.value.event)
        ? data.value.event === 'project_addon_pending'
          ? 'notifications.projectAddonPendingBody'
          : 'notifications.projectAddonBody'
        : data.value.event === 'template_purchased'
          ? 'notifications.templateBody'
          : data.value.event === 'pass_renewed'
            ? 'notifications.passRenewedBody'
            : data.value.event === 'pass_change_scheduled'
              ? 'notifications.passScheduledBody'
              : data.value.event === 'pass_upgraded'
                ? 'notifications.passUpgradedBody'
                : data.value.event === 'payment_review_required'
                  ? 'notifications.reviewBody'
                  : 'notifications.passActivatedBody'
  const dateValue =
    data.value.event === 'pass_change_scheduled' ? data.value.starts_at : data.value.ends_at
  const date = dateValue
    ? new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
        ...(data.value.event === 'project_expiry_reminder'
          ? { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }
          : { dateStyle: 'medium' }),
      }).format(new Date(dateValue))
    : ''
  const dateLabel = data.value.event === 'project_expiry_reminder' && date ? `${date} UTC` : date

  return t(key, { product: product.value, amount: amount.value, date: dateLabel })
})
const icon = computed(() => {
  if (data.value.event === 'project_expiry_reminder') return 'pi pi-calendar-clock'
  if (data.value.event === 'template_purchased') return 'pi pi-shopping-bag'
  if (data.value.event === 'payment_review_required') return 'pi pi-exclamation-triangle'
  return 'pi pi-crown'
})
const relativeTime = computed(() => {
  if (!props.item.created_at) return ''
  const elapsed = Math.max(0, (Date.now() - new Date(props.item.created_at).getTime()) / 1000)
  const formatter = new Intl.RelativeTimeFormat(locale.value === 'es' ? 'es' : 'en', {
    numeric: 'auto',
  })
  const units = [
    ['year', 31536000],
    ['month', 2592000],
    ['day', 86400],
    ['hour', 3600],
    ['minute', 60],
  ]
  const [unit, seconds] = units.find(([, size]) => elapsed >= size) || ['second', 1]

  return formatter.format(-Math.floor(elapsed / seconds), unit)
})
</script>

<template>
  <article class="payment-notification-item" :class="{ 'is-unread': !item.read_at }">
    <span class="payment-notification-icon" :class="{ 'is-review': admin }" aria-hidden="true">
      <i :class="icon"></i>
    </span>
    <div class="payment-notification-copy">
      <button
        class="payment-notification-link"
        type="button"
        :aria-label="`${title}. ${t('notifications.open')}`"
        @click="emit('open', item)"
      >
        <strong>{{ title }}</strong>
        <span>{{ description }}</span>
        <time v-if="relativeTime" :datetime="item.created_at">{{ relativeTime }}</time>
      </button>
    </div>
    <button
      v-if="!item.read_at"
      class="payment-notification-read"
      type="button"
      :disabled="busy"
      :aria-label="t('notifications.markRead')"
      :title="t('notifications.markRead')"
      @click="emit('read', item)"
    >
      <span></span>
    </button>
  </article>
</template>

<style scoped>
.payment-notification-item {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) 32px;
  gap: 12px;
  align-items: start;
  padding: 14px 0;
  border-bottom: 1px solid var(--app-surface-border);
  box-sizing: border-box;
}

.payment-notification-item.is-unread .payment-notification-link strong {
  font-weight: 700;
}

.payment-notification-icon {
  display: grid;
  width: 40px;
  height: 40px;
  place-items: center;
  border-radius: 50%;
  background: color-mix(in srgb, var(--p-primary-500) 16%, var(--app-surface-card));
  color: var(--p-primary-700);
  font-size: 16px;
}

:global([data-theme='dark']) .payment-notification-icon {
  color: var(--p-primary-300);
}

.payment-notification-icon.is-review {
  background: color-mix(in srgb, #f59e0b 18%, var(--app-surface-card));
  color: #a65d00;
}

:global([data-theme='dark']) .payment-notification-icon.is-review {
  color: #ffc15a;
}

.payment-notification-copy {
  min-width: 0;
}

.payment-notification-link {
  display: grid;
  width: 100%;
  min-height: 42px;
  gap: 3px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--p-text-color);
  text-align: left;
  cursor: pointer;
}

.payment-notification-link:focus-visible,
.payment-notification-read:focus-visible {
  outline: 2px solid var(--p-primary-500);
  outline-offset: 3px;
  border-radius: 4px;
}

.payment-notification-link strong {
  font-size: 13px;
  line-height: 1.4;
}

.payment-notification-link span,
.payment-notification-link time {
  color: var(--app-text-muted);
  font-size: 12px;
  line-height: 1.45;
}

.payment-notification-read {
  display: grid;
  width: 32px;
  height: 40px;
  margin: -5px -4px 0 0;
  padding: 0;
  place-items: center;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.payment-notification-read span {
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #dc4c92;
}

.payment-notification-read:disabled {
  cursor: wait;
  opacity: 0.6;
}

@media (max-width: 480px) {
  .payment-notification-item {
    grid-template-columns: 36px minmax(0, 1fr) 32px;
    gap: 9px;
  }

  .payment-notification-icon {
    width: 36px;
    height: 36px;
  }
}
</style>
