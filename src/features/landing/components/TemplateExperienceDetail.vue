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
const purchaseCallout = ref(null)
const inlineCheckoutVisible = ref(false)
const inlineCheckoutLocked = ref(false)
const inlineAttemptMayExist = ref(false)
const selectedInlineMethod = ref('')
const selectedInlinePriceId = ref(null)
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
const purchaseOptionsError = ref(false)
const allOffers = ref([])
const confirmedQuoteContext = ref(null)
const selectedAddonsByPrice = ref({})
const individualProducts = ref([])
const individualProductsStatus = ref('idle')
const individualProductsLocale = ref(null)
const individualProductsById = computed(
  () => new Map(individualProducts.value.map((product) => [Number(product.id), product])),
)
const commercial = useCommercialCurrencyStore()
const quoteSelectionConfirmed = computed(() => {
  const quote = confirmedQuoteContext.value
  if (!quote || purchaseOptionsError.value) return false
  if (String(quote.currency).toUpperCase() !== String(commercial.currency).toUpperCase())
    return false
  if (String(quote.locale).toLowerCase() !== String(locale.value).toLowerCase()) return false
  const currentPrice = (props.template.prices || []).find(
    (price) => String(price.currency).toUpperCase() === String(commercial.currency).toUpperCase(),
  )
  if (Number(currentPrice?.id) !== Number(quote.templatePriceId)) return false
  const selected = selectedAddonsByPrice.value[quote.selectedOfferPriceId] || []
  return (
    JSON.stringify([...selected].map(Number).sort((a, b) => a - b)) ===
    JSON.stringify(quote.selectedAddonProductIds)
  )
})
const offers = computed(() => {
  if (!quoteSelectionConfirmed.value) return []
  return allOffers.value.filter(
    (offer) =>
      String(offer.currency).toUpperCase() === String(commercial.currency).toUpperCase() &&
      isConfirmedDurationQuote(offer, selectedAddonIds(offer)),
  )
})
const listingPrice = computed(() =>
  commercialPrice(quoteSelectionConfirmed.value ? allOffers.value : [], commercial.currency),
)
const checkoutBusy = computed(
  () => creatingAttempt.value || openingCheckout.value || validatingOffer.value,
)
const paymentOptionsVisible = computed(
  () =>
    paymentExpanded.value ||
    (!inlineCheckoutVisible.value &&
      (Boolean(offerNotice.value) || purchaseState.value !== 'idle')),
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
let individualProductsSequence = 0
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
  inlineCheckoutVisible.value = false
  inlineCheckoutLocked.value = false
  inlineAttemptMayExist.value = false
  selectedInlineMethod.value = ''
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
  confirmedQuoteContext.value = null
  purchaseOptionsError.value = false
  selectedAddonsByPrice.value = {}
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

async function openPaymentOptions(scrollToInline = false) {
  if (!auth.user?.id) return signInForPurchase()
  if (inlinePaymentOptions.value.length) {
    inlineCheckoutVisible.value = true
    if (
      inlineAttemptMayExist.value ||
      ['processing', 'pending', 'resume', 'review'].includes(purchaseState.value)
    ) {
      inlineCheckoutLocked.value = true
    }
    paymentExpanded.value = offers.value.some((offer) => optionalBenefits(offer).length > 0)
    if (!inlinePaymentOptions.value.some((option) => option.key === selectedInlineMethod.value))
      selectedInlineMethod.value = inlinePaymentOptions.value[0].key
    await nextTick()
    purchaseCallout.value?.querySelector('button')?.focus({ preventScroll: true })
    if (scrollToInline) {
      purchaseCallout.value?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }
    return
  }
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

function optionalBenefits(offer) {
  const featureAddons = (offer?.benefits || []).filter(
    (benefit) => benefit.assignment_type === 'optional' && benefit.optional_product,
  )
  const durationPackages = (offer?.duration_packages || []).map((product) => ({
    key: 'page_duration_package',
    assignment_type: 'optional',
    optional_product_id: Number(product.id),
    optional_product: product,
  }))

  return [...featureAddons, ...durationPackages]
}

function productMetadata(benefit) {
  return individualProductsById.value.get(Number(benefit?.optional_product_id)) || null
}

function templateConfiguredAddonAmount(templatePrice, productId) {
  return (templatePrice?.benefits || []).find(
    (benefit) =>
      benefit.assignment_type === 'optional' &&
      Number(benefit.optional_product_id) === Number(productId),
  )?.addon_amount_minor
}

function optionalBenefitsByType(offer, productType) {
  return optionalBenefits(offer).filter(
    (benefit) => productMetadata(benefit)?.product_type === productType,
  )
}

function optionalPackageBenefits(offer) {
  return optionalBenefitsByType(offer, 'page_package')
}

function optionalAddonBenefits(offer) {
  return optionalBenefits(offer).filter(
    (benefit) => productMetadata(benefit)?.product_type !== 'page_package',
  )
}

function quotedExtras(offer) {
  return (offer?.selected_addon_snapshot || []).filter(
    (benefit) =>
      benefit?.assignment_type === 'optional' &&
      benefit.optional_product &&
      benefit.optional_product.product_type !== 'page_package',
  )
}

function productName(benefit) {
  const metadata = productMetadata(benefit)
  const quoteProduct = benefit?.optional_product
  if (metadata && individualProductsLocale.value === locale.value) return metadata.name
  if (locale.value === 'en') {
    return quoteProduct?.name_en || quoteProduct?.name || benefit?.label_en || benefit?.label || ''
  }
  return quoteProduct?.name || benefit?.label || ''
}

function productTagline(benefit) {
  const metadata = productMetadata(benefit)
  if (!metadata || individualProductsLocale.value !== locale.value) return ''
  return metadata.tagline || ''
}

function productRecommended(benefit) {
  return productMetadata(benefit)?.is_recommended === true
}

function selectedAddonIds(offer) {
  const priceId = Number(offer?.template_price_id)
  const selected = selectedAddonsByPrice.value[priceId] ?? offer?.selected_addon_product_ids ?? []
  return [...new Set(selected.map(Number))].sort((left, right) => left - right)
}

function prepareDurationSelection(currency = commercial.currency) {
  if (individualProductsStatus.value !== 'ready') return null

  const templatePrice = (props.template.prices || []).find(
    (price) => String(price.currency).toUpperCase() === String(currency).toUpperCase(),
  )
  if (!templatePrice) return null

  const optionalProductIds = (templatePrice.benefits || [])
    .filter((benefit) => benefit.assignment_type === 'optional' && benefit.optional_product_id)
    .map((benefit) => Number(benefit.optional_product_id))
  optionalProductIds.push(
    ...(templatePrice.duration_packages || []).map((product) => Number(product.id)),
  )
  const availableProducts = optionalProductIds
    .map((id) => individualProductsById.value.get(id))
    .filter((product) => {
      if (product?.commercially_available !== true) return false
      if (product.product_type === 'page_package') return true

      const templateAddonAmount = templateConfiguredAddonAmount(templatePrice, product.id)
      const hasTemplatePricedMusic =
        product.key === 'music_addon' &&
        Number.isSafeInteger(templateAddonAmount) &&
        templateAddonAmount > 0

      return (
        hasTemplatePricedMusic ||
        product.prices?.some(
          (price) =>
            String(price.currency).toUpperCase() === String(currency).toUpperCase() &&
            price.billing_mode === 'one_time',
        )
      )
    })
  const durationProducts = availableProducts.filter(
    (product) => product.product_type === 'page_package',
  )
  if (!durationProducts.length) return null

  const priceId = Number(templatePrice.id)
  const availableIds = new Set(availableProducts.map((product) => Number(product.id)))
  const packageIds = new Set(durationProducts.map((product) => Number(product.id)))
  const previousSelection = selectedAddonsByPrice.value[priceId] || []
  const selectedIds = previousSelection.filter((id) => availableIds.has(Number(id)))
  const selectedPackages = selectedIds.filter((id) => packageIds.has(Number(id)))
  const recommended =
    selectedPackages.length === 1
      ? durationProducts.find((product) => Number(product.id) === Number(selectedPackages[0]))
      : durationProducts.find((product) => product.is_recommended === true) || durationProducts[0]
  if (!recommended) return null

  const selectedAddonProductIds = [
    ...new Set([
      ...selectedIds.filter((id) => !packageIds.has(Number(id))),
      Number(recommended.id),
    ]),
  ].sort((left, right) => left - right)
  selectedAddonsByPrice.value = {
    ...selectedAddonsByPrice.value,
    [priceId]: selectedAddonProductIds,
  }

  return {
    currency: String(currency).toUpperCase(),
    templatePriceId: priceId,
    selectedOfferPriceId: priceId,
    selectedAddonProductIds,
  }
}

function isConfirmedDurationQuote(offer, selectedProductIds = selectedAddonIds(offer)) {
  if (!offer || individualProductsStatus.value !== 'ready') return false

  const normalizedSelection = [...new Set(selectedProductIds.map(Number))].sort((a, b) => a - b)
  const quotedSelection = [...new Set((offer.selected_addon_product_ids || []).map(Number))].sort(
    (a, b) => a - b,
  )
  if (JSON.stringify(normalizedSelection) !== JSON.stringify(quotedSelection)) return false

  const durationIds = normalizedSelection.filter(
    (id) => individualProductsById.value.get(id)?.product_type === 'page_package',
  )
  if (durationIds.length !== 1) return false

  const snapshots = offer.selected_addon_snapshot || []
  const selectedDuration = snapshots.find(
    (benefit) =>
      Number(benefit.optional_product_id) === durationIds[0] &&
      benefit.optional_product?.product_type === 'page_package',
  )
  const offeredDuration = (offer.duration_packages || []).find(
    (product) => Number(product.id) === durationIds[0],
  )
  if (!selectedDuration || !offeredDuration) return false
  const quotedDurationAmount = selectedDuration.optional_product?.amount_minor
  const durationProduct = individualProductsById.value.get(durationIds[0])
  // An included duration does not carry the standalone catalog price in the quote.
  if (quotedDurationAmount !== undefined && durationProduct?.prices?.length) {
    const catalogDurationPrice = durationProduct.prices.find(
      (price) => String(price.currency).toUpperCase() === String(offer.currency).toUpperCase(),
    )
    if (
      !Number.isSafeInteger(quotedDurationAmount) ||
      !Number.isSafeInteger(catalogDurationPrice?.amount_minor) ||
      quotedDurationAmount !== catalogDurationPrice.amount_minor
    )
      return false
  }
  if (
    snapshots.length !== normalizedSelection.length ||
    new Set(snapshots.map((benefit) => Number(benefit.optional_product_id))).size !==
      snapshots.length
  )
    return false

  const currency = String(offer.currency).toUpperCase()
  const templatePrice = (props.template.prices || []).find(
    (price) => Number(price.id) === Number(offer.template_price_id),
  )
  const selectedProductPricesAreConfirmed = normalizedSelection.every((id) => {
    if (id === durationIds[0]) return true

    const snapshot = snapshots.find((benefit) => Number(benefit.optional_product_id) === id)
    const metadata = individualProductsById.value.get(id)
    const quotedAmount = snapshot?.optional_product?.amount_minor

    if (metadata?.key === 'music_addon') {
      const configuredAmount = templateConfiguredAddonAmount(templatePrice, id)

      return (
        Number.isSafeInteger(quotedAmount) &&
        quotedAmount > 0 &&
        Number.isSafeInteger(configuredAmount) &&
        configuredAmount > 0 &&
        quotedAmount === configuredAmount &&
        String(snapshot?.optional_product?.currency).toUpperCase() === currency
      )
    }

    const catalogPrice = individualProductsById.value
      .get(id)
      ?.prices?.find((price) => String(price.currency).toUpperCase() === currency)

    return (
      Number.isSafeInteger(quotedAmount) &&
      quotedAmount > 0 &&
      Number.isSafeInteger(catalogPrice?.amount_minor) &&
      catalogPrice.billing_mode === 'one_time' &&
      quotedAmount === catalogPrice.amount_minor
    )
  })
  if (!selectedProductPricesAreConfirmed) return false

  const baseAmount = Number(offer.base_amount_minor)
  const totalAmount = Number(offer.amount_minor)
  if (
    !Number.isSafeInteger(baseAmount) ||
    baseAmount < 0 ||
    !Number.isSafeInteger(totalAmount) ||
    totalAmount < 0
  )
    return false

  const confirmedAddonsAmount = snapshots
    .filter((benefit) => benefit.optional_product?.product_type !== 'page_package')
    .reduce((total, benefit) => total + benefit.optional_product.amount_minor, 0)
  const calculatedTotal = baseAmount + confirmedAddonsAmount
  return Number.isSafeInteger(calculatedTotal) && totalAmount === calculatedTotal
}

function offerOptionsReady(offer) {
  return !purchaseOptionsError.value && !offersLoading.value && isConfirmedDurationQuote(offer)
}

function addonSelected(offer, productId) {
  return selectedAddonIds(offer).includes(Number(productId))
}

function toggleAddon(offer, productId, checked) {
  if (checkoutBusy.value || purchaseState.value !== 'idle' || offersLoading.value) return
  const priceId = Number(offer.template_price_id)
  const selected = new Set(selectedAddonIds(offer))
  const selectedId = Number(productId)
  const isDurationPackage =
    productMetadata(
      optionalBenefits(offer).find((benefit) => Number(benefit.optional_product_id) === selectedId),
    )?.product_type === 'page_package'
  if (checked && isDurationPackage) {
    optionalPackageBenefits(offer).forEach((benefit) =>
      selected.delete(Number(benefit.optional_product_id)),
    )
  }
  if (checked) selected.add(selectedId)
  else selected.delete(selectedId)
  const selectedAddonProductIds = [...selected].sort((left, right) => left - right)
  selectedAddonsByPrice.value = {
    ...selectedAddonsByPrice.value,
    [priceId]: selectedAddonProductIds,
  }
  const catalogPriceId = Number(
    (props.template.prices || []).find(
      (price) => String(price.currency).toUpperCase() === String(offer.currency).toUpperCase(),
    )?.id,
  )
  void refreshPurchaseOffers(captureContext(), {
    currency: offer.currency,
    templatePriceId: catalogPriceId || priceId,
    selectedOfferPriceId: priceId,
    selectedAddonProductIds,
  }).catch(() => {})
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

const lowestOffer = computed(() => {
  const available = offers.value.filter(offerHasCheckout)
  return available.reduce(
    (lowest, offer) => (!lowest || offer.amount_minor < lowest.amount_minor ? offer : lowest),
    null,
  )
})

const inlineOfferOptions = computed(() =>
  offers.value.filter(offerHasCheckout).map((offer) => ({
    id: Number(offer.template_price_id),
    label: `${
      rightsFor(offer)
        .map((right) => right.label)
        .join(', ') || t('No additional permissions')
    } - ${displayPrice(offer)}`,
  })),
)
watch(
  inlineOfferOptions,
  (options) => {
    if (!options.some((option) => option.id === Number(selectedInlinePriceId.value))) {
      const cheapest = offers.value
        .filter(offerHasCheckout)
        .reduce(
          (lowest, offer) =>
            !lowest || Number(offer.amount_minor) < Number(lowest.amount_minor) ? offer : lowest,
          null,
        )
      selectedInlinePriceId.value = Number(cheapest?.template_price_id) || options[0]?.id || null
    }
  },
  { immediate: true },
)
const inlinePrimaryOffer = computed(() => {
  if (singleOffer.value) return singleOffer.value
  return (
    offers.value.find(
      (offer) => Number(offer.template_price_id) === Number(selectedInlinePriceId.value),
    ) || lowestOffer.value
  )
})
const inlinePaymentOptions = computed(() => {
  const methods =
    inlinePrimaryOffer.value?.checkout_methods || inlinePrimaryOffer.value?.payment_methods || []
  const choices = []
  const added = new Set()

  for (const method of methods) {
    let choice = null
    if (method?.key === 'card' && method.provider === 'mercadopago') {
      choice = {
        key: 'mercadopago',
        kind: 'hosted',
        provider: 'mercadopago',
        selectLabel: 'Continue with Mercado Pago',
      }
    } else if (method?.key === 'paypal' && method.provider === 'paypal') {
      choice = {
        key: 'paypal',
        kind: 'hosted',
        provider: 'paypal',
        selectLabel: 'Continue with PayPal',
      }
    } else if (method?.key === 'yape' && method.provider === 'mercadopago') {
      choice = { key: 'yape', kind: 'yape', selectLabel: 'Pay with Yape' }
    } else if (method?.key === 'card' && method.provider === 'culqi') {
      choice = {
        key: 'culqi-card',
        kind: 'culqi',
        method: 'card',
        selectLabel: 'Buy with card',
        actionLabel: 'Continue with card',
      }
    } else if (method?.key === 'qr' && method.provider === 'culqi') {
      choice = {
        key: 'culqi-qr',
        kind: 'culqi',
        method: 'qr',
        selectLabel: 'Pay by QR',
        actionLabel: 'Pay by QR',
      }
    }
    if (choice && !added.has(choice.key)) {
      choices.push(choice)
      added.add(choice.key)
    }
  }

  return choices
})
const selectedInlineOption = computed(
  () =>
    inlinePaymentOptions.value.find((option) => option.key === selectedInlineMethod.value) || null,
)
const inlineDirectBusy = computed(
  () => checkoutBusy.value || ['tokenizing', 'processing'].includes(purchaseState.value),
)
const inlineDirectError = computed(() =>
  selectedInlineOption.value?.kind === 'culqi' &&
  statusBelongsTo(inlinePrimaryOffer.value) &&
  ['error', 'failed', 'expired'].includes(purchaseState.value)
    ? purchaseError.value
    : '',
)
const inlineDirectRetryable = computed(
  () =>
    selectedInlineOption.value?.kind === 'culqi' &&
    statusBelongsTo(inlinePrimaryOffer.value) &&
    ['error', 'failed', 'expired'].includes(purchaseState.value),
)

watch(
  () => [
    inlinePrimaryOffer.value?.template_price_id,
    inlinePaymentOptions.value.map((option) => option.key).join('|'),
  ],
  ([priceId], previous = []) => {
    const previousPriceId = previous[0]
    if (!inlinePaymentOptions.value.some((option) => option.key === selectedInlineMethod.value))
      selectedInlineMethod.value = inlinePaymentOptions.value[0]?.key || ''
    if (priceId && previousPriceId && Number(priceId) !== Number(previousPriceId)) {
      if (!inlineAttemptMayExist.value) {
        inlineCheckoutLocked.value = false
        selectedInlineMethod.value = inlinePaymentOptions.value[0]?.key || ''
      }
    }
  },
  { immediate: true },
)

function releaseInlineCheckoutIfSafe() {
  if (
    inlineAttemptMayExist.value ||
    ['tokenizing', 'processing', 'pending', 'resume', 'review'].includes(purchaseState.value)
  )
    return

  inlineCheckoutLocked.value = false
}

async function startInlineDirectPayment() {
  const option = selectedInlineOption.value
  const offer = inlinePrimaryOffer.value
  if (!option || option.kind !== 'culqi' || !offer || inlineDirectBusy.value) return

  inlineCheckoutLocked.value = true
  if (inlineDirectRetryable.value) retryPurchase()
  try {
    if (option.method === 'card') await openCard(offer)
    else await startQr(offer)
  } catch (failure) {
    if (!inlineAttemptMayExist.value) {
      purchaseState.value = 'error'
      purchaseError.value = t(failure?.message || 'The payment could not be prepared.')
    }
  } finally {
    releaseInlineCheckoutIfSafe()
  }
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
    !Number.isSafeInteger(Number(offer?.amount_minor)) ||
    Number(offer.amount_minor) < 1 ||
    checkoutBusy.value ||
    !offerOptionsReady(offer) ||
    ['pending', 'processing', 'tokenizing', 'review'].includes(purchaseState.value)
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
const includesCustomMusic = computed(
  () =>
    offers.value.length > 0 &&
    offers.value.every((offer) =>
      (offer.included_benefit_snapshot || []).some(
        (benefit) =>
          benefit.key === 'music_enabled' &&
          benefit.assignment_type === 'included' &&
          benefit.value === true,
      ),
    ),
)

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
    inlineAttemptMayExist.value = false
    purchaseState.value = 'succeeded'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    releaseInlineCheckoutIfSafe()
    return true
  }
  if (attempt.status === 'expired' && attempt.terminal_confirmed === true) {
    inlineAttemptMayExist.value = false
    purchaseState.value = 'expired'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    releaseInlineCheckoutIfSafe()
    return true
  }
  if (attempt.status === 'failed' && attempt.terminal_confirmed === true) {
    inlineAttemptMayExist.value = false
    purchaseState.value = 'failed'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    releaseInlineCheckoutIfSafe()
    return true
  }
  if (attempt.manual_review_required === true || attempt.status === 'review') {
    inlineAttemptMayExist.value = true
    if (inlineCheckoutVisible.value) inlineCheckoutLocked.value = true
    purchaseState.value = 'review'
    clearPoll()
    return true
  }

  inlineAttemptMayExist.value = true
  if (inlineCheckoutVisible.value) inlineCheckoutLocked.value = true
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
  const selectedIds = offer?.selected_addon_product_ids || []
  const saved = context.userId
    ? readTemplateCheckoutAttempt(context.userId, context.templateId)
    : null
  if (
    saved &&
    saved.template_price_id === Number(offer.template_price_id) &&
    saved.payment_method === method &&
    JSON.stringify(saved.selected_addon_product_ids || []) === JSON.stringify(selectedIds)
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

  const requestToken = Symbol('template-checkout-submit')
  submitRequestToken = requestToken
  try {
    const payload = templateCheckoutPayload(
      offer.template_price_id,
      method,
      idempotencyKey,
      sourceId,
      offer.offer_version,
      offer.selected_addon_product_ids || [],
    )
    saveTemplateCheckoutAttempt(context.userId, context.templateId, {
      template_price_id: Number(offer.template_price_id),
      payment_method: method,
      idempotency_key: idempotencyKey,
      attempt_uuid: null,
      selected_addon_product_ids: offer.selected_addon_product_ids || [],
    })
    creatingAttempt.value = true
    purchaseState.value = 'processing'
    purchaseError.value = ''
    inlineAttemptMayExist.value = true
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
      inlineAttemptMayExist.value = false
      releaseInlineCheckoutIfSafe()
      return
    }
    if (failure.status === 409 && failure.data?.manual_review_required === true) {
      clearPoll()
      activePurchasePriceId.value = Number(offer.template_price_id)
      purchaseAttempt.value = {
        template_id: context.templateId,
        template_price_id: Number(offer.template_price_id),
        idempotency_key: idempotencyKey,
        payment_method: method,
        status: 'review',
        manual_review_required: true,
      }
      purchaseState.value = 'review'
      purchaseError.value = ''
      inlineAttemptMayExist.value = true
      if (inlineCheckoutVisible.value) inlineCheckoutLocked.value = true
      return
    }
    if (failure.status === 409) {
      clearTemplateCheckoutAttempt(context.userId, context.templateId)
      activeIdempotencyKey = null
      purchaseAttempt.value = null
      inlineAttemptMayExist.value = false
      purchaseState.value = 'idle'
      purchaseError.value = ''
      await handleOfferConflict(context)
      releaseInlineCheckoutIfSafe()
      return
    }
    purchaseState.value = 'error'
    purchaseError.value = t(failure.message)
    releaseInlineCheckoutIfSafe()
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
        inlineAttemptMayExist.value = false
        releaseInlineCheckoutIfSafe()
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
    checkoutInstance = null
    purchaseState.value = 'error'
    purchaseError.value = t(failure.message)
    inlineAttemptMayExist.value = false
    releaseInlineCheckoutIfSafe()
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

async function refreshPurchaseOffers(
  context = captureContext(),
  selection = null,
  { preserveConfirmedQuote = false } = {},
) {
  if (!isCurrentContext(context)) return null
  const request = ++offerSequence
  offersLoading.value = true
  purchaseOptionsError.value = false
  if (!preserveConfirmedQuote) confirmedQuoteContext.value = null
  try {
    if (
      individualProductsStatus.value !== 'ready' ||
      individualProductsLocale.value !== locale.value
    ) {
      const loaded = await loadIndividualProducts()
      if (!loaded) throw new Error('Individual purchase options could not be loaded.')
    }
    const confirmedSelection = selection || prepareDurationSelection()
    if (!confirmedSelection) throw new Error('A page duration package is unavailable.')

    const result = await catalogService.purchaseOffers(context.slug, confirmedSelection)
    if (!isCurrentContext(context) || request !== offerSequence) return null
    const quotedOffers = Array.isArray(result?.data?.purchase_offers)
      ? result.data.purchase_offers
      : []
    const selectedCurrencyOffer = quotedOffers.find(
      (offer) =>
        String(offer.currency).toUpperCase() === confirmedSelection.currency &&
        Number(offer.template_price_id) ===
          Number(confirmedSelection.selectedOfferPriceId || confirmedSelection.templatePriceId),
    )
    if (
      !isConfirmedDurationQuote(selectedCurrencyOffer, confirmedSelection.selectedAddonProductIds)
    ) {
      throw new Error('The selected page duration price could not be confirmed.')
    }
    allOffers.value = quotedOffers
    confirmedQuoteContext.value = {
      currency: confirmedSelection.currency,
      locale: String(locale.value).toLowerCase(),
      templatePriceId: Number(confirmedSelection.templatePriceId),
      selectedOfferPriceId: Number(
        confirmedSelection.selectedOfferPriceId || confirmedSelection.templatePriceId,
      ),
      selectedAddonProductIds: [...confirmedSelection.selectedAddonProductIds]
        .map(Number)
        .sort((left, right) => left - right),
    }
    return allOffers.value
  } catch (failure) {
    if (isCurrentContext(context) && request === offerSequence) {
      allOffers.value = []
      confirmedQuoteContext.value = null
      purchaseOptionsError.value = true
    }
    throw failure
  } finally {
    if (isCurrentContext(context) && request === offerSequence) offersLoading.value = false
  }
}

async function loadIndividualProducts(force = false) {
  const requestedLocale = locale.value
  if (
    !force &&
    individualProductsStatus.value === 'ready' &&
    individualProductsLocale.value === requestedLocale
  )
    return true

  const request = ++individualProductsSequence
  individualProductsStatus.value = 'loading'
  try {
    const result = await catalogService.individualProducts(requestedLocale)
    if (request !== individualProductsSequence || requestedLocale !== locale.value) return false
    individualProducts.value = Array.isArray(result?.data) ? result.data : []
    individualProductsLocale.value = requestedLocale
    individualProductsStatus.value = 'ready'
    return true
  } catch {
    if (request !== individualProductsSequence || requestedLocale !== locale.value) return false
    individualProductsStatus.value = 'error'
    individualProducts.value = []
    individualProductsLocale.value = null
    return false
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
    const selectedAddonProductIds = selectedAddonIds(displayedOffer)
    const catalogPriceId = Number(
      (props.template.prices || []).find(
        (price) =>
          String(price.currency).toUpperCase() === String(displayedOffer.currency).toUpperCase(),
      )?.id,
    )
    const offerPriceId = Number(displayedOffer.template_price_id)
    selectedAddonsByPrice.value = {
      ...selectedAddonsByPrice.value,
      [offerPriceId]: selectedAddonProductIds,
    }
    const currentOffers = await refreshPurchaseOffers(
      context,
      {
        currency: displayedOffer.currency,
        templatePriceId: catalogPriceId || offerPriceId,
        selectedOfferPriceId: offerPriceId,
        selectedAddonProductIds,
      },
      { preserveConfirmedQuote: true },
    )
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

function retryPurchaseOptions() {
  purchaseOptionsError.value = false
  void refreshPurchaseOffers(captureContext()).catch(() => {})
}

function cancelCardCheckout() {
  if (purchaseState.value !== 'tokenizing' || inlineAttemptMayExist.value) return
  checkoutSession = null
  checkoutInstance?.close?.()
  checkoutInstance = null
  purchaseState.value = 'idle'
  purchaseError.value = ''
  inlineAttemptMayExist.value = false
  releaseInlineCheckoutIfSafe()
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
  () => {
    const context = captureContext()
    void load(context)
    individualProductsStatus.value = 'idle'
    void refreshPurchaseOffers(context).catch(() => {})
  },
)
watch(
  () => commercial.currency,
  () => void refreshPurchaseOffers(captureContext()).catch(() => {}),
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
        v-if="purchaseAvailable && !inlineCheckoutVisible"
        class="experience-mobile-buy"
        :label="t('gift.detail.quickBuy')"
        icon="pi pi-shopping-cart"
        text
        :disabled="offersLoading || checkoutBusy"
        @click="openPaymentOptions(true)"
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
            <li v-if="includesCustomMusic">
              <i class="pi pi-check-circle" aria-hidden="true"></i>
              <strong>{{ t('gift.detail.includes.customMusic') }}</strong>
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
          <div ref="purchaseCallout" class="experience-purchase-callout">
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
                <strong class="experience-purchase-total">{{
                  displayPrice(singleOffer || lowestOffer)
                }}</strong>
              </div>
              <Message
                v-if="purchaseOptionsError && !paymentOptionsVisible"
                severity="error"
                :closable="false"
                role="alert"
              >
                <span>{{ t('gift.detail.quoteFailed') }}</span>
                <Button
                  :label="t('Try again')"
                  icon="pi pi-refresh"
                  text
                  :disabled="offersLoading"
                  @click="retryPurchaseOptions"
                />
              </Message>
              <Message
                v-else-if="offersLoading && !offers.length && !paymentOptionsVisible"
                severity="secondary"
                :closable="false"
                role="status"
              >
                {{ t('gift.detail.quoteLoading') }}
              </Message>
              <AlternateCurrencyButton
                v-if="!offers.length && listingPrice.alternate"
                :currency="listingPrice.alternate"
              />
              <p v-if="purchaseAvailable" class="experience-safe-payment">
                <i class="pi pi-shield" aria-hidden="true"></i>{{ t('gift.detail.safePayment') }}
              </p>
              <Button
                v-if="purchaseAvailable && !inlineCheckoutVisible"
                :label="t('gift.detail.buy')"
                icon="pi pi-shopping-cart"
                :disabled="offersLoading || checkoutBusy"
                :aria-expanded="
                  auth.user ? paymentOptionsVisible || inlineCheckoutVisible : undefined
                "
                :aria-controls="
                  auth.user
                    ? inlineCheckoutVisible
                      ? 'inline-template-checkout'
                      : 'individual-license'
                    : undefined
                "
                @click="openPaymentOptions"
              />
              <div
                v-else-if="purchaseAvailable && inlineCheckoutVisible && inlinePrimaryOffer"
                id="inline-template-checkout"
                class="experience-inline-checkout"
              >
                <select
                  v-if="inlineOfferOptions.length > 1"
                  v-model.number="selectedInlinePriceId"
                  :aria-label="t('Purchase option')"
                  :disabled="inlineCheckoutLocked || checkoutBusy || offersLoading"
                >
                  <option v-for="option in inlineOfferOptions" :key="option.id" :value="option.id">
                    {{ option.label }}
                  </option>
                </select>
                <select
                  v-if="inlinePaymentOptions.length > 1"
                  v-model="selectedInlineMethod"
                  :aria-label="t('Payment provider')"
                  :disabled="inlineCheckoutLocked || checkoutBusy || offersLoading"
                >
                  <option
                    v-for="option in inlinePaymentOptions"
                    :key="option.key"
                    :value="option.key"
                  >
                    {{ t(option.selectLabel) }}
                  </option>
                </select>
                <HostedCheckout
                  v-if="selectedInlineOption?.kind === 'hosted'"
                  :key="`${inlinePrimaryOffer.template_price_id}-${selectedInlineOption.provider}`"
                  :price="inlinePrimaryOffer"
                  product="template"
                  :template-id="Number(template.id)"
                  :provider="selectedInlineOption.provider"
                  :allowed="
                    !checkoutBusy &&
                    !offersLoading &&
                    Number(inlinePrimaryOffer.amount_minor) > 0 &&
                    offerOptionsReady(inlinePrimaryOffer)
                  "
                  :before-start="confirmCurrentOffer"
                  :on-offer-conflict="handleOfferConflict"
                  @starting="inlineCheckoutLocked = true"
                  @lock-change="inlineCheckoutLocked = $event"
                />
                <MercadoPagoYapeCheckout
                  v-else-if="selectedInlineOption?.kind === 'yape'"
                  :key="`${inlinePrimaryOffer.template_price_id}-yape`"
                  :price="inlinePrimaryOffer"
                  product="template"
                  :template-id="Number(template.id)"
                  :allowed="
                    !checkoutBusy &&
                    !offersLoading &&
                    Number(inlinePrimaryOffer.amount_minor) > 0 &&
                    offerOptionsReady(inlinePrimaryOffer)
                  "
                  :before-start="confirmCurrentOffer"
                  :on-offer-conflict="handleOfferConflict"
                  @selection-locked="inlineCheckoutLocked = true"
                  @selection-unlocked="inlineCheckoutLocked = false"
                />
                <Button
                  v-else-if="selectedInlineOption?.kind === 'culqi'"
                  :label="t(inlineDirectRetryable ? 'Try again' : selectedInlineOption.actionLabel)"
                  :icon="
                    selectedInlineOption.method === 'qr' ? 'pi pi-qrcode' : 'pi pi-credit-card'
                  "
                  :loading="inlineDirectBusy"
                  :disabled="
                    inlineDirectBusy ||
                    !canStartMethod(inlinePrimaryOffer, selectedInlineOption.method)
                  "
                  @click="startInlineDirectPayment"
                />
                <Button
                  v-if="selectedInlineOption?.kind === 'culqi' && purchaseState === 'tokenizing'"
                  :label="t('Cancel card payment')"
                  icon="pi pi-times"
                  text
                  @click="cancelCardCheckout"
                />
                <Message v-if="offerNotice" severity="warn" :closable="false" role="alert">
                  {{ t(offerNotice) }}
                </Message>
                <Message
                  v-else-if="inlineDirectError"
                  severity="error"
                  :closable="false"
                  role="alert"
                >
                  {{ inlineDirectError }}
                </Message>
                <Message
                  v-else-if="
                    selectedInlineOption?.kind === 'culqi' &&
                    statusBelongsTo(inlinePrimaryOffer) &&
                    ['processing', 'pending', 'review'].includes(purchaseState)
                  "
                  :severity="purchaseState === 'review' ? 'warn' : 'info'"
                  :closable="false"
                  role="status"
                >
                  {{
                    t(
                      purchaseState === 'review'
                        ? 'This payment needs manual review before access can be granted.'
                        : 'gift.detail.pendingAccess',
                    )
                  }}
                  <Button
                    v-if="
                      selectedInlineOption.method === 'qr' &&
                      purchaseAttempt?.order_id &&
                      purchaseState === 'pending'
                    "
                    :label="t('Open the same QR payment')"
                    text
                    :disabled="checkoutBusy"
                    @click="openOrder()"
                  />
                </Message>
              </div>
              <Button
                v-else-if="canCreateGift"
                :label="t('Create this gift')"
                icon="pi pi-arrow-up-right"
                icon-pos="right"
                :loading="creating"
                @click="createGift"
              />
              <p v-else-if="!offersLoading && !purchaseOptionsError" class="experience-offer-note">
                {{ t('gift.detail.offerUnavailable') }}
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
              v-if="offerNotice && !inlineCheckoutVisible"
              class="template-purchase-banner"
              severity="warn"
              :closable="false"
              role="alert"
            >
              {{ t(offerNotice) }}
            </Message>
            <Message
              v-if="unlistedPendingAttempt && !inlineCheckoutVisible"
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
            <h2
              v-if="quoteSelectionConfirmed && offers.length && !purchaseOptionsError"
              id="individual-license-title"
            >
              {{
                t(
                  inlineCheckoutVisible
                    ? 'gift.detail.configurePurchase'
                    : 'gift.detail.choosePayment',
                )
              }}
            </h2>
            <div v-if="offers.length" class="individual-license-list">
              <Card
                v-for="offer in offers"
                :key="offer.template_price_id"
                class="individual-license-card"
              >
                <template #content>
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
                  <template v-if="optionalBenefits(offer).length">
                    <p
                      v-if="individualProductsStatus === 'loading'"
                      class="template-offer-options-status"
                      role="status"
                    >
                      {{ t('Loading individual purchase options...') }}
                    </p>
                    <Message
                      v-else-if="individualProductsStatus === 'error'"
                      severity="warn"
                      :closable="false"
                      role="status"
                    >
                      <span>{{ t('Individual purchase options could not be loaded.') }}</span>
                      <Button :label="t('Try again')" text @click="loadIndividualProducts(true)" />
                    </Message>
                    <template v-else-if="individualProductsStatus === 'ready'">
                      <fieldset
                        v-if="optionalPackageBenefits(offer).length > 1"
                        class="template-offer-addons template-offer-packages"
                        :disabled="offersLoading || checkoutBusy || purchaseState !== 'idle'"
                      >
                        <legend>{{ t('Page duration') }}</legend>
                        <label
                          v-for="benefit in optionalPackageBenefits(offer)"
                          :key="benefit.optional_product_id"
                          class="template-offer-addon template-offer-duration-option"
                          :class="{
                            'template-offer-addon--selected': addonSelected(
                              offer,
                              benefit.optional_product_id,
                            ),
                          }"
                        >
                          <input
                            type="radio"
                            :name="`page-duration-${offer.template_price_id}`"
                            :checked="addonSelected(offer, benefit.optional_product_id)"
                            :aria-label="productName(benefit)"
                            @change="
                              toggleAddon(offer, benefit.optional_product_id, $event.target.checked)
                            "
                          />
                          <span class="template-offer-addon-copy">
                            <strong>{{ productName(benefit) }}</strong>
                            <small v-if="productTagline(benefit)">{{
                              productTagline(benefit)
                            }}</small>
                            <Tag
                              v-if="productRecommended(benefit)"
                              class="template-offer-recommended"
                              :value="t('Recommended')"
                              severity="contrast"
                            />
                          </span>
                        </label>
                      </fieldset>
                      <fieldset
                        v-if="optionalAddonBenefits(offer).length"
                        class="template-offer-addons template-offer-extras"
                        :disabled="offersLoading || checkoutBusy || purchaseState !== 'idle'"
                      >
                        <legend>{{ t('Optional add-ons') }}</legend>
                        <label
                          v-for="benefit in optionalAddonBenefits(offer)"
                          :key="benefit.optional_product_id"
                          class="template-offer-addon"
                          :class="{
                            'template-offer-addon--selected': addonSelected(
                              offer,
                              benefit.optional_product_id,
                            ),
                          }"
                        >
                          <input
                            type="checkbox"
                            :checked="addonSelected(offer, benefit.optional_product_id)"
                            :aria-label="`${productName(benefit)} ${formatPrice(benefit.optional_product, locale === 'es' ? 'es-PE' : 'en-US')}`"
                            @change="
                              toggleAddon(offer, benefit.optional_product_id, $event.target.checked)
                            "
                          />
                          <span class="template-offer-addon-copy">
                            <strong>{{ productName(benefit) }}</strong>
                            <small v-if="benefit.label || benefit.label_en">{{
                              locale === 'en' ? benefit.label_en || benefit.label : benefit.label
                            }}</small>
                          </span>
                          <span class="template-offer-addon-price">
                            +{{
                              formatPrice(
                                benefit.optional_product,
                                locale === 'es' ? 'es-PE' : 'en-US',
                              )
                            }}
                          </span>
                        </label>
                      </fieldset>
                    </template>
                  </template>
                  <section
                    v-if="offerOptionsReady(offer) && quotedExtras(offer).length > 0"
                    class="template-purchase-summary"
                    :aria-label="t('gift.detail.purchaseSummary')"
                    aria-live="polite"
                  >
                    <h3>{{ t('gift.detail.purchaseSummary') }}</h3>
                    <dl>
                      <div class="template-purchase-summary__row">
                        <dt>{{ t('gift.detail.templatePrice') }}</dt>
                        <dd>
                          {{
                            displayPrice({
                              amount_minor: Number(offer.base_amount_minor),
                              currency: offer.currency,
                            })
                          }}
                        </dd>
                      </div>
                      <div
                        v-for="benefit in quotedExtras(offer)"
                        :key="`extra-${benefit.optional_product_id}`"
                        class="template-purchase-summary__row"
                      >
                        <dt>
                          <span>{{ productName(benefit) }}</span>
                          <small>{{ t('gift.detail.optionalExtra') }}</small>
                        </dt>
                        <dd>{{ displayPrice(benefit.optional_product) }}</dd>
                      </div>
                      <div
                        class="template-purchase-summary__row template-purchase-summary__row--total"
                      >
                        <dt>{{ t('gift.detail.confirmedTotal') }}</dt>
                        <dd>
                          <strong class="individual-license-price">{{
                            displayPrice(offer)
                          }}</strong>
                        </dd>
                      </div>
                    </dl>
                  </section>
                  <HostedCheckout
                    v-if="auth.user && !hasTemplateAccess && !inlineCheckoutVisible"
                    :price="offer"
                    product="template"
                    :template-id="Number(template.id)"
                    :allowed="
                      !checkoutBusy && Number(offer.amount_minor) > 0 && offerOptionsReady(offer)
                    "
                    :before-start="confirmCurrentOffer"
                    :on-offer-conflict="handleOfferConflict"
                  />
                  <MercadoPagoYapeCheckout
                    v-if="auth.user && !hasTemplateAccess && !inlineCheckoutVisible"
                    :price="offer"
                    product="template"
                    :template-id="Number(template.id)"
                    :allowed="
                      !checkoutBusy && Number(offer.amount_minor) > 0 && offerOptionsReady(offer)
                    "
                    :before-start="confirmCurrentOffer"
                    :on-offer-conflict="handleOfferConflict"
                  />
                  <div
                    v-if="
                      auth.user &&
                      offerMethods(offer).length &&
                      !hasTemplateAccess &&
                      !inlineCheckoutVisible
                    "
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
                      !inlineCheckoutVisible &&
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
                      v-else-if="purchaseState === 'review'"
                      severity="warn"
                      :closable="false"
                      role="status"
                    >
                      {{ t('This payment needs manual review before access can be granted.') }}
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
              v-if="purchaseOptionsError && paymentOptionsVisible"
              severity="error"
              :closable="false"
              role="alert"
            >
              <span>{{ t('Individual purchase options could not be loaded.') }}</span>
              <Button
                :label="t('Try again')"
                icon="pi pi-refresh"
                text
                :disabled="offersLoading"
                @click="retryPurchaseOptions"
              />
            </Message>
            <Message
              v-else-if="offersLoading && !offers.length && paymentOptionsVisible"
              severity="secondary"
              :closable="false"
              role="status"
            >
              {{ t('Loading individual purchase options...') }}
            </Message>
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
