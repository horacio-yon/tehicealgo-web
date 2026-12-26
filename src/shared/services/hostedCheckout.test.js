import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hostedOption,
  hostedOptions,
  hostedStorageKey,
  findTemplateAddonRecovery,
  safeHostedUrl,
  cancelHostedAttempt,
  hostedAttemptByIdempotencyKey,
  startHostedAttempt,
  captureHostedAttempt,
  clearConfirmedHostedAttempt,
} from './hostedCheckout.js'

test('hosted options require an explicit backend method and safe sandbox redirect', () => {
  const providers = [
    { key: 'card', provider: 'mercadopago' },
    { key: 'paypal', provider: 'paypal' },
  ]
  assert.deepEqual(hostedOptions({ payment_methods: providers }), providers)
  assert.deepEqual(hostedOption({ payment_methods: providers }, 'paypal'), providers[1])
  assert.equal(hostedOption({ payment_methods: providers }, 'culqi'), null)
  assert.deepEqual(hostedOption({ payment_methods: [{ key: 'card', provider: 'mercadopago' }] }), {
    key: 'card',
    provider: 'mercadopago',
  })
  assert.equal(hostedOption({ payment_methods: [{ key: 'card', provider: 'culqi' }] }), null)
  assert.equal(
    safeHostedUrl('https://www.mercadopago.com.pe/checkout/v1/redirect', 'mercadopago'),
    null,
  )
  const orderUrl =
    'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9'
  assert.equal(safeHostedUrl(orderUrl, 'mercadopago'), orderUrl)
  const liveUrl = orderUrl.replace('ORDTST', 'ORD')
  assert.equal(safeHostedUrl(liveUrl, 'mercadopago'), null)
  assert.equal(safeHostedUrl(liveUrl, 'mercadopago', 'live'), liveUrl)
  assert.equal(safeHostedUrl(orderUrl, 'mercadopago', 'live'), null)
  assert.equal(
    safeHostedUrl(liveUrl.replace('www.mercadopago.com.pe', 'example.org'), 'mercadopago', 'live'),
    null,
  )
  assert.equal(safeHostedUrl(orderUrl + '&order_id=other', 'mercadopago'), null)
  assert.equal(
    safeHostedUrl('https://sandbox.mercadopago.com/mla/checkout/pay?pref_id=test', 'mercadopago'),
    null,
  )
  assert.equal(
    safeHostedUrl('https://sandbox.mercadopago.com.pe/checkout/pay', 'mercadopago'),
    null,
  )
  assert.equal(hostedOption({ currency: 'USD', amount_minor: 1000 }), null)
  assert.deepEqual(hostedOption({ checkout_methods: [{ key: 'paypal', provider: 'paypal' }] }), {
    key: 'paypal',
    provider: 'paypal',
  })
  assert.equal(safeHostedUrl('https://attacker.test/?token=x', 'paypal'), null)
  assert.equal(safeHostedUrl('https://www.sandbox.paypal.com.attacker.test/', 'paypal'), null)
  assert.equal(safeHostedUrl('https://user@www.sandbox.paypal.com/', 'paypal'), null)
  assert.equal(
    safeHostedUrl('https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1', 'paypal'),
    'https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1',
  )
})

test('hosted plan recovery keys isolate plan, price, action and provider while retaining template scope', () => {
  const plusPurchase = hostedStorageKey(7, 'pass', null, 'plus', 18, 'purchase', 'mercadopago')
  const plusRenewal = hostedStorageKey(7, 'pass', null, 'plus', 18, 'renew', 'mercadopago')
  const plusUsd = hostedStorageKey(7, 'pass', null, 'plus', 19, 'purchase', 'mercadopago')
  const proPurchase = hostedStorageKey(7, 'pass', null, 'pro', 28, 'purchase', 'mercadopago')
  const plusPayPal = hostedStorageKey(7, 'pass', null, 'plus', 18, 'purchase', 'paypal')

  assert.equal(new Set([plusPurchase, plusRenewal, plusUsd, proPurchase, plusPayPal]).size, 5)
  assert.equal(hostedStorageKey(7, 'template', 12), 'manage-template.hosted.7.template.12')
})

test('hosted add-on recovery keys isolate project, price and provider', () => {
  const first = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    123,
  )
  const anotherProject = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    124,
  )
  const anotherPrice = hostedStorageKey(
    7,
    'template',
    12,
    null,
    9,
    'purchase',
    'mercadopago',
    'addon',
    123,
  )
  const anotherProvider = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'paypal',
    'addon',
    123,
  )

  assert.equal(new Set([first, anotherProject, anotherPrice, anotherProvider]).size, 4)
  assert.equal(first, 'manage-template.hosted.7.template.addon.123.8.mercadopago')
  const extension = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    123,
    null,
    'publication_extension_30d',
  )
  const capacity = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    123,
    null,
    'project_capacity_2_images_20_mib',
  )
  assert.notEqual(extension, capacity)
})

test('project add-on recovery stays scoped to the project and product when the price changes', () => {
  const extensionKey = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    123,
    null,
    'publication_extension_30d',
  )
  const capacityKey = hostedStorageKey(
    7,
    'template',
    12,
    null,
    9,
    'purchase',
    'mercadopago',
    'addon',
    123,
    null,
    'project_capacity_2_images_20_mib',
  )
  const entries = new Map([
    [
      extensionKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 123,
        templateId: 12,
        projectAddonProductKey: 'publication_extension_30d',
        priceId: 8,
        option: { provider: 'mercadopago' },
        uuid: '00000000-0000-4000-8000-000000000008',
      }),
    ],
    [
      capacityKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 123,
        templateId: 12,
        projectAddonProductKey: 'project_capacity_2_images_20_mib',
        priceId: 9,
        option: { provider: 'mercadopago' },
        uuid: '00000000-0000-4000-8000-000000000009',
      }),
    ],
  ])
  const storage = {
    get length() {
      return entries.size
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
  }

  assert.equal(
    findTemplateAddonRecovery({
      storage,
      namespace: 'hosted',
      userId: 7,
      templateId: 12,
      projectId: 123,
      currentKey: hostedStorageKey(
        7,
        'template',
        12,
        null,
        10,
        'purchase',
        'mercadopago',
        'addon',
        123,
        null,
        'project_capacity_2_images_20_mib',
      ),
      provider: 'mercadopago',
      projectAddonProductKey: 'project_capacity_2_images_20_mib',
    })?.key,
    capacityKey,
  )
})

test('uncertain add-on recovery survives price changes but stays project and provider scoped', () => {
  const oldKey = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    123,
  )
  const unrelatedProjectKey = hostedStorageKey(
    7,
    'template',
    12,
    null,
    8,
    'purchase',
    'mercadopago',
    'addon',
    124,
  )
  const currentKey = hostedStorageKey(
    7,
    'template',
    12,
    null,
    9,
    'purchase',
    'paypal',
    'addon',
    123,
  )
  const yapeOldKey = 'manage-template.yape.7.template.addon.123.8.mercadopago'
  const entries = new Map([
    [
      oldKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 123,
        templateId: 12,
        priceId: 8,
        selectedAddonProductIds: [9],
        option: { provider: 'mercadopago' },
        postMayHaveStarted: true,
        key: 'uncertain-key',
      }),
    ],
    [
      unrelatedProjectKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 124,
        templateId: 12,
        priceId: 8,
        selectedAddonProductIds: [9],
        option: { provider: 'mercadopago' },
        postMayHaveStarted: true,
        key: 'other-project-key',
      }),
    ],
    [
      yapeOldKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 123,
        templateId: 12,
        priceId: 8,
        selectedAddonProductIds: [9],
        option: { provider: 'mercadopago' },
        postMayHaveStarted: true,
        key: 'uncertain-yape-key',
      }),
    ],
    [
      currentKey,
      JSON.stringify({
        purchaseKind: 'addon',
        projectId: 123,
        templateId: 12,
        priceId: 9,
        selectedAddonProductIds: [9],
        key: 'unsent-current-key',
      }),
    ],
  ])
  const storage = {
    get length() {
      return entries.size
    },
    key: (index) => [...entries.keys()][index] ?? null,
    getItem: (key) => entries.get(key) ?? null,
  }

  assert.deepEqual(
    findTemplateAddonRecovery({
      storage,
      namespace: 'hosted',
      userId: 7,
      templateId: 12,
      projectId: 123,
      currentKey,
      provider: 'mercadopago',
      selectedAddonProductIds: [10],
    }),
    {
      key: oldKey,
      record: JSON.parse(entries.get(oldKey)),
    },
  )
  assert.equal(
    findTemplateAddonRecovery({
      storage,
      namespace: 'hosted',
      userId: 7,
      templateId: 12,
      projectId: 123,
      currentKey,
      provider: 'paypal',
      selectedAddonProductIds: [9],
    }),
    null,
  )
  assert.deepEqual(
    findTemplateAddonRecovery({
      storage,
      namespace: 'yape',
      userId: 7,
      templateId: 12,
      projectId: 123,
      currentKey,
      provider: 'mercadopago',
      selectedAddonProductIds: [10],
    }),
    {
      key: yapeOldKey,
      record: JSON.parse(entries.get(yapeOldKey)),
    },
  )
})

test('idempotency-key recovery uses authenticated GET endpoints for passes and owned templates', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=test' }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    return new Response(JSON.stringify({ found: false, attempt: null }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    await hostedAttemptByIdempotencyKey('pass', null, 'same key')
    await hostedAttemptByIdempotencyKey('template', 7, 'same-key')
    await hostedAttemptByIdempotencyKey('template', 7, 'addon-key', {
      purchaseKind: 'addon',
      projectId: 123,
    })
    assert.deepEqual(
      requests.map(({ url }) => url),
      [
        '/api/v1/account/checkout/attempts/by-idempotency-key?idempotency_key=same+key',
        '/api/v1/account/templates/7/checkout/attempts/by-idempotency-key?idempotency_key=same-key',
        '/api/v1/account/templates/7/checkout/attempts/by-idempotency-key?idempotency_key=addon-key&purchase_kind=addon&project_id=123',
      ],
    )
    assert.ok(requests.every(({ options }) => (options.method || 'GET') === 'GET'))
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('template order cancellation uses the owner-scoped backend route without browser order data', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const requests = []
  const uuid = '00000000-0000-4000-8000-000000000001'
  globalThis.document = { cookie: 'XSRF-TOKEN=test' }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    return new Response(JSON.stringify({ uuid, status: 'cancelled' }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    await cancelHostedAttempt('template', uuid)
    assert.equal(requests[0].url, '/sanctum/csrf-cookie')
    assert.equal(requests[1].url, `/api/v1/account/template-checkout/attempts/${uuid}/cancel`)
    assert.equal(requests[1].options.method, 'POST')
    assert.equal(requests[1].options.body, undefined)
    assert.throws(() => cancelHostedAttempt('pass', uuid), /template payment attempt UUID/)
    assert.throws(
      () => cancelHostedAttempt('template', '../other-user'),
      /template payment attempt UUID/,
    )
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('hosted checkout sends only the catalog reference, method and original key; capture sends no browser order', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=test' }
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return new Response(JSON.stringify({ uuid: '00000000-0000-4000-8000-000000000001' }), {
      headers: { 'Content-Type': 'application/json' },
    })
  }
  try {
    await startHostedAttempt({ product: 'pass', priceId: 7, key: 'original-key', method: 'paypal' })
    await startHostedAttempt({
      product: 'pass',
      priceId: 7,
      key: 'quoted-plan-change',
      method: 'paypal',
      quoteId: '00000000-0000-4000-8000-000000000007',
      consentToDeferredChange: true,
      action: 'plan_change',
    })
    await startHostedAttempt({
      product: 'template',
      templateId: 12,
      priceId: 8,
      key: 'template-addon-key',
      method: 'paypal',
      offerVersion: 'c'.repeat(64),
      selectedAddonProductIds: [12, 5],
    })
    await startHostedAttempt({
      product: 'template',
      templateId: 12,
      priceId: 8,
      key: 'music-addon-key',
      method: 'paypal',
      offerVersion: 'd'.repeat(64),
      selectedAddonProductIds: [9],
      purchaseKind: 'addon',
      projectId: 123,
    })
    await startHostedAttempt({
      product: 'pass',
      priceId: 7,
      key: 'quoted-immediate-upgrade',
      method: 'paypal',
      quoteId: '00000000-0000-4000-8000-000000000008',
      consentToImmediateUpgrade: true,
      action: 'immediate_upgrade',
    })
    await captureHostedAttempt('pass', '00000000-0000-4000-8000-000000000001')
    const posts = requests.filter(({ options }) => options.method === 'POST')
    assert.deepEqual(JSON.parse(posts[0].options.body), {
      price_id: 7,
      idempotency_key: 'original-key',
      payment_method: 'paypal',
      action: 'purchase',
    })
    assert.deepEqual(JSON.parse(posts[1].options.body), {
      quote_id: '00000000-0000-4000-8000-000000000007',
      idempotency_key: 'quoted-plan-change',
      consent_to_deferred_change: true,
    })
    assert.deepEqual(JSON.parse(posts[2].options.body), {
      template_price_id: 8,
      idempotency_key: 'template-addon-key',
      payment_method: 'paypal',
      offer_version: 'c'.repeat(64),
      selected_addon_product_ids: [5, 12],
    })
    assert.deepEqual(JSON.parse(posts[3].options.body), {
      template_price_id: 8,
      idempotency_key: 'music-addon-key',
      payment_method: 'paypal',
      offer_version: 'd'.repeat(64),
      selected_addon_product_ids: [9],
      purchase_kind: 'addon',
      project_id: 123,
    })
    assert.deepEqual(JSON.parse(posts[4].options.body), {
      quote_id: '00000000-0000-4000-8000-000000000008',
      idempotency_key: 'quoted-immediate-upgrade',
      consent_to_immediate_upgrade: true,
    })
    assert.equal(posts[5].options.body, undefined)
    assert.match(posts[5].url, /\/pass\/attempts\/00000000-0000-4000-8000-000000000001\/capture$/)
  } finally {
    globalThis.fetch = originalFetch
    globalThis.document = originalDocument
  }
})

test('only the confirmed original UUID can release its saved recovery key for another purchase', () => {
  const originalStorage = globalThis.sessionStorage
  const removed = []
  globalThis.sessionStorage = {
    getItem: () => JSON.stringify({ uuid: 'original' }),
    removeItem: (key) => removed.push(key),
  }
  try {
    clearConfirmedHostedAttempt(1, 'pass', { uuid: 'original', status: 'pending' })
    clearConfirmedHostedAttempt(1, 'pass', {
      uuid: 'original',
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'review_required',
    })
    assert.equal(removed.length, 0)
    clearConfirmedHostedAttempt(1, 'pass', {
      uuid: 'original',
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'applied',
    })
    assert.deepEqual(removed, ['manage-template.hosted.1.pass.pass'])
  } finally {
    globalThis.sessionStorage = originalStorage
  }
})

test('hosted payment return clears the exact confirmed plan recovery key', () => {
  const originalStorage = globalThis.sessionStorage
  const key = hostedStorageKey(9, 'pass', null, 'plus', 18, 'purchase', 'mercadopago')
  const values = new Map([
    [key, JSON.stringify({ uuid: 'confirmed-plus' })],
    [
      hostedStorageKey(9, 'pass', null, 'pro', 28, 'purchase', 'mercadopago'),
      JSON.stringify({ uuid: 'other-attempt' }),
    ],
  ])
  globalThis.sessionStorage = {
    getItem: (name) => values.get(name) ?? null,
    removeItem: (name) => values.delete(name),
    key: (index) => [...values.keys()][index] ?? null,
    get length() {
      return values.size
    },
  }
  try {
    clearConfirmedHostedAttempt(9, 'pass', {
      uuid: 'confirmed-plus',
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'applied',
    })
    assert.equal(values.has(key), false)
    assert.equal(values.size, 1)
  } finally {
    globalThis.sessionStorage = originalStorage
  }
})
