<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'
import PurchaseLegalNotice from './PurchaseLegalNotice.vue'
import { createCheckoutIdempotencyKey } from '@/shared/services/checkout.js'
import { formatPrice } from '@/shared/services/catalog.js'
import {
  hostedAttempt,
  hostedAttemptByIdempotencyKey,
  hostedOption,
  hostedStorageKey,
  safeHostedUrl,
  startHostedAttempt,
  clearConfirmedHostedAttempt,
} from '@/shared/services/hostedCheckout.js'

const props = defineProps({
  price: { type: Object, required: true },
  product: { type: String, required: true },
  templateId: { type: Number, default: null },
  planKey: { type: String, default: null },
  action: { type: String, default: 'purchase' },
  provider: { type: String, default: null },
  subscriptions: { type: Array, default: () => [] },
  allowed: { type: Boolean, default: true },
  showPurchaseLegalNotice: { type: Boolean, default: true },
  beforeStart: { type: Function, default: null },
  onOfferConflict: { type: Function, default: null },
})
const emit = defineEmits(['starting', 'lock-change'])
const auth = useAuthStore()
const router = useRouter()
const { t, locale } = useLocale()
const busy = ref(false)
const error = ref('')
const manualReviewBlocked = ref(false)
const attempt = ref(null)
const savedRecord = ref(null)
const subscriptionLink = ref(null)
const matchingSubscriptions = computed(() =>
  props.subscriptions.filter((entry) => entry.plan_key === props.planKey),
)
const option = computed(
  () => hostedOption(props.price, props.provider) || savedRecord.value?.option || null,
)
const templatePurchase = computed(() => props.product === 'template' && props.action === 'purchase')
const approvalUrl = computed(() =>
  safeHostedUrl(attempt.value?.approval_url, attempt.value?.provider, attempt.value?.environment),
)
const label = computed(() =>
  (attempt.value?.provider || savedRecord.value?.option?.provider || option.value?.provider) ===
  'mercadopago'
    ? 'Continue with Mercado Pago'
    : 'Continue with PayPal',
)
const priceId = computed(() => Number(props.price.id || props.price.template_price_id))
const context = computed(
  () =>
    `${auth.user?.id}:${props.product}:${props.templateId}:${priceId.value}:${props.action}:${props.provider || ''}`,
)
const storageKey = computed(() => hostedStorageKey(auth.user?.id, props.product, props.templateId))
let generation = 0
let disposed = false
const recoveryPending = computed(
  () => savedRecord.value?.postMayHaveStarted === true && !attempt.value?.uuid,
)
const locked = computed(
  () =>
    busy.value ||
    Boolean(attempt.value?.uuid) ||
    recoveryPending.value ||
    manualReviewBlocked.value ||
    savedRecord.value?.postMayHaveStarted === true,
)

watch(locked, (value) => emit('lock-change', value), { immediate: true })

function recoveredRecord(record, value) {
  const provider = value.provider || record.option?.provider
  const method = value.payment_method || record.method
  return {
    ...record,
    uuid: value.uuid,
    key: value.idempotency_key || record.key,
    priceId: value.price_id || value.template_price_id || record.priceId,
    method,
    option: { provider, key: method },
    postMayHaveStarted: false,
  }
}

function confirmed(value) {
  return (
    value?.status === 'succeeded' &&
    (props.product === 'pass'
      ? value.terminal_confirmed === true
      : value.purchase_confirmed === true)
  )
}

const templatePurchaseState = computed(() => {
  if (confirmed(attempt.value)) return 'confirmed'
  if (attempt.value?.uuid) return 'attempt'
  if (manualReviewBlocked.value) return 'review'
  if (recoveryPending.value && !busy.value) return 'recovery'
  return 'ready'
})

async function check() {
  const current = generation
  const originalContext = context.value
  const keyName = storageKey.value
  const record = savedRecord.value
  const uuid = attempt.value?.uuid
  if (busy.value) return
  if (!uuid && !record?.postMayHaveStarted) return
  busy.value = true
  try {
    if (!uuid) {
      const result = await hostedAttemptByIdempotencyKey(
        props.product,
        props.templateId,
        record.key,
      )
      if (disposed || generation !== current || originalContext !== context.value) return
      if (result?.found === true && result.attempt?.uuid) {
        const recovered = recoveredRecord(record, result.attempt)
        sessionStorage.setItem(keyName, JSON.stringify(recovered))
        savedRecord.value = recovered
        attempt.value = result.attempt
        clearConfirmedHostedAttempt(auth.user.id, props.product, result.attempt)
      } else if (result?.found === false) {
        const safeToStart = { ...record, postMayHaveStarted: false }
        sessionStorage.setItem(keyName, JSON.stringify(safeToStart))
        savedRecord.value = safeToStart
      } else {
        throw new Error('The checkout status could not be verified.')
      }
    } else {
      const value = await hostedAttempt(props.product, uuid)
      if (!disposed && generation === current && originalContext === context.value) {
        attempt.value = value
        clearConfirmedHostedAttempt(auth.user.id, props.product, value)
      }
    }
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value)
      error.value = failure.message
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

async function recoverByKey(record, keyName, current, originalContext) {
  const result = await hostedAttemptByIdempotencyKey(props.product, props.templateId, record.key)
  if (disposed || generation !== current || originalContext !== context.value) return null
  if (result?.found === true && result.attempt?.uuid) {
    const recovered = recoveredRecord(record, result.attempt)
    sessionStorage.setItem(keyName, JSON.stringify(recovered))
    savedRecord.value = recovered
    attempt.value = result.attempt
    clearConfirmedHostedAttempt(auth.user.id, props.product, result.attempt)
    return result
  }
  if (result?.found === false) {
    const safeToStart = { ...record, postMayHaveStarted: false }
    sessionStorage.setItem(keyName, JSON.stringify(safeToStart))
    savedRecord.value = safeToStart
    return result
  }
  throw new Error('The checkout status could not be verified.')
}

async function sendHostedStart(record, keyName, current, originalContext) {
  const sending = { ...record, postMayHaveStarted: true }
  try {
    sessionStorage.setItem(keyName, JSON.stringify(sending))
    savedRecord.value = sending
    if (attempt.value?.uuid) {
      attempt.value = { ...attempt.value, preference_retry_available: false }
    }
    const value = await startHostedAttempt({
      product: props.product,
      templateId: props.templateId,
      priceId: record.priceId,
      key: record.key,
      method: record.method,
      offerVersion: record.offerVersion,
      selectedAddonProductIds: record.selectedAddonProductIds || [],
      retryExisting: Boolean(record.uuid),
      action: record.action,
      subscriptionLink: record.subscriptionLink,
    })
    if (disposed || generation !== current || originalContext !== context.value) return
    if (
      typeof value?.uuid !== 'string' ||
      (attempt.value?.uuid && value.uuid !== attempt.value.uuid)
    ) {
      throw new Error('The server returned a different checkout attempt.')
    }
    const saved = recoveredRecord(record, value)
    sessionStorage.setItem(keyName, JSON.stringify(saved))
    savedRecord.value = saved
    attempt.value = value
    clearConfirmedHostedAttempt(auth.user.id, props.product, value)
  } catch (failure) {
    if (disposed || generation !== current || originalContext !== context.value) return
    if (failure.status === 409 && failure.data?.manual_review_required === true) {
      manualReviewBlocked.value = true
      error.value = ''
      return
    }
    if (failure.status === 409 && !record.uuid) {
      sessionStorage.removeItem(keyName)
      savedRecord.value = null
      if (props.onOfferConflict) await props.onOfferConflict()
      else
        error.value =
          props.product === 'template' ? 'gift.detail.offerChanged' : 'pricing.planOfferChanged'
      return
    }
    try {
      await recoverByKey(sending, keyName, current, originalContext)
    } catch {
      // Keep the uncertain marker so neither this screen nor a reload can send again.
    }
    if (!disposed && generation === current && originalContext === context.value)
      error.value = failure.message
  }
}

async function start() {
  if (!auth.user)
    return router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
  if (
    !option.value ||
    busy.value ||
    manualReviewBlocked.value ||
    !props.allowed ||
    (props.action !== 'purchase' && !subscriptionLink.value && !savedRecord.value)
  )
    return
  if (attempt.value?.uuid) return check()
  const current = generation
  const originalContext = context.value
  const keyName = storageKey.value
  emit('starting')
  busy.value = true
  error.value = ''
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
    let record = saved || {
      priceId: priceId.value,
      method: option.value.key,
      key: createCheckoutIdempotencyKey(),
      action: props.action,
      subscriptionLink: subscriptionLink.value,
      option: option.value,
      offerVersion: props.price.offer_version,
      selectedAddonProductIds: props.price.selected_addon_product_ids || [],
    }
    if (record.uuid) {
      const value = await hostedAttempt(props.product, record.uuid)
      if (disposed || generation !== current || originalContext !== context.value) return
      attempt.value = value
      clearConfirmedHostedAttempt(auth.user.id, props.product, value)
      return
    }
    if (record.postMayHaveStarted) {
      const result = await recoverByKey(record, keyName, current, originalContext)
      if (result?.found !== false) return
    }
    if (props.product === 'template') {
      const offer = await props.beforeStart?.(props.price)
      if (!offer || disposed || generation !== current || originalContext !== context.value) return
      const method = hostedOption(offer, props.provider)
      if (!method) return
      const sameQuote =
        record.priceId === priceId.value &&
        record.offerVersion === offer.offer_version &&
        record.method === method.key &&
        JSON.stringify(record.selectedAddonProductIds || []) ===
          JSON.stringify(offer.selected_addon_product_ids || [])
      record = {
        ...record,
        priceId: priceId.value,
        method: method.key,
        option: method,
        key: sameQuote || !saved ? record.key : createCheckoutIdempotencyKey(),
        offerVersion: offer.offer_version,
        selectedAddonProductIds: offer.selected_addon_product_ids || [],
      }
    } else if (saved && !record.postMayHaveStarted) {
      const sameQuote =
        record.priceId === priceId.value &&
        record.offerVersion === props.price.offer_version &&
        record.method === option.value.key &&
        record.action === props.action &&
        record.subscriptionLink === subscriptionLink.value &&
        JSON.stringify(record.selectedAddonProductIds || []) ===
          JSON.stringify(props.price.selected_addon_product_ids || [])
      if (!sameQuote) {
        record = {
          priceId: priceId.value,
          offerVersion: props.price.offer_version,
          method: option.value.key,
          option: option.value,
          key: createCheckoutIdempotencyKey(),
          action: props.action,
          subscriptionLink: subscriptionLink.value,
          selectedAddonProductIds: props.price.selected_addon_product_ids || [],
        }
      }
    }
    await sendHostedStart(record, keyName, current, originalContext)
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value)
      error.value = failure.message
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

async function retryHostedStart() {
  if (!attempt.value?.uuid || attempt.value.preference_retry_available !== true || busy.value)
    return
  const record = savedRecord.value
  if (!record?.key || record.uuid !== attempt.value.uuid) return
  const current = generation
  const originalContext = context.value
  const keyName = storageKey.value
  busy.value = true
  error.value = ''
  try {
    await sendHostedStart(record, keyName, current, originalContext)
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

watch(
  context,
  () => {
    generation++
    attempt.value = null
    savedRecord.value = null
    error.value = ''
    manualReviewBlocked.value = false
    busy.value = false
    subscriptionLink.value =
      matchingSubscriptions.value.length === 1
        ? matchingSubscriptions.value[0].logical_subscription_id
        : null
    if (!auth.user) return
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey.value) || 'null')
      if (saved) savedRecord.value = saved
      if (saved?.uuid) {
        attempt.value = { uuid: saved.uuid }
        void check()
      }
    } catch {
      /* The start action reports unavailable storage before sending anything. */
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  disposed = true
  generation++
})
</script>

<template>
  <div
    v-if="option"
    class="hosted-checkout"
    :class="{ 'hosted-checkout--template-purchase': templatePurchase }"
    :aria-busy="busy"
  >
    <strong v-if="attempt?.amount_minor && !templatePurchase">{{
      formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US')
    }}</strong>
    <label v-if="action !== 'purchase'">
      {{ t('Choose a subscription to renew.') }}
      <select v-model="subscriptionLink" :disabled="busy || Boolean(attempt)">
        <option :value="null" disabled>{{ t('Choose a subscription to renew.') }}</option>
        <option
          v-for="link in matchingSubscriptions"
          :key="link.logical_subscription_id"
          :value="link.logical_subscription_id"
        >
          {{ link.logical_subscription_id }}
        </option>
      </select>
    </label>
    <Message v-if="error" severity="error" :closable="false">{{ t(error) }}</Message>
    <div
      :key="templatePurchase ? templatePurchaseState : 'shared-checkout-state'"
      :class="
        templatePurchase
          ? [
              'hosted-checkout__template-action',
              `hosted-checkout__template-action--${templatePurchaseState}`,
            ]
          : 'hosted-checkout__state-content'
      "
    >
      <Message v-if="confirmed(attempt)" severity="success" :closable="false" role="status">
        {{ t('Your payment is confirmed and your access period is active.') }}
        <strong
          v-if="templatePurchase && attempt?.amount_minor"
          class="hosted-checkout__template-amount"
        >
          {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
        </strong>
      </Message>
      <RouterLink
        v-if="confirmed(attempt)"
        :to="product === 'template' ? '/dashboard/purchases' : '/dashboard/subscription'"
        :class="templatePurchase ? 'hosted-checkout__template-link' : undefined"
        >{{ t(product === 'template' ? 'Go to My purchases' : 'View subscription') }}</RouterLink
      >
      <template v-else-if="attempt?.uuid">
        <p v-if="approvalUrl" class="hosted-checkout__next-step" role="status">
          {{ t('Your checkout is ready. Complete your payment on the next page.') }}
          <strong
            v-if="templatePurchase && attempt?.amount_minor"
            class="hosted-checkout__template-amount"
          >
            {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
          </strong>
        </p>
        <Message v-else severity="info" :closable="false" role="status">
          {{
            t(
              attempt.manual_review_required || attempt.status === 'review'
                ? 'This payment needs manual review before access can be granted.'
                : attempt.preference_retry_available === true
                  ? 'The payment page was not created. You can safely retry the same attempt.'
                  : 'Payment is pending confirmation from the provider.',
            )
          }}
          <strong
            v-if="templatePurchase && attempt?.amount_minor"
            class="hosted-checkout__template-amount"
          >
            {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
          </strong>
        </Message>
        <div
          :class="
            templatePurchase ? 'hosted-checkout__template-actions' : 'hosted-checkout__action-group'
          "
        >
          <Button
            v-if="approvalUrl"
            as="a"
            :href="approvalUrl"
            :label="t(label)"
            icon="pi pi-arrow-up-right"
            icon-pos="right"
            :class="
              templatePurchase ? 'hosted-checkout__template-continue' : 'hosted-checkout__continue'
            "
          />
          <Button
            :label="t('Check payment status')"
            :text="!!approvalUrl"
            :loading="busy"
            @click="check"
          />
          <Button
            v-if="attempt.preference_retry_available === true"
            :label="t('Retry the same attempt')"
            :loading="busy"
            :disabled="busy"
            @click="retryHostedStart"
          />
        </div>
      </template>
      <Message v-else-if="manualReviewBlocked" severity="warn" :closable="false" role="status">
        {{ t('This payment needs manual review before access can be granted.') }}
      </Message>
      <template v-else-if="recoveryPending && !busy">
        <Message severity="info" :closable="false" role="status">
          {{
            t('The payment request may still be processing. Check its status before trying again.')
          }}
        </Message>
        <div
          :class="
            templatePurchase ? 'hosted-checkout__template-actions' : 'hosted-checkout__action-group'
          "
        >
          <Button :label="t('Check payment status')" :loading="busy" @click="check" />
        </div>
      </template>
      <Button
        v-else-if="product !== 'template' || beforeStart"
        :label="t(label)"
        :loading="busy"
        :disabled="busy || !allowed || (action !== 'purchase' && !subscriptionLink && !savedRecord)"
        @click="start"
      />
    </div>
    <PurchaseLegalNotice v-if="product === 'pass' && showPurchaseLegalNotice" kind="plan" />
  </div>
</template>

<style scoped>
.hosted-checkout {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  max-width: 100%;
}
.hosted-checkout--template-purchase {
  width: 100%;
  --hosted-checkout-state-duration: 160ms;
}
.hosted-checkout__state-content,
.hosted-checkout__action-group {
  display: contents;
}
.hosted-checkout__template-action {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-content: center;
  gap: 8px 12px;
  width: 100%;
  animation: hosted-checkout-state-in var(--hosted-checkout-state-duration, 160ms) ease both;
}
.hosted-checkout__template-action > .p-message,
.hosted-checkout__template-action > .hosted-checkout__next-step {
  flex: 1 1 12rem;
  max-width: none;
  margin: 0;
}
.hosted-checkout__template-action--ready > .p-button {
  width: 100%;
  min-height: 50px;
}
.hosted-checkout__template-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  max-width: 100%;
}
.hosted-checkout__template-continue {
  min-height: 44px;
  white-space: normal;
}
.hosted-checkout__template-link {
  color: var(--public-accent);
  font-weight: 600;
  text-underline-offset: 3px;
}
@keyframes hosted-checkout-state-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.hosted-checkout label {
  display: grid;
  gap: 0.5rem;
  max-width: 100%;
}
.hosted-checkout select {
  max-width: 100%;
}
.hosted-checkout__next-step {
  margin: 0;
}
.hosted-checkout__continue {
  width: 100%;
  min-height: 44px;
  text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .hosted-checkout--template-purchase {
    --hosted-checkout-state-duration: 0ms;
  }

  .hosted-checkout__template-action {
    animation: none;
  }
}
</style>
