import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  catalogQuery,
  catalogService,
  formatPrice,
  setCatalogIdentity,
  templateForCheckoutReturn,
} from '@/shared/services/catalog.js'

test('encodes search values and all selected tags without query injection', () => {
  const query = new URLSearchParams(
    catalogQuery({
      q: 'studio&tier=free',
      tier: 'premium',
      tags: ['minimal', 'responsive'],
      page: 2,
      unknown: 'ignored',
    }),
  )

  assert.equal(query.get('q'), 'studio&tier=free')
  assert.equal(query.get('tier'), 'premium')
  assert.deepEqual(query.getAll('tags[]'), ['minimal', 'responsive'])
  assert.equal(query.get('page'), '2')
  assert.equal(query.has('unknown'), false)
})

test('omits empty optional filters', () => {
  assert.equal(catalogQuery({ q: '', category: null, tags: [] }), '')
})

test('reuses in-flight catalog requests and caches each filter, page, and page size', async (context) => {
  const marker = randomUUID()
  const requestedUrls = []
  context.mock.method(globalThis, 'fetch', async (url) => {
    requestedUrls.push(url)
    return Response.json({ data: [{ slug: marker }], meta: { current_page: 2 } })
  })
  const filters = {
    q: marker,
    category: 'landing-pages',
    tags: ['minimal', 'responsive'],
    page: 2,
    per_page: 12,
  }

  const [first, duplicate] = await Promise.all([
    catalogService.list(filters),
    catalogService.list({ ...filters, tags: [...filters.tags] }),
  ])
  const cached = await catalogService.list(filters)

  assert.equal(requestedUrls.length, 1)
  assert.equal(first.data[0].slug, marker)
  assert.equal(duplicate.data[0].slug, marker)
  assert.equal(cached.data[0].slug, marker)

  await catalogService.list({ ...filters, page: 3 })
  await catalogService.list({ ...filters, per_page: 24 })
  await catalogService.list({ ...filters, tier: 'premium' })
  assert.equal(requestedUrls.length, 4)
})

test('returns expired catalog data immediately and updates it after background revalidation', async (context) => {
  const marker = randomUUID()
  let now = 1_000_000
  let requestCount = 0
  let resolveRefresh
  context.mock.method(Date, 'now', () => now)
  context.mock.method(globalThis, 'fetch', async () => {
    requestCount++
    if (requestCount === 1) return Response.json({ data: [{ version: 'cached' }] })
    return new Promise((resolve) => {
      resolveRefresh = resolve
    })
  })
  const filters = { q: 'stale-' + marker, page: 1, per_page: 6 }

  assert.equal((await catalogService.list(filters)).data[0].version, 'cached')
  now += 10 * 60 * 1000

  let resolveRevalidated
  const revalidated = new Promise((resolve) => {
    resolveRevalidated = resolve
  })
  const stale = await catalogService.list(filters, { onRevalidated: resolveRevalidated })
  assert.equal(stale.data[0].version, 'cached')
  assert.equal(requestCount, 2)

  resolveRefresh(Response.json({ data: [{ version: 'fresh' }] }))
  assert.equal((await revalidated).data[0].version, 'fresh')
})

test('separates personalized catalog responses and remembered cards by user', async (context) => {
  context.after(() => setCatalogIdentity(null))
  const marker = randomUUID()
  const requestedUsers = []
  context.mock.method(globalThis, 'fetch', async (url) => {
    const userId = requestedUsers.length < 2 ? 'buyer-a' : 'buyer-b'
    requestedUsers.push(userId)
    const template = { slug: marker, catalog_access: userId }
    const isList = new URL(url, 'http://local').pathname === '/api/v1/public/templates'
    return Response.json({ data: isList ? [template] : template })
  })
  const filters = { q: 'identity-' + marker, page: 1, per_page: 6 }

  setCatalogIdentity('buyer-a')
  assert.equal((await catalogService.list(filters)).data[0].catalog_access, 'buyer-a')
  assert.equal((await catalogService.detail(marker)).data.catalog_access, 'buyer-a')
  catalogService.rememberCard({ slug: marker, catalog_access: 'purchased' })

  setCatalogIdentity('buyer-b')
  assert.equal((await catalogService.list(filters)).data[0].catalog_access, 'buyer-b')
  assert.equal((await catalogService.detail(marker)).data.catalog_access, 'buyer-b')
  assert.equal(catalogService.peekCard(marker), null)
  catalogService.rememberCard({ slug: marker, catalog_access: 'included' })

  setCatalogIdentity('buyer-a')
  assert.equal((await catalogService.list(filters)).data[0].catalog_access, 'buyer-a')
  assert.equal((await catalogService.detail(marker)).data.catalog_access, 'buyer-a')
  assert.equal(catalogService.peekCard(marker).catalog_access, 'purchased')
  assert.deepEqual(requestedUsers, ['buyer-a', 'buyer-a', 'buyer-b', 'buyer-b'])
  setCatalogIdentity(null)
})

test('keeps experience responses separate by language', async (context) => {
  const marker = randomUUID()
  const requestedUrls = []
  context.mock.method(globalThis, 'fetch', async (url) => {
    requestedUrls.push(url)
    return Response.json({
      data: {
        template: { slug: marker },
        locale: new URL(url, 'http://local').searchParams.get('locale'),
      },
    })
  })

  const spanish = await catalogService.experience(marker, 'es')
  const english = await catalogService.experience(marker, 'en')
  const spanishAgain = await catalogService.experience(marker, 'es')

  assert.equal(requestedUrls.length, 2)
  assert.equal(spanish.data.locale, 'es')
  assert.equal(english.data.locale, 'en')
  assert.equal(spanishAgain.data.locale, 'es')
})

test('validates a deep-linked template by slug independently of the current catalog page', async (context) => {
  const firstPage = Array.from({ length: 12 }, (_, index) => ({ slug: `template-${index + 1}` }))
  const returned = templateForCheckoutReturn(firstPage, 'template-on-page-two')
  assert.deepEqual(returned, { slug: 'template-on-page-two' })
  assert.equal(templateForCheckoutReturn(firstPage, 'https://external.example'), null)

  let requestedUrl = ''
  context.mock.method(globalThis, 'fetch', async (url) => {
    requestedUrl = url
    return Response.json({ data: { slug: returned.slug, name: 'Second page template' } })
  })
  const detail = await catalogService.detail(returned.slug)
  const view = await readFile(
    new URL('../../features/landing/views/CatalogView.vue', import.meta.url),
    'utf8',
  )

  assert.equal(requestedUrl, '/api/v1/public/templates/template-on-page-two')
  assert.equal(detail.data.name, 'Second page template')
  assert.match(view, /watch\(\s*\(\) => route\.query\.template/)
  assert.match(view, /templateForCheckoutReturn\(\[\], slug\)/)
  assert.match(view, /currentTemplateSlug\(\) === requested\.slug/)
  assert.match(view, /saveCollectionState\(requested\.slug, event\)/)
  assert.match(view, /restoreCollection\(previous\)/)
  assert.match(view, /consumeCheckoutConfirmation\(returnPath\)/)
  assert.match(view, /checkoutConfirmation/)
})

test('formats integer minor units using the currency exponent', () => {
  assert.equal(formatPrice({ amount_minor: 4900, currency: 'USD' }), 'US$ 49.00')
  assert.equal(formatPrice({ amount_minor: 4900, currency: 'JPY' }), '¥4,900')
})

test('shows unavailable pricing for invalid or unsafe price values', () => {
  for (const price of [
    null,
    { amount_minor: -1, currency: 'USD' },
    { amount_minor: 10.5, currency: 'USD' },
    { amount_minor: 100, currency: '<x>' },
    { amount_minor: Number.MAX_SAFE_INTEGER + 1, currency: 'USD' },
  ]) {
    assert.equal(formatPrice(price), 'Pricing unavailable')
  }
})

test('loads public plans from the catalog endpoint using the selected locale', async (context) => {
  let requestedUrl = ''
  let requestOptions = null
  context.mock.method(globalThis, 'fetch', async (url, options) => {
    requestedUrl = url
    requestOptions = options
    return Response.json({ data: [] })
  })

  await catalogService.plans('en')

  assert.equal(requestedUrl, '/api/v1/public/plans?locale=en')
  assert.equal(requestOptions.credentials, 'include')
})

test('reads public plan catalog availability from the backend without a frontend flag', async (context) => {
  let requestedUrl = ''
  context.mock.method(globalThis, 'fetch', async (url) => {
    requestedUrl = url
    return Response.json({ available: false })
  })

  const response = await catalogService.planAvailability()

  assert.equal(requestedUrl, '/api/v1/public/plans/availability')
  assert.deepEqual(response, { available: false })
})
