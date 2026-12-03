<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import HostedCheckout from './HostedCheckout.vue'
import MercadoPagoYapeCheckout from './MercadoPagoYapeCheckout.vue'
import PurchaseLegalNotice from './PurchaseLegalNotice.vue'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import { hostedAttemptByIdempotencyKey, hostedOption } from '@/shared/services/hostedCheckout.js'
import { yapeOption } from '@/shared/services/yapeCheckout.js'
import { useRouter } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'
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
import { openCulqiCardCheckout, openCulqiOrderCheckout } from '../services/culqiCheckout.js'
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
const hero = ref(null)
const benefits = ref(null)
let animatePaymentScroll
let paymentScrollEndHandler
let paymentFocusTimeout
const selectedPlanKey = ref('')
const paymentSection = ref(null)
const loading = ref(false)
const error = ref('')
const createError = ref('')
const creating = ref(false)
const purchaseState = ref('idle')
const purchaseError = ref('')
const offerNotice = ref('')
const purchaseAttempt = ref(null)
const creatingAttempt = ref(false)
const openingCheckout = ref(false)
const validatingOffer = ref(false)
const offersLoading = ref(false)
const allOffers = ref([])
const commercial = useCommercialCurrencyStore()
const listingPrice = computed(() => commercialPrice(allOffers.value, commercial.currency))
const offers = computed(() =>
  allOffers.value.filter((offer) => offer.currency === commercial.currency),
)
const checkoutBusy = computed(
  () => creatingAttempt.value || openingCheckout.value || validatingOffer.value,
)
const confirmedPurchase = computed(
  () =>
    purchaseState.value === 'succeeded' &&
    purchaseAttempt.value?.status === 'succeeded' &&
    purchaseAttempt.value?.purchase_confirmed === true,
)
const hasTemplateAccess = computed(
  () => confirmedPurchase.value || purchaseState.value === 'already_access',
)
const singleOffer = computed(() => (offers.value.length === 1 ? offers.value[0] : null))
const purchaseLabel = computed(() => t('gift.detail.continuePurchase'))
function usePurchaseLabel(offer) {
  return Boolean(
    singleOffer.value &&
    !hostedOption(offer) &&
    !yapeOption(offer) &&
    offerMethods(offer).length === 1,
  )
}

const purchaseAvailable = computed(
  () => !hasTemplateAccess.value && offers.value.some(offerHasCheckout),
)
const canCreateGift = computed(
  () => !props.template.is_premium && props.template.capabilities?.anonymous_guest_create,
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
let offerSequence = 0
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
  clearPaymentScrollCompletion()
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
  offerNotice.value = ''
  purchaseAttempt.value = null
  activePurchasePriceId.value = null
  allOffers.value = []
  offersLoading.value = false
  validatingOffer.value = false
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

function clearPaymentScrollCompletion() {
  if (paymentFocusTimeout) window.clearTimeout(paymentFocusTimeout)
  paymentFocusTimeout = undefined
  if (paymentScrollEndHandler) window.removeEventListener('scrollend', paymentScrollEndHandler)
  paymentScrollEndHandler = undefined
}

function comparePlans() {
  router.push(pricingPath(`/catalog?template=${encodeURIComponent(props.template.slug)}`))
}

async function scrollToPayment() {
  await nextTick()
  if (!paymentSection.value) return
  clearPaymentScrollCompletion()
  const destination = paymentSection.value
  const headerHeight =
    document.querySelector('.public-header-shell')?.getBoundingClientRect().height || 0
  const offset = Math.ceil(headerHeight + 16)
  destination.style.setProperty('--template-payment-offset', `${offset}px`)
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const focusDestination = () => {
    clearPaymentScrollCompletion()
    const targetTop = destination.getBoundingClientRect().top
    const stickyHeaderBottom =
      document.querySelector('.public-header-shell')?.getBoundingClientRect().bottom || 0
    if (
      paymentSection.value === destination &&
      targetTop >= stickyHeaderBottom - 1 &&
      targetTop < window.innerHeight
    ) {
      destination.focus({ preventScroll: true })
    }
  }

  if (reducedMotion) {
    destination.scrollIntoView({ behavior: 'instant', block: 'start' })
    focusDestination()
    return
  }

  if (Math.abs(destination.getBoundingClientRect().top - offset) < 2) {
    focusDestination()
    return
  }

  if (animatePaymentScroll) {
    animatePaymentScroll(destination, offset, focusDestination)
    paymentFocusTimeout = window.setTimeout(focusDestination, 1600)
    return
  }

  paymentScrollEndHandler = focusDestination
  window.addEventListener('scrollend', paymentScrollEndHandler, { once: true })
  paymentFocusTimeout = window.setTimeout(focusDestination, 1600)
  destination.scrollIntoView({ behavior: 'smooth', block: 'start' })
}

function offerMethods(offer) {
  return ['card', 'qr'].filter((method) => templateCheckoutMethodAvailable(offer, method))
}

function offerHasCheckout(offer) {
  return (
    offerMethods(offer).length > 0 || Boolean(hostedOption(offer)) || Boolean(yapeOption(offer))
  )
}

function statusBelongsTo(offer) {
  const activeId = Number(activePurchasePriceId.value ?? purchaseAttempt.value?.template_price_id)
  return Boolean(activeId && activeId === Number(offer.template_price_id))
}

const unlistedPendingAttempt = computed(
  () =>
    purchaseState.value === 'pending' &&
    purchaseAttempt.value?.uuid &&
    (!allOffers.value.some(statusBelongsTo) ||
      purchaseAttempt.value.currency !== commercial.currency),
)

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
    offer.rights?.customize && { key: 'customize', label: t('Customize'), icon: 'pi pi-pencil' },
    offer.rights?.publish && { key: 'publish', label: t('Publish'), icon: 'pi pi-globe' },
    offer.rights?.download && { key: 'download', label: t('Download'), icon: 'pi pi-download' },
  ].filter(Boolean)
}

const includedRights = computed(() => (singleOffer.value ? rightsFor(singleOffer.value) : []))

watch(
  hero,
  async (element, _, onCleanup) => {
    if (!element || !globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches)
      return
    let disposed = false
    let motion
    onCleanup(() => {
      disposed = true
      motion?.revert()
    })

    const [{ gsap }, { ScrollToPlugin }] = await Promise.all([
      import('gsap').catch(() => ({})),
      import('gsap/ScrollToPlugin').catch(() => ({})),
    ])
    if (disposed || !gsap) return
    if (ScrollToPlugin) gsap.registerPlugin(ScrollToPlugin)
    motion = gsap.matchMedia()
    motion.add(
      '(prefers-reduced-motion: no-preference)',
      (context) => {
        if (ScrollToPlugin) {
          animatePaymentScroll = context.add(null, (target, offset, onComplete) => {
            gsap.to(window, {
              scrollTo: { y: target, offsetY: offset, autoKill: true },
              duration: 0.48,
              ease: 'power2.out',
              overwrite: 'auto',
              onComplete,
              onInterrupt: clearPaymentScrollCompletion,
            })
          })
        }
        const stagger = {
          y: 8,
          opacity: 0.7,
          duration: 0.35,
          stagger: 0.055,
          clearProps: 'opacity,transform',
        }
        gsap
          .timeline({ defaults: { ease: 'power2.out' } })
          .from('.experience-art', {
            opacity: 0.64,
            y: 12,
            scale: 0.989,
            duration: 0.52,
            clearProps: 'opacity,transform',
          })
          .from('.experience-copy > *', stagger, 0.08)
          .from('.experience-commerce > *', { ...stagger, opacity: 0.88 }, 0.24)

        const section = benefits.value
        let observer
        if (section && typeof IntersectionObserver === 'function') {
          const reveal = context.add(null, () => {
            gsap.from(section.querySelectorAll('li'), {
              ...stagger,
              stagger: 0.075,
              ease: 'power2.out',
            })
          })
          observer = new IntersectionObserver(
            ([entry]) => {
              if (!entry.isIntersecting || !section.isConnected) return
              observer.disconnect()
              reveal()
            },
            { threshold: 0.18 },
          )
          observer.observe(section)
        }

        const nudge = context.add(null, (event) => {
          const button = event.target.closest(
            '.experience-purchase-callout .p-button:not(:disabled)',
          )
          if (event.type === 'pointerover' && !globalThis.matchMedia('(hover: hover)').matches)
            return
          if (!button || (event.type === 'pointerover' && button.contains(event.relatedTarget)))
            return
          const icon = button.querySelector('.p-button-icon')
          if (!icon) return
          const down = icon.classList.contains('pi-arrow-down')
          gsap.fromTo(
            icon,
            { x: 0, y: 0 },
            {
              x: down ? 0 : 3,
              y: down ? 3 : 0,
              repeat: 1,
              yoyo: true,
              duration: 0.16,
              ease: 'power2.out',
              overwrite: 'auto',
              clearProps: 'transform',
            },
          )
        })
        element.addEventListener('pointerover', nudge)
        element.addEventListener('focusin', nudge)
        return () => {
          animatePaymentScroll = undefined
          observer?.disconnect()
          element.removeEventListener('pointerover', nudge)
          element.removeEventListener('focusin', nudge)
        }
      },
      element,
    )
  },
  { flush: 'post' },
)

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
  try {
    const result = await hostedAttemptByIdempotencyKey(
      'template',
      context.templateId,
      saved.idempotency_key,
    )
    if (
      !isCurrentContext(context) ||
      purchaseState.value !== 'resume' ||
      activeIdempotencyKey !== saved.idempotency_key
    )
      return
    if (result?.found === true) applyAttempt(result.attempt, context)
    if (result?.found === false) {
      purchaseAttempt.value = null
      purchaseState.value = 'idle'
    }
  } catch {
    // Retain the original key when the status lookup fails.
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
      offer.offer_version,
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
      purchaseState.value = 'idle'
      activePurchasePriceId.value = null
      purchaseState.value = 'already_access'
      purchaseError.value = ''
      return
    }
    if (failure.status === 409) {
      clearTemplateCheckoutAttempt(context.userId, context.templateId)
      activeIdempotencyKey = null
      purchaseAttempt.value = null
      await handleOfferConflict(context)
      return
    }
    purchaseState.value = 'error'
    purchaseError.value = t(failure.message)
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
  if (!canStartMethod(offer, 'card')) return
  activePurchasePriceId.value = Number(offer.template_price_id) || null
  const confirmedOffer = await confirmCurrentOffer(offer, context)
  if (!confirmedOffer) return
  nextIdempotencyKey('card', confirmedOffer, context)
  const formSession = Symbol('template-card')
  checkoutSession = formSession
  purchaseState.value = 'tokenizing'
  purchaseError.value = ''
  try {
    const instance = await openCulqiCardCheckout({
      publicKey: culqiPublicKey,
      price: { amount_minor: confirmedOffer.amount_minor, currency: confirmedOffer.currency },
      language: locale.value,
      isContextCurrent: () => checkoutSession === formSession && isCurrentContext(context),
      onToken: (token) => {
        if (checkoutSession !== formSession || !isCurrentContext(context)) return
        checkoutSession = null
        checkoutInstance = null
        void submitAttempt(confirmedOffer, 'card', token, context)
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
  if (!canStartMethod(offer, 'qr')) return
  activePurchasePriceId.value = Number(offer.template_price_id) || null
  const context = captureContext()
  const confirmedOffer = await confirmCurrentOffer(offer, context)
  if (!confirmedOffer) return
  nextIdempotencyKey('qr', confirmedOffer, context)
  await submitAttempt(confirmedOffer, 'qr', null, context)
}

async function refreshPurchaseOffers(context = captureContext()) {
  if (!isCurrentContext(context)) return null
  const request = ++offerSequence
  offersLoading.value = true
  try {
    const result = await catalogService.purchaseOffers(context.slug)
    if (!isCurrentContext(context) || request !== offerSequence) return null
    allOffers.value = Array.isArray(result?.data?.purchase_offers)
      ? result.data.purchase_offers
      : []
    return allOffers.value
  } finally {
    if (isCurrentContext(context) && request === offerSequence) offersLoading.value = false
  }
}

async function handleOfferConflict(context = captureContext()) {
  if (!isCurrentContext(context)) return
  offerNotice.value = 'gift.detail.offerChanged'
  try {
    await refreshPurchaseOffers(context)
  } catch {
    if (isCurrentContext(context)) allOffers.value = []
  }
}

async function confirmCurrentOffer(displayedOffer, context = captureContext()) {
  if (!displayedOffer || !isCurrentContext(context) || validatingOffer.value) return null
  validatingOffer.value = true
  offerNotice.value = ''
  try {
    const previousVersion = displayedOffer.offer_version
    const currentOffers = await refreshPurchaseOffers(context)
    if (!isCurrentContext(context) || !currentOffers) return null
    const currentOffer = currentOffers.find(
      (candidate) =>
        Number(candidate.template_price_id) === Number(displayedOffer.template_price_id),
    )
    if (!previousVersion || !currentOffer || currentOffer.offer_version !== previousVersion) {
      offerNotice.value = 'gift.detail.offerChanged'
      return null
    }
    return currentOffer
  } catch (failure) {
    if (isCurrentContext(context)) {
      offerNotice.value = failure.message
    }
    return null
  } finally {
    if (isCurrentContext(context)) validatingOffer.value = false
  }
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
  const cached = catalogService.peekExperience(requestedSlug, requestedLocale)
  error.value = ''
  if (cached) {
    applyExperience(cached)
    loading.value = false
  } else {
    experience.value = null
    loading.value = true
  }
  let revalidated = false
  try {
    const result = await catalogService.experience(requestedSlug, requestedLocale, {
      onRevalidated: (fresh) => {
        if (
          isCurrentContext(context) &&
          requestSequence === loadSequence &&
          requestedLocale === locale.value
        ) {
          revalidated = true
          applyExperience(fresh)
        }
      },
    })
    if (
      !isCurrentContext(context) ||
      requestSequence !== loadSequence ||
      requestedLocale !== locale.value
    )
      return
    if (!revalidated) applyExperience(result)
  } catch (failure) {
    if (
      isCurrentContext(context) &&
      requestSequence === loadSequence &&
      requestedLocale === locale.value
    )
      if (!cached) error.value = failure.message
  } finally {
    if (
      isCurrentContext(context) &&
      requestSequence === loadSequence &&
      requestedLocale === locale.value
    )
      loading.value = false
  }
}

function applyExperience(result) {
  experience.value = result.data
  const selectedPlanStillAvailable = result.data.plans?.some(
    (plan) => plan.key === selectedPlanKey.value,
  )
  if (!selectedPlanStillAvailable) selectedPlanKey.value = result.data.plans?.[0]?.key || ''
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
  void refreshPurchaseOffers(context).catch(() => {})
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
    void refreshPurchaseOffers(context).catch(() => {})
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

    <header ref="hero" class="experience-hero">
      <div class="experience-panel">
        <div class="experience-copy">
          <span class="experience-eyebrow experience-gift-badge">
            <i class="pi pi-gift" aria-hidden="true"></i>{{ t('gifts.gift') }}
          </span>
          <h1 id="experience-title" ref="experienceTitle" tabindex="-1">
            {{ experience?.template?.name || template.name }}
          </h1>
          <p class="experience-lede">
            {{ experience ? detailValue : template.description || t('gift.detail.value') }}
          </p>
        </div>

        <div v-if="experience" class="experience-commerce">
          <div class="experience-purchase-callout">
            <div v-if="singleOffer && !hasTemplateAccess" class="experience-purchase-price">
              <span>{{ t('gift.detail.priceLabel') }}</span>
              <strong>{{ displayPrice(singleOffer) }}</strong>
            </div>
            <AlternateCurrencyButton
              v-if="!hasTemplateAccess && !singleOffer && listingPrice.alternate"
              :currency="listingPrice.alternate"
            />
            <Button
              v-if="hasTemplateAccess"
              :label="t('Go to My purchases')"
              icon="pi pi-arrow-right"
              icon-pos="right"
              @click="router.push('/dashboard/purchases')"
            />
            <Button
              v-else-if="purchaseAvailable"
              :label="t('gift.detail.buy')"
              icon="pi pi-arrow-down"
              icon-pos="right"
              @click="scrollToPayment"
            />
            <Button
              v-else-if="canCreateGift"
              :label="t('Create this gift')"
              icon="pi pi-arrow-up-right"
              icon-pos="right"
              :loading="creating"
              @click="createGift"
            />
            <p v-else class="experience-offer-note">{{ t('gift.detail.offerUnavailable') }}</p>
          </div>
          <div class="experience-actions">
            <Button
              v-if="canCreateGift && (purchaseAvailable || hasTemplateAccess)"
              :label="t('Create this gift')"
              icon="pi pi-arrow-up-right"
              icon-pos="right"
              text
              :loading="creating"
              @click="createGift"
            />
            <Button
              :label="t('Compare plans')"
              icon="pi pi-arrow-up-right"
              icon-pos="right"
              severity="secondary"
              text
              @click="comparePlans"
            />
          </div>
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
        </div>
      </div>
      <figure class="experience-art">
        <PublicTemplateArtwork :template="template" variant="detail" />
      </figure>
    </header>

    <div v-if="loading && !experience" class="experience-state" role="status" aria-live="polite">
      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i
      ><span>{{ t('Loading template experience...') }}</span>
    </div>
    <Message
      v-if="state === 'error'"
      severity="error"
      :closable="false"
      role="alert"
      class="experience-message"
    >
      <span>{{ t(error) }}</span>
      <Button :label="t('Try again')" icon="pi pi-refresh" text @click="load()" />
    </Message>

    <template v-if="experience">
      <section
        v-if="includedRights.length"
        ref="benefits"
        class="experience-gift-includes"
        aria-labelledby="gift-includes-title"
      >
        <h2 id="gift-includes-title">{{ t('gift.detail.offerTitle') }}</h2>
        <ul>
          <li v-for="right in includedRights" :key="right.key">
            <i :class="right.icon" aria-hidden="true"></i>
            <div>
              <strong>{{ t('gift.detail.rightTitle.' + right.key) }}</strong>
              <p>{{ t('gift.detail.rights.' + right.key) }}</p>
            </div>
          </li>
        </ul>
      </section>

      <section
        v-if="
          template.is_premium ||
          offers.length ||
          hasTemplateAccess ||
          offerNotice ||
          unlistedPendingAttempt
        "
        class="individual-license"
        id="individual-license"
        ref="paymentSection"
        tabindex="-1"
        aria-labelledby="individual-license-title"
      >
        <Message
          v-if="offerNotice"
          class="template-purchase-banner"
          severity="warn"
          :closable="false"
          role="alert"
        >
          {{ t(offerNotice) }}
        </Message>
        <Message
          v-if="unlistedPendingAttempt"
          class="template-purchase-banner"
          severity="info"
          :closable="false"
          role="status"
        >
          <span>{{ t('gift.detail.pendingAccess') }}</span>
          <strong>{{ displayPrice(purchaseAttempt) }}</strong>
          <Button
            v-if="purchaseAttempt.payment_method === 'qr' && purchaseAttempt.order_id"
            :label="t('Open the same QR payment')"
            text
            :disabled="checkoutBusy"
            @click="openOrder()"
          />
        </Message>
        <div class="individual-license-heading">
          <h2 id="individual-license-title">
            {{ t(hasTemplateAccess ? 'gift.detail.accessTitle' : 'gift.detail.purchaseTitle') }}
          </h2>
          <div
            v-if="singleOffer && purchaseAvailable && auth.user"
            class="individual-license-price"
          >
            <span class="individual-license-price-label">{{ t('gift.detail.priceLabel') }}</span>
            <strong>{{ displayPrice(singleOffer) }}</strong>
          </div>
          <p v-if="!auth.user && purchaseAvailable" class="template-purchase-signin">
            {{ t('gift.detail.signInReturn') }}
          </p>
          <p v-else-if="auth.user && purchaseAvailable">{{ t('gift.detail.choosePayment') }}</p>
        </div>
        <PurchaseLegalNotice v-if="purchaseAvailable && !hasTemplateAccess" kind="template" />
        <Message
          v-if="hasTemplateAccess"
          severity="success"
          :closable="false"
          role="status"
          class="template-purchase-status"
          >{{
            t(confirmedPurchase ? 'gift.detail.accessConfirmed' : 'gift.detail.alreadyAccess')
          }}</Message
        >
        <div
          v-else-if="!auth.user && purchaseAvailable"
          class="individual-license-action template-purchase-methods"
        >
          <div v-if="singleOffer" class="individual-license-price">
            <span class="individual-license-price-label">{{ t('gift.detail.priceLabel') }}</span>
            <strong>{{ displayPrice(singleOffer) }}</strong>
          </div>
          <Button
            :label="t('Sign in to buy')"
            icon="pi pi-arrow-right"
            icon-pos="right"
            @click="signInForPurchase"
          />
        </div>
        <HostedCheckout
          v-if="auth.user && !offers.length && !hasTemplateAccess"
          :price="{ template_price_id: 0 }"
          product="template"
          :template-id="Number(template.id)"
        />
        <MercadoPagoYapeCheckout
          v-if="auth.user && !offers.length && !hasTemplateAccess"
          :price="{ template_price_id: 0 }"
          product="template"
          :template-id="Number(template.id)"
        />
        <div
          v-if="
            offers.length > 1 ||
            (offers.length === 1 && !hasTemplateAccess && (auth.user || !purchaseAvailable))
          "
          class="individual-license-list"
        >
          <Card
            v-for="offer in offers"
            :key="offer.template_price_id"
            class="individual-license-card"
          >
            <template #content>
              <strong v-if="offers.length > 1">{{ displayPrice(offer) }}</strong>
              <ul
                v-if="offers.length > 1 && rightsFor(offer).length"
                class="individual-license-rights"
              >
                <li v-for="right in rightsFor(offer)" :key="right.key">
                  <i :class="right.icon" aria-hidden="true"></i><span>{{ right.label }}</span>
                </li>
              </ul>
              <p v-else-if="offers.length > 1" class="individual-license-empty-rights">
                {{ t('No additional permissions') }}
              </p>
              <HostedCheckout
                v-if="auth.user && !hasTemplateAccess"
                :price="offer"
                product="template"
                :template-id="Number(template.id)"
                :allowed="!checkoutBusy && !offersLoading"
                :before-start="confirmCurrentOffer"
                :on-offer-conflict="handleOfferConflict"
              />
              <MercadoPagoYapeCheckout
                v-if="auth.user && !hasTemplateAccess"
                :price="offer"
                product="template"
                :template-id="Number(template.id)"
                :allowed="!checkoutBusy && !offersLoading"
                :before-start="confirmCurrentOffer"
                :on-offer-conflict="handleOfferConflict"
              />
              <div
                v-if="auth.user && offerMethods(offer).length && !hasTemplateAccess"
                class="template-purchase-methods"
              >
                <Button
                  v-if="offerMethods(offer).includes('card')"
                  :label="usePurchaseLabel(offer) ? purchaseLabel : t('Buy with card')"
                  :icon="usePurchaseLabel(offer) ? 'pi pi-arrow-right' : 'pi pi-credit-card'"
                  :icon-pos="usePurchaseLabel(offer) ? 'right' : 'left'"
                  :disabled="!canStartMethod(offer, 'card')"
                  @click="openCard(offer)"
                />
                <Button
                  v-if="offerMethods(offer).includes('qr')"
                  :label="usePurchaseLabel(offer) ? purchaseLabel : t('Pay by QR')"
                  :icon="usePurchaseLabel(offer) ? 'pi pi-arrow-right' : 'pi pi-qrcode'"
                  :icon-pos="usePurchaseLabel(offer) ? 'right' : 'left'"
                  severity="secondary"
                  outlined
                  :disabled="!canStartMethod(offer, 'qr')"
                  @click="startQr(offer)"
                />
              </div>
              <Tag
                v-else-if="!hasTemplateAccess && !offerHasCheckout(offer)"
                :value="t('Checkout unavailable')"
                severity="secondary"
              />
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
        <Message
          v-else-if="
            !offers.length && !offersLoading && !hasTemplateAccess && !listingPrice.alternate
          "
          severity="secondary"
          :closable="false"
          >{{ t('Pricing unavailable') }}</Message
        >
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
