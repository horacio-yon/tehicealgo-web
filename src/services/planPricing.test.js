import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  planBenefitValue,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceState,
  planPricingState,
} from './planPricing.js'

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
      plans: [{ key: 'data_plan' }],
    }),
    'ready',
  )
})

test('price status distinguishes confirmed rows, pending price and the free reference', () => {
  assert.equal(planPriceState({ prices: [{ currency: 'PEN' }] }), 'confirmed')
  assert.equal(planPriceState({ price_state: 'free_reference', prices: [] }), 'free_reference')
  assert.equal(planPriceState({ price_state: 'pending', prices: [] }), 'pending')
})

test('template-sensitive plan rules are shown as plan maxima', () => {
  const translate = (key) => key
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
    'Up to 20 images',
  )
  assert.equal(
    planBenefitValue(
      {
        key: 'custom_music',
        value: true,
        value_type: 'boolean',
        requires_template_capability: true,
      },
      'en',
      translate,
    ),
    'On supported templates',
  )
})

test('billing modes and periods use stored values without inferring a billing cadence', () => {
  const translate = (key) => key
  assert.equal(planBillingModeLabel('prepaid_pass', translate), 'Prepaid pass')
  assert.equal(planBillingModeLabel('auto_renew', translate), 'Auto-renewing subscription')
  assert.equal(planBillingModeLabel('one_time', translate), 'One-time payment')
  assert.equal(planPeriodLabel({ period_days: 30 }, 'en', translate), 'Period: 30 days')
  assert.equal(planPeriodLabel({ period_days: null }, 'en', translate), '')
})

test('pricing view gates card checkout on backend methods and landing links to dynamic plans', async () => {
  const view = await readFile(new URL('../components/PlanPricingView.vue', import.meta.url), 'utf8')
  const landing = await readFile(new URL('../components/LandingView.vue', import.meta.url), 'utf8')
  const router = await readFile(new URL('../router.js', import.meta.url), 'utf8')

  assert.match(view, /v-for="plan in plans"/)
  assert.match(view, /state === 'unavailable'/)
  assert.match(view, /catalogService\.planAvailability\(\)/)
  assert.match(view, /:key="price\.id"/)
  assert.match(view, /isCardCheckoutAvailable\(price\)/)
  assert.match(view, /checkoutServiceStart\(/)
  assert.match(view, /t\('Card checkout is not available for this price yet\.'\)/)
  assert.doesNotMatch(view, /paymentMethods:\s*\{[^}]*yape:\s*true/s)
  assert.match(landing, /href="\/pricing"/)
  assert.match(landing, /v-if="plansAvailable" href="\/pricing"/)
  assert.match(landing, /catalogService\.planAvailability\(\)/)
  assert.doesNotMatch(landing, /\['Gold','Platinum'\]/)
  assert.match(router, /path: '\/pricing'/)
})
