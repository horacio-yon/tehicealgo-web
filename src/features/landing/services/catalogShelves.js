import { catalogService } from '@/shared/services/catalog.js'

export async function loadCatalogCategories(onRevalidated) {
  const refreshCategories = () => {
    if (!onRevalidated) return
    void loadCatalogCategories()
      .then(onRevalidated)
      .catch(() => {})
  }
  const first = await catalogService.categories(1, { onRevalidated: refreshCategories })
  const categories = [...first.data]
  for (let page = 2; page <= first.meta?.last_page; page++) {
    const result = await catalogService.categories(page, { onRevalidated: refreshCategories })
    categories.push(...result.data)
  }
  return categories
}

export function peekCatalogCategories() {
  const first = catalogService.peekCategories(1)
  if (!first) return null

  const categories = [...first.data]
  for (let page = 2; page <= first.meta?.last_page; page++) {
    const result = catalogService.peekCategories(page)
    if (!result) return null
    categories.push(...result.data)
  }
  return categories
}

export function peekCatalogShelves(categories) {
  if (!categories?.length) return null
  const shelves = categories.map(({ slug }) => {
    const result = catalogService.peekList({ category: slug, per_page: 8, sort: 'latest' })
    return result ? { slug, templates: result.data, failed: false } : null
  })
  return shelves.every(Boolean) ? shelves : null
}

export async function loadCatalogShelves(categories, isCurrent, onShelfUpdated) {
  const shelves = new Array(categories.length)
  let cursor = 0
  // Keep preview requests bounded even when the taxonomy grows.
  await Promise.all(
    Array.from({ length: Math.min(4, categories.length) }, async () => {
      while (cursor < categories.length && isCurrent()) {
        const index = cursor++
        const { slug } = categories[index]
        try {
          const result = await catalogService.list(
            { category: slug, per_page: 8, sort: 'latest' },
            { onRevalidated: (fresh) => isCurrent() && onShelfUpdated?.(slug, fresh.data) },
          )
          shelves[index] = { slug, templates: result.data, failed: false }
        } catch {
          shelves[index] = { slug, templates: [], failed: true }
        }
      }
    }),
  )
  return shelves
}
