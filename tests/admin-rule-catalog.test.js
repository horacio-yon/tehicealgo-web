import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  adminRuleCatalogService as catalog,
  defaultRuleValue,
  isValidAccessPriority,
  isValidRuleValue,
  normalizeRuleValue,
} from '../src/services/adminRuleCatalog.js'
import { ApiError } from '../src/services/api.js'
import { readFile } from 'node:fs/promises'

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
  await catalog.savePrice(12, null, {
    currency: 'PEN',
    amount_minor: 0,
    billing_mode: 'one_time',
    period_days: null,
    credits_included: null,
    is_active: false,
    is_confirmed: false,
  })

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
    ],
  )
  assert.equal(apiRequests[5].options.method, 'PUT')
  assert.deepEqual(JSON.parse(apiRequests[5].options.body), { operation: 'remove' })
  assert.deepEqual(JSON.parse(apiRequests[6].options.body), { sort_order: 2 })
  assert.deepEqual(JSON.parse(apiRequests[7].options.body), {
    currency: 'PEN',
    amount_minor: 0,
    billing_mode: 'one_time',
    period_days: null,
    credits_included: null,
    is_active: false,
    is_confirmed: false,
  })
  assert.equal(apiRequests[5].options.headers['X-XSRF-TOKEN'], 'admin-catalog-token')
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
    new URL('../src/components/AdminRuleCatalogView.vue', import.meta.url),
    'utf8',
  )
  assert.match(component, /failure\?\.status === 404/)
  assert.match(component, /ADMIN_RULE_CATALOG_ENABLED/)
  assert.doesNotMatch(component, /checkout\.methods|createCheckout|paymentGateway|Buy now/i)
})

test('Spanish catalog copy has no replacement characters in words or malformed punctuation', async () => {
  const locale = JSON.parse(
    await readFile(new URL('../src/locales/es.json', import.meta.url), 'utf8'),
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
    new URL('../src/components/AdminRuleCatalogView.vue', import.meta.url),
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
    new URL('../src/components/AdminRuleCatalogView.vue', import.meta.url),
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
    new URL('../src/components/AdminRuleCatalogView.vue', import.meta.url),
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
