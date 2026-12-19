import { api } from '@/core/api.js'

const confirmationStorageKey = 'manage-template.checkout-confirmation'
const paymentStoragePrefix = 'manage-template.checkout-attempt.'
const templatePaymentStoragePrefix = 'manage-template.template-payment.'
const internalOrigin = 'https://manage-template.internal'

let memoryConfirmation = null

function sessionStorageOrNull() {
  try {
    return globalThis.sessionStorage || null
  } catch {
    return null
  }
}

export function isCardCheckoutAvailable(price) {
  return (
    Array.isArray(price?.checkout_methods) &&
    price.checkout_methods.some((method) => method?.key === 'card' && method?.provider === 'culqi')
  )
}

export function isYapeCheckoutAvailable(price) {
  return (
    price?.currency === 'PEN' &&
    Number.isSafeInteger(price?.amount_minor) &&
    price.amount_minor > 0 &&
    price.amount_minor <= 200_000 &&
    Array.isArray(price?.checkout_methods) &&
    price.checkout_methods.some((method) => method?.key === 'yape' && method?.provider === 'culqi')
  )
}

export function formatPlanDisplayName(name, language = 'es') {
  if (typeof name !== 'string') return ''

  return name
    .trim()
    .split(/\s+/)
    .map((word) => {
      const normalized = word.toLocaleLowerCase(language)
      return normalized
        ? `${normalized.charAt(0).toLocaleUpperCase(language)}${normalized.slice(1)}`
        : ''
    })
    .join(' ')
}

export function formatSubscriptionPaidUntil(value, language = 'es') {
  if (!value) return ''

  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return ''

  return new Intl.DateTimeFormat(language === 'es' ? 'es-PE' : 'en-US', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'America/Lima',
  }).format(instant)
}

export function uniquePlanSubscriptions(subscriptions, planKey) {
  if (!Array.isArray(subscriptions) || typeof planKey !== 'string') return []

  let current = null
  subscriptions.forEach((subscription) => {
    if (subscription?.plan_key !== planKey) return
    const currentEnd = Date.parse(current?.paid_until || '') || 0
    const candidateEnd = Date.parse(subscription.paid_until || '') || 0
    if (!current || candidateEnd > currentEnd) current = subscription
  })

  return current ? [current] : []
}

export function checkoutPayload(
  priceId,
  method,
  idempotencyKey,
  sourceId,
  action = 'purchase',
  offerVersion = null,
) {
  if (!Number.isSafeInteger(Number(priceId)) || Number(priceId) < 1)
    throw new TypeError('A valid catalog price is required.')
  if (!['card', 'yape'].includes(method)) throw new TypeError('Choose a supported payment method.')
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 128
  ) {
    throw new TypeError('A valid idempotency key is required.')
  }
  const tokenPrefix = method === 'yape' ? 'ype' : 'tkn'
  if (
    typeof sourceId !== 'string' ||
    !new RegExp(`^${tokenPrefix}_test_[A-Za-z0-9_-]+$`).test(sourceId)
  ) {
    throw new TypeError(`A valid Culqi test token for ${method} is required.`)
  }

  if (!['purchase', 'renew'].includes(action))
    throw new TypeError('Choose a supported plan action.')
  if (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion)) {
    throw new TypeError('A current plan offer confirmation is required.')
  }

  return {
    action,
    price_id: Number(priceId),
    payment_method: method,
    idempotency_key: idempotencyKey,
    source_id: sourceId,
    offer_version: offerVersion,
  }
}

export function checkoutSubscriptionOptions() {
  return api('/api/v1/account/checkout/subscription-options')
}

const subscriptionOperations = new Set([
  'activation',
  'reactivation',
  'renewal',
  'plan_change',
  'immediate_upgrade',
])

export function checkoutServiceCreateSubscriptionQuote({
  priceId,
  paymentMethod,
  action,
  offerVersion,
}) {
  if (!Number.isSafeInteger(Number(priceId)) || Number(priceId) < 1)
    throw new TypeError('A valid catalog price is required.')
  if (!['card', 'yape', 'paypal'].includes(paymentMethod))
    throw new TypeError('Choose a supported payment method.')
  if (!subscriptionOperations.has(action)) throw new TypeError('Choose a supported plan action.')
  if (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion))
    throw new TypeError('A current plan offer confirmation is required.')

  return api('/api/v1/account/checkout/subscription-quotes', {
    method: 'POST',
    body: {
      price_id: Number(priceId),
      payment_method: paymentMethod,
      action,
      offer_version: offerVersion,
    },
  })
}

export function subscriptionQuoteAttemptPayload({
  quoteId,
  idempotencyKey,
  sourceId,
  consent,
  immediateUpgradeConsent,
}) {
  if (typeof quoteId !== 'string' || !/^[0-9a-f-]{36}$/i.test(quoteId))
    throw new TypeError('A valid subscription quote is required.')
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 128
  ) {
    throw new TypeError('A valid payment idempotency key is required.')
  }

  return {
    quote_id: quoteId,
    idempotency_key: idempotencyKey,
    ...(typeof sourceId === 'string' && sourceId ? { source_id: sourceId } : {}),
    ...(consent === true ? { consent_to_deferred_change: true } : {}),
    ...(immediateUpgradeConsent === true ? { consent_to_immediate_upgrade: true } : {}),
  }
}

export function checkoutServiceCloseIdempotencyKey(idempotencyKey) {
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 128
  ) {
    throw new TypeError('A valid payment idempotency key is required.')
  }

  return api('/api/v1/account/checkout/attempts/close-key', {
    method: 'POST',
    body: { idempotency_key: idempotencyKey },
  })
}

export function checkoutKeyClosureConfirmed(result) {
  return result?.closed === true && result?.found === false && result?.attempt === null
}

export function checkoutActionForPlan(planKey, options) {
  if (!options || typeof options !== 'object' || !planKey || planKey === 'free') return null
  if (options.has_conflict === true) return null
  if (Array.isArray(options?.conflicts) && options.conflicts.includes(planKey)) return null
  if (options.actions_by_plan && typeof options.actions_by_plan === 'object') {
    const action = options.actions_by_plan[planKey]?.operation
    if (!subscriptionOperations.has(action)) return null
    return options.has_future_period === true && action !== 'immediate_upgrade' ? null : action
  }
  if (options.has_future_period === true) return null
  if (!Array.isArray(options?.subscriptions)) return null

  const matching = uniquePlanSubscriptions(options.subscriptions, planKey)
  if (matching.length > 1) return null
  if (matching.length) return 'renew'
  if (options.subscriptions.length > 0) return null

  return 'purchase'
}

export function checkoutServiceStart(payload) {
  return api('/api/v1/account/checkout/attempts', { method: 'POST', body: payload })
}

export function checkoutServiceAttempt(uuid) {
  if (typeof uuid !== 'string' || !/^[0-9a-f-]{36}$/i.test(uuid)) {
    throw new TypeError('A valid payment attempt UUID is required.')
  }

  return api(`/api/v1/account/checkout/attempts/${encodeURIComponent(uuid)}`)
}

export function checkoutServiceAttemptByIdempotencyKey(idempotencyKey) {
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 128
  ) {
    throw new TypeError('A valid payment idempotency key is required.')
  }

  const query = new URLSearchParams({ idempotency_key: idempotencyKey })
  return api(`/api/v1/account/checkout/attempts/by-idempotency-key?${query}`)
}

export function templateCheckoutMethodAvailable(offer, method) {
  return (
    ['card', 'qr'].includes(method) &&
    Array.isArray(offer?.payment_methods) &&
    offer.payment_methods.some((entry) => entry?.key === method && entry?.provider === 'culqi')
  )
}

export function templateCheckoutPayload(
  templatePriceId,
  paymentMethod,
  idempotencyKey,
  sourceId,
  offerVersion,
  selectedAddonProductIds = [],
) {
  if (!Number.isSafeInteger(Number(templatePriceId)) || Number(templatePriceId) < 1)
    throw new TypeError('A valid template offer is required.')
  if (!['card', 'qr'].includes(paymentMethod))
    throw new TypeError('Choose a supported payment method.')
  if (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion))
    throw new TypeError('A current template offer confirmation is required.')
  if (
    !Array.isArray(selectedAddonProductIds) ||
    selectedAddonProductIds.length > 20 ||
    selectedAddonProductIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1) ||
    new Set(selectedAddonProductIds.map(Number)).size !== selectedAddonProductIds.length
  )
    throw new TypeError('Selected add-ons must be distinct valid catalog products.')
  const selectedIds = selectedAddonProductIds.map(Number).sort((left, right) => left - right)
  if (
    typeof idempotencyKey !== 'string' ||
    idempotencyKey.length < 1 ||
    idempotencyKey.length > 128
  ) {
    throw new TypeError('A valid payment idempotency key is required.')
  }

  if (paymentMethod === 'card') {
    if (typeof sourceId !== 'string' || !/^tkn_test_[A-Za-z0-9_-]+$/.test(sourceId))
      throw new TypeError('A valid Culqi test card token is required.')
    return {
      template_price_id: Number(templatePriceId),
      offer_version: offerVersion,
      payment_method: paymentMethod,
      idempotency_key: idempotencyKey,
      source_id: sourceId,
      ...(selectedIds.length ? { selected_addon_product_ids: selectedIds } : {}),
    }
  }

  if (sourceId !== undefined && sourceId !== null)
    throw new TypeError('QR checkout does not accept a payment token.')

  return {
    template_price_id: Number(templatePriceId),
    offer_version: offerVersion,
    payment_method: paymentMethod,
    idempotency_key: idempotencyKey,
    ...(selectedIds.length ? { selected_addon_product_ids: selectedIds } : {}),
  }
}

export function checkoutTemplateStart(templateId, payload) {
  if (!Number.isSafeInteger(Number(templateId)) || Number(templateId) < 1)
    throw new TypeError('A valid template is required.')
  return api(`/api/v1/account/templates/${Number(templateId)}/checkout/attempts`, {
    method: 'POST',
    body: payload,
  })
}

export function checkoutTemplateAttempt(uuid) {
  if (typeof uuid !== 'string' || !/^[0-9a-f-]{36}$/i.test(uuid))
    throw new TypeError('A valid template payment attempt UUID is required.')
  return api(`/api/v1/account/template-checkout/attempts/${encodeURIComponent(uuid)}`)
}

export function templateCheckoutAttemptStorageKey(userId, templateId) {
  return `${templatePaymentStoragePrefix}${Number(userId)}.${Number(templateId)}`
}

export function readTemplateCheckoutAttempt(userId, templateId, storage = sessionStorageOrNull()) {
  if (
    !Number.isSafeInteger(Number(userId)) ||
    Number(userId) < 1 ||
    !Number.isSafeInteger(Number(templateId)) ||
    Number(templateId) < 1 ||
    !storage
  )
    return null
  try {
    const raw = storage.getItem(templateCheckoutAttemptStorageKey(userId, templateId))
    const value = raw ? JSON.parse(raw) : null
    if (
      !value ||
      !['card', 'qr'].includes(value.payment_method) ||
      !Number.isSafeInteger(value.template_price_id) ||
      value.template_price_id < 1 ||
      typeof value.idempotency_key !== 'string' ||
      value.idempotency_key.length < 1 ||
      value.idempotency_key.length > 128 ||
      (value.attempt_uuid !== null && typeof value.attempt_uuid !== 'string') ||
      (value.selected_addon_product_ids !== undefined &&
        (!Array.isArray(value.selected_addon_product_ids) ||
          value.selected_addon_product_ids.some((id) => !Number.isSafeInteger(id) || id < 1)))
    )
      return null
    return value
  } catch {
    return null
  }
}

export function saveTemplateCheckoutAttempt(
  userId,
  templateId,
  attempt,
  storage = sessionStorageOrNull(),
) {
  const templatePriceId = Number(attempt?.template_price_id)
  if (
    !Number.isSafeInteger(Number(userId)) ||
    Number(userId) < 1 ||
    !Number.isSafeInteger(Number(templateId)) ||
    Number(templateId) < 1 ||
    !storage ||
    !Number.isSafeInteger(templatePriceId) ||
    templatePriceId < 1 ||
    !['card', 'qr'].includes(attempt?.payment_method) ||
    typeof attempt?.idempotency_key !== 'string' ||
    attempt.idempotency_key.length < 1 ||
    attempt.idempotency_key.length > 128 ||
    (attempt.attempt_uuid !== null &&
      attempt.attempt_uuid !== undefined &&
      !/^[0-9a-f-]{36}$/i.test(attempt.attempt_uuid))
  )
    return false

  const safeRecord = {
    template_price_id: templatePriceId,
    payment_method: attempt.payment_method,
    idempotency_key: attempt.idempotency_key,
    attempt_uuid: attempt.attempt_uuid || null,
    selected_addon_product_ids: Array.isArray(attempt.selected_addon_product_ids)
      ? [...new Set(attempt.selected_addon_product_ids.map(Number))]
          .filter((id) => Number.isSafeInteger(id) && id > 0)
          .sort((left, right) => left - right)
      : [],
  }
  try {
    const key = templateCheckoutAttemptStorageKey(userId, templateId)
    const serialized = JSON.stringify(safeRecord)
    storage.setItem(key, serialized)
    return storage.getItem(key) === serialized
  } catch {
    return false
  }
}

export function clearTemplateCheckoutAttempt(userId, templateId, storage = sessionStorageOrNull()) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1 || !storage) return false
  try {
    const key = templateCheckoutAttemptStorageKey(userId, templateId)
    storage.removeItem(key)
    return storage.getItem(key) === null
  } catch {
    return false
  }
}

export function confirmedCheckoutAttempt(attempt) {
  return (
    attempt?.status === 'succeeded' &&
    attempt?.terminal_confirmed === true &&
    attempt?.application_status === 'applied' &&
    attempt?.manual_review_required !== true
  )
}

export function terminalCheckoutAttempt(attempt) {
  return (
    confirmedCheckoutAttempt(attempt) ||
    (attempt?.status === 'failed' &&
      attempt?.terminal_confirmed === true &&
      attempt?.requires_reconciliation !== true)
  )
}

export function createCheckoutIdempotencyKey(
  randomUUID = globalThis.crypto?.randomUUID?.bind(globalThis.crypto),
) {
  if (typeof randomUUID !== 'function')
    throw new Error('Secure random ID generation is unavailable.')
  return randomUUID()
}

export function resolveCheckoutIdempotencyKey({
  priceId,
  savedAttempt,
  activeKey,
  createKey = createCheckoutIdempotencyKey,
}) {
  if (
    savedAttempt?.price_id === Number(priceId) &&
    typeof savedAttempt.idempotency_key === 'string' &&
    savedAttempt.idempotency_key.length > 0 &&
    savedAttempt.idempotency_key.length <= 128
  ) {
    return savedAttempt.idempotency_key
  }
  if (typeof activeKey === 'string' && activeKey.length > 0 && activeKey.length <= 128)
    return activeKey
  return createKey()
}

export function checkoutPurchaseForAttempt(prices, attempt) {
  const priceId = Number(attempt?.price_id)
  if (!Array.isArray(prices) || !Number.isSafeInteger(priceId) || priceId < 1) return null
  const purchase = prices.find((entry) => Number(entry.price?.id) === priceId) || null
  if (!purchase || (attempt?.plan_key && purchase.plan?.key !== attempt.plan_key)) return null

  return {
    ...purchase,
    action: ['purchase', 'renew', 'upgrade', ...subscriptionOperations].includes(attempt?.action)
      ? attempt.action
      : 'purchase',
    consent_to_deferred_change: attempt?.consent_to_deferred_change === true,
    consent_to_immediate_upgrade: attempt?.consent_to_immediate_upgrade === true,
  }
}

export function planPaymentAttemptMatchesSelection(attempt, selection) {
  if (!attempt || !selection?.plan || !selection?.price) return false

  const expectedAction = selection.action || 'purchase'
  return (
    attempt.plan_key === selection.plan.key &&
    Number(attempt.price_id) === Number(selection.price.id) &&
    (attempt.action || 'purchase') === expectedAction &&
    attempt.provider === (selection.provider || 'culqi') &&
    attempt.payment_method === (selection.paymentMethod || 'card')
  )
}

export function checkoutAttemptStorageKey(userId) {
  return `${paymentStoragePrefix}${Number(userId)}`
}

export function readCheckoutAttempt(userId, storage = sessionStorageOrNull()) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1 || !storage) return null
  try {
    const raw = storage.getItem(checkoutAttemptStorageKey(userId))
    const value = raw ? JSON.parse(raw) : null
    if (
      !value ||
      !['card', 'yape'].includes(value.payment_method) ||
      typeof value.idempotency_key !== 'string' ||
      value.idempotency_key.length < 1 ||
      value.idempotency_key.length > 128 ||
      typeof value.price_id !== 'number'
    )
      return null
    if (value.attempt_uuid !== null && typeof value.attempt_uuid !== 'string') return null
    if (value.quote_id !== undefined && !/^[0-9a-f-]{36}$/i.test(value.quote_id)) return null
    if (
      value.action !== undefined &&
      !['purchase', 'renew', 'upgrade', ...subscriptionOperations].includes(value.action)
    )
      return null
    if (
      value.plan_key !== undefined &&
      (typeof value.plan_key !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(value.plan_key))
    )
      return null
    if (
      value.provider !== undefined &&
      !['culqi', 'mercadopago', 'paypal'].includes(value.provider)
    )
      return null
    return value
  } catch {
    return null
  }
}

export function saveCheckoutAttempt(userId, attempt, storage = sessionStorageOrNull()) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1 || !storage) return false
  const safeRecord = {
    price_id: Number(attempt.price_id),
    payment_method: ['card', 'yape'].includes(attempt.payment_method)
      ? attempt.payment_method
      : 'card',
    idempotency_key: attempt.idempotency_key,
    attempt_uuid: attempt.attempt_uuid || null,
    ...(typeof attempt.quote_id === 'string' && /^[0-9a-f-]{36}$/i.test(attempt.quote_id)
      ? { quote_id: attempt.quote_id }
      : {}),
    ...(attempt.consent_to_deferred_change === true ? { consent_to_deferred_change: true } : {}),
    ...(attempt.consent_to_immediate_upgrade === true
      ? { consent_to_immediate_upgrade: true }
      : {}),
    ...(typeof attempt.plan_key === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/i.test(attempt.plan_key)
      ? { plan_key: attempt.plan_key }
      : {}),
    ...(['purchase', 'renew', 'upgrade', ...subscriptionOperations].includes(attempt.action)
      ? { action: attempt.action }
      : {}),
    ...(['culqi', 'mercadopago', 'paypal'].includes(attempt.provider)
      ? { provider: attempt.provider }
      : {}),
  }
  try {
    const key = checkoutAttemptStorageKey(userId)
    const serialized = JSON.stringify(safeRecord)
    storage.setItem(key, serialized)
    return storage.getItem(key) === serialized
  } catch {
    return false
  }
}

export function clearCheckoutAttempt(userId, storage = sessionStorageOrNull()) {
  if (!Number.isSafeInteger(Number(userId)) || Number(userId) < 1 || !storage) return false
  try {
    const key = checkoutAttemptStorageKey(userId)
    storage.removeItem(key)

    return storage.getItem(key) === null
  } catch {
    return false
  }
}

export function allowedCheckoutReturnPath(candidate) {
  if (typeof candidate !== 'string' || !candidate.startsWith('/') || candidate.startsWith('//'))
    return null
  // Reject control characters so return paths cannot smuggle invalid URL input.
  // eslint-disable-next-line no-control-regex
  if (candidate.includes('\\') || /[\u0000-\u001f\u007f]/.test(candidate)) return null

  let url
  try {
    url = new URL(candidate, internalOrigin)
  } catch {
    return null
  }
  if (url.origin !== internalOrigin || url.hash) return null

  if (url.pathname === '/catalog') {
    const values = [...url.searchParams.entries()]
    if (
      values.length !== 1 ||
      values[0][0] !== 'template' ||
      !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(values[0][1])
    ) {
      return null
    }
    return `/catalog?template=${encodeURIComponent(values[0][1])}`
  }

  if (/^\/(?:editor|guest)\/projects\/[1-9]\d*$/.test(url.pathname) && url.search === '') {
    return url.pathname
  }

  return null
}

export function pricingPath(returnTo) {
  const safePath = allowedCheckoutReturnPath(returnTo)
  return safePath ? `/pricing?return_to=${encodeURIComponent(safePath)}` : '/pricing'
}

export function saveCheckoutConfirmation(
  { attemptUuid, planName, returnTo, scheduledChange = false, effectiveStartsAt = null },
  storage = sessionStorageOrNull(),
) {
  const safeReturnPath = allowedCheckoutReturnPath(returnTo)
  if (!safeReturnPath || !/^[0-9a-f-]{36}$/i.test(attemptUuid || '')) return false

  const confirmation = {
    attempt_uuid: attemptUuid,
    plan_name: typeof planName === 'string' ? planName : '',
    return_to: safeReturnPath,
    scheduled_change: scheduledChange === true,
    effective_starts_at:
      typeof effectiveStartsAt === 'string' && !Number.isNaN(Date.parse(effectiveStartsAt))
        ? effectiveStartsAt
        : null,
  }
  memoryConfirmation = confirmation
  try {
    storage?.setItem(confirmationStorageKey, JSON.stringify(confirmation))
  } catch {
    // The in-memory notice still works when session storage is unavailable.
  }
  return true
}

export function consumeCheckoutConfirmation(path, storage = sessionStorageOrNull()) {
  let confirmation = memoryConfirmation
  try {
    const stored = storage?.getItem(confirmationStorageKey)
    if (stored) confirmation = JSON.parse(stored)
  } catch {
    // Fall back to the in-memory notice.
  }

  if (!confirmation || confirmation.return_to !== path) return null
  memoryConfirmation = null
  try {
    storage?.removeItem(confirmationStorageKey)
  } catch {
    // The notice is consumed in memory even when storage is unavailable.
  }
  return {
    attempt_uuid: confirmation.attempt_uuid,
    plan_name: confirmation.plan_name,
    return_to: confirmation.return_to,
    scheduled_change: confirmation.scheduled_change === true,
    effective_starts_at:
      typeof confirmation.effective_starts_at === 'string' &&
      !Number.isNaN(Date.parse(confirmation.effective_starts_at))
        ? confirmation.effective_starts_at
        : null,
  }
}
