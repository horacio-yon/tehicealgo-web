import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createRenderer, h, nextTick, reactive } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { i18n } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'

async function mountYapeCheckout(props) {
  const sourceUrl = new URL('./MercadoPagoYapeCheckout.vue', import.meta.url)
  const moduleUrl = new URL(`./.yape-${randomUUID()}.mjs`, import.meta.url)
  const source = (await readFile(sourceUrl, 'utf8'))
    .replace(
      "import Button from 'primevue/button'",
      "import { Button } from '../../../../tests/vue-component-stubs.js'",
    )
    .replace(
      "import Dialog from 'primevue/dialog'",
      "import { Dialog } from '../../../../tests/vue-component-stubs.js'",
    )
    .replace(
      "import Message from 'primevue/message'",
      "import { Message } from '../../../../tests/vue-component-stubs.js'",
    )
    .replace(
      "import PurchaseLegalNotice from './PurchaseLegalNotice.vue'",
      "import { PurchaseLegalNotice } from '../../../../tests/vue-component-stubs.js'",
    )
  const { descriptor } = parse(source)
  await writeFile(
    moduleUrl,
    compileScript(descriptor, { id: 'yape-behavior', inlineTemplate: true }).content,
  )
  try {
    const { default: Component } = await import(moduleUrl.href)
    const renderer = createRenderer({
      createElement: (type) => {
        const node = {
          type,
          props: {},
          children: [],
          text: '',
          addEventListener() {},
          removeEventListener() {},
        }
        if (type === 'select') {
          Object.defineProperty(node, 'options', {
            get() {
              return this.children.filter((child) => child.type === 'option')
            },
          })
        }
        return node
      },
      createText: (text) => ({ type: '#text', text, children: [] }),
      createComment: (text) => ({ type: '#comment', text, children: [] }),
      setText: (node, text) => {
        node.text = text
      },
      setElementText: (node, text) => {
        node.text = text
        node.children = []
      },
      patchProp: (node, key, _prev, value) => {
        node.props[key] = value
        if (key === 'value') node.value = value
      },
      insert: (node, parent, anchor) => {
        node.parent = parent
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
      },
      remove: (node) => {
        const i = node.parent?.children.indexOf(node) ?? -1
        if (i >= 0) node.parent.children.splice(i, 1)
        node.parent = null
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    })
    const root = { children: [] }
    const state = reactive(props)
    const pinia = createPinia()
    const auth = useAuthStore(pinia)
    auth.user = { id: 1 }
    const app = renderer.createApp({ render: () => h(Component, state) })
    app.use(pinia)
    app.use(i18n)
    app.use(
      createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
      }),
    )
    app.mount(root)
    return {
      nodes() {
        const nodes = []
        const visit = (node) => {
          nodes.push(node)
          for (const child of node.children || []) visit(child)
        }
        visit(root)
        return nodes
      },
      async close() {
        app.unmount()
        await unlink(moduleUrl)
      },
    }
  } catch (error) {
    await unlink(moduleUrl)
    throw error
  }
}

test('Yape checkout renders only when backend offers Mercado Pago Yape and submits tokenized OTP without persisting secrets', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    window: globalThis.window,
    sessionStorage: globalThis.sessionStorage,
  }
  const storageValues = new Map()
  const postedBodies = []
  let mounted = null

  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.window = {
    MercadoPago: class FakeMercadoPago {
      yape() {
        return {
          async create() {
            return { id: 'yape_tok_test_12345678' }
          },
        }
      }
    },
  }
  globalThis.sessionStorage = {
    getItem: (key) => storageValues.get(key) || null,
    setItem: (key, value) => storageValues.set(key, value),
    removeItem: (key) => storageValues.delete(key),
  }
  globalThis.fetch = async (url, options = {}) => {
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/checkout/attempts' && options.method === 'POST') {
      postedBodies.push(JSON.parse(options.body))
      return new Response(
        JSON.stringify({
          uuid: '00000000-0000-4000-8000-000000000010',
          price_id: 5,
          idempotency_key: postedBodies[0].idempotency_key,
          provider: 'mercadopago',
          payment_method: 'yape',
          status: 'succeeded',
          terminal_confirmed: true,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    const withoutYape = await mountYapeCheckout({
      product: 'pass',
      publicKey: 'TEST-public-yape-key',
      price: {
        id: 5,
        currency: 'PEN',
        amount_minor: 2500,
        offer_version: 'd'.repeat(64),
        checkout_methods: [{ key: 'card', provider: 'mercadopago' }],
      },
    })
    assert.equal(
      withoutYape.nodes().some((node) => node.type === 'button'),
      false,
    )
    await withoutYape.close()

    mounted = await mountYapeCheckout({
      product: 'pass',
      publicKey: 'TEST-public-yape-key',
      price: {
        id: 5,
        currency: 'PEN',
        amount_minor: 2500,
        offer_version: 'd'.repeat(64),
        checkout_methods: [
          { key: 'card', provider: 'mercadopago' },
          { key: 'yape', provider: 'mercadopago' },
        ],
      },
    })

    const openButton = mounted.nodes().find((node) => node.type === 'button')
    assert.ok(openButton)
    openButton.props.onClick({})
    await nextTick()

    const phoneInput = mounted.nodes().find((node) => node.props?.id === 'yape-phone')
    const otpInput = mounted.nodes().find((node) => node.props?.id === 'yape-otp')
    const form = mounted.nodes().find((node) => node.type === 'form')
    assert.ok(phoneInput && otpInput && form)

    phoneInput.props.onInput({ target: { value: '111111111' } })
    otpInput.props.onInput({ target: { value: '123456' } })
    await form.props.onSubmit({ preventDefault() {} })
    await nextTick()

    assert.equal(postedBodies.length, 1)
    assert.equal(postedBodies[0].payment_method, 'yape')
    assert.equal(postedBodies[0].source_id, 'yape_tok_test_12345678')
    assert.equal(storageValues.size, 0, 'confirmed Yape attempt clears sessionStorage key')
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})

test('Yape renewal hides a unique subscription selector and preserves IDs when selected', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    window: globalThis.window,
    sessionStorage: globalThis.sessionStorage,
  }
  const previousLocale = i18n.global.locale.value
  const firstId = 'a8232e4c-9413-4870-8f23-f0df986d87cd'
  const secondId = '7b9fa193-6b4d-4a42-bb06-930fbd240cc5'
  const subscriptions = [
    { plan_key: 'plus', logical_subscription_id: firstId, paid_until: '2027-01-14T04:59:00.000Z' },
    { plan_key: 'plus', logical_subscription_id: secondId, paid_until: '2027-02-14T04:59:00.000Z' },
  ]
  const values = new Map()
  let mounted
  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.window = {
    MercadoPago: class FakeMercadoPago {
      yape() {
        return {
          async create() {
            return { id: 'yape_tok_test_12345678' }
          },
        }
      }
    },
  }
  globalThis.sessionStorage = {
    getItem: (key) => values.get(key) || null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  }
  const postedBodies = []
  globalThis.fetch = async (url, options = {}) => {
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/checkout/attempts' && options.method === 'POST') {
      const body = JSON.parse(options.body)
      postedBodies.push(body)
      return new Response(
        JSON.stringify({
          uuid: '00000000-0000-4000-8000-000000000081',
          price_id: 12,
          plan_key: 'plus',
          action: 'renew',
          idempotency_key: body.idempotency_key,
          provider: 'mercadopago',
          payment_method: 'yape',
          status: 'succeeded',
          terminal_confirmed: true,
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
    publicKey: 'TEST-public-yape-key',
    price: {
      id: 12,
      amount_minor: 2500,
      currency: 'PEN',
      offer_version: 'd'.repeat(64),
      checkout_methods: [{ key: 'yape', provider: 'mercadopago' }],
    },
  })

  try {
    i18n.global.locale.value = 'es'
    mounted = await mountYapeCheckout(props('purchase', []))
    await nextTick()
    let button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Obtener Plus')
    assert.equal(
      mounted.nodes().some((node) => node.type === 'select'),
      false,
    )
    button.props.onClick({})
    await nextTick()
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

    mounted = await mountYapeCheckout(props('renew', [subscriptions[0]]))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Renovar Plus')
    button.props.onClick({})
    await nextTick()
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
    let phone = mounted.nodes().find((node) => node.props?.id === 'yape-phone')
    let otp = mounted.nodes().find((node) => node.props?.id === 'yape-otp')
    let form = mounted.nodes().find((node) => node.type === 'form')
    phone.props.onInput({ target: { value: '987654321' } })
    otp.props.onInput({ target: { value: '123456' } })
    await form.props.onSubmit({ preventDefault() {} })
    await nextTick()
    assert.equal(postedBodies.at(-1).logical_subscription_id, firstId)
    assert.equal(postedBodies.at(-1).action, 'renew')
    await mounted.close()
    mounted = null

    mounted = await mountYapeCheckout(props('renew'))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props.disabled, false, 'the dialog must open before a renewal is selected')
    button.props.onClick({})
    await nextTick()
    const select = mounted.nodes().find((node) => node.type === 'select')
    assert.ok(select)
    assert.deepEqual(
      select.options.map((option) => option.props.value),
      [null, firstId, secondId],
    )
    assert.match(select.options[1].text, /Tu plan actual.*13 ene\.? 2027/)
    assert.match(select.options[2].text, /Tu plan actual.*13 feb\.? 2027/)
    const yapeSubmit = mounted
      .nodes()
      .find((node) => node.type === 'button' && node.props['data-label'] === 'Pagar con Yape')
    assert.equal(yapeSubmit.props.disabled, true, 'multiple renewals require a selection')

    i18n.global.locale.value = 'en'
    await mounted.close()
    mounted = null
    mounted = await mountYapeCheckout(props('renew', [subscriptions[0]]))
    await nextTick()
    button = mounted.nodes().find((node) => node.type === 'button')
    assert.equal(button.props['data-label'], 'Renew Plus')
    button.props.onClick({})
    await nextTick()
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

test('Yape checkout handles pending, rejected reset, and 409 offer conflict states cleanly', async () => {
  const originals = {
    fetch: globalThis.fetch,
    document: globalThis.document,
    window: globalThis.window,
    sessionStorage: globalThis.sessionStorage,
  }
  const storageValues = new Map()
  let attemptStatus = 'pending'
  let returnConflict = false
  let conflictCallbackCount = 0
  let mounted = null

  globalThis.document = { cookie: 'XSRF-TOKEN=test', documentElement: { lang: 'es' } }
  globalThis.window = {
    MercadoPago: class FakeMercadoPago {
      yape() {
        return {
          async create() {
            return { id: 'yape_tok_test_99999999' }
          },
        }
      }
    },
  }
  globalThis.sessionStorage = {
    getItem: (key) => storageValues.get(key) || null,
    setItem: (key, value) => storageValues.set(key, value),
    removeItem: (key) => storageValues.delete(key),
  }
  globalThis.fetch = async (url, options = {}) => {
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (url === '/api/v1/checkout/attempts' && options.method === 'POST') {
      if (returnConflict) {
        return new Response(JSON.stringify({ message: 'The selected plan offer has changed.' }), {
          status: 409,
          headers: { 'Content-Type': 'application/json' },
        })
      }
      return new Response(
        JSON.stringify({
          uuid: '00000000-0000-4000-8000-000000000011',
          price_id: 5,
          idempotency_key: JSON.parse(options.body).idempotency_key,
          provider: 'mercadopago',
          payment_method: 'yape',
          status: attemptStatus,
          terminal_confirmed: attemptStatus === 'failed',
        }),
        {
          status: attemptStatus === 'failed' ? 200 : 202,
          headers: { 'Content-Type': 'application/json' },
        },
      )
    }
    if (url === '/api/v1/checkout/attempts/00000000-0000-4000-8000-000000000011') {
      return new Response(
        JSON.stringify({
          uuid: '00000000-0000-4000-8000-000000000011',
          price_id: 5,
          idempotency_key: 'pending-key',
          provider: 'mercadopago',
          payment_method: 'yape',
          status: 'succeeded',
          terminal_confirmed: true,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      )
    }
    throw new Error(`Unexpected request ${url}`)
  }

  try {
    mounted = await mountYapeCheckout({
      product: 'pass',
      publicKey: 'TEST-public-yape-key',
      onOfferConflict: async () => {
        conflictCallbackCount++
      },
      price: {
        id: 5,
        currency: 'PEN',
        amount_minor: 2500,
        offer_version: 'e'.repeat(64),
        checkout_methods: [{ key: 'yape', provider: 'mercadopago' }],
      },
    })

    // 1) 409 Conflict triggers onOfferConflict and clears unsent storage key
    returnConflict = true
    mounted
      .nodes()
      .find((node) => node.type === 'button')
      .props.onClick({})
    await nextTick()
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-phone')
      .props.onInput({ target: { value: '111111111' } })
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-otp')
      .props.onInput({ target: { value: '123456' } })
    await mounted
      .nodes()
      .find((node) => node.type === 'form')
      .props.onSubmit({ preventDefault() {} })
    await nextTick()
    assert.equal(conflictCallbackCount, 1)
    assert.equal(storageValues.size, 0)

    // 2) Rejected allows reset ("Start a new payment")
    returnConflict = false
    attemptStatus = 'failed'
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-phone')
      .props.onInput({ target: { value: '111111113' } })
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-otp')
      .props.onInput({ target: { value: '123456' } })
    await mounted
      .nodes()
      .find((node) => node.type === 'form')
      .props.onSubmit({ preventDefault() {} })
    await nextTick()
    const resetButton = mounted
      .nodes()
      .find((node) => node.type === 'button' && node.props?.['data-icon'] === 'pi pi-refresh')
    assert.ok(resetButton)
    resetButton.props.onClick({})
    await nextTick()

    // 3) Pending polls / checks to succeeded
    attemptStatus = 'pending'
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-phone')
      .props.onInput({ target: { value: '111111111' } })
    mounted
      .nodes()
      .find((node) => node.props?.id === 'yape-otp')
      .props.onInput({ target: { value: '123456' } })
    await mounted
      .nodes()
      .find((node) => node.type === 'form')
      .props.onSubmit({ preventDefault() {} })
    await nextTick()
    const checkButton = mounted
      .nodes()
      .find(
        (node) =>
          node.type === 'button' &&
          ['Check payment status', 'Consultar estado del pago'].includes(
            node.props?.['data-label'],
          ),
      )
    assert.ok(checkButton)
    checkButton.props.onClick({})
    for (let turn = 0; turn < 30 && storageValues.size > 0; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await nextTick()
    assert.equal(storageValues.size, 0)
  } finally {
    await mounted?.close()
    Object.assign(globalThis, originals)
  }
})
