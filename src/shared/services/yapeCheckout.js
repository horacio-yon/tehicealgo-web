import { api } from '@/core/api.js'
import { hostedAttempt, hostedAttemptByIdempotencyKey } from './hostedCheckout.js'
import { planCheckoutStorageKey } from './planCheckoutRecovery.js'

export function yapeOption(price) {
  const methods = price?.checkout_methods || price?.payment_methods || []
  return methods.find((entry) => entry?.key === 'yape' && entry?.provider === 'mercadopago') || null
}

export function yapeStorageKey(
  userId,
  product,
  templateId = null,
  planKey = null,
  priceId = null,
  action = 'purchase',
) {
  if (product === 'pass' && planKey) {
    return planCheckoutStorageKey(
      'manage-template.yape.',
      userId,
      planKey,
      priceId,
      action,
      'mercadopago',
    )
  }
  return `manage-template.yape.${Number(userId)}.${product}.${product === 'template' ? Number(templateId) : 'pass'}`
}

export function isConfirmedYapeAttempt(product, attempt) {
  return (
    attempt?.status === 'succeeded' &&
    (product === 'template'
      ? attempt.purchase_confirmed === true
      : attempt.terminal_confirmed === true)
  )
}

export function clearConfirmedYapeAttempt(
  userId,
  product,
  attempt,
  storage = globalThis.sessionStorage,
  keyOverride = null,
) {
  if (!isConfirmedYapeAttempt(product, attempt) || !storage) return
  const key = keyOverride || yapeStorageKey(userId, product, attempt.template_id)
  try {
    const saved = JSON.parse(storage.getItem(key) || 'null')
    if (saved?.uuid === attempt.uuid) storage.removeItem(key)
  } catch {
    /* Confirmed access remains valid even when storage cleanup fails. */
  }
}

export const yapeAttempt = hostedAttempt

export const yapeAttemptByIdempotencyKey = hostedAttemptByIdempotencyKey

export function startYapeAttempt({
  product,
  templateId = null,
  priceId,
  key,
  sourceId,
  offerVersion,
  selectedAddonProductIds = [],
  action = 'purchase',
  subscriptionLink = null,
}) {
  if (
    !['pass', 'template'].includes(product) ||
    !Number.isSafeInteger(Number(priceId)) ||
    Number(priceId) < 1 ||
    typeof key !== 'string' ||
    !key ||
    key.length > 128 ||
    typeof sourceId !== 'string' ||
    !/^[A-Za-z0-9_-]{8,128}$/.test(sourceId)
  )
    throw new TypeError('A valid Yape payment request is required.')

  if (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion))
    throw new TypeError('A current offer confirmation is required.')
  if (
    product === 'template' &&
    (!Array.isArray(selectedAddonProductIds) ||
      selectedAddonProductIds.length > 20 ||
      selectedAddonProductIds.some((id) => !Number.isSafeInteger(Number(id)) || Number(id) < 1) ||
      new Set(selectedAddonProductIds.map(Number)).size !== selectedAddonProductIds.length)
  )
    throw new TypeError('Selected add-ons must be distinct valid catalog products.')

  if (
    product === 'template' &&
    (!Number.isSafeInteger(Number(templateId)) || Number(templateId) < 1)
  )
    throw new TypeError('A valid template is required.')

  if (
    product === 'pass' &&
    (!['purchase', 'renew'].includes(action) || (action === 'renew' && !subscriptionLink))
  )
    throw new TypeError('Choose a subscription to renew.')

  const body = {
    [product === 'pass' ? 'price_id' : 'template_price_id']: Number(priceId),
    idempotency_key: key,
    payment_method: 'yape',
    source_id: sourceId,
    offer_version: offerVersion,
  }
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
