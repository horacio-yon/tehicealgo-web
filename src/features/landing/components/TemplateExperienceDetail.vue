<script setup>
import { templateMetadata } from '@/shared/services/templateMetadata.js'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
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
import { useRoute, useRouter } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import {
  checkoutTemplateAttempt,
  checkoutTemplateStart,
  createCheckoutIdempotencyKey,
  readTemplateCheckoutAttempt,
  saveTemplateCheckoutAttempt,
  clearTemplateCheckoutAttempt,
  templateCheckoutMethodAvailable,
  templateCheckoutPayload,
} from '@/shared/services/checkout.js'
import { openCulqiCardCheckout, openCulqiOrderCheckout } from '../services/culqiCheckout.js'
import { workspaceService } from '@/shared/services/workspace.js'

const props = defineProps({ template: { type: Object, required: true } })
const emit = defineEmits(['close'])
const { t, locale } = useLocale()
const router = useRouter()
const route = useRoute()
const isFree = computed(() => props.template.is_premium === false)
const auth = useAuthStore()
const experience = ref(null)
const experienceTitle = ref(null)
const experienceTitleDecorationWidth = ref(0)
const experienceRoot = ref(null)
const inlineCheckoutLocked = ref(false)
const inlineAttemptMayExist = ref(false)
const selectedInlineMethod = ref('')
const selectedInlinePriceId = ref(null)
const restoredInlineSelection = ref(null)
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
    Boolean(auth.user?.id) &&
    !showAccess.value &&
    (purchaseAvailable.value ||
      Boolean(offerNotice.value) ||
      purchaseOptionsError.value ||
      offersLoading.value ||
      inlineCheckoutLocked.value ||
      inlineAttemptMayExist.value ||
      purchaseState.value !== 'idle'),
)
const confirmedPurchase = computed(
  () =>
    purchaseState.value === 'succeeded' &&
    purchaseAttempt.value?.status === 'succeeded' &&
    purchaseAttempt.value?.purchase_confirmed === true,
)
const catalogPurchased = computed(
  () =>
    props.template.catalog_access === 'purchased' ||
    props.template.access_sources?.includes('purchase'),
)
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

const purchaseAvailable = computed(() => !showAccess.value && offers.value.some(offerHasCheckout))
const canCreateGift = computed(() => isFree.value)
const metadata = computed(() =>
  templateMetadata({ ...props.template, ...experience.value?.template }, locale.value),
)
const detailValue = computed(() => {
  const template = { ...experience.value?.template, ...metadata.value }
  const description = template?.description?.trim()
  const identity = [template?.name, template?.slug]
    .filter(Boolean)
    .map((value) => value.trim().toLocaleLowerCase())
  return description && !identity.includes(description.toLocaleLowerCase())
    ? description
    : t('gift.detail.value')
})
const displayTitle = computed(() => metadata.value.name)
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
let experienceTitleResizeObserver = null
let experienceTitleMutationObserver = null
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

function updateExperienceTitleDecorationWidth() {
  const title = experienceTitle.value
  if (!title) return

  const range = document.createRange()
  range.selectNodeContents(title)
  const lineWidths = Array.from(range.getClientRects())
    .map((rect) => rect.width)
    .filter((width) => width > 0)

  experienceTitleDecorationWidth.value = Math.min(
    title.clientWidth,
    Math.ceil(Math.max(0, ...lineWidths)),
  )
}

function continueToPurchase() {
  if (!auth.user?.id) signInForPurchase()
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
    if (restoredInlineSelection.value) {
      if (options.some((option) => option.id === restoredInlineSelection.value.priceId))
        selectedInlinePriceId.value = restoredInlineSelection.value.priceId
      return
    }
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
const selectedInlineOfferList = computed(() =>
  inlinePrimaryOffer.value ? [inlinePrimaryOffer.value] : [],
)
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
const inlinePurchaseButtonLabel = computed(() => {
  const option = selectedInlineOption.value
  if (!auth.user?.id && option?.kind === 'hosted' && option.provider === 'mercadopago') {
    return 'Pay with Mercado Pago'
  }

  return option?.selectLabel || 'Continue with Mercado Pago'
})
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
    restoredInlineSelection.value?.priceId,
    restoredInlineSelection.value?.optionKey,
  ],
  ([priceId], previous = []) => {
    const previousPriceId = previous[0]
    const recovered = restoredInlineSelection.value
    if (recovered && Number(priceId) === recovered.priceId) {
      const option = inlinePaymentOptions.value.find((entry) => entry.key === recovered.optionKey)
      if (option) {
        selectedInlineMethod.value = option.key
        inlineCheckoutLocked.value = recovered.locked
        restoredInlineSelection.value = null
        return
      }
    }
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
const includesPermanentPage = computed(() =>
  offers.value.some((offer) =>
    (offer.selected_addon_snapshot || []).some(
      (benefit) =>
        benefit?.assignment_type === 'optional' &&
        benefit.optional_product?.product_type === 'page_package' &&
        benefit.optional_product?.is_permanent === true,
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
  if (isFree.value && !individualPurchaseAccess.value)
    return [
      { key: 'create', icon: 'pi pi-gift' },
      { key: 'customize', icon: 'pi pi-pencil' },
      { key: 'share', icon: 'pi pi-share-alt' },
    ]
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

    const { gsap } = await import('gsap').catch(() => ({}))
    if (disposed || !gsap) return
    motion = gsap.matchMedia()
    motion.add(
      '(prefers-reduced-motion: no-preference)',
      (context) => {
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
      provider: attempt.provider,
      purchase_kind: attempt.purchase_kind || 'template',
      selected_addon_product_ids: attempt.selected_addon_product_ids || [],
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
  if (activePurchasePriceId.value) selectedInlinePriceId.value = activePurchasePriceId.value
  rememberAttempt(attempt, context)

  if (attempt.status === 'succeeded' && attempt.purchase_confirmed === true) {
    inlineAttemptMayExist.value = false
    purchaseState.value = 'succeeded'
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    releaseInlineCheckoutIfSafe()
    return true
  }
  if (
    ['cancelled', 'expired', 'failed'].includes(attempt.status) &&
    attempt.terminal_confirmed === true &&
    attempt.can_retry === true
  ) {
    inlineAttemptMayExist.value = false
    purchaseState.value = attempt.status === 'cancelled' ? 'idle' : attempt.status
    clearPoll()
    clearTemplateCheckoutAttempt(context.userId, context.templateId)
    activeIdempotencyKey = null
    purchaseAttempt.value = null
    releaseInlineCheckoutIfSafe()
    return true
  }
  if (attempt.manual_review_required === true || attempt.status === 'review') {
    inlineAttemptMayExist.value = true
    inlineCheckoutLocked.value = true
    purchaseState.value = 'review'
    clearPoll()
    return true
  }

  inlineAttemptMayExist.value = true
  inlineCheckoutLocked.value = true
  purchaseState.value = 'pending'
  schedulePoll(attempt.uuid, 4500, context)
  return true
}

function confirmTemplatePurchase(attempt) {
  if (
    Number(attempt?.template_id) !== Number(props.template.id) ||
    attempt?.status !== 'succeeded' ||
    attempt?.purchase_confirmed !== true
  ) {
    return
  }

  clearPoll()
  purchaseAttempt.value = attempt
  activePurchasePriceId.value = Number(attempt.template_price_id) || null
  purchaseState.value = 'succeeded'
  purchaseError.value = ''
  inlineCheckoutLocked.value = false
  inlineAttemptMayExist.value = false
  clearTemplateCheckoutAttempt(auth.user.id, Number(props.template.id))
}

function resolveTemplateAttempt(attempt) {
  if (
    Number(attempt?.template_id) !== Number(props.template.id) ||
    !['cancelled', 'failed', 'expired'].includes(attempt?.status) ||
    attempt?.terminal_confirmed !== true ||
    attempt?.can_retry !== true ||
    attempt?.purchase_confirmed === true
  ) {
    return
  }

  clearPoll()
  purchaseAttempt.value = null
  activePurchasePriceId.value = null
  activeIdempotencyKey = null
  inlineAttemptMayExist.value = false
  purchaseState.value = 'idle'
  purchaseError.value = ''
  inlineCheckoutLocked.value = false
  clearTemplateCheckoutAttempt(auth.user.id, Number(props.template.id))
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
    await restoreAttemptOfferSelection(
      {
        template_price_id: attempt.template_price_id,
        selected_addon_product_ids: attempt.selected_addon_product_ids || [],
      },
      context,
    )
    if (!isCurrentContext(context)) return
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
  if (isFree.value) return
  if (!context.userId || !isCurrentContext(context)) return
  const saved = readTemplateCheckoutAttempt(context.userId, context.templateId)
  let hostedRecord = null
  let yapeRecord = null
  try {
    hostedRecord = JSON.parse(
      sessionStorage.getItem(hostedStorageKey(context.userId, 'template', context.templateId)) ||
        'null',
    )
    yapeRecord = JSON.parse(
      sessionStorage.getItem(yapeStorageKey(context.userId, 'template', context.templateId)) ||
        'null',
    )
    if (saved || hostedRecord || yapeRecord) inlineCheckoutLocked.value = true
  } catch {
    // Existing checkout components handle storage errors when a payment starts.
  }
  const recoveredRecord =
    hostedRecord ||
    yapeRecord ||
    (saved
      ? {
          priceId: saved.template_price_id,
          method: saved.payment_method,
          selectedAddonProductIds: saved.selected_addon_product_ids || [],
          uuid: saved.attempt_uuid,
        }
      : null)
  const offerRecord = saved?.attempt_uuid ? saved : recoveredRecord
  if (recoveredRecord) {
    const provider =
      recoveredRecord.option?.provider ||
      recoveredRecord.provider ||
      (['card', 'qr'].includes(recoveredRecord.method) ? 'culqi' : null)
    const method = recoveredRecord.option?.key || recoveredRecord.method
    const optionKey =
      method === 'yape'
        ? 'yape'
        : provider === 'paypal'
          ? 'paypal'
          : provider === 'mercadopago'
            ? 'mercadopago'
            : provider === 'culqi'
              ? `culqi-${method}`
              : null
    const priceId = Number(recoveredRecord.priceId ?? recoveredRecord.template_price_id)
    if (Number.isSafeInteger(priceId) && priceId > 0) selectedInlinePriceId.value = priceId
    restoredInlineSelection.value = {
      priceId,
      optionKey,
      locked: Boolean(recoveredRecord.uuid || recoveredRecord.postMayHaveStarted),
    }
    inlineCheckoutLocked.value = Boolean(recoveredRecord.uuid || recoveredRecord.postMayHaveStarted)
  }
  if (offerRecord) await restoreAttemptOfferSelection(offerRecord, context)
  if (!saved) return
  if (!isCurrentContext(context)) return
  activePurchasePriceId.value = Number(saved.template_price_id) || null
  if (activePurchasePriceId.value) selectedInlinePriceId.value = activePurchasePriceId.value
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
      inlineAttemptMayExist.value = false
      inlineCheckoutLocked.value = false
      activeIdempotencyKey = null
      clearTemplateCheckoutAttempt(context.userId, context.templateId)
    }
  } catch {
    // Retain the original key when the status lookup fails.
  }
}

function signInForPurchase() {
  router.push({ path: '/login', query: { redirect: returnPath.value } })
}

async function restoreAttemptOfferSelection(record, context) {
  const priceId = Number(record?.template_price_id ?? record?.priceId)
  const price = (props.template.prices || []).find((entry) => Number(entry.id) === priceId)
  const addonSelection = record?.selected_addon_product_ids ?? record?.selectedAddonProductIds
  const selectedAddonProductIds = Array.isArray(addonSelection)
    ? [...new Set(addonSelection.map(Number))].sort((left, right) => left - right)
    : []

  if (!price || !isCurrentContext(context)) return
  selectedInlinePriceId.value = priceId
  selectedAddonsByPrice.value = {
    ...selectedAddonsByPrice.value,
    [priceId]: selectedAddonProductIds,
  }

  try {
    await refreshPurchaseOffers(
      context,
      {
        currency: String(price.currency).toUpperCase(),
        templatePriceId: priceId,
        selectedOfferPriceId: priceId,
        selectedAddonProductIds,
      },
      { preserveConfirmedQuote: true },
    )
  } catch {
    // The saved attempt remains locked if its current quote cannot be refreshed.
  }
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
      inlineCheckoutLocked.value = true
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
  if (isFree.value || !isCurrentContext(context)) return null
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
  if (creating.value || !isFree.value) return
  if (!auth.user?.id) {
    return router.push({ path: '/login', query: { redirect: returnPath.value + '&create=1' } })
  }
  const context = captureContext()
  creating.value = true
  createError.value = ''
  try {
    const result = await workspaceService.create(props.template)
    if (isCurrentContext(context)) await router.push('/editor/projects/' + result.data.id)
  } catch (failure) {
    if (isCurrentContext(context)) createError.value = failure.message
  } finally {
    creating.value = false
  }
}

async function resumeFreeCreation() {
  if (!isFree.value || !auth.user?.id || route.query.create !== '1') return
  await router.replace({ path: route.path, query: { ...route.query, create: undefined } })
  await createGift()
}

onMounted(async () => {
  const title = experienceTitle.value
  if (title && typeof ResizeObserver !== 'undefined') {
    experienceTitleResizeObserver = new ResizeObserver(updateExperienceTitleDecorationWidth)
    experienceTitleResizeObserver.observe(title)
  }
  if (title && typeof MutationObserver !== 'undefined') {
    experienceTitleMutationObserver = new MutationObserver(updateExperienceTitleDecorationWidth)
    experienceTitleMutationObserver.observe(title, {
      characterData: true,
      childList: true,
      subtree: true,
    })
  }
  window.addEventListener('resize', updateExperienceTitleDecorationWidth, { passive: true })
  void document.fonts?.ready?.then(updateExperienceTitleDecorationWidth)
  updateExperienceTitleDecorationWidth()

  const context = captureContext()
  void refreshPurchaseOffers(context).catch(() => {})
  await load(context)
  if (isCurrentContext(context)) {
    await focusExperienceTitle()
    updateExperienceTitleDecorationWidth()
    await restoreAttempt(context)
    await resumeFreeCreation()
  }
})
onBeforeUnmount(() => {
  experienceTitleResizeObserver?.disconnect()
  experienceTitleMutationObserver?.disconnect()
  window.removeEventListener('resize', updateExperienceTitleDecorationWidth)
  invalidateContext()
})
watch(displayTitle, () => nextTick(updateExperienceTitleDecorationWidth), { flush: 'post' })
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
      await resumeFreeCreation()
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
    </div>

    <div
      class="experience-hero"
      :class="{ 'experience-hero--purchased': individualPurchaseAccess }"
    >
      <figure class="experience-art">
        <PublicTemplateArtwork :template="template" variant="detail">
          <template #badge>
            <span class="experience-image-badge">
              <i class="pi pi-gift" aria-hidden="true"></i
              >{{
                t(
                  catalogPurchased
                    ? 'catalog.access.purchased.label'
                    : isFree
                      ? 'gift.detail.freeBadge'
                      : 'gift.detail.imageBadge',
                )
              }}
            </span>
          </template>
        </PublicTemplateArtwork>
      </figure>

      <div class="experience-panel">
        <div
          class="experience-copy"
          :class="{
            'experience-copy--christmas-theater': template.slug === 'christmas-pop-up-theater',
          }"
        >
          <span class="experience-eyebrow experience-gift-badge">
            <i class="pi pi-gift" aria-hidden="true"></i>{{ t('gift.detail.eyebrow') }}
          </span>
          <div class="experience-title-group">
            <h1
              id="experience-title"
              ref="experienceTitle"
              tabindex="-1"
              :aria-label="template.slug === 'christmas-pop-up-theater' ? displayTitle : undefined"
            >
              {{ displayTitle }}
            </h1>
            <div
              class="experience-title-divider"
              :style="{
                '--experience-title-decoration-width': `${experienceTitleDecorationWidth}px`,
              }"
              aria-hidden="true"
            >
              <svg viewBox="0 0 48 32" focusable="false">
                <path
                  d="M23.5 26C17 25 12.8 21.9 10.7 17.2l-4.5.3 2.7-3.5-3.2-3 5.1-.6 1.1-4.5 4.2 3.4 4-2.3 1.1 5 4.5 2.4c1.2 4.7.5 8.4-2.2 11.6Z"
                  fill="#39734b"
                  stroke="#24563a"
                  stroke-linejoin="round"
                />
                <path
                  d="M24.5 26C31 25 35.2 21.9 37.3 17.2l4.5.3-2.7-3.5 3.2-3-5.1-.6-1.1-4.5-4.2 3.4-4-2.3-1.1 5-4.5 2.4c-1.2 4.7-.5 8.4 2.2 11.6Z"
                  fill="#39734b"
                  stroke="#24563a"
                  stroke-linejoin="round"
                />
                <path
                  d="M24 27V22M24 24l-8-6M24 24l8-6"
                  fill="none"
                  stroke="#285d3d"
                  stroke-width="1.4"
                />
                <circle
                  cx="24"
                  cy="17.5"
                  r="3.2"
                  fill="#bd3441"
                  stroke="#f4d596"
                  stroke-width=".8"
                />
                <circle
                  cx="19.5"
                  cy="19.5"
                  r="2.8"
                  fill="#d4484d"
                  stroke="#f4d596"
                  stroke-width=".7"
                />
                <circle
                  cx="28.5"
                  cy="19.5"
                  r="2.8"
                  fill="#a92838"
                  stroke="#f4d596"
                  stroke-width=".7"
                />
              </svg>
            </div>
          </div>
          <p class="experience-lede">
            {{ experience ? detailValue : metadata.description || t('gift.detail.value') }}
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
            <li v-if="includesPermanentPage">
              <i class="pi pi-check-circle" aria-hidden="true"></i>
              <strong>{{ t('gift.detail.includes.permanentPage') }}</strong>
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
        <article v-if="isFree && !individualPurchaseAccess" class="experience-free-card">
          <img
            class="experience-bow"
            src="/gift-detail/violet-bow.webp"
            alt=""
            width="160"
            height="160"
          />
          <header>
            <i class="pi pi-gift experience-icon" aria-hidden="true"></i>
            <div>
              <h2>{{ t('gift.detail.freeTitle') }}</h2>
              <p>{{ t('gift.detail.freeSubtitle') }}</p>
            </div>
          </header>
          <strong class="experience-purchase-total">{{ t('Free') }}</strong>
          <p class="experience-free-description">{{ t('gift.detail.freeDescription') }}</p>
          <Button
            class="experience-free-action"
            :label="t('gift.detail.freeAction')"
            icon="pi pi-gift"
            :loading="creating"
            @click="createGift"
          />
          <p class="experience-free-assurance">
            <i class="pi pi-shield" aria-hidden="true"></i>{{ t('gift.detail.freeAssurance') }}
          </p>
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
        </article>
        <article v-else-if="individualPurchaseAccess" class="experience-purchased-card">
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
              :label="t('gift.detail.purchasedAction')"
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
          <div v-if="showAccess || !paymentOptionsVisible" class="experience-purchase-callout">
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
                v-if="purchaseAvailable && !paymentOptionsVisible"
                :label="t(inlinePurchaseButtonLabel)"
                icon="pi pi-shopping-cart"
                :disabled="offersLoading || checkoutBusy"
                @click="continueToPurchase"
              />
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
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
          <section
            v-if="auth.user && !showAccess"
            :hidden="!paymentOptionsVisible"
            class="individual-license"
            id="individual-license"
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
            <div class="experience-purchase-overview">
              <div
                v-if="inlinePrimaryOffer && offerOptionsReady(inlinePrimaryOffer)"
                class="experience-purchase-price"
              >
                <span>{{ t('gift.detail.totalToPay') }}</span>
                <strong class="experience-purchase-total">{{
                  displayPrice(inlinePrimaryOffer)
                }}</strong>
              </div>
              <p v-if="purchaseAvailable" class="experience-safe-payment">
                <i class="pi pi-shield" aria-hidden="true"></i>
                <span v-if="inlinePrimaryOffer?.billing_mode === 'one_time'">
                  {{ t('One-time payment') }} ·
                </span>
                <span>{{ t('gift.detail.safePayment') }}</span>
              </p>
            </div>
            <h2 id="individual-license-title" class="individual-license-title-visually-hidden">
              {{ t('gift.detail.purchaseTitle') }}
            </h2>
            <label v-if="inlineOfferOptions.length > 1" class="individual-license-choice">
              {{ t('Purchase option') }}
              <select
                v-model.number="selectedInlinePriceId"
                :disabled="inlineCheckoutLocked || checkoutBusy || offersLoading"
              >
                <option v-for="option in inlineOfferOptions" :key="option.id" :value="option.id">
                  {{ option.label }}
                </option>
              </select>
            </label>
            <div v-if="selectedInlineOfferList.length" class="individual-license-list">
              <div
                v-for="offer in selectedInlineOfferList"
                :key="offer.template_price_id"
                class="individual-license-card"
              >
                <template v-if="optionalBenefits(offer).length">
                  <div class="experience-purchase-extras">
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
                            <small v-if="benefit.key === 'music_enabled'">
                              {{ t('gift.detail.musicAddonDescription') }}
                            </small>
                            <small v-else-if="benefit.label || benefit.label_en">{{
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
                  </div>
                </template>
                <div
                  v-if="inlinePrimaryOffer"
                  id="inline-template-checkout"
                  class="experience-inline-checkout"
                >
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
                    @confirmed="confirmTemplatePurchase"
                    @recovery-resolved="resolveTemplateAttempt"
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
                    @confirmed="confirmTemplatePurchase"
                    @recovery-resolved="resolveTemplateAttempt"
                  />
                  <Button
                    v-else-if="selectedInlineOption?.kind === 'culqi'"
                    :label="
                      t(inlineDirectRetryable ? 'Try again' : selectedInlineOption.actionLabel)
                    "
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
                  <Message v-if="inlineDirectError" severity="error" :closable="false" role="alert">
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
                      </dt>
                      <dd>{{ displayPrice(benefit.optional_product) }}</dd>
                    </div>
                    <div
                      class="template-purchase-summary__row template-purchase-summary__row--total"
                    >
                      <dt>{{ t('gift.detail.totalToPay') }}</dt>
                      <dd>
                        <strong class="individual-license-price">{{ displayPrice(offer) }}</strong>
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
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
