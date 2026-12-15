const checkoutActions = new Set(['purchase', 'renew', 'upgrade'])

export function planCheckoutStorageKey(prefix, userId, planKey, priceId, action, provider = null) {
  const id = Number(userId)
  const catalogPriceId = Number(priceId)
  const normalizedPlan = typeof planKey === 'string' ? planKey.trim().toLowerCase() : ''
  const normalizedAction = typeof action === 'string' ? action : ''
  const normalizedProvider = provider == null ? 'default' : String(provider).trim().toLowerCase()

  if (
    typeof prefix !== 'string' ||
    !prefix ||
    !Number.isSafeInteger(id) ||
    id < 1 ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/.test(normalizedPlan) ||
    !Number.isSafeInteger(catalogPriceId) ||
    catalogPriceId < 1 ||
    !checkoutActions.has(normalizedAction) ||
    !/^[a-z0-9][a-z0-9_-]{0,31}$/.test(normalizedProvider)
  ) {
    throw new TypeError('A valid plan checkout context is required.')
  }

  return `${prefix}${id}.pass.${normalizedPlan}.${catalogPriceId}.${normalizedAction}.${normalizedProvider}`
}

export function planCheckoutRecordMatches(record, { planKey, priceId, action, provider = null }) {
  const expectedPlan = String(planKey || '')
    .trim()
    .toLowerCase()
  const expectedPriceId = Number(priceId)
  const expectedAction = String(action || 'purchase')
  const recordPlan = typeof record?.planKey === 'string' ? record.planKey.toLowerCase() : null
  const recordPriceId = Number(record?.priceId)
  const recordAction = record?.action || 'purchase'
  const recordProvider = record?.option?.provider || null

  return (
    expectedPlan.length > 0 &&
    Number.isSafeInteger(expectedPriceId) &&
    expectedPriceId > 0 &&
    checkoutActions.has(expectedAction) &&
    Number.isSafeInteger(recordPriceId) &&
    recordPriceId === expectedPriceId &&
    (recordPlan === null || recordPlan === expectedPlan) &&
    recordAction === expectedAction &&
    (!provider || !recordProvider || recordProvider === provider)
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
  provider = null,
  scopePrefix = null,
}) {
  const identity = { planKey, priceId, action, provider }
  if (!storage || !scopedKey || !legacyKey) {
    return { record: null, storageKey: scopedKey, blocked: false }
  }

  try {
    const scopedRaw = storage.getItem(scopedKey)
    if (scopedRaw !== null) {
      const record = parseRecord(scopedRaw)
      if (!planCheckoutRecordMatches(record, identity)) {
        return { record: null, storageKey: scopedKey, blocked: true }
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
        return { record: null, storageKey: scopedKey, blocked: true, conflictKey: legacyKey }
      }
    }

    if (scopePrefix && typeof storage.length === 'number' && typeof storage.key === 'function') {
      for (let index = 0; index < storage.length; index++) {
        const key = storage.key(index)
        if (!key?.startsWith(scopePrefix) || key === scopedKey) continue
        const record = parseRecord(storage.getItem(key))
        if (
          record &&
          (record.postMayHaveStarted === true || Boolean(record.uuid)) &&
          record.planKey === String(planKey).trim().toLowerCase()
        ) {
          return { record: null, storageKey: scopedKey, blocked: true, conflictKey: key }
        }
      }
    }

    return { record: null, storageKey: scopedKey, blocked: false }
  } catch {
    return { record: null, storageKey: scopedKey, blocked: true }
  }
}

export function planCheckoutAttemptMatches(attempt, { planKey, priceId, action }) {
  return (
    typeof attempt?.plan_key === 'string' &&
    attempt.plan_key.toLowerCase() === String(planKey || '').toLowerCase() &&
    Number(attempt?.price_id) === Number(priceId) &&
    attempt?.action === action
  )
}
