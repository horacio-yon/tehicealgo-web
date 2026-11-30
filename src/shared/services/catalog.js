import { api } from '@/core/api.js'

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

export const catalogService = {
  list: (filters) => api('/api/v1/templates?' + catalogQuery(filters)),
  detail: (slug) => api('/api/v1/templates/' + encodeURIComponent(slug)),
  experience: (slug, locale = 'es') =>
    api(
      '/api/v1/templates/' +
        encodeURIComponent(slug) +
        '/experience?locale=' +
        encodeURIComponent(locale),
    ),
  planAvailability: () => api('/api/v1/plans/availability'),
  plans: (locale = 'es') => api('/api/v1/plans?locale=' + encodeURIComponent(locale)),
  categories: (page = 1) => api('/api/v1/categories?per_page=48&page=' + page),
  tags: () => api('/api/v1/tags?per_page=48'),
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
