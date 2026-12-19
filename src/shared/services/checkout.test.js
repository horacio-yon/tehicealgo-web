import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  allowedCheckoutReturnPath,
  checkoutActionForPlan,
  checkoutKeyClosureConfirmed,
  checkoutPayload,
  checkoutServiceCloseIdempotencyKey,
  checkoutServiceAttempt,
  checkoutServiceAttemptByIdempotencyKey,
  checkoutServiceStart,
  checkoutServiceCreateSubscriptionQuote,
  subscriptionQuoteAttemptPayload,
  checkoutTemplateAttempt,
  checkoutTemplateStart,
  clearCheckoutAttempt,
  clearTemplateCheckoutAttempt,
  confirmedCheckoutAttempt,
  terminalCheckoutAttempt,
  consumeCheckoutConfirmation,
  createCheckoutIdempotencyKey,
  formatSubscriptionPaidUntil,
  formatPlanDisplayName,
  checkoutPurchaseForAttempt,
  isCardCheckoutAvailable,
  isYapeCheckoutAvailable,
  planPaymentAttemptMatchesSelection,
  pricingPath,
  readCheckoutAttempt,
  resolveCheckoutIdempotencyKey,
  saveCheckoutAttempt,
  saveCheckoutConfirmation,
  readTemplateCheckoutAttempt,
  saveTemplateCheckoutAttempt,
  templateCheckoutAttemptStorageKey,
  templateCheckoutMethodAvailable,
  templateCheckoutPayload,
  uniquePlanSubscriptions,
} from './checkout.js'
import {
  isCulqiTestPublicKey,
  openCulqiCardCheckout,
  openCulqiOrderCheckout,
} from '../../features/landing/services/culqiCheckout.js'

const offerVersion = 'a'.repeat(64)

test('plan labels normalize catalog casing for localized purchase buttons', () => {
  assert.equal(formatPlanDisplayName('PLUS', 'es'), 'Plus')
  assert.equal(formatPlanDisplayName('PRO MAX', 'en'), 'Pro Max')
  assert.equal(formatPlanDisplayName(null, 'es'), '')
})

test('subscription expiry dates use America/Lima and the selected locale', () => {
  const paidUntil = '2027-01-14T04:59:00.000Z'

  assert.equal(formatSubscriptionPaidUntil(paidUntil, 'es'), '13 ene. 2027')
  assert.equal(formatSubscriptionPaidUntil(paidUntil, 'en'), 'Jan 13, 2027')
  assert.equal(formatSubscriptionPaidUntil('invalid-date', 'es'), '')
})

test('template offers expose only backend-enabled methods and send no client price or QR token', () => {
  const offer = {
    template_price_id: 31,
    amount_minor: 1000,
    currency: 'PEN',
    rights: { customize: true, publish: false, download: true },
    payment_methods: [
      { key: 'card', provider: 'culqi' },
      { key: 'qr', provider: 'culqi' },
    ],
  }
  assert.equal(templateCheckoutMethodAvailable(offer, 'card'), true)
  assert.equal(templateCheckoutMethodAvailable(offer, 'qr'), true)
  assert.equal(
    templateCheckoutMethodAvailable(
      { ...offer, payment_methods: [{ key: 'yape', provider: 'culqi' }] },
      'qr',
    ),
    false,
  )
  assert.deepEqual(
    templateCheckoutPayload(31, 'card', 'template-card-key', 'tkn_test_abcd', offerVersion),
    {
      template_price_id: 31,
      payment_method: 'card',
      idempotency_key: 'template-card-key',
      offer_version: offerVersion,
      source_id: 'tkn_test_abcd',
    },
  )
  assert.deepEqual(templateCheckoutPayload(31, 'qr', 'template-qr-key', null, offerVersion), {
    template_price_id: 31,
    payment_method: 'qr',
    idempotency_key: 'template-qr-key',
    offer_version: offerVersion,
  })
  assert.deepEqual(
    templateCheckoutPayload(31, 'qr', 'template-addon-key', null, offerVersion, [8, 3]),
    {
      template_price_id: 31,
      payment_method: 'qr',
      idempotency_key: 'template-addon-key',
      offer_version: offerVersion,
      selected_addon_product_ids: [3, 8],
    },
  )
  assert.throws(
    () => templateCheckoutPayload(31, 'qr', 'key', null, offerVersion, [8, 8]),
    /distinct valid catalog products/,
  )
  assert.throws(
    () => templateCheckoutPayload(31, 'card', 'key', 'tkn_live_bad', offerVersion),
    /test card token/,
  )
  assert.throws(
    () => templateCheckoutPayload(31, 'qr', 'key', 'tkn_test_bad', offerVersion),
    /does not accept/,
  )
  assert.equal(
    Object.hasOwn(templateCheckoutPayload(31, 'qr', 'key', null, offerVersion), 'amount_minor'),
    false,
  )
})

test('template checkout storage scopes attempts by buyer and template and never stores provider tokens', () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const attempt = {
    template_price_id: 31,
    payment_method: 'card',
    idempotency_key: 'key-a',
    attempt_uuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
    source_id: 'tkn_test_sensitive',
    selected_addon_product_ids: [8, 3],
  }
  assert.equal(saveTemplateCheckoutAttempt(7, 21, attempt, storage), true)
  assert.equal(readTemplateCheckoutAttempt(7, 21, storage).attempt_uuid, attempt.attempt_uuid)
  assert.deepEqual(readTemplateCheckoutAttempt(7, 21, storage).selected_addon_product_ids, [3, 8])
  assert.equal(readTemplateCheckoutAttempt(8, 21, storage), null)
  assert.equal(readTemplateCheckoutAttempt(7, 22, storage), null)
  assert.equal(values.has(templateCheckoutAttemptStorageKey(7, 21)), true)
  assert.equal([...values.values()].join('').includes('tkn_test_sensitive'), false)
  assert.equal(clearTemplateCheckoutAttempt(7, 21, storage), true)
  assert.equal(readTemplateCheckoutAttempt(7, 21, storage), null)
})

test('template checkout API uses the authenticated per-template start and owner-scoped status routes', async (t) => {
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    return Response.json({ uuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea', status: 'pending' })
  }
  t.after(() => {
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
  })

  const payload = templateCheckoutPayload(31, 'qr', 'template-key', null, offerVersion, [9])
  const started = await checkoutTemplateStart(21, payload)
  const attempt = await checkoutTemplateAttempt(started.uuid)
  assert.equal(requests[1].url, '/api/v1/account/templates/21/checkout/attempts')
  assert.equal(requests[1].options.method, 'POST')
  assert.deepEqual(JSON.parse(requests[1].options.body), payload)
  assert.equal(
    requests[2].url,
    '/api/v1/account/template-checkout/attempts/e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
  )
  assert.equal(attempt.status, 'pending')
  assert.throws(() => checkoutTemplateAttempt('../other-user'), /UUID/)
})

test('pricing offers only backend-enabled eligible Culqi methods and submits the matching test token', () => {
  const offerVersion = 'a'.repeat(64)
  const price = {
    id: 18,
    currency: 'PEN',
    amount_minor: 720,
    billing_mode: 'prepaid_pass',
    checkout_methods: [{ key: 'card', provider: 'culqi' }],
  }

  assert.equal(isCardCheckoutAvailable(price), true)
  assert.equal(isCardCheckoutAvailable({ ...price, checkout_methods: [] }), false)
  assert.equal(
    isYapeCheckoutAvailable({
      ...price,
      checkout_methods: [{ key: 'yape', provider: 'culqi' }],
    }),
    true,
  )
  assert.equal(isYapeCheckoutAvailable({ ...price, currency: 'USD' }), false)
  assert.equal(isYapeCheckoutAvailable({ ...price, amount_minor: 200_001 }), false)
  assert.equal(isYapeCheckoutAvailable({ ...price, checkout_methods: [] }), false)
  assert.equal(
    isCardCheckoutAvailable({ ...price, checkout_methods: [{ key: 'yape', provider: 'culqi' }] }),
    false,
  )
  assert.deepEqual(
    checkoutPayload(18, 'card', 'attempt-key', 'tkn_test_abc123', 'purchase', offerVersion),
    {
      action: 'purchase',
      price_id: 18,
      payment_method: 'card',
      idempotency_key: 'attempt-key',
      source_id: 'tkn_test_abc123',
      offer_version: offerVersion,
    },
  )
  assert.deepEqual(
    checkoutPayload(18, 'yape', 'attempt-key', 'ype_test_abc123', 'purchase', offerVersion),
    {
      action: 'purchase',
      price_id: 18,
      payment_method: 'yape',
      idempotency_key: 'attempt-key',
      source_id: 'ype_test_abc123',
      offer_version: offerVersion,
    },
  )
  assert.throws(
    () => checkoutPayload(18, 'yape', 'attempt-key', 'tkn_test_abc123', 'purchase', offerVersion),
    /test token for yape/,
  )
  assert.throws(
    () => checkoutPayload(18, 'card', 'attempt-key', 'tkn_live_abc123', 'purchase', offerVersion),
    /test token/,
  )
  assert.throws(
    () => checkoutPayload(18, 'card', 'attempt-key', 'tkn_test_abc123'),
    /offer confirmation/,
  )
})

test('checkout sends only the renewal action and no logical subscription identifiers', () => {
  const offerVersion = 'b'.repeat(64)
  const renew = checkoutPayload(18, 'card', 'renew', 'tkn_test_a', 'renew', offerVersion)

  assert.equal(renew.action, 'renew')
  assert.equal(renew.logical_subscription_id, undefined)
  assert.equal(renew.upgrade_source_logical_subscription_id, undefined)
  assert.throws(
    () => checkoutPayload(19, 'card', 'upgrade', 'tkn_test_b', 'upgrade', offerVersion),
    /supported plan action/,
  )
})

test('account timeline options select renewals without exposing period identifiers', () => {
  const noActivePlan = { subscriptions: [], has_conflict: false, has_future_period: false }
  const activePlus = {
    subscriptions: [{ plan_key: 'plus', paid_until: '2027-02-01T00:00:00Z' }],
    has_conflict: false,
    has_future_period: false,
  }
  const conflicted = { subscriptions: [], has_conflict: true, has_future_period: false }
  const future = { subscriptions: [], has_conflict: false, has_future_period: true }

  assert.equal(checkoutActionForPlan('plus', noActivePlan), 'purchase')
  assert.equal(checkoutActionForPlan('pro', noActivePlan), 'purchase')
  assert.equal(checkoutActionForPlan('free', noActivePlan), null)
  assert.equal(checkoutActionForPlan('plus', activePlus), 'renew')
  assert.equal(checkoutActionForPlan('pro', activePlus), null)
  assert.equal(checkoutActionForPlan('plus', conflicted), null)
  assert.equal(checkoutActionForPlan('plus', future), null)
  assert.equal(checkoutActionForPlan('plus', null), null)
  assert.equal(
    checkoutActionForPlan('pro', {
      actions_by_plan: { pro: { operation: 'plan_change' } },
      has_conflict: false,
      has_future_period: false,
    }),
    'plan_change',
  )
  assert.equal(
    checkoutActionForPlan('pro', {
      actions_by_plan: { pro: { operation: 'immediate_upgrade' } },
      has_conflict: false,
      has_future_period: true,
    }),
    'immediate_upgrade',
  )
  assert.equal(
    checkoutActionForPlan('plus', {
      actions_by_plan: { plus: { operation: 'reactivation' } },
      has_conflict: false,
      has_future_period: false,
    }),
    'reactivation',
  )
  assert.equal(uniquePlanSubscriptions(activePlus.subscriptions, 'plus').length, 1)

  assert.equal(checkoutKeyClosureConfirmed({ closed: true, found: false, attempt: null }), true)
  assert.equal(
    checkoutKeyClosureConfirmed({ closed: false, found: true, attempt: { uuid: 'attempt' } }),
    false,
  )
})

test('Culqi recovery is matched to the selected plan action, provider and payment method', () => {
  const selection = {
    plan: { key: 'plus' },
    price: { id: 18 },
    action: 'renew',
  }
  const attempt = {
    plan_key: 'plus',
    price_id: 18,
    action: 'renew',
    provider: 'culqi',
    payment_method: 'card',
  }

  assert.equal(planPaymentAttemptMatchesSelection(attempt, selection), true)
  assert.equal(Object.hasOwn(attempt, 'logical_subscription_id'), false)
  assert.equal(
    planPaymentAttemptMatchesSelection({ ...attempt, plan_key: 'pro' }, selection),
    false,
  )
  assert.equal(planPaymentAttemptMatchesSelection({ ...attempt, price_id: 28 }, selection), false)
  assert.equal(
    planPaymentAttemptMatchesSelection({ ...attempt, action: 'purchase' }, selection),
    false,
  )
  assert.equal(
    planPaymentAttemptMatchesSelection({ ...attempt, provider: 'mercadopago' }, selection),
    false,
  )
  assert.equal(
    planPaymentAttemptMatchesSelection({ ...attempt, payment_method: 'yape' }, selection),
    false,
  )
})

test('return origins are restricted to the internal catalog or project editor routes', () => {
  assert.equal(
    allowedCheckoutReturnPath('/catalog?template=love-letter'),
    '/catalog?template=love-letter',
  )
  assert.equal(allowedCheckoutReturnPath('/editor/projects/12'), '/editor/projects/12')
  assert.equal(allowedCheckoutReturnPath('/guest/projects/12'), '/guest/projects/12')
  assert.equal(
    pricingPath('/catalog?template=love-letter'),
    '/pricing?return_to=%2Fcatalog%3Ftemplate%3Dlove-letter',
  )
  assert.equal(allowedCheckoutReturnPath('https://attacker.example/'), null)
  assert.equal(allowedCheckoutReturnPath('//attacker.example/'), null)
  assert.equal(
    allowedCheckoutReturnPath('/catalog?template=valid&next=https://attacker.example'),
    null,
  )
  assert.equal(allowedCheckoutReturnPath('/admin'), null)
  assert.equal(allowedCheckoutReturnPath('/editor/projects/12?next=https://attacker.example'), null)
})

test('payment idempotency state stores no token and can be cleared after a terminal result', () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const key = createCheckoutIdempotencyKey(() => 'new-key')

  saveCheckoutAttempt(
    7,
    { price_id: 18, idempotency_key: key, attempt_uuid: null, source_id: 'never-store-this' },
    storage,
  )
  const stored = readCheckoutAttempt(7, storage)
  assert.deepEqual(stored, {
    price_id: 18,
    payment_method: 'card',
    idempotency_key: 'new-key',
    attempt_uuid: null,
  })
  assert.equal(JSON.stringify([...values.values()]).includes('never-store-this'), false)
  clearCheckoutAttempt(7, storage)
  assert.equal(readCheckoutAttempt(7, storage), null)
})

test('a saved recovery key is not released when browser storage removal fails', () => {
  const storage = {
    getItem: () =>
      JSON.stringify({
        price_id: 18,
        idempotency_key: 'keep-me',
        payment_method: 'card',
        attempt_uuid: null,
      }),
    removeItem: () => {
      throw new Error('storage disabled')
    },
  }

  assert.equal(clearCheckoutAttempt(7, storage), false)
})

test('a storage failure is reported and pricing does not send the payment request without a saved recovery key', async () => {
  const storage = {
    getItem: () => null,
    setItem: () => {
      throw new Error('storage quota exceeded')
    },
  }

  assert.equal(
    saveCheckoutAttempt(
      7,
      { price_id: 18, idempotency_key: 'gold-key', attempt_uuid: null },
      storage,
    ),
    false,
  )

  const view = await readFile(
    new URL('../../features/landing/views/PlanPricingView.vue', import.meta.url),
    'utf8',
  )
  const sendToken = view.slice(
    view.indexOf('async function sendToken('),
    view.indexOf('\nasync function startPayment'),
  )
  const storageGuard = sendToken.indexOf(
    'if (!auth.user?.id || !saveCheckoutAttempt(auth.user.id, record))',
  )
  const request = sendToken.indexOf('checkoutServiceStart(payload)')

  assert.ok(storageGuard >= 0)
  assert.ok(request > storageGuard)
  assert.match(sendToken.slice(storageGuard, request), /return/)
  assert.match(
    sendToken,
    /Payment was not sent because this browser could not save the recovery key/,
  )
})

test('a retry reuses its price idempotency key and a new purchase gets a new one', () => {
  let generated = 0
  const createKey = () => `new-key-${++generated}`
  const pending = { price_id: 18, idempotency_key: 'attempt-18', payment_method: 'card' }

  assert.equal(
    resolveCheckoutIdempotencyKey({ priceId: 18, savedAttempt: pending, createKey }),
    'attempt-18',
  )
  assert.equal(
    resolveCheckoutIdempotencyKey({ priceId: 18, activeKey: 'attempt-18', createKey }),
    'attempt-18',
  )
  assert.equal(
    resolveCheckoutIdempotencyKey({
      priceId: 19,
      savedAttempt: pending,
      activeKey: null,
      createKey,
    }),
    'new-key-1',
  )
  assert.equal(generated, 1)
})

test('an unresolved PLUS key stays paired with PLUS when PLUS is absent, then PRO gets a fresh key after resolution', () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const plusAttempt = { price_id: 18, idempotency_key: 'plus-uncertain-key', attempt_uuid: null }
  saveCheckoutAttempt(7, plusAttempt, storage)
  const currentOffer = [{ plan: { key: 'pro' }, price: { id: 19 } }]

  assert.equal(checkoutPurchaseForAttempt(currentOffer, readCheckoutAttempt(7, storage)), null)
  assert.deepEqual(readCheckoutAttempt(7, storage), { ...plusAttempt, payment_method: 'card' })

  clearCheckoutAttempt(7, storage)
  const proKey = resolveCheckoutIdempotencyKey({
    priceId: 19,
    activeKey: null,
    createKey: () => 'pro-new-key',
  })
  assert.equal(proKey, 'pro-new-key')
  assert.notEqual(proKey, plusAttempt.idempotency_key)
})

test('pricing confirms access only after Laravel applies the subscription period', () => {
  assert.equal(
    confirmedCheckoutAttempt({
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'applied',
    }),
    true,
  )
  assert.equal(
    confirmedCheckoutAttempt({
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'review_required',
      manual_review_required: true,
    }),
    false,
  )
  assert.equal(confirmedCheckoutAttempt({ status: 'succeeded', terminal_confirmed: true }), false)
  assert.equal(
    confirmedCheckoutAttempt({
      status: 'succeeded',
      terminal_confirmed: false,
      application_status: 'applied',
    }),
    false,
  )
  assert.equal(
    confirmedCheckoutAttempt({
      status: 'pending',
      terminal_confirmed: true,
      application_status: 'applied',
    }),
    false,
  )
  assert.equal(
    terminalCheckoutAttempt({
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'review_required',
      manual_review_required: true,
    }),
    false,
  )
  assert.equal(
    terminalCheckoutAttempt({
      status: 'succeeded',
      terminal_confirmed: true,
      application_status: 'applied',
    }),
    true,
  )
  assert.equal(terminalCheckoutAttempt({ status: 'failed', terminal_confirmed: true }), true)
})

test('Yape attempt recovery retains only its method, price and idempotency key', () => {
  const storage = {
    getItem: () =>
      JSON.stringify({
        price_id: 18,
        payment_method: 'yape',
        idempotency_key: 'old-order-key',
        attempt_uuid: null,
      }),
  }

  assert.deepEqual(readCheckoutAttempt(7, storage), {
    price_id: 18,
    payment_method: 'yape',
    idempotency_key: 'old-order-key',
    attempt_uuid: null,
  })
})

test('success notices are accepted only after Laravel confirms and only for the original internal route', () => {
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }

  assert.equal(
    saveCheckoutConfirmation(
      {
        attemptUuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
        planName: 'PLUS',
        returnTo: 'https://attacker.example',
      },
      storage,
    ),
    false,
  )
  assert.equal(
    saveCheckoutConfirmation(
      {
        attemptUuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
        planName: 'PLUS',
        returnTo: '/catalog?template=love-letter',
      },
      storage,
    ),
    true,
  )
  assert.equal(consumeCheckoutConfirmation('/catalog?template=another-template', storage), null)
  assert.deepEqual(consumeCheckoutConfirmation('/catalog?template=love-letter', storage), {
    attempt_uuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
    plan_name: 'PLUS',
    return_to: '/catalog?template=love-letter',
    scheduled_change: false,
    effective_starts_at: null,
  })
  assert.equal(values.size, 0)
})

test('checkout API uses authenticated attempt routes and returns the Laravel result', async (t) => {
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url.startsWith('/api/v1/account/checkout/attempts/by-idempotency-key')) {
      if (url.includes('response-lost-plus-key')) {
        return Response.json({
          found: true,
          attempt: {
            uuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
            price_id: 18,
            idempotency_key: 'response-lost-plus-key',
            plan_key: 'plus',
            status: 'pending',
          },
        })
      }
      return Response.json({ found: false, attempt: null })
    }
    return Response.json(
      { uuid: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea', status: 'pending' },
      { status: 202 },
    )
  }
  t.after(() => {
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
  })

  const body = checkoutPayload(
    18,
    'card',
    'attempt-key',
    'tkn_test_abc123',
    'purchase',
    'a'.repeat(64),
  )
  const started = await checkoutServiceStart(body)
  await checkoutServiceAttempt(started.uuid)
  const recovered = await checkoutServiceAttemptByIdempotencyKey('response-lost-plus-key')
  const missingAttempt = await checkoutServiceAttemptByIdempotencyKey('never-created-key')

  assert.equal(requests[1].url, '/api/v1/account/checkout/attempts')
  assert.equal(requests[1].options.method, 'POST')
  assert.deepEqual(JSON.parse(requests[1].options.body), body)
  assert.equal(
    requests[2].url,
    '/api/v1/account/checkout/attempts/e63d8ca4-20b6-4a14-8738-3cb57c98d5ea',
  )
  assert.equal(recovered.found, true)
  assert.equal(recovered.attempt.price_id, 18)
  assert.equal(recovered.attempt.idempotency_key, 'response-lost-plus-key')
  assert.equal(missingAttempt.found, false)
  assert.equal(
    requests[3].url,
    '/api/v1/account/checkout/attempts/by-idempotency-key?idempotency_key=response-lost-plus-key',
  )
  assert.equal(
    requests[4].url,
    '/api/v1/account/checkout/attempts/by-idempotency-key?idempotency_key=never-created-key',
  )
})

test('subscription quotes keep price terms on the server and bind consent to the attempt', async (t) => {
  const previousFetch = globalThis.fetch
  const previousDocument = globalThis.document
  const requests = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    if (String(url).includes('/sanctum/csrf-cookie')) return new Response(null, { status: 204 })
    return new Response(
      JSON.stringify({ data: { quote_id: 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea' } }),
      {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      },
    )
  }
  t.after(() => {
    globalThis.fetch = previousFetch
    globalThis.document = previousDocument
  })

  const quote = await checkoutServiceCreateSubscriptionQuote({
    priceId: 18,
    paymentMethod: 'card',
    action: 'plan_change',
    offerVersion,
  })
  assert.equal(quote.data.quote_id, 'e63d8ca4-20b6-4a14-8738-3cb57c98d5ea')
  const request = requests.find((entry) => String(entry.url).includes('/subscription-quotes'))
  assert.deepEqual(JSON.parse(request.options.body), {
    price_id: 18,
    payment_method: 'card',
    action: 'plan_change',
    offer_version: offerVersion,
  })
  assert.equal('amount_minor' in JSON.parse(request.options.body), false)
  assert.deepEqual(
    subscriptionQuoteAttemptPayload({
      quoteId: quote.data.quote_id,
      idempotencyKey: 'stage2-key',
      sourceId: 'tkn_test_example',
      consent: true,
    }),
    {
      quote_id: quote.data.quote_id,
      idempotency_key: 'stage2-key',
      source_id: 'tkn_test_example',
      consent_to_deferred_change: true,
    },
  )
  assert.deepEqual(
    subscriptionQuoteAttemptPayload({
      quoteId: quote.data.quote_id,
      idempotencyKey: 'stage3-key',
      immediateUpgradeConsent: true,
    }),
    {
      quote_id: quote.data.quote_id,
      idempotency_key: 'stage3-key',
      consent_to_immediate_upgrade: true,
    },
  )
})

test('Culqi card checkout is test-key-only, sends no order and explicitly disables Yape', async () => {
  assert.equal(isCulqiTestPublicKey('pk_test_abc123'), true)
  assert.equal(isCulqiTestPublicKey('pk_live_abc123'), false)
  assert.equal(isCulqiTestPublicKey('sk_test_abc123'), false)

  let checkoutConfig
  let checkoutInstance
  class CulqiCheckoutMock {
    constructor(key, config) {
      checkoutConfig = config
      checkoutInstance = this
    }
    open() {
      this.opened = true
    }
    close() {
      this.closed = true
    }
  }
  const originalWindow = globalThis.window
  globalThis.window = { CulqiCheckout: CulqiCheckoutMock }
  const tokenValues = []
  try {
    await openCulqiCardCheckout({
      publicKey: 'pk_test_abc123',
      price: { amount_minor: 720, currency: 'PEN' },
      language: 'es',
      onToken: (token) => tokenValues.push(token),
    })
    assert.deepEqual(checkoutConfig.settings, {
      title: 'Te hice algo',
      currency: 'PEN',
      amount: 720,
    })
    assert.equal(Object.hasOwn(checkoutConfig.settings, 'order'), false)
    assert.equal(checkoutConfig.options.paymentMethods.tarjeta, true)
    assert.equal(checkoutConfig.options.paymentMethods.yape, false)
    assert.deepEqual(checkoutConfig.options.paymentMethodsSort, ['tarjeta'])
    checkoutInstance.token = { id: 'tkn_test_abc123' }
    checkoutInstance.culqi()
    assert.deepEqual(tokenValues, ['tkn_test_abc123'])
    assert.equal(checkoutInstance.closed, true)
  } finally {
    globalThis.window = originalWindow
  }
})

test('Culqi QR checkout reuses the backend order and enables only the billetera wallet method', async () => {
  let checkoutConfig
  let checkoutInstance
  let openCount = 0
  class CulqiCheckoutMock {
    constructor(key, config) {
      checkoutConfig = config
      checkoutInstance = this
    }
    open() {
      openCount++
      this.opened = true
    }
    close() {
      this.closed = true
    }
  }
  const originalWindow = globalThis.window
  globalThis.window = { CulqiCheckout: CulqiCheckoutMock }
  let statusChecks = 0
  try {
    await openCulqiOrderCheckout({
      publicKey: 'pk_test_abc123',
      orderId: 'ord_test_order123',
      price: { amount_minor: 1000, currency: 'PEN' },
      language: 'es',
      onStatusCheck: () => statusChecks++,
    })
    assert.equal(openCount, 1)
    assert.deepEqual(checkoutConfig.settings, {
      title: 'Te hice algo',
      currency: 'PEN',
      amount: 1000,
      order: 'ord_test_order123',
    })
    assert.deepEqual(checkoutConfig.options.paymentMethods, {
      tarjeta: false,
      yape: false,
      billetera: true,
      bancaMovil: false,
      agente: false,
      cuotealo: false,
    })
    checkoutInstance.culqi()
    assert.equal(checkoutInstance.closed, true)
    assert.equal(statusChecks, 1)
  } finally {
    globalThis.window = originalWindow
  }

  await assert.rejects(
    () =>
      openCulqiOrderCheckout({
        publicKey: 'pk_live_abc123',
        orderId: 'ord_test_order123',
        price: { amount_minor: 1000, currency: 'PEN' },
      }),
    /test public key/,
  )
  await assert.rejects(
    () =>
      openCulqiOrderCheckout({
        publicKey: 'pk_test_abc123',
        orderId: 'ord_test_order123',
        price: { amount_minor: 1000, currency: 'USD' },
      }),
    /not supported/,
  )
})

test('card checkout stays closed when the signed-in user changes while the SDK loads', async () => {
  const { openCulqiCardCheckout: openDelayedCardCheckout } = await import(
    new URL('../../features/landing/services/culqiCheckout.js?card-context-change', import.meta.url)
  )
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const appendedScripts = []
  const fakeWindow = {}
  let currentUserId = 'buyer-before-load'
  let openCount = 0
  globalThis.window = fakeWindow
  globalThis.document = {
    createElement: () => ({}),
    head: { append: (script) => appendedScripts.push(script) },
  }

  class CulqiCheckoutMock {
    open() {
      openCount++
    }
  }

  try {
    const checkoutPromise = openDelayedCardCheckout({
      publicKey: 'pk_test_abc123',
      price: { amount_minor: 1000, currency: 'PEN' },
      isContextCurrent: () => currentUserId === 'buyer-before-load',
    })
    assert.equal(appendedScripts.length, 1)

    currentUserId = 'buyer-after-load'
    fakeWindow.CulqiCheckout = CulqiCheckoutMock
    appendedScripts[0].onload()

    assert.equal(await checkoutPromise, null)
    assert.equal(openCount, 0)
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})

test('QR checkout stays closed when the selected template changes while the SDK loads', async () => {
  const { openCulqiOrderCheckout: openDelayedOrderCheckout } = await import(
    new URL('../../features/landing/services/culqiCheckout.js?qr-template-change', import.meta.url)
  )
  const previousWindow = globalThis.window
  const previousDocument = globalThis.document
  const appendedScripts = []
  const fakeWindow = {}
  let currentTemplateId = 21
  let openCount = 0
  globalThis.window = fakeWindow
  globalThis.document = {
    createElement: () => ({}),
    head: { append: (script) => appendedScripts.push(script) },
  }

  class CulqiCheckoutMock {
    open() {
      openCount++
    }
  }

  try {
    const checkoutPromise = openDelayedOrderCheckout({
      publicKey: 'pk_test_abc123',
      orderId: 'ord_test_order123',
      price: { amount_minor: 1000, currency: 'PEN' },
      isContextCurrent: () => currentTemplateId === 21,
    })
    assert.equal(appendedScripts.length, 1)

    currentTemplateId = 22
    fakeWindow.CulqiCheckout = CulqiCheckoutMock
    appendedScripts[0].onload()

    assert.equal(await checkoutPromise, null)
    assert.equal(openCount, 0)
  } finally {
    globalThis.window = previousWindow
    globalThis.document = previousDocument
  }
})

test('pricing view exposes a card action only from backend payment methods and never trusts a return URL', async () => {
  const view = await readFile(
    new URL('../../features/landing/views/PlanPricingView.vue', import.meta.url),
    'utf8',
  )
  assert.match(view, /isCardCheckoutAvailable\(price\)/)
  assert.match(view, /checkoutServiceStart\(/)
  assert.match(view, /checkoutServiceAttempt\(/)
  assert.match(view, /allowedCheckoutReturnPath\(/)
  assert.match(view, /purchaseLabel\(plan\)/)
  assert.match(view, /t\('Get \{plan\}'/)
  assert.doesNotMatch(view, /paymentMethods:\s*\{[^}]*yape:\s*true/s)
  assert.doesNotMatch(view, /retryToken/)
  assert.match(view, /consumeCheckoutConfirmation\(/)
})

test('keeps idempotency in memory during tokenization and persists it only before the Laravel request', async () => {
  const view = await readFile(
    new URL('../../features/landing/views/PlanPricingView.vue', import.meta.url),
    'utf8',
  )
  const startPayment = view.slice(
    view.indexOf('async function startPayment('),
    view.indexOf('\nasync function openCardForm'),
  )
  const sendToken = view.slice(
    view.indexOf('async function sendToken('),
    view.indexOf('\nasync function startPayment'),
  )
  const discardUnsent = view.slice(
    view.indexOf('function discardUnsentCheckoutState('),
    view.indexOf('\nfunction startNewPayment'),
  )

  assert.doesNotMatch(startPayment, /saveCheckoutAttempt\(/)
  assert.ok(sendToken.indexOf('saveCheckoutAttempt(') >= 0)
  assert.ok(sendToken.indexOf('saveCheckoutAttempt(') < sendToken.indexOf('checkoutServiceStart('))
  assert.match(discardUnsent, /if \(checkoutRequestMayHaveReachedLaravel\) return/)
  assert.match(discardUnsent, /activeIdempotencyKey = null/)

  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  let generated = 0
  const createKey = () => `key-${++generated}`
  const plusKey = resolveCheckoutIdempotencyKey({ priceId: 18, createKey })
  assert.equal(readCheckoutAttempt(7, storage), null)

  // Closing PLUS before token submission discards its in-memory key; PRO starts fresh.
  const proKey = resolveCheckoutIdempotencyKey({ priceId: 19, activeKey: null, createKey })
  assert.notEqual(proKey, plusKey)

  // The component persists the safe key before POST; a timeout then reuses that record.
  saveCheckoutAttempt(
    7,
    {
      price_id: 19,
      idempotency_key: proKey,
      attempt_uuid: null,
      source_id: 'never-store-this',
    },
    storage,
  )
  const sentAttempt = readCheckoutAttempt(7, storage)
  assert.equal(
    resolveCheckoutIdempotencyKey({ priceId: 19, savedAttempt: sentAttempt, createKey }),
    proKey,
  )
  assert.equal(JSON.stringify([...values.values()]).includes('never-store-this'), false)
})

test('recovers a saved UUID without requiring its price in the current offer and never submits a different price with its key', async () => {
  const view = await readFile(
    new URL('../../features/landing/views/PlanPricingView.vue', import.meta.url),
    'utf8',
  )
  const checkAttempt = view.slice(
    view.indexOf('async function checkAttempt('),
    view.indexOf('\nasync function checkAttemptByIdempotencyKey'),
  )
  const startPayment = view.slice(
    view.indexOf('async function startPayment('),
    view.indexOf('\nasync function openCardForm'),
  )
  const sendToken = view.slice(
    view.indexOf('async function sendToken('),
    view.indexOf('\nasync function startPayment'),
  )
  const initialize = view.slice(
    view.indexOf('async function initializePricingPage('),
    view.indexOf('\nwatch(locale'),
  )

  assert.match(checkAttempt, /if \(!uuid \|\| checkoutBusy\.value\) return/)
  assert.doesNotMatch(checkAttempt, /!plan/)
  assert.match(startPayment, /if \(existing\) \{/)
  assert.match(startPayment, /checkoutPurchaseForAttempt\(allPrices\(\), existing\)/)
  assert.doesNotMatch(startPayment, /matching \|\| \{ plan, price \}/)
  assert.match(initialize, /if \(savedAttempt\.attempt_uuid\) await checkAttempt\(\)/)
  assert.match(initialize, /else await checkAttemptByIdempotencyKey\(\)/)
  assert.match(initialize, /checkoutPurchaseForAttempt\(allPrices\(\), savedAttempt\)/)
  assert.match(initialize, /route\.query\.resume === '1' &&\s*\(?await resumeAfterLogin\(\)\)?/)
  assert.match(sendToken, /lockedPriceId.*purchase\.price\.id/s)
  assert.match(sendToken, /lockedKey.*activeIdempotencyKey/s)
})

test('template and editor entry points return to their original internal screens after confirmation', async () => {
  const detail = await readFile(
    new URL('../../features/landing/components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  const editor = await readFile(
    new URL('../../features/editor/views/ProjectEditor.vue', import.meta.url),
    'utf8',
  )
  const guestEditor = await readFile(
    new URL('../../features/editor/views/GuestProjectEditor.vue', import.meta.url),
    'utf8',
  )
  const catalog = await readFile(
    new URL('../../features/landing/views/CatalogView.vue', import.meta.url),
    'utf8',
  )

  assert.match(
    detail,
    /function signInForPurchase\(\) \{\s*router\.push\(\{ path: '\/login', query: \{ redirect: returnPath\.value \} \}\)/,
  )
  assert.match(
    detail,
    /const returnPath = computed\(\(\) => `\/catalog\?template=\$\{encodeURIComponent\(props\.template\.slug\)\}`\)/,
  )
  assert.match(editor, /pricingPath\(`\/editor\/projects\/\$\{route\.params\.id\}`\)/)
  assert.match(guestEditor, /pricingPath\(`\/guest\/projects\/\$\{route\.params\.id\}`\)/)
  assert.match(catalog, /route\.query\.template/)
  assert.match(editor, /consumeCheckoutConfirmation\(route\.path\)/)
  assert.match(guestEditor, /consumeCheckoutConfirmation\(route\.path\)/)
})

test('pricing requires server-selected renewal actions and closes an absent key before releasing it', async () => {
  const view = await readFile(
    new URL('../../features/landing/views/PlanPricingView.vue', import.meta.url),
    'utf8',
  )
  const helpers = await readFile(new URL('./checkout.js', import.meta.url), 'utf8')
  const options = view.slice(
    view.indexOf('async function loadSubscriptionOptions('),
    view.indexOf('\nfunction formatPaidUntil'),
  )
  const action = view.slice(
    view.indexOf('function pricingAction('),
    view.indexOf('\nasync function load('),
  )
  const startPayment = view.slice(
    view.indexOf('async function startPayment('),
    view.indexOf('\nasync function openCardForm'),
  )
  const recovery = view.slice(
    view.indexOf('async function checkAttemptByIdempotencyKey('),
    view.indexOf('\nasync function sendToken'),
  )
  const template = view.slice(view.indexOf('<template>'), view.lastIndexOf('</template>'))

  assert.match(template, /isCardCheckoutAvailable\(price\) && pricingAction\(plan\)/)
  assert.match(template, /pricingActionLabel\(plan\)/)
  assert.match(template, /requires_deferred_change_consent/)
  assert.match(view, /checkoutServiceCreateSubscriptionQuote/)
  assert.match(view, /subscriptionQuoteAttemptPayload/)
  assert.doesNotMatch(template, /upgrade_platinum|renew_gold|Gold|Platinum/)
  assert.doesNotMatch(template, /v-if="isCardCheckoutAvailable\(price\)"/)
  assert.doesNotMatch(template, /selectedPurchase\.subscriptionLink|logical_subscription_id/)
  assert.doesNotMatch(
    view.slice(
      view.indexOf('async function openCardForm('),
      view.indexOf('\nasync function retrySameAttempt'),
    ),
    /subscriptionLink|logical_subscription_id/,
  )
  assert.match(action, /subscriptionOptionsState\.value !== 'ready'\) return null/)
  assert.match(startPayment, /await loadSubscriptionOptions\(\)/)
  assert.doesNotMatch(startPayment, /subscriptionLink|preselectedSubscriptionLink/)
  assert.ok(
    startPayment.indexOf('await loadSubscriptionOptions()') <
      startPayment.indexOf('checkoutActionForPlan('),
  )
  assert.match(options, /subscriptionOptionsState\.value = 'error'/)
  assert.match(helpers, /api\('\/api\/v1\/account\/checkout\/attempts\/close-key'/)
  assert.ok(
    recovery.indexOf('checkoutServiceAttemptByIdempotencyKey(') <
      recovery.indexOf('checkoutServiceCloseIdempotencyKey('),
  )
  assert.ok(
    recovery.indexOf('checkoutServiceCloseIdempotencyKey(') <
      recovery.indexOf('clearCheckoutAttempt(userId)'),
  )
  assert.match(recovery, /checkoutKeyClosureConfirmed\(closure\)/)
  assert.match(recovery, /if \(!clearCheckoutAttempt\(userId\)\)/)
  assert.match(recovery, /checkoutState\.value = 'not_found'/)
  assert.equal(typeof checkoutServiceCloseIdempotencyKey, 'function')
})
