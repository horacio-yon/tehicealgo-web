<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Dialog from 'primevue/dialog'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { useRoute, useRouter } from 'vue-router'
import { useLocale } from '../i18n.js'
import { useTheme } from '../theme.js'
import { useAuthStore } from '../stores/auth.js'
import { catalogService } from '../services/catalog.js'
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
} from '../services/checkout.js'
import { openCulqiCardCheckout } from '../services/culqiCheckout.js'
import {
  planBenefitValue,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceState,
  planPriceValue,
  planPricingState,
} from '../services/planPricing.js'

const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const plans = ref([])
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
  return planBillingModeLabel(mode, t)
}

function benefitValue(benefit) {
  return planBenefitValue(benefit, locale.value, t)
}

function planTone(plan) {
  const key = String(plan?.key || '').toLowerCase()
  if (key === 'guest' || key === 'invitado') return 'guest'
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

function planDescription(plan) {
  if (typeof plan?.description === 'string' && plan.description.trim()) {
    return plan.description
  }

  const descriptions = {
    guest: 'plan.description.guest',
    invitado: 'plan.description.guest',
    gold: 'plan.description.gold',
    platinum: 'plan.description.platinum',
  }
  const descriptionKey = descriptions[String(plan?.key || '').toLowerCase()]
  return descriptionKey ? t(descriptionKey) : ''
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
    const availability = await catalogService.planAvailability()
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
  try {
    idempotencyKey = resolveCheckoutIdempotencyKey({
      priceId: purchase.price.id,
      savedAttempt: stored,
      activeKey: activeIdempotencyKey,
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
    idempotency_key: idempotencyKey,
    attempt_uuid: stored?.price_id === purchase.price.id ? stored.attempt_uuid : null,
  }
  const payload = checkoutPayload(
    purchase.price.id,
    'card',
    idempotencyKey,
    token,
    purchase.action,
    purchase.goldLink,
  )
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
  if (!allPrices().some(({ price }) => isCardCheckoutAvailable(price))) {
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
    <nav class="pricing-nav pricing-wrap" :aria-label="t('Navigation')">
      <a class="pricing-brand" href="/" aria-label="Manage Template home"
        ><span aria-hidden="true">m.</span> Manage Template</a
      >
      <div class="pricing-controls">
        <div class="pricing-languages" role="group" :aria-label="t('Language')">
          <button
            v-for="language in ['es', 'en']"
            :key="language"
            type="button"
            :aria-pressed="locale === language"
            @click="setLocale(language)"
          >
            {{ language.toUpperCase() }}
          </button>
        </div>
        <Button
          text
          rounded
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
          @click="toggleTheme"
        />
        <a class="pricing-back-link" href="/catalog">{{ t('Collection') }}</a>
      </div>
    </nav>

    <main class="pricing-wrap pricing-main" aria-labelledby="pricing-title">
      <section class="pricing-section" :aria-label="t('Public plans')">
        <header class="pricing-heading">
          <span class="pricing-eyebrow">{{ t('pricing.eyebrow') }}</span>
          <h1 id="pricing-title">{{ t('pricing.headline') }}</h1>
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
                  <p v-if="planDescription(plan)" class="pricing-plan-description">
                    {{ planDescription(plan) }}
                  </p>
                </div>
              </header>

              <section class="pricing-price-block" :aria-label="t('Plan price')">
                <strong v-if="priceState(plan) === 'free_reference'" class="pricing-price-status">{{
                  t('Free reference')
                }}</strong>
                <strong v-else-if="priceState(plan) === 'pending'" class="pricing-price-status">{{
                  t('Price pending')
                }}</strong>
                <div v-else class="pricing-price-list">
                  <article v-for="price in plan.prices" :key="price.id" class="pricing-price-entry">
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
                    <small
                      v-if="!isCardCheckoutAvailable(price)"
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
    </main>

    <Dialog
      v-model:visible="checkoutVisible"
      modal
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
          <i class="pi pi-shield" aria-hidden="true"></i
          >{{
            t('Card details are entered in Culqi Checkout and are not sent to Manage Template.')
          }}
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

    <footer class="pricing-footer pricing-wrap">
      <a href="/">Manage Template</a>
      <span>{{
        t('Prices, billing mode and periods are shown as recorded in the plan catalog.')
      }}</span>
    </footer>
  </div>
</template>

<style scoped>
.plan-pricing-page {
  --pricing-muted-color: var(--app-text-muted, var(--p-text-muted-color));
  --pricing-brand-accent: var(--p-primary-800);
  --pricing-action-background: var(--p-primary-800);
  --pricing-action-hover-background: var(--p-primary-900);
  --pricing-action-foreground: var(--p-surface-0);
  --pricing-gold-accent: #826536;
  --pricing-gold-on-accent: #fff;
  --pricing-gold-surface: color-mix(
    in srgb,
    var(--pricing-gold-accent) 5%,
    var(--app-surface-card, var(--p-content-background))
  );
  --pricing-gold-border: color-mix(
    in srgb,
    var(--pricing-gold-accent) 28%,
    var(--p-content-border-color)
  );
  --pricing-platinum-accent: #706780;
  --pricing-platinum-surface: color-mix(
    in srgb,
    var(--pricing-platinum-accent) 5%,
    var(--app-surface-card, var(--p-content-background))
  );
  --pricing-platinum-border: color-mix(
    in srgb,
    var(--pricing-platinum-accent) 25%,
    var(--p-content-border-color)
  );
  min-height: 100vh;
  min-height: 100svh;
  display: flex;
  flex-direction: column;
  background: var(--app-page-background, var(--p-surface-50));
  color: var(--p-text-color);
}
:global([data-theme='dark']) .plan-pricing-page {
  --pricing-brand-accent: var(--p-primary-300);
  --pricing-action-background: var(--p-primary-400);
  --pricing-action-hover-background: var(--p-primary-300);
  --pricing-action-foreground: var(--p-surface-950);
  --pricing-gold-accent: #d9c18e;
  --pricing-gold-on-accent: #23231f;
  --pricing-gold-surface: color-mix(
    in srgb,
    var(--pricing-gold-accent) 8%,
    var(--app-surface-card, var(--p-surface-900))
  );
  --pricing-gold-border: color-mix(
    in srgb,
    var(--pricing-gold-accent) 33%,
    var(--p-content-border-color)
  );
  --pricing-platinum-accent: #c8bfd9;
  --pricing-platinum-surface: color-mix(
    in srgb,
    var(--pricing-platinum-accent) 7%,
    var(--app-surface-card, var(--p-surface-900))
  );
  --pricing-platinum-border: color-mix(
    in srgb,
    var(--pricing-platinum-accent) 29%,
    var(--p-content-border-color)
  );
}
.pricing-wrap {
  width: min(1240px, calc(100% - 48px));
  margin-inline: auto;
}
.pricing-nav {
  min-height: 78px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  border-bottom: 1px solid var(--p-content-border-color);
}
.pricing-brand {
  display: inline-flex;
  align-items: center;
  gap: 11px;
  color: var(--p-text-color);
  font-size: 14px;
  font-weight: 700;
  text-decoration: none;
}
.pricing-brand > span {
  color: var(--pricing-brand-accent);
  font:
    700 33px/1 Georgia,
    serif;
  letter-spacing: -0.08em;
}
.pricing-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}
.pricing-languages {
  display: flex;
  gap: 2px;
}
.pricing-languages button {
  min-height: 36px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: var(--pricing-muted-color);
  padding: 7px 9px;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
  transition:
    color 200ms ease,
    background-color 200ms ease;
}
.pricing-languages button:hover {
  background: color-mix(in srgb, var(--p-primary-color) 7%, transparent);
  color: var(--p-text-color);
}
.pricing-languages button[aria-pressed='true'] {
  color: var(--pricing-brand-accent);
  font-weight: 700;
}
.pricing-controls :deep(.p-button) {
  width: 38px;
  height: 38px;
  color: var(--pricing-muted-color);
}
.pricing-controls :deep(.p-button:hover) {
  color: var(--p-text-color);
}
.pricing-back-link {
  color: var(--pricing-brand-accent);
  font-size: 13px;
  font-weight: 650;
  text-decoration: none;
  transition: color 180ms ease;
}
.pricing-back-link:hover,
.pricing-footer a:hover {
  color: var(--pricing-brand-accent);
}
.pricing-languages button:focus-visible,
.pricing-back-link:focus-visible,
.pricing-brand:focus-visible,
.pricing-controls :deep(.p-button:focus-visible) {
  outline: 3px solid var(--pricing-brand-accent);
  outline-offset: 3px;
}
.pricing-main {
  flex: 1 0 auto;
  flex-direction: column;
  align-items: stretch;
  justify-content: flex-start;
  padding-block: clamp(64px, 8vw, 104px) 78px;
}
.pricing-section {
  width: 100%;
  min-width: 0;
}
.pricing-heading {
  max-width: 780px;
  margin: 0 auto 56px;
  text-align: center;
}
.pricing-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 9px;
  color: var(--pricing-muted-color);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.16em;
  line-height: 1.4;
  text-transform: uppercase;
}
.pricing-eyebrow::before {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--pricing-brand-accent);
  content: '';
}
.pricing-heading h1 {
  margin: 17px 0 17px;
  font-size: clamp(38px, 5vw, 52px);
  font-weight: 680;
  line-height: 1.03;
  letter-spacing: -0.06em;
  text-wrap: balance;
}
.pricing-heading p {
  max-width: 620px;
  margin: 0 auto;
  color: var(--pricing-muted-color);
  font-size: 16px;
  line-height: 1.7;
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
  color: var(--pricing-muted-color);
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
  color: var(--pricing-brand-accent);
}
.pricing-message :deep(.pricing-inline-action:focus-visible) {
  outline: 3px solid var(--pricing-brand-accent);
  outline-offset: 3px;
}
.pricing-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  gap: 20px;
}
.pricing-card {
  position: relative;
  min-width: 0;
  height: 100%;
  overflow: hidden;
  border: 1px solid var(--p-content-border-color);
  border-radius: 18px;
  background: var(--app-surface-card, var(--p-content-background));
  box-shadow: 0 3px 18px color-mix(in srgb, var(--p-text-color) 4%, transparent);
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
.pricing-card--guest {
  --pricing-plan-accent: var(--pricing-brand-accent);
  --pricing-plan-surface: var(--app-surface-card, var(--p-content-background));
  --pricing-plan-border: var(--p-content-border-color);
}
.pricing-card--standard {
  --pricing-plan-accent: var(--pricing-brand-accent);
  --pricing-plan-surface: var(--app-surface-card, var(--p-content-background));
  --pricing-plan-border: var(--p-content-border-color);
}
.pricing-card--gold {
  --pricing-plan-accent: var(--pricing-gold-accent);
  --pricing-plan-surface: var(--pricing-gold-surface);
  --pricing-plan-border: var(--pricing-gold-border);
  background: var(--pricing-plan-surface);
}
.pricing-card--platinum {
  --pricing-plan-accent: var(--pricing-platinum-accent);
  --pricing-plan-surface: var(--pricing-platinum-surface);
  --pricing-plan-border: var(--pricing-platinum-border);
  background: var(--pricing-plan-surface);
}
.pricing-card--gold,
.pricing-card--platinum {
  border-color: var(--pricing-plan-border);
}
.pricing-card :deep(.p-card-body) {
  height: 100%;
  padding: 0;
}
.pricing-card :deep(.p-card-content) {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 29px 28px 27px;
}
.pricing-card-heading {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding-bottom: 21px;
  border-bottom: 1px solid var(--p-content-border-color);
}
.pricing-plan-icon {
  width: 48px;
  height: 48px;
  display: grid;
  place-items: center;
  border: 1px solid
    color-mix(in srgb, var(--pricing-plan-accent) 24%, var(--p-content-border-color));
  border-radius: 14px;
  background: color-mix(
    in srgb,
    var(--pricing-plan-accent) 9%,
    var(--app-surface-card, var(--p-content-background))
  );
  color: var(--pricing-plan-accent);
}
.pricing-plan-icon .pi {
  font-size: 18px;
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
  background: var(--app-surface-card, var(--p-content-background));
  color: var(--pricing-plan-accent);
  font-size: 10px;
  font-weight: 700;
}
.pricing-plan-description {
  margin: 8px 0 0;
  color: var(--pricing-muted-color);
  font-size: 12px;
  line-height: 1.55;
  text-wrap: pretty;
}
.pricing-price-block {
  min-height: 155px;
  display: flex;
  flex-direction: column;
  padding: 22px 0 20px;
  border-bottom: 1px solid var(--p-content-border-color);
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
  gap: 18px;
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
  color: var(--pricing-muted-color);
  font-size: 12px;
  line-height: 1.5;
}
.pricing-price-details > span {
  color: var(--p-text-color);
  font-weight: 550;
}
.pricing-price-details small {
  color: var(--pricing-muted-color);
  font-size: 11px;
}
.pricing-price-entry :deep(.pricing-continue-button) {
  width: 100%;
  min-height: 48px;
  justify-content: center;
  margin-top: 7px;
  border-radius: 11px;
  border-color: var(--pricing-action-background);
  background: var(--pricing-action-background);
  color: var(--pricing-action-foreground);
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
  border-color: var(--pricing-gold-accent);
  background: var(--pricing-gold-accent);
  color: var(--pricing-gold-on-accent);
}
.pricing-card--gold :deep(.pricing-continue-button:not(:disabled):hover) {
  border-color: color-mix(in srgb, var(--pricing-gold-accent) 88%, var(--p-text-color));
  background: color-mix(in srgb, var(--pricing-gold-accent) 88%, var(--p-text-color));
  box-shadow: 0 5px 14px color-mix(in srgb, var(--pricing-gold-accent) 22%, transparent);
}
.pricing-card:not(.pricing-card--gold)
  .pricing-price-entry
  :deep(.pricing-continue-button:not(:disabled):hover) {
  border-color: var(--pricing-action-hover-background);
  background: var(--pricing-action-hover-background);
  color: var(--pricing-action-foreground);
  transform: translateY(-1px);
}
.pricing-price-entry :deep(.pricing-continue-button:focus-visible) {
  outline: 3px solid var(--pricing-plan-accent);
  outline-offset: 3px;
}
.pricing-checkout-pending {
  color: var(--pricing-muted-color);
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
  color: var(--p-text-color);
  background: var(--app-surface-card, var(--p-content-background));
  border: 1px solid var(--p-content-border-color);
  border-radius: 8px;
}
.checkout-gold-link select:focus-visible {
  outline: 3px solid var(--pricing-brand-accent);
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
  color: var(--app-text-muted, var(--p-text-muted-color));
  font-size: 12px;
}
.checkout-security-note {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  margin: 0;
  color: var(--app-text-muted, var(--p-text-muted-color));
  font-size: 12px;
  line-height: 1.55;
}
.checkout-security-note i {
  color: var(--p-primary-800);
}
:global([data-theme='dark']) .checkout-security-note i {
  color: var(--p-primary-300);
}
.checkout-progress {
  display: flex;
  align-items: center;
  gap: 12px;
  color: var(--app-text-muted, var(--p-text-muted-color));
  font-size: 12px;
}
.checkout-progress :deep(.p-progressspinner) {
  width: 24px;
  height: 24px;
}
.checkout-action {
  width: 100%;
  border-color: var(--p-primary-800);
  background: var(--p-primary-800);
  color: var(--p-surface-0);
}
.checkout-action:not(:disabled):hover {
  border-color: var(--p-primary-900);
  background: var(--p-primary-900);
}
.checkout-action:focus-visible {
  outline: 3px solid var(--p-primary-800);
  outline-offset: 3px;
}
:global([data-theme='dark']) .checkout-action {
  border-color: var(--p-primary-400);
  background: var(--p-primary-400);
  color: var(--p-surface-950);
}
:global([data-theme='dark']) .checkout-action:not(:disabled):hover {
  border-color: var(--p-primary-300);
  background: var(--p-primary-300);
}
:global([data-theme='dark']) .checkout-action:focus-visible {
  outline-color: var(--p-primary-300);
}
.checkout-cancel {
  justify-self: center;
}
.pricing-benefits {
  flex: 1;
  padding-top: 21px;
}
.pricing-benefits h3 {
  margin: 0 0 16px;
  color: var(--pricing-muted-color);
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
  color: var(--p-text-color);
  font-size: 12px;
  font-weight: 630;
  line-height: 1.45;
  overflow-wrap: anywhere;
}
.pricing-benefit-copy small {
  color: var(--pricing-muted-color);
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
  color: var(--pricing-muted-color);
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
  border-top: 1px solid var(--p-content-border-color);
  color: var(--pricing-muted-color);
  font-size: 12px;
  line-height: 1.55;
  text-align: center;
}
.pricing-footnote .pi {
  flex: 0 0 auto;
  margin-top: 2px;
  color: var(--pricing-brand-accent);
}
.pricing-footer {
  position: static;
  inset: auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px 24px;
  flex-wrap: wrap;
  margin-top: auto;
  padding-block: 22px 26px;
  border-top: 1px solid var(--p-content-border-color);
  color: var(--pricing-muted-color);
  font-size: 11px;
  line-height: 1.55;
}
.pricing-footer a {
  color: var(--pricing-brand-accent);
  font-weight: 700;
  text-decoration: none;
  transition: color 180ms ease;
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
      var(--pricing-plan-accent, var(--p-primary-color)) 44%,
      var(--p-content-border-color)
    );
    box-shadow: 0 14px 34px color-mix(in srgb, var(--p-text-color) 9%, transparent);
  }
}
@media (max-width: 1180px) {
  .pricing-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 18px;
  }
}
@media (max-width: 980px) {
  .pricing-main {
    padding-top: 68px;
  }
}
@media (max-width: 820px) {
  .pricing-grid {
    grid-template-columns: minmax(0, 1fr);
    gap: 15px;
  }
}
@media (max-width: 700px) {
  .pricing-wrap {
    width: min(100% - 32px, 540px);
  }
  .pricing-nav {
    min-height: 68px;
  }
  .pricing-controls {
    gap: 7px;
  }
  .pricing-main {
    padding-block: 51px 58px;
  }
  .pricing-heading {
    margin-bottom: 37px;
  }
  .pricing-heading h1 {
    font-size: clamp(36px, 10vw, 48px);
  }
  .pricing-heading p {
    font-size: 14px;
    line-height: 1.65;
  }
  .pricing-card :deep(.p-card-content) {
    padding: 25px 24px 24px;
  }
  .pricing-price-block {
    min-height: 0;
  }
  .pricing-footer {
    align-items: flex-start;
    flex-direction: column;
    padding-block: 20px 24px;
  }
}
@media (max-width: 480px) {
  .pricing-nav {
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 12px;
    padding-block: 14px;
  }
  .pricing-controls {
    width: 100%;
    justify-content: space-between;
  }
  .pricing-heading {
    margin-bottom: 31px;
  }
  .pricing-heading h1 {
    margin-top: 14px;
    font-size: clamp(36px, 10.5vw, 45px);
  }
  .pricing-eyebrow {
    font-size: 10px;
  }
  .pricing-plan-title-row h2 {
    font-size: 21px;
  }
  .pricing-card :deep(.p-card-content) {
    padding: 22px 20px 22px;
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
