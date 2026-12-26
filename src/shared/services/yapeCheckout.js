import { api } from '@/core/api.js'
import { confirmedCheckoutAttempt } from './checkout.js'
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
  purchaseKind = 'template',
  projectId = null,
  paymentMethod = 'yape',
  projectAddonProductKey = null,
) {
  if (product === 'pass' && planKey) {
    return planCheckoutStorageKey(
      'manage-template.yape.',
      userId,
      planKey,
      priceId,
      action,
      'mercadopago',
      paymentMethod,
    )
  }
  if (product === 'template' && purchaseKind === 'addon') {
    const productScope = projectAddonProductKey ? `${projectAddonProductKey}.` : ''
    return `manage-template.yape.${Number(userId)}.template.addon.${Number(projectId)}.${productScope}${Number(priceId)}.mercadopago`
  }
  return `manage-template.yape.${Number(userId)}.${product}.${product === 'template' ? Number(templateId) : 'pass'}`
}

export function isConfirmedYapeAttempt(product, attempt) {
  return (
    attempt?.status === 'succeeded' &&
    (product === 'template'
      ? attempt.purchase_confirmed === true
      : confirmedCheckoutAttempt(attempt))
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
  quoteId = null,
  consentToDeferredChange = false,
  consentToImmediateUpgrade = false,
  purchaseKind = 'template',
  projectId = null,
  individualProductPriceId = null,
}) {
  const projectAddonPriceId =
    individualProductPriceId == null ? null : Number(individualProductPriceId)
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

  if (
    (product !== 'pass' || !quoteId) &&
    (typeof offerVersion !== 'string' || !/^[a-f0-9]{64}$/.test(offerVersion))
  )
    throw new TypeError('A current offer confirmation is required.')
  if (product === 'pass' && quoteId !== null && !/^[0-9a-f-]{36}$/i.test(quoteId))
    throw new TypeError('A valid subscription quote is required.')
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
    ((purchaseKind !== 'template' && purchaseKind !== 'addon') ||
      (purchaseKind === 'addon' &&
        (!Number.isSafeInteger(Number(projectId)) ||
          Number(projectId) < 1 ||
          (projectAddonPriceId === null && selectedAddonProductIds.length !== 1) ||
          (projectAddonPriceId !== null &&
            (!Number.isSafeInteger(projectAddonPriceId) ||
              projectAddonPriceId < 1 ||
              selectedAddonProductIds.length !== 0)))))
  )
    throw new TypeError('A project and one selected add-on are required for an add-on purchase.')

  if (
    product === 'template' &&
    (!Number.isSafeInteger(Number(templateId)) || Number(templateId) < 1)
  )
    throw new TypeError('A valid template is required.')

  if (product === 'pass' && !quoteId && !['purchase', 'renew'].includes(action))
    throw new TypeError('Choose a supported plan action.')

  const body =
    product === 'pass' && quoteId
      ? {
          quote_id: quoteId,
          idempotency_key: key,
          source_id: sourceId,
          ...(consentToDeferredChange ? { consent_to_deferred_change: true } : {}),
          ...(consentToImmediateUpgrade ? { consent_to_immediate_upgrade: true } : {}),
        }
      : {
          idempotency_key: key,
          payment_method: 'yape',
          source_id: sourceId,
          offer_version: offerVersion,
        }
  if (!(product === 'pass' && quoteId)) {
    if (product === 'template' && projectAddonPriceId !== null) {
      body.individual_product_price_id = projectAddonPriceId
    } else {
      body[product === 'pass' ? 'price_id' : 'template_price_id'] = Number(priceId)
    }
  }
  const selectedIds = [...new Set(selectedAddonProductIds.map(Number))].sort((a, b) => a - b)
  if (product === 'template' && selectedIds.length) body.selected_addon_product_ids = selectedIds
  if (product === 'template' && purchaseKind === 'addon') {
    body.purchase_kind = 'addon'
    body.project_id = Number(projectId)
  }

  if (product === 'pass' && !quoteId) {
    body.action = action
  }

  return api(
    product === 'pass'
      ? '/api/v1/account/checkout/attempts'
      : `/api/v1/account/templates/${Number(templateId)}/checkout/attempts`,
    { method: 'POST', body },
  )
}
