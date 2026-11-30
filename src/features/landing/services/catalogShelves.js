import { catalogService } from '@/shared/services/catalog.js'

export async function loadCatalogCategories() {
  const first = await catalogService.categories()
  const categories = [...first.data]
  for (let page = 2; page <= first.meta?.last_page; page++) {
    const result = await catalogService.categories(page)
    categories.push(...result.data)
  }
  return categories
}

export async function loadCatalogShelves(categories, isCurrent) {
  const shelves = new Array(categories.length)
  let cursor = 0
  // Keep preview requests bounded even when the taxonomy grows.
  await Promise.all(
    Array.from({ length: Math.min(4, categories.length) }, async () => {
      while (cursor < categories.length && isCurrent()) {
        const index = cursor++
        const { slug } = categories[index]
        try {
          const result = await catalogService.list({ category: slug, per_page: 8, sort: 'latest' })
          shelves[index] = { slug, templates: result.data, failed: false }
        } catch {
          shelves[index] = { slug, templates: [], failed: true }
        }
      }
    }),
  )
  return shelves
}
