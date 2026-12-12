import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  planBenefitIncluded,
  planBenefitItems,
  planBenefitValue,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceValue,
  planPriceState,
  planPricingState,
} from './planPricing.js'

function translate(key, values = {}) {
  const labels = { day: 'day', days: 'days' }
  return Object.entries(values).reduce(
    (value, [name, replacement]) => value.replaceAll(`{${name}}`, replacement),
    labels[key] || key,
  )
}

test('pricing page has explicit loading, empty, error and ready states', () => {
  assert.equal(
    planPricingState({ loading: true, error: false, available: null, plans: [] }),
    'loading',
  )
  assert.equal(
    planPricingState({ loading: false, error: true, available: true, plans: [] }),
    'error',
  )
  assert.equal(
    planPricingState({ loading: false, error: false, available: false, plans: [] }),
    'unavailable',
  )
  assert.equal(
    planPricingState({ loading: false, error: false, available: true, plans: [] }),
    'empty',
  )
  assert.equal(
    planPricingState({
      loading: false,
      error: false,
      available: true,
      plans: [{ key: 'catalog_plan' }],
    }),
    'ready',
  )
})

test('price status distinguishes confirmed rows, pending price and the free reference', () => {
  assert.equal(planPriceState({ prices: [{ currency: 'PEN' }] }), 'confirmed')
  assert.equal(planPriceState({ price_state: 'free_reference', prices: [] }), 'free_reference')
  assert.equal(planPriceState({ price_state: 'pending', prices: [] }), 'pending')
})

test('free plan price omits unnecessary decimal digits while preserving currency selection', () => {
  assert.equal(planPriceValue({ amount_minor: 0, currency: 'PEN' }, 'es'), 'S/ 0')
  assert.equal(planPriceValue({ amount_minor: 0, currency: 'USD' }, 'en'), 'US$ 0')
})

test('template-sensitive plan rules are shown as plan maxima', () => {
  assert.equal(
    planBenefitValue(
      {
        key: 'max_images',
        value: 20,
        value_type: 'number',
        value_scope: 'plan_maximum',
        requires_template_capability: true,
      },
      'en',
      translate,
    ),
    '20 images',
  )
})

test('benefit cards omit false and zero values while preserving FREE publication limits', () => {
  const freePlan = {
    key: 'free',
    benefits: [
      { key: 'max_custom_subdomains', value_type: 'number', value: 0, included: true },
      { key: 'premium_templates_quota', value_type: 'number', value: 0, included: true },
      {
        key: 'premium_templates_preview',
        value_type: 'boolean',
        value: true,
        included: true,
        label: 'Premium template preview',
      },
      { key: 'premium_templates_unlimited', value_type: 'boolean', value: false, included: false },
      {
        key: 'remove_watermark',
        value_type: 'boolean',
        value: false,
        included: false,
        label: 'No watermark',
      },
      { key: 'permanent_publications', value_type: 'boolean', value: false, included: false },
      { key: 'page_lifetime_value', value_type: 'number', value: 48, included: true },
    ],
  }
  const items = planBenefitItems(freePlan, 'en', translate)

  assert.deepEqual(
    items.map(({ text }) => text),
    ['Premium template preview', 'Published with a watermark', 'Published for 2 days'],
  )
  assert.equal(planBenefitIncluded(freePlan.benefits[0]), false)
  assert.equal(planBenefitIncluded(freePlan.benefits[1]), false)
  assert.equal(planBenefitValue(freePlan.benefits[0], 'en', translate), '')
})

test('benefit cards use catalog quantities and combine music limits into one line', () => {
  const items = planBenefitItems(
    {
      benefits: [
        { key: 'max_active_pages', value_type: 'number', value: 3, included: true },
        { key: 'max_images', value_type: 'number', value: 6, included: true },
        { key: 'max_custom_subdomains', value_type: 'number', value: 2, included: true },
        { key: 'music_enabled', value_type: 'boolean', value: true, included: true },
        { key: 'max_music_files', value_type: 'number', value: 1, included: true },
        { key: 'max_music_size_mb', value_type: 'number', value: 5, included: true },
        { key: 'premium_templates_quota', value_type: 'number', value: 2, included: true },
      ],
    },
    'en',
    translate,
  )

  assert.deepEqual(
    items.map(({ text }) => text),
    [
      '3 active pages',
      '6 images per page',
      '2 custom subdomains',
      'Music: 1 file up to 5 MB',
      '2 premium templates per period',
    ],
  )
})

test('billing periods are presented without inferring auto-renewal', () => {
  assert.equal(planBillingModeLabel('prepaid_pass', translate), 'Prepaid pass')
  assert.equal(planBillingModeLabel('auto_renew', translate), 'Auto-renewing subscription')
  assert.equal(planBillingModeLabel('one_time', translate), 'One-time payment')
  assert.equal(planPeriodLabel({ period_days: 30 }, 'en', translate), 'For 30 days')
  assert.equal(planPeriodLabel({ period_days: null }, 'en', translate), '')
})

test('pricing page uses the live catalog, payment flows and responsive grid', async () => {
  const view = await readFile(new URL('../views/PlanPricingView.vue', import.meta.url), 'utf8')
  const landing = await readFile(new URL('../views/LandingView.vue', import.meta.url), 'utf8')
  const layout = await readFile(
    new URL('../../../layouts/PublicLayout.vue', import.meta.url),
    'utf8',
  )
  const header = await readFile(new URL('../components/PublicHeader.vue', import.meta.url), 'utf8')
  const footer = await readFile(new URL('../components/PublicFooter.vue', import.meta.url), 'utf8')
  const promo = await readFile(new URL('../components/HomePlansPromo.vue', import.meta.url), 'utf8')
  const router = await readFile(new URL('../../../router.js', import.meta.url), 'utf8')

  assert.match(view, /v-for="plan in plans"/)
  assert.match(view, /pricing-grid--subscriptions/)
  assert.doesNotMatch(
    view,
    /pricing-mode-selector|commercialMode|catalogService\.individualProducts|page_package|page_addon/,
  )
  assert.match(view, /v-for="benefit in benefitItems\(plan\)"/)
  assert.match(view, /planDescription\(plan\)/)
  assert.match(view, /:class="plan\.icon"/)
  assert.match(view, /v-if="plan\.is_recommended"/)
  assert.match(view, /pricing-card--recommended': plan\.is_recommended/)
  assert.doesNotMatch(view, /pi-times-circle|planIcon\(plan\)|plan\.badge/)
  assert.match(view, /t\('pricing\.manualRenewal'\)/)
  assert.match(view, /@media \(max-width: 1279px\)/)
  assert.match(view, /@media \(max-width: 767px\)/)
  assert.match(view, /await props\.loadPlanAvailability\(\)/)
  assert.match(view, /:key="price\.id"/)
  assert.match(view, /isCardCheckoutAvailable\(price\)/)
  assert.match(view, /checkoutServiceStart\(/)
  assert.match(view, /t\('Card checkout is not available for this price yet\.'\)/)
  assert.doesNotMatch(view, /paymentMethods:\s*\{[^}]*yape:\s*true/s)
  assert.match(landing, /<section\s+v-if="plansAvailable"\s+id="plans"[^>]*>\s*<HomePlansPromo/)
  assert.match(promo, /<RouterLink[^>]*to="\/pricing"/)
  assert.match(layout, /catalogService\s*\.planAvailability\(\)/)
  assert.match(header, /v-if="plansAvailable" to="\/pricing"/)
  assert.match(footer, /v-if="plansAvailable" to="\/pricing"/)
  assert.doesNotMatch(promo, /['"](?:gold|platinum)['"]/i)
  assert.match(router, /path: '\/pricing'/)
})
