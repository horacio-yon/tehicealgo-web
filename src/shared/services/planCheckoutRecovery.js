const checkoutActions = new Set([
  'purchase',
  'renew',
  'upgrade',
  'activation',
  'reactivation',
  'renewal',
  'plan_change',
  'immediate_upgrade',
])

export function planCheckoutStorageKey(
  prefix,
  userId,
  planKey,
  priceId,
  action,
  provider = null,
  paymentMethod = null,
) {
  const id = Number(userId)
  const catalogPriceId = Number(priceId)
  const normalizedPlan = typeof planKey === 'string' ? planKey.trim().toLowerCase() : ''
  const normalizedAction = typeof action === 'string' ? action : ''
  const normalizedProvider = provider == null ? 'default' : String(provider).trim().toLowerCase()
  const normalizedMethod =
    paymentMethod == null ? 'default' : String(paymentMethod).trim().toLowerCase()

  if (
    typeof prefix !== 'string' ||
    !prefix ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(normalizedPlan) ||
    !Number.isSafeInteger(catalogPriceId) ||
    catalogPriceId < 1 ||
    !checkoutActions.has(normalizedAction) ||
    !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(normalizedProvider) ||
    !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(normalizedMethod)
  ) {
    throw new TypeError('A valid plan checkout context is required.')
  }

  return `${prefix}${id}.pass.${normalizedPlan}.${catalogPriceId}.${normalizedAction}.${normalizedProvider}.${normalizedMethod}`
}

export function planCheckoutActionFallbacks(action) {
  return action === 'immediate_upgrade' ? ['plan_change'] : []
}

export function planCheckoutEffectiveAction(value, requestedAction = 'purchase') {
  const storedAction = value?.action || value?.subscription_quote?.operation
  if (storedAction === requestedAction) return requestedAction

  const quoteId = value?.quoteId || value?.subscription_quote?.quote_id
  if (
    requestedAction === 'immediate_upgrade' &&
    storedAction === 'plan_change' &&
    typeof quoteId === 'string' &&
    quoteId.length > 0
  ) {
    return 'plan_change'
  }

  return requestedAction
}

export function planCheckoutRecordMatches(
  record,
  { planKey, priceId, action, acceptedActions = [], provider = null, paymentMethod = null },
) {
  const expectedPlan = String(planKey || '')
    .trim()
    .toLowerCase()
  const expectedPriceId = Number(priceId)
  const expectedAction = String(action || 'purchase')
  const allowedActions = new Set([expectedAction, ...acceptedActions.map(String)])
  const recordPlan = typeof record?.planKey === 'string' ? record.planKey.toLowerCase() : null
  const recordPriceId = Number(record?.priceId)
  const recordAction = record?.action || 'purchase'
  const recordProvider = record?.option?.provider || null
  const recordMethod = record?.method || record?.option?.key || null
  const actionMatches =
    recordAction === expectedAction ||
    (allowedActions.has(recordAction) &&
      planCheckoutEffectiveAction(record, expectedAction) === recordAction)

  return (
    expectedPlan.length > 0 &&
    Number.isSafeInteger(expectedPriceId) &&
    expectedPriceId > 0 &&
    checkoutActions.has(expectedAction) &&
    Number.isSafeInteger(recordPriceId) &&
    recordPriceId === expectedPriceId &&
    (recordPlan === null || recordPlan === expectedPlan) &&
    checkoutActions.has(recordAction) &&
    actionMatches &&
    (provider == null || recordProvider === provider) &&
    (paymentMethod == null || recordMethod === paymentMethod)
  )
}

function parseRecord(raw) {
  if (typeof raw !== 'string' || raw === '') return null
  try {
    const record = JSON.parse(raw)
    return record && typeof record === 'object' && !Array.isArray(record) ? record : null
  } catch {
    return null
  }
}

export function readPlanCheckoutRecovery({
  storage,
  scopedKey,
  legacyKey,
  planKey,
  planPriceIds = [],
  priceId,
  action,
  acceptedActions = [],
  provider = null,
  paymentMethod = null,
  scopePrefix = null,
  scopePrefixes = [],
}) {
  const identity = { planKey, priceId, action, acceptedActions, provider, paymentMethod }
  if (!storage || !scopedKey || !legacyKey) {
    return { record: null, storageKey: scopedKey, blocked: false }
  }

  try {
    const scopedRaw = storage.getItem(scopedKey)
    if (scopedRaw !== null) {
      const record = parseRecord(scopedRaw)
      if (!planCheckoutRecordMatches(record, identity)) {
        const unresolved = record?.postMayHaveStarted === true || Boolean(record?.uuid)
        return unresolved
          ? { record, storageKey: scopedKey, blocked: true, conflictKey: scopedKey }
          : { record: null, storageKey: scopedKey, blocked: false }
      }
      return { record, storageKey: scopedKey, blocked: false }
    }

    const legacyRaw = storage.getItem(legacyKey)
    if (legacyRaw !== null) {
      const legacyRecord = parseRecord(legacyRaw)
      if (planCheckoutRecordMatches(legacyRecord, identity)) {
        const migrated = {
          ...legacyRecord,
          planKey: String(planKey).trim().toLowerCase(),
          action: legacyRecord.action || action,
        }
        const migratedRaw = JSON.stringify(migrated)
        try {
          storage.setItem(scopedKey, migratedRaw)
          if (storage.getItem(scopedKey) === migratedRaw) {
            if (storage.getItem(legacyKey) === legacyRaw) storage.removeItem(legacyKey)
            return { record: migrated, storageKey: scopedKey, blocked: false }
          }
        } catch {
          // Keep the original uncertain record and its idempotency key available.
        }

        return { record: legacyRecord, storageKey: legacyKey, blocked: false }
      }

      const legacyPriceId = Number(legacyRecord?.priceId)
      const belongsToPlan =
        legacyRecord?.planKey === String(planKey).trim().toLowerCase() ||
        planPriceIds.map(Number).includes(legacyPriceId)
      if (
        belongsToPlan &&
        (legacyRecord?.postMayHaveStarted === true || Boolean(legacyRecord?.uuid))
      ) {
        return {
          record: legacyRecord,
          storageKey: legacyKey,
          blocked: true,
          conflictKey: legacyKey,
        }
      }
    }

    const recoveryPrefixes = [scopePrefix, ...scopePrefixes].filter(
      (prefix) => typeof prefix === 'string' && prefix.length > 0,
    )
    if (
      recoveryPrefixes.length &&
      typeof storage.length === 'number' &&
      typeof storage.key === 'function'
    ) {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (!key || !recoveryPrefixes.some((prefix) => key.startsWith(prefix)) || key === scopedKey)
          continue
        const record = parseRecord(storage.getItem(key))
        const belongsToPlan =
          record?.planKey === String(planKey).trim().toLowerCase() ||
          planPriceIds.map(Number).includes(Number(record?.priceId))
        if (
          record &&
          belongsToPlan &&
          (record.postMayHaveStarted === true || Boolean(record.uuid))
        ) {
          if (
            acceptedActions.includes(record.action) &&
            planCheckoutEffectiveAction(record, identity.action) === record.action &&
            planCheckoutRecordMatches(record, {
              ...identity,
              action: record.action,
              acceptedActions: [],
            })
          ) {
            return { record, storageKey: key, blocked: false }
          }

          return { record, storageKey: key, blocked: true, conflictKey: key }
        }
      }
    }

    return { record: null, storageKey: scopedKey, blocked: false }
  } catch {
    return { record: null, storageKey: scopedKey, blocked: true }
  }
}

export function planCheckoutAttemptMatches(
  attempt,
  { planKey, priceId, action, provider = null, paymentMethod = null },
) {
  return (
    typeof attempt?.plan_key === 'string' &&
    attempt.plan_key.toLowerCase() === String(planKey || '').toLowerCase() &&
    Number(attempt?.price_id) === Number(priceId) &&
    attempt?.action === action &&
    (provider == null || attempt?.provider === provider) &&
    (paymentMethod == null || attempt?.payment_method === paymentMethod)
  )
}
