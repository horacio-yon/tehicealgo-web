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
  templateDescriptionSegments,
  templateGiftIncludedBenefits,
  templateExperienceRuleState,
  templateExperienceSections,
  templateExperienceState,
  templateExperienceValue,
} from './templateExperience.js'

test('gift detail included benefits support any number of verified features', () => {
  const translate = (key) => key

  for (let count = 1; count <= 9; count++) {
    const offer = {
      included_benefit_snapshot: Array.from({ length: count }, (_, index) => ({
        key: `verified_feature_${index + 1}`,
        label: `Verified feature ${index + 1}`,
        label_en: `Verified feature ${index + 1}`,
        assignment_type: 'included',
        value_type: 'boolean',
        value: true,
      })),
    }

    assert.equal(templateGiftIncludedBenefits([offer], 'en', translate).length, count)
  }
})

test('gift detail includes only shared included benefits and a selected permanent package', () => {
  const translate = (key) =>
    ({
      'gift.detail.includes.customMusic': 'Custom music included',
      'gift.detail.includes.permanentPage': 'Permanent page duration',
    })[key] || key
  const makeOffer = (included, isPermanent) => ({
    included_benefit_snapshot: included,
    selected_addon_product_ids: [701],
    selected_addon_snapshot: [
      {
        assignment_type: 'optional',
        optional_product_id: 701,
        optional_product: {
          product_type: 'page_package',
          is_permanent: isPermanent,
        },
      },
      {
        key: 'music_enabled',
        assignment_type: 'optional',
        value_type: 'boolean',
        value: true,
      },
    ],
  })
  const music = {
    key: 'music_enabled',
    assignment_type: 'included',
    value_type: 'boolean',
    value: true,
  }
  const shared = {
    key: 'custom_welcome',
    label: 'Custom welcome',
    label_en: 'Custom welcome',
    assignment_type: 'included',
    value_type: 'boolean',
    value: true,
  }
  const offer = makeOffer(
    [
      music,
      shared,
      { ...shared, key: 'customize', label: 'Personalize', label_en: 'Personalize' },
      { ...shared, key: 'publish', label: 'Share', label_en: 'Share' },
      { ...shared, key: 'download', label: 'Download', label_en: 'Download' },
      { ...shared, key: 'permanent_publications', label: 'Permanent', label_en: 'Permanent' },
      { ...shared, key: 'disabled_feature', value: false },
      { ...shared, key: 'optional_feature', assignment_type: 'optional' },
    ],
    true,
  )
  const mismatchedOffer = makeOffer([music], false)

  assert.deepEqual(templateGiftIncludedBenefits([offer], 'en', translate), [
    { key: 'music_enabled', label: 'Custom music included', detail: '' },
    { key: 'custom_welcome', label: 'Custom welcome', detail: '' },
    { key: 'permanent-page', label: 'Permanent page duration', detail: '' },
  ])
  assert.deepEqual(templateGiftIncludedBenefits([offer, mismatchedOffer], 'en', translate), [
    { key: 'music_enabled', label: 'Custom music included', detail: '' },
  ])
})

test('gift detail formats included numeric benefits and requires a selected permanent package', () => {
  const translate = (key) => key
  const benefit = {
    key: 'max_images',
    label: 'Imágenes por página',
    label_en: 'Images per page',
    assignment_type: 'included',
    value_type: 'number',
    value: 12,
  }
  const offer = {
    included_benefit_snapshot: [benefit],
    selected_addon_product_ids: [],
    selected_addon_snapshot: [
      {
        assignment_type: 'optional',
        optional_product_id: 701,
        optional_product: { product_type: 'page_package', is_permanent: true },
      },
    ],
  }

  assert.deepEqual(templateGiftIncludedBenefits([offer], 'en', translate), [
    { key: 'max_images', label: 'Images per page', detail: '12 images' },
  ])
})

test('template description formatting renders markdown emphasis and preserves unmatched asterisks', () => {
  assert.deepEqual(
    templateDescriptionSegments('A **bold phrase**, *soft phrase*, and 2 * 3 plus **unfinished'),
    [
      { type: 'text', text: 'A ' },
      { type: 'strong', text: 'bold phrase' },
      { type: 'text', text: ', ' },
      { type: 'em', text: 'soft phrase' },
      { type: 'text', text: ', and 2 * 3 plus **unfinished' },
    ],
  )
})

test('gift detail uses safe description segments and the localized purchase action', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  const [english, spanish] = await Promise.all([
    readFile(new URL('../../../core/locales/en.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../../../core/locales/es.json', import.meta.url), 'utf8').then(JSON.parse),
  ])

  assert.match(component, /v-for="\(segment, index\) in descriptionSegments"/)
  assert.match(component, /:label="t\('gift\.detail\.purchaseAction'\)"/)
  assert.doesNotMatch(component, /v-html=/)
  assert.equal(english['gift.detail.purchaseAction'], 'Buy my gift')
  assert.equal(spanish['gift.detail.purchaseAction'], 'Comprar mi regalo')
})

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

test('gift detail keeps purchase navigation on the selected template without an inline comparison', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )

  assert.doesNotMatch(component, /plan-picker|plan-benefits-section/)
  assert.match(
    component,
    /const returnPath = computed\(\(\) => `\/catalog\?template=\$\{encodeURIComponent\(props\.template\.slug\)\}`\)/,
  )
  assert.match(
    component,
    /function signInForPurchase\(\) \{\s*router\.push\(\{ path: '\/login', query: \{ redirect: returnPath\.value \} \}\)/,
  )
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
  assert.match(styles, /@media \(max-width: 700px\)/)
  assert.match(styles, /\.experience-hero,[\s\S]*?grid-template-columns: minmax\(0, 1fr\);/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
})

test('template detail retry invokes load without the click event and can restore loaded content', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  const load = component.match(/async function load\([\s\S]*?\n}\n\nfunction applyExperience/)

  assert.match(
    component,
    /<Button :label="t\('Try again'\)" icon="pi pi-refresh" text @click="load\(\)" \/>/,
  )
  assert.doesNotMatch(component, /@click="load"/)
  assert.ok(load, 'the detail loader is present')
  assert.match(load[0], /error\.value = ''/)
  assert.match(load[0], /applyExperience\(result\)/)
  assert.match(load[0], /error\.value = failure\.message/)
  assert.match(load[0], /loading\.value = false/)
})

test('individual template checkout uses backend offers and restores an owned attempt after reload', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )
  assert.match(component, /catalogService\.purchaseOffers\(/)
  assert.match(component, /offerOptionsReady\(offer\)/)
  assert.match(component, /purchaseOptionsError\.value = true/)
  assert.match(component, /templateCheckoutMethodAvailable\(offer, method\)/)
  assert.match(component, /templateCheckoutPayload\(/)
  assert.match(component, /checkoutTemplateStart\(context\.templateId, payload\)/)
  assert.match(component, /checkoutTemplateAttempt\(uuid\)/)
  assert.match(component, /readTemplateCheckoutAttempt\(context\.userId, context\.templateId\)/)
  assert.match(component, /purchaseAttempt\?\.purchase_confirmed|purchase_confirmed === true/)
  assert.match(component, /\/dashboard\/purchases/)
  assert.match(
    component,
    /\['cancelled', 'expired', 'failed'\]\.includes\(attempt\.status\)[\s\S]*?attempt\.can_retry === true/,
  )
  assert.match(component, /@recovery-resolved="resolveTemplateAttempt"/)
  assert.match(
    component,
    /purchaseState\.value = attempt\.status === 'cancelled' \? 'idle' : attempt\.status/,
  )
  assert.match(component, /provider: attempt\.provider/)
  assert.match(component, /selected_addon_product_ids: attempt\.selected_addon_product_ids/)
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
  let inlineCulqiScenario = false
  let checkoutOpenFails = false
  let uncertainInlineStart = false
  let productCatalogRequests = 0
  let purchaseOfferRequests = 0
  const checkoutRequests = []
  const purchaseOfferSelections = []
  let checkoutConfig
  let checkoutInstance
  let checkoutCloses = 0
  let app

  try {
    globalThis.document = {
      cookie: 'XSRF-TOKEN=component-test',
      createRange: () => ({ selectNodeContents() {}, getClientRects: () => [] }),
      documentElement: { lang: 'es' },
    }
    const componentSource = (await readFile(componentUrl, 'utf8'))
      .replace(
        "import HostedCheckout from './HostedCheckout.vue'",
        "import { h } from 'vue'\nconst HostedCheckout = { props: ['allowed'], setup: (props) => () => h('button', { 'data-hosted-checkout': 'true', disabled: !props.allowed }, 'Hosted checkout') }",
      )
      .replace(
        "import MercadoPagoYapeCheckout from './MercadoPagoYapeCheckout.vue'",
        "const MercadoPagoYapeCheckout = { props: ['allowed'], setup: (props) => () => h('button', { 'data-yape-checkout': 'true', disabled: !props.allowed }, 'Yape checkout') }",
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
        "import PurchasedGiftIllustration from './PurchasedGiftIllustration.vue'",
        'const PurchasedGiftIllustration = { render: () => null }',
      )
      .replace(
        /^import Button from 'primevue\/button'\r?\nimport Message from 'primevue\/message'\r?\nimport Tag from 'primevue\/tag'/m,
        "import { Button, Message, Tag } from '../../../../tests/vue-component-stubs.js'",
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
      addEventListener() {},
      removeEventListener() {},
      CulqiCheckout: class {
        constructor(_publicKey, config) {
          checkoutConfig = config
          checkoutInstance = this
        }
        open() {
          checkoutOpens++
          if (checkoutOpenFails) throw new Error('Culqi Checkout could not be opened.')
        }
        close() {
          checkoutCloses++
        }
      },
    }
    globalThis.fetch = async (url, options = {}) => {
      if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
      if (url.split('?')[0].endsWith('/purchase-offers')) {
        assert.equal(options.cache, 'no-store')
        const selection = new URL(url, 'http://template.test').searchParams
          .getAll('selected_addon_product_ids[]')
          .map(Number)
        purchaseOfferSelections.push(selection)
        const selectedProductAmounts = { 101: 590, 102: 1990, 103: 200, 104: 1290 }
        const selectedExtrasAmount = selection.reduce(
          (total, id) => total + (id === 103 ? selectedProductAmounts[id] : 0),
          0,
        )
        const selectedAddonSnapshot = selection.map((id) => ({
          assignment_type: 'optional',
          optional_product_id: id,
          optional_product: {
            id,
            product_type: id === 103 ? 'page_addon' : 'page_package',
            amount_minor: selectedProductAmounts[id],
            currency: 'PEN',
            billing_mode: 'one_time',
            validity_days: id === 102 ? null : 30,
            is_permanent: id === 102,
          },
        }))
        const durationPackages = [
          {
            id: 101,
            key: 'page_basic',
            name: 'Basic',
            product_type: 'page_package',
            validity_days: 30,
            is_permanent: false,
            amount_minor: 590,
            currency: 'PEN',
            billing_mode: 'one_time',
          },
          {
            id: 104,
            key: 'page_annual',
            name: 'Annual',
            product_type: 'page_package',
            validity_days: 365,
            is_permanent: false,
            amount_minor: 1290,
            currency: 'PEN',
            billing_mode: 'one_time',
          },
          {
            id: 102,
            key: 'page_permanent',
            name: 'Lifetime',
            product_type: 'page_package',
            validity_days: null,
            is_permanent: true,
            amount_minor: 1990,
            currency: 'PEN',
            billing_mode: 'one_time',
          },
        ]
        if (purchaseOfferRequests++ === 0) {
          const unconfirmedSnapshot = selectedAddonSnapshot.map((benefit) => ({
            ...benefit,
            optional_product: {
              ...benefit.optional_product,
              amount_minor:
                benefit.optional_product.product_type === 'page_package'
                  ? 1
                  : benefit.optional_product.amount_minor,
            },
          }))
          return Response.json({
            data: {
              purchase_offers: [
                {
                  template_price_id: 9,
                  offer_version: (cardOfferChanged ? 'c' : 'a').repeat(64),
                  base_amount_minor: 1000,
                  amount_minor: 1000 + selectedExtrasAmount,
                  currency: 'PEN',
                  selected_addon_product_ids: selection,
                  selected_addon_snapshot: unconfirmedSnapshot,
                  duration_packages: durationPackages,
                  payment_methods: [{ key: 'qr', provider: 'culqi' }],
                },
              ],
            },
          })
        }
        return Response.json({
          data: {
            purchase_offers: [
              {
                template_price_id: 9,
                offer_version: (cardOfferChanged ? 'c' : 'a').repeat(64),
                base_amount_minor: 1000,
                amount_minor: 1000 + selectedExtrasAmount,
                currency: 'PEN',
                rights: { customize: true, publish: false, download: true },
                selected_addon_product_ids: selection,
                selected_addon_snapshot: selectedAddonSnapshot,
                duration_packages: durationPackages,
                benefits: [
                  {
                    assignment_type: 'optional',
                    optional_product_id: 103,
                    label: 'Custom music',
                    label_en: 'Custom music',
                    optional_product: {
                      id: 103,
                      name: 'Custom music',
                      name_en: 'Custom music',
                      product_type: 'page_addon',
                      amount_minor: 200,
                      currency: 'PEN',
                    },
                  },
                ],
                payment_methods: inlineCulqiScenario
                  ? [
                      { key: 'card', provider: 'culqi' },
                      { key: 'qr', provider: 'culqi' },
                      { key: 'card', provider: 'mercadopago' },
                    ]
                  : [{ key: 'qr', provider: 'culqi' }],
              },
              {
                template_price_id: 10,
                offer_version: (cardOfferChanged ? 'c' : 'b').repeat(64),
                base_amount_minor: 1000,
                amount_minor: 1000 + selectedExtrasAmount,
                currency: 'PEN',
                rights: { customize: false, publish: true, download: true },
                selected_addon_product_ids: selection,
                selected_addon_snapshot: selectedAddonSnapshot,
                duration_packages: durationPackages,
                payment_methods: [{ key: 'card', provider: 'culqi' }],
              },
            ],
          },
        })
      }
      if (url.split('?')[0] === '/api/v1/public/individual-products') {
        productCatalogRequests++
        if (productCatalogRequests === 1) {
          return Response.json({ message: 'Temporary catalog failure.' }, { status: 503 })
        }
        return Response.json({
          data: [
            {
              id: 101,
              product_type: 'page_package',
              commercially_available: true,
              prices: [{ currency: 'PEN', amount_minor: 590 }],
              name: 'Basic',
              tagline: '30 days',
              is_recommended: false,
            },
            {
              id: 104,
              product_type: 'page_package',
              commercially_available: true,
              prices: [{ currency: 'PEN', amount_minor: 1290 }],
              name: 'Annual',
              tagline: '1 year',
              is_recommended: false,
            },
            {
              id: 102,
              product_type: 'page_package',
              commercially_available: true,
              prices: [{ currency: 'PEN', amount_minor: 1990 }],
              name: 'Lifetime',
              tagline: 'No scheduled expiry',
              is_recommended: true,
            },
            {
              id: 103,
              product_type: 'page_addon',
              commercially_available: true,
              prices: [{ currency: 'PEN', amount_minor: 200, billing_mode: 'one_time' }],
              name: 'Custom music',
              tagline: null,
              is_recommended: false,
            },
          ],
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
        checkoutRequests.push({
          method: options.method,
          url,
          body: options.body ? JSON.parse(options.body) : undefined,
        })
        if (rejectAsAlreadyPurchased) {
          return new Response(
            JSON.stringify({ message: 'This template is already available in your purchases.' }),
            { status: 422, headers: { 'Content-Type': 'application/json' } },
          )
        }
        if (uncertainInlineStart && options.method === 'POST') {
          throw new TypeError('Failed to fetch')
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
      createElement: (type) => {
        const element = {
          type,
          props: {},
          children: [],
          text: '',
          selectedIndex: -1,
          addEventListener() {},
          removeEventListener() {},
          querySelector() {
            return null
          },
          scrollIntoView() {},
        }
        Object.defineProperties(element, {
          options: {
            get() {
              return this.children.filter((child) => child.type === 'option')
            },
          },
          value: {
            get() {
              return this.props.value ?? ''
            },
            set(value) {
              this.props.value = value
            },
          },
          multiple: {
            get() {
              return Boolean(this.props.multiple)
            },
          },
        })
        return element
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
      patchProp: (node, key, _previous, value) => {
        node.props[key] = value
      },
      insert: (node, parent, anchor) => {
        node.parent = parent
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
      },
      insertStaticContent: (content, parent, anchor) => {
        const node = { type: '#static', text: content, children: [], parent }
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
        return [node, node]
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
        template: {
          id: 7,
          slug: 'test-template',
          name: 'Test template',
          is_premium: true,
          prices: [
            {
              id: 9,
              currency: 'PEN',
              benefits: [103].map((optional_product_id) => ({
                assignment_type: 'optional',
                optional_product_id,
              })),
              duration_packages: [
                { id: 101, key: 'page_basic' },
                { id: 104, key: 'page_annual' },
                { id: 102, key: 'page_permanent' },
              ],
            },
          ],
        },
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
    const hostedCheckoutButtons = () =>
      allNodes().filter((node) => node.props?.['data-hosted-checkout'] === 'true')
    const yapeCheckoutButtons = () =>
      allNodes().filter((node) => node.props?.['data-yape-checkout'] === 'true')
    const selectPaymentMethod = async (key) => {
      const selector = allNodes().find(
        (node) =>
          node.type === 'select' && node.props['aria-label'] === i18n.global.t('Payment provider'),
      )
      assert.ok(selector, 'the backend payment methods expose a provider selector')
      const update = selector.props['onUpdate:modelValue'] || selector.props.onChange
      assert.equal(
        typeof update,
        'function',
        'the provider selector has a Vue model update handler',
      )
      if (selector.props['onUpdate:modelValue']) update(key)
      else update({ target: { value: key } })
      await nextTick()
    }
    const retryButton = () =>
      allNodes().find(
        (node) => node.type === 'button' && node.props['data-label'] === i18n.global.t('Try again'),
      )
    let retry = null
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      retry = retryButton()
      if (retry && !retry.props.disabled) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(retry, 'a failed option load exposes a retry action')
    assert.equal(productCatalogRequests, 1)
    assert.equal(purchaseOfferSelections.length, 0, 'quotes wait for the product options')
    assert.equal(checkoutMethodCount('card'), 0, 'card is unavailable while options are missing')
    assert.equal(checkoutMethodCount('qr'), 0, 'QR is unavailable while options are missing')
    assert.equal(
      hostedCheckoutButtons().length,
      0,
      'hosted checkout is unavailable while options are missing',
    )
    assert.equal(
      yapeCheckoutButtons().length,
      0,
      'Yape checkout is unavailable while options are missing',
    )

    inlineCulqiScenario = true
    retry.props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      retry = retryButton()
      if (purchaseOfferSelections.length === 1 && retry && !retry.props.disabled) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(purchaseOfferSelections.length, 1)
    assert.deepEqual(purchaseOfferSelections[0], [102])
    assert.equal(checkoutMethodCount('card'), 0, 'an unconfirmed duration quote cannot enable card')
    assert.equal(checkoutMethodCount('qr'), 0, 'an unconfirmed duration quote cannot enable QR')
    assert.equal(
      hostedCheckoutButtons().some((node) => !node.props.disabled),
      false,
      'hosted checkout stays disabled before price confirmation',
    )
    assert.equal(
      yapeCheckoutButtons().some((node) => !node.props.disabled),
      false,
      'Yape checkout stays disabled before price confirmation',
    )

    retry.props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      const providerSelector = allNodes().find(
        (node) =>
          node.type === 'select' && node.props['aria-label'] === i18n.global.t('Payment provider'),
      )
      if (providerSelector && purchaseOfferSelections.length === 2) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await selectPaymentMethod('culqi-qr')
    const qrButton = allNodes().find(
      (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-qrcode',
    )
    assert.ok(qrButton, 'the backend offer renders its QR checkout action')
    assert.equal(checkoutMethodCount('qr'), 1)
    assert.equal(checkoutMethodCount('card'), 0)
    assert.equal(hostedCheckoutButtons().length, 0, 'the offer exposes Culqi QR only')
    assert.equal(yapeCheckoutButtons().length, 0, 'the offer does not expose Yape')

    const durationRadioAt = (index) =>
      allNodes().filter(
        (node) =>
          node.type === 'input' &&
          node.props.type === 'radio' &&
          node.props.name === 'page-duration-9',
      )[index]
    const addOnCheckbox = () =>
      allNodes().find((node) => node.type === 'input' && node.props.type === 'checkbox')
    const selectAndWaitForQuote = async (input, expectedSelection) => {
      const previousCount = purchaseOfferSelections.length
      input.props.onChange({ target: { checked: true } })
      for (let turn = 0; turn < 30; turn++) {
        await nextTick()
        await new Promise((resolve) => setTimeout(resolve, 0))
        const latest = purchaseOfferSelections.at(-1)
        if (
          purchaseOfferSelections.length > previousCount &&
          JSON.stringify(latest) === JSON.stringify(expectedSelection)
        )
          return
      }
      assert.fail(`purchase quote did not include ${expectedSelection.join(', ')}`)
    }
    for (let turn = 0; turn < 30 && !addOnCheckbox(); turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    const durationRadios = () =>
      allNodes().filter(
        (node) =>
          node.type === 'input' &&
          node.props.type === 'radio' &&
          node.props.name === 'page-duration-9',
      )
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
      const price = allNodes().find(
        (node) => node.type === 'strong' && node.props.class === 'experience-purchase-total',
      )
      if (
        purchaseOfferSelections.some((selection) => JSON.stringify(selection) === '[102]') &&
        durationRadios()[2]?.props.checked === true &&
        String(price?.text).includes('10.00')
      )
        break
    }
    assert.equal(durationRadios().length, 3, 'the offer has only its three duration choices')
    assert.equal(
      durationRadioAt(2).props.checked,
      true,
      'recommended lifetime is selected by default',
    )
    assert.ok(
      purchaseOfferSelections.some((selection) => JSON.stringify(selection) === '[102]'),
      'the initial quote includes the recommended lifetime duration',
    )
    const initialPrice = allNodes().find(
      (node) => node.type === 'strong' && node.props.class === 'experience-purchase-total',
    )
    assert.match(String(initialPrice?.text), /10[,.]00/)
    assert.equal(
      allNodes().some((node) => node.props?.class === 'template-purchase-summary'),
      false,
      'the initial total does not show a breakdown when no extra is selected',
    )
    assert.equal(
      allNodes().some((node) => String(node.text).includes('No additional duration package')),
      false,
    )
    assert.equal(
      checkoutRequests.length,
      0,
      'loading and calculating the initial offer never creates a payment attempt',
    )
    assert.equal(
      allNodes().some(
        (node) =>
          node.props?.class === 'template-offer-addon-price' &&
          node.parent?.props?.class?.includes('template-offer-duration-option'),
      ),
      false,
      'duration choices do not show an extra price',
    )

    await selectAndWaitForQuote(durationRadioAt(0), [101])
    await selectAndWaitForQuote(durationRadioAt(1), [104])
    await selectAndWaitForQuote(durationRadioAt(2), [102])
    const durationOnlyPrice = allNodes().find(
      (node) => node.type === 'strong' && node.props.class === 'experience-purchase-total',
    )
    assert.match(String(durationOnlyPrice?.text), /10[,.]00/)
    await selectAndWaitForQuote(addOnCheckbox(), [102, 103])
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
      if (allNodes().some((node) => node.props?.class === 'template-purchase-summary')) break
    }
    assert.equal(
      allNodes().some((node) => node.props?.class === 'template-purchase-summary'),
      true,
      'the purchase breakdown appears after an optional extra is selected',
    )
    const summaryRows = allNodes().filter(
      (node) => node.props?.class === 'template-purchase-summary__row',
    )
    const summaryRowText = (node) =>
      [node.text, ...(node.children || []).map(summaryRowText)].filter(Boolean).join(' ')
    assert.equal(
      summaryRows.some((node) => /Lifetime|19\.90/.test(summaryRowText(node))),
      false,
      'the breakdown does not present the selected duration as a charge',
    )
    const totalWithExtra = allNodes().find(
      (node) => node.type === 'strong' && node.props.class === 'individual-license-price',
    )
    assert.match(String(totalWithExtra?.text), /12[,.]00/)
    assert.equal(
      checkoutRequests.length,
      0,
      'changing the selected duration and add-ons only recalculates the offer',
    )

    await selectPaymentMethod('culqi-card')
    assert.equal(checkoutRequests.length, 0, 'choosing a provider does not create an attempt')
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

    await selectPaymentMethod('culqi-qr')
    const currentQrButton = allNodes().find(
      (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-qrcode',
    )
    assert.ok(currentQrButton, 'the current confirmed QR offer remains available after refresh')
    currentQrButton.props.onClick({ preventDefault() {} })
    for (
      let turn = 0;
      turn < 30 && !checkoutRequests.some((request) => request.method === 'POST');
      turn++
    ) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }

    const checkoutStart = checkoutRequests.find((request) => request.method === 'POST')
    assert.ok(
      checkoutStart,
      `QR checkout did not start: ${JSON.stringify({
        checkoutRequests,
        purchaseOfferSelections,
        checkoutOpens,
        visible: allNodes()
          .map((node) => ({
            type: node.type,
            text: node.text,
            label: node.props?.['data-label'],
            class: node.props?.class,
          }))
          .filter((node) => node.text || node.label),
      })}`,
    )
    assert.deepEqual(
      { method: checkoutStart.method, url: checkoutStart.url },
      { method: 'POST', url: '/api/v1/account/templates/7/checkout/attempts' },
    )
    assert.deepEqual(checkoutStart.body.selected_addon_product_ids, [102, 103])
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
      0,
      'the pending state does not render a card action alongside the active QR attempt',
    )
    const pendingQrAction = allNodes().find(
      (node) => node.type === 'button' && node.props['data-icon'] === 'pi pi-qrcode',
    )
    assert.ok(pendingQrAction, 'the active QR attempt remains visible')
    assert.equal(pendingQrAction.props.disabled, true, 'pending attempt cannot be started again')
    assert.ok(
      allNodes().some((node) => node.props?.id === 'inline-template-checkout'),
      'the active checkout remains visible until Laravel confirms access',
    )
    const sameQrPaymentLabel = i18n.global.t('Open the same QR payment')
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (allNodes().some((node) => node.props?.['data-label'] === sameQrPaymentLabel)) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(
      allNodes().some((node) => node.props?.['data-label'] === sameQrPaymentLabel),
      'the unconfirmed QR status keeps an action to reopen the same payment',
    )

    const reopenSameQr = allNodes().find(
      (node) => node.type === 'button' && node.props['data-label'] === sameQrPaymentLabel,
    )
    assert.ok(reopenSameQr, 'the pending attempt exposes its same-order recovery action')
    reopenSameQr.props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30 && checkoutOpens < 2; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(checkoutOpens, 2, 'reopening uses the existing QR order')
    checkoutInstance.culqi()
    for (let turn = 0; turn < 30 && checkoutStatusReads < 2; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await nextTick()
    assert.equal(checkoutStatusReads, 2)
    const purchasesLabel = i18n.global.t('gift.detail.purchasedAction')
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
          node.props['data-label'] === i18n.global.t('gift.detail.purchasedAction'),
      ),
      'the top action links to purchases after access is confirmed',
    )
    assert.ok(
      allNodes().some((node) =>
        String(node.text || '').includes(i18n.global.t('gift.detail.purchasedTitle')),
      ),
      'Laravel confirmation shows the dedicated purchased access state',
    )
    const offerCards = allNodes().filter((node) =>
      String(node.props?.class || '').includes('individual-license-card'),
    )
    assert.equal(offerCards.length, 0, 'confirmed access replaces the full checkout')

    app.unmount()
    rejectAsAlreadyPurchased = true
    root = { children: [] }
    mountComponent()
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (
        allNodes().some(
          (node) =>
            node.type === 'select' &&
            node.props['aria-label'] === i18n.global.t('Payment provider'),
        )
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    await selectPaymentMethod('culqi-qr')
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
        String(node.text || '').includes(i18n.global.t('gift.detail.purchasedTitle')),
      )
      if (alreadyAccessShown) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(alreadyAccessShown, 'Laravel duplicate-purchase rejection shows the purchased state')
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
          node.props['data-label'] === i18n.global.t('gift.detail.purchasedAction'),
      ),
      'the top action links to purchases after Laravel reports existing access',
    )

    app.unmount()
    inlineCulqiScenario = true
    rejectAsAlreadyPurchased = false
    root = { children: [] }
    mountComponent()
    const paymentProviderSelector = () =>
      allNodes().find(
        (node) =>
          node.type === 'select' && node.props['aria-label'] === i18n.global.t('Payment provider'),
      )
    const inlineCardButton = () =>
      allNodes().find(
        (node) =>
          node.type === 'button' &&
          node.props['data-icon'] === 'pi pi-credit-card' &&
          [i18n.global.t('Continue with card'), i18n.global.t('Try again')].includes(
            node.props['data-label'],
          ),
      )
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (paymentProviderSelector()) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(paymentProviderSelector(), 'the inline checkout exposes its provider selector')
    await selectPaymentMethod('culqi-card')
    assert.ok(inlineCardButton(), 'the inline card action is available')

    checkoutOpenFails = true
    let opensBeforePreparationFailure = checkoutOpens
    inlineCardButton().props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (
        checkoutOpens > opensBeforePreparationFailure &&
        allNodes().some((node) => String(node.text).includes('Culqi Checkout could not be opened.'))
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(
      paymentProviderSelector().props.disabled,
      false,
      'a Culqi preparation failure before creating an attempt releases provider selection',
    )

    checkoutOpenFails = false
    opensBeforePreparationFailure = checkoutOpens
    inlineCardButton().props.onClick({ preventDefault() {} })
    let cancelInlineCardButton
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      cancelInlineCardButton = allNodes().find(
        (node) =>
          node.type === 'button' &&
          node.props['data-label'] === i18n.global.t('Cancel card payment'),
      )
      if (cancelInlineCardButton && checkoutOpens > opensBeforePreparationFailure) break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(cancelInlineCardButton, 'the inline card form can be cancelled in place')
    assert.equal(paymentProviderSelector().props.disabled, true)
    const closesBeforeCancel = checkoutCloses
    cancelInlineCardButton.props.onClick({ preventDefault() {} })
    await nextTick()
    assert.equal(checkoutCloses, closesBeforeCancel + 1)
    assert.equal(
      paymentProviderSelector().props.disabled,
      false,
      'cancelling Culqi releases provider selection',
    )

    checkoutInstance = null
    inlineCardButton().props.onClick({ preventDefault() {} })
    for (let turn = 0; turn < 30 && !checkoutInstance?.culqi; turn++) {
      await nextTick()
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.equal(paymentProviderSelector().props.disabled, true)
    uncertainInlineStart = true
    checkoutInstance.token = { id: 'tkn_test_component1' }
    checkoutInstance.culqi()
    for (let turn = 0; turn < 30; turn++) {
      await nextTick()
      if (
        checkoutRequests.some((request) => request.method === 'POST') &&
        allNodes().some((node) => String(node.text).includes('Failed to fetch'))
      )
        break
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(
      checkoutRequests.some((request) => request.method === 'POST'),
      'a tokenized payment reaches the attempt endpoint',
    )
    assert.equal(
      paymentProviderSelector().props.disabled,
      true,
      'a network failure after submitting the attempt keeps provider selection locked',
    )
  } finally {
    app?.unmount()
    globalThis.fetch = originalFetch
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    await unlink(testModuleUrl).catch(() => {})
  }
})
