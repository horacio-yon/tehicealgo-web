import assert from 'node:assert/strict'
import test from 'node:test'
import {
  planCheckoutAttemptMatches,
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

test('plan recovery keys include provider, plan, price and action', () => {
  const keys = [
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'renew', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 19, 'purchase', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'pro', 28, 'purchase', 'mercadopago'),
    planCheckoutStorageKey('hosted.', 7, 'plus', 18, 'purchase', 'paypal'),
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
  const identity = { planKey: 'plus', priceId: 18, action: 'purchase', provider: 'mercadopago' }
  const record = {
    planKey: 'plus',
    priceId: 18,
    action: 'purchase',
    option: { provider: 'mercadopago' },
  }
  const attempt = { plan_key: 'plus', price_id: 18, action: 'purchase' }

  assert.equal(planCheckoutRecordMatches(record, identity), true)
  assert.equal(planCheckoutRecordMatches({ ...record, priceId: 28 }, identity), false)
  assert.equal(planCheckoutRecordMatches({ ...record, action: 'renew' }, identity), false)
  assert.equal(planCheckoutRecordMatches({ ...record, planKey: 'pro' }, identity), false)
  assert.equal(planCheckoutAttemptMatches(attempt, identity), true)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, plan_key: 'pro' }, identity), false)
  assert.equal(planCheckoutAttemptMatches({ ...attempt, action: 'renew' }, identity), false)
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
  assert.equal(storage.getItem(originalKey), JSON.stringify(record))
  assert.equal(storage.getItem(changedPriceKey), null)
})
