import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalogQuery, catalogService, formatPrice } from '../src/services/catalog.js'

test('encodes search values and all selected tags without query injection', () => {
  const query = new URLSearchParams(catalogQuery({ q: 'studio&tier=free', tier: 'premium', tags: ['minimal', 'responsive'], page: 2, unknown: 'ignored' }))

  assert.equal(query.get('q'), 'studio&tier=free')
  assert.equal(query.get('tier'), 'premium')
  assert.deepEqual(query.getAll('tags[]'), ['minimal', 'responsive'])
  assert.equal(query.get('page'), '2')
  assert.equal(query.has('unknown'), false)
})

test('omits empty optional filters', () => {
  assert.equal(catalogQuery({ q: '', category: null, tags: [] }), '')
})

test('formats integer minor units using the currency exponent', () => {
  assert.equal(formatPrice({ amount_minor: 4900, currency: 'USD' }), '$49.00')
  assert.equal(formatPrice({ amount_minor: 4900, currency: 'JPY' }), '¥4,900')
})

test('shows unavailable pricing for invalid or unsafe price values', () => {
  for (const price of [null, { amount_minor: -1, currency: 'USD' }, { amount_minor: 10.5, currency: 'USD' }, { amount_minor: 100, currency: '<x>' }, { amount_minor: Number.MAX_SAFE_INTEGER + 1, currency: 'USD' }]) {
    assert.equal(formatPrice(price), 'Pricing unavailable')
  }
})

test('loads public plans from the catalog endpoint using the selected locale', async context => {
  let requestedUrl = ''
  let requestOptions = null
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requestedUrl = url
    requestOptions = options
    return Response.json({ data: [] })
  })

  await catalogService.plans('en')

  assert.equal(requestedUrl, '/api/v1/plans?locale=en')
  assert.equal(requestOptions.credentials, 'include')
})

test('reads public plan catalog availability from the backend without a frontend flag', async context => {
  let requestedUrl = ''
  context.mock.method(globalThis, 'fetch', async url => {
    requestedUrl = url
    return Response.json({ available: false })
  })

  const response = await catalogService.planAvailability()

  assert.equal(requestedUrl, '/api/v1/plans/availability')
  assert.deepEqual(response, { available: false })
})

