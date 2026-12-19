import assert from 'node:assert/strict'
import test from 'node:test'
import {
  planCheckoutAttemptMatches,
  planCheckoutActionFallbacks,
  planCheckoutEffectiveAction,
  planCheckoutRecordMatches,
  planCheckoutStorageKey,
  readPlanCheckoutRecovery,
} from './planCheckoutRecovery.js'

function memoryStorage(entries = {}) {
  const values = new Map(Object.entries(entries))
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    get length() {
      return values.size
    },
    key: (index) => [...values.keys()][index] ?? null,
  }
}

test('plan recovery keys include provider, payment method, plan, price and action', () => {
  const keys = [
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago', 'card'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'renew', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 19, 'purchase', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'pro', 28, 'purchase', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'paypal'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago', 'yape'),
  ]

  assert.equal(new Set(keys).size, keys.length)
  assert.throws(() => planCheckoutStorageKey('hosted.', 7, 'plus', 0, 'purchase'))
})

test('legacy uncertain recovery migrates without changing its key and only to the matching plan', () => {
  const identity = { planKey: 'plus', priceId: 18, action: 'purchase', provider: 'mercadopago' }
  const scopedKey = planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago')
  const proKey = planCheckoutStorageKey('hosted.', 7, 'pro', 28, 'purchase', 'mercadopago')
  const legacyKey = 'hosted.7.pass.pass'
  const record = {
    priceId: 18,
    method: 'card',
    key: 'uncertain-plus-key',
    uuid: null,
    action: 'purchase',
    option: { provider: 'mercadopago', key: 'card' },
    postMayHaveStarted: true,
  }
  const storage = memoryStorage({ [legacyKey]: JSON.stringify(record) })

  const recovered = readPlanCheckoutRecovery({ storage, scopedKey, legacyKey, ...identity })
  assert.equal(recovered.storageKey, scopedKey)
  assert.equal(recovered.record.key, 'uncertain-plus-key')
  assert.equal(recovered.record.postMayHaveStarted, true)
  assert.equal(storage.getItem(legacyKey), null)
  assert.deepEqual(JSON.parse(storage.getItem(scopedKey)), {
    ...record,
    planKey: 'plus',
  })

  const otherPlan = readPlanCheckoutRecovery({
    storage,
    scopedKey: proKey,
    legacyKey,
    planKey: 'pro',
    priceId: 28,
    action: 'purchase',
    provider: 'mercadopago',
  })
  assert.equal(otherPlan.record, null)
  assert.equal(otherPlan.blocked, false)
})

test('recovery records and provider attempts are rejected when plan, price or action differs', () => {
  const identity = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    provider: 'mercadopago',
    paymentMethod: 'card',
  }
  const record = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    method: 'card',
    option: { provider: 'mercadopago', key: 'card' },
  }
  const attempt = {
    plan_key: 'plus',
    price_id: 18,
    action: 'purchase',
    provider: 'mercadopago',
    payment_method: 'card',
  }

  assert.equal(planCheckoutRecordMatches(record, identity), true)
  assert.equal(planCheckoutRecordMatches({ ...record, priceId: 28 }, identity), false)
  assert.equal(planCheckoutRecordMatches({ ...record, action: 'renew' }, identity), false)
  assert.equal(planCheckoutRecordMatches({ ...record, planKey: 'pro' }, identity), false)
  assert.equal(
    planCheckoutRecordMatches({ ...record, option: { provider: 'paypal', key: 'card' } }, identity),
    false,
  )
  assert.equal(planCheckoutRecordMatches({ ...record, method: 'yape' }, identity), false)
  assert.equal(planCheckoutAttemptMatches(attempt, identity), true)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, plan_key: 'pro' }, identity), false)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, action: 'renew' }, identity), false)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, provider: 'paypal' }, identity), false)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, payment_method: 'yape' }, identity), false)
})

test('uncertain recoveries for another price or action block a new plan attempt without moving the record', () => {
  const originalKey = planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago')
  const changedPriceKey = planCheckoutStorageKey(
    'hosted.',
    7,
    'plus',
    19,
    'purchase',
    'mercadopago',
  )
  const record = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    key: 'keep-this-key',
    postMayHaveStarted: true,
    option: { provider: 'mercadopago' },
  }
  const storage = memoryStorage({ [originalKey]: JSON.stringify(record) })
  const recovery = readPlanCheckoutRecovery({
    storage,
    scopedKey: changedPriceKey,
    legacyKey: 'hosted.7.pass.pass',
    scopePrefix: 'hosted.7.pass.plus.',
    planKey: 'plus',
    planPriceIds: [18, 19],
    priceId: 19,
    action: 'purchase',
    provider: 'mercadopago',
  })

  assert.equal(recovery.blocked, true)
  assert.equal(recovery.conflictKey, originalKey)
  assert.deepEqual(recovery.record, record)
  assert.equal(storage.getItem(originalKey), JSON.stringify(record))
  assert.equal(storage.getItem(changedPriceKey), null)
})

test('provider and payment method conflicts retain the uncertain record for status lookup', () => {
  const identity = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    provider: 'mercadopago',
    paymentMethod: 'card',
  }
  for (const option of [
    { provider: 'paypal', key: 'card' },
    { provider: 'mercadopago', key: 'yape' },
  ]) {
    const key = planCheckoutStorageKey(
      'hosted.',
      7,
      'plus',
      18,
      'purchase',
      option.provider,
      option.key,
    )
    const record = {
      planKey: 'plus',
      priceId: 18,
      action: 'purchase',
      key: 'keep-until-resolved',
      uuid: '00000000-0000-4000-8000-000000000001',
      method: option.key,
      option,
      postMayHaveStarted: true,
    }
    const storage = memoryStorage({ [key]: JSON.stringify(record) })
    const recovery = readPlanCheckoutRecovery({
      storage,
      scopedKey: planCheckoutStorageKey(
        'hosted.',
        7,
        'plus',
        18,
        'purchase',
        'mercadopago',
        'card',
      ),
      legacyKey: 'hosted.7.pass.pass',
      scopePrefix: 'hosted.7.pass.plus.',
      ...identity,
    })

    assert.equal(recovery.blocked, true)
    assert.equal(recovery.conflictKey, key)
    assert.deepEqual(recovery.record, record)
  }

  const yapeKey = planCheckoutStorageKey('yape.', 7, 'plus', 18, 'purchase', 'mercadopago', 'yape')
  const yapeRecord = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    key: 'pending-yape-key',
    uuid: '00000000-0000-4000-8000-000000000002',
    method: 'yape',
    option: { provider: 'mercadopago', key: 'yape' },
    postMayHaveStarted: true,
  }
  const crossProviderRecovery = readPlanCheckoutRecovery({
    storage: memoryStorage({ [yapeKey]: JSON.stringify(yapeRecord) }),
    scopedKey: planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago', 'card'),
    legacyKey: 'hosted.7.pass.pass',
    scopePrefix: 'hosted.7.pass.plus.',
    scopePrefixes: ['yape.7.pass.plus.'],
    ...identity,
  })
  assert.equal(crossProviderRecovery.blocked, true)
  assert.equal(crossProviderRecovery.conflictKey, yapeKey)
  assert.deepEqual(crossProviderRecovery.record, yapeRecord)
})

test('recovers a quote-backed scheduled fallback using its effective plan action', () => {
  const requestedAction = 'immediate_upgrade'
  const acceptedActions = planCheckoutActionFallbacks(requestedAction)
  const requestedKey = planCheckoutStorageKey(
    'hosted.',
    7,
    'plus',
    18,
    requestedAction,
    'mercadopago',
    'card',
  )
  const effectiveKey = planCheckoutStorageKey(
    'hosted.',
    7,
    'plus',
    18,
    'plan_change',
    'mercadopago',
    'card',
  )
  const record = {
    planKey: 'plus',
    priceId: 18,
    action: 'plan_change',
    quoteId: '00000000-0000-4000-8000-000000000091',
    key: 'scheduled-fallback-key',
    uuid: '00000000-0000-4000-8000-000000000092',
    method: 'card',
    option: { provider: 'mercadopago', key: 'card' },
    postMayHaveStarted: true,
  }
  const storage = memoryStorage({ [effectiveKey]: JSON.stringify(record) })
  const identity = {
    planKey: 'plus',
    priceId: 18,
    action: requestedAction,
    acceptedActions,
    provider: 'mercadopago',
    paymentMethod: 'card',
  }
  const recovery = readPlanCheckoutRecovery({
    storage,
    scopedKey: requestedKey,
    legacyKey: 'hosted.7.pass.pass',
    scopePrefix: 'hosted.7.pass.plus.',
    ...identity,
  })
  const attempt = {
    plan_key: 'plus',
    price_id: 18,
    action: 'plan_change',
    subscription_quote: { quote_id: record.quoteId, operation: 'plan_change' },
    provider: 'mercadopago',
    payment_method: 'card',
  }

  assert.equal(recovery.blocked, false)
  assert.equal(recovery.storageKey, effectiveKey)
  assert.deepEqual(recovery.record, record)
  assert.equal(planCheckoutEffectiveAction(record, requestedAction), 'plan_change')
  assert.equal(planCheckoutRecordMatches(record, identity), true)
  assert.equal(
    planCheckoutAttemptMatches(attempt, {
      ...identity,
      action: planCheckoutEffectiveAction(record, requestedAction),
    }),
    true,
  )
  assert.equal(
    planCheckoutEffectiveAction({ ...record, quoteId: null }, requestedAction),
    requestedAction,
  )
  assert.equal(planCheckoutRecordMatches({ ...record, quoteId: null }, identity), false)

  const unquotedStorage = memoryStorage({
    [effectiveKey]: JSON.stringify({ ...record, quoteId: null }),
  })
  const unquotedRecovery = readPlanCheckoutRecovery({
    storage: unquotedStorage,
    scopedKey: requestedKey,
    legacyKey: 'hosted.7.pass.pass',
    scopePrefix: 'hosted.7.pass.plus.',
    ...identity,
  })
  assert.equal(unquotedRecovery.blocked, true)
  assert.equal(unquotedRecovery.conflictKey, effectiveKey)
  assert.deepEqual(unquotedRecovery.record, { ...record, quoteId: null })
})
