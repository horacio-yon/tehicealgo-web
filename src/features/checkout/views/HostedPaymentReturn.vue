<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import { formatSubscriptionPaidUntil } from '@/shared/services/checkout.js'
import {
  captureHostedAttempt,
  hostedAttempt,
  clearConfirmedHostedAttempt,
} from '@/shared/services/hostedCheckout.js'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const { t, locale } = useLocale()
const busy = ref(false)
const error = ref('')
const attempt = ref(null)
const needsReview = computed(
  () => attempt.value?.manual_review_required || attempt.value?.status === 'review',
)
const accessApplicationReview = computed(
  () =>
    attempt.value?.status === 'succeeded' &&
    attempt.value?.application_status === 'review_required',
)
const accessApplicationPending = computed(
  () =>
    attempt.value?.status === 'succeeded' &&
    ['pending', 'retryable'].includes(attempt.value?.application_status) &&
    !needsReview.value,
)
const confirmed = computed(
  () =>
    !needsReview.value &&
    !accessApplicationReview.value &&
    attempt.value?.status === 'succeeded' &&
    (route.query.product === 'template'
      ? attempt.value.purchase_confirmed === true
      : attempt.value.terminal_confirmed === true &&
        attempt.value.application_status === 'applied'),
)
const scheduledPlanChangeMessage = computed(() => {
  const startsAt = attempt.value?.subscription_quote?.effective_starts_at
  if (
    route.query.product !== 'pass' ||
    attempt.value?.action !== 'plan_change' ||
    typeof startsAt !== 'string' ||
    !Number.isFinite(Date.parse(startsAt)) ||
    Date.parse(startsAt) <= Date.now()
  ) {
    return ''
  }

  const date = formatSubscriptionPaidUntil(startsAt, locale.value)
  return date
    ? t(
        'Payment confirmed. Your plan change starts on {date}; your current benefits remain active until then.',
        {
          date,
        },
      )
    : ''
})
const notCompleted = computed(
  () =>
    attempt.value?.manual_review_required !== true &&
    attempt.value?.terminal_confirmed === true &&
    ['failed', 'expired'].includes(attempt.value.status),
)
const notCompletedMessage = computed(() =>
  attempt.value?.status === 'expired'
    ? 'The payment attempt expired. You can start a new payment.'
    : 'The payment failed. You can try again.',
)
const templateSlug = computed(() => {
  const slug = attempt.value?.template_slug
  return typeof slug === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null
})
const pendingTemplateReturn = computed(
  () =>
    route.query.product === 'template' &&
    attempt.value?.status === 'pending' &&
    !needsReview.value &&
    templateSlug.value !== null,
)
const returnPath = computed(() => {
  if (route.query.product !== 'template') return '/pricing'
  return templateSlug.value
    ? { path: '/catalog', query: { template: templateSlug.value } }
    : '/catalog'
})
let generation = 0
let timer
let disposed = false
async function refresh(capture = false) {
  if (busy.value || !auth.user) return
  const current = generation
  const product = route.query.product
  const uuid = route.query.attempt
  busy.value = true
  error.value = ''
  try {
    let value = await hostedAttempt(product, uuid)
    if (disposed || current !== generation) return
    if (capture && value.provider === 'paypal' && value.capture_available) {
      await captureHostedAttempt(product, uuid)
      value = await hostedAttempt(product, uuid)
    }
    if (disposed || current !== generation) return
    attempt.value = value
    clearConfirmedHostedAttempt(auth.user.id, product, value)
    if (['initiating', 'pending'].includes(value.status) && !value.manual_review_required)
      timer = setTimeout(() => refresh(), 5000)
  } catch (failure) {
    if (!disposed && current === generation) error.value = failure.message
  } finally {
    if (!disposed && current === generation) busy.value = false
  }
}
watch(
  () => [auth.user?.id, route.query.product, route.query.attempt, route.query.inspect],
  () => {
    generation++
    clearTimeout(timer)
    busy.value = false
    attempt.value = null
    void refresh(route.query.inspect !== '1')
  },
  { immediate: true },
)
watch(
  [confirmed, templateSlug],
  ([isConfirmed, slug]) => {
    if (isConfirmed && route.query.product === 'template' && route.query.inspect !== '1' && slug) {
      void router.replace({ path: '/catalog', query: { template: slug } })
    }
  },
  { flush: 'post' },
)
onBeforeUnmount(() => {
  disposed = true
  generation++
  clearTimeout(timer)
})
</script>

<template>
  <section :aria-busy="busy" aria-live="polite">
    <p v-if="attempt?.amount_minor > 0">
      {{ t('Price') }}
      <strong>{{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}</strong>
    </p>
    <Message v-if="error" severity="error" :closable="false">{{ t(error) }}</Message>
    <Message
      v-else-if="confirmed && scheduledPlanChangeMessage"
      severity="success"
      :closable="false"
      >{{ scheduledPlanChangeMessage }}</Message
    >
    <Message v-else-if="confirmed" severity="success" :closable="false">{{
      t('Your payment is confirmed and your access period is active.')
    }}</Message>
    <Message v-else-if="accessApplicationReview" severity="warn" :closable="false">{{
      t('payment.applicationReviewConfirmed')
    }}</Message>
    <Message v-else-if="accessApplicationPending" severity="info" :closable="false">{{
      t('payment.applicationPending')
    }}</Message>
    <Message v-else-if="needsReview" severity="warn" :closable="false">{{
      t("We couldn't confirm the result. Please don't pay again while we review it.")
    }}</Message>
    <Message v-else-if="notCompleted" severity="error" :closable="false">{{
      t(notCompletedMessage)
    }}</Message>
    <Message v-else severity="info" :closable="false">{{
      t('Checking payment status...')
    }}</Message>
    <Button
      v-if="!confirmed && !notCompleted"
      :label="t('Check payment status')"
      :loading="busy"
      @click="refresh()"
    />
    <RouterLink v-if="pendingTemplateReturn" :to="returnPath">
      {{ t('Back to this template') }}
    </RouterLink>
    <RouterLink
      v-if="confirmed"
      :to="route.query.product === 'template' ? '/dashboard/purchases' : '/dashboard/subscription'"
      >{{
        t(route.query.product === 'template' ? 'Go to My purchases' : 'View subscription')
      }}</RouterLink
    >
    <RouterLink v-else-if="notCompleted" :to="returnPath">
      {{ t(route.query.product === 'template' ? 'Back to this template' : 'Back to plans') }}
    </RouterLink>
  </section>
</template>
