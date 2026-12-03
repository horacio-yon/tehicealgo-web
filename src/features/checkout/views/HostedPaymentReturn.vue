<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import {
  captureHostedAttempt,
  hostedAttempt,
  clearConfirmedHostedAttempt,
} from '@/shared/services/hostedCheckout.js'

const route = useRoute()
const auth = useAuthStore()
const { t, locale } = useLocale()
const busy = ref(false)
const error = ref('')
const attempt = ref(null)
const confirmed = computed(
  () =>
    attempt.value?.status === 'succeeded' &&
    (route.query.product === 'template'
      ? attempt.value.purchase_confirmed === true
      : attempt.value.terminal_confirmed === true),
)
const needsReview = computed(
  () => attempt.value?.manual_review_required || attempt.value?.status === 'review',
)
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
  () => [auth.user?.id, route.query.product, route.query.attempt],
  () => {
    generation++
    clearTimeout(timer)
    busy.value = false
    attempt.value = null
    void refresh(true)
  },
  { immediate: true },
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
    <Message v-else-if="confirmed" severity="success" :closable="false">{{
      t('Your payment is confirmed and your access period is active.')
    }}</Message>
    <Message v-else-if="needsReview" severity="warn" :closable="false">{{
      t('This payment needs manual review before access can be granted.')
    }}</Message>
    <Message v-else severity="info" :closable="false">{{
      t('Checking payment status...')
    }}</Message>
    <Button :label="t('Check payment status')" :loading="busy" @click="refresh()" />
    <RouterLink
      v-if="confirmed"
      :to="route.query.product === 'template' ? '/dashboard/purchases' : '/dashboard/subscription'"
      >{{
        t(route.query.product === 'template' ? 'Go to My purchases' : 'View subscription')
      }}</RouterLink
    >
  </section>
</template>
