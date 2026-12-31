import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyPublicSeo,
  buildSpaNoindexHeaders,
  buildPublicSitemapXml,
  localizedPublicPath,
  normalizePublicSiteOrigin,
  PUBLIC_SEO_CONTENT,
  publicSeoForRoute,
  robotsDirectiveForRoute,
  SPA_NOINDEX_ROUTE_PATHS,
} from './publicSeo.js'

class FakeElement {
  constructor(tagName, ownerDocument) {
    this.tagName = tagName.toLowerCase()
    this.ownerDocument = ownerDocument
    this.dataset = {}
    this.attributes = {}
    this.content = ''
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value)
  }

  removeAttribute(name) {
    delete this.attributes[name]
    if (name === 'hreflang') delete this.hreflang
  }

  remove() {
    this.ownerDocument.elements = this.ownerDocument.elements.filter((element) => element !== this)
  }
}

class FakeDocument {
  constructor(origin = 'https://gifts.example') {
    this.title = ''
    this.documentElement = { lang: 'es' }
    this.elements = []
    this.defaultView = { location: { origin } }
    this.head = {
      append: (element) => this.elements.push(element),
      querySelector: (selector) => this.#find(selector),
      querySelectorAll: (selector) => this.#findAll(selector),
    }
  }

  createElement(tagName) {
    return new FakeElement(tagName, this)
  }

  querySelector(selector) {
    return this.#find(selector)
  }

  #findAll(selector) {
    if (selector === 'link[data-public-seo]') {
      return this.elements.filter(
        (element) => element.tagName === 'link' && element.dataset.publicSeo,
      )
    }
    if (selector === 'meta[data-public-seo="description"]') {
      return this.elements.filter(
        (element) => element.tagName === 'meta' && element.dataset.publicSeo === 'description',
      )
    }
    return []
  }

  #find(selector) {
    if (selector === 'meta[name="description"]') {
      return this.elements.find(
        (element) => element.tagName === 'meta' && element.name === 'description',
      )
    }
    if (selector === 'meta[name="robots"]') {
      return this.elements.find(
        (element) => element.tagName === 'meta' && element.name === 'robots',
      )
    }
    const linkMatch = selector.match(/^link\[data-public-seo="([^"]+)"\]$/)
    if (linkMatch) {
      return this.elements.find(
        (element) => element.tagName === 'link' && element.dataset.publicSeo === linkMatch[1],
      )
    }
    const metaMatch = selector.match(/^meta\[data-public-seo="([^"]+)"\]$/)
    if (metaMatch) {
      return this.elements.find(
        (element) => element.tagName === 'meta' && element.dataset.publicSeo === metaMatch[1],
      )
    }
    return null
  }
}

test('localized public paths distinguish the three pages in both languages', () => {
  assert.deepEqual(
    ['home', 'catalog', 'pricing'].map((page) => localizedPublicPath('es', page)),
    ['/es', '/es/catalog', '/es/pricing'],
  )
  assert.deepEqual(
    ['home', 'catalog', 'pricing'].map((page) => localizedPublicPath('en', page)),
    ['/en', '/en/catalog', '/en/pricing'],
  )
})

test('operational routes receive noindex and the route policy clears it on public navigation', () => {
  const privatePaths = [
    '/login',
    '/register',
    '/forgot-password',
    '/reset-password',
    '/verify-email',
    '/dashboard',
    '/dashboard/payment-return',
    '/dashboard/purchases',
    '/editor/projects/42',
    '/guest/projects/42',
    '/admin/settings',
    '/preview/' + 'a'.repeat(64) + '/index.html',
  ]
  for (const path of privatePaths) {
    assert.equal(
      robotsDirectiveForRoute({ path, meta: {} }),
      'noindex, follow',
      `${path} must stay out of search results while remaining crawlable`,
    )
  }

  for (const [language, page] of [
    ['es', 'home'],
    ['en', 'home'],
    ['es', 'catalog'],
    ['en', 'catalog'],
    ['es', 'pricing'],
    ['en', 'pricing'],
  ]) {
    assert.equal(
      robotsDirectiveForRoute({
        path: localizedPublicPath(language, page),
        meta: { seoPage: page },
      }),
      null,
    )
  }

  const documentRef = new FakeDocument()
  applyPublicSeo(
    { path: '/es', meta: { seoPage: 'home', locale: 'es', localizedSeo: true } },
    'es',
    '',
    documentRef,
  )
  assert.equal(documentRef.querySelector('meta[name="robots"]'), undefined)
  applyPublicSeo(
    { path: '/dashboard/payment-return', meta: { requiresAuth: true } },
    'es',
    '',
    documentRef,
  )
  assert.equal(documentRef.querySelector('meta[name="robots"]').content, 'noindex, follow')
  applyPublicSeo(
    { path: '/en/pricing', meta: { seoPage: 'pricing', locale: 'en', localizedSeo: true } },
    'en',
    '',
    documentRef,
  )
  assert.equal(documentRef.querySelector('meta[name="robots"]'), undefined)

  const headers = buildSpaNoindexHeaders()
  assert.match(headers, /\/dashboard\/\*\n\x20{2}X-Robots-Tag: noindex, follow/)
  assert.match(headers, /\/editor\/\*\n\x20{2}X-Robots-Tag: noindex, follow/)
  assert.match(headers, /\/guest\/\*\n\x20{2}X-Robots-Tag: noindex, follow/)
  assert.ok(SPA_NOINDEX_ROUTE_PATHS.includes('/dashboard/payment-return'))
  assert.doesNotMatch(headers, /^\/(?:es|en)(?:\/|$)/m)
})

test('the language switch updates document metadata and declares alternates only on localized URLs', () => {
  const documentRef = new FakeDocument()
  const englishRoute = {
    meta: { seoPage: 'pricing', locale: 'en', localizedSeo: true },
  }
  applyPublicSeo(englishRoute, 'es', '', documentRef)

  assert.equal(documentRef.title, PUBLIC_SEO_CONTENT.en.title)
  assert.equal(
    documentRef.querySelector('meta[name="description"]').content,
    PUBLIC_SEO_CONTENT.en.description,
  )
  assert.equal(documentRef.documentElement.lang, 'en')
  assert.equal(
    documentRef.head.querySelector('link[data-public-seo="canonical"]').href,
    'https://gifts.example/en/pricing',
  )
  assert.equal(
    documentRef.head.querySelector('link[data-public-seo="alternate-es"]').href,
    'https://gifts.example/es/pricing',
  )
  assert.equal(
    documentRef.head.querySelector('link[data-public-seo="alternate-en"]').hreflang,
    'en',
  )

  const spanishRoute = {
    meta: { seoPage: 'pricing', locale: 'es', localizedSeo: true },
  }
  applyPublicSeo(spanishRoute, 'en', '', documentRef)
  assert.equal(documentRef.title, PUBLIC_SEO_CONTENT.es.title)
  assert.equal(documentRef.documentElement.lang, 'es')
  assert.equal(
    documentRef.head.querySelector('link[data-public-seo="canonical"]').href,
    'https://gifts.example/es/pricing',
  )

  applyPublicSeo({ meta: { seoPage: 'pricing' } }, 'en', '', documentRef)
  assert.equal(
    documentRef.head.querySelector('link[data-public-seo="canonical"]').href,
    'https://gifts.example/en/pricing',
  )
  assert.equal(documentRef.head.querySelector('link[data-public-seo="alternate-en"]'), undefined)
})

test('sitemap contains only six public localized routes and paired hreflang links', () => {
  const sitemap = buildPublicSitemapXml('https://gifts.example')
  const locations = [...sitemap.matchAll(/<loc>(.*?)<\/loc>/g)].map((match) => match[1])
  assert.deepEqual(locations, [
    'https://gifts.example/es',
    'https://gifts.example/en',
    'https://gifts.example/es/catalog',
    'https://gifts.example/en/catalog',
    'https://gifts.example/es/pricing',
    'https://gifts.example/en/pricing',
  ])
  assert.equal((sitemap.match(/<xhtml:link /g) || []).length, 12)
  assert.doesNotMatch(sitemap, /dashboard|editor|guest|checkout|projects|templates\/\d+/i)
})

test('invalid site origins are rejected before they can become canonical URLs', () => {
  assert.equal(normalizePublicSiteOrigin('https://gifts.example'), 'https://gifts.example')
  assert.equal(normalizePublicSiteOrigin('https://gifts.example/app'), null)
  assert.equal(normalizePublicSiteOrigin('https://user:secret@gifts.example'), null)
  assert.equal(
    publicSeoForRoute({ meta: { seoPage: 'catalog', locale: 'en', localizedSeo: true } })
      .canonicalPath,
    '/en/catalog',
  )
})

test('template SEO selects each field independently and retains original metadata', () => {
  const documentRef = new FakeDocument()
  const route = { meta: { seoPage: 'catalog' } }
  const template = {
    name: 'Original title',
    description: 'Original description',
    name_en: null,
    description_en: 'English description',
  }
  applyPublicSeo(route, 'en', 'https://gifts.example', documentRef, template)
  assert.equal(documentRef.title, 'Original title | Te hice algo')
  assert.equal(documentRef.querySelector('meta[name="description"]').content, 'English description')
  applyPublicSeo(route, 'es', 'https://gifts.example', documentRef, template)
  assert.equal(
    documentRef.querySelector('meta[name="description"]').content,
    'Original description',
  )
  assert.equal(template.description, 'Original description')
})
