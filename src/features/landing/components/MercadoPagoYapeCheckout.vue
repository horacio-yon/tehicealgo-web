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
import { cancelHostedAttempt, findTemplateAddonRecovery } from '@/shared/services/hostedCheckout.js'
import {
  checkoutServiceCloseIdempotencyKey,
  checkoutKeyClosureConfirmed,
  createCheckoutIdempotencyKey,
  formatPlanDisplayName,
  formatSubscriptionPaidUntil,
  uniquePlanSubscriptions,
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
  planCheckoutActionFallbacks,
  planCheckoutAttemptMatches,
  planCheckoutEffectiveAction,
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
  projectId: { type: Number, default: null },
  projectAddonProductKey: { type: String, default: null },
  purchaseKind: { type: String, default: 'template' },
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
const emit = defineEmits([
  'selection-locked',
  'selection-unlocked',
  'confirmed',
  'recovery-resolved',
])

const auth = useAuthStore()
const router = useRouter()
const { t, locale } = useLocale()

const dialogVisible = ref(false)
const busy = ref(false)
const quoteRetrying = ref(false)
const error = ref('')
const musicAddonQuoteError =
  'We could not confirm the current music add-on price. The displayed amount may be outdated; retry the quote before paying.'
const manualReviewBlocked = ref(false)
const recoveryConflict = ref(false)
const attempt = ref(null)
const conflictingAttempt = ref(null)
const savedRecord = ref(null)
const activeStorageKey = ref(null)
const matchingSubscriptions = computed(() =>
  uniquePlanSubscriptions(props.subscriptions, props.planKey),
)
const selectedRenewalSubscription = computed(() => matchingSubscriptions.value[0] || null)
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
const confirmedSubscriptionQuote = ref(null)

async function retryMusicAddonQuote() {
  if (quoteRetrying.value || !props.beforeStart) return
  quoteRetrying.value = true
  try {
    const refreshed = await props.beforeStart(props.price)
    if (refreshed) error.value = ''
  } catch {
    // Keep the retry action available if the quote callback cannot complete.
  } finally {
    quoteRetrying.value = false
  }
}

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
  if (props.product === 'template') {
    return attempt.value?.uuid || recoveryPending.value
      ? t('Continue with the payment')
      : t('Pay with Mercado Pago')
  }

  if (pending.value || recoveryPending.value || savedRecord.value?.uuid) {
    return t('Check Yape payment status')
  }

  if (props.product !== 'pass') return t('Pay with Yape')
  if (['renewal', 'renew'].includes(props.action)) return planRenewalLabel.value
  if (props.action === 'plan_change') {
    return t('Change to {plan}', {
      plan: formatPlanDisplayName(props.planName || props.planKey, locale.value),
    })
  }
  if (props.action === 'immediate_upgrade') {
    return t('Upgrade to {plan} now', {
      plan: formatPlanDisplayName(props.planName || props.planKey, locale.value),
    })
  }
  if (props.action === 'reactivation') {
    return t('Reactivate {plan}', {
      plan: formatPlanDisplayName(props.planName || props.planKey, locale.value),
    })
  }
  return planPurchaseLabel.value
})
const priceId = computed(() =>
  Number(
    props.price.individual_product_price_id || props.price.id || props.price.template_price_id,
  ),
)
const context = computed(
  () =>
    `${auth.user?.id}:${props.product}:${props.templateId}:${props.projectId}:${props.purchaseKind}:${props.projectAddonProductKey || ''}:${props.planKey || ''}:${priceId.value}:${props.action}:mercadopago`,
)
const storageKey = computed(() =>
  yapeStorageKey(
    auth.user?.id,
    props.product,
    props.templateId,
    props.planKey,
    priceId.value,
    props.action,
    props.purchaseKind,
    props.projectId,
    'yape',
    props.projectAddonProductKey,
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
const confirmedPlanMessage = computed(() => {
  if (props.product === 'template' && props.price.individual_product_price_id)
    return t('Your project add-on is applied.')
  const startsAt = attempt.value?.subscription_quote?.effective_starts_at
  if (props.product === 'pass' && attempt.value?.action === 'plan_change' && startsAt) {
    return t(
      'Your payment is confirmed. The plan change is scheduled for {date}; benefits start then.',
      {
        date: formatSubscriptionPaidUntil(startsAt, locale.value),
      },
    )
  }

  return t('Your payment is confirmed and your access period is active.')
})
const needsReview = computed(
  () =>
    attempt.value?.application_status === 'review_required' ||
    attempt.value?.manual_review_required === true ||
    attempt.value?.status === 'review' ||
    attempt.value?.status === 'expired',
)
const failed = computed(
  () =>
    attempt.value?.status === 'failed' && attempt.value?.can_retry === true && !needsReview.value,
)
const canCancelAttempt = computed(
  () =>
    props.product === 'template' &&
    attempt.value?.provider === 'mercadopago' &&
    attempt.value?.payment_method === 'yape' &&
    attempt.value?.can_cancel === true,
)
const pending = computed(
  () =>
    Boolean(attempt.value?.uuid) &&
    !confirmed.value &&
    !failed.value &&
    !needsReview.value &&
    (['initiating', 'pending'].includes(attempt.value?.status) ||
      (['cancelled', 'expired', 'failed'].includes(attempt.value?.status) &&
        attempt.value?.can_retry !== true)),
)
const recoveryPending = computed(
  () => savedRecord.value?.postMayHaveStarted === true && !attempt.value?.uuid,
)
const lockedForOtherCheckouts = computed(
  () =>
    dialogVisible.value ||
    busy.value ||
    needsReview.value ||
    Boolean(attempt.value?.uuid && attempt.value?.terminal_confirmed !== true) ||
    Boolean(
      attempt.value?.uuid &&
      !confirmed.value &&
      ['cancelled', 'expired', 'failed'].includes(attempt.value?.status) &&
      attempt.value?.can_retry !== true,
    ) ||
    pending.value ||
    recoveryPending.value ||
    recoveryConflict.value ||
    manualReviewBlocked.value,
)
watch(
  lockedForOtherCheckouts,
  (locked) => emit(locked ? 'selection-locked' : 'selection-unlocked'),
  { immediate: true },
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
    priceId:
      value.price_id ||
      value.individual_product_price_id ||
      value.template_price_id ||
      record.priceId,
    planKey: value.plan_key || record.planKey || props.planKey || undefined,
    action: value.action || record.action || props.action,
    purchaseKind: value.purchase_kind || record.purchaseKind || props.purchaseKind,
    projectId: value.project_id ?? record.projectId ?? props.projectId,
    templateId: value.template_id ?? record.templateId ?? props.templateId,
    projectAddonProductKey: record.projectAddonProductKey || props.projectAddonProductKey || null,
    method: 'yape',
    option: { key: 'yape', provider: 'mercadopago' },
    postMayHaveStarted: false,
  }
}

function recordMatchesCard(record) {
  if (props.product === 'template' && props.purchaseKind === 'addon') {
    const hasUncertainAttempt = Boolean(record.uuid || record.postMayHaveStarted)

    return (
      record.purchaseKind === 'addon' &&
      Number(record.projectId) === Number(props.projectId) &&
      (record.templateId == null || Number(record.templateId) === Number(props.templateId)) &&
      (props.projectAddonProductKey
        ? record.projectAddonProductKey === props.projectAddonProductKey
        : record.projectAddonProductKey == null) &&
      (!record.option?.provider || record.option.provider === 'mercadopago') &&
      (hasUncertainAttempt || Number(record.priceId) === priceId.value) &&
      (hasUncertainAttempt ||
        JSON.stringify(record.selectedAddonProductIds || []) ===
          JSON.stringify(props.price.selected_addon_product_ids || []))
    )
  }
  if (props.product === 'template') {
    return (
      (record.purchaseKind == null || record.purchaseKind === 'template') &&
      (!record.option?.provider || record.option.provider === 'mercadopago') &&
      (record.method == null || record.method === 'yape') &&
      Number(record.priceId) === priceId.value &&
      JSON.stringify(record.selectedAddonProductIds || []) ===
        JSON.stringify(props.price.selected_addon_product_ids || [])
    )
  }
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutRecordMatches(record, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: planCheckoutEffectiveAction(record, props.action),
      provider: 'mercadopago',
      paymentMethod: 'yape',
    })
  )
}

function attemptMatchesCard(value) {
  if (props.product === 'template' && props.purchaseKind === 'addon') {
    return (
      value?.purchase_kind === 'addon' &&
      Number(value.project_id) === Number(props.projectId) &&
      Number(value.template_id) === Number(props.templateId) &&
      value.provider === 'mercadopago' &&
      (props.price.individual_product_price_id
        ? Number(value.individual_product_price_id) === priceId.value ||
          savedRecord.value?.projectAddonProductKey === props.projectAddonProductKey
        : JSON.stringify(value.selected_addon_product_ids || []) ===
          JSON.stringify(props.price.selected_addon_product_ids || []))
    )
  }
  if (props.product === 'template') {
    return (
      Number(value?.template_id) === Number(props.templateId) &&
      (value.purchase_kind || 'template') === 'template' &&
      value.provider === 'mercadopago' &&
      value.payment_method === 'yape' &&
      Number(value.template_price_id) === priceId.value &&
      JSON.stringify(value.selected_addon_product_ids || []) ===
        JSON.stringify(props.price.selected_addon_product_ids || [])
    )
  }
  const effectiveAction = planCheckoutEffectiveAction(savedRecord.value || value, props.action)
  if (
    effectiveAction === 'plan_change' &&
    props.action === 'immediate_upgrade' &&
    value?.subscription_quote?.quote_id !==
      (savedRecord.value?.quoteId || savedRecord.value?.subscription_quote?.quote_id)
  ) {
    return false
  }
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutAttemptMatches(value, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: effectiveAction,
      provider: 'mercadopago',
      paymentMethod: 'yape',
    })
  )
}

function effectivePlanStorageKey(action) {
  return yapeStorageKey(
    auth.user?.id,
    props.product,
    props.templateId,
    props.planKey,
    priceId.value,
    action,
    props.purchaseKind,
    props.projectId,
    'yape',
  )
}

function moveToEffectivePlanStorageKey(record, currentKey) {
  if (props.product !== 'pass' || !props.planKey || record.action === props.action)
    return currentKey
  if (planCheckoutEffectiveAction(record, props.action) !== record.action) {
    recoveryConflict.value = true
    return null
  }

  const effectiveKey = effectivePlanStorageKey(record.action)
  if (effectiveKey === currentKey) return currentKey

  let existing
  try {
    existing = JSON.parse(sessionStorage.getItem(effectiveKey) || 'null')
  } catch {
    recoveryConflict.value = true
    return null
  }
  if (
    existing &&
    existing.key !== record.key &&
    (existing.uuid || existing.postMayHaveStarted === true)
  ) {
    recoveryConflict.value = true
    conflictingAttempt.value = existing.uuid ? existing : null
    savedRecord.value = existing
    activeStorageKey.value = effectiveKey
    return null
  }

  try {
    const previous = JSON.parse(sessionStorage.getItem(currentKey) || 'null')
    if (previous && !previous.uuid && previous.postMayHaveStarted !== true)
      sessionStorage.removeItem(currentKey)
  } catch {
    recoveryConflict.value = true
    return null
  }

  activeStorageKey.value = effectiveKey
  return effectiveKey
}

function clearResolvedRecovery(value, keyName) {
  const resolved =
    isConfirmedYapeAttempt(props.product, value) ||
    (['cancelled', 'expired', 'failed'].includes(value?.status) &&
      value?.terminal_confirmed === true &&
      value?.can_retry === true)
  if (!resolved || value?.requires_reconciliation === true) return false

  if (keyName) sessionStorage.removeItem(keyName)
  savedRecord.value = null
  if (!isConfirmedYapeAttempt(props.product, value)) attempt.value = null
  conflictingAttempt.value = null
  activeStorageKey.value = null
  recoveryConflict.value = false
  clearPoll()
  pollCount = 0
  if (props.product === 'pass' || props.product === 'template') emit('recovery-resolved', value)
  return true
}

function markRecoveryConflict(value, record, keyName) {
  recoveryConflict.value = true
  attempt.value = null
  conflictingAttempt.value = value?.uuid ? value : record?.uuid ? { uuid: record.uuid } : null
  if (record) savedRecord.value = record
  activeStorageKey.value = keyName
  clearResolvedRecovery(value, keyName)
  clearPoll()
  return false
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
    return markRecoveryConflict(value, record, keyName)
  }
  recoveryConflict.value = false
  conflictingAttempt.value = null
  attempt.value = value
  const updated = recoveredRecord(record, value)
  sessionStorage.setItem(keyName, JSON.stringify(updated))
  savedRecord.value = updated

  if (isConfirmedYapeAttempt(props.product, value)) {
    clearPoll()
    clearConfirmedYapeAttempt(auth.user.id, props.product, value, sessionStorage, keyName)
    if (props.product === 'template') emit('confirmed', value)
    return true
  }

  if (
    value.status === 'failed' ||
    value.status === 'expired' ||
    value.status === 'cancelled' ||
    value.manual_review_required ||
    value.status === 'review' ||
    value.application_status === 'review_required'
  ) {
    clearPoll()
    if (
      ['failed', 'expired', 'cancelled'].includes(value.status) &&
      value.terminal_confirmed === true &&
      value.can_retry === true
    )
      clearResolvedRecovery(value, keyName)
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
  const uuid = attempt.value?.uuid || conflictingAttempt.value?.uuid
  if (busy.value) return
  if (!uuid && !record?.postMayHaveStarted) return
  if (!isAutomatic) {
    pollCount = 0
    error.value = ''
  }
  busy.value = true
  try {
    if (!uuid) {
      const result = await yapeAttemptByIdempotencyKey(
        props.product,
        props.templateId,
        record.key,
        { purchaseKind: props.purchaseKind, projectId: props.projectId },
      )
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
        if (recoveryConflict.value) {
          sessionStorage.removeItem(keyName)
          savedRecord.value = null
          conflictingAttempt.value = null
          recoveryConflict.value = false
          emit('recovery-resolved', null)
          return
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
      if (attempt.value?.uuid) {
        attempt.value = { ...attempt.value, can_cancel: false, reconciliation_pending: true }
        schedulePoll(current, originalContext)
      }
    }
  } finally {
    if (!disposed && generation === current && originalContext === context.value) {
      busy.value = false
    }
  }
}

async function cancelAttempt() {
  if (!canCancelAttempt.value || busy.value || !attempt.value?.uuid) return
  if (!window.confirm(t('Cancel this payment attempt?'))) return

  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  const record = savedRecord.value
  busy.value = true
  error.value = ''
  try {
    const value = await cancelHostedAttempt('template', attempt.value.uuid)
    if (disposed || generation !== current || originalContext !== context.value) return
    if (
      ['cancelled', 'failed', 'expired'].includes(value.status) &&
      value.terminal_confirmed === true &&
      value.can_retry === true
    ) {
      clearPoll()
      sessionStorage.removeItem(keyName)
      attempt.value = null
      savedRecord.value = null
      conflictingAttempt.value = null
      activeStorageKey.value = null
      recoveryConflict.value = false
      pollCount = 0
      emit('recovery-resolved', value)
      return
    }
    applyAttempt(
      value,
      record || { priceId: priceId.value, key: value.idempotency_key },
      keyName,
      current,
      originalContext,
    )
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value) {
      error.value = failure.message
      if (attempt.value?.uuid) {
        attempt.value = { ...attempt.value, can_cancel: false, reconciliation_pending: true }
        schedulePoll(current, originalContext)
      }
    }
  } finally {
    if (!disposed && generation === current && originalContext === context.value) {
      busy.value = false
    }
  }
}

async function openYapeModal() {
  if (manualReviewBlocked.value || recoveryConflict.value) return
  if (!auth.user) {
    return router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
  }
  if (!option.value) return
  if (attempt.value?.uuid || savedRecord.value?.postMayHaveStarted) {
    if (!busy.value) void check()
    return
  }
  if (!props.allowed) return
  emit('selection-locked')
  error.value = ''
  if (props.product === 'pass' && props.beforeStart) {
    busy.value = true
    try {
      confirmedSubscriptionQuote.value = await props.beforeStart(props.price, 'yape')
    } catch (failure) {
      error.value = failure.message
      emit('selection-unlocked')
      return
    } finally {
      busy.value = false
    }
    if (!confirmedSubscriptionQuote.value) {
      emit('selection-unlocked')
      return
    }
  }
  dialogVisible.value = true
}

function handleDialogHide() {
  clearSecrets()
  confirmedSubscriptionQuote.value = null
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
  const current = generation
  const originalContext = context.value
  let keyName = activeStorageKey.value || storageKey.value
  error.value = ''
  busy.value = true

  try {
    let activeOffer = confirmedSubscriptionQuote.value || props.price
    if (props.product === 'template' && props.beforeStart) {
      const refreshed = await props.beforeStart(props.price)
      if (!refreshed) {
        if (
          props.purchaseKind === 'addon' &&
          !disposed &&
          generation === current &&
          originalContext === context.value
        ) {
          error.value = musicAddonQuoteError
        }
        return
      }
      if (disposed || generation !== current || originalContext !== context.value) {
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
      saved.priceId ===
        Number(
          activeOffer.individual_product_price_id ||
            activeOffer.id ||
            activeOffer.template_price_id,
        ) &&
      saved.offerVersion === activeOffer.offer_version &&
      planCheckoutEffectiveAction(saved, props.action) === saved.action &&
      saved.action ===
        planCheckoutEffectiveAction(
          {
            action: activeOffer.subscription_quote?.operation,
            quoteId: activeOffer.subscription_quote?.quote_id,
          },
          props.action,
        ) &&
      saved.quoteId === (activeOffer.subscription_quote?.quote_id || null) &&
      JSON.stringify(saved.selectedAddonProductIds || []) ===
        JSON.stringify(activeOffer.selected_addon_product_ids || []) &&
      saved.purchaseKind === props.purchaseKind &&
      Number(saved.projectId) === Number(props.projectId)

    const record = sameQuote
      ? saved
      : {
          priceId: Number(
            activeOffer.individual_product_price_id ||
              activeOffer.id ||
              activeOffer.template_price_id,
          ),
          templateId: props.templateId,
          planKey: props.planKey || undefined,
          offerVersion: activeOffer.offer_version,
          method: 'yape',
          option: { key: 'yape', provider: 'mercadopago' },
          key: createCheckoutIdempotencyKey(),
          action: planCheckoutEffectiveAction(
            {
              action: activeOffer.subscription_quote?.operation,
              quoteId: activeOffer.subscription_quote?.quote_id,
            },
            props.action,
          ),
          quoteId: activeOffer.subscription_quote?.quote_id || null,
          consentToDeferredChange: activeOffer.consent_to_deferred_change === true,
          consentToImmediateUpgrade: activeOffer.consent_to_immediate_upgrade === true,
          selectedAddonProductIds: activeOffer.selected_addon_product_ids || [],
          purchaseKind: props.purchaseKind,
          projectId: props.projectId,
          projectAddonProductKey: props.projectAddonProductKey,
        }

    const sending = { ...record, postMayHaveStarted: true }
    const effectiveKeyName = moveToEffectivePlanStorageKey(sending, keyName)
    if (!effectiveKeyName) return
    keyName = effectiveKeyName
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
      quoteId: record.quoteId,
      consentToDeferredChange: record.consentToDeferredChange,
      consentToImmediateUpgrade: record.consentToImmediateUpgrade,
      purchaseKind: props.purchaseKind,
      projectId: props.projectId,
      individualProductPriceId: props.price.individual_product_price_id || null,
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
      const refreshedOffer = props.onOfferConflict ? await props.onOfferConflict() : null
      error.value =
        props.purchaseKind === 'addon' && !refreshedOffer
          ? musicAddonQuoteError
          : props.product === 'template'
            ? 'gift.detail.offerChanged'
            : 'pricing.planOfferChanged'
      return
    }
    if (savedRecord.value?.postMayHaveStarted && !attempt.value?.uuid) {
      try {
        const recovered = await yapeAttemptByIdempotencyKey(
          props.product,
          props.templateId,
          savedRecord.value.key,
          { purchaseKind: props.purchaseKind, projectId: props.projectId },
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
    conflictingAttempt.value = null
    busy.value = false
    dialogVisible.value = false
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
          scopePrefixes: props.planKey
            ? [`manage-template.hosted.${auth.user?.id}.pass.${props.planKey.toLowerCase()}.`]
            : [],
          planKey: props.planKey,
          planPriceIds: props.planPriceIds,
          priceId: priceId.value,
          action: props.action,
          provider: 'mercadopago',
          paymentMethod: 'yape',
          acceptedActions: planCheckoutActionFallbacks(props.action),
        })
        if (recovery.blocked) {
          keyName = recovery.storageKey || recovery.conflictKey || storageKey.value
          saved = recovery.record
          activeStorageKey.value = keyName
          markRecoveryConflict(null, saved, keyName)
          if (saved?.uuid || saved?.postMayHaveStarted) void check()
          return
        }
        keyName = recovery.storageKey || storageKey.value
        saved = recovery.record
      } else {
        if (props.product === 'template' && props.purchaseKind === 'addon') {
          const recovery = findTemplateAddonRecovery({
            storage: sessionStorage,
            namespace: 'yape',
            userId: auth.user.id,
            templateId: props.templateId,
            projectId: props.projectId,
            currentKey: keyName,
            provider: 'mercadopago',
            priceId: priceId.value,
            selectedAddonProductIds: props.price.selected_addon_product_ids || [],
            projectAddonProductKey: props.projectAddonProductKey,
          })
          if (recovery) {
            keyName = recovery.key
            saved = recovery.record
          }
        } else {
          saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
        }
      }
      activeStorageKey.value = keyName
      if (saved && !recordMatchesCard(saved)) {
        if (!saved.uuid && saved.postMayHaveStarted !== true) {
          sessionStorage.removeItem(keyName)
          saved = null
        } else {
          markRecoveryConflict(null, saved, keyName)
          void check()
          return
        }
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
    <Button
      v-if="recoveryConflict && (conflictingAttempt?.uuid || savedRecord?.postMayHaveStarted)"
      :label="t('Check payment status')"
      :loading="busy"
      :disabled="busy"
      text
      @click="check()"
    />
    <Message v-if="confirmed" severity="success" :closable="false">
      {{
        purchaseKind === 'addon' && !props.price.individual_product_price_id
          ? t('Your custom music add-on is active.')
          : confirmedPlanMessage
      }}
    </Message>
    <RouterLink
      v-if="confirmed"
      :to="
        purchaseKind === 'addon'
          ? `/editor/projects/${projectId}`
          : product === 'template'
            ? '/dashboard/purchases'
            : '/dashboard/subscription'
      "
      >{{
        t(
          purchaseKind === 'addon'
            ? 'Return to the editor'
            : product === 'template'
              ? 'Go to My purchases'
              : 'View subscription',
        )
      }}</RouterLink
    >
    <Message
      v-if="props.product === 'template' && attempt?.uuid && (pending || needsReview)"
      :severity="attempt.reconciliation_pending === true ? 'warn' : 'info'"
      :closable="false"
      role="status"
    >
      <strong v-if="attempt.status === 'pending' && attempt.reconciliation_pending !== true">
        {{ t('Payment pending') }}
      </strong>
      <template v-else>
        {{
          t(
            attempt.manual_review_required || attempt.status === 'review'
              ? 'This payment needs manual review before access can be granted.'
              : attempt.reconciliation_pending === true
                ? 'Payment status is being verified.'
                : 'Payment is processing.',
          )
        }}
      </template>
    </Message>
    <template v-if="!confirmed && !recoveryConflict && (allowed || pending || recoveryPending)">
      <Button
        :label="checkoutButtonLabel"
        icon="pi pi-mobile"
        severity="secondary"
        outlined
        :loading="busy"
        :disabled="busy || (!allowed && !pending && !recoveryPending)"
        @click="openYapeModal"
      />
    </template>
    <Button
      v-if="canCancelAttempt"
      :label="t('Cancel payment attempt')"
      severity="secondary"
      text
      :loading="busy"
      :disabled="busy"
      class="yape-cancel-button"
      @click="cancelAttempt"
    />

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

        <p v-if="renewalSummary" class="renewal-current-plan">
          <i class="pi pi-calendar" aria-hidden="true"></i>
          <span>{{ renewalSummary }}</span>
        </p>

        <Message v-if="error" severity="error" :closable="false" role="alert">
          {{ t(error) }}
        </Message>
        <Button
          v-if="error === musicAddonQuoteError && purchaseKind === 'addon'"
          :label="t('Retry quote')"
          :loading="quoteRetrying"
          :disabled="quoteRetrying"
          data-testid="music-addon-retry-quote"
          text
          @click="retryMusicAddonQuote"
        />

        <template v-if="confirmed">
          <Message severity="success" :closable="false" role="status">
            {{ confirmedPlanMessage }}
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
            {{
              t(
                attempt?.application_status === 'review_required'
                  ? 'payment.applicationReviewConfirmed'
                  : 'This payment needs manual review before access can be granted.',
              )
            }}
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
            :disabled="busy || !allowed"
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
.yape-cancel-button {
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
