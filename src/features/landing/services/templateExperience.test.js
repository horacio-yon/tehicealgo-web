import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createRenderer, nextTick } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { i18n } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import {
  templateExperienceRuleState,
  templateExperienceSections,
  templateExperienceState,
  templateExperienceValue,
} from './templateExperience.js'

test('template experience shows loading, error, empty and ready states distinctly', () => {
  assert.equal(templateExperienceState({ loading: true, error: '', plans: [] }), 'loading')
  assert.equal(
    templateExperienceState({ loading: false, error: 'unavailable', plans: [] }),
    'error',
  )
  assert.equal(templateExperienceState({ loading: false, error: '', plans: [] }), 'empty')
  assert.equal(
    templateExperienceState({ loading: false, error: '', plans: [{ key: 'data-plan' }] }),
    'ready',
  )
})

test('template experience rules use the backend compatibility state', () => {
  assert.equal(templateExperienceRuleState({ included: true }), 'included')
  assert.equal(templateExperienceRuleState({ included: false }), 'unavailable')
  assert.equal(templateExperienceRuleState({}), 'included')
  assert.equal(
    templateExperienceValue(
      { included: false, availability: 'excluded_by_plan' },
      'en',
      (key) => key,
    ),
    'Not included in this plan',
  )
  assert.equal(
    templateExperienceValue(
      { included: false, availability: 'unsupported_by_template' },
      'en',
      (key) => key,
    ),
    'Not supported by this template',
  )
})

test('technical limits and lifetime modes use customer-readable values', () => {
  const translate = (key) => key
  const value = (key, raw, type = 'number') =>
    templateExperienceValue(
      {
        key,
        value: raw,
        value_type: type,
        included: true,
      },
      'en',
      translate,
    )

  assert.equal(value('max_image_upload_kilobytes', 5120), '5 MiB per uploaded image')
  assert.equal(value('max_processed_image_bytes', 5 * 1024 * 1024), '5 MiB after processing')
  assert.equal(value('max_project_bytes', 50 * 1024 * 1024), '50 MiB per project')
  assert.equal(value('max_images', 20), '20 images')
  assert.equal(value('max_projects', 100), '100 projects')
  assert.equal(value('page_lifetime_value', 12), '12 hours')
  assert.equal(value('page_lifetime_mode', 'plan_period', 'enum'), 'While the plan is active')
  assert.equal(value('page_lifetime_mode', 'permanent', 'enum'), 'Permanent')
  assert.equal(value('link_duration_hours', 1, 'duration'), '1 hour')
  assert.equal(value('unknown_enum', 'internal_value', 'enum'), 'Not available for this experience')
})

test('template-native capabilities remain available without public plans', () => {
  const capabilities = [{ key: 'max_images', label: 'Image capacity', value: 12 }]
  const sections = templateExperienceSections({ template_features: capabilities, plans: [] }, '')

  assert.equal(sections.hasPublicPlans, false)
  assert.deepEqual(sections.templateFeatures, capabilities)
  assert.deepEqual(sections.planBenefits, [])
})

test('the includes section renders native capabilities independently of the plan selector', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )

  assert.match(
    component,
    /v-if="sections\.templateFeatures\.length" class="template-native-section"/,
  )
  assert.match(component, /v-for="feature in sections\.templateFeatures"/)
  assert.match(component, /v-for="rule in sections\.planBenefits"/)
  assert.match(component, /v-if="sections\.hasPublicPlans" class="plan-benefits-section"/)
  assert.match(component, /selectedPlan\.type === null/)
})

test('changing the selected plan changes plan benefits without changing template capabilities', () => {
  const capabilities = [{ key: 'interactive_feature', label: 'Interactive feature' }]
  const experience = {
    template_features: capabilities,
    plans: [
      { key: 'free', rules: [{ key: 'max_images', value: 12 }] },
      { key: 'paid', rules: [{ key: 'max_images', value: 20 }] },
    ],
  }
  const free = templateExperienceSections(experience, 'free')
  const paid = templateExperienceSections(experience, 'paid')

  assert.deepEqual(free.templateFeatures, paid.templateFeatures)
  assert.notDeepEqual(free.planBenefits, paid.planBenefits)
  assert.equal(free.planBenefits[0].value, 12)
  assert.equal(paid.planBenefits[0].value, 20)
})

test('template detail adapts to narrow screens and reduced-motion preferences', async () => {
  const styles = await readFile(
    new URL('../components/template-experience.css', import.meta.url),
    'utf8',
  )
  assert.match(styles, /@media \(max-width: 650px\)/)
  assert.match(styles, /\.experience-rule-grid\s*\{\s*grid-template-columns: 1fr;/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
})

test('template detail retry invokes load without the click event and can restore loaded content', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  const load = component.match(/async function load\([\s\S]*?\n}\n\nasync function createGift/)

  assert.match(
    component,
    /<Button :label="t\('Try again'\)" icon="pi pi-refresh" text @click="load\(\)" \/>/,
  )
  assert.doesNotMatch(component, /@click="load"/)
  assert.ok(load, 'the detail loader is present')
  assert.match(load[0], /error\.value = ''/)
  assert.match(load[0], /experience\.value = result\.data/)
  assert.match(load[0], /error\.value = failure\.message/)
  assert.match(load[0], /loading\.value = false/)
})

test('individual template checkout uses backend offers and restores an owned attempt after reload', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  assert.match(component, /catalogService\.purchaseOffers\(/)
  assert.match(component, /templateCheckoutMethodAvailable\(offer, method\)/)
  assert.match(component, /templateCheckoutPayload\(/)
  assert.match(component, /checkoutTemplateStart\(context\.templateId, payload\)/)
  assert.match(component, /checkoutTemplateAttempt\(uuid\)/)
  assert.match(component, /readTemplateCheckoutAttempt\(context\.userId, context\.templateId\)/)
  assert.match(component, /purchaseAttempt\?\.purchase_confirmed|purchase_confirmed === true/)
  assert.match(component, /\/dashboard\/purchases/)
  assert.match(component, /purchaseState === 'expired'/)
  assert.match(component, /onBeforeUnmount\(/)
  assert.doesNotMatch(component, /sessionStorage.*source_id|safeRecord.*source_id/s)
})

test('template attempt responses and saved state stay bound to the original user and template context', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )

  assert.match(component, /function captureContext\(\)/)
  assert.match(component, /function isCurrentContext\(context\)/)
  assert.match(component, /context\.userId === \(auth\.user\?\.id \?\? null\)/)
  assert.match(component, /context\.templateId === Number\(props\.template\.id\)/)
  assert.match(component, /attempt\?\.uuid !== uuid/)
  assert.match(component, /Number\(attempt\?\.template_id\) !== context\.templateId/)
  assert.match(component, /saveTemplateCheckoutAttempt\(context\.userId, context\.templateId/)
  assert.match(component, /invalidateContext\(\)/)
  assert.match(
    component,
    /\[auth\.user\?\.id \?\? null, props\.template\.id, props\.template\.slug\]/,
  )
})

test('a stale card offer requires confirmation again and a current QR offer opens once', async () => {
  const componentUrl = new URL('../components/TemplateExperienceDetail.vue', import.meta.url)
  const testModuleUrl = new URL(
    `../components/.TemplateExperienceDetail.${randomUUID()}.mjs`,
    import.meta.url,
  )
  const originalFetch = globalThis.fetch
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  let checkoutOpens = 0
  let checkoutStatusReads = 0
  let rejectAsAlreadyPurchased = false
  let cardOfferChanged = false
  const checkoutRequests = []
  let checkoutConfig
  let checkoutInstance
  let app

  try {
    globalThis.document = {
      cookie: 'XSRF-TOKEN=component-test',
      documentElement: { lang: 'es' },
    }
    const componentSource = (await readFile(componentUrl, 'utf8'))
      .replace(
        "import HostedCheckout from './HostedCheckout.vue'",
        'const HostedCheckout = { render: () => null }',
      )
      .replace(
        "import MercadoPagoYapeCheckout from './MercadoPagoYapeCheckout.vue'",
        'const MercadoPagoYapeCheckout = { render: () => null }',
      )
      .replace(
        "import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'",
        'const AlternateCurrencyButton = { render: () => null }',
      )
      .replace(
        "import PurchaseLegalNotice from './PurchaseLegalNotice.vue'",
        'const PurchaseLegalNotice = { render: () => null }',
      )
      .replace(
        "import PublicTemplateArtwork from './PublicTemplateArtwork.vue'",
        'const PublicTemplateArtwork = { render: () => null }',
      )
      .replace(
        /^import Button from 'primevue\/button'\r?\nimport Card from 'primevue\/card'\r?\nimport Message from 'primevue\/message'\r?\nimport Select from 'primevue\/select'\r?\nimport Tag from 'primevue\/tag'/m,
        "import { Button, Card, Message, Select, Tag } from '../../../../tests/vue-component-stubs.js'",
      )
      .replace("import.meta.env?.VITE_CULQI_PUBLIC_KEY || ''", "'pk_test_component_test'")
    assert.doesNotMatch(componentSource, /primevue\/(?:button|card|message|select|tag)/)
    assert.match(componentSource, /const culqiPublicKey = 'pk_test_component_test'/)
    const { descriptor, errors } = parse(componentSource, {
      filename: 'TemplateExperienceDetail.vue',
    })
    assert.deepEqual(errors, [])
    const compiled = compileScript(descriptor, {
      id: 'template-qr-first-click',
      inlineTemplate: true,
    })
    await writeFile(testModuleUrl, compiled.content)
    const { default: TemplateExperienceDetail } = await import(
      `${testModuleUrl.href}?test=${randomUUID()}`
    )

    globalThis.window = {
      dispatchEvent() {},
      CulqiCheckout: class {
        constructor(_publicKey, config) {
          checkoutConfig = config
          checkoutInstance = this
        }
        open() {
          checkoutOpens++
        }
        close() {}
      },
    }
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
      if (url.endsWith('/purchase-offers')) {
        assert.equal(options.cache, 'no-store')
        return Response.json({
          data: {
            purchase_offers: [
              {
                template_price_id: 9,
                offer_version: 'a'.repeat(64),
                amount_minor: 1000,
                currency: 'PEN',
                rights: { customize: true, publish: false, download: true },
                payment_methods: [{ key: 'qr', provider: 'culqi' }],
              },
              {
                template_price_id: 10,
                offer_version: (cardOfferChanged ? 'c' : 'b').repeat(64),
                amount_minor: cardOfferChanged ? 1800 : 1500,
                currency: 'PEN',
                rights: { customize: false, publish: true, download: true },
                payment_methods: [{ key: 'card', provider: 'culqi' }],
              },
            ],
          },
        })
      }
      if (url.includes('/experience?')) {
        return new Response(
          JSON.stringify({
            data: {
              template: { name: 'Test template', description: 'A checkout test.' },
              template_features: [],
              plans: [],
            },
          }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/template-checkout/attempts/')) {
        checkoutRequests.push({ method: options.method || 'GET', url })
        return new Response(
          JSON.stringify({
            uuid: '00000000-0000-4000-8000-000000000001',
            template_id: 7,
            template_price_id: 9,
            status: 'succeeded',
            purchase_confirmed: ++checkoutStatusReads > 1,
            payment_method: 'qr',
            order_id: 'ord_test_component1',
            order_expires_at: '2030-01-01T00:00:00.000Z',
            amount_minor: 1000,
            currency: 'PEN',
          }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }
      if (url.includes('/checkout/attempts')) {
        checkoutRequests.push({ method: options.method, url })
        if (rejectAsAlreadyPurchased) {
          return new Response(
            JSON.stringify({ message: 'This template is already available in your purchases.' }),
            { status: 422, headers: { 'Content-Type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            uuid: '00000000-0000-4000-8000-000000000001',
            template_id: 7,
            template_price_id: 9,
            status: 'pending',
            purchase_confirmed: false,
            payment_method: 'qr',
            order_id: 'ord_test_component1',
            amount_minor: 1000,
            currency: 'PEN',
          }),
          { headers: { 'Content-Type': 'application/json' } },
        )
      }
      throw new Error(`Unexpected request: ${url}`)
    }

    const renderer = createRenderer({
      createElement: (type) => ({ type, props: {}, children: [], text: '' }),
      createText: (text) => ({ type: '#text', text, children: [] }),
      createComment: (text) => ({ type: '#comment', text, children: [] }),
      setText: (node, text) => {
        node.text = text
      },
      setElementText: (node, text) => {
        node.text = text
        node.children = []
      },
      patchProp: (node, key, _previous, value) => {
        node.props[key] = value
      },
      insert: (node, parent, anchor) => {
        node.parent = parent
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
      },
      remove: (node) => {
        if (!node.parent) return
        const index = node.parent.children.indexOf(node)
        if (index >= 0) node.parent.children.splice(index, 1)
        node.parent = null
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    })
    const pinia = createPinia()
    useAuthStore(pinia).user = { id: 4 }
    useCommercialCurrencyStore(pinia).select('PEN')
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
    })
    let root = { children: [] }
    const mountComponent = () => {
      app = renderer.createApp(TemplateExperienceDetail, {
        template: { id: 7, slug: 'test-template', name: 'Test template', is_premium: true },
      })
      app.use(pinia)
      app.use(router)
      app.use(i18n)
      app.mount(root)
    }
    mountComponent()

    const allNodes = () => {
      const nodes = []
      const visit = (node) => {
        nodes.push(node)
        for (const child of node.children || []) visit(child)
      }
      visit(root)
      return nodes
    }
    const checkoutMethodCount = (method) => {
      const icon = method === 'card' ? 'pi pi-credit-card' : 'pi pi-qrcode'
      const label = i18n.global.t(method === 'card' ? 'Buy with card' : 'Pay by QR')
      return allNodes().filter(
        (node) =>
          node.type === 'button' &&
          node.props['data-icon'] === icon &&
          node.props['data-label'] === label,
      ).length
    }
    let qrButton
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      qrButton = allNodes().find(
        (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-qrcode',
      )
      if (qrButton) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(qrButton, 'the backend offer renders its QR checkout action')

    const cardButton = allNodes().find(
      (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-credit-card',
    )
    assert.ok(cardButton, 'the backend offer renders its card checkout action')
    cardOfferChanged = true
    cardButton.props.onClick({ preventDefault() {} })
    const hasConflict = () =>
      allNodes().some((node) =>
        String(node.text).includes(i18n.global.t('gift.detail.offerChanged')),
      )
    for (let turn = 0; turn < 30 && !hasConflict(); turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(checkoutOpens, 0)
    assert.deepEqual(checkoutRequests, [])
    assert.ok(hasConflict(), 'the buyer sees the confirmation message without opening Culqi')

    qrButton.props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30 && checkoutOpens === 0; turn++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    assert.deepEqual(checkoutRequests, [
      { method: 'POST', url: '/api/v1/templates/7/checkout/attempts' },
    ])
    assert.equal(checkoutOpens, 1)
    assert.equal(checkoutConfig.settings.order, 'ord_test_component1')
    checkoutInstance.culqi()
    for (let turn = 0; turn < 30 && checkoutStatusReads < 1; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await nextTick()
    assert.equal(checkoutStatusReads, 1)
    assert.equal(
      checkoutMethodCount('qr'),
      1,
      'a succeeded status without purchase confirmation keeps QR available',
    )
    assert.equal(
      checkoutMethodCount('card'),
      1,
      'a succeeded status without purchase confirmation keeps card available',
    )
    assert.ok(
      allNodes().some(
        (node) =>
          node.type === 'button' &&
          node.props['data-icon'] === 'pi pi-arrow-down' &&
          node.props['data-label'] === i18n.global.t('gift.detail.buy') &&
          typeof node.props.onClick === 'function',
      ),
      'the hero purchase action remains available to scroll to checkout until Laravel confirms access',
    )
    const orderExpiryLabel = i18n.global.t('Order expires')
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (
        allNodes().some(
          (node) => node.type === 'span' && String(node.text).includes(orderExpiryLabel),
        )
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(
      allNodes().some(
        (node) => node.type === 'span' && String(node.text).includes(orderExpiryLabel),
      ),
      'the unconfirmed status remains pending after the first status check',
    )

    checkoutInstance.culqi()
    for (let turn = 0; turn < 30 && checkoutStatusReads < 2; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await nextTick()
    assert.equal(checkoutStatusReads, 2)
    const purchasesLabel = i18n.global.t('Go to My purchases')
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (
        allNodes().some(
          (node) => node.type === 'button' && node.props['data-label'] === purchasesLabel,
        )
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(
      checkoutMethodCount('qr') + checkoutMethodCount('card'),
      0,
      'a confirmed purchase hides all checkout methods for the template',
    )
    assert.ok(
      allNodes().some(
        (node) =>
          node.type === 'button' &&
          node.props['data-icon'] === 'pi pi-arrow-right' &&
          node.props['data-label'] === i18n.global.t('Go to My purchases'),
      ),
      'the top action links to purchases after access is confirmed',
    )
    assert.ok(
      allNodes().some((node) =>
        String(node.text || '').includes(i18n.global.t('gift.detail.accessConfirmed')),
      ),
      'Laravel confirmation has a distinct confirmed-access state',
    )
    const offerCards = allNodes().filter((node) =>
      String(node.props?.class || '').includes('individual-license-card'),
    )
    assert.equal(offerCards.length, 2)
    for (const card of offerCards) {
      const descendants = []
      const visit = (node) => {
        descendants.push(node)
        for (const child of node.children || []) visit(child)
      }
      visit(card)
      assert.equal(
        descendants.filter((node) => node.type === 'li').length,
        2,
        'each offer keeps its rights visible after purchase confirmation',
      )
    }

    app.unmount()
    rejectAsAlreadyPurchased = true
    root = { children: [] }
    mountComponent()
    let restoredQrButton
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      restoredQrButton = allNodes().find(
        (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-qrcode',
      )
      if (restoredQrButton) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(restoredQrButton, 'a fresh page load starts with catalog payment methods')
    restoredQrButton.props.onClick({ preventDefault() {} })
    let alreadyAccessShown = false
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      alreadyAccessShown = allNodes().some((node) =>
        String(node.text || '').includes(i18n.global.t('gift.detail.alreadyAccess')),
      )
      if (alreadyAccessShown) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(alreadyAccessShown, 'Laravel duplicate-purchase rejection explains existing access')
    assert.equal(
      checkoutMethodCount('qr') + checkoutMethodCount('card'),
      0,
      'a duplicate-purchase rejection hides every checkout method',
    )
    assert.ok(
      allNodes().some(
        (node) =>
          node.type === 'button' &&
          node.props['data-icon'] === 'pi pi-arrow-right' &&
          node.props['data-label'] === i18n.global.t('Go to My purchases'),
      ),
      'the top action links to purchases after Laravel reports existing access',
    )
  } finally {
    app?.unmount()
    globalThis.fetch = originalFetch
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    await unlink(testModuleUrl).catch(() => {})
  }
})
