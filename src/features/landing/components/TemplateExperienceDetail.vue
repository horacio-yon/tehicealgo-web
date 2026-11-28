<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import HostedCheckout from '@/shared/components/HostedCheckout.vue'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import { hostedOption } from '@/shared/services/hostedCheckout.js'
import { useRouter } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import {
  checkoutTemplateAttempt,
  checkoutTemplateStart,
  createCheckoutIdempotencyKey,
  pricingPath,
  readTemplateCheckoutAttempt,
  saveTemplateCheckoutAttempt,
  clearTemplateCheckoutAttempt,
  templateCheckoutMethodAvailable,
  templateCheckoutPayload,
} from '@/shared/services/checkout.js'
import { openCulqiCardCheckout, openCulqiOrderCheckout } from '@/shared/services/culqiCheckout.js'
import { guestService } from '@/shared/services/guest.js'
import {
  templateExperienceRuleState,
  templateExperienceSections,
  templateExperienceState,
  templateExperienceValue,
} from '../services/templateExperience.js'

const props = defineProps({ template: { type: Object, required: true } })
const emit = defineEmits(['close'])
const { t, locale } = useLocale()
const router = useRouter()
const auth = useAuthStore()
const experience = ref(null)
const experienceTitle = ref(null)
const selectedPlanKey = ref('')
const paymentSection = ref(null)
const loading = ref(false)
const error = ref('')
const createError = ref('')
const creating = ref(false)
const purchaseState = ref('idle')
const purchaseError = ref('')
const purchaseAttempt = ref(null)
const creatingAttempt = ref(false)
const openingCheckout = ref(false)
const checkoutBusy = computed(() => creatingAttempt.value || openingCheckout.value)
const offers = computed(() => experience.value?.purchase_offers || [])
const confirmedPurchase = computed(
  () =>
    purchaseState.value === 'succeeded' &&
    purchaseAttempt.value?.status === 'succeeded' &&
    purchaseAttempt.value?.purchase_confirmed === true,
)
const hasTemplateAccess = computed(
  () => confirmedPurchase.value || purchaseState.value === 'already_access',
)
const headlineOffer = computed(() => {
  if (confirmedPurchase.value) {
    const purchasedPriceId = Number(purchaseAttempt.value?.template_price_id)
    const purchasedOffer = offers.value.find(
      (offer) => Number(offer.template_price_id) === purchasedPriceId,
    )
    if (purchasedOffer) return purchasedOffer
  }
  return offers.value.find((offer) => offerMethods(offer).length) || offers.value[0] || null
})
const headlinePurchaseAvailable = computed(() =>
  Boolean(
    !hasTemplateAccess.value && headlineOffer.value && offerMethods(headlineOffer.value).length,
  ),
)
const detailValue = computed(() => {
  const template = experience.value?.template
  const description = template?.description?.trim()
  const identity = [template?.name, template?.slug]
    .filter(Boolean)
    .map((value) => value.trim().toLocaleLowerCase())
  return description && !identity.includes(description.toLocaleLowerCase())
    ? description
    : t('gift.detail.value')
})
const activePurchasePriceId = ref(null)
const culqiPublicKey = import.meta.env?.VITE_CULQI_PUBLIC_KEY || ''
let pollTimer = null
let pollRequestToken = null
let checkoutInstance = null
let checkoutSession = null
let activeIdempotencyKey = null
let contextGeneration = 0
let submitRequestToken = null
let openRequestToken = null
let loadSequence = 0
const returnPath = computed(() => `/catalog?template=${encodeURIComponent(props.template.slug)}`)
const sections = computed(() => templateExperienceSections(experience.value, selectedPlanKey.value))
const selectedPlan = computed(() => sections.value.selectedPlan)
const planOptions = computed(() =>
  (experience.value?.plans || []).map((plan) => ({ label: plan.name, value: plan.key })),
)
const state = computed(() =>
  templateExperienceState({
    loading: loading.value,
    error: error.value,
    plans: experience.value?.plans,
  }),
)
function displayPrice(price) {
  return t(formatPrice(price, locale.value === 'es' ? 'es-PE' : 'en-US'))
}

function captureContext() {
  return {
    generation: contextGeneration,
    userId: auth.user?.id ?? null,
    templateId: Number(props.template.id),
    slug: props.template.slug,
  }
}

function isCurrentContext(context) {
  return Boolean(
    context &&
    context.generation === contextGeneration &&
    context.userId === (auth.user?.id ?? null) &&
    context.templateId === Number(props.template.id) &&
    context.slug === props.template.slug,
  )
}

function invalidateContext() {
  contextGeneration += 1
  loadSequence += 1
  clearPoll()
  pollRequestToken = null
  submitRequestToken = null
  openRequestToken = null
  creatingAttempt.value = false
  openingCheckout.value = false
  checkoutSession = null
  checkoutInstance?.close?.()
  checkoutInstance = null
  activeIdempotencyKey = null
  purchaseState.value = 'idle'
  purchaseError.value = ''
  purchaseAttempt.value = null
  activePurchasePriceId.value = null
  loading.value = false
  error.value = ''
  experience.value = null
}

function valueFor(rule) {
  return templateExperienceValue(rule, locale.value, t)
}

function iconFor(rule) {
  return typeof rule.icon === 'string' && /^pi pi-[a-z0-9-]+$/.test(rule.icon)
    ? rule.icon
    : 'pi pi-sparkles'
}

async function focusExperienceTitle() {
  await nextTick()
  experienceTitle.value?.focus?.({ preventScroll: true })
}

function comparePlans() {
  router.push(pricingPath(`/catalog?template=${encodeURIComponent(props.template.slug)}`))
}

async function scrollToPayment() {
  await nextTick()
  if (!paymentSection.value) return
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  paymentSection.value.scrollIntoView({
    behavior: reducedMotion ? 'instant' : 'smooth',
    block: 'start',
  })
  paymentSection.value.focus({ preventScroll: true })
}

function offerMethods(offer) {
  return ['card', 'qr'].filter((method) => templateCheckoutMethodAvailable(offer, method))
}

function statusBelongsTo(offer) {
  const activeId = Number(activePurchasePriceId.value ?? purchaseAttempt.value?.template_price_id)
  return Boolean(activeId && activeId === Number(offer.template_price_id))
}

function canStartMethod(offer, method) {
  if (
    hasTemplateAccess.value ||
    checkoutBusy.value ||
    ['pending', 'processing', 'tokenizing'].includes(purchaseState.value)
  )
    return false
  if (purchaseState.value !== 'resume') return true
  return (
    Number(purchaseAttempt.value?.template_price_id) === Number(offer.template_price_id) &&
    purchaseAttempt.value?.payment_method === method
  )
}

function orderExpirationLabel(value) {
  if (typeof value !== 'string') return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function rightsFor(offer) {
  return [
    offer.rights?.customize && t('Customize'),
    offer.rights?.publish && t('Publish'),
    offer.rights?.download && t('Download'),
  ].filter(Boolean)
}

const headlineRights = computed(() => (headlineOffer.value ? rightsFor(headlineOffer.value) : []))

function clearPoll() {
  if (pollTimer) clearTimeout(pollTimer)
  pollTimer = null
}

function rememberAttempt(attempt, context) {
  if (isCurrentContext(context) && context.userId && attempt?.uuid) {
    saveTemplateCheckoutAttempt(context.userId, context.templateId, {
      template_price_id: Number(attempt.template_price_id),
      payment_method: attempt.payment_method,
      idempotency_key: attempt.idempotency_key,
      attempt_uuid: attempt.uuid,
    })
  }
}

function applyAttempt(attempt, context) {
  if (
    !isCurrentContext(context) ||
    Number(attempt?.template_id) !== context.templateId ||
    !attempt?.uuid
  )
    return false

  purchaseAttempt.value = attempt
  activePurchasePriceId.value = Number(attempt.template_price_id) || null
  rememberAttempt(attempt, context)

  if (attempt.status === 'succeeded' && attempt.purchase_confirmed === true) {
    purchaseState.value = 'succeeded'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    return true
  }
  if (attempt.status === 'expired' && attempt.terminal_confirmed === true) {
    purchaseState.value = 'expired'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    return true
  }
  if (attempt.status === 'failed' && attempt.terminal_confirmed === true) {
    purchaseState.value = 'failed'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    return true
  }

  purchaseState.value = 'pending'
  schedulePoll(attempt.uuid, 4500, context)
  return true
}

function schedulePoll(uuid, delay = 4500, context = captureContext()) {
  clearPoll()
  if (!uuid || !context.userId || !isCurrentContext(context) || purchaseState.value === 'succeeded')
    return
  pollTimer = setTimeout(() => refreshAttempt(uuid, context), delay)
}

async function refreshAttempt(uuid, context = captureContext()) {
  if (!uuid || !context.userId || !isCurrentContext(context)) return
  if (pollRequestToken && isCurrentContext(pollRequestToken.context)) return
  const requestToken = { context, uuid }
  pollRequestToken = requestToken
  try {
    const attempt = await checkoutTemplateAttempt(uuid)
    if (
      !isCurrentContext(context) ||
      attempt?.uuid !== uuid ||
      Number(attempt?.template_id) !== context.templateId ||
      (purchaseAttempt.value?.uuid && purchaseAttempt.value.uuid !== uuid)
    )
      return
    if (applyAttempt(attempt, context)) purchaseError.value = ''
  } catch (failure) {
    if (
      isCurrentContext(context) &&
      pollRequestToken === requestToken &&
      (!purchaseAttempt.value?.uuid || purchaseAttempt.value.uuid === uuid)
    ) {
      purchaseError.value = t(failure.message)
      schedulePoll(uuid, 8000, context)
    }
  } finally {
    if (pollRequestToken === requestToken) pollRequestToken = null
  }
}

async function restoreAttempt(context = captureContext()) {
  if (!context.userId || !isCurrentContext(context)) return
  const saved = readTemplateCheckoutAttempt(context.userId, context.templateId)
  if (!saved) return
  if (!isCurrentContext(context)) return
  activePurchasePriceId.value = Number(saved.template_price_id) || null
  activeIdempotencyKey = saved.idempotency_key
  if (saved.attempt_uuid) {
    purchaseState.value = 'pending'
    await refreshAttempt(saved.attempt_uuid, context)
    return
  }
  // A card token is deliberately never stored. If the POST response was lost,
  // recollecting a token with this same key lets Laravel recover the attempt.
  purchaseState.value = 'resume'
  purchaseAttempt.value = {
    template_price_id: saved.template_price_id,
    payment_method: saved.payment_method,
    idempotency_key: saved.idempotency_key,
    uuid: null,
  }
}

function signInForPurchase() {
  router.push({ path: '/login', query: { redirect: returnPath.value } })
}

function nextIdempotencyKey(method, offer, context = captureContext()) {
  const saved = context.userId
    ? readTemplateCheckoutAttempt(context.userId, context.templateId)
    : null
  if (
    saved &&
    saved.template_price_id === Number(offer.template_price_id) &&
    saved.payment_method === method
  ) {
    activeIdempotencyKey = saved.idempotency_key
    return saved.idempotency_key
  }
  activeIdempotencyKey = createCheckoutIdempotencyKey()
  return activeIdempotencyKey
}

async function submitAttempt(offer, method, sourceId = null, context = captureContext()) {
  if (
    hasTemplateAccess.value ||
    !context.userId ||
    !isCurrentContext(context) ||
    checkoutBusy.value
  )
    return
  const idempotencyKey = activeIdempotencyKey || nextIdempotencyKey(method, offer, context)
  if (!idempotencyKey) return

  saveTemplateCheckoutAttempt(context.userId, context.templateId, {
    template_price_id: Number(offer.template_price_id),
    payment_method: method,
    idempotency_key: idempotencyKey,
    attempt_uuid: null,
  })

  const requestToken = Symbol('template-checkout-submit')
  submitRequestToken = requestToken
  creatingAttempt.value = true
  purchaseState.value = 'processing'
  purchaseError.value = ''
  try {
    const payload = templateCheckoutPayload(
      offer.template_price_id,
      method,
      idempotencyKey,
      sourceId,
    )
    const attempt = await checkoutTemplateStart(context.templateId, payload)
    if (!isCurrentContext(context) || submitRequestToken !== requestToken) return
    if (!attempt?.uuid) throw new Error('The payment attempt could not be recovered.')
    if (!applyAttempt(attempt, context))
      throw new Error('The payment attempt belongs to another template.')
    if (method === 'qr' && attempt.status !== 'succeeded' && attempt.order_id) {
      await openOrder(attempt, context)
    }
  } catch (failure) {
    if (!isCurrentContext(context) || submitRequestToken !== requestToken) return
    if (
      failure.status === 422 &&
      failure.message === 'This template is already available in your purchases.'
    ) {
      clearPoll()
      clearTemplateCheckoutAttempt(context.userId, context.templateId)
      activeIdempotencyKey = null
      purchaseAttempt.value = null
      activePurchasePriceId.value = null
      purchaseState.value = 'already_access'
      purchaseError.value = ''
      return
    }
    purchaseState.value = 'error'
    purchaseError.value =
      failure.status === 409
        ? t('This offer changed. Refresh the template offer before paying.')
        : t(failure.message)
    if (failure.status === 409) {
      clearTemplateCheckoutAttempt(context.userId, context.templateId)
      activeIdempotencyKey = null
      await load(context)
    }
  } finally {
    if (submitRequestToken === requestToken) {
      submitRequestToken = null
      creatingAttempt.value = false
    }
  }
}

async function openCard(offer) {
  const context = captureContext()
  if (hasTemplateAccess.value) return
  if (!auth.user?.id) return signInForPurchase()
  if (purchaseState.value === 'pending' || checkoutBusy.value) return
  activePurchasePriceId.value = Number(offer.template_price_id) || null
  nextIdempotencyKey('card', offer, context)
  const formSession = Symbol('template-card')
  checkoutSession = formSession
  purchaseState.value = 'tokenizing'
  purchaseError.value = ''
  try {
    const instance = await openCulqiCardCheckout({
      publicKey: culqiPublicKey,
      price: { amount_minor: offer.amount_minor, currency: offer.currency },
      language: locale.value,
      isContextCurrent: () => checkoutSession === formSession && isCurrentContext(context),
      onToken: (token) => {
        if (checkoutSession !== formSession || !isCurrentContext(context)) return
        checkoutSession = null
        checkoutInstance = null
        void submitAttempt(offer, 'card', token, context)
      },
      onError: (message) => {
        if (checkoutSession !== formSession || !isCurrentContext(context)) return
        checkoutSession = null
        checkoutInstance = null
        purchaseState.value = 'error'
        purchaseError.value = t(message)
      },
    })
    if (!instance || checkoutSession !== formSession || !isCurrentContext(context)) {
      instance?.close?.()
      return
    }
    checkoutInstance = instance
  } catch (failure) {
    if (checkoutSession !== formSession || !isCurrentContext(context)) return
    checkoutSession = null
    purchaseState.value = 'error'
    purchaseError.value = t(failure.message)
  }
}

async function openOrder(attempt = purchaseAttempt.value, context = captureContext()) {
  if (!attempt?.order_id || !isCurrentContext(context) || openingCheckout.value) return
  const requestToken = Symbol('template-checkout-open')
  openRequestToken = requestToken
  openingCheckout.value = true
  try {
    const instance = await openCulqiOrderCheckout({
      publicKey: culqiPublicKey,
      orderId: attempt.order_id,
      price: { amount_minor: attempt.amount_minor, currency: attempt.currency },
      language: locale.value,
      isContextCurrent: () => isCurrentContext(context) && openRequestToken === requestToken,
      onStatusCheck: () => void refreshAttempt(attempt.uuid, context),
    })
    if (!instance) return
    if (!isCurrentContext(context) || openRequestToken !== requestToken) {
      instance.close?.()
      return
    }
    checkoutInstance = instance
  } catch (failure) {
    if (!isCurrentContext(context) || openRequestToken !== requestToken) return
    purchaseState.value = 'error'
    purchaseError.value = t(failure.message)
  } finally {
    if (openRequestToken === requestToken) {
      openRequestToken = null
      openingCheckout.value = false
    }
  }
}

async function startQr(offer) {
  if (!offer) return
  if (hasTemplateAccess.value) return
  if (!auth.user?.id) return signInForPurchase()
  if (purchaseState.value === 'pending' || checkoutBusy.value) return
  activePurchasePriceId.value = Number(offer.template_price_id) || null
  const context = captureContext()
  nextIdempotencyKey('qr', offer, context)
  await submitAttempt(offer, 'qr', null, context)
}

function retryPurchase() {
  if (purchaseState.value !== 'expired' && purchaseState.value !== 'failed') return
  purchaseAttempt.value = null
  purchaseState.value = 'idle'
  purchaseError.value = ''
  activeIdempotencyKey = null
}

function cancelCardCheckout() {
  checkoutSession = null
  checkoutInstance?.close?.()
  checkoutInstance = null
  purchaseState.value = 'idle'
}

async function load(context = captureContext()) {
  if (!isCurrentContext(context)) return
  const requestSequence = ++loadSequence
  const requestedSlug = context.slug
  const requestedLocale = locale.value
  loading.value = true
  error.value = ''
  experience.value = null
  try {
    const result = await catalogService.experience(requestedSlug, requestedLocale)
    if (
      !isCurrentContext(context) ||
      requestSequence !== loadSequence ||
      requestedLocale !== locale.value
    )
      return
    experience.value = result.data
    selectedPlanKey.value = result.data.plans?.[0]?.key || ''
  } catch (failure) {
    if (
      isCurrentContext(context) &&
      requestSequence === loadSequence &&
      requestedLocale === locale.value
    )
      error.value = failure.message
  } finally {
    if (
      isCurrentContext(context) &&
      requestSequence === loadSequence &&
      requestedLocale === locale.value
    )
      loading.value = false
  }
}

async function createGift() {
  if (
    creating.value ||
    props.template.is_premium ||
    !props.template.capabilities?.anonymous_guest_create
  )
    return
  creating.value = true
  createError.value = ''
  try {
    const result = await guestService.create(props.template.id, props.template.name)
    await router.push('/guest/projects/' + result.data.id)
  } catch (failure) {
    createError.value = failure.message
  } finally {
    creating.value = false
  }
}

onMounted(async () => {
  const context = captureContext()
  await load(context)
  if (isCurrentContext(context)) {
    await focusExperienceTitle()
    await restoreAttempt(context)
  }
})
onBeforeUnmount(() => {
  invalidateContext()
})
watch(
  () => [auth.user?.id ?? null, props.template.id, props.template.slug],
  async (current, previous) => {
    const templateChanged = current[1] !== previous[1] || current[2] !== previous[2]
    invalidateContext()
    const context = captureContext()
    await load(context)
    if (isCurrentContext(context)) {
      if (templateChanged) await focusExperienceTitle()
      await restoreAttempt(context)
    }
  },
)
watch(
  () => locale.value,
  () => void load(captureContext()),
)
</script>

<template>
  <section class="template-experience" aria-labelledby="experience-title" :aria-busy="loading">
    <div class="experience-topbar">
      <Button
        class="experience-back-button"
        :label="t('Back to collection')"
        icon="pi pi-arrow-left"
        text
        severity="secondary"
        @click="emit('close')"
      />
    </div>

    <div v-if="loading" class="experience-state" role="status" aria-live="polite">
      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i
      ><span>{{ t('Loading template experience...') }}</span>
    </div>
    <Message
      v-else-if="state === 'error'"
      severity="error"
      :closable="false"
      role="alert"
      class="experience-message"
    >
      <span>{{ t(error) }}</span>
      <Button :label="t('Try again')" icon="pi pi-refresh" text @click="load()" />
    </Message>

    <template v-else-if="experience">
      <header class="experience-hero">
        <div class="experience-copy">
          <Tag :value="t('gifts.gift')" icon="pi pi-gift" severity="info" />
          <h1 id="experience-title" ref="experienceTitle" tabindex="-1">
            {{ experience.template.name }}
          </h1>
          <p class="experience-lede">{{ detailValue }}</p>
          <div v-if="headlineOffer || hasTemplateAccess" class="experience-purchase-callout">
            <div v-if="!hasTemplateAccess" class="experience-purchase-price">
              <span>{{ t('gift.detail.priceLabel') }}</span>
              <strong>{{ displayPrice(headlineOffer) }}</strong>
            </div>
            <Button
              v-if="hasTemplateAccess"
              :label="t('Go to My purchases')"
              icon="pi pi-arrow-right"
              icon-pos="right"
              @click="router.push('/dashboard/purchases')"
            />
            <Button
              v-else-if="headlinePurchaseAvailable"
              :label="`${t('template.purchaseFor')} ${displayPrice(headlineOffer)}`"
              icon="pi pi-arrow-down"
              icon-pos="right"
              @click="scrollToPayment"
            />
            <Tag v-else :value="t('gift.detail.offerUnavailable')" severity="secondary" />
          </div>
          <section
            v-if="headlineOffer"
            class="experience-gift-includes"
            aria-labelledby="gift-includes-title"
          >
            <h2 id="gift-includes-title">{{ t('gift.detail.offerTitle') }}</h2>
            <p>{{ t('gift.detail.offerDescription') }}</p>
            <ul v-if="headlineRights.length">
              <li v-for="right in headlineRights" :key="right">
                <i class="pi pi-check" aria-hidden="true"></i><span>{{ right }}</span>
              </li>
            </ul>
            <p v-else>{{ t('No additional permissions') }}</p>
          </section>
          <Message v-else severity="secondary" :closable="false" class="experience-offer-note">
            {{ t('gift.detail.offerUnavailable') }}
          </Message>
          <ul
            v-if="sections.templateFeatures.length"
            class="experience-highlights"
            :aria-label="t('What this template supports')"
          >
            <li v-for="feature in sections.templateFeatures" :key="feature.key">
              <i :class="iconFor(feature)" aria-hidden="true"></i><span>{{ feature.label }}</span>
            </li>
          </ul>
          <div class="experience-actions">
            <Button
              v-if="!template.is_premium && template.capabilities?.anonymous_guest_create"
              :label="t('Create this gift')"
              icon="pi pi-arrow-up-right"
              icon-pos="right"
              :loading="creating"
              @click="createGift"
            />
            <Button
              :label="t('Compare plans')"
              icon="pi pi-sparkles"
              severity="secondary"
              outlined
              @click="comparePlans"
            />
          </div>
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
        </div>
        <figure class="experience-art">
          <PublicTemplateArtwork :template="template" variant="detail" />
        </figure>
      </header>

      <section
        v-if="template.is_premium || offers.length || hasTemplateAccess"
        class="individual-license"
        id="individual-license"
        ref="paymentSection"
        tabindex="-1"
        aria-labelledby="individual-license-title"
      >
        <div>
          <span class="experience-eyebrow">{{ t('gift.detail.purchaseLabel') }}</span>
          <h2 id="individual-license-title">{{ t('gift.detail.purchaseTitle') }}</h2>
          <p>{{ t('gift.detail.purchaseDescription') }}</p>
        </div>
        <Message
          v-if="hasTemplateAccess"
          severity="success"
          :closable="false"
          role="status"
          class="template-purchase-status"
        >
          <span>{{
            t(confirmedPurchase ? 'gift.detail.accessConfirmed' : 'gift.detail.alreadyAccess')
          }}</span>
          <Button
            :label="t('Go to My purchases')"
            icon="pi pi-arrow-right"
            icon-pos="right"
            text
            @click="router.push('/dashboard/purchases')"
          />
        </Message>
        <HostedCheckout
          v-if="!offers.length && !hasTemplateAccess"
          :price="{ template_price_id: 0 }"
          product="template"
          :template-id="Number(template.id)"
        />
        <div v-if="offers.length" class="individual-license-list">
          <Card
            v-for="offer in offers"
            :key="offer.template_price_id"
            class="individual-license-card"
          >
            <template #content>
              <strong>{{ displayPrice(offer) }}</strong>
              <ul v-if="rightsFor(offer).length" class="individual-license-rights">
                <li v-for="right in rightsFor(offer)" :key="right">
                  <i class="pi pi-check" aria-hidden="true"></i><span>{{ right }}</span>
                </li>
              </ul>
              <p v-else class="individual-license-empty-rights">
                {{ t('No additional permissions') }}
              </p>
              <HostedCheckout
                v-if="!hasTemplateAccess"
                :price="offer"
                product="template"
                :template-id="Number(template.id)"
              />
              <div
                v-if="offerMethods(offer).length && !hasTemplateAccess"
                class="template-purchase-methods"
              >
                <Button
                  v-if="offerMethods(offer).includes('card') && !hasTemplateAccess"
                  :label="auth.user ? t('Buy with card') : t('Sign in to buy')"
                  icon="pi pi-credit-card"
                  :disabled="!canStartMethod(offer, 'card')"
                  @click="auth.user ? openCard(offer) : signInForPurchase()"
                />
                <Button
                  v-if="offerMethods(offer).includes('qr') && !hasTemplateAccess"
                  :label="auth.user ? t('Pay by QR') : t('Sign in to buy')"
                  icon="pi pi-qrcode"
                  severity="secondary"
                  outlined
                  :disabled="!canStartMethod(offer, 'qr')"
                  @click="auth.user ? startQr(offer) : signInForPurchase()"
                />
              </div>
              <Tag
                v-else-if="!hasTemplateAccess && !hostedOption(offer)"
                :value="t('Checkout unavailable')"
                severity="secondary"
              />
              <Message
                v-if="!auth.user && offerMethods(offer).length && !hasTemplateAccess"
                severity="info"
                :closable="false"
                class="template-purchase-signin"
              >
                {{ t('gift.detail.signInRequired') }}
              </Message>
              <div
                v-if="
                  statusBelongsTo(offer) &&
                  purchaseState !== 'succeeded' &&
                  (purchaseState !== 'idle' || purchaseError)
                "
                class="template-purchase-status"
                aria-live="polite"
              >
                <Message
                  v-if="['pending', 'processing', 'tokenizing', 'resume'].includes(purchaseState)"
                  severity="info"
                  :closable="false"
                  role="status"
                >
                  <span>{{
                    t(
                      purchaseState === 'resume'
                        ? 'Resume this payment with the same attempt.'
                        : 'gift.detail.pendingAccess',
                    )
                  }}</span>
                  <Button
                    v-if="purchaseState === 'tokenizing'"
                    :label="t('Cancel card payment')"
                    icon="pi pi-times"
                    text
                    @click="cancelCardCheckout"
                  />
                  <span v-if="purchaseAttempt?.order_expires_at">
                    {{ t('Order expires') }}
                    {{ orderExpirationLabel(purchaseAttempt.order_expires_at) }}
                  </span>
                  <Button
                    v-if="
                      purchaseState === 'pending' &&
                      purchaseAttempt?.payment_method === 'qr' &&
                      purchaseAttempt?.order_id
                    "
                    :label="t('Open the same QR payment')"
                    icon="pi pi-qrcode"
                    text
                    :disabled="checkoutBusy"
                    @click="openOrder()"
                  />
                  <Button
                    v-if="purchaseState === 'resume' && purchaseAttempt?.payment_method === 'qr'"
                    :label="t('Resume QR payment')"
                    icon="pi pi-refresh"
                    text
                    :disabled="checkoutBusy"
                    @click="
                      startQr(
                        offers.find(
                          (entry) =>
                            Number(entry.template_price_id) ===
                            Number(purchaseAttempt.template_price_id),
                        ),
                      )
                    "
                  />
                </Message>
                <Message
                  v-else-if="purchaseState === 'expired'"
                  severity="warn"
                  :closable="false"
                  role="status"
                >
                  <span>{{ t('The QR order expired. You can safely start a new payment.') }}</span>
                  <Button
                    :label="t('Try again')"
                    icon="pi pi-refresh"
                    text
                    @click="retryPurchase"
                  />
                </Message>
                <Message
                  v-else-if="purchaseState === 'failed'"
                  severity="warn"
                  :closable="false"
                  role="status"
                >
                  <span>{{ t('The payment was not completed. You can try again.') }}</span>
                  <Button
                    :label="t('Try again')"
                    icon="pi pi-refresh"
                    text
                    @click="retryPurchase"
                  />
                </Message>
                <Message
                  v-else-if="purchaseState === 'error' || purchaseError"
                  severity="error"
                  :closable="false"
                  role="alert"
                >
                  <span>{{ t(purchaseError) }}</span>
                  <Button
                    :label="t('Try again')"
                    icon="pi pi-refresh"
                    text
                    @click="purchaseState = 'idle'"
                  />
                </Message>
              </div>
            </template>
          </Card>
        </div>
        <Message v-else severity="secondary" :closable="false">{{
          t('Pricing unavailable')
        }}</Message>
      </section>

      <section class="experience-includes" aria-labelledby="experience-includes-title">
        <div class="includes-heading">
          <div>
            <span class="experience-eyebrow">{{ t('gift.detail.compareLabel') }}</span>
            <h2 id="experience-includes-title">{{ t('gift.detail.compareTitle') }}</h2>
            <p>{{ t('gift.detail.compareDescription') }}</p>
          </div>
          <div v-if="experience.plans.length" class="plan-picker">
            <label for="experience-plan">{{ t('Compare by plan') }}</label>
            <Select
              v-model="selectedPlanKey"
              input-id="experience-plan"
              :options="planOptions"
              option-label="label"
              option-value="value"
              overlay-class="public-select-overlay"
              :aria-label="t('Choose a public plan')"
            />
          </div>
        </div>

        <div v-if="sections.templateFeatures.length" class="template-native-section">
          <div class="feature-group-heading">
            <h3>{{ t('Built into this template') }}</h3>
          </div>
          <div class="experience-rule-grid">
            <Card
              v-for="feature in sections.templateFeatures"
              :key="feature.key"
              class="experience-rule-card template-native-card"
            >
              <template #content>
                <div class="rule-icon"><i :class="iconFor(feature)" aria-hidden="true"></i></div>
                <div class="rule-copy">
                  <h4>{{ feature.label }}</h4>
                  <p v-if="feature.description">{{ feature.description }}</p>
                  <Tag :value="valueFor(feature)" severity="success" />
                </div>
              </template>
            </Card>
          </div>
        </div>

        <div v-if="sections.hasPublicPlans" class="plan-benefits-section">
          <div class="feature-group-heading">
            <h3>{{ t('Plan benefits') }}</h3>
          </div>
          <template v-if="selectedPlan">
            <div class="selected-plan-heading">
              <div>
                <Tag
                  v-if="selectedPlan.type === null"
                  :value="t('Free reference')"
                  severity="info"
                /><Tag
                  v-else-if="selectedPlan.badge"
                  :value="selectedPlan.badge"
                  severity="contrast"
                />
                <h4>{{ selectedPlan.name }}</h4>
              </div>
              <span>{{ t('Compatible features') }}</span>
            </div>
            <div v-if="sections.planBenefits.length" class="experience-rule-grid">
              <Card
                v-for="rule in sections.planBenefits"
                :key="rule.key"
                class="experience-rule-card"
                :class="'rule-' + templateExperienceRuleState(rule)"
              >
                <template #content>
                  <div
                    class="rule-icon"
                    :class="{ muted: templateExperienceRuleState(rule) === 'unavailable' }"
                  >
                    <i :class="iconFor(rule)" aria-hidden="true"></i>
                  </div>
                  <div class="rule-copy">
                    <h4>{{ rule.label }}</h4>
                    <p v-if="rule.description">{{ rule.description }}</p>
                    <Tag
                      :value="valueFor(rule)"
                      :severity="
                        templateExperienceRuleState(rule) === 'unavailable'
                          ? 'secondary'
                          : 'success'
                      "
                    />
                  </div>
                  <i
                    v-if="templateExperienceRuleState(rule) === 'unavailable'"
                    class="pi pi-lock rule-lock"
                    :aria-label="t('Unavailable')"
                  ></i>
                </template>
              </Card>
            </div>
            <Message v-else severity="info" :closable="false" class="experience-empty">{{
              t('No public product rules are currently available for this plan and template.')
            }}</Message>
          </template>
        </div>
        <Message v-else severity="info" :closable="false" class="experience-empty">{{
          t('No public plans are available for this template yet.')
        }}</Message>
      </section>
    </template>
  </section>
</template>

<style src="./template-experience.css"></style>
