<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import HostedCheckout from '../components/HostedCheckout.vue'
import MercadoPagoYapeCheckout from '../components/MercadoPagoYapeCheckout.vue'
import PurchaseLegalNotice from '../components/PurchaseLegalNotice.vue'
import PricingDecorations from '../components/PricingDecorations.vue'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'
import { hostedOption } from '@/shared/services/hostedCheckout.js'
import { yapeOption } from '@/shared/services/yapeCheckout.js'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { useRoute, useRouter } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { localizedPublicPath } from '@/core/publicSeo.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import {
  allowedCheckoutReturnPath,
  checkoutActionForPlan,
  checkoutKeyClosureConfirmed,
  checkoutPurchaseForAttempt,
  checkoutServiceCloseIdempotencyKey,
  checkoutServiceAttempt,
  checkoutServiceAttemptByIdempotencyKey,
  checkoutServiceStart,
  checkoutServiceCreateSubscriptionQuote,
  subscriptionQuoteAttemptPayload,
  checkoutSubscriptionOptions,
  clearCheckoutAttempt,
  confirmedCheckoutAttempt,
  formatPlanDisplayName,
  formatSubscriptionPaidUntil,
  isCardCheckoutAvailable,
  planPaymentAttemptMatchesSelection,
  readCheckoutAttempt,
  resolveCheckoutIdempotencyKey,
  saveCheckoutAttempt,
  saveCheckoutConfirmation,
  terminalCheckoutAttempt,
  uniquePlanSubscriptions,
  consumeCheckoutConfirmation,
} from '@/shared/services/checkout.js'
import { openCulqiCardCheckout } from '../services/culqiCheckout.js'
import {
  planBenefitItems,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceState,
  planPriceValue,
  planPricingState,
} from '../services/planPricing.js'

const props = defineProps({
  loadPlanAvailability: { type: Function, required: true },
  christmasActive: Boolean,
})
const { t, locale } = useLocale()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const plans = ref([])
const commercial = useCommercialCurrencyStore()
const pricesFor = (plan) =>
  (plan.prices || []).filter((price) => price.currency === commercial.currency)
const alternativeFor = (plan) => commercialPrice(plan.prices, commercial.currency).alternate
const planOfferChanged = ref(false)
const available = ref(null)
const loading = ref(true)
const error = ref(false)
const selectedPurchase = ref(null)
const subscriptionOptions = ref({ subscriptions: [] })
const subscriptionOptionsState = ref('idle')
const subscriptions = computed(() => subscriptionOptions.value.subscriptions)
const selectedPurchaseHasSubscriptionConflict = computed(() =>
  hasSubscriptionConflict(selectedPurchase.value?.plan?.key),
)
const selectedPurchaseSubscriptions = computed(() =>
  ['renew', 'renewal'].includes(selectedPurchase.value?.action)
    ? uniquePlanSubscriptions(subscriptions.value, selectedPurchase.value?.plan?.key)
    : [],
)
const selectedPurchaseSubscription = computed(() => selectedPurchaseSubscriptions.value[0] || null)
const selectedPurchaseRenewalSummary = computed(() =>
  selectedPurchaseSubscription.value
    ? renewalSubscriptionLabel(selectedPurchaseSubscription.value)
    : '',
)
const manualRenewalAvailable = computed(() => {
  const paidPlans = plans.value.filter((plan) => plan.type === 'subscription')
  return (
    paidPlans.length > 0 &&
    paidPlans.every(
      (plan) =>
        Array.isArray(plan.prices) &&
        plan.prices.length > 0 &&
        plan.prices.every((price) => price.billing_mode === 'prepaid_pass'),
    )
  )
})
const checkoutVisible = ref(false)
const checkoutOpen = ref(false)
const checkoutBusy = ref(false)
const checkoutState = ref('idle')
const checkoutMessage = ref('')
const checkoutAttempt = ref(null)
const quoteDialogVisible = ref(false)
const pendingSubscriptionQuote = ref(null)
const quoteConsent = ref(false)
let quoteDialogResolver = null
const checkoutRecoveryConflict = ref(false)
const requestedRecoverySelection = ref(null)
const planCheckoutLocks = ref(new Set())
const returnConfirmation = ref(null)
const state = computed(() =>
  planPricingState({
    loading: loading.value,
    error: error.value,
    available: available.value,
    plans: plans.value,
  }),
)
let requestId = 0
let mounted = false
let checkoutInstance = null
let cardFormSession = null
let activeIdempotencyKey = null
let checkoutRequestMayHaveReachedLaravel = false
let pollTimer = null
let pollCount = 0
const culqiPublicKey = import.meta.env?.VITE_CULQI_PUBLIC_KEY || ''

const quoteAmount = computed(() => {
  const quote = pendingSubscriptionQuote.value?.terms
  return quote
    ? formatPrice(
        { amount_minor: quote.total_minor, currency: quote.currency },
        locale.value === 'es' ? 'es-PE' : 'en-US',
      )
    : ''
})
const quoteFullPrice = computed(() => {
  const quote = pendingSubscriptionQuote.value?.terms
  return quote
    ? formatPrice(
        { amount_minor: quote.amount_minor, currency: quote.currency },
        locale.value === 'es' ? 'es-PE' : 'en-US',
      )
    : ''
})
const quoteCredit = computed(() => {
  const quote = pendingSubscriptionQuote.value?.terms
  return quote
    ? formatPrice(
        { amount_minor: quote.credit_minor, currency: quote.currency },
        locale.value === 'es' ? 'es-PE' : 'en-US',
      )
    : ''
})
const selectedCheckoutPrice = computed(() => {
  const selection = selectedPurchase.value
  const total = selection?.subscription_quote?.total_minor
  return Number.isSafeInteger(Number(total))
    ? { ...selection.price, amount_minor: Number(total) }
    : selection?.price
})

function resolveQuoteDialog(accepted) {
  const pending = pendingSubscriptionQuote.value
  const resolve = quoteDialogResolver
  quoteDialogResolver = null
  quoteDialogVisible.value = false
  pendingSubscriptionQuote.value = null
  const consent = quoteConsent.value
  quoteConsent.value = false
  if (!resolve) return
  resolve(
    accepted && pending
      ? {
          ...pending.price,
          action: pending.terms.operation,
          subscription_quote: pending.terms,
          consent_to_deferred_change:
            consent && pending.terms.requires_deferred_change_consent === true,
          consent_to_immediate_upgrade:
            consent && pending.terms.requires_immediate_upgrade_consent === true,
        }
      : null,
  )
}

async function requestSubscriptionQuote(price, paymentMethod, plan = null) {
  const selectedPlan =
    plan ||
    plans.value.find((entry) =>
      (entry.prices || []).some((candidate) => Number(candidate.id) === Number(price?.id)),
    )
  if (!auth.user || !selectedPlan) throw new Error('pricing.subscriptionQuoteUnavailable')
  if (quoteDialogResolver) resolveQuoteDialog(false)

  const selectedAction = checkoutActionForPlan(selectedPlan.key, subscriptionOptions.value)
  const action =
    selectedAction === 'purchase'
      ? 'activation'
      : selectedAction === 'renew'
        ? 'renewal'
        : selectedAction || null
  if (!action) throw new Error('pricing.subscriptionQuoteUnavailable')

  let response
  try {
    response = await checkoutServiceCreateSubscriptionQuote({
      priceId: Number(price.id),
      paymentMethod,
      action,
      offerVersion: price.offer_version,
    })
  } catch (failure) {
    if (failure.status === 409) {
      await loadSubscriptionOptions()
      await load()
      throw new Error('pricing.subscriptionQuoteChanged', { cause: failure })
    }
    throw new Error(failure.data?.code || 'pricing.subscriptionQuoteUnavailable', {
      cause: failure,
    })
  }

  if (!response?.data?.quote_id) throw new Error('pricing.subscriptionQuoteUnavailable')
  pendingSubscriptionQuote.value = { price, plan: selectedPlan, terms: response.data }
  quoteConsent.value = false
  quoteDialogVisible.value = true

  return new Promise((resolve) => {
    quoteDialogResolver = resolve
  })
}

function confirmSubscriptionQuote() {
  if (
    (pendingSubscriptionQuote.value?.terms?.requires_deferred_change_consent ||
      pendingSubscriptionQuote.value?.terms?.requires_immediate_upgrade_consent) &&
    !quoteConsent.value
  ) {
    return
  }
  resolveQuoteDialog(true)
}

function priceState(plan) {
  return planPriceState(plan)
}

function displayPrice(price) {
  return t(planPriceValue(price, locale.value))
}

function displayPeriod(price) {
  return planPeriodLabel(price, locale.value, t)
}

function billingMode(mode) {
  return planBillingModeLabel(mode === 'prepaid_pass' ? 'one_time' : mode, t)
}

function benefitItems(plan) {
  return planBenefitItems(plan, locale.value, t)
}

function freePlanPrice() {
  return t(planPriceValue({ amount_minor: 0, currency: commercial.currency }, locale.value))
}

function goToCatalog() {
  router.push(
    route.meta.localizedSeo ? localizedPublicPath(route.meta.locale, 'catalog') : '/catalog',
  )
}

function pricingRoutePath() {
  return route.meta.localizedSeo ? localizedPublicPath(route.meta.locale, 'pricing') : '/pricing'
}

function purchaseLabel(plan) {
  return t('Get {plan}', { plan: planDisplayName(plan) })
}

function renewalButtonLabel(plan) {
  return t('Renew {plan}', { plan: planDisplayName(plan) })
}

function planDisplayName(plan) {
  return plan?.key === 'free'
    ? t('plan.guest')
    : formatPlanDisplayName(plan?.name || plan?.key, locale.value)
}

function renewalSubscriptionLabel(subscription) {
  const date = formatSubscriptionPaidUntil(subscription?.paid_until, locale.value)
  return date
    ? `${t('Your current plan')} · ${t('Expires {date}', { date })}`
    : t('Your current plan')
}

function renewalCardSummary(plan) {
  if (!['renew', 'renewal'].includes(pricingAction(plan))) return ''

  const matches = uniquePlanSubscriptions(subscriptions.value, plan.key)
  if (!matches.length) return ''

  return matches.length === 1 ? renewalSubscriptionLabel(matches[0]) : t('Your current plan')
}

function pricingAction(plan) {
  if (!auth.user && subscriptionOptionsState.value === 'anonymous') {
    return checkoutActionForPlan(plan.key, { subscriptions: [] })
  }
  if (subscriptionOptionsState.value !== 'ready') return null

  return checkoutActionForPlan(plan.key, subscriptionOptions.value)
}

function pricingActionLabel(plan) {
  const action = pricingAction(plan)
  if (action === 'renewal' || action === 'renew') return renewalButtonLabel(plan)
  if (action === 'plan_change') return t('Change to {plan}', { plan: planDisplayName(plan) })
  if (action === 'immediate_upgrade')
    return t('Upgrade to {plan} now', { plan: planDisplayName(plan) })
  if (action === 'reactivation') return t('Reactivate {plan}', { plan: planDisplayName(plan) })
  return purchaseLabel(plan)
}

function subscriptionOptionsBlockedMessage() {
  const reason = subscriptionOptions.value.blocked_reason
  return ['checkout_disabled', 'subscription_checkout_disabled'].includes(reason)
    ? t('subscription_checkout_disabled')
    : t('pricing.subscriptionBlocked')
}

function hasSubscriptionConflict(planKey) {
  return Boolean(planKey) && subscriptionOptions.value.has_conflict === true
}

function setPlanCheckoutLock(key, locked) {
  const locks = new Set(planCheckoutLocks.value)
  if (locked) locks.add(key)
  else locks.delete(key)
  planCheckoutLocks.value = locks
}

function isPlanCheckoutLocked(exceptKey = null) {
  if (
    checkoutBusy.value ||
    checkoutOpen.value ||
    checkoutRequestMayHaveReachedLaravel ||
    checkoutRecoveryConflict.value ||
    checkoutState.value === 'pending'
  )
    return true

  return [...planCheckoutLocks.value].some((key) => key !== exceptKey)
}

const planDescriptionKeys = {
  free: 'pricing.planDescriptions.free',
  plus: 'pricing.planDescriptions.plus',
  pro: 'pricing.planDescriptions.pro',
  ultra: 'pricing.planDescriptions.ultra',
}

function planDescription(plan) {
  const key = planDescriptionKeys[plan.key]
  return key ? t(key) : plan.description || plan.tagline || ''
}

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = false
  available.value = null
  try {
    const availability = await props.loadPlanAvailability()
    if (current !== requestId) return
    available.value = availability?.available === true
    if (!available.value) {
      plans.value = []
      return
    }

    const planResult = await catalogService.plans(locale.value)
    if (current === requestId) {
      plans.value = Array.isArray(planResult.data) ? planResult.data : []
    }
  } catch {
    if (current === requestId) {
      plans.value = []
      error.value = true
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

function allPrices() {
  return plans.value.flatMap((plan) => (plan.prices || []).map((price) => ({ plan, price })))
}

async function refreshAfterOfferConflict() {
  planOfferChanged.value = true
  await load()
}

function directPricingConfirmation(attempt, plan) {
  checkoutState.value = 'succeeded'
  const effectiveStart = attempt.subscription_quote?.effective_starts_at
  checkoutMessage.value =
    attempt.action === 'plan_change' && effectiveStart
      ? t(
          'Your payment is confirmed. The plan change is scheduled for {date}; benefits start then.',
          {
            date: formatSubscriptionPaidUntil(effectiveStart, locale.value),
          },
        )
      : t('Your payment is confirmed and your access period is active.')
  checkoutVisible.value = true
  clearCheckoutAttempt(auth.user?.id)
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
  checkoutAttempt.value = null
  checkoutRecoveryConflict.value = false
  requestedRecoverySelection.value = null
  void loadSubscriptionOptions()
  const returnTo = allowedCheckoutReturnPath(route.query.return_to)
  if (returnTo) {
    saveCheckoutConfirmation({
      attemptUuid: attempt.uuid,
      planName: plan?.name || attempt.plan_key || '',
      returnTo,
      scheduledChange: attempt.action === 'plan_change',
      effectiveStartsAt: attempt.subscription_quote?.effective_starts_at || null,
    })
    checkoutVisible.value = false
    router.replace(returnTo)
  }
}

function failedPayment(attempt) {
  checkoutState.value = 'failed'
  checkoutMessage.value = t('The payment was not approved. You can start a new payment attempt.')
  checkoutAttempt.value = attempt
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
  clearCheckoutAttempt(auth.user?.id)
}

function clearResolvedConflictingAttempt(attempt) {
  if (!terminalCheckoutAttempt(attempt)) return false

  clearCheckoutAttempt(auth.user?.id)
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
  checkoutAttempt.value = null
  checkoutRecoveryConflict.value = false
  requestedRecoverySelection.value = null
  if (attempt.status === 'succeeded') {
    const resolvedPurchase = checkoutPurchaseForAttempt(allPrices(), attempt)
    directPricingConfirmation(attempt, resolvedPurchase?.plan || null)
  } else {
    selectedPurchase.value = null
    checkoutVisible.value = false
    checkoutState.value = 'idle'
    checkoutMessage.value = ''
    void loadSubscriptionOptions()
  }

  return true
}

function scheduleAttemptCheck() {
  clearTimeout(pollTimer)
  if (pollCount >= 8) return
  pollTimer = setTimeout(async () => {
    pollCount++
    await checkAttempt(true)
  }, 3000)
}

function applyAttempt(attempt, plan) {
  let saved = auth.user?.id ? readCheckoutAttempt(auth.user.id) : null
  const expectedKey =
    saved?.idempotency_key ?? checkoutAttempt.value?.idempotency_key ?? activeIdempotencyKey
  if (
    requestedRecoverySelection.value &&
    planPaymentAttemptMatchesSelection(attempt, requestedRecoverySelection.value) &&
    (!expectedKey || attempt.idempotency_key === expectedKey)
  ) {
    selectedPurchase.value = requestedRecoverySelection.value
    saved = {
      ...saved,
      price_id: Number(requestedRecoverySelection.value.price.id),
      plan_key: requestedRecoverySelection.value.plan.key,
      action: requestedRecoverySelection.value.action,
      provider: 'culqi',
      payment_method: 'card',
      idempotency_key: expectedKey,
      attempt_uuid: attempt.uuid,
    }
    if (auth.user?.id) saveCheckoutAttempt(auth.user.id, saved)
    requestedRecoverySelection.value = null
    checkoutRecoveryConflict.value = false
  }
  const expectedSelection = selectedPurchase.value
    ? {
        ...selectedPurchase.value,
        plan: {
          ...selectedPurchase.value.plan,
          key: saved?.plan_key || selectedPurchase.value.plan.key,
        },
        price: {
          ...selectedPurchase.value.price,
          id: saved?.price_id ?? selectedPurchase.value.price.id,
        },
        action: saved?.action || selectedPurchase.value.action || 'purchase',
      }
    : null
  const identityMatches =
    planPaymentAttemptMatchesSelection(attempt, expectedSelection) &&
    (!saved?.provider || attempt.provider === saved.provider) &&
    (!saved?.payment_method || attempt.payment_method === saved.payment_method) &&
    (attempt.idempotency_key === undefined ||
      !expectedKey ||
      attempt.idempotency_key === expectedKey)

  if (!identityMatches || checkoutRecoveryConflict.value) {
    checkoutAttempt.value = attempt
    checkoutState.value = 'lookup_error'
    checkoutMessage.value = t('pricing.paymentRecoveryMismatch')
    checkoutRecoveryConflict.value = true
    if (clearResolvedConflictingAttempt(attempt)) return
    scheduleAttemptCheck()
    return
  }

  checkoutAttempt.value = attempt
  if (attempt.status === 'succeeded' && attempt.application_status === 'review_required') {
    checkoutState.value = 'pending'
    clearTimeout(pollTimer)
    checkoutMessage.value = t('payment.applicationReviewConfirmed')
    return
  }
  if (attempt.manual_review_required === true || attempt.status === 'review') {
    checkoutState.value = 'pending'
    clearTimeout(pollTimer)
    checkoutMessage.value = t(
      "We couldn't confirm the result. Please don't pay again while we review it.",
    )
    return
  }
  if (confirmedCheckoutAttempt(attempt)) {
    directPricingConfirmation(attempt, plan)
    return
  }
  if (terminalCheckoutAttempt(attempt) && attempt.status === 'failed') {
    failedPayment(attempt)
    return
  }

  checkoutState.value = 'pending'

  checkoutMessage.value = attempt.requires_reconciliation
    ? t(
        'Laravel is verifying the payment with Culqi. This page will update when the result is confirmed.',
      )
    : t('Payment is processing. This page will update when Laravel confirms the result.')
  checkoutAttempt.value = attempt
  if (auth.user?.id && Number.isSafeInteger(Number(attempt.price_id)) && attempt.idempotency_key) {
    const record = saved || {
      price_id: Number(attempt.price_id),
      payment_method: 'card',
      plan_key: attempt.plan_key,
      action: attempt.action || 'purchase',
      provider: attempt.provider,
      idempotency_key: attempt.idempotency_key,
    }
    saveCheckoutAttempt(auth.user.id, { ...record, attempt_uuid: attempt.uuid })
  }
  scheduleAttemptCheck()
}

async function checkAttempt(isAutomatic = false) {
  const uuid = checkoutAttempt.value?.uuid || checkoutAttempt.value?.attempt_uuid
  const plan = selectedPurchase.value?.plan
  if (!uuid || checkoutBusy.value) return

  checkoutBusy.value = true
  if (!isAutomatic) {
    pollCount = 0
    checkoutState.value = 'checking'
  }
  try {
    const attempt = await checkoutServiceAttempt(uuid)
    applyAttempt(attempt, plan)
  } catch (failure) {
    checkoutState.value = 'lookup_error'
    checkoutMessage.value = t(failure.message)
  } finally {
    checkoutBusy.value = false
  }
}

async function checkAttemptByIdempotencyKey() {
  const userId = auth.user?.id
  const saved = userId ? readCheckoutAttempt(userId) : null
  const idempotencyKey = saved?.idempotency_key || activeIdempotencyKey
  if (!userId || !idempotencyKey || checkoutBusy.value) return

  checkoutBusy.value = true
  checkoutState.value = 'checking'
  checkoutMessage.value = ''
  try {
    let result = await checkoutServiceAttemptByIdempotencyKey(idempotencyKey)
    if (result?.found === false && result.attempt === null) {
      const closure = await checkoutServiceCloseIdempotencyKey(idempotencyKey)
      if (closure?.found === true && closure.attempt) {
        result = closure
      } else if (checkoutKeyClosureConfirmed(closure)) {
        if (!clearCheckoutAttempt(userId)) {
          throw new Error(
            'The payment key was closed, but this browser could not release its saved recovery record.',
          )
        }

        checkoutAttempt.value = null
        activeIdempotencyKey = null
        checkoutRequestMayHaveReachedLaravel = false
        checkoutRecoveryConflict.value = false
        requestedRecoverySelection.value = null
        checkoutState.value = 'not_found'
        checkoutMessage.value = t(
          'Laravel confirmed that no payment attempt exists and closed its key. Choose a plan to start a new payment.',
        )
        return
      } else {
        throw new Error(
          'Laravel could not confirm that this payment key is closed. Keep it saved and try again.',
        )
      }

      if (result?.found !== true || !result.attempt) {
        throw new Error('Laravel could not resolve the saved payment attempt.')
      }

      // A start request may have won the user-row lock after the lookup; recover its attempt.
    }

    const attempt = result?.attempt
    if (
      result?.found !== true ||
      !attempt?.uuid ||
      attempt.idempotency_key !== idempotencyKey ||
      !Number.isSafeInteger(Number(attempt.price_id))
    ) {
      throw new Error('The saved payment attempt could not be verified.')
    }

    selectedPurchase.value = checkoutPurchaseForAttempt(allPrices(), attempt)
    activeIdempotencyKey = idempotencyKey
    checkoutRequestMayHaveReachedLaravel = true
    checkoutAttempt.value = { ...attempt, attempt_uuid: attempt.uuid }
    saveCheckoutAttempt(userId, {
      price_id: Number(attempt.price_id),
      payment_method: 'card',
      plan_key: attempt.plan_key,
      action: attempt.action || 'purchase',
      provider: attempt.provider,
      idempotency_key: idempotencyKey,
      attempt_uuid: attempt.uuid,
    })
    applyAttempt(attempt, selectedPurchase.value?.plan || null)
  } catch (failure) {
    checkoutState.value = 'lookup_error'
    checkoutMessage.value = t(failure.message)
  } finally {
    checkoutBusy.value = false
  }
}

async function sendToken(token) {
  const purchase = selectedPurchase.value
  if (!purchase || checkoutBusy.value || checkoutRecoveryConflict.value) return
  const stored = auth.user?.id ? readCheckoutAttempt(auth.user.id) : null
  const lockedPriceId = stored?.price_id ?? checkoutAttempt.value?.price_id
  const lockedKey = stored?.idempotency_key ?? checkoutAttempt.value?.idempotency_key
  if (
    (lockedPriceId !== undefined && Number(lockedPriceId) !== Number(purchase.price.id)) ||
    (lockedKey && activeIdempotencyKey && lockedKey !== activeIdempotencyKey)
  ) {
    checkoutState.value = 'lookup_error'
    checkoutMessage.value = t(
      'A saved payment attempt did not match its original price and key. Check its status before continuing.',
    )
    return
  }
  let idempotencyKey
  let payload
  try {
    idempotencyKey = resolveCheckoutIdempotencyKey({
      priceId: purchase.price.id,
      savedAttempt: stored,
      activeKey: activeIdempotencyKey,
    })
    payload = subscriptionQuoteAttemptPayload({
      quoteId: purchase.subscription_quote?.quote_id,
      idempotencyKey,
      sourceId: token,
      consent: purchase.consent_to_deferred_change === true,
      immediateUpgradeConsent: purchase.consent_to_immediate_upgrade === true,
    })
  } catch {
    checkoutState.value = 'token_error'
    checkoutMessage.value = t('Secure payment attempt setup is unavailable.')
    return
  }
  activeIdempotencyKey = idempotencyKey
  const record = {
    price_id: purchase.price.id,
    payment_method: 'card',
    plan_key: purchase.plan.key,
    action: purchase.action,
    provider: 'culqi',
    idempotency_key: idempotencyKey,
    quote_id: purchase.subscription_quote?.quote_id,
    attempt_uuid: stored?.price_id === purchase.price.id ? stored.attempt_uuid : null,
    consent_to_deferred_change: purchase.consent_to_deferred_change === true,
    consent_to_immediate_upgrade: purchase.consent_to_immediate_upgrade === true,
  }
  if (!auth.user?.id || !saveCheckoutAttempt(auth.user.id, record)) {
    checkoutState.value = 'token_error'
    checkoutMessage.value = t(
      'Payment was not sent because this browser could not save the recovery key. Try again.',
    )
    return
  }

  checkoutBusy.value = true
  checkoutState.value = 'submitting'
  checkoutMessage.value = ''
  try {
    checkoutRequestMayHaveReachedLaravel = true
    const attempt = await checkoutServiceStart(payload)
    checkoutInstance = null
    checkoutOpen.value = false
    if (auth.user?.id) saveCheckoutAttempt(auth.user.id, { ...record, attempt_uuid: attempt.uuid })
    applyAttempt(attempt, purchase.plan)
  } catch (failure) {
    if (failure.status === 409 && !record.attempt_uuid) {
      const recoveryKeyCleared = clearCheckoutAttempt(auth.user?.id)
      checkoutInstance?.close?.()
      checkoutInstance = null
      checkoutOpen.value = false
      checkoutAttempt.value = null

      if (!recoveryKeyCleared) {
        checkoutState.value = 'lookup_error'
        checkoutMessage.value = t(
          'A payment attempt is still being verified. Check its status before starting another plan.',
        )
        await refreshAfterOfferConflict()
        return
      }

      activeIdempotencyKey = null
      checkoutRequestMayHaveReachedLaravel = false
      checkoutState.value = 'idle'
      checkoutMessage.value = ''
      checkoutVisible.value = false
      await refreshAfterOfferConflict()
      return
    }

    checkoutState.value = 'submit_error'
    checkoutMessage.value = t(failure.message)
  } finally {
    checkoutBusy.value = false
  }
}

async function startPayment(price, plan, requestedAction = null) {
  if (!isCardCheckoutAvailable(price) || checkoutBusy.value) return
  await auth.bootstrap()
  if (!auth.user) {
    const returnTo = allowedCheckoutReturnPath(route.query.return_to)
    const query = { price_id: String(price.id), resume: '1' }
    if (returnTo) query.return_to = returnTo
    const redirect = router.resolve({ path: pricingRoutePath(), query }).fullPath
    await router.push({ path: '/login', query: { redirect } })
    return
  }

  if (!(await loadSubscriptionOptions())) {
    checkoutVisible.value = true
    checkoutState.value = 'token_error'
    checkoutMessage.value = t(
      'Subscription options could not be verified. Refresh the plan list and try again.',
    )
    return
  }

  if (hasSubscriptionConflict(plan.key)) {
    checkoutVisible.value = true
    checkoutState.value = 'token_error'
    checkoutMessage.value = t('pricing.subscriptionConflict')
    return
  }

  const action = checkoutActionForPlan(plan.key, subscriptionOptions.value)
  const requestedActionMatches =
    !requestedAction ||
    requestedAction === action ||
    (requestedAction === 'renew' && action === 'renewal') ||
    (requestedAction === 'renewal' && action === 'renew') ||
    (requestedAction === 'purchase' && ['activation', 'reactivation'].includes(action))
  if (!action || !requestedActionMatches) {
    checkoutVisible.value = true
    checkoutState.value = 'token_error'
    checkoutMessage.value = t(
      'This plan action is no longer available for your account. Refresh the plan list to continue.',
    )
    return
  }

  const requestedSelection = { plan, price, action }
  const existing = readCheckoutAttempt(auth.user.id)
  if (existing) {
    activeIdempotencyKey = existing.idempotency_key
    checkoutRequestMayHaveReachedLaravel = true
    const matchesCurrentSelection = planPaymentAttemptMatchesSelection(existing, requestedSelection)
    requestedRecoverySelection.value = matchesCurrentSelection ? null : requestedSelection
    checkoutRecoveryConflict.value = !matchesCurrentSelection
    selectedPurchase.value = matchesCurrentSelection
      ? requestedSelection
      : checkoutPurchaseForAttempt(allPrices(), existing)
    checkoutAttempt.value = { ...existing, uuid: existing.attempt_uuid }
    checkoutVisible.value = true
    checkoutState.value = 'pending'
    checkoutMessage.value = matchesCurrentSelection
      ? t(
          'A payment attempt is still being verified. Check its status before starting another plan.',
        )
      : t('pricing.paymentRecoveryMismatch')
    if (existing.attempt_uuid) await checkAttempt()
    else await checkAttemptByIdempotencyKey()
    return
  }

  selectedPurchase.value = {
    plan,
    price,
    action,
  }
  checkoutRecoveryConflict.value = false
  requestedRecoverySelection.value = null
  pollCount = 0
  checkoutVisible.value = false
  checkoutAttempt.value = existing
  checkoutRequestMayHaveReachedLaravel = Boolean(existing)
  try {
    activeIdempotencyKey = resolveCheckoutIdempotencyKey({
      priceId: price.id,
      savedAttempt: existing,
      activeKey: activeIdempotencyKey,
    })
  } catch {
    checkoutState.value = 'token_error'
    checkoutMessage.value = t('Secure payment attempt setup is unavailable.')
    return
  }
  checkoutState.value = 'idle'
  checkoutMessage.value = ''
  if (route.query.return_to && !allowedCheckoutReturnPath(route.query.return_to)) {
    checkoutMessage.value = t(
      'The return destination was not accepted. Payment will remain on this page.',
    )
  }
  await openCardForm()
}

async function openCardForm() {
  if (selectedPurchaseHasSubscriptionConflict.value || checkoutRecoveryConflict.value) return
  if (checkoutBusy.value || checkoutState.value === 'pending') return
  if (!isCardCheckoutAvailable(selectedPurchase.value?.price)) return
  if (!selectedPurchase.value?.subscription_quote?.quote_id) {
    const selection = selectedPurchase.value
    try {
      const quoted = await requestSubscriptionQuote(selection.price, 'card', selection.plan)
      if (!quoted) return
      selectedPurchase.value = {
        ...selection,
        subscription_quote: quoted.subscription_quote,
        action: quoted.action,
        consent_to_deferred_change: quoted.consent_to_deferred_change === true,
        consent_to_immediate_upgrade: quoted.consent_to_immediate_upgrade === true,
      }
    } catch (failure) {
      checkoutVisible.value = true
      checkoutState.value = 'token_error'
      checkoutMessage.value = t(failure.message)
      return
    }
  }
  checkoutVisible.value = true
  if (!checkoutRequestMayHaveReachedLaravel && !activeIdempotencyKey) {
    try {
      activeIdempotencyKey = resolveCheckoutIdempotencyKey({
        priceId: selectedPurchase.value.price.id,
        activeKey: null,
      })
    } catch {
      checkoutState.value = 'token_error'
      checkoutMessage.value = t('Secure payment attempt setup is unavailable.')
      return
    }
  }
  const formSession = Symbol()
  cardFormSession = formSession
  checkoutBusy.value = true
  checkoutMessage.value = ''
  try {
    const instance = await openCulqiCardCheckout({
      publicKey: culqiPublicKey,
      price: selectedCheckoutPrice.value,
      language: locale.value,
      onToken: (token) => {
        if (cardFormSession !== formSession) return
        cardFormSession = null
        checkoutOpen.value = false
        checkoutInstance = null
        sendToken(token)
      },
      onError: (message) => {
        if (cardFormSession !== formSession) return
        cardFormSession = null
        checkoutState.value = 'token_error'
        checkoutMessage.value = t(message)
        checkoutInstance = null
        checkoutOpen.value = false
      },
    })
    if (cardFormSession !== formSession) {
      instance.close?.()
      return
    }
    checkoutInstance = instance
    checkoutOpen.value = true
    checkoutState.value = 'tokenizing'
  } catch (failure) {
    if (cardFormSession !== formSession) return
    cardFormSession = null
    checkoutState.value = 'token_error'
    checkoutMessage.value = t(failure.message)
    checkoutOpen.value = false
  } finally {
    checkoutBusy.value = false
  }
}

async function retrySameAttempt() {
  if (checkoutAttempt.value?.uuid || checkoutAttempt.value?.attempt_uuid) {
    await checkAttempt()
    return
  }
  if (checkoutRequestMayHaveReachedLaravel) {
    await checkAttemptByIdempotencyKey()
    return
  }
  await openCardForm()
}

function closeCheckout() {
  cardFormSession = null
  discardUnsentCheckoutState()
  checkoutInstance?.close?.()
  checkoutInstance = null
  checkoutOpen.value = false
  checkoutVisible.value = false
}

function closeCardForm() {
  cardFormSession = null
  discardUnsentCheckoutState()
  checkoutInstance?.close?.()
  checkoutInstance = null
  checkoutOpen.value = false
  if (checkoutState.value === 'tokenizing') checkoutState.value = 'idle'
}

function discardUnsentCheckoutState() {
  if (checkoutRequestMayHaveReachedLaravel) return
  activeIdempotencyKey = null
  checkoutAttempt.value = null
}

function startNewPayment() {
  clearCheckoutAttempt(auth.user?.id)
  checkoutAttempt.value = null
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
  checkoutRecoveryConflict.value = false
  requestedRecoverySelection.value = null
  checkoutState.value = 'idle'
  checkoutMessage.value = ''
  closeCheckout()
}

async function resumeAfterLogin() {
  if (route.query.resume !== '1' || typeof route.query.price_id !== 'string') return false
  const match = allPrices().find((entry) => String(entry.price.id) === route.query.price_id)
  if (!match || !isCardCheckoutAvailable(match.price)) return false
  await router.replace({
    path: pricingRoutePath(),
    query: allowedCheckoutReturnPath(route.query.return_to)
      ? { return_to: allowedCheckoutReturnPath(route.query.return_to) }
      : {},
  })
  await startPayment(match.price, match.plan)
  return true
}

function checkoutNoticePath() {
  return route.meta.seoPage === 'catalog' && typeof route.query.template === 'string'
    ? allowedCheckoutReturnPath(
        `${route.meta.localizedSeo ? localizedPublicPath(route.meta.locale, 'catalog') : '/catalog'}?template=${encodeURIComponent(route.query.template)}`,
      )
    : allowedCheckoutReturnPath(route.path)
}

async function loadSubscriptionOptions() {
  if (!auth.user) {
    subscriptionOptionsState.value = 'anonymous'
    subscriptionOptions.value = { subscriptions: [] }
    return true
  }
  if (
    !allPrices().some(
      ({ price }) => isCardCheckoutAvailable(price) || hostedOption(price) || yapeOption(price),
    )
  ) {
    subscriptionOptionsState.value = 'ready'
    subscriptionOptions.value = { subscriptions: [] }
    return true
  }

  subscriptionOptionsState.value = 'loading'
  try {
    subscriptionOptions.value = await checkoutSubscriptionOptions()
    subscriptionOptionsState.value = 'ready'

    return true
  } catch {
    subscriptionOptionsState.value = 'error'
    return false
  }
}

async function initializePricingPage() {
  await auth.bootstrap()
  await load()
  await loadSubscriptionOptions()
  returnConfirmation.value = consumeCheckoutConfirmation(checkoutNoticePath())
  if (route.query.resume === '1' && (await resumeAfterLogin())) {
    return
  }

  const savedAttempt = auth.user?.id ? readCheckoutAttempt(auth.user.id) : null
  if (!savedAttempt) return
  selectedPurchase.value = checkoutPurchaseForAttempt(allPrices(), savedAttempt)
  checkoutAttempt.value = { ...savedAttempt, uuid: savedAttempt.attempt_uuid }
  activeIdempotencyKey = savedAttempt.idempotency_key
  checkoutRequestMayHaveReachedLaravel = true
  checkoutVisible.value = true
  checkoutState.value = 'pending'
  checkoutMessage.value = t(
    'A payment attempt is still being verified. Check its status before starting another plan.',
  )
  if (savedAttempt.attempt_uuid) await checkAttempt()
  else await checkAttemptByIdempotencyKey()
}

watch(locale, () => {
  if (mounted) load()
})

onMounted(() => {
  mounted = true
  initializePricingPage()
})

onUnmounted(() => {
  if (quoteDialogResolver) resolveQuoteDialog(false)
  cardFormSession = null
  clearTimeout(pollTimer)
  checkoutInstance?.close?.()
  checkoutInstance = null
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
})
</script>

<template>
  <div class="plan-pricing-page">
    <div class="public-container public-section pricing-main">
      <section class="pricing-section" aria-labelledby="pricing-title">
        <div class="pricing-hero">
          <PricingDecorations gift-asset="/gift-detail/gift-box-includes.webp" />
          <header class="pricing-heading">
            <h1 id="pricing-title" class="public-title">
              <span>{{ t('pricing.headline') }}</span>
              <em>{{ t('pricing.headlineAccent') }}</em>
              <svg class="pricing-title-heart" viewBox="0 0 32 32" aria-hidden="true">
                <path
                  d="M16 27S3.5 19.5 3.5 11.4A6.7 6.7 0 0 1 16 8.2a6.7 6.7 0 0 1 12.5 3.2C28.5 19.5 16 27 16 27Z"
                />
              </svg>
            </h1>
            <p>{{ t('pricing.description') }}</p>
          </header>
        </div>
        <Message
          v-if="returnConfirmation"
          severity="success"
          :closable="false"
          role="status"
          class="pricing-message"
        >
          {{
            returnConfirmation.scheduled_change && returnConfirmation.effective_starts_at
              ? t(
                  'Your payment is confirmed. The plan change is scheduled for {date}; benefits start then.',
                  {
                    date: formatSubscriptionPaidUntil(
                      returnConfirmation.effective_starts_at,
                      locale,
                    ),
                  },
                )
              : t('Your payment is confirmed and your access period is active.')
          }}
        </Message>
        <Message
          v-if="checkoutState === 'succeeded'"
          severity="success"
          :closable="false"
          role="status"
          class="pricing-message"
        >
          {{ checkoutMessage }}
        </Message>

        <div v-if="state === 'loading'" class="pricing-state" role="status" aria-live="polite">
          <ProgressSpinner aria-hidden="true" />
          <span>{{ t('Loading plans...') }}</span>
        </div>
        <Message
          v-else-if="state === 'error'"
          severity="error"
          :closable="false"
          role="alert"
          class="pricing-message"
        >
          <div class="pricing-message-content">
            <span>{{ t('The public plan catalog could not be loaded.') }}</span><Button
              text
              class="pricing-inline-action"
              :label="t('Try again')"
              @click="load"
            />
          </div>
        </Message>
        <Message
          v-else-if="state === 'unavailable'"
          severity="info"
          :closable="false"
          class="pricing-message"
        >
          {{ t('Plan information is not available yet.') }}
        </Message>
        <Message
          v-else-if="state === 'empty'"
          severity="info"
          :closable="false"
          class="pricing-message"
        >
          {{ t('No commercial offers are available yet.') }}
        </Message>

        <section v-else class="pricing-commercial-content">
          <Message v-if="planOfferChanged" severity="warn" :closable="false" role="alert">
            {{ t('pricing.planOfferChanged') }}
          </Message>
          <section
            class="pricing-grid pricing-grid--subscriptions"
            :aria-label="t('Plans and prices')"
          >
            <Card
              v-for="plan in plans"
              :key="plan.key"
              :class="['pricing-card', { 'pricing-card--recommended': plan.is_recommended }]"
            >
              <template #content>
                <header class="pricing-card-heading">
                  <span v-if="plan.icon" class="pricing-plan-icon" aria-hidden="true">
                    <svg
                      v-if="plan.key === 'ultra'"
                      class="pricing-plan-diamond"
                      viewBox="0 0 24 24"
                    >
                      <path d="M12 2.75 21 11.4 12 21.25 3 11.4 12 2.75Z" />
                      <path d="m3 11.4 18 0M8.25 7.1l3.75 14.15L15.75 7.1" />
                    </svg>
                    <i v-else :class="plan.icon"></i>
                  </span>
                  <div class="pricing-plan-copy">
                    <div class="pricing-plan-title-row">
                      <h2>{{ planDisplayName(plan) }}</h2>
                      <Tag
                        v-if="plan.is_recommended"
                        class="pricing-plan-badge"
                        :value="t('Recommended')"
                        severity="contrast"
                      />
                    </div>
                    <p v-if="planDescription(plan)" class="pricing-plan-description">
                      {{ planDescription(plan) }}
                    </p>
                    <p v-if="renewalCardSummary(plan)" class="pricing-current-plan">
                      <i class="pi pi-calendar" aria-hidden="true"></i>
                      <span>{{ renewalCardSummary(plan) }}</span>
                    </p>
                  </div>
                </header>

                <section class="pricing-price-block" :aria-label="t('Plan price')">
                  <div v-if="priceState(plan) === 'free_reference'" class="pricing-free-price">
                    <div class="pricing-price-line">
                      <strong class="pricing-price-amount">{{ freePlanPrice() }}</strong>
                    </div>
                    <Button
                      class="pricing-continue-button"
                      :label="t('Start for free')"
                      icon="pi pi-arrow-right"
                      icon-pos="right"
                      @click="goToCatalog"
                    />
                  </div>
                  <strong v-else-if="priceState(plan) === 'pending'" class="pricing-price-status">{{
                    t('Price pending')
                  }}</strong>
                  <AlternateCurrencyButton
                    v-else-if="!pricesFor(plan).length && alternativeFor(plan)"
                    :currency="alternativeFor(plan)"
                  />
                  <strong v-else-if="!pricesFor(plan).length">{{
                    t('Pricing unavailable')
                  }}</strong>
                  <div v-else class="pricing-price-list">
                    <article
                      v-for="price in pricesFor(plan)"
                      :key="price.id"
                      class="pricing-price-entry"
                    >
                      <div class="pricing-price-line">
                        <strong class="pricing-price-amount">{{ displayPrice(price) }}</strong>
                        <div class="pricing-price-details">
                          <small v-if="displayPeriod(price)">{{ displayPeriod(price) }}</small>
                          <small v-if="price.credits_included !== null"
                            >{{ price.credits_included }}
                            {{ t(price.credits_included === 1 ? 'credit' : 'credits') }}</small
                          >
                        </div>
                      </div>
                      <Button
                        v-if="isCardCheckoutAvailable(price) && pricingAction(plan)"
                        class="pricing-continue-button"
                        :label="pricingActionLabel(plan)"
                        icon="pi pi-arrow-right"
                        icon-pos="right"
                        :disabled="
                          checkoutBusy || checkoutState === 'pending' || isPlanCheckoutLocked()
                        "
                        @click="startPayment(price, plan)"
                      />
                      <small
                        v-else-if="hasSubscriptionConflict(plan.key)"
                        class="pricing-checkout-pending"
                        role="alert"
                        >{{ t('pricing.subscriptionConflict') }}</small
                      >
                      <small
                        v-else-if="
                          auth.user &&
                          subscriptionOptionsState === 'ready' &&
                          subscriptionOptions.blocked_reason
                        "
                        class="pricing-checkout-pending"
                        role="status"
                        >{{ subscriptionOptionsBlockedMessage() }}</small
                      >
                      <small
                        v-else-if="
                          isCardCheckoutAvailable(price) && subscriptionOptionsState === 'loading'
                        "
                        class="pricing-checkout-pending"
                        >{{ t('Checking your subscription options...') }}</small
                      >
                      <small
                        v-else-if="
                          isCardCheckoutAvailable(price) &&
                          subscriptionOptionsState === 'error' &&
                          auth.user
                        "
                        class="pricing-checkout-pending"
                        >{{
                          t(
                            'Subscription options could not be verified. Refresh the plan list and try again.',
                          )
                        }}</small
                      >
                      <HostedCheckout
                        :price="price"
                        product="pass"
                        :show-purchase-legal-notice="false"
                        :show-renewal-summary="false"
                        :plan-key="plan.key"
                        :plan-name="planDisplayName(plan)"
                        :plan-price-ids="plan.prices.map((entry) => entry.id)"
                        :action="pricingAction(plan) || 'purchase'"
                        :before-start="(offer, method) => requestSubscriptionQuote(offer, method)"
                        :allowed="
                          Boolean(pricingAction(plan)) &&
                          !isPlanCheckoutLocked(`hosted:${plan.key}:${price.id}`)
                        "
                        :subscriptions="subscriptions"
                        :on-offer-conflict="refreshAfterOfferConflict"
                        @lock-change="
                          (locked) => setPlanCheckoutLock(`hosted:${plan.key}:${price.id}`, locked)
                        "
                        @recovery-resolved="loadSubscriptionOptions"
                      />
                      <MercadoPagoYapeCheckout
                        :price="price"
                        product="pass"
                        :plan-key="plan.key"
                        :plan-name="planDisplayName(plan)"
                        :plan-price-ids="plan.prices.map((entry) => entry.id)"
                        :action="pricingAction(plan) || 'purchase'"
                        :before-start="(offer, method) => requestSubscriptionQuote(offer, method)"
                        :allowed="
                          Boolean(pricingAction(plan)) &&
                          !isPlanCheckoutLocked(`yape:${plan.key}:${price.id}`)
                        "
                        :subscriptions="subscriptions"
                        :on-offer-conflict="refreshAfterOfferConflict"
                        @selection-locked="
                          setPlanCheckoutLock(`yape:${plan.key}:${price.id}`, true)
                        "
                        @selection-unlocked="
                          setPlanCheckoutLock(`yape:${plan.key}:${price.id}`, false)
                        "
                        @recovery-resolved="loadSubscriptionOptions"
                      />
                      <small
                        v-if="
                          !isCardCheckoutAvailable(price) &&
                          !hostedOption(price) &&
                          !yapeOption(price)
                        "
                        class="pricing-checkout-pending"
                        >{{ t('Card checkout is not available for this price yet.') }}</small
                      >
                    </article>
                  </div>
                </section>

                <section class="pricing-benefits" :aria-label="t('Benefits')">
                  <ul v-if="benefitItems(plan).length">
                    <li
                      v-for="benefit in benefitItems(plan)"
                      :key="benefit.key"
                      :class="{ 'pricing-benefit--restriction': benefit.restriction }"
                    >
                      <i
                        :class="['pi', benefit.restriction ? 'pi-info-circle' : 'pi-check-circle']"
                        aria-hidden="true"
                      ></i
                      ><span>{{ benefit.text }}</span>
                    </li>
                  </ul>
                  <p v-else class="pricing-no-benefits">
                    {{ t('No public benefits are listed for this plan yet.') }}
                  </p>
                </section>
              </template>
            </Card>
          </section>
        </section>
        <p
          v-if="
            state === 'ready' &&
            plans.some((plan) =>
              (plan.benefits || []).some((benefit) => benefit.value_scope === 'plan_maximum'),
            )
          "
          class="pricing-footnote"
        >
          <i class="pi pi-info-circle" aria-hidden="true"></i>
          <span>{{ t('A plan maximum may be lower for a specific template.') }}</span>
        </p>
      </section>
      <p v-if="state === 'ready' && manualRenewalAvailable" class="pricing-renewal-note">
        <i class="pi pi-shield" aria-hidden="true"></i>
        <span>{{ t('pricing.manualRenewal') }}</span>
      </p>
    </div>

    <Dialog
      v-model:visible="quoteDialogVisible"
      modal
      class="public-checkout-dialog"
      :header="t('Review plan terms')"
      :style="{ width: 'min(94vw, 480px)' }"
      :breakpoints="{ '640px': '94vw' }"
      :closable="false"
      :close-on-escape="false"
    >
      <div v-if="pendingSubscriptionQuote" class="checkout-panel checkout-quote-terms">
        <h3>{{ planDisplayName(pendingSubscriptionQuote.plan) }}</h3>
        <p>
          <strong>{{ t('Full price: {amount}', { amount: quoteFullPrice }) }}</strong>
        </p>
        <template v-if="pendingSubscriptionQuote.terms.operation === 'immediate_upgrade'">
          <p v-if="pendingSubscriptionQuote.terms.source_plan_key">
            {{
              t('Upgrade from {source} to {destination}.', {
                source: formatPlanDisplayName(
                  pendingSubscriptionQuote.terms.source_plan_key,
                  locale.value,
                ),
                destination: planDisplayName(pendingSubscriptionQuote.plan),
              })
            }}
          </p>
          <p v-if="pendingSubscriptionQuote.terms.source_paid_until">
            {{
              t('Current {plan} coverage is paid through {date}.', {
                plan: formatPlanDisplayName(
                  pendingSubscriptionQuote.terms.source_plan_key,
                  locale.value,
                ),
                date: formatSubscriptionPaidUntil(
                  pendingSubscriptionQuote.terms.source_paid_until,
                  locale.value,
                ),
              })
            }}
          </p>
          <p
            v-for="coverage in pendingSubscriptionQuote.terms.replaced_future_coverage || []"
            :key="`${coverage.plan_key}-${coverage.starts_at}`"
          >
            {{
              t('Scheduled {plan} coverage runs from {start} through {end}.', {
                plan: formatPlanDisplayName(coverage.plan_key, locale.value),
                start: formatSubscriptionPaidUntil(coverage.starts_at, locale.value),
                end: formatSubscriptionPaidUntil(coverage.ends_at, locale.value),
              })
            }}
          </p>
          <p>{{ t('Unused paid coverage credit: {amount}', { amount: quoteCredit }) }}</p>
          <p>
            <strong>{{ t('Amount due: {amount}', { amount: quoteAmount }) }}</strong>
          </p>
          <p>{{ t('Publication rights already acquired remain unchanged.') }}</p>
        </template>
        <template v-else-if="pendingSubscriptionQuote.terms.proration_fallback_reason">
          <Message severity="warn" :closable="false">
            {{
              t(
                'Immediate upgrade credit is unavailable. This full-price change will start after your current coverage ends.',
              )
            }}
          </Message>
        </template>
        <p>
          {{
            t('This quote covers {days} days.', {
              days: pendingSubscriptionQuote.terms.period_days,
            })
          }}
        </p>
        <p v-if="pendingSubscriptionQuote.terms.effective_starts_at">
          {{
            t('The new period starts on {date}.', {
              date: formatSubscriptionPaidUntil(
                pendingSubscriptionQuote.terms.effective_starts_at,
                locale.value,
              ),
            })
          }}
        </p>
        <p v-else>{{ t('The new period starts when payment is confirmed.') }}</p>
        <p v-if="pendingSubscriptionQuote.terms.start_rule === 'paid_period_end'">
          {{ t('Your current plan and benefits remain active until that date.') }}
        </p>
        <p v-else>{{ t('Your new plan benefits begin when its period starts.') }}</p>
        <Message
          v-if="pendingSubscriptionQuote.terms.operation === 'plan_change'"
          severity="info"
          :closable="false"
        >
          {{
            t(
              'A scheduled prepaid change cannot be canceled automatically. Contact support for help.',
            )
          }}
        </Message>
        <label
          v-if="
            pendingSubscriptionQuote.terms.requires_deferred_change_consent ||
            pendingSubscriptionQuote.terms.requires_immediate_upgrade_consent
          "
          class="checkout-deferred-consent"
        >
          <input v-model="quoteConsent" type="checkbox" />
          <span v-if="pendingSubscriptionQuote.terms.requires_immediate_upgrade_consent">{{
            t(
              'I agree to replace the prepaid coverage shown above and start a new 30-day period now.',
            )
          }}</span>
          <span v-else>{{
            t('I agree to schedule this full-price plan change for the displayed date.')
          }}</span>
        </label>
        <div class="checkout-quote-actions">
          <Button
            :label="t('Cancel')"
            severity="secondary"
            outlined
            @click="resolveQuoteDialog(false)"
          />
          <Button
            :label="t('Continue to payment')"
            icon="pi pi-arrow-right"
            icon-pos="right"
            :disabled="
              (pendingSubscriptionQuote.terms.requires_deferred_change_consent ||
                pendingSubscriptionQuote.terms.requires_immediate_upgrade_consent) &&
              !quoteConsent
            "
            @click="confirmSubscriptionQuote"
          />
        </div>
      </div>
    </Dialog>

    <Dialog
      v-model:visible="checkoutVisible"
      modal
      class="public-checkout-dialog"
      :header="
        selectedPurchase
          ? `${t('Secure card checkout')} Â· ${planDisplayName(selectedPurchase.plan)}`
          : t('Secure card checkout')
      "
      :style="{ width: 'min(94vw, 480px)' }"
      :breakpoints="{ '640px': '94vw' }"
      :closable="!checkoutBusy"
      @hide="closeCheckout"
    >
      <div class="checkout-panel" aria-live="polite" :aria-busy="checkoutBusy">
        <p v-if="selectedPurchase" class="checkout-selected-price">
          <strong>{{ displayPrice(selectedCheckoutPrice) }}</strong>
          <span>{{ billingMode(selectedPurchase.price.billing_mode) }}</span>
          <small v-if="displayPeriod(selectedPurchase.price)">{{
            displayPeriod(selectedPurchase.price)
          }}</small>
        </p>
        <PurchaseLegalNotice v-if="selectedPurchase" kind="plan" />
        <Message
          v-if="selectedPurchaseHasSubscriptionConflict"
          severity="error"
          :closable="false"
          role="alert"
        >
          {{ t('pricing.subscriptionConflict') }}
        </Message>
        <p v-if="selectedPurchaseRenewalSummary" class="checkout-renewal-summary">
          <i class="pi pi-calendar" aria-hidden="true"></i>
          <span>{{ selectedPurchaseRenewalSummary }}</span>
        </p>
        <p class="checkout-security-note">
          <i class="pi pi-shield" aria-hidden="true"></i>{{ t('culqi.cardDetailsPrivacy') }}
        </p>
        <Message
          v-if="checkoutMessage"
          :severity="
            checkoutState === 'succeeded'
              ? 'success'
              : checkoutState === 'failed'
                ? 'error'
                : checkoutState === 'pending'
                  ? 'info'
                  : 'warn'
          "
          :closable="false"
          :role="checkoutState === 'failed' ? 'alert' : 'status'"
        >
          {{ checkoutMessage }}
        </Message>
        <div
          v-if="checkoutBusy || checkoutState === 'submitting' || checkoutState === 'checking'"
          class="checkout-progress"
          role="status"
        >
          <ProgressSpinner aria-hidden="true" />{{ t('Checking payment status...') }}
        </div>
        <Button
          v-if="['idle', 'token_error'].includes(checkoutState)"
          class="checkout-action"
          :label="t('Continue with card')"
          icon="pi pi-credit-card"
          :loading="checkoutBusy"
          @click="openCardForm"
        />
        <Button
          v-else-if="['submit_error', 'lookup_error', 'pending'].includes(checkoutState)"
          class="checkout-action"
          :label="
            checkoutState === 'pending' || checkoutState === 'lookup_error'
              ? t('Check payment status')
              : t('Retry the same attempt')
          "
          icon="pi pi-refresh"
          :loading="checkoutBusy"
          @click="retrySameAttempt"
        />
        <Button
          v-else-if="checkoutState === 'failed'"
          class="checkout-action"
          :label="t('Start a new payment')"
          icon="pi pi-refresh"
          @click="startNewPayment"
        />
        <Button
          v-else-if="checkoutState === 'not_found'"
          class="checkout-action"
          :label="t('Choose a plan')"
          icon="pi pi-arrow-left"
          @click="startNewPayment"
        />
        <Button
          v-if="checkoutOpen"
          text
          class="checkout-cancel"
          :label="t('Close Culqi Checkout')"
          @click="closeCardForm"
        />
      </div>
    </Dialog>
  </div>
</template>

<style scoped>
:global(.pricing-main.public-section) {
  z-index: 1;
  width: 100%;
  max-width: 1600px;
  padding: 18px clamp(28px, 5.2vw, 84px) 38px;
}
.plan-pricing-page {
  --public-bg: #fcf8ff;
  --public-surface: #fffaff;
  --public-soft: #f3eaf8;
  --public-border: #e4d4ed;
  --public-text: #271633;
  --public-muted: #68566f;
  --public-accent: #86509a;
  --public-accent-hover: #6f3e84;
  --public-on-accent: #fffaff;
  --public-gold: #a6751f;
  --public-on-gold: #26170a;
  --pricing-lavender-bright: #d19be8;
  --pricing-gold-bright: #f5c66b;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  color: var(--public-text);
  background:
    radial-gradient(
      ellipse 44% 36% at 50% 1%,
      color-mix(in srgb, var(--pricing-lavender-bright) 20%, transparent),
      transparent 80%
    ),
    radial-gradient(
      ellipse 26% 38% at 100% 54%,
      color-mix(in srgb, var(--public-accent) 12%, transparent),
      transparent 78%
    ),
    var(--public-bg);
}
:global(html[data-theme='dark'] .plan-pricing-page) {
  --public-bg: #1a1023;
  --public-surface: #2d2038;
  --public-soft: #35243f;
  --public-border: #63476f;
  --public-text: #f9f4fc;
  --public-muted: #cbbbd5;
  --public-accent: #d19be8;
  --public-accent-hover: #e6bdf5;
  --public-on-accent: #281934;
  --public-gold: #f5c66b;
  --public-on-gold: #281b10;
  --pricing-lavender-bright: #e6bdf5;
  --pricing-gold-bright: #ffe1a0;
  background:
    radial-gradient(ellipse 42% 35% at 50% 0%, rgb(158 89 187 / 19%), transparent 75%),
    radial-gradient(ellipse 25% 36% at 96% 47%, rgb(140 72 174 / 13%), transparent 78%),
    linear-gradient(150deg, #1a1023, #21132c 52%, #1a1023);
}
.plan-pricing-page::before,
.plan-pricing-page::after {
  position: absolute;
  z-index: -1;
  bottom: -100px;
  width: min(40vw, 520px);
  height: 220px;
  border: 1px solid color-mix(in srgb, var(--public-accent) 25%, transparent);
  border-bottom: 0;
  border-radius: 50% 50% 0 0;
  background: radial-gradient(
    ellipse at 50% 100%,
    color-mix(in srgb, var(--public-accent) 19%, transparent),
    transparent 76%
  );
  content: '';
  pointer-events: none;
}
.plan-pricing-page::before {
  left: -10%;
  transform: rotate(9deg);
}
.plan-pricing-page::after {
  right: -10%;
  transform: rotate(-9deg);
}
.pricing-section {
  width: 100%;
  min-width: 0;
}
.pricing-hero {
  position: relative;
  isolation: isolate;
  min-height: 142px;
  display: grid;
  place-items: center;
  margin: 0 auto 20px;
}
.pricing-heading {
  position: relative;
  z-index: 1;
  width: min(100%, 900px);
  padding: 0;
  text-align: center;
}
.pricing-heading .public-title {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.16em;
  margin: 0 0 9px;
  color: var(--public-text);
  font: 680 clamp(32px, 3.5vw, 47px) / 1.08 var(--public-body-font);
  letter-spacing: -0.045em;
  overflow-wrap: anywhere;
  text-wrap: balance;
}
.pricing-heading .public-title em {
  color: var(--public-accent);
  background: linear-gradient(95deg, var(--public-accent), var(--pricing-lavender-bright));
  background-clip: text;
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  font: inherit;
  font-style: normal;
}
.pricing-title-heart {
  width: 0.72em;
  height: 0.72em;
  flex: none;
  overflow: visible;
  fill: none;
  stroke: var(--pricing-lavender-bright);
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
.pricing-heading p {
  max-width: 700px;
  margin: 0 auto;
  color: var(--public-muted);
  font-size: clamp(15px, 1.35vw, 18px);
  line-height: 1.6;
  text-wrap: pretty;
}
.pricing-state,
.pricing-message {
  width: min(100%, 680px);
  margin: 0 auto;
}
.pricing-state {
  min-height: 250px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  color: var(--public-muted);
}
.pricing-state :deep(.p-progressspinner) {
  width: 30px;
  height: 30px;
}
.pricing-message-content {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  flex-wrap: wrap;
}
.pricing-message :deep(.pricing-inline-action) {
  color: var(--public-accent);
}
.pricing-message :deep(.pricing-inline-action:focus-visible) {
  outline: 3px solid var(--public-accent);
  outline-offset: 3px;
}
.pricing-commercial-content {
  min-width: 0;
}
.pricing-grid--subscriptions {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: 1fr;
  align-items: stretch;
  gap: 20px;
  margin-inline: clamp(0px, 1.1vw, 18px);
}
.pricing-card {
  --pricing-plan-border: var(--public-border);
  --pricing-plan-accent: var(--public-accent);
  position: relative;
  min-width: 0;
  min-height: 460px;
  height: 100%;
  overflow: visible;
  border: 1px solid var(--pricing-plan-border);
  border-radius: 25px;
  background: linear-gradient(
    145deg,
    color-mix(in srgb, var(--pricing-lavender-bright) 11%, var(--public-surface)),
    var(--public-surface) 52%,
    color-mix(in srgb, var(--public-accent) 9%, var(--public-surface))
  );
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 16%, transparent),
    0 8px 24px color-mix(in srgb, var(--public-text) 9%, transparent);
  animation: pricing-card-arrive 450ms cubic-bezier(0.2, 0.72, 0.25, 1) both;
  transition:
    transform 240ms ease,
    border-color 240ms ease,
    box-shadow 240ms ease,
    background 240ms ease;
}
.pricing-card:nth-child(2) {
  animation-delay: 80ms;
}
.pricing-card:nth-child(3) {
  animation-delay: 160ms;
}
.pricing-card:nth-child(4) {
  animation-delay: 240ms;
}
.pricing-card--recommended {
  --pricing-plan-accent: var(--pricing-gold-bright, var(--public-gold));
  --pricing-plan-border: var(--pricing-gold-bright, var(--public-gold));
  z-index: 1;
  transform: translateY(-5px);
  background:
    linear-gradient(
      180deg,
      color-mix(in srgb, var(--pricing-gold-bright) 9%, transparent),
      transparent 18%,
      transparent 82%,
      color-mix(in srgb, var(--pricing-gold-bright) 8%, transparent)
    ),
    radial-gradient(
      ellipse at 50% 0%,
      color-mix(in srgb, var(--pricing-gold-bright) 5%, transparent),
      transparent 42%
    ),
    linear-gradient(
      148deg,
      color-mix(in srgb, var(--public-accent) 6%, var(--public-surface)),
      var(--public-surface) 54%,
      color-mix(in srgb, var(--public-accent) 4%, var(--public-surface))
    );
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, var(--pricing-gold-bright) 46%, transparent),
    0 0 0 1px color-mix(in srgb, var(--pricing-gold-bright) 42%, transparent),
    0 0 18px color-mix(in srgb, var(--pricing-gold-bright) 26%, transparent),
    0 10px 30px color-mix(in srgb, var(--pricing-gold-bright) 20%, transparent),
    0 20px 46px color-mix(in srgb, var(--public-gold) 12%, transparent);
}
.pricing-card :deep(.p-card-body) {
  height: 100%;
  padding: 0;
}
.pricing-card :deep(.p-card-content) {
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 24px;
  padding: 18px 20px;
}
.pricing-card-heading {
  min-height: 96px;
  display: flex;
  flex-direction: row;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--pricing-plan-accent) 23%, var(--public-border));
}
.pricing-plan-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border: 1px solid color-mix(in srgb, var(--pricing-plan-accent) 48%, var(--public-border));
  border-radius: 16px;
  background: color-mix(in srgb, var(--pricing-plan-accent) 17%, var(--public-soft));
  color: var(--pricing-plan-accent);
  box-shadow: inset 0 1px 0 color-mix(in srgb, white 30%, transparent);
}
.pricing-plan-icon .pi {
  font-size: 23px;
}
.pricing-plan-diamond {
  width: 26px;
  height: 26px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
.pricing-plan-copy {
  flex: 1;
  min-width: 0;
}
.pricing-plan-title-row {
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px 10px;
}
.pricing-plan-title-row h2 {
  min-width: 0;
  margin: 0;
  color: var(--public-text);
  font-size: clamp(22px, 1.85vw, 28px);
  font-weight: 680;
  line-height: 1.15;
  letter-spacing: -0.035em;
  overflow-wrap: anywhere;
}
.pricing-plan-title-row :deep(.p-tag) {
  position: absolute;
  top: -14px;
  right: 17px;
  max-width: calc(100% - 34px);
  border: 1px solid color-mix(in srgb, var(--pricing-gold-bright) 75%, white);
  border-radius: 999px;
  padding: 6px 13px;
  background: linear-gradient(110deg, var(--pricing-gold-bright), #e8ab3f);
  color: var(--public-on-gold);
  box-shadow: 0 5px 15px color-mix(in srgb, var(--public-gold) 30%, transparent);
  font-size: 11px;
  font-weight: 800;
}
.pricing-plan-description {
  margin: 4px 0 0;
  color: var(--public-muted);
  font-size: 14px;
  line-height: 1.45;
  text-wrap: pretty;
}
.pricing-price-block {
  min-height: 172px;
  flex: 0 0 auto;
  display: flex;
  flex-direction: column;
  padding: 0;
  border-bottom: 1px solid color-mix(in srgb, var(--pricing-plan-accent) 23%, var(--public-border));
}
.pricing-current-plan {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  margin: 4px 0 0;
  color: var(--public-muted);
  font-size: 10px;
  line-height: 1.35;
}
.pricing-current-plan i {
  flex: 0 0 auto;
  margin-top: 1px;
  color: var(--public-accent);
  font-size: 12px;
}
.pricing-price-status {
  display: block;
  margin: 3px 0 10px;
  color: var(--pricing-plan-accent);
  font-size: 24px;
  font-weight: 650;
  letter-spacing: -0.035em;
}
.pricing-price-list {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 12px;
}
.pricing-free-price {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: stretch;
  gap: 9px;
}
.pricing-price-entry {
  min-width: 0;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
.pricing-price-line {
  min-width: 0;
  min-height: 48px;
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 10px;
}
.pricing-price-amount {
  min-width: 0;
  color: var(--public-text);
  font-size: clamp(34px, 3.25vw, 46px);
  font-weight: 680;
  line-height: 1.04;
  letter-spacing: -0.06em;
  overflow-wrap: anywhere;
}
.pricing-price-details {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 9px;
  color: var(--public-muted);
  font-size: 13px;
  font-weight: 550;
  line-height: 1.5;
}
.pricing-price-details small {
  color: var(--public-muted);
  font-size: 13px;
}
.pricing-price-entry :deep(.pricing-continue-button),
.pricing-free-price :deep(.pricing-continue-button) {
  width: 100%;
  min-height: 52px;
  justify-content: center;
  margin-top: 0;
  border: 1px solid var(--pricing-lavender-bright);
  border-radius: 13px;
  background: linear-gradient(
    180deg,
    color-mix(in srgb, white 28%, var(--pricing-lavender-bright)),
    var(--pricing-lavender-bright) 46%,
    color-mix(in srgb, var(--public-accent) 70%, var(--pricing-lavender-bright))
  );
  color: #261633;
  font-size: 14px;
  font-weight: 680;
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 58%, transparent),
    0 6px 15px color-mix(in srgb, var(--public-accent) 17%, transparent);
  white-space: normal;
  transition:
    transform 200ms ease,
    filter 200ms ease,
    box-shadow 200ms ease;
}
.pricing-price-entry :deep(.hosted-checkout__state-content > .p-button) {
  width: 100%;
  min-height: 52px;
  justify-content: center;
  border: 1px solid color-mix(in srgb, var(--pricing-lavender-bright) 65%, var(--public-border));
  border-radius: 13px;
  background: color-mix(in srgb, var(--pricing-lavender-bright) 16%, var(--public-surface));
  color: var(--public-text);
  font-size: 14px;
  font-weight: 650;
}
.pricing-price-entry :deep(.hosted-checkout__state-content > .p-button:not(:disabled):hover) {
  border-color: var(--pricing-lavender-bright);
  background: color-mix(in srgb, var(--pricing-lavender-bright) 24%, var(--public-surface));
}
.pricing-price-entry :deep(.hosted-checkout__state-content > .p-button:focus-visible) {
  outline: 3px solid var(--public-accent);
  outline-offset: 3px;
}
.pricing-card--recommended :deep(.pricing-continue-button) {
  border-color: color-mix(in srgb, white 18%, var(--pricing-gold-bright));
  background: linear-gradient(
    180deg,
    color-mix(in srgb, white 32%, var(--pricing-gold-bright)),
    var(--pricing-gold-bright) 50%,
    color-mix(in srgb, var(--public-gold) 48%, var(--pricing-gold-bright))
  );
  color: var(--public-on-gold);
  box-shadow:
    inset 0 1px 0 color-mix(in srgb, white 60%, transparent),
    0 6px 16px color-mix(in srgb, var(--public-gold) 24%, transparent);
}
.pricing-card :deep(.pricing-continue-button:not(:disabled):hover) {
  filter: brightness(1.08);
  transform: translateY(-1px);
  box-shadow: 0 8px 18px color-mix(in srgb, var(--public-accent) 20%, transparent);
}
.pricing-card--recommended :deep(.pricing-continue-button:not(:disabled):hover) {
  box-shadow: 0 8px 21px color-mix(in srgb, var(--public-gold) 32%, transparent);
}
.pricing-card :deep(.pricing-continue-button:focus-visible) {
  outline: 3px solid var(--pricing-plan-accent);
  outline-offset: 3px;
}
.pricing-card :deep(.pricing-continue-button .p-button-icon) {
  transition: transform 220ms ease;
}
.pricing-card :deep(.pricing-continue-button:not(:disabled):hover .p-button-icon) {
  transform: translateX(3px);
}
.pricing-checkout-pending {
  color: var(--public-muted);
  font-size: 11px;
  line-height: 1.5;
}
.checkout-renewal-summary {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.4;
}
.checkout-renewal-summary i {
  flex: 0 0 auto;
  color: var(--public-accent);
  font-size: 13px;
}
.checkout-panel {
  display: grid;
  gap: 16px;
}
.checkout-quote-terms h3,
.checkout-quote-terms p {
  margin: 0;
}
.checkout-deferred-consent {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  line-height: 1.5;
}
.checkout-deferred-consent input {
  flex: 0 0 auto;
  margin-top: 4px;
  accent-color: var(--public-accent);
}
.checkout-deferred-consent input[type='checkbox'] {
  width: 18px;
  height: 18px;
  padding: 0;
  border: 0;
  border-radius: 3px;
  background: transparent;
  appearance: auto;
}
.checkout-deferred-consent span {
  flex: 1 1 auto;
  min-width: 0;
}
.checkout-quote-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  flex-wrap: wrap;
}
.checkout-selected-price {
  display: grid;
  gap: 5px;
  margin: 0;
}
.checkout-selected-price strong {
  font-size: 24px;
}
.checkout-selected-price span,
.checkout-selected-price small {
  color: var(--public-muted);
  font-size: 12px;
}
.checkout-security-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0;
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.55;
}
.checkout-security-note i {
  color: var(--public-accent);
}
.checkout-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--public-muted);
  font-size: 12px;
}
.checkout-progress :deep(.p-progressspinner) {
  width: 24px;
  height: 24px;
}
.checkout-action {
  width: 100%;
  border-color: var(--public-accent);
  background: var(--public-accent);
  color: var(--public-on-accent);
}
.checkout-action:not(:disabled):hover {
  border-color: var(--public-accent-hover);
  background: var(--public-accent-hover);
}
.checkout-action:focus-visible {
  outline: 3px solid var(--public-accent);
  outline-offset: 3px;
}
.checkout-cancel {
  justify-self: center;
}
.pricing-benefits {
  flex: 1;
  padding-top: 0;
}
.pricing-benefits ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 10px;
}
.pricing-benefits li {
  min-width: 0;
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
  color: var(--public-text);
  font-size: 14px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}
.pricing-benefits li > i {
  width: 20px;
  height: 20px;
  display: grid;
  place-items: center;
  margin-top: 1px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--pricing-plan-accent) 25%, transparent);
  color: var(--pricing-plan-accent);
  font-size: 12px;
}
.pricing-benefits li.pricing-benefit--restriction > i {
  background: color-mix(in srgb, var(--public-accent) 15%, transparent);
  color: var(--public-accent);
}
.pricing-no-benefits {
  margin: 0;
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.6;
}
.pricing-footnote {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  gap: 9px;
  max-width: 880px;
  margin: 25px auto 0;
  padding-top: 19px;
  border-top: 1px solid var(--public-border);
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.55;
  text-align: center;
}
.pricing-footnote .pi {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--public-accent);
}
.pricing-renewal-note {
  width: min(100%, 780px);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 17px;
  margin: 34px auto 0;
  color: var(--public-text);
  font-size: clamp(15px, 1.6vw, 20px);
  line-height: 1.45;
  text-align: center;
}
.pricing-renewal-note::before,
.pricing-renewal-note::after {
  height: 1px;
  flex: 1;
  background: linear-gradient(
    90deg,
    transparent,
    color-mix(in srgb, var(--public-accent) 62%, transparent)
  );
  content: '';
}
.pricing-renewal-note::after {
  transform: rotate(180deg);
}
.pricing-renewal-note .pi {
  flex: none;
  color: var(--public-accent);
  font-size: 24px;
}
@keyframes pricing-card-arrive {
  from {
    opacity: 0;
    transform: translateY(9px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (hover: hover) {
  .pricing-card:hover {
    transform: translateY(-4px);
    border-color: color-mix(in srgb, var(--pricing-plan-accent) 64%, var(--pricing-plan-border));
    box-shadow: 0 15px 36px color-mix(in srgb, var(--public-text) 15%, transparent);
  }
  .pricing-card--recommended:hover {
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--pricing-gold-bright) 34%, transparent),
      0 0 28px color-mix(in srgb, var(--pricing-gold-bright) 30%, transparent),
      0 18px 40px color-mix(in srgb, var(--public-gold) 18%, transparent);
    transform: translateY(-9px);
  }
}
@media (max-width: 1279px) {
  :global(.pricing-main.public-section) {
    padding-inline: clamp(26px, 4.2vw, 54px);
  }
  .pricing-grid--subscriptions {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 20px;
    margin-inline: 0;
  }
  .pricing-card--recommended {
    transform: none;
  }
}
@media (max-width: 900px) {
  .pricing-hero {
    min-height: 140px;
  }
  .pricing-heading {
    padding-inline: clamp(0px, 7vw, 80px);
  }
}
@media (max-width: 767px) {
  :global(.pricing-main.public-section) {
    padding: 18px 18px 34px;
  }
  .pricing-hero {
    min-height: 0;
    margin-bottom: 18px;
  }
  .pricing-heading {
    width: 100%;
    padding: 0;
  }
  .pricing-heading .public-title {
    flex-wrap: wrap;
    gap: 0.12em;
    font-size: clamp(29px, 8vw, 40px);
  }
  .pricing-heading p {
    max-width: 500px;
    font-size: 15px;
  }
  .pricing-grid--subscriptions {
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: auto;
    gap: 17px;
  }
  .pricing-price-block {
    min-height: 0;
  }
  .pricing-current-plan {
    margin-top: 4px;
  }
  .pricing-card {
    min-height: 0;
    height: auto;
  }
  .pricing-card :deep(.p-card-body),
  .pricing-card :deep(.p-card-content) {
    height: auto;
  }
  .pricing-card :deep(.p-card-content) {
    padding: 18px 22px 20px;
  }
  .pricing-card-heading {
    min-height: 0;
    flex-direction: column;
    gap: 8px;
  }
  .pricing-price-amount {
    font-size: clamp(36px, 10vw, 42px);
  }
  .pricing-benefits ul {
    gap: 12px;
  }
}
@media (max-width: 420px) {
  :global(.pricing-main.public-section) {
    padding-inline: 16px;
  }
  .pricing-card :deep(.p-card-content) {
    padding-inline: 19px;
  }
  .pricing-card-heading {
    gap: 8px;
  }
  .pricing-plan-icon {
    width: 46px;
    height: 46px;
  }
  .pricing-plan-icon .pi {
    font-size: 22px;
  }
  .pricing-plan-diamond {
    width: 25px;
    height: 25px;
  }
  .pricing-plan-title-row h2 {
    font-size: 24px;
  }
  .pricing-price-details {
    font-size: 12px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .plan-pricing-page *,
  .plan-pricing-page *::before,
  .plan-pricing-page *::after {
    scroll-behavior: auto !important;
    animation: none !important;
    transition: none !important;
  }
}
</style>
