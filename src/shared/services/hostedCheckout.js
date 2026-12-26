import { api } from '@/core/api.js'
import { confirmedCheckoutAttempt } from './checkout.js'
import { planCheckoutStorageKey } from './planCheckoutRecovery.js'

export function clearConfirmedHostedAttempt(userId, product, attempt, keyOverride = null) {
  if (
    attempt?.status !== 'succeeded' ||
    (product === 'template'
      ? attempt.purchase_confirmed !== true
      : !confirmedCheckoutAttempt(attempt))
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
  purchaseKind = 'template',
  projectId = null,
  paymentMethod = null,
  projectAddonProductKey = null,
) {
  if (product === 'pass' && planKey) {
    return planCheckoutStorageKey(
      'manage-template.hosted.',
      userId,
      planKey,
      priceId,
      action,
      provider || 'default',
      paymentMethod || 'default',
    )
  }
  if (product === 'template' && purchaseKind === 'addon') {
    const productScope = projectAddonProductKey ? `${projectAddonProductKey}.` : ''
    return `manage-template.hosted.${Number(userId)}.template.addon.${Number(projectId)}.${productScope}${Number(priceId)}.${provider || 'default'}`
  }
  return `manage-template.hosted.${userId}.${product}.${templateId || 'pass'}`
}

export function findTemplateAddonRecovery({
  storage = globalThis.sessionStorage,
  namespace = 'hosted',
  userId,
  templateId,
  projectId,
  currentKey,
  provider = null,
  selectedAddonProductIds = [],
  projectAddonProductKey = null,
}) {
  if (
    !storage ||
    !['hosted', 'yape'].includes(namespace) ||
    !Number.isSafeInteger(Number(userId)) ||
    Number(userId) < 1 ||
    !Number.isSafeInteger(Number(templateId)) ||
    Number(templateId) < 1 ||
    !Number.isSafeInteger(Number(projectId)) ||
    Number(projectId) < 1 ||
    !Array.isArray(selectedAddonProductIds)
  )
    return null

  const prefix = `manage-template.${namespace}.${Number(userId)}.template.addon.${Number(projectId)}.`
  const candidates = []

  try {
    for (let index = 0; index < storage.length; index++) {
      const key = storage.key(index)
      if (key !== currentKey && !key?.startsWith(prefix)) continue

      try {
        const record = JSON.parse(storage.getItem(key) || 'null')
        const hasUncertainAttempt = Boolean(record?.uuid || record?.postMayHaveStarted)
        if (
          record?.purchaseKind !== 'addon' ||
          Number(record.projectId) !== Number(projectId) ||
          (projectAddonProductKey
            ? record.projectAddonProductKey !== projectAddonProductKey
            : record.projectAddonProductKey != null) ||
          (record.templateId != null && Number(record.templateId) !== Number(templateId)) ||
          (provider && record.option?.provider && record.option.provider !== provider) ||
          !hasUncertainAttempt
        )
          continue

        candidates.push({ key, record })
      } catch {
        /* A malformed unrelated entry must not block recovery for this project. */
      }
    }
  } catch {
    return null
  }

  return (
    candidates.find((candidate) => candidate.key === currentKey) ||
    candidates.find((candidate) => candidate.record.uuid) ||
    candidates.at(-1) ||
    null
  )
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
      ? `/api/v1/account/checkout/attempts/${uuid}`
      : `/api/v1/account/template-checkout/attempts/${uuid}`,
  )
}

export function cancelHostedAttempt(product, uuid) {
  if (product !== 'template' || !/^[0-9a-f-]{36}$/i.test(uuid))
    throw new TypeError('A valid template payment attempt UUID is required.')
  return api(`/api/v1/account/template-checkout/attempts/${encodeURIComponent(uuid)}/cancel`, {
    method: 'POST',
  })
}

export function hostedAttemptByIdempotencyKey(product, templateId, key, context = {}) {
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
      ? '/api/v1/account/checkout/attempts/by-idempotency-key'
      : `/api/v1/account/templates/${Number(templateId)}/checkout/attempts/by-idempotency-key`
  const query = new URLSearchParams({ idempotency_key: key })
  if (product === 'template' && context.purchaseKind === 'addon') {
    query.set('purchase_kind', 'addon')
    query.set('project_id', String(context.projectId))
  }
  return api(`${path}?${query}`)
}

export function captureHostedAttempt(product, uuid) {
  if (!['pass', 'template'].includes(product) || !/^[0-9a-f-]{36}$/i.test(uuid))
    throw new TypeError('A valid payment attempt UUID is required.')
  return api(`/api/v1/account/hosted-checkout/${product}/attempts/${uuid}/capture`, {
    method: 'POST',
  })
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
  const body =
    product === 'pass' && quoteId
      ? {
          quote_id: quoteId,
          idempotency_key: key,
          ...(consentToDeferredChange ? { consent_to_deferred_change: true } : {}),
          ...(consentToImmediateUpgrade ? { consent_to_immediate_upgrade: true } : {}),
        }
      : {
          idempotency_key: key,
          payment_method: method,
        }
  if (!(product === 'pass' && quoteId)) {
    if (product === 'template' && projectAddonPriceId !== null) {
      body.individual_product_price_id = projectAddonPriceId
    } else {
      body[product === 'pass' ? 'price_id' : 'template_price_id'] = Number(priceId)
    }
    if (offerVersion) body.offer_version = offerVersion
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
