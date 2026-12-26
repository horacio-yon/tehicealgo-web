import test from 'node:test'
import assert from 'node:assert/strict'
import {
  clearConfirmedYapeAttempt,
  startYapeAttempt,
  yapeOption,
  yapeStorageKey,
} from './yapeCheckout.js'

test('yapeOption selects only Mercado Pago Yape offers', () => {
  assert.deepEqual(
    yapeOption({
      checkout_methods: [
        { key: 'card', provider: 'mercadopago' },
        { key: 'yape', provider: 'mercadopago' },
      ],
    }),
    { key: 'yape', provider: 'mercadopago' },
  )
  assert.equal(yapeOption({ payment_methods: [{ key: 'yape', provider: 'culqi' }] }), null)
  assert.equal(yapeOption({ checkout_methods: [{ key: 'card', provider: 'mercadopago' }] }), null)
})

test('Yape plan recovery keys isolate plan, price and action while retaining template scope', () => {
  const plusPurchase = yapeStorageKey(7, 'pass', null, 'plus', 18, 'purchase')
  const plusRenewal = yapeStorageKey(7, 'pass', null, 'plus', 18, 'renew')
  const plusUsd = yapeStorageKey(7, 'pass', null, 'plus', 19, 'purchase')
  const proPurchase = yapeStorageKey(7, 'pass', null, 'pro', 28, 'purchase')

  assert.equal(new Set([plusPurchase, plusRenewal, plusUsd, proPurchase]).size, 4)
  assert.equal(yapeStorageKey(7, 'template', 12), 'manage-template.yape.7.template.12')
})

test('Yape add-on recovery keys isolate project and price', () => {
  const first = yapeStorageKey(7, 'template', 12, null, 8, 'purchase', 'addon', 123)
  const anotherProject = yapeStorageKey(7, 'template', 12, null, 8, 'purchase', 'addon', 124)
  const anotherPrice = yapeStorageKey(7, 'template', 12, null, 9, 'purchase', 'addon', 123)

  assert.equal(new Set([first, anotherProject, anotherPrice]).size, 3)
  assert.equal(first, 'manage-template.yape.7.template.addon.123.8.mercadopago')
  const extension = yapeStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'addon',
    123,
    'yape',
    'publication_extension_30d',
  )
  const capacity = yapeStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'addon',
    123,
    'yape',
    'project_capacity_2_images_20_mib',
  )
  assert.notEqual(extension, capacity)
})

test('startYapeAttempt posts token and offer confirmation and clearConfirmedYapeAttempt only clears confirmed UUID', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=test' }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    return new Response(JSON.stringify({ uuid: '00000000-0000-4000-8000-000000000009' }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    await startYapeAttempt({
      product: 'pass',
      priceId: 99,
      key: 'quoted-yape-plan-change',
      sourceId: 'yape_tok_87654321',
      quoteId: '00000000-0000-4000-8000-000000000099',
      consentToDeferredChange: true,
    })
    await startYapeAttempt({
      product: 'pass',
      priceId: 4,
      key: 'yape-key-1',
      sourceId: 'yape_tok_12345678',
      offerVersion: 'b'.repeat(64),
    })
    await startYapeAttempt({
      product: 'template',
      templateId: 12,
      priceId: 8,
      key: 'yape-key-2',
      sourceId: 'yape_tok_87654321',
      offerVersion: 'c'.repeat(64),
      selectedAddonProductIds: [12, 5],
    })
    await startYapeAttempt({
      product: 'template',
      templateId: 12,
      priceId: 8,
      key: 'music-addon-yape-key',
      sourceId: 'yape_tok_11223344',
      offerVersion: 'd'.repeat(64),
      selectedAddonProductIds: [9],
      purchaseKind: 'addon',
      projectId: 123,
    })
    await startYapeAttempt({
      product: 'pass',
      priceId: 99,
      key: 'quoted-yape-immediate-upgrade',
      sourceId: 'yape_tok_11223344',
      quoteId: '00000000-0000-4000-8000-000000000098',
      consentToImmediateUpgrade: true,
      action: 'immediate_upgrade',
    })
    const posts = requests.filter(({ options }) => options.method === 'POST')
    assert.deepEqual(JSON.parse(posts[0].options.body), {
      quote_id: '00000000-0000-4000-8000-000000000099',
      idempotency_key: 'quoted-yape-plan-change',
      source_id: 'yape_tok_87654321',
      consent_to_deferred_change: true,
    })
    assert.equal(posts[0].url, '/api/v1/account/checkout/attempts')
    assert.deepEqual(JSON.parse(posts[1].options.body), {
      price_id: 4,
      idempotency_key: 'yape-key-1',
      payment_method: 'yape',
      source_id: 'yape_tok_12345678',
      offer_version: 'b'.repeat(64),
      action: 'purchase',
    })
    assert.equal(posts[2].url, '/api/v1/account/templates/12/checkout/attempts')
    assert.deepEqual(JSON.parse(posts[2].options.body), {
      template_price_id: 8,
      idempotency_key: 'yape-key-2',
      payment_method: 'yape',
      source_id: 'yape_tok_87654321',
      offer_version: 'c'.repeat(64),
      selected_addon_product_ids: [5, 12],
    })
    assert.deepEqual(JSON.parse(posts[3].options.body), {
      template_price_id: 8,
      idempotency_key: 'music-addon-yape-key',
      payment_method: 'yape',
      source_id: 'yape_tok_11223344',
      offer_version: 'd'.repeat(64),
      selected_addon_product_ids: [9],
      purchase_kind: 'addon',
      project_id: 123,
    })
    assert.deepEqual(JSON.parse(posts[4].options.body), {
      quote_id: '00000000-0000-4000-8000-000000000098',
      idempotency_key: 'quoted-yape-immediate-upgrade',
      source_id: 'yape_tok_11223344',
      consent_to_immediate_upgrade: true,
    })
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }

  const removed = []
  const storage = {
    getItem: () => JSON.stringify({ uuid: 'orig' }),
    removeItem: (key) => removed.push(key),
  }
  clearConfirmedYapeAttempt(1, 'pass', { uuid: 'orig', status: 'pending' }, storage)
  assert.equal(removed.length, 0)
  clearConfirmedYapeAttempt(
    1,
    'pass',
    {
      uuid: 'orig',
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'review_required',
    },
    storage,
  )
  assert.equal(removed.length, 0)
  clearConfirmedYapeAttempt(
    1,
    'pass',
    { uuid: 'orig', status: 'succeeded', terminal_confirmed: true, application_status: 'applied' },
    storage,
  )
  assert.deepEqual(removed, [yapeStorageKey(1, 'pass')])
})
