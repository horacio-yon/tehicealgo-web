import { api } from '@/core/api.js'
import { planCheckoutStorageKey } from './planCheckoutRecovery.js'

export function clearConfirmedHostedAttempt(userId, product, attempt, keyOverride = null) {
  if (
    attempt?.status !== 'succeeded' ||
    (product === 'template'
      ? attempt.purchase_confirmed !== true
      : attempt.terminal_confirmed !== true)
  )
    return
  const legacyKey = `manage-template.hosted.${userId}.${product}.${product === 'template' ? attempt.template_id : 'pass'}`
  try {
    const keys = new Set([keyOverride || legacyKey])
    if (!keyOverride && product === 'pass') {
      keys.add(legacyKey)
      const prefix = `manage-template.hosted.${userId}.pass.`
      for (let index = 0; index < sessionStorage.length; index++) {
        const key = sessionStorage.key(index)
        if (key?.startsWith(prefix)) keys.add(key)
      }
    }
    for (const key of keys) {
      try {
        const saved = JSON.parse(sessionStorage.getItem(key) || 'null')
        if (saved?.uuid === attempt.uuid) sessionStorage.removeItem(key)
      } catch {
        /* A malformed unrelated recovery entry does not block cleanup of this attempt. */
      }
    }
  } catch {
    /* Confirmed access is valid even when storage cannot be cleaned up. */
  }
}

export function hostedStorageKey(
  userId,
  product,
  templateId = null,
  planKey = null,
  priceId = null,
  action = 'purchase',
  provider = null,
) {
  if (product === 'pass' && planKey) {
    return planCheckoutStorageKey(
      'manage-template.hosted.',
      userId,
      planKey,
      priceId,
      action,
      provider || 'default',
    )
  }
  return `manage-template.hosted.${userId}.${product}.${templateId || 'pass'}`
}

export function hostedOptions(price) {
  const methods = price?.checkout_methods || price?.payment_methods || []
  return methods.filter(
    (entry) =>
      (entry.key === 'paypal' && entry.provider === 'paypal') ||
      (entry.key === 'card' && entry.provider === 'mercadopago'),
  )
}

export function hostedOption(price, provider = null) {
  const options = hostedOptions(price)
  return options.find((entry) => !provider || entry.provider === provider) || null
}

export function safeHostedUrl(value, provider, environment = 'test') {
  try {
    const url = new URL(value)
    if (provider === 'mercadopago' && url.hostname === 'www.mercadopago.com.pe') {
      const orderIds = url.searchParams.getAll('order_id')
      const orderIdPattern = environment === 'live' ? /^ORD[A-Z0-9]{26}$/ : /^ORDTST[A-Z0-9]{26}$/
      return url.protocol === 'https:' &&
        url.pathname === '/checkout/v1/redirect' &&
        !url.port &&
        !url.hash &&
        !url.username &&
        !url.password &&
        ['test', 'live'].includes(environment) &&
        orderIds.length === 1 &&
        orderIdPattern.test(orderIds[0])
        ? url.href
        : null
    }
    return provider === 'paypal' &&
      url.protocol === 'https:' &&
      url.hostname === 'www.sandbox.paypal.com' &&
      !url.username &&
      !url.password
      ? url.href
      : null
  } catch {
    return null
  }
}

export function hostedAttempt(product, uuid) {
  if (!['pass', 'template'].includes(product) || !/^[0-9a-f-]{36}$/i.test(uuid))
    throw new TypeError('A valid payment attempt UUID is required.')
  return api(
    product === 'pass'
      ? `/api/v1/checkout/attempts/${uuid}`
      : `/api/v1/template-checkout/attempts/${uuid}`,
  )
}

export function hostedAttemptByIdempotencyKey(product, templateId, key) {
  if (
    !['pass', 'template'].includes(product) ||
    typeof key !== 'string' ||
    key.length < 1 ||
    key.length > 128
  )
    throw new TypeError('A valid payment attempt key is required.')
  if (
    product === 'template' &&
    (!Number.isSafeInteger(Number(templateId)) || Number(templateId) < 1)
  )
    throw new TypeError('A valid template is required.')
  const path =
    product === 'pass'
      ? '/api/v1/checkout/attempts/by-idempotency-key'
      : `/api/v1/templates/${Number(templateId)}/checkout/attempts/by-idempotency-key`
  return api(`${path}?idempotency_key=${encodeURIComponent(key)}`)
}

export function captureHostedAttempt(product, uuid) {
  if (!['pass', 'template'].includes(product) || !/^[0-9a-f-]{36}$/i.test(uuid))
    throw new TypeError('A valid payment attempt UUID is required.')
  return api(`/api/v1/hosted-checkout/${product}/attempts/${uuid}/capture`, { method: 'POST' })
}

export function startHostedAttempt({
  product,
  templateId,
  priceId,
  key,
  method,
  offerVersion,
  selectedAddonProductIds = [],
  retryExisting = false,
  action = 'purchase',
  subscriptionLink = null,
}) {
  if (
    !['pass', 'template'].includes(product) ||
    !Number.isSafeInteger(Number(priceId)) ||
    Number(priceId) < 1 ||
    !['paypal', 'card'].includes(method) ||
    typeof key !== 'string' ||
    !key ||
    key.length > 128
  )
    throw new TypeError('A valid catalog price is required.')
  if (
    product === 'template' &&
    (!Number.isSafeInteger(Number(templateId)) ||
      Number(templateId) < 1 ||
      (!retryExisting &&
        (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion))))
  )
    throw new TypeError('A current template offer confirmation is required.')
  if (
    product === 'template' &&
    (!Array.isArray(selectedAddonProductIds) ||
      selectedAddonProductIds.length > 20 ||
      selectedAddonProductIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1) ||
      new Set(selectedAddonProductIds.map(Number)).size !== selectedAddonProductIds.length)
  )
    throw new TypeError('Selected add-ons must be distinct valid catalog products.')
  const body = {
    [product === 'pass' ? 'price_id' : 'template_price_id']: Number(priceId),
    idempotency_key: key,
    payment_method: method,
  }
  if (offerVersion) body.offer_version = offerVersion
  const selectedIds = [...new Set(selectedAddonProductIds.map(Number))].sort((a, b) => a - b)
  if (product === 'template' && selectedIds.length) body.selected_addon_product_ids = selectedIds
  if (product === 'pass') {
    body.action = action
    if (action === 'renew') body.logical_subscription_id = subscriptionLink
  }
  return api(
    product === 'pass'
      ? '/api/v1/checkout/attempts'
      : `/api/v1/templates/${Number(templateId)}/checkout/attempts`,
    { method: 'POST', body },
  )
}
