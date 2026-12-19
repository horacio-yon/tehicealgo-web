import { api } from '@/core/api.js'

export const CATALOG_CACHE_TTL_MS = 60_000

const MAX_CACHE_ENTRIES = 120
const publicCache = new Map()
const inFlight = new Map()
const cardPreviews = new Map()
let catalogIdentity = 'public'

function cacheKey(kind, value) {
  const scope = ['list', 'detail'].includes(kind) ? catalogIdentity : 'public'
  return `${kind}:${scope}:${value}`
}

export function setCatalogIdentity(userId) {
  catalogIdentity = userId === null || userId === undefined ? 'public' : `user:${userId}`
}

function readCache(key) {
  const entry = publicCache.get(key)
  if (!entry) return null
  publicCache.delete(key)
  publicCache.set(key, entry)
  return entry
}

function writeCache(key, value) {
  publicCache.delete(key)
  publicCache.set(key, { value, expiresAt: Date.now() + CATALOG_CACHE_TTL_MS })
  while (publicCache.size > MAX_CACHE_ENTRIES) publicCache.delete(publicCache.keys().next().value)
}

function requestPublicData(key, fetcher) {
  const existing = inFlight.get(key)
  if (existing) return existing

  const request = Promise.resolve()
    .then(fetcher)
    .then((value) => {
      writeCache(key, value)
      return value
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key)
    })
  inFlight.set(key, request)
  return request
}

function cachedPublicRequest(key, fetcher, { onRevalidated } = {}) {
  const entry = readCache(key)
  if (!entry) return requestPublicData(key, fetcher)

  if (entry.expiresAt <= Date.now()) {
    void requestPublicData(key, fetcher)
      .then((value) => onRevalidated?.(value))
      .catch(() => {})
  }

  return Promise.resolve(entry.value)
}

function peekPublicData(key) {
  return readCache(key)?.value ?? null
}

function rememberPreview(template) {
  if (!template || typeof template.slug !== 'string') return
  const key = `${catalogIdentity}:${template.slug}`
  cardPreviews.delete(key)
  cardPreviews.set(key, template)
  while (cardPreviews.size > MAX_CACHE_ENTRIES)
    cardPreviews.delete(cardPreviews.keys().next().value)
}

export function catalogQuery(filters = {}) {
  const query = new URLSearchParams()
  for (const key of ['q', 'category', 'tier', 'sort', 'page', 'per_page']) {
    if (filters[key] !== undefined && filters[key] !== null && filters[key] !== '')
      query.set(key, filters[key])
  }
  for (const tag of filters.tags || []) query.append('tags[]', tag)
  return query.toString()
}

export function templateForCheckoutReturn(templates, slug) {
  if (typeof slug !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null

  return templates.find((template) => template.slug === slug) || { slug }
}

function withoutPurchaseOffers(response) {
  if (!response?.data || typeof response.data !== 'object') return response
  const experience = { ...response.data }
  delete experience.purchase_offers
  return { ...response, data: experience }
}

export const catalogService = {
  list: (filters, options) => {
    const query = catalogQuery(filters)
    return cachedPublicRequest(
      cacheKey('list', query),
      () => api('/api/v1/public/templates?' + query),
      options,
    )
  },
  peekList: (filters) => peekPublicData(cacheKey('list', catalogQuery(filters))),
  detail: (slug, options) => {
    const key = cacheKey('detail', slug)
    return cachedPublicRequest(
      key,
      () => api('/api/v1/public/templates/' + encodeURIComponent(slug)),
      options,
    )
  },
  peekDetail: (slug) => peekPublicData(cacheKey('detail', slug)),
  rememberCard: rememberPreview,
  peekCard: (slug) => cardPreviews.get(`${catalogIdentity}:${slug}`) ?? null,
  experience: (slug, locale = 'es', options) => {
    const selectedLocale = locale === 'en' ? 'en' : 'es'
    const key = cacheKey('experience', JSON.stringify([slug, selectedLocale]))
    return cachedPublicRequest(
      key,
      async () =>
        withoutPurchaseOffers(
          await api(
            '/api/v1/public/templates/' +
              encodeURIComponent(slug) +
              '/experience?locale=' +
              encodeURIComponent(selectedLocale),
          ),
        ),
      options,
    )
  },
  peekExperience: (slug, locale = 'es') =>
    peekPublicData(cacheKey('experience', JSON.stringify([slug, locale === 'en' ? 'en' : 'es']))),
  purchaseOffers: (slug, selection = {}) => {
    const params = new URLSearchParams()
    const currency = String(selection.currency || '').toUpperCase()
    if (/^[A-Z]{3}$/.test(currency)) params.set('selected_currency', currency)
    const productIds = [...new Set((selection.selectedAddonProductIds || []).map(Number))]
      .filter((id) => Number.isSafeInteger(id) && id > 0)
      .sort((left, right) => left - right)
    for (const id of productIds) params.append('selected_addon_product_ids[]', String(id))
    const query = params.toString()
    return api(
      '/api/v1/public/templates/' +
        encodeURIComponent(slug) +
        '/purchase-offers' +
        (query ? `?${query}` : ''),
      {
        cache: 'no-store',
      },
    )
  },
  planAvailability: () => api('/api/v1/public/plans/availability'),
  plans: (locale = 'es') => api('/api/v1/public/plans?locale=' + encodeURIComponent(locale)),
  individualProducts: (locale = 'es') =>
    api('/api/v1/public/individual-products?locale=' + encodeURIComponent(locale)),
  categories: (page = 1, options) => {
    const selectedPage = Number.isSafeInteger(Number(page)) && Number(page) > 0 ? Number(page) : 1
    const key = cacheKey('categories', selectedPage)
    return cachedPublicRequest(
      key,
      () => api('/api/v1/public/categories?per_page=48&page=' + selectedPage),
      options,
    )
  },
  peekCategories: (page = 1) =>
    peekPublicData(cacheKey('categories', Number.isSafeInteger(Number(page)) ? Number(page) : 1)),
  tags: (options) =>
    cachedPublicRequest('tags:per_page=48', () => api('/api/v1/public/tags?per_page=48'), options),
  peekTags: () => peekPublicData('tags:per_page=48'),
}

export function formatPrice(price, language = 'en-US') {
  if (
    !price ||
    !Number.isSafeInteger(price.amount_minor) ||
    price.amount_minor < 0 ||
    !/^[A-Z]{3}$/.test(price.currency)
  )
    return 'Pricing unavailable'
  try {
    const symbol = { PEN: 'S/', USD: 'US$' }[price.currency]
    if (symbol) {
      const amount = BigInt(price.amount_minor)
      const whole = new Intl.NumberFormat(language).format(amount / 100n)
      const fraction = new Intl.NumberFormat(language, {
        minimumIntegerDigits: 2,
        useGrouping: false,
      }).format(amount % 100n)
      const separator = new Intl.NumberFormat(language)
        .formatToParts(1.1)
        .find((part) => part.type === 'decimal').value
      return `${symbol} ${whole}${separator}${fraction}`
    }
    const formatter = new Intl.NumberFormat(language, {
      style: 'currency',
      currency: price.currency,
    })
    const digits = formatter.resolvedOptions().maximumFractionDigits
    return formatter.format(price.amount_minor / 10 ** digits)
  } catch {
    return 'Pricing unavailable'
  }
}
