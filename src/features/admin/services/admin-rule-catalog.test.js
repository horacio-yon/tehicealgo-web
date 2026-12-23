import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  adminRuleCatalogService as catalog,
  currencyUnitName,
  decimalSeparatorForLocale,
  defaultRuleValue,
  editableFeaturePayload,
  formatMinorAmountForInput,
  isValidAccessPriority,
  isValidRuleValue,
  normalizeRuleValue,
  parseMajorAmountToMinor,
} from './adminRuleCatalog.js'
import { ApiError } from '@/core/api.js'
import { readFile } from 'node:fs/promises'

test('commercial availability is editable while implementation status stays code managed', () => {
  assert.deepEqual(editableFeaturePayload({ commercially_available: true, is_implemented: true }), {
    commercially_available: true,
  })
})

test('rule catalog administration uses the existing feature, package, plan and price API', async (context) => {
  const previousDocument = globalThis.document
  globalThis.document = { cookie: 'XSRF-TOKEN=admin-catalog-token' }
  const requests = []
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  })
  context.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    requests.push({ url, options })
    return url === '/sanctum/csrf-cookie'
      ? new Response(null, { status: 204 })
      : Response.json({ data: { id: 1 } })
  })

  await catalog.features()
  await catalog.featureSets()
  await catalog.plans()
  await catalog.previewPlan(12)
  await catalog.prices(12)
  await catalog.setPlanFeature(12, 3, 'remove')
  await catalog.assignFeatureSet(12, 8, 2)
  const amountInput = parseMajorAmountToMinor('10.00', 'PEN', '.')
  await catalog.savePrice(12, null, {
    currency: 'PEN',
    amount_minor: amountInput.amountMinor,
    billing_mode: 'one_time',
    period_days: null,
    credits_included: null,
    is_active: false,
    is_confirmed: false,
  })
  await catalog.changePrice(12, 25, { amount_minor: 1200, expected_lock_version: 3 })

  const apiRequests = requests.filter((request) => request.url !== '/sanctum/csrf-cookie')
  assert.deepEqual(
    apiRequests.map((request) => request.url),
    [
      '/api/v1/admin/rule-catalog/features',
      '/api/v1/admin/rule-catalog/feature-sets',
      '/api/v1/admin/rule-catalog/plans',
      '/api/v1/admin/rule-catalog/plans/12/preview',
      '/api/v1/admin/rule-catalog/plans/12/prices',
      '/api/v1/admin/rule-catalog/plans/12/features/3',
      '/api/v1/admin/rule-catalog/plans/12/feature-sets/8',
      '/api/v1/admin/rule-catalog/plans/12/prices',
      '/api/v1/admin/rule-catalog/plans/12/prices/25/change',
    ],
  )
  assert.equal(apiRequests[5].options.method, 'PUT')
  assert.deepEqual(JSON.parse(apiRequests[5].options.body), { operation: 'remove' })
  assert.deepEqual(JSON.parse(apiRequests[6].options.body), { sort_order: 2 })
  assert.deepEqual(JSON.parse(apiRequests[7].options.body), {
    currency: 'PEN',
    amount_minor: 1000,
    billing_mode: 'one_time',
    period_days: null,
    credits_included: null,
    is_active: false,
    is_confirmed: false,
  })
  assert.equal(typeof JSON.parse(apiRequests[7].options.body).amount_minor, 'number')
  assert.equal(Number.isSafeInteger(JSON.parse(apiRequests[7].options.body).amount_minor), true)
  assert.equal(apiRequests[5].options.headers['X-XSRF-TOKEN'], 'admin-catalog-token')
  assert.equal(apiRequests[8].options.method, 'POST')
  assert.deepEqual(JSON.parse(apiRequests[8].options.body), {
    amount_minor: 1200,
    expected_lock_version: 3,
  })
})

test('admin price input converts exact major-unit text to safe minor-unit integers', () => {
  assert.equal(decimalSeparatorForLocale('en'), '.')
  assert.equal(decimalSeparatorForLocale('es'), ',')
  assert.equal(currencyUnitName('PEN', 'es'), 'soles peruanos')

  const displayedThousand = formatMinorAmountForInput(1000, 'PEN', '.')
  assert.equal(displayedThousand, '10.00')
  assert.deepEqual(parseMajorAmountToMinor(displayedThousand, 'PEN', '.'), {
    valid: true,
    amountMinor: 1000,
  })
  assert.deepEqual(parseMajorAmountToMinor('10.00', 'PEN', '.'), {
    valid: true,
    amountMinor: 1000,
  })
  const displayedTen = formatMinorAmountForInput(10, 'PEN', '.')
  assert.equal(displayedTen, '0.10')
  assert.deepEqual(parseMajorAmountToMinor(displayedTen, 'PEN', '.'), {
    valid: true,
    amountMinor: 10,
  })

  assert.deepEqual(parseMajorAmountToMinor('10,00', 'PEN', ','), {
    valid: true,
    amountMinor: 1000,
  })
  assert.deepEqual(parseMajorAmountToMinor('9.90', 'PEN', ','), { valid: true, amountMinor: 990 })
  assert.equal(parseMajorAmountToMinor('1,000.00', 'PEN', '.').reason, 'format')
  assert.equal(parseMajorAmountToMinor('1.000,00', 'PEN', ',').reason, 'format')
  assert.equal(parseMajorAmountToMinor('10.001', 'PEN', '.').reason, 'precision')
  assert.equal(parseMajorAmountToMinor('10,001', 'PEN', ',').reason, 'precision')

  assert.equal(parseMajorAmountToMinor('10.01', 'JPY', '.').reason, 'precision')
  assert.deepEqual(parseMajorAmountToMinor('10.001', 'KWD', '.'), {
    valid: true,
    amountMinor: 10001,
  })
  assert.equal(parseMajorAmountToMinor('10.0001', 'KWD', '.').reason, 'precision')

  const largestSupportedInput = formatMinorAmountForInput(Number.MAX_SAFE_INTEGER, 'PEN', '.')
  assert.equal(largestSupportedInput, '90071992547409.91')
  assert.deepEqual(parseMajorAmountToMinor(largestSupportedInput, 'PEN', '.'), {
    valid: true,
    amountMinor: Number.MAX_SAFE_INTEGER,
  })
  assert.equal(parseMajorAmountToMinor('90071992547409.92', 'PEN', '.').reason, 'range')
  assert.equal(parseMajorAmountToMinor('99999999999999999', 'PEN', '.').reason, 'range')
})

test('admin price form keeps major-unit input as text and submits the checked minor-unit integer', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )

  assert.match(component, /<label for="price-amount">\{\{ priceAmountLabel \}\}<\/label>/)
  assert.match(
    component,
    /v-model="priceAmountInput"[\s\S]*?type="text"[\s\S]*?inputmode="decimal"/,
  )
  assert.match(component, /parseMajorAmountToMinor\(/)
  assert.match(component, /amount_minor:\s*conversion\.amountMinor/)
  assert.match(component, /if\s*\(!conversion\.valid\)\s*\{[\s\S]*?return/)
  assert.match(component, /formatMinorAmountForInput\([\s\S]*?price\.amount_minor/)
  assert.match(component, /Decimal separator[\s\S]*?priceDecimalSeparator/)
  assert.doesNotMatch(
    component,
    /parseFloat\s*\(\s*priceAmountInput|Number\s*\(\s*priceAmountInput/,
  )
})

test('current prices can be changed only after confirmation and preserve their stored terms', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )

  assert.match(component, /v-if="data\.is_active && data\.is_confirmed"[\s\S]*?t\('Change price'\)/)
  assert.match(component, /confirm\.require\([\s\S]*?price\.change\.confirmation/)
  assert.match(component, /expected_lock_version:\s*target\.lock_version/)
  assert.match(component, /changePriceTarget\.billing_mode/)
  assert.match(component, /changePriceTarget\.period_days/)
  assert.match(component, /changePriceTarget\.credits_included/)
  assert.match(component, /changePriceTarget\.currency/)

  const spanish = JSON.parse(
    await readFile(new URL('../../../core/locales/es.json', import.meta.url), 'utf8'),
  )
  assert.equal(
    spanish['price.change.confirmation'],
    'El precio cambiará de {from} a {to} para nuevas compras. Las cotizaciones e intentos existentes conservarán sus condiciones.',
  )
})

test('new admin features cannot change the backend-managed implementation status from Vue', async (context) => {
  const previousDocument = globalThis.document
  globalThis.document = { cookie: 'XSRF-TOKEN=admin-catalog-token' }
  context.after(() => {
    if (previousDocument === undefined) delete globalThis.document
    else globalThis.document = previousDocument
  })
  let requestBody
  context.mock.method(globalThis, 'fetch', async (url, options = {}) => {
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    requestBody = JSON.parse(options.body)
    return Response.json({ data: { id: 3 } }, { status: 201 })
  })

  await catalog.saveFeature(null, {
    key: 'new_rule',
    value_type: 'boolean',
    label: 'New rule',
    is_implemented: true,
  })

  assert.equal(requestBody.key, 'new_rule')
  assert.equal(Object.hasOwn(requestBody, 'is_implemented'), false)
})

test('the catalog screen follows the backend flag and exposes no checkout action', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  assert.match(component, /failure\?\.status === 404/)
  assert.match(component, /ADMIN_RULE_CATALOG_ENABLED/)
  assert.doesNotMatch(component, /checkout\.methods|createCheckout|paymentGateway|Buy now/i)
})

test('Spanish catalog copy has no replacement characters in words or malformed punctuation', async () => {
  const locale = JSON.parse(
    await readFile(new URL('../../../core/locales/es.json', import.meta.url), 'utf8'),
  )
  const malformedCopy = Object.entries(locale).filter(
    ([, value]) =>
      typeof value === 'string' &&
      (/\p{L}\?\p{L}/u.test(value) ||
        /(?:^|\s)\?(?=\p{Lu})/u.test(value) ||
        /\s\?\s+\p{L}/u.test(value)),
  )

  assert.deepEqual(malformedCopy, [])
})

test('plan prices are easy to open from the plan row and appear before rules', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  const plansTab = component.indexOf('<TabPanel value="plans">')
  const planRowPricesAction = component.indexOf(':label="t(\'Prices\')"', plansTab)
  const planConfigDialog = component.indexOf('v-model:visible="planDialog"')
  const pricesSection = component.indexOf("t('Plan price records')", planConfigDialog)
  const assignedFeatureSetsSection = component.indexOf(
    "t('Assigned feature sets')",
    planConfigDialog,
  )
  const overridesSection = component.indexOf("t('Plan rule overrides')", planConfigDialog)

  assert.ok(planRowPricesAction > plansTab)
  assert.match(
    component.slice(planRowPricesAction, planRowPricesAction + 220),
    /@click="openPlan\(data\)"/,
  )
  assert.ok(pricesSection < assignedFeatureSetsSection)
  assert.ok(pricesSection < overridesSection)
})

test('catalog notice uses the theme-aware information tokens for readable contrast', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  const noticeStyles = component.slice(
    component.indexOf('.catalog-notice {'),
    component.indexOf('.tab-count {'),
  )

  assert.match(noticeStyles, /border-bottom:\s*1px solid var\(--app-info-border\)/)
  assert.match(noticeStyles, /background:\s*var\(--app-info-background\)/)
  assert.match(noticeStyles, /color:\s*var\(--app-info-color\)/)
  assert.match(noticeStyles, /\.catalog-notice \.pi\s*\{\s*color:\s*var\(--app-info-color\)/)
})

test('catalog tabs show all sections, connect the active tab to its panel, and scroll only on narrow screens', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  const spanish = JSON.parse(
    await readFile(new URL('../../../core/locales/es.json', import.meta.url), 'utf8'),
  )
  const english = JSON.parse(
    await readFile(new URL('../../../core/locales/en.json', import.meta.url), 'utf8'),
  )
  const tabValues = [...component.matchAll(/<Tab value="([^"]+)"/g)].map((match) => match[1])
  const panelValues = [...component.matchAll(/<TabPanel value="([^"]+)"/g)].map((match) => match[1])
  const tabsStyles = component.slice(
    component.indexOf('.catalog-tabs :deep(.p-tablist)'),
    component.indexOf('</style>'),
  )

  assert.deepEqual(
    [spanish.Features, spanish['Feature sets'], spanish.Plans],
    ['Reglas', 'Paquetes', 'Planes'],
  )
  assert.deepEqual(
    [english.Features, english['Feature sets'], english.Plans],
    ['Features', 'Feature sets', 'Plans'],
  )
  assert.deepEqual(tabValues, ['features', 'packages', 'plans'])
  assert.deepEqual(panelValues, tabValues)
  assert.equal(spanish['Rule catalog sections'], 'Secciones del catálogo de reglas')
  assert.equal(english['Rule catalog sections'], 'Rule catalog sections')
  assert.match(
    component,
    /<Tabs v-model:value="activeTab" class="catalog-tabs" :show-navigators="false">/,
  )
  assert.match(component, /<TabList :aria-label="t\('Rule catalog sections'\)">/)
  assert.match(component, /<Tab value="features"[\s\S]*?t\('Features'\)/)
  assert.match(component, /<Tab value="packages"[\s\S]*?t\('Feature sets'\)/)
  assert.match(component, /<Tab value="plans"[\s\S]*?t\('Plans'\)/)
  assert.match(tabsStyles, /\.p-tab\.p-tab-active/)
  assert.match(tabsStyles, /margin:\s*4px 0 -1px/)
  assert.match(tabsStyles, /@media\s*\(max-width:\s*650px\)/)
  assert.match(tabsStyles, /width:\s*max-content/)
  assert.match(tabsStyles, /overflow-x:\s*auto/)
})

test('a disabled catalog endpoint is surfaced as a not-found API state', async (context) => {
  const previousFetch = globalThis.fetch
  context.after(() => {
    globalThis.fetch = previousFetch
  })
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'Not found.' }, { status: 404 }),
  )
  await assert.rejects(
    catalog.features(),
    (error) => error instanceof ApiError && error.status === 404,
  )
})

test('numeric rule editors remain empty until a value is entered and preserve explicit zero', () => {
  assert.equal(defaultRuleValue('number'), null)
  assert.equal(defaultRuleValue('duration'), null)
  assert.equal(normalizeRuleValue(null, 'number'), null)
  assert.equal(normalizeRuleValue('', 'number'), null)
  assert.equal(normalizeRuleValue('   ', 'number'), null)
  assert.equal(isValidRuleValue(null, 'number'), false)
  assert.equal(isValidRuleValue('', 'number'), false)
  assert.equal(isValidRuleValue('   ', 'number'), false)
  assert.equal(isValidRuleValue(0, 'number'), true)
  assert.equal(normalizeRuleValue(0, 'number'), 0)
  assert.equal(normalizeRuleValue(false, 'boolean'), false)
  assert.equal(isValidRuleValue(0, 'duration'), false)
  assert.equal(isValidRuleValue(3, 'duration'), true)
})

test('plan form requires a unique access priority distinct from display order', async () => {
  const component = await readFile(
    new URL('../views/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  assert.match(component, /v-model="planForm\.access_priority"/)
  assert.match(component, /v-model="planForm\.sort_order"/)
  assert.match(component, /:disabled="!canSavePlan"/)
  assert.match(component, /Another active plan already uses this access priority\./)
  assert.match(component, /:max="2147483647"/)
  assert.match(component, /:disabled="!canSavePackageRule"/)
  assert.match(component, /:disabled="!canSavePlanFeature\(data\)"/)
})

test('access priority matches the signed PostgreSQL integer boundary', () => {
  assert.equal(isValidAccessPriority(2147483647), true)
  assert.equal(isValidAccessPriority(2147483648), false)
  assert.equal(isValidAccessPriority('2147483647'), true)
  assert.equal(isValidAccessPriority('2147483648'), false)
})
