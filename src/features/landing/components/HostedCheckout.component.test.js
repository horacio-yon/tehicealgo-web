import test from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
import { i18n } from '@/core/i18n.js'
import { hostedStorageKey } from '@/shared/services/hostedCheckout.js'
import { mountCheckout } from '../../../../tests/componentHarness.js'

const paypalQuote = (id) => ({
  template_price_id: id,
  amount_minor: 1900,
  currency: 'USD',
  rights: { customize: true, publish: true, download: false },
  offer_version: 'a'.repeat(64),
  payment_methods: [{ key: 'paypal', provider: 'paypal' }],
})
const confirmQuote = async (offer) => offer

test('a captured hosted payment awaiting access review stays recoverable and locked', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const previousLocale = i18n.global.locale.value
  const uuid = '00000000-0000-4000-8000-000000000018'
  const key = 'hosted-review-idempotency-key'
  const storageKey = hostedStorageKey(
    1,
    'pass',
    null,
    'plus',
    18,
    'purchase',
    'mercadopago',
    'template',
    null,
    'card',
  )
  const values = new Map([
    [
      storageKey,
      JSON.stringify({
        priceId: 18,
        planKey: 'plus',
        method: 'card',
        key,
        uuid,
        action: 'purchase',
        option: { key: 'card', provider: 'mercadopago' },
      }),
    ],
  ])
  const lockStates = []
  let mounted

  i18n.global.locale.value = 'en'
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'en' } }
  globalThis.sessionStorage = {
    getItem: (name) => values.get(name) || null,
    setItem: (name, value) => values.set(name, value),
    removeItem: (name) => values.delete(name),
    key: (index) => [...values.keys()][index] || null,
    get length() {
      return values.size
    },
  }
  globalThis.fetch = async (url) => {
    if (url === '/api/v1/account/checkout/attempts/' + uuid) {
      return new Response(
        JSON.stringify({
          uuid,
          price_id: 18,
          plan_key: 'plus',
          action: 'purchase',
          provider: 'mercadopago',
          payment_method: 'card',
          status: 'succeeded',
          application_status: 'review_required',
          terminal_confirmed: true,
          requires_reconciliation: false,
          manual_review_required: true,
          idempotency_key: key,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    mounted = await mountCheckout({
      product: 'pass',
      planKey: 'plus',
      planName: 'Plus',
      planPriceIds: [18],
      action: 'purchase',
      provider: 'mercadopago',
      price: {
        id: 18,
        currency: 'PEN',
        amount_minor: 2000,
        offer_version: 'a'.repeat(64),
        checkout_methods: [{ key: 'card', provider: 'mercadopago' }],
      },
      onLockChange: (locked) => lockStates.push(locked),
    })
    for (
      let turn = 0;
      turn < 30 &&
      !mounted
        .nodes()
        .some((node) =>
          String(node.text || '').includes('Your payment was received and confirmed.'),
        );
      turn++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await nextTick()

    const text = mounted
      .nodes()
      .map((node) => node.text || '')
      .join(' ')
    assert.match(text, /Your payment was received and confirmed\. Access is under review\./)
    assert.doesNotMatch(text, /Your payment is confirmed and your access period is active\./)
    assert.equal(JSON.parse(values.get(storageKey))?.uuid, uuid)
    assert.equal(lockStates.at(-1), true)
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
    i18n.global.locale.value = previousLocale
  }
})

for (const change of ['user', 'template']) {
  test(`a delayed hosted checkout response cannot populate a different ${change} context`, async () => {
    const originals = {
      fetch: globalThis.fetch,
      document: globalThis.document,
      sessionStorage: globalThis.sessionStorage,
    }
    const values = new Map()
    let release
    let mounted
    globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
    globalThis.sessionStorage = {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
    }
    globalThis.fetch = async (url) => {
      if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
      if (url === '/api/v1/account/templates/7/checkout/attempts')
        return new Promise((resolve) => {
          release = resolve
        })
      throw new Error(`Unexpected request ${url}`)
    }
    try {
      mounted = await mountCheckout({
        product: 'template',
        templateId: 7,
        price: paypalQuote(10),
        beforeStart: confirmQuote,
      })
      const button = mounted.nodes().find((node) => node.type === 'button')
      assert.ok(button)
      button.props.onClick({})
      for (let turn = 0; turn < 30 && !release; turn++)
        await new Promise((resolve) => setTimeout(resolve, 0))
      assert.equal(typeof release, 'function', 'the checkout reached Laravel once')
      if (change === 'user') mounted.auth.user = { id: 2 }
      else mounted.props.templateId = 8
      await nextTick()
      release(
        new Response(
          JSON.stringify({
            uuid: '00000000-0000-4000-8000-000000000001',
            provider: 'paypal',
            approval_url: 'https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1',
            status: 'pending',
          }),
          { headers: { 'Content-Type': 'application/json' } },
        ),
      )
      await new Promise((resolve) => setTimeout(resolve, 0))
      await nextTick()
      assert.equal(
        mounted.nodes().some((node) => node.type === 'a'),
        false,
      )
      assert.equal(
        [...values.values()].some((value) =>
          value.includes('00000000-0000-4000-8000-000000000001'),
        ),
        false,
      )
      assert.equal(values.size, 1, 'only the original recovery key was saved')
    } finally {
      await mounted?.close()
      Object.assign(globalThis, originals)
    }
  })
}

test('reload recovers the saved pending UUID for the matching active offer', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000001'
  const record = {
    priceId: 9,
    method: 'paypal',
    key: 'original-key',
    uuid,
    option: { key: 'paypal', provider: 'paypal' },
  }
  let gets = 0
  let mounted
  const previousLocale = i18n.global.locale.value
  i18n.global.locale.value = 'es'
  globalThis.document = { documentElement: { lang: 'es' } }
  globalThis.sessionStorage = { getItem: () => JSON.stringify(record), setItem() {} }
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(options.method, 'GET')
    assert.equal(url, `/api/v1/account/template-checkout/attempts/${uuid}`)
    gets++
    return new Response(
      JSON.stringify({
        uuid,
        template_price_id: 9,
        template_id: 7,
        status: 'pending',
        amount_minor: 1000,
        currency: 'USD',
        provider: 'paypal',
        payment_method: 'paypal',
        selected_addon_product_ids: [],
        approval_url: 'https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1',
      }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: paypalQuote(9),
    })
    for (let turn = 0; turn < 30 && !mounted.nodes().some((n) => n.type === 'a'); turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(gets, 1)
    assert.ok(mounted.nodes().some((n) => n.type === 'a' && n.props.href.includes('TESTORDER1')))
    const status = mounted
      .nodes()
      .find((node) => node.type === 'p' && node.props.class === 'hosted-checkout__next-step')
    assert.ok(status, 'the recovered attempt shows its prepared status')
    assert.ok(
      status.children.some(
        (node) => node.type === 'i' && node.props.class === 'pi pi-check-circle',
      ),
      'the prepared status includes its confirmation icon',
    )
    assert.equal(
      status.children
        .map((node) => node.text || '')
        .join('')
        .trim(),
      'Tu pago est\u00e1 preparado',
    )
    assert.equal(
      status.children.some((node) => node.type === 'strong'),
      false,
      'the prepared status does not repeat a payment amount',
    )
  } finally {
    await mounted?.close()
    i18n.global.locale.value = previousLocale
    Object.assign(globalThis, originals)
  }
})

test('hosted renewal uses the account timeline without a selector or period ID', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const previousLocale = i18n.global.locale.value
  const subscriptions = [
    { plan_key: 'plus', paid_until: '2027-01-14T04:59:00.000Z' },
    { plan_key: 'plus', paid_until: '2027-02-14T04:59:00.000Z' },
  ]
  const values = new Map()
  const postedBodies = []
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  globalThis.fetch = async (url, options = {}) => {
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/account/checkout/attempts' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      postedBodies.push(body)
      return new Response(
        JSON.stringify({
          uuid: '00000000-0000-4000-8000-000000000071',
          price_id: 12,
          plan_key: 'plus',
          action: 'renew',
          payment_method: 'paypal',
          provider: 'paypal',
          status: 'pending',
          amount_minor: 2500,
          currency: 'PEN',
          idempotency_key: body.idempotency_key,
          approval_url: 'https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }
  const props = (action, matchingSubscriptions = subscriptions) => ({
    product: 'pass',
    planKey: 'plus',
    planName: 'Plus',
    action,
    subscriptions: matchingSubscriptions,
    price: {
      id: 12,
      amount_minor: 2500,
      currency: 'PEN',
      checkout_methods: [{ key: 'paypal', provider: 'paypal' }],
    },
  })

  try {
    i18n.global.locale.value = 'es'
    mounted = await mountCheckout(props('purchase', []))
    await nextTick()
    let button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Obtener Plus')
    assert.equal(
      mounted.nodes().some((node) => node.type === 'select'),
      false,
    )
    assert.equal(
      mounted.nodes().some((node) => node.props?.class === 'renewal-current-plan'),
      false,
    )
    await mounted.close()
    mounted = null

    mounted = await mountCheckout(props('renew', [subscriptions[0]]))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Renovar Plus')
    assert.equal(
      mounted.nodes().some((node) => node.type === 'select'),
      false,
    )
    let summary = mounted.nodes().find((node) => node.props?.class === 'renewal-current-plan')
    assert.ok(summary)
    assert.match(
      summary.children.map((node) => node.text || '').join(''),
      /Tu plan actual.*13 ene\.? 2027/,
    )
    await button.props.onClick({})
    await nextTick()
    assert.equal(postedBodies.at(-1).logical_subscription_id, undefined)
    assert.equal(postedBodies.at(-1).action, 'renew')
    await mounted.close()
    mounted = null
    values.clear()

    mounted = await mountCheckout(props('renew'))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Renovar Plus')
    assert.equal(button.props.disabled, false)
    assert.equal(
      mounted.nodes().some((node) => node.type === 'select'),
      false,
    )
    summary = mounted.nodes().find((node) => node.props?.class === 'renewal-current-plan')
    assert.match(
      summary.children.map((node) => node.text || '').join(''),
      /Tu plan actual.*13 feb\. 2027/,
    )
    await button.props.onClick({})
    await nextTick()
    assert.equal(postedBodies.at(-1).logical_subscription_id, undefined)
    assert.equal(postedBodies.at(-1).action, 'renew')
    await mounted.close()
    mounted = null
    values.clear()

    i18n.global.locale.value = 'en'
    mounted = await mountCheckout(props('renew', [subscriptions[0]]))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Renew Plus')
    summary = mounted.nodes().find((node) => node.props?.class === 'renewal-current-plan')
    assert.match(
      summary.children.map((node) => node.text || '').join(''),
      /Your current plan.*Jan 13, 2027/,
    )
  } finally {
    await mounted?.close()
    i18n.global.locale.value = previousLocale
    Object.assign(globalThis, originals)
  }
})

test('a scheduled fallback plan change is saved and recovered after reload for hosted card checkout', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000093'
  const quoteId = '00000000-0000-4000-8000-000000000092'
  const postedBodies = []
  const requests = []
  const values = new Map()
  const storage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
    key: (index) => [...values.keys()][index] || null,
    get length() {
      return values.size
    },
  }
  let mounted = null
  const quote = async () => ({
    subscription_quote: {
      quote_id: quoteId,
      operation: 'plan_change',
      effective_starts_at: '2099-12-20T05:00:00.000Z',
    },
    consent_to_deferred_change: true,
  })
  const props = {
    product: 'pass',
    planKey: 'plus',
    planName: 'Plus',
    planPriceIds: [12],
    action: 'immediate_upgrade',
    provider: 'mercadopago',
    beforeStart: quote,
    price: {
      id: 12,
      amount_minor: 3400,
      currency: 'PEN',
      offer_version: 'd'.repeat(64),
      checkout_methods: [{ key: 'card', provider: 'mercadopago' }],
    },
  }
  const attempt = (key) => ({
    uuid,
    price_id: 12,
    plan_key: 'plus',
    action: 'plan_change',
    subscription_quote: {
      quote_id: quoteId,
      operation: 'plan_change',
      effective_starts_at: '2099-12-20T05:00:00.000Z',
    },
    idempotency_key: key,
    provider: 'mercadopago',
    payment_method: 'card',
    status: 'pending',
    terminal_confirmed: false,
  })

  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = storage
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/account/checkout/attempts' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      postedBodies.push(body)
      return new Response(JSON.stringify(attempt(body.idempotency_key)), {
        status: 201,
        headers: { 'Content-Type': 'application/json' },
      })
    }
    if (url === `/api/v1/account/checkout/attempts/${uuid}`)
      return new Response(JSON.stringify(attempt(JSON.parse(values.get(effectiveKey)).key)), {
        headers: { 'Content-Type': 'application/json' },
      })
    throw new Error(`Unexpected request ${url}`)
  }

  const effectiveKey = hostedStorageKey(
    1,
    'pass',
    null,
    'plus',
    12,
    'plan_change',
    'mercadopago',
    'template',
    null,
    'card',
  )

  try {
    mounted = await mountCheckout(props)
    await mounted
      .nodes()
      .find((node) => node.type === 'button')
      .props.onClick({})
    for (let turn = 0; turn < 30 && postedBodies.length === 0; turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(postedBodies.length, 1)
    assert.equal(postedBodies[0].quote_id, quoteId)
    const saved = JSON.parse(values.get(effectiveKey))
    assert.equal(saved.action, 'plan_change')
    assert.equal(saved.quoteId, quoteId)
    await mounted.close()
    mounted = null

    mounted = await mountCheckout(props)
    for (let turn = 0; turn < 30 && !requests.some((request) => request.url.endsWith(uuid)); turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()
    assert.equal(
      requests.filter((request) => request.url === `/api/v1/account/checkout/attempts/${uuid}`)
        .length,
      1,
      'the saved effective action recovers its existing attempt after reload',
    )
    assert.equal(postedBodies.length, 1, 'reload does not create a second payment attempt')
    assert.equal(
      mounted
        .nodes()
        .map((node) => node.text || '')
        .join(' ')
        .includes('pricing.paymentRecoveryMismatch'),
      false,
      'the recovered plan_change attempt is not rejected as an action mismatch',
    )
    assert.equal(JSON.parse(values.get(effectiveKey)).action, 'plan_change')
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('status check stays GET-only and a safe hosted checkout retry reuses the saved UUID and key', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000001'
  const record = {
    priceId: 9,
    method: 'paypal',
    key: 'same-idempotency-key',
    uuid,
    action: 'purchase',
    option: { key: 'paypal', provider: 'paypal' },
  }
  const values = new Map([['manage-template.hosted.1.template.7', JSON.stringify(record)]])
  const requests = []
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}`)
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          status: 'failed',
          amount_minor: 1000,
          currency: 'USD',
          provider: 'paypal',
          payment_method: 'paypal',
          selected_addon_product_ids: [],
          preference_retry_available: true,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    if (url === '/api/v1/account/templates/7/checkout/attempts') {
      assert.equal(options.method, 'POST')
      assert.deepEqual(JSON.parse(options.body), {
        template_price_id: 9,
        idempotency_key: 'same-idempotency-key',
        payment_method: 'paypal',
      })
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          status: 'pending',
          amount_minor: 1000,
          currency: 'USD',
          provider: 'paypal',
          payment_method: 'paypal',
          selected_addon_product_ids: [],
          preference_retry_available: false,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: paypalQuote(9),
    })
    for (
      let turn = 0;
      turn < 30 &&
      !mounted.nodes().some((n) => /Retry|Reintentar/.test(n.props?.['data-label'] || ''));
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    const retry = mounted
      .nodes()
      .find((n) => n.type === 'button' && /Retry|Reintentar/.test(n.props['data-label'] || ''))
    const check = mounted
      .nodes()
      .find((n) => n.type === 'button' && /Check|Consultar/.test(n.props['data-label'] || ''))
    assert.ok(retry, 'Laravel confirmed the order POST did not start')
    assert.ok(check)
    check.props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(
      requests.some(({ options }) => options.method === 'POST'),
      false,
    )
    retry.props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(requests.filter(({ options }) => options.method === 'POST').length, 1)
    assert.equal(values.get('manage-template.hosted.1.template.7').includes(uuid), true)
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('a fresh Mercado Pago add-on starts with pay and its active attempt shows one continuation', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000021'
  const selectedAddonProductIds = [42]
  const values = new Map()
  const requests = []
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (name) => values.get(name) || null,
    setItem: (name, value) => values.set(name, value),
    removeItem: (name) => values.delete(name),
    key: (index) => [...values.keys()][index] || null,
    get length() {
      return values.size
    },
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/account/templates/7/checkout/attempts') {
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          project_id: 3,
          purchase_kind: 'addon',
          selected_addon_product_ids: selectedAddonProductIds,
          status: 'pending',
          amount_minor: 350,
          currency: 'PEN',
          provider: 'mercadopago',
          environment: 'test',
          approval_url:
            'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',
          preference_retry_available: false,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}`) {
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          project_id: 3,
          purchase_kind: 'addon',
          selected_addon_product_ids: selectedAddonProductIds,
          status: 'pending',
          amount_minor: 350,
          currency: 'PEN',
          provider: 'mercadopago',
          environment: 'test',
          approval_url:
            'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',
          preference_retry_available: false,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      projectId: 3,
      purchaseKind: 'addon',
      provider: 'mercadopago',
      price: {
        template_price_id: 9,
        offer_version: 'a'.repeat(64),
        selected_addon_product_ids: selectedAddonProductIds,
        checkout_methods: [{ key: 'card', provider: 'mercadopago' }],
      },
    })
    const startButton = mounted
      .nodes()
      .find((node) =>
        /Pagar con Mercado Pago|Pay with Mercado Pago/.test(node.props?.['data-label'] || ''),
      )
    assert.ok(startButton, 'the initial checkout action is available before an attempt exists')
    startButton.props.onClick()
    for (
      let turn = 0;
      turn < 30 && !requests.some(({ options }) => options.method === 'POST');
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    let buttons = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')
    const continuationButtons = buttons.filter((node) =>
      /Continuar con Mercado Pago|Continue with Mercado Pago/.test(node.props['data-label'] || ''),
    )
    assert.equal(
      continuationButtons.length,
      1,
      'only the existing payment attempt should have a continuation button',
    )
    assert.equal(
      buttons.some((node) =>
        /Consultar estado del pago|Check payment status/.test(node.props['data-label'] || ''),
      ),
      true,
    )
    assert.equal(
      buttons.some((node) =>
        /Reintentar el mismo intento|Retry the same attempt/.test(node.props['data-label'] || ''),
      ),
      false,
    )

    const statusButton = buttons.find((node) =>
      /Consultar estado del pago|Check payment status/.test(node.props['data-label'] || ''),
    )
    statusButton.props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    buttons = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')

    assert.equal(
      buttons.filter((node) =>
        /Continuar con Mercado Pago|Continue with Mercado Pago/.test(
          node.props['data-label'] || '',
        ),
      ).length,
      1,
    )
    assert.equal(requests.filter(({ options }) => options.method === 'POST').length, 1)
    assert.equal(
      requests.filter(
        ({ url, options }) =>
          url === '/api/v1/account/templates/7/checkout/attempts' && options.method === 'POST',
      ).length,
      1,
      'checking the active attempt must not create another attempt',
    )
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('an active normal template purchase shows one Mercado Pago continuation and cannot start another attempt', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000022'
  const requests = []
  const values = new Map()
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (name) => values.get(name) || null,
    setItem: (name, value) => values.set(name, value),
    removeItem: (name) => values.delete(name),
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/account/templates/7/checkout/attempts') {
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          purchase_kind: 'template',
          status: 'pending',
          amount_minor: 1000,
          currency: 'PEN',
          provider: 'mercadopago',
          payment_method: 'card',
          selected_addon_product_ids: [],
          environment: 'test',
          approval_url:
            'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',
          preference_retry_available: false,
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}`) {
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          purchase_kind: 'template',
          status: 'pending',
          amount_minor: 1000,
          currency: 'PEN',
          provider: 'mercadopago',
          payment_method: 'card',
          selected_addon_product_ids: [],
          environment: 'test',
          approval_url:
            'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9',
          preference_retry_available: false,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      purchaseKind: 'template',
      provider: 'mercadopago',
      price: {
        template_price_id: 9,
        amount_minor: 1000,
        currency: 'PEN',
        offer_version: 'a'.repeat(64),
        payment_methods: [{ key: 'card', provider: 'mercadopago' }],
      },
      beforeStart: confirmQuote,
    })
    const startButton = mounted
      .nodes()
      .find((node) =>
        /Pagar con Mercado Pago|Pay with Mercado Pago/.test(node.props?.['data-label'] || ''),
      )
    assert.ok(startButton, 'a new template payment starts only from the pay action')
    startButton.props.onClick()
    for (
      let turn = 0;
      turn < 30 && !requests.some(({ options }) => options.method === 'POST');
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    let actions = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')
    assert.equal(
      actions.filter((node) =>
        /Continuar con el pago|Continue with the payment/.test(node.props['data-label'] || ''),
      ).length,
      1,
    )
    const pendingStatus = mounted
      .nodes()
      .find((node) => node.type === 'p' && node.props.class === 'hosted-checkout__next-step')
    assert.equal(
      pendingStatus?.children
        .map((node) => node.text || '')
        .join('')
        .trim(),
      'Pago pendiente',
      'the confirmed Mercado Pago attempt shows its pending state beside continuation',
    )
    const statusButton = actions.find((node) =>
      /Consultar estado del pago|Check payment status/.test(node.props['data-label'] || ''),
    )
    assert.ok(statusButton)
    assert.equal(
      actions.some((node) =>
        /Reintentar el mismo intento|Retry the same attempt/.test(node.props['data-label'] || ''),
      ),
      false,
    )

    statusButton.props.onClick()
    await new Promise((resolve) => setTimeout(resolve, 0))
    actions = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')
    assert.equal(
      actions.filter((node) =>
        /Continuar con el pago|Continue with the payment/.test(node.props['data-label'] || ''),
      ).length,
      1,
    )
    assert.equal(
      requests.filter(
        ({ url, options }) =>
          url === '/api/v1/account/templates/7/checkout/attempts' && options.method === 'POST',
      ).length,
      1,
    )
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('cancellation stays available without an approval URL and clears only the confirmed template attempt', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
    window: globalThis.window,
  }
  const uuid = '00000000-0000-4000-8000-000000000023'
  const storageKey = 'manage-template.hosted.1.template.7'
  const values = new Map([
    [
      storageKey,
      JSON.stringify({
        priceId: 9,
        method: 'card',
        key: 'template-order-cancel-key',
        uuid,
        action: 'purchase',
        purchaseKind: 'template',
        templateId: 7,
        option: { key: 'card', provider: 'mercadopago' },
        postMayHaveStarted: false,
      }),
    ],
  ])
  const requests = []
  let approved = false
  let confirmationCount = 0
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (name) => values.get(name) || null,
    setItem: (name, value) => values.set(name, value),
    removeItem: (name) => values.delete(name),
  }
  globalThis.window = {
    confirm: () => {
      confirmationCount++
      return approved
    },
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}`) {
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          purchase_kind: 'template',
          idempotency_key: 'template-order-cancel-key',
          payment_method: 'card',
          status: 'pending',
          amount_minor: 1000,
          currency: 'PEN',
          provider: 'mercadopago',
          environment: 'test',
          can_cancel: true,
          selected_addon_product_ids: [],
          approval_url: null,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}/cancel`) {
      assert.equal(options.method, 'POST')
      assert.equal(options.body, undefined)
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          purchase_kind: 'template',
          idempotency_key: 'template-order-cancel-key',
          status: 'cancelled',
          can_retry: true,
          terminal_confirmed: true,
          provider: 'mercadopago',
          payment_method: 'card',
          selected_addon_product_ids: [],
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      purchaseKind: 'template',
      provider: 'mercadopago',
      price: {
        template_price_id: 9,
        amount_minor: 1000,
        currency: 'PEN',
        offer_version: 'a'.repeat(64),
        payment_methods: [{ key: 'card', provider: 'mercadopago' }],
      },
      beforeStart: confirmQuote,
    })
    for (
      let turn = 0;
      turn < 30 &&
      !mounted
        .nodes()
        .some((node) =>
          /Cancelar intento de pago|Cancel payment attempt/.test(node.props?.['data-label'] || ''),
        );
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))

    let actions = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')
    const cancelButton = actions.find((node) =>
      /Cancelar intento de pago|Cancel payment attempt/.test(node.props?.['data-label'] || ''),
    )
    assert.ok(cancelButton)
    assert.equal(
      actions.some((node) =>
        /Continuar con el pago|Continue with the payment/.test(node.props?.['data-label'] || ''),
      ),
      true,
      'a backend-confirmed pending attempt stays reusable without an approval URL',
    )
    assert.ok(
      mounted.nodes().some((node) => String(node.text || '').includes('Pago pendiente')),
      'the backend-confirmed pending status is visible',
    )
    const continuation = actions.find((node) =>
      /Continuar con el pago|Continue with the payment/.test(node.props?.['data-label'] || ''),
    )
    continuation.props.onClick()
    for (
      let turn = 0;
      turn < 30 && requests.filter(({ url }) => url.endsWith(`/${uuid}`)).length < 2;
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(
      requests.filter(
        ({ url, options }) => url.includes(uuid) && (!options.method || options.method === 'GET'),
      ).length,
      2,
      'continuation recovers the same attempt with GET',
    )
    assert.equal(
      requests.some(({ options }) => options.method === 'POST'),
      false,
      'continuing a pending attempt does not create a new attempt',
    )
    await new Promise((resolve) => setTimeout(resolve, 5))
    await nextTick()

    mounted
      .nodes()
      .find((node) =>
        /Cancelar intento de pago|Cancel payment attempt/.test(node.props?.['data-label'] || ''),
      )
      .props.onClick()
    assert.equal(confirmationCount, 1)
    assert.equal(
      requests.some(({ url }) => url.endsWith(`/${uuid}/cancel`)),
      false,
      'declining confirmation must not send the cancellation request',
    )

    approved = true
    cancelButton.props.onClick()
    for (
      let turn = 0;
      turn < 30 && !requests.some(({ url }) => url.endsWith(`/${uuid}/cancel`));
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    await nextTick()

    actions = mounted.nodes().filter((node) => node.type === 'button' || node.type === 'a')
    assert.equal(confirmationCount, 2)
    assert.ok(
      actions.some((node) => node.props['data-label'] === 'Pagar con Mercado Pago'),
      'a confirmed cancellation returns to the new-payment action',
    )
    assert.equal(values.has(storageKey), false)
    assert.equal(
      actions.some((node) =>
        /Cancelar intento de pago|Cancel payment attempt/.test(node.props?.['data-label'] || ''),
      ),
      false,
      'the confirmed cancellation clears the old attempt from checkout state',
    )
    assert.equal(requests.filter(({ url }) => url.endsWith(`/${uuid}/cancel`)).length, 1)
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('reload after an uncertain POST only permits GET status recovery, never another order POST', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000002'
  const values = new Map([
    [
      'manage-template.hosted.1.template.7',
      JSON.stringify({
        priceId: 9,
        method: 'paypal',
        key: 'uncertain-idempotency-key',
        uuid,
        action: 'purchase',
        option: { key: 'paypal', provider: 'paypal' },
        postMayHaveStarted: true,
      }),
    ],
  ])
  const requests = []
  let mounted
  globalThis.document = { documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    assert.equal(options.method || 'GET', 'GET')
    assert.equal(url, `/api/v1/account/template-checkout/attempts/${uuid}`)
    return new Response(
      JSON.stringify({
        uuid,
        template_id: 7,
        template_price_id: 9,
        status: 'pending',
        amount_minor: 1000,
        currency: 'USD',
        provider: 'paypal',
        payment_method: 'paypal',
        selected_addon_product_ids: [],
        preference_retry_available: false,
      }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: paypalQuote(9),
    })
    for (let turn = 0; turn < 30 && !mounted.nodes().some((n) => n.type === 'button'); turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(requests.length, 1)
    assert.ok(
      mounted
        .nodes()
        .some((n) => n.type === 'button' && /Check|Consultar/.test(n.props['data-label'] || '')),
    )
    assert.equal(
      mounted
        .nodes()
        .some((n) => n.type === 'button' && /Retry|Reintentar/.test(n.props['data-label'] || '')),
      false,
    )
    assert.equal(
      requests.some(({ options }) => options.method === 'POST'),
      false,
    )
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('a lost order response is recovered by the original key and survives reload without reposting', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    sessionStorage: globalThis.sessionStorage,
  }
  const uuid = '00000000-0000-4000-8000-000000000003'
  const values = new Map()
  const requests = []
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
  }
  globalThis.fetch = async (url, options = {}) => {
    requests.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/account/templates/7/checkout/attempts')
      throw new TypeError('Connection lost after request send')
    if (url.startsWith('/api/v1/account/templates/7/checkout/attempts/by-idempotency-key?')) {
      assert.equal(options.method || 'GET', 'GET')
      return new Response(
        JSON.stringify({
          found: true,
          attempt: {
            uuid,
            template_id: 7,
            template_price_id: 9,
            idempotency_key: JSON.parse(
              requests.find(
                (request) => request.url === '/api/v1/account/templates/7/checkout/attempts',
              ).options.body,
            ).idempotency_key,
            status: 'pending',
            amount_minor: 1000,
            currency: 'USD',
            provider: 'paypal',
            payment_method: 'paypal',
            selected_addon_product_ids: [],
            preference_retry_available: false,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === `/api/v1/account/template-checkout/attempts/${uuid}`)
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          status: 'pending',
          amount_minor: 1000,
          currency: 'USD',
          provider: 'paypal',
          payment_method: 'paypal',
          selected_addon_product_ids: [],
          preference_retry_available: false,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    throw new Error(`Unexpected request ${url}`)
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: paypalQuote(9),
      beforeStart: confirmQuote,
    })
    const button = mounted.nodes().find((node) => node.type === 'button')
    assert.ok(button)
    button.props.onClick()
    for (
      let turn = 0;
      turn < 30 && !values.get('manage-template.hosted.1.template.7')?.includes(uuid);
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    const saved = JSON.parse(values.get('manage-template.hosted.1.template.7'))
    const postRequest = requests.find(
      ({ url }) => url === '/api/v1/account/templates/7/checkout/attempts',
    )
    const originalKey = JSON.parse(postRequest.options.body).idempotency_key
    assert.equal(saved.uuid, uuid)
    assert.equal(saved.key, originalKey)
    assert.equal(saved.postMayHaveStarted, false)
    assert.equal(
      requests.filter(({ url }) => url === '/api/v1/account/templates/7/checkout/attempts').length,
      1,
    )
    assert.equal(
      requests.filter(({ url }) => {
        if (!url.startsWith('/api/v1/account/templates/7/checkout/attempts/by-idempotency-key?'))
          return false
        return new URLSearchParams(url.split('?')[1]).get('idempotency_key') === originalKey
      }).length,
      1,
    )
    assert.equal(postRequest.options.method, 'POST')
    await mounted.close()
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: { template_price_id: 9, payment_methods: [] },
    })
    for (
      let turn = 0;
      turn < 30 &&
      !requests.some(({ url }) => url === `/api/v1/account/template-checkout/attempts/${uuid}`);
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(
      requests.filter(({ url }) => url === '/api/v1/account/templates/7/checkout/attempts').length,
      1,
    )
    assert.equal(
      requests.filter(
        ({ url, options }) => url.includes('/checkout/attempts') && options.method === 'POST',
      ).length,
      1,
    )
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})
