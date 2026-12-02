import test from 'node:test'
import assert from 'node:assert/strict'
import { nextTick } from 'vue'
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
      if (url === '/api/v1/templates/7/checkout/attempts')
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

test('reload recovers the saved pending UUID after the active catalog price changes', async () => {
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
  globalThis.document = { documentElement: { lang: 'es' } }
  globalThis.sessionStorage = { getItem: () => JSON.stringify(record), setItem() {} }
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(options.method, 'GET')
    assert.equal(url, `/api/v1/template-checkout/attempts/${uuid}`)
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
        approval_url: 'https://www.sandbox.paypal.com/checkoutnow?token=TESTORDER1',
      }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: { template_price_id: 10, amount_minor: 2000, currency: 'USD', payment_methods: [] },
    })
    for (let turn = 0; turn < 30 && !mounted.nodes().some((n) => n.type === 'a'); turn++)
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(gets, 1)
    assert.ok(mounted.nodes().some((n) => n.type === 'a' && n.props.href.includes('TESTORDER1')))
    assert.ok(mounted.nodes().some((n) => n.type === 'strong' && n.text.includes('10')))
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('status check stays GET-only and a safe preference retry reuses the saved UUID and key', async () => {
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
    if (url === `/api/v1/template-checkout/attempts/${uuid}`)
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          status: 'failed',
          amount_minor: 1000,
          currency: 'USD',
          provider: 'paypal',
          preference_retry_available: true,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    if (url === '/api/v1/templates/7/checkout/attempts') {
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
      price: { template_price_id: 10, payment_methods: [] },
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
    assert.ok(retry, 'Laravel confirmed the preference POST did not start')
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

test('reload after an uncertain POST only permits GET status recovery, never another preference POST', async () => {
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
    assert.equal(url, `/api/v1/template-checkout/attempts/${uuid}`)
    return new Response(
      JSON.stringify({
        uuid,
        template_id: 7,
        template_price_id: 9,
        status: 'pending',
        amount_minor: 1000,
        currency: 'USD',
        provider: 'paypal',
        preference_retry_available: false,
      }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  }
  try {
    mounted = await mountCheckout({
      product: 'template',
      templateId: 7,
      price: { template_price_id: 10, payment_methods: [] },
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

test('a lost preference response is recovered by the original key and survives reload without reposting', async () => {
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
    if (url === '/api/v1/templates/7/checkout/attempts')
      throw new TypeError('Connection lost after request send')
    if (url.startsWith('/api/v1/templates/7/checkout/attempts/by-idempotency-key?')) {
      assert.equal(options.method || 'GET', 'GET')
      return new Response(
        JSON.stringify({
          found: true,
          attempt: {
            uuid,
            template_id: 7,
            template_price_id: 9,
            idempotency_key: JSON.parse(
              requests.find((request) => request.url === '/api/v1/templates/7/checkout/attempts')
                .options.body,
            ).idempotency_key,
            status: 'pending',
            amount_minor: 1000,
            currency: 'USD',
            provider: 'paypal',
            preference_retry_available: false,
          },
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    if (url === `/api/v1/template-checkout/attempts/${uuid}`)
      return new Response(
        JSON.stringify({
          uuid,
          template_id: 7,
          template_price_id: 9,
          status: 'pending',
          amount_minor: 1000,
          currency: 'USD',
          provider: 'paypal',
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
    const postRequest = requests.find(({ url }) => url === '/api/v1/templates/7/checkout/attempts')
    const originalKey = JSON.parse(postRequest.options.body).idempotency_key
    assert.equal(saved.uuid, uuid)
    assert.equal(saved.key, originalKey)
    assert.equal(saved.postMayHaveStarted, false)
    assert.equal(
      requests.filter(({ url }) => url === '/api/v1/templates/7/checkout/attempts').length,
      1,
    )
    assert.equal(
      requests.filter(({ url }) => {
        if (!url.startsWith('/api/v1/templates/7/checkout/attempts/by-idempotency-key?'))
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
      !requests.some(({ url }) => url === `/api/v1/template-checkout/attempts/${uuid}`);
      turn++
    )
      await new Promise((resolve) => setTimeout(resolve, 0))
    assert.equal(
      requests.filter(({ url }) => url === '/api/v1/templates/7/checkout/attempts').length,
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
