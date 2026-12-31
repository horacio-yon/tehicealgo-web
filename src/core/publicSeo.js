import { templateMetadata } from '../shared/services/templateMetadata.js'
export const PUBLIC_SEO_CONTENT = Object.freeze({
  es: Object.freeze({
    title: 'Dedicatorias digitales personalizadas | Te hice algo',
    description:
      'Crea y comparte una dedicatoria digital personalizada. Elige una plantilla para sorprender a alguien especial.',
  }),
  en: Object.freeze({
    title: 'Personalized Digital Greetings | Te hice algo',
    description:
      'Create and share a personalized digital greeting. Choose a template to surprise someone special.',
  }),
})

export const PUBLIC_SEO_PAGES = Object.freeze(['home', 'catalog', 'pricing'])

export const SPA_NOINDEX_ROUTE_PATHS = Object.freeze([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/dashboard',
  '/dashboard/payment-return',
  '/dashboard/templates',
  '/dashboard/explore',
  '/dashboard/publications',
  '/dashboard/purchases',
  '/dashboard/downloads',
  '/dashboard/notifications',
  '/dashboard/subscription',
  '/dashboard/settings',
  '/editor/projects',
  '/guest/projects',
  '/admin',
  '/admin/templates',
  '/admin/categories',
  '/admin/tags',
  '/admin/users',
  '/admin/notifications',
  '/admin/roles',
  '/admin/purchases',
  '/admin/payments',
  '/admin/plans',
  '/admin/settings',
])

export const SPA_NOINDEX_HEADER_PATHS = Object.freeze([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
  '/dashboard',
  '/dashboard/*',
  '/editor',
  '/editor/*',
  '/guest',
  '/guest/*',
  '/admin',
  '/admin/*',
  '/preview',
  '/preview/*',
])

const NOINDEX_EXACT_PATHS = new Set([
  '/login',
  '/register',
  '/forgot-password',
  '/reset-password',
  '/verify-email',
])
const NOINDEX_PREFIXES = ['/dashboard', '/editor', '/guest', '/admin', '/preview']

export function robotsDirectiveForRoute(route) {
  const meta = route?.meta || {}
  if (PUBLIC_SEO_PAGES.includes(meta.seoPage)) return null

  const path = typeof route?.path === 'string' ? route.path : ''
  const isPrivatePath =
    NOINDEX_EXACT_PATHS.has(path) ||
    NOINDEX_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`))

  return meta.robots === 'noindex' ||
    meta.requiresAuth ||
    meta.admin ||
    meta.guestOnly ||
    isPrivatePath
    ? 'noindex, follow'
    : null
}

export function buildSpaNoindexHeaders() {
  return (
    SPA_NOINDEX_HEADER_PATHS.flatMap((path) => [path, '  X-Robots-Tag: noindex, follow']).join(
      '\n',
    ) + '\n'
  )
}

const PAGE_SUFFIX = Object.freeze({ home: '', catalog: '/catalog', pricing: '/pricing' })

export function localizedPublicPath(language, page) {
  const locale = language === 'en' ? 'en' : 'es'
  const suffix = PAGE_SUFFIX[page]
  if (suffix === undefined) throw new TypeError(`Unknown public SEO page: ${page}`)
  return `/${locale}${suffix}`
}

export function normalizePublicSiteOrigin(value) {
  if (typeof value !== 'string' || !value.trim()) return null

  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      (url.pathname !== '/' && url.pathname !== '') ||
      url.search ||
      url.hash
    ) {
      return null
    }
    return url.origin
  } catch {
    return null
  }
}

export function publicSeoForRoute(route, selectedLanguage = 'es') {
  const page = route?.meta?.seoPage
  if (!PUBLIC_SEO_PAGES.includes(page)) return null

  const language =
    route.meta.locale === 'en' || route.meta.locale === 'es'
      ? route.meta.locale
      : selectedLanguage === 'en'
        ? 'en'
        : 'es'

  return {
    page,
    language,
    ...PUBLIC_SEO_CONTENT[language],
    canonicalPath: localizedPublicPath(language, page),
    includeAlternates: route.meta.localizedSeo === true,
  }
}

export function absolutePublicUrl(origin, path) {
  const normalizedOrigin = normalizePublicSiteOrigin(origin)
  if (!normalizedOrigin) throw new TypeError('A valid public site origin is required.')
  return `${normalizedOrigin}${path}`
}

function escapeXml(value) {
  return value.replace(/[<>&"']/g, (character) => {
    return {
      '<': '&lt;',
      '>': '&gt;',
      '&': '&amp;',
      '"': '&quot;',
      "'": '&apos;',
    }[character]
  })
}

export function buildPublicSitemapXml(origin) {
  const normalizedOrigin = normalizePublicSiteOrigin(origin)
  if (!normalizedOrigin) throw new TypeError('A valid public site origin is required.')

  const pages = PUBLIC_SEO_PAGES.flatMap((page) =>
    ['es', 'en'].map((language) => ({ page, language })),
  )
  const urls = pages.map(({ page, language }) => {
    const location = escapeXml(
      absolutePublicUrl(normalizedOrigin, localizedPublicPath(language, page)),
    )
    const alternates = ['es', 'en']
      .map((alternate) => {
        const href = escapeXml(
          absolutePublicUrl(normalizedOrigin, localizedPublicPath(alternate, page)),
        )
        return `    <xhtml:link rel="alternate" hreflang="${alternate}" href="${href}" />`
      })
      .join('\n')
    return `  <url>\n    <loc>${location}</loc>\n${alternates}\n  </url>`
  })

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urls,
    '</urlset>',
    '',
  ].join('\n')
}

function upsertMetaDescription(documentRef, description) {
  let descriptionTag = documentRef.querySelector('meta[name="description"]')
  if (!descriptionTag) {
    descriptionTag = documentRef.createElement('meta')
    descriptionTag.name = 'description'
    documentRef.head.append(descriptionTag)
  }
  descriptionTag.content = description
  descriptionTag.dataset.publicSeo = 'description'
}

function upsertLink(documentRef, key, rel, href, hreflang) {
  let link = documentRef.head.querySelector(`link[data-public-seo="${key}"]`)
  if (!link) {
    link = documentRef.createElement('link')
    link.dataset.publicSeo = key
    documentRef.head.append(link)
  }
  link.rel = rel
  link.href = href
  if (hreflang) link.hreflang = hreflang
  else link.removeAttribute('hreflang')
}

export function applyPublicSeo(
  route,
  selectedLanguage,
  configuredOrigin,
  documentRef = globalThis.document,
  template = null,
) {
  if (!documentRef) return null
  applyRobotsDirective(route, documentRef)
  const seo = publicSeoForRoute(route, selectedLanguage)
  if (!seo) {
    clearPublicSeo(documentRef)
    return null
  }

  const origin =
    normalizePublicSiteOrigin(configuredOrigin) ||
    normalizePublicSiteOrigin(documentRef.defaultView?.location?.origin)
  if (template && seo.page === 'catalog') {
    const metadata = templateMetadata(template, seo.language)
    seo.title = `${metadata.name} | Te hice algo`
    seo.description = metadata.description
  }
  documentRef.title = seo.title
  documentRef.documentElement.lang = seo.language
  upsertMetaDescription(documentRef, seo.description)
  if (!origin) {
    documentRef.head.querySelectorAll('link[data-public-seo]').forEach((link) => link.remove())
    return seo
  }

  upsertLink(documentRef, 'canonical', 'canonical', absolutePublicUrl(origin, seo.canonicalPath))

  for (const language of ['es', 'en']) {
    const key = `alternate-${language}`
    if (seo.includeAlternates) {
      upsertLink(
        documentRef,
        key,
        'alternate',
        absolutePublicUrl(origin, localizedPublicPath(language, seo.page)),
        language,
      )
    } else {
      documentRef.head.querySelector(`link[data-public-seo="${key}"]`)?.remove()
    }
  }

  return seo
}

function applyRobotsDirective(route, documentRef) {
  const directive = robotsDirectiveForRoute(route)
  let robotsTag = documentRef.head.querySelector('meta[data-public-seo="robots"]')

  if (!directive) {
    robotsTag?.remove()
    return
  }

  if (!robotsTag) {
    robotsTag = documentRef.createElement('meta')
    robotsTag.dataset.publicSeo = 'robots'
    robotsTag.name = 'robots'
    documentRef.head.append(robotsTag)
  }
  robotsTag.content = directive
}

export function clearPublicSeo(documentRef = globalThis.document) {
  if (!documentRef) return
  documentRef.head.querySelectorAll('link[data-public-seo]').forEach((link) => link.remove())
  documentRef.head.querySelector('meta[data-public-seo="description"]')?.remove()
}
