<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'
import PurchaseLegalNotice from './PurchaseLegalNotice.vue'
import { formatPrice } from '@/shared/services/catalog.js'
import {
  checkoutServiceCloseIdempotencyKey,
  checkoutKeyClosureConfirmed,
  createCheckoutIdempotencyKey,
  formatPlanDisplayName,
  formatSubscriptionPaidUntil,
} from '@/shared/services/checkout.js'
import {
  clearConfirmedYapeAttempt,
  isConfirmedYapeAttempt,
  startYapeAttempt,
  yapeAttempt,
  yapeAttemptByIdempotencyKey,
  yapeOption,
  yapeStorageKey,
} from '@/shared/services/yapeCheckout.js'
import {
  planCheckoutAttemptMatches,
  planCheckoutRecordMatches,
  readPlanCheckoutRecovery,
} from '@/shared/services/planCheckoutRecovery.js'
import {
  createMercadoPagoYapeToken,
  isMercadoPagoTestPublicKey,
  normalizeYapeOtp,
  normalizeYapePhone,
} from '../services/mercadoPagoYape.js'

const props = defineProps({
  price: { type: Object, required: true },
  product: { type: String, required: true },
  templateId: { type: Number, default: null },
  planKey: { type: String, default: null },
  planName: { type: String, default: null },
  planPriceIds: { type: Array, default: () => [] },
  action: { type: String, default: 'purchase' },
  subscriptions: { type: Array, default: () => [] },
  allowed: { type: Boolean, default: true },
  beforeStart: { type: Function, default: null },
  onOfferConflict: { type: Function, default: null },
  publicKey: { type: String, default: () => import.meta.env?.VITE_MERCADOPAGO_PUBLIC_KEY || '' },
})
const emit = defineEmits(['selection-locked', 'selection-unlocked'])

const auth = useAuthStore()
const router = useRouter()
const { t, locale } = useLocale()

const dialogVisible = ref(false)
const busy = ref(false)
const error = ref('')
const manualReviewBlocked = ref(false)
const recoveryConflict = ref(false)
const attempt = ref(null)
const savedRecord = ref(null)
const activeStorageKey = ref(null)
const subscriptionLink = ref(null)
const matchingSubscriptions = computed(() =>
  props.subscriptions.filter((entry) => entry.plan_key === props.planKey),
)
const selectedSubscriptionLink = computed(() =>
  matchingSubscriptions.value.length === 1
    ? matchingSubscriptions.value[0].logical_subscription_id
    : subscriptionLink.value,
)
const selectedRenewalSubscription = computed(
  () =>
    matchingSubscriptions.value.find(
      (entry) => entry.logical_subscription_id === selectedSubscriptionLink.value,
    ) || null,
)
const renewalSummary = computed(() =>
  props.action !== 'purchase' && selectedRenewalSubscription.value
    ? renewalSubscriptionLabel(selectedRenewalSubscription.value)
    : '',
)
function renewalSubscriptionLabel(subscription) {
  const date = formatSubscriptionPaidUntil(subscription?.paid_until, locale.value)
  return date
    ? `${t('Your current plan')} · ${t('Expires {date}', { date })}`
    : t('Your current plan')
}
const phoneNumber = ref('')
const otp = ref('')

let generation = 0
let pollTimer = null
let pollCount = 0
let disposed = false

const option = computed(() => yapeOption(props.price) || savedRecord.value?.option || null)
const planPurchaseLabel = computed(() => {
  const planName = formatPlanDisplayName(props.planName || props.planKey, locale.value)
  return t('Get {plan}', { plan: planName })
})
const planRenewalLabel = computed(() => {
  const planName = formatPlanDisplayName(props.planName || props.planKey, locale.value)
  return t('Renew {plan}', { plan: planName })
})
const checkoutButtonLabel = computed(() => {
  if (pending.value || recoveryPending.value || savedRecord.value?.uuid) {
    return t('Check Yape payment status')
  }

  if (props.product !== 'pass') return t('Pay with Yape')
  return props.action === 'renew' ? planRenewalLabel.value : planPurchaseLabel.value
})
const priceId = computed(() => Number(props.price.id || props.price.template_price_id))
const context = computed(
  () =>
    `${auth.user?.id}:${props.product}:${props.templateId}:${props.planKey || ''}:${priceId.value}:${props.action}:mercadopago`,
)
const storageKey = computed(() =>
  yapeStorageKey(
    auth.user?.id,
    props.product,
    props.templateId,
    props.planKey,
    priceId.value,
    props.action,
  ),
)
const legacyStorageKey = computed(() =>
  yapeStorageKey(auth.user?.id, props.product, props.templateId),
)
const storageScopePrefix = computed(() =>
  props.product === 'pass' && props.planKey
    ? `manage-template.yape.${auth.user?.id}.pass.${props.planKey.toLowerCase()}.`
    : null,
)
const confirmed = computed(() => isConfirmedYapeAttempt(props.product, attempt.value))
const needsReview = computed(
  () =>
    attempt.value?.manual_review_required === true ||
    attempt.value?.status === 'review' ||
    attempt.value?.status === 'expired',
)
const failed = computed(() => attempt.value?.status === 'failed' && !needsReview.value)
const pending = computed(
  () =>
    Boolean(attempt.value?.uuid) &&
    !confirmed.value &&
    !failed.value &&
    !needsReview.value &&
    ['initiating', 'pending'].includes(attempt.value?.status),
)
const recoveryPending = computed(
  () => savedRecord.value?.postMayHaveStarted === true && !attempt.value?.uuid,
)
const formLocked = computed(
  () =>
    busy.value ||
    manualReviewBlocked.value ||
    recoveryConflict.value ||
    Boolean(attempt.value?.uuid) ||
    recoveryPending.value,
)

function clearSecrets() {
  phoneNumber.value = ''
  otp.value = ''
}

function clearPoll() {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
}

function recoveredRecord(record, value) {
  return {
    ...record,
    uuid: value.uuid,
    key: value.idempotency_key || record.key,
    priceId: value.price_id || value.template_price_id || record.priceId,
    planKey: value.plan_key || record.planKey || props.planKey || undefined,
    action: value.action || record.action || props.action,
    method: 'yape',
    option: { key: 'yape', provider: 'mercadopago' },
    postMayHaveStarted: false,
  }
}

function recordMatchesCard(record) {
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutRecordMatches(record, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: props.action,
      provider: 'mercadopago',
    })
  )
}

function attemptMatchesCard(value) {
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutAttemptMatches(value, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: props.action,
    })
  )
}

function schedulePoll(current, originalContext) {
  clearPoll()
  if (pollCount >= 10 || !attempt.value?.uuid || !pending.value) return
  pollTimer = setTimeout(() => {
    pollCount++
    if (!disposed && generation === current && originalContext === context.value) {
      void check(true)
    }
  }, 4000)
}

function applyAttempt(value, record, keyName, current, originalContext) {
  if (!attemptMatchesCard(value)) {
    recoveryConflict.value = true
    attempt.value = null
    clearPoll()
    return false
  }
  attempt.value = value
  const updated = recoveredRecord(record, value)
  sessionStorage.setItem(keyName, JSON.stringify(updated))
  savedRecord.value = updated

  if (isConfirmedYapeAttempt(props.product, value)) {
    clearPoll()
    clearConfirmedYapeAttempt(auth.user.id, props.product, value, sessionStorage, keyName)
    return true
  }

  if (value.status === 'failed' || value.manual_review_required || value.status === 'review') {
    clearPoll()
    if (value.status === 'failed' && value.terminal_confirmed) {
      sessionStorage.removeItem(keyName)
      savedRecord.value = null
    }
    return true
  }

  schedulePoll(current, originalContext)
  return true
}

async function check(isAutomatic = false) {
  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  const record = savedRecord.value
  const uuid = attempt.value?.uuid
  if (busy.value) return
  if (!uuid && !record?.postMayHaveStarted) return
  if (!isAutomatic) {
    pollCount = 0
    error.value = ''
  }
  busy.value = true
  try {
    if (!uuid) {
      const result = await yapeAttemptByIdempotencyKey(props.product, props.templateId, record.key)
      if (disposed || generation !== current || originalContext !== context.value) return
      if (result?.found === true && result.attempt?.uuid) {
        applyAttempt(result.attempt, record, keyName, current, originalContext)
      } else if (result?.found === false) {
        if (props.product === 'pass') {
          const closure = await checkoutServiceCloseIdempotencyKey(record.key)
          if (disposed || generation !== current || originalContext !== context.value) return
          if (closure?.found === true && closure.attempt?.uuid) {
            applyAttempt(closure.attempt, record, keyName, current, originalContext)
            return
          }
          if (!checkoutKeyClosureConfirmed(closure)) {
            throw new Error(
              'Laravel could not confirm that this payment key is closed. Keep it saved and try again.',
            )
          }
        }
        sessionStorage.removeItem(keyName)
        savedRecord.value = null
      } else {
        throw new Error('The checkout status could not be verified.')
      }
    } else {
      const value = await yapeAttempt(props.product, uuid)
      if (disposed || generation !== current || originalContext !== context.value) return
      applyAttempt(
        value,
        record || { priceId: priceId.value, key: value.idempotency_key },
        keyName,
        current,
        originalContext,
      )
    }
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value) {
      error.value = failure.message
    }
  } finally {
    if (!disposed && generation === current && originalContext === context.value) {
      busy.value = false
    }
  }
}

function openYapeModal() {
  if (manualReviewBlocked.value || recoveryConflict.value) return
  if (!auth.user) {
    return router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
  }
  if (!option.value || !props.allowed) return
  if (attempt.value?.uuid || savedRecord.value?.postMayHaveStarted) {
    if (!busy.value) void check()
    return
  }
  emit('selection-locked')
  error.value = ''
  dialogVisible.value = true
}

function handleDialogHide() {
  clearSecrets()
  if (!busy.value) emit('selection-unlocked')
}

function resetForNewAttempt() {
  clearPoll()
  clearSecrets()
  sessionStorage.removeItem(activeStorageKey.value || storageKey.value)
  savedRecord.value = null
  attempt.value = null
  error.value = ''
  pollCount = 0
}

async function submitYape() {
  if (
    !auth.user ||
    !option.value ||
    busy.value ||
    manualReviewBlocked.value ||
    recoveryConflict.value ||
    attempt.value?.uuid ||
    savedRecord.value?.postMayHaveStarted ||
    !props.allowed
  )
    return
  if (props.action !== 'purchase' && !selectedSubscriptionLink.value) return

  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  error.value = ''
  busy.value = true

  try {
    let activeOffer = props.price
    if (props.product === 'template' && props.beforeStart) {
      const refreshed = await props.beforeStart(props.price)
      if (!refreshed || disposed || generation !== current || originalContext !== context.value) {
        return
      }
      activeOffer = refreshed
    }

    if (!isMercadoPagoTestPublicKey(props.publicKey)) {
      throw new Error('A local Mercado Pago sandbox public key is required for Yape.')
    }

    const tokenId = await createMercadoPagoYapeToken({
      publicKey: props.publicKey,
      phoneNumber: phoneNumber.value,
      otp: otp.value,
      language: locale.value,
      isContextCurrent: () =>
        !disposed && generation === current && originalContext === context.value,
    })
    clearSecrets()
    if (!tokenId || disposed || generation !== current || originalContext !== context.value) return

    const saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
    if (saved && !recordMatchesCard(saved)) {
      recoveryConflict.value = true
      return
    }
    const sameQuote =
      saved &&
      !saved.uuid &&
      !saved.postMayHaveStarted &&
      saved.priceId === Number(activeOffer.id || activeOffer.template_price_id) &&
      saved.offerVersion === activeOffer.offer_version &&
      saved.action === props.action &&
      saved.subscriptionLink === selectedSubscriptionLink.value &&
      JSON.stringify(saved.selectedAddonProductIds || []) ===
        JSON.stringify(activeOffer.selected_addon_product_ids || [])

    const record = sameQuote
      ? saved
      : {
          priceId: Number(activeOffer.id || activeOffer.template_price_id),
          planKey: props.planKey || undefined,
          offerVersion: activeOffer.offer_version,
          method: 'yape',
          option: { key: 'yape', provider: 'mercadopago' },
          key: createCheckoutIdempotencyKey(),
          action: props.action,
          subscriptionLink: selectedSubscriptionLink.value,
          selectedAddonProductIds: activeOffer.selected_addon_product_ids || [],
        }

    const sending = { ...record, postMayHaveStarted: true }
    sessionStorage.setItem(keyName, JSON.stringify(sending))
    savedRecord.value = sending

    const value = await startYapeAttempt({
      product: props.product,
      templateId: props.templateId,
      priceId: record.priceId,
      key: record.key,
      sourceId: tokenId,
      offerVersion: record.offerVersion,
      selectedAddonProductIds: record.selectedAddonProductIds || [],
      action: record.action,
      subscriptionLink: record.subscriptionLink,
    })
    if (disposed || generation !== current || originalContext !== context.value) return
    if (typeof value?.uuid !== 'string') {
      throw new Error('The server returned a different checkout attempt.')
    }
    applyAttempt(value, sending, keyName, current, originalContext)
  } catch (failure) {
    clearSecrets()
    if (disposed || generation !== current || originalContext !== context.value) return
    if (failure.status === 409 && failure.data?.manual_review_required === true) {
      manualReviewBlocked.value = true
      error.value = 'This payment needs manual review before access can be granted.'
      return
    }
    if (failure.status === 409 && !savedRecord.value?.uuid) {
      sessionStorage.removeItem(keyName)
      savedRecord.value = null
      if (props.onOfferConflict) await props.onOfferConflict()
      error.value =
        props.product === 'template' ? 'gift.detail.offerChanged' : 'pricing.planOfferChanged'
      return
    }
    if (savedRecord.value?.postMayHaveStarted && !attempt.value?.uuid) {
      try {
        const recovered = await yapeAttemptByIdempotencyKey(
          props.product,
          props.templateId,
          savedRecord.value.key,
        )
        if (!disposed && generation === current && originalContext === context.value) {
          if (recovered?.found === true && recovered.attempt?.uuid) {
            applyAttempt(recovered.attempt, savedRecord.value, keyName, current, originalContext)
            return
          }
          if (recovered?.found === false && failure.status === 422) {
            sessionStorage.removeItem(keyName)
            savedRecord.value = null
          }
        }
      } catch {
        /* Retain recovery marker when lookup fails after an uncertain POST. */
      }
    }
    error.value = failure.message
  } finally {
    if (!disposed && generation === current && originalContext === context.value) {
      busy.value = false
    }
  }
}

watch(
  context,
  () => {
    generation++
    clearPoll()
    clearSecrets()
    pollCount = 0
    attempt.value = null
    savedRecord.value = null
    activeStorageKey.value = null
    error.value = ''
    manualReviewBlocked.value = false
    recoveryConflict.value = false
    busy.value = false
    dialogVisible.value = false
    subscriptionLink.value =
      matchingSubscriptions.value.length === 1
        ? matchingSubscriptions.value[0].logical_subscription_id
        : null
    if (!auth.user) return
    try {
      let saved
      let keyName = storageKey.value
      if (props.product === 'pass' && props.planKey) {
        const recovery = readPlanCheckoutRecovery({
          storage: sessionStorage,
          scopedKey: storageKey.value,
          legacyKey: legacyStorageKey.value,
          scopePrefix: storageScopePrefix.value,
          planKey: props.planKey,
          planPriceIds: props.planPriceIds,
          priceId: priceId.value,
          action: props.action,
          provider: 'mercadopago',
        })
        if (recovery.blocked) {
          recoveryConflict.value = true
          return
        }
        keyName = recovery.storageKey || storageKey.value
        saved = recovery.record
      } else {
        saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
      }
      activeStorageKey.value = keyName
      if (saved && !recordMatchesCard(saved)) {
        recoveryConflict.value = true
        return
      }
      if (saved) {
        savedRecord.value = saved
        if (saved.uuid) {
          attempt.value = { uuid: saved.uuid }
          void check(true)
        }
      }
    } catch {
      /* Storage access errors remain non-fatal until submission. */
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  disposed = true
  generation++
  clearPoll()
  clearSecrets()
})
</script>

<template>
  <div v-if="option" class="yape-checkout" :aria-busy="busy">
    <Message v-if="recoveryConflict" severity="warn" :closable="false" role="alert">
      {{ t('pricing.paymentRecoveryMismatch') }}
    </Message>
    <Message v-if="confirmed" severity="success" :closable="false">
      {{ t('Your payment is confirmed and your access period is active.') }}
    </Message>
    <RouterLink
      v-if="confirmed"
      :to="product === 'template' ? '/dashboard/purchases' : '/dashboard/subscription'"
      >{{ t(product === 'template' ? 'Go to My purchases' : 'View subscription') }}</RouterLink
    >
    <template v-else-if="!recoveryConflict">
      <Button
        :label="checkoutButtonLabel"
        icon="pi pi-mobile"
        severity="secondary"
        outlined
        :loading="busy"
        :disabled="busy || !allowed"
        @click="openYapeModal"
      />
    </template>

    <Dialog
      v-model:visible="dialogVisible"
      modal
      class="public-checkout-dialog yape-checkout-dialog"
      :header="t('Pay with Yape')"
      :style="{ width: 'min(94vw, 440px)' }"
      :breakpoints="{ '640px': '94vw' }"
      :closable="!busy"
      @hide="handleDialogHide"
    >
      <div class="yape-dialog-panel" aria-live="polite" :aria-busy="busy">
        <p v-if="price?.amount_minor > 0" class="yape-price">
          <strong>{{ formatPrice(attempt || price, locale === 'es' ? 'es-PE' : 'en-US') }}</strong>
        </p>

        <label v-if="action !== 'purchase' && matchingSubscriptions.length > 1" class="yape-field">
          <span>{{ t('Choose a subscription to renew.') }}</span>
          <select v-model="subscriptionLink" :disabled="formLocked">
            <option :value="null" disabled>{{ t('Choose a subscription to renew.') }}</option>
            <option
              v-for="link in matchingSubscriptions"
              :key="link.logical_subscription_id"
              :value="link.logical_subscription_id"
            >
              {{ renewalSubscriptionLabel(link) }}
            </option>
          </select>
        </label>
        <p v-if="renewalSummary" class="renewal-current-plan">
          <i class="pi pi-calendar" aria-hidden="true"></i>
          <span>{{ renewalSummary }}</span>
        </p>

        <Message v-if="error" severity="error" :closable="false" role="alert">
          {{ t(error) }}
        </Message>

        <template v-if="confirmed">
          <Message severity="success" :closable="false" role="status">
            {{ t('Your payment is confirmed and your access period is active.') }}
          </Message>
          <RouterLink
            :to="product === 'template' ? '/dashboard/purchases' : '/dashboard/subscription'"
            >{{
              t(product === 'template' ? 'Go to My purchases' : 'View subscription')
            }}</RouterLink
          >
        </template>

        <template v-else-if="needsReview">
          <Message severity="warn" :closable="false" role="status">
            {{ t('This payment needs manual review before access can be granted.') }}
          </Message>
          <Button :label="t('Check payment status')" :loading="busy" @click="check()" />
        </template>

        <template v-else-if="failed">
          <Message severity="error" :closable="false" role="alert">
            {{ t('The payment was not approved. You can start a new payment attempt.') }}
          </Message>
          <Button
            :label="t('Start a new payment')"
            icon="pi pi-refresh"
            @click="resetForNewAttempt"
          />
        </template>

        <template v-else-if="pending || recoveryPending">
          <Message severity="info" :closable="false" role="status">
            {{
              t(
                recoveryPending
                  ? 'The payment request may still be processing. Check its status before trying again.'
                  : 'Payment is pending confirmation from the provider.',
              )
            }}
          </Message>
          <Button :label="t('Check payment status')" :loading="busy" @click="check()" />
        </template>

        <form v-else class="yape-form" @submit.prevent="submitYape">
          <p class="yape-security-note">
            <i class="pi pi-shield" aria-hidden="true"></i>
            {{ t('yape.privacyNote') }}
          </p>
          <label class="yape-field" for="yape-phone">
            <span>{{ t('yape.phoneLabel') }}</span>
            <input
              id="yape-phone"
              :value="phoneNumber"
              type="tel"
              inputmode="numeric"
              maxlength="9"
              autocomplete="tel"
              :placeholder="t('yape.phonePlaceholder')"
              :disabled="busy"
              required
              @input="phoneNumber = normalizeYapePhone($event.target.value)"
            />
          </label>
          <label class="yape-field" for="yape-otp">
            <span>{{ t('yape.otpLabel') }}</span>
            <input
              id="yape-otp"
              :value="otp"
              type="text"
              inputmode="numeric"
              maxlength="6"
              autocomplete="one-time-code"
              :placeholder="t('yape.otpPlaceholder')"
              :disabled="busy"
              required
              @input="otp = normalizeYapeOtp($event.target.value)"
            />
            <small class="yape-hint">{{ t('yape.otpHint') }}</small>
          </label>
          <Button
            type="submit"
            :label="t('Pay with Yape')"
            icon="pi pi-mobile"
            :loading="busy"
            :disabled="busy || (action !== 'purchase' && !selectedSubscriptionLink)"
          />
        </form>

        <PurchaseLegalNotice :kind="product === 'pass' ? 'plan' : 'template'" />
      </div>
    </Dialog>
  </div>
</template>

<style scoped>
.yape-checkout {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  max-width: 100%;
}
.renewal-current-plan {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--public-muted, inherit);
  font-size: 11px;
  line-height: 1.35;
}
.renewal-current-plan i {
  flex: 0 0 auto;
  color: var(--public-accent, currentColor);
  font-size: 12px;
}
.yape-dialog-panel,
.yape-form {
  display: flex;
  flex-direction: column;
  gap: 0.9rem;
  width: 100%;
}
.yape-price {
  margin: 0;
  font-size: 1.15rem;
}
.yape-security-note {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  margin: 0;
  font-size: 0.875rem;
  color: var(--public-muted, inherit);
}
.yape-field {
  display: grid;
  gap: 0.35rem;
  width: 100%;
}
.yape-field input,
.yape-field select {
  width: 100%;
  padding: 0.65rem 0.75rem;
  border: 1px solid var(--p-form-field-border-color, #cbd5e1);
  border-radius: 8px;
  font: inherit;
  background: var(--p-form-field-background, transparent);
  color: inherit;
}
.yape-hint {
  font-size: 0.8rem;
  opacity: 0.8;
}
</style>
