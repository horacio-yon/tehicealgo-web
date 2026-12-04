<script setup>
import { computed, defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import HostedCheckout from '../components/HostedCheckout.vue'
import MercadoPagoYapeCheckout from '../components/MercadoPagoYapeCheckout.vue'
import PurchaseLegalNotice from '../components/PurchaseLegalNotice.vue'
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
import { useAuthStore } from '@/shared/stores/auth.js'
import { catalogService } from '@/shared/services/catalog.js'
import {
  allowedCheckoutReturnPath,
  checkoutActionForPlan,
  checkoutKeyClosureConfirmed,
  checkoutPurchaseForAttempt,
  checkoutPayload,
  checkoutServiceCloseIdempotencyKey,
  checkoutServiceAttempt,
  checkoutServiceAttemptByIdempotencyKey,
  checkoutServiceStart,
  checkoutSubscriptionOptions,
  clearCheckoutAttempt,
  confirmedCheckoutAttempt,
  isCardCheckoutAvailable,
  preselectedGoldLink,
  readCheckoutAttempt,
  resolveCheckoutIdempotencyKey,
  saveCheckoutAttempt,
  saveCheckoutConfirmation,
  terminalCheckoutAttempt,
  consumeCheckoutConfirmation,
} from '@/shared/services/checkout.js'
import { openCulqiCardCheckout } from '../services/culqiCheckout.js'
import {
  planBenefitValue,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceState,
  planPriceValue,
  planPricingState,
} from '../services/planPricing.js'

const ChristmasOrnaments = defineAsyncComponent(
  () => import('../components/seasonal/christmas/ChristmasOrnaments.vue'),
)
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
const subscriptionOptions = ref({ gold_links: [], upgrade_available: false })
const subscriptionOptionsState = ref('idle')
const goldLinks = computed(() => subscriptionOptions.value.gold_links)
const checkoutVisible = ref(false)
const checkoutOpen = ref(false)
const checkoutBusy = ref(false)
const checkoutState = ref('idle')
const checkoutMessage = ref('')
const checkoutAttempt = ref(null)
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

function benefitValue(benefit) {
  return planBenefitValue(benefit, locale.value, t)
}

function planTone(plan) {
  const key = String(plan?.key || '').toLowerCase()
  if (key === 'guest' || key === 'invitado' || key === 'registered_free') return 'guest'
  if (key === 'gold' || key === 'platinum') return key
  return 'standard'
}

function planIcon(plan) {
  return {
    guest: 'pi-compass',
    gold: 'pi-crown',
    platinum: 'pi-star',
    standard: 'pi-sparkles',
  }[planTone(plan)]
}

function pricingAction(plan) {
  if (!auth.user && subscriptionOptionsState.value === 'anonymous') {
    return checkoutActionForPlan(plan.key, { gold_links: [], upgrade_available: false })
  }
  if (subscriptionOptionsState.value !== 'ready') return null

  return checkoutActionForPlan(plan.key, subscriptionOptions.value)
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

    const result = await catalogService.plans(locale.value)
    if (current === requestId) plans.value = Array.isArray(result.data) ? result.data : []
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
  checkoutMessage.value = t('Your payment is confirmed and your access period is active.')
  checkoutVisible.value = true
  clearCheckoutAttempt(auth.user?.id)
  activeIdempotencyKey = null
  checkoutRequestMayHaveReachedLaravel = false
  checkoutAttempt.value = null
  void loadSubscriptionOptions()
  const returnTo = allowedCheckoutReturnPath(route.query.return_to)
  if (returnTo) {
    saveCheckoutConfirmation({
      attemptUuid: attempt.uuid,
      planName: plan?.name || attempt.plan_key || '',
      returnTo,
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

function scheduleAttemptCheck() {
  clearTimeout(pollTimer)
  if (pollCount >= 8) return
  pollTimer = setTimeout(async () => {
    pollCount++
    await checkAttempt(true)
  }, 3000)
}

function applyAttempt(attempt, plan) {
  const saved = auth.user?.id ? readCheckoutAttempt(auth.user.id) : null
  const expectedPriceId =
    saved?.price_id ?? checkoutAttempt.value?.price_id ?? selectedPurchase.value?.price.id
  const expectedKey =
    saved?.idempotency_key ?? checkoutAttempt.value?.idempotency_key ?? activeIdempotencyKey
  if (
    (attempt.price_id !== undefined &&
      expectedPriceId !== undefined &&
      Number(attempt.price_id) !== Number(expectedPriceId)) ||
    (attempt.idempotency_key !== undefined &&
      expectedKey &&
      attempt.idempotency_key !== expectedKey)
  ) {
    checkoutState.value = 'lookup_error'
    checkoutMessage.value = t(
      'A saved payment attempt did not match its original price and key. Check its status before continuing.',
    )
    return
  }

  checkoutAttempt.value = attempt
  if (confirmedCheckoutAttempt(attempt)) {
    directPricingConfirmation(attempt, plan)
    return
  }
  if (terminalCheckoutAttempt(attempt) && attempt.status === 'failed') {
    failedPayment(attempt)
    return
  }

  checkoutState.value = 'pending'
  if (attempt.manual_review_required) {
    clearTimeout(pollTimer)
    checkoutMessage.value = t('This payment needs manual review before access can be granted.')
    return
  }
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
  if (!purchase || checkoutBusy.value) return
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
    payload = checkoutPayload(
      purchase.price.id,
      'card',
      idempotencyKey,
      token,
      purchase.action,
      purchase.goldLink,
      purchase.price.offer_version,
    )
  } catch {
    checkoutState.value = 'token_error'
    checkoutMessage.value = t('Secure payment attempt setup is unavailable.')
    return
  }
  activeIdempotencyKey = idempotencyKey
  const record = {
    price_id: purchase.price.id,
    payment_method: 'card',
    idempotency_key: idempotencyKey,
    attempt_uuid: stored?.price_id === purchase.price.id ? stored.attempt_uuid : null,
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
    const redirect = router.resolve({ path: '/pricing', query }).fullPath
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

  const action = checkoutActionForPlan(plan.key, subscriptionOptions.value)
  if (
    !action ||
    (requestedAction && requestedAction !== 'purchase' && requestedAction !== action)
  ) {
    checkoutVisible.value = true
    checkoutState.value = 'token_error'
    checkoutMessage.value = t(
      'This plan action is no longer available for your account. Refresh the plan list to continue.',
    )
    return
  }

  const existing = readCheckoutAttempt(auth.user.id)
  if (existing) {
    activeIdempotencyKey = existing.idempotency_key
    checkoutRequestMayHaveReachedLaravel = true
    selectedPurchase.value = checkoutPurchaseForAttempt(allPrices(), existing)
    checkoutAttempt.value = { ...existing, uuid: existing.attempt_uuid }
    checkoutVisible.value = true
    checkoutState.value = 'pending'
    checkoutMessage.value = t(
      'A payment attempt is still being verified. Check its status before starting another plan.',
    )
    if (existing.attempt_uuid) await checkAttempt()
    else await checkAttemptByIdempotencyKey()
    return
  }

  selectedPurchase.value = {
    plan,
    price,
    action,
    goldLink: action !== 'purchase' ? preselectedGoldLink(goldLinks.value) : null,
  }
  pollCount = 0
  checkoutVisible.value = true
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
  if (action === 'purchase') await openCardForm()
}

async function openCardForm() {
  if (checkoutBusy.value || checkoutState.value === 'pending') return
  if (!isCardCheckoutAvailable(selectedPurchase.value?.price)) return
  if (selectedPurchase.value.action !== 'purchase' && !selectedPurchase.value.goldLink) return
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
      price: selectedPurchase.value.price,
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
  checkoutState.value = 'idle'
  checkoutMessage.value = ''
  closeCheckout()
}

async function resumeAfterLogin() {
  if (route.query.resume !== '1' || typeof route.query.price_id !== 'string') return false
  const match = allPrices().find((entry) => String(entry.price.id) === route.query.price_id)
  if (!match || !isCardCheckoutAvailable(match.price)) return false
  await router.replace({
    path: '/pricing',
    query: allowedCheckoutReturnPath(route.query.return_to)
      ? { return_to: allowedCheckoutReturnPath(route.query.return_to) }
      : {},
  })
  await startPayment(match.price, match.plan)
  return true
}

function checkoutNoticePath() {
  return route.path === '/catalog' && typeof route.query.template === 'string'
    ? allowedCheckoutReturnPath(`/catalog?template=${encodeURIComponent(route.query.template)}`)
    : allowedCheckoutReturnPath(route.path)
}

async function loadSubscriptionOptions() {
  if (!auth.user) {
    subscriptionOptionsState.value = 'anonymous'
    subscriptionOptions.value = { gold_links: [], upgrade_available: false }
    return true
  }
  if (
    !allPrices().some(
      ({ price }) => isCardCheckoutAvailable(price) || hostedOption(price) || yapeOption(price),
    )
  ) {
    subscriptionOptionsState.value = 'ready'
    subscriptionOptions.value = { gold_links: [], upgrade_available: false }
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

function formatPaidUntil(value) {
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(value))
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
        <header class="pricing-heading" :class="{ 'pricing-heading--christmas': christmasActive }">
          <ChristmasOrnaments v-if="christmasActive" placement="pricing" :animated="false" />
          <span class="public-eyebrow">{{ t('pricing.eyebrow') }}</span>
          <h1 id="pricing-title" class="public-title">
            {{ t('pricing.headline') }} <em>{{ t('pricing.headlineAccent') }}</em>
          </h1>
          <p>{{ t('pricing.description') }}</p>
        </header>
        <Message
          v-if="returnConfirmation"
          severity="success"
          :closable="false"
          role="status"
          class="pricing-message"
        >
          {{ t('Your payment is confirmed and your access period is active.') }}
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
          {{ t('No public plans are available yet.') }}
        </Message>

        <section v-else class="pricing-grid">
          <Message v-if="planOfferChanged" severity="warn" :closable="false" role="alert">
            {{ t('pricing.planOfferChanged') }}
          </Message>
          <HostedCheckout
            v-if="auth.user && !plans.some((plan) => pricesFor(plan).length)"
            :price="{ id: 0 }"
            product="pass"
            :allowed="false"
          />
          <MercadoPagoYapeCheckout
            v-if="auth.user && !plans.some((plan) => pricesFor(plan).length)"
            :price="{ id: 0 }"
            product="pass"
            :allowed="false"
          />
          <Card
            v-for="plan in plans"
            :key="plan.key"
            :class="['pricing-card', 'pricing-card--' + planTone(plan)]"
          >
            <template #content>
              <header class="pricing-card-heading">
                <span class="pricing-plan-icon" aria-hidden="true">
                  <i :class="['pi', planIcon(plan)]"></i>
                </span>
                <div class="pricing-plan-copy">
                  <div class="pricing-plan-title-row">
                    <h2>{{ plan.name }}</h2>
                    <Tag
                      v-if="plan.badge"
                      class="pricing-plan-badge"
                      :value="plan.badge"
                      severity="contrast"
                    />
                  </div>
                </div>
              </header>

              <section class="pricing-price-block" :aria-label="t('Plan price')">
                <strong v-if="priceState(plan) === 'free_reference'" class="pricing-price-status">{{
                  t('Free option')
                }}</strong>
                <strong v-else-if="priceState(plan) === 'pending'" class="pricing-price-status">{{
                  t('Price pending')
                }}</strong>
                <AlternateCurrencyButton
                  v-else-if="!pricesFor(plan).length && alternativeFor(plan)"
                  :currency="alternativeFor(plan)"
                />
                <strong v-else-if="!pricesFor(plan).length">{{ t('Pricing unavailable') }}</strong>
                <div v-else class="pricing-price-list">
                  <article
                    v-for="price in pricesFor(plan)"
                    :key="price.id"
                    class="pricing-price-entry"
                  >
                    <strong class="pricing-price-amount">{{ displayPrice(price) }}</strong>
                    <div class="pricing-price-details">
                      <span>{{ billingMode(price.billing_mode) }}</span>
                      <small v-if="displayPeriod(price)">{{ displayPeriod(price) }}</small>
                      <small v-if="price.credits_included !== null"
                        >{{ price.credits_included }}
                        {{ t(price.credits_included === 1 ? 'credit' : 'credits') }}</small
                      >
                    </div>
                    <Button
                      v-if="isCardCheckoutAvailable(price) && pricingAction(plan) === 'purchase'"
                      class="pricing-continue-button"
                      :label="t('Continue to payment')"
                      icon="pi pi-arrow-right"
                      icon-pos="right"
                      :disabled="checkoutBusy || checkoutState === 'pending'"
                      @click="startPayment(price, plan)"
                    />
                    <Button
                      v-else-if="
                        isCardCheckoutAvailable(price) && pricingAction(plan) === 'renew_gold'
                      "
                      class="pricing-continue-button"
                      :label="t('Renew Gold')"
                      :disabled="checkoutBusy || checkoutState === 'pending'"
                      @click="startPayment(price, plan, 'renew_gold')"
                    />
                    <Button
                      v-else-if="
                        isCardCheckoutAvailable(price) && pricingAction(plan) === 'upgrade_platinum'
                      "
                      class="pricing-continue-button"
                      :label="t('Upgrade to Platinum')"
                      :disabled="checkoutBusy || checkoutState === 'pending'"
                      @click="startPayment(price, plan, 'upgrade_platinum')"
                    />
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
                    <small
                      v-else-if="
                        isCardCheckoutAvailable(price) &&
                        goldLinks.length &&
                        plan.key === 'platinum' &&
                        !subscriptionOptions.upgrade_available
                      "
                      class="pricing-checkout-pending"
                      >{{ t('A Platinum upgrade is not available for this account yet.') }}</small
                    >
                    <HostedCheckout
                      :price="price"
                      product="pass"
                      :action="pricingAction(plan) || 'purchase'"
                      :allowed="Boolean(pricingAction(plan))"
                      :gold-links="goldLinks"
                      :on-offer-conflict="refreshAfterOfferConflict"
                    />
                    <MercadoPagoYapeCheckout
                      :price="price"
                      product="pass"
                      :action="pricingAction(plan) || 'purchase'"
                      :allowed="Boolean(pricingAction(plan))"
                      :gold-links="goldLinks"
                      :on-offer-conflict="refreshAfterOfferConflict"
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

              <section class="pricing-benefits" :aria-label="t('Included benefits')">
                <h3>{{ t('Benefits') }}</h3>
                <ul v-if="plan.benefits.length">
                  <li v-for="benefit in plan.benefits" :key="benefit.key">
                    <i class="pi pi-check-circle" aria-hidden="true"></i>
                    <span class="pricing-benefit-copy">
                      <span class="pricing-benefit-summary">
                        <strong>{{ benefit.label }}</strong>
                        <small class="pricing-benefit-value">{{ benefitValue(benefit) }}</small>
                      </span>
                      <small v-if="benefit.description">{{ benefit.description }}</small>
                    </span>
                  </li>
                </ul>
                <p v-else class="pricing-no-benefits">
                  {{ t('No public benefits are listed for this plan yet.') }}
                </p>
              </section>
            </template>
          </Card>
        </section>
        <p
          v-if="
            state === 'ready' &&
            plans.some((plan) =>
              plan.benefits.some((benefit) => benefit.value_scope === 'plan_maximum'),
            )
          "
          class="pricing-footnote"
        >
          <i class="pi pi-info-circle" aria-hidden="true"></i>
          <span>{{ t('A plan maximum may be lower for a specific template.') }}</span>
        </p>
      </section>
      <p class="pricing-catalog-note">
        {{ t('Prices, billing mode and periods are shown as recorded in the plan catalog.') }}
      </p>
    </div>

    <HostedCheckout v-if="allPrices().length === 0" :price="{ id: 0 }" product="pass" />
    <MercadoPagoYapeCheckout v-if="allPrices().length === 0" :price="{ id: 0 }" product="pass" />
    <Dialog
      v-model:visible="checkoutVisible"
      modal
      class="public-checkout-dialog"
      :header="
        selectedPurchase
          ? `${t('Secure card checkout')} · ${selectedPurchase.plan.name}`
          : t('Secure card checkout')
      "
      :style="{ width: 'min(94vw, 480px)' }"
      :breakpoints="{ '640px': '94vw' }"
      :closable="!checkoutBusy"
      @hide="closeCheckout"
    >
      <div class="checkout-panel" aria-live="polite" :aria-busy="checkoutBusy">
        <p v-if="selectedPurchase" class="checkout-selected-price">
          <strong>{{ displayPrice(selectedPurchase.price) }}</strong>
          <span>{{ billingMode(selectedPurchase.price.billing_mode) }}</span>
          <small v-if="displayPeriod(selectedPurchase.price)">{{
            displayPeriod(selectedPurchase.price)
          }}</small>
        </p>
        <PurchaseLegalNotice v-if="selectedPurchase" kind="plan" />
        <label
          class="checkout-gold-link"
          v-if="selectedPurchase?.action && selectedPurchase.action !== 'purchase'"
        >
          {{ t('Choose a Gold subscription.') }}
          <select
            v-model="selectedPurchase.goldLink"
            :disabled="
              checkoutBusy || checkoutOpen || !['idle', 'token_error'].includes(checkoutState)
            "
          >
            <option :value="null" disabled>{{ t('Choose a Gold subscription.') }}</option>
            <option
              v-for="link in goldLinks"
              :key="link.logical_subscription_id"
              :value="link.logical_subscription_id"
            >
              {{ formatPaidUntil(link.paid_until) }} UTC ? {{ link.logical_subscription_id }}
            </option>
          </select>
        </label>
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
          :disabled="
            Boolean(
              selectedPurchase?.action &&
              selectedPurchase.action !== 'purchase' &&
              !selectedPurchase.goldLink,
            )
          "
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
  padding-top: clamp(16px, 2.2vw, 28px);
  padding-bottom: 48px;
}
.pricing-section {
  width: 100%;
  min-width: 0;
}
.pricing-heading {
  max-width: 780px;
  margin: 0 auto 20px;
  text-align: center;
}
.pricing-heading--christmas {
  position: relative;
  isolation: isolate;
}
.pricing-heading .public-title {
  margin: 3px 0 5px;
  font-size: clamp(32px, 3.8vw, 48px);
  line-height: 1.05;
}
.pricing-heading p {
  max-width: 620px;
  margin: 0 auto;
  color: var(--public-muted);
  font-size: 14px;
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
.pricing-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  gap: 20px;
}
.pricing-card {
  --pricing-plan-accent: var(--public-accent);
  --pricing-plan-surface: var(--public-surface);
  --pricing-plan-border: var(--public-border);
  position: relative;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--pricing-plan-border);
  border-radius: 18px;
  background: var(--pricing-plan-surface);
  box-shadow: 0 3px 18px color-mix(in srgb, var(--public-text) 4%, transparent);
  animation: pricing-card-arrive 440ms cubic-bezier(0.2, 0.72, 0.25, 1) both;
  transition:
    transform 220ms ease,
    border-color 220ms ease,
    box-shadow 220ms ease,
    background-color 220ms ease;
}
.pricing-card:nth-child(2) {
  animation-delay: 55ms;
}
.pricing-card:nth-child(3) {
  animation-delay: 110ms;
}
.pricing-card--gold {
  --pricing-plan-accent: var(--public-gold);
  --pricing-plan-surface: color-mix(in srgb, var(--public-gold) 6%, var(--public-surface));
  --pricing-plan-border: color-mix(in srgb, var(--public-gold) 28%, var(--public-border));
}
.pricing-card--platinum {
  --pricing-plan-accent: var(--public-platinum);
  --pricing-plan-surface: color-mix(in srgb, var(--public-platinum) 6%, var(--public-surface));
  --pricing-plan-border: color-mix(in srgb, var(--public-platinum) 28%, var(--public-border));
}
.pricing-card :deep(.p-card-body) {
  height: 100%;
  padding: 0;
}
.pricing-card :deep(.p-card-content) {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 18px 25px 21px;
}
.pricing-card-heading {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  padding-bottom: 13px;
  border-bottom: 1px solid var(--public-border);
}
.pricing-plan-icon {
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border: 1px solid color-mix(in srgb, var(--pricing-plan-accent) 22%, var(--public-border));
  border-radius: 11px;
  background: color-mix(in srgb, var(--pricing-plan-accent) 9%, var(--public-surface));
  color: var(--pricing-plan-accent);
}
.pricing-plan-icon .pi {
  font-size: 15px;
}
.pricing-plan-copy {
  width: 100%;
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
  margin: 2px 0 0;
  font-size: 23px;
  font-weight: 670;
  line-height: 1.2;
  letter-spacing: -0.035em;
  overflow-wrap: anywhere;
}
.pricing-plan-title-row :deep(.p-tag) {
  max-width: 100%;
  border: 1px solid color-mix(in srgb, var(--pricing-plan-accent) 30%, transparent);
  border-radius: 999px;
  background: var(--public-surface);
  color: var(--pricing-plan-accent);
  font-size: 10px;
  font-weight: 700;
}
.pricing-price-block {
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 13px 0;
  border-bottom: 1px solid var(--public-border);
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
  display: grid;
  gap: 14px;
}
.pricing-price-entry {
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
}
.pricing-price-amount {
  min-width: 0;
  font-size: 34px;
  font-weight: 680;
  line-height: 1.08;
  letter-spacing: -0.055em;
  overflow-wrap: anywhere;
}
.pricing-price-details {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 10px;
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.5;
}
.pricing-price-details > span {
  color: var(--public-text);
  font-weight: 550;
}
.pricing-price-details small {
  color: var(--public-muted);
  font-size: 11px;
}
.pricing-price-entry :deep(.pricing-continue-button) {
  width: 100%;
  min-height: 48px;
  justify-content: center;
  margin-top: 7px;
  border-radius: 11px;
  border-color: var(--public-accent);
  background: var(--public-accent);
  color: var(--public-on-accent);
  font-size: 13px;
  font-weight: 650;
  white-space: normal;
  transition:
    transform 180ms ease,
    box-shadow 180ms ease,
    background-color 180ms ease,
    border-color 180ms ease;
}
.pricing-card--gold :deep(.pricing-continue-button) {
  border-color: var(--public-gold);
  background: var(--public-gold);
  color: var(--public-on-gold);
}
.pricing-card--gold :deep(.pricing-continue-button:not(:disabled):hover) {
  border-color: color-mix(in srgb, var(--public-gold) 88%, var(--public-text));
  background: color-mix(in srgb, var(--public-gold) 88%, var(--public-text));
  box-shadow: 0 5px 14px color-mix(in srgb, var(--public-gold) 22%, transparent);
}
.pricing-card:not(.pricing-card--gold)
  .pricing-price-entry
  :deep(.pricing-continue-button:not(:disabled):hover) {
  border-color: var(--public-accent-hover);
  background: var(--public-accent-hover);
  color: var(--public-on-accent);
  transform: translateY(-1px);
}
.pricing-price-entry :deep(.pricing-continue-button:focus-visible) {
  outline: 3px solid var(--pricing-plan-accent);
  outline-offset: 3px;
}
.pricing-checkout-pending {
  color: var(--public-muted);
  font-size: 11px;
  line-height: 1.5;
}
.checkout-gold-link {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.checkout-gold-link select {
  width: 100%;
  min-height: 42px;
  padding: 8px 10px;
  color: var(--public-text);
  background: var(--public-surface);
  border: 1px solid var(--public-control-border);
  border-radius: 8px;
}
.checkout-gold-link select:focus-visible {
  outline: 3px solid var(--public-accent);
  outline-offset: 2px;
}
.checkout-panel {
  display: grid;
  gap: 16px;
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
  padding-top: 17px;
}
.pricing-benefits h3 {
  margin: 0 0 16px;
  color: var(--public-muted);
  font-size: 10px;
  font-weight: 750;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}
.pricing-benefits ul {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: 15px;
}
.pricing-benefits li {
  min-width: 0;
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  gap: 10px;
  align-items: start;
}
.pricing-benefits li > i {
  margin-top: 2px;
  color: var(--pricing-plan-accent);
  font-size: 14px;
}
.pricing-benefit-copy {
  min-width: 0;
  display: grid;
  gap: 3px;
}
.pricing-benefit-summary {
  min-width: 0;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 3px 8px;
}
.pricing-benefit-summary strong {
  flex: 1 1 auto;
}
.pricing-benefit-copy strong {
  color: var(--public-text);
  font-size: 12px;
  font-weight: 630;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.pricing-benefit-copy small {
  color: var(--public-muted);
  font-size: 11px;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.pricing-benefit-copy .pricing-benefit-value {
  flex: 0 1 auto;
  color: var(--pricing-plan-accent);
  font-size: 12px;
  font-weight: 600;
  text-align: right;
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
.pricing-catalog-note {
  margin: 30px auto 0;
  text-align: center;
  color: var(--public-muted);
  font-size: 12px;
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
    border-color: color-mix(
      in srgb,
      var(--pricing-plan-accent, var(--public-accent)) 44%,
      var(--public-border)
    );
    box-shadow: 0 14px 34px color-mix(in srgb, var(--public-text) 9%, transparent);
  }
}
@media (max-width: 1180px) {
  .pricing-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
  }
}
@media (max-width: 820px) {
  .pricing-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 15px;
  }
}
@media (max-width: 700px) {
  :global(.pricing-main.public-section) {
    padding-top: 14px;
    padding-bottom: 40px;
  }
  .pricing-heading {
    margin-bottom: 16px;
  }
  .pricing-heading p {
    font-size: 14px;
    line-height: 1.65;
  }
  .pricing-card :deep(.p-card-content) {
    padding: 18px 20px 20px;
  }
  .pricing-price-block {
    min-height: 0;
  }
}
@media (max-width: 480px) {
  .pricing-heading {
    margin-bottom: 20px;
  }
  .pricing-plan-title-row h2 {
    font-size: 21px;
  }
  .pricing-card :deep(.p-card-content) {
    padding: 16px 18px 18px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .pricing-card:hover,
  .pricing-card:not(.pricing-card--gold)
    .pricing-price-entry
    :deep(.pricing-continue-button:not(:disabled):hover) {
    transform: none !important;
  }
  .pricing-card--gold :deep(.pricing-continue-button:not(:disabled):hover) {
    transform: none !important;
  }
  .plan-pricing-page *,
  .plan-pricing-page *::before,
  .plan-pricing-page *::after {
    scroll-behavior: auto !important;
    animation: none !important;
    transition: none !important;
  }
}
</style>
