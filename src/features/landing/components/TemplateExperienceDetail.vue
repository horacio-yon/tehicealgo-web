<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import HostedCheckout from './HostedCheckout.vue'
import MercadoPagoYapeCheckout from './MercadoPagoYapeCheckout.vue'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import {
  hostedAttemptByIdempotencyKey,
  hostedOption,
  hostedStorageKey,
} from '@/shared/services/hostedCheckout.js'
import { yapeOption, yapeStorageKey } from '@/shared/services/yapeCheckout.js'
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

const props = defineProps({ template: { type: Object, required: true } })
const emit = defineEmits(['close'])
const { t, locale } = useLocale()
const router = useRouter()
const auth = useAuthStore()
const experience = ref(null)
const experienceTitle = ref(null)
const experienceRoot = ref(null)
let animatePaymentScroll
let paymentScrollEndHandler
let paymentFocusTimeout
const paymentSection = ref(null)
const paymentExpanded = ref(false)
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
const paymentOptionsVisible = computed(
  () => paymentExpanded.value || Boolean(offerNotice.value) || purchaseState.value !== 'idle',
)
const confirmedPurchase = computed(
  () =>
    purchaseState.value === 'succeeded' &&
    purchaseAttempt.value?.status === 'succeeded' &&
    purchaseAttempt.value?.purchase_confirmed === true,
)
const catalogPurchased = computed(() => props.template.catalog_access === 'purchased')
const includedInPlan = computed(() => props.template.catalog_access === 'included')
const administrativeGrantAccess = computed(
  () => props.template.catalog_access === 'administrative_grant',
)
const individualPurchaseAccess = computed(
  () =>
    catalogPurchased.value || confirmedPurchase.value || purchaseState.value === 'already_access',
)
const hasTemplateAccess = computed(
  () =>
    catalogPurchased.value ||
    administrativeGrantAccess.value ||
    confirmedPurchase.value ||
    purchaseState.value === 'already_access',
)
const showAccess = computed(() => hasTemplateAccess.value || includedInPlan.value)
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

const purchaseAvailable = computed(() => !showAccess.value && offers.value.some(offerHasCheckout))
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
  paymentExpanded.value = false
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

async function openPaymentOptions() {
  if (!auth.user?.id) return signInForPurchase()
  paymentExpanded.value = true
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

function hasCheckoutMethod(offer, key, provider) {
  const methods = offer?.checkout_methods || offer?.payment_methods || []
  return methods.some((method) => method?.key === key && method?.provider === provider)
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
  const rights = offer?.rights ?? offer ?? {}
  return [
    rights.customize && { key: 'customize', label: t('Customize'), icon: 'pi pi-pencil' },
    rights.publish && { key: 'publish', label: t('Publish'), icon: 'pi pi-share-alt' },
    rights.download && { key: 'download', label: t('Download'), icon: 'pi pi-download' },
  ].filter(Boolean)
}

const accessRights = computed(() => {
  if (!showAccess.value) return []
  const rights = confirmedPurchase.value
    ? purchaseAttempt.value?.rights || props.template.rights
    : props.template.rights
  return rightsFor(rights || experience.value?.template?.rights || {})
})

const includedRights = computed(() => {
  if (showAccess.value) return accessRights.value
  if (!offers.value.length) return []
  return rightsFor(offers.value[0]).filter((right) =>
    offers.value.every((offer) => offer.rights?.[right.key] === true),
  )
})

const lowestOffer = computed(() => {
  const available = offers.value.filter(offerHasCheckout)
  return available.reduce(
    (lowest, offer) => (!lowest || offer.amount_minor < lowest.amount_minor ? offer : lowest),
    null,
  )
})

const failedPaymentBrands = ref([])
const loadedPaymentBrands = ref([])
const paymentBrandImages = {
  mercadopago:
    'https://http2.mlstatic.com/frontend-assets/dx-template-lib/assets/logo-mercadopago.svg',
  paypal: 'https://www.paypalobjects.com/webstatic/mktg/logo/pp_cc_mark_111x69.jpg',
  yape: 'https://www.yape.com.pe/_next/image?url=%2Fimages%2Fcomponents%2Fcomponent-25%2Flogo.png&w=256&q=100',
}

const paymentPresentation = computed(() => {
  const mercadoPago = offers.value.some(
    (offer) => hasCheckoutMethod(offer, 'card', 'mercadopago') || Boolean(yapeOption(offer)),
  )
  const paypal = offers.value.some((offer) => hasCheckoutMethod(offer, 'paypal', 'paypal'))
  const cards = offers.value.some(
    (offer) =>
      hasCheckoutMethod(offer, 'card', 'mercadopago') || hasCheckoutMethod(offer, 'card', 'culqi'),
  )
  const brands = []

  if (mercadoPago) {
    brands.push({ key: 'mercadopago', label: 'Mercado Pago' })
    if (commercial.currency === 'PEN') brands.push({ key: 'yape', label: 'Yape' })
  }
  if (paypal) brands.push({ key: 'paypal', label: 'PayPal' })

  return { brands, cards }
})

const giftSteps = computed(() => {
  const steps = []
  if (individualPurchaseAccess.value) {
    steps.push({ key: 'access', icon: 'pi pi-arrow-right' })
    if (accessRights.value.some(({ key }) => key === 'customize'))
      steps.push({ key: 'customize', icon: 'pi pi-pencil' })
    if (accessRights.value.some(({ key }) => key === 'publish'))
      steps.push({ key: 'share', icon: 'pi pi-share-alt' })
    return steps
  }
  if (showAccess.value) return [{ key: 'access', icon: 'pi pi-arrow-right' }]
  if (purchaseAvailable.value) steps.push({ key: 'buy', icon: 'pi pi-shopping-cart' })
  if (canCreateGift.value && !purchaseAvailable.value)
    steps.push({ key: 'create', icon: 'pi pi-gift' })
  if (includedRights.value.some(({ key }) => key === 'customize'))
    steps.push({ key: 'customize', icon: 'pi pi-pencil' })
  if (includedRights.value.some(({ key }) => key === 'publish'))
    steps.push({ key: 'share', icon: 'pi pi-share-alt' })
  if (includedRights.value.some(({ key }) => key === 'download') && steps.length < 3)
    steps.push({ key: 'download', icon: 'pi pi-download' })
  return steps
})

watch(
  [experienceRoot, individualPurchaseAccess, () => props.template.slug],
  async ([element], _, onCleanup) => {
    if (
      !element ||
      individualPurchaseAccess.value ||
      !globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    )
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
          autoAlpha: 0.72,
          duration: 0.42,
          stagger: 0.075,
          clearProps: 'opacity,transform',
        }
        const intro = gsap.timeline({ defaults: { ease: 'power2.out' } })
        intro
          .from('.experience-art', {
            opacity: 0.64,
            y: 12,
            scale: 0.989,
            duration: 0.52,
            clearProps: 'opacity,transform',
          })
          .from('.experience-copy > *', stagger, 0.08)

        intro.from('.experience-commerce > *', { ...stagger, autoAlpha: 0.88 }, 0.24)

        const nudge = context.add(null, (event) => {
          const button = event.target.closest('.experience-commerce .p-button:not(:disabled)')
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
  if (saved) paymentExpanded.value = true
  try {
    if (
      sessionStorage.getItem(hostedStorageKey(context.userId, 'template', context.templateId)) ||
      sessionStorage.getItem(yapeStorageKey(context.userId, 'template', context.templateId))
    )
      paymentExpanded.value = true
  } catch {
    // Existing checkout components handle storage errors when a payment starts.
  }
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
  <section
    ref="experienceRoot"
    class="template-experience"
    aria-labelledby="experience-title"
    :aria-busy="loading"
  >
    <div class="experience-topbar">
      <Button
        class="experience-back-button"
        :label="t('Back to collection')"
        icon="pi pi-arrow-left"
        text
        severity="secondary"
        @click="emit('close')"
      />
      <Button
        v-if="purchaseAvailable"
        class="experience-mobile-buy"
        :label="t('gift.detail.quickBuy')"
        icon="pi pi-shopping-cart"
        text
        :disabled="offersLoading || checkoutBusy"
        @click="openPaymentOptions"
      />
    </div>

    <div
      class="experience-hero"
      :class="{ 'experience-hero--purchased': individualPurchaseAccess }"
    >
      <figure class="experience-art">
        <PublicTemplateArtwork :template="template" variant="detail">
          <template #badge>
            <span class="experience-image-badge">
              <i class="pi pi-gift" aria-hidden="true"></i>{{ t('gift.detail.imageBadge') }}
            </span>
          </template>
        </PublicTemplateArtwork>
      </figure>

      <div class="experience-panel">
        <div class="experience-copy">
          <span class="experience-eyebrow experience-gift-badge">
            <i class="pi pi-gift" aria-hidden="true"></i>{{ t('gift.detail.eyebrow') }}
          </span>
          <h1 id="experience-title" ref="experienceTitle" tabindex="-1">
            {{ experience?.template?.name || template.name }}
          </h1>
          <p class="experience-lede">
            {{ experience ? detailValue : template.description || t('gift.detail.value') }}
          </p>
        </div>

        <ul v-if="includedRights.length" class="experience-highlights">
          <li v-for="right in includedRights" :key="right.key">
            <i class="experience-icon" :class="right.icon" aria-hidden="true"></i>
            <strong>{{ t('gift.detail.feature.' + right.key) }}</strong>
            <span>{{ t('gift.detail.featureNote.' + right.key) }}</span>
          </li>
        </ul>

        <section
          v-if="experience"
          class="experience-gift-includes"
          aria-labelledby="gift-includes-title"
        >
          <h2 id="gift-includes-title">{{ t('gift.detail.offerTitle') }}</h2>
          <ul>
            <li>
              <i class="pi pi-check-circle" aria-hidden="true"></i>
              <strong>{{ t('gift.detail.digitalTemplate') }}</strong>
            </li>
            <li v-for="right in includedRights" :key="right.key">
              <i class="pi pi-check-circle" aria-hidden="true"></i>
              <strong>{{ t('gift.detail.includes.' + right.key) }}</strong>
            </li>
          </ul>
          <img
            class="experience-gift-decoration"
            src="/gift-detail/gift-box-includes.webp"
            alt=""
            width="1312"
            height="1199"
            loading="lazy"
            decoding="async"
          />
        </section>
      </div>

      <aside
        v-if="experience || showAccess"
        class="experience-commerce"
        :class="{ 'experience-commerce--purchased': individualPurchaseAccess }"
      >
        <article v-if="individualPurchaseAccess" class="experience-purchased-card">
          <span
            class="catalog-product-badge catalog-product-badge--purchased template-experience-access-badge"
          >
            <i class="pi pi-check" aria-hidden="true"></i>{{ t('catalog.access.purchased.label') }}
          </span>
          <div class="experience-purchased-visual" aria-hidden="true">
            <img
              src="/gift-detail/open-gift-box.webp"
              alt=""
              width="900"
              height="900"
              loading="eager"
              decoding="async"
            />
          </div>
          <div class="experience-purchased-copy">
            <h2>{{ t('gift.detail.purchasedTitle') }}</h2>
            <p>{{ t('gift.detail.purchasedDescription') }}</p>
            <Button
              :label="t('Go to My purchases')"
              icon="pi pi-arrow-right"
              icon-pos="right"
              @click="router.push('/dashboard/purchases')"
            />
            <span class="experience-purchased-enabled" role="status">
              <i class="pi pi-shield" aria-hidden="true"></i>{{ t('gift.detail.purchasedEnabled') }}
            </span>
          </div>
        </article>
        <template v-else>
          <img
            v-if="purchaseAvailable"
            class="experience-bow"
            src="/gift-detail/violet-bow.webp"
            alt=""
            width="160"
            height="160"
          />
          <div class="experience-purchase-callout">
            <template v-if="showAccess">
              <span
                v-if="catalogPurchased"
                class="catalog-product-badge catalog-product-badge--purchased template-experience-access-badge"
              >
                <i class="pi pi-check" aria-hidden="true"></i
                >{{ t('catalog.access.purchased.label') }}
              </span>
              <span
                v-else-if="administrativeGrantAccess"
                class="catalog-product-badge catalog-product-badge--administrative-grant template-experience-access-badge"
              >
                <i class="pi pi-gift" aria-hidden="true"></i
                >{{ t('catalog.access.administrative_grant.label') }}
              </span>
              <span v-else-if="includedInPlan" class="experience-gift-badge">
                <i class="pi pi-crown" aria-hidden="true"></i
                >{{ t('catalog.access.included.label') }}
              </span>
              <h2>{{ t('gift.detail.accessTitle') }}</h2>
              <p class="experience-offer-note" role="status">
                {{
                  t(confirmedPurchase ? 'gift.detail.accessConfirmed' : 'gift.detail.alreadyAccess')
                }}
              </p>
              <Button
                :label="
                  t(
                    administrativeGrantAccess || (includedInPlan && !hasTemplateAccess)
                      ? 'My templates'
                      : 'Go to My purchases',
                  )
                "
                icon="pi pi-arrow-right"
                icon-pos="right"
                @click="
                  router.push(
                    administrativeGrantAccess || (includedInPlan && !hasTemplateAccess)
                      ? '/dashboard/templates'
                      : '/dashboard/purchases',
                  )
                "
              />
            </template>
            <template v-else>
              <div v-if="singleOffer || lowestOffer" class="experience-purchase-price">
                <span>{{
                  t(singleOffer ? 'gift.detail.priceLabel' : 'gift.detail.priceFrom')
                }}</span>
                <strong>{{ displayPrice(singleOffer || lowestOffer) }}</strong>
              </div>
              <AlternateCurrencyButton
                v-if="!offers.length && listingPrice.alternate"
                :currency="listingPrice.alternate"
              />
              <p v-if="purchaseAvailable" class="experience-safe-payment">
                <i class="pi pi-shield" aria-hidden="true"></i>{{ t('gift.detail.safePayment') }}
              </p>
              <Button
                v-if="purchaseAvailable"
                :label="t('gift.detail.buy')"
                icon="pi pi-shopping-cart"
                :disabled="offersLoading || checkoutBusy"
                :aria-expanded="auth.user ? paymentOptionsVisible : undefined"
                :aria-controls="auth.user ? 'individual-license' : undefined"
                @click="openPaymentOptions"
              />
              <Button
                v-else-if="canCreateGift"
                :label="t('Create this gift')"
                icon="pi pi-arrow-up-right"
                icon-pos="right"
                :loading="creating"
                @click="createGift"
              />
              <p v-else class="experience-offer-note" :role="offersLoading ? 'status' : undefined">
                {{
                  t(
                    offersLoading
                      ? 'Loading template experience...'
                      : 'gift.detail.offerUnavailable',
                  )
                }}
              </p>
            </template>
          </div>
          <div v-if="!showAccess" class="experience-actions">
            <Button
              v-if="canCreateGift && purchaseAvailable"
              :label="t('Create this gift')"
              icon="pi pi-arrow-up-right"
              text
              :loading="creating"
              @click="createGift"
            />
            <Button
              :label="t('Compare plans')"
              icon="gift-detail-layers pi"
              severity="secondary"
              outlined
              class="experience-compare-button"
              @click="comparePlans"
            />
          </div>
          <div
            v-if="
              purchaseAvailable && (paymentPresentation.brands.length || paymentPresentation.cards)
            "
            class="experience-payment-brands"
          >
            <h2>{{ t('gift.detail.paymentMethods') }}</h2>
            <ul class="experience-payment-labels">
              <li
                v-for="brand in paymentPresentation.brands"
                :key="brand.key"
                :data-brand="brand.key"
                :class="'experience-payment-brand--' + brand.key"
              >
                <img
                  v-if="!failedPaymentBrands.includes(brand.key)"
                  :src="paymentBrandImages[brand.key]"
                  :alt="
                    loadedPaymentBrands.includes(brand.key)
                      ? t('gift.detail.paymentLogo.' + brand.key)
                      : ''
                  "
                  :class="{ 'experience-brand-loading': !loadedPaymentBrands.includes(brand.key) }"
                  referrerpolicy="no-referrer"
                  loading="lazy"
                  decoding="async"
                  @load="loadedPaymentBrands.push(brand.key)"
                  @error="failedPaymentBrands.push(brand.key)"
                />
                <span
                  v-if="
                    !loadedPaymentBrands.includes(brand.key) ||
                    failedPaymentBrands.includes(brand.key)
                  "
                >
                  <i v-if="brand.key === 'paypal'" class="pi pi-paypal" aria-hidden="true"></i>
                  {{ brand.label }}
                </span>
              </li>
            </ul>
            <p v-if="paymentPresentation.cards" class="experience-cards-accepted">
              <i class="pi pi-credit-card" aria-hidden="true"></i>
              <span>{{ t('gift.detail.cardsAccepted') }}</span>
            </p>
          </div>
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
          <section
            v-if="auth.user && !showAccess"
            :hidden="!paymentOptionsVisible"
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
            <h2 id="individual-license-title">{{ t('gift.detail.choosePayment') }}</h2>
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
            <div v-if="offers.length" class="individual-license-list">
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
                      v-if="
                        ['pending', 'processing', 'tokenizing', 'resume'].includes(purchaseState)
                      "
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
                        v-if="
                          purchaseState === 'resume' && purchaseAttempt?.payment_method === 'qr'
                        "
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
                      <span>{{
                        t('The QR order expired. You can safely start a new payment.')
                      }}</span>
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
        </template>
      </aside>
    </div>

    <section
      v-if="individualPurchaseAccess && giftSteps.length"
      class="experience-steps experience-steps--purchased"
      aria-labelledby="gift-steps-title"
    >
      <div class="experience-enjoy-intro">
        <div class="experience-enjoy-art" aria-hidden="true">
          <img
            class="experience-enjoy-box"
            src="/gift-detail/gift-enjoy-composition.webp"
            alt=""
            width="1536"
            height="1024"
            loading="lazy"
            decoding="async"
          />
        </div>
        <div class="experience-enjoy-copy">
          <i class="pi pi-sparkles experience-enjoy-heading-sparkle" aria-hidden="true"></i>
          <h2 id="gift-steps-title" class="experience-enjoy-heading">
            {{ t('gift.detail.enjoyTitle') }}
          </h2>
          <svg class="experience-enjoy-underline" viewBox="0 0 160 14" aria-hidden="true">
            <path
              d="M3 10C43 2 96 2 157 8"
              fill="none"
              stroke="currentColor"
              stroke-linecap="round"
              stroke-width="3"
            />
          </svg>
        </div>
      </div>
      <ol class="experience-enjoy-steps">
        <li v-for="(step, index) in giftSteps" :key="step.key" class="experience-enjoy-step">
          <span class="experience-step-icon experience-icon" aria-hidden="true">
            <i :class="step.icon"></i>
          </span>
          <div>
            <strong>{{ t('gift.detail.enjoy.step.' + step.key) }}</strong>
            <p>{{ t('gift.detail.stepNote.' + step.key) }}</p>
          </div>
          <span
            v-if="index < giftSteps.length - 1"
            class="experience-enjoy-connector"
            aria-hidden="true"
          ></span>
        </li>
      </ol>
    </section>
    <section
      v-else-if="giftSteps.length"
      class="experience-steps"
      aria-labelledby="gift-steps-title"
    >
      <h2 id="gift-steps-title">
        <i class="pi pi-sparkles" aria-hidden="true"></i>{{ t('gift.detail.stepsTitle') }}
      </h2>
      <ol>
        <li v-for="(step, index) in giftSteps" :key="step.key">
          <span class="experience-step-icon experience-icon" aria-hidden="true">
            <i :class="step.icon"></i><span v-if="giftSteps.length > 1">{{ index + 1 }}</span>
          </span>
          <div>
            <strong>{{ t('gift.detail.step.' + step.key) }}</strong>
            <p>{{ t('gift.detail.stepNote.' + step.key) }}</p>
          </div>
        </li>
      </ol>
    </section>

    <div v-if="loading && !experience" class="experience-state" role="status" aria-live="polite">
      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i
      ><span>{{ t('Loading template experience...') }}</span>
    </div>
    <Message
      v-if="error"
      severity="error"
      :closable="false"
      role="alert"
      class="experience-message"
    >
      <span>{{ t(error) }}</span>
      <Button :label="t('Try again')" icon="pi pi-refresh" text @click="load()" />
    </Message>
  </section>
</template>

<style src="./template-experience.css"></style>
