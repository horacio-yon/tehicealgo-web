const exampleTemplateSlug = 'navidad-en-familia'

export function resolveTemplateLinkPreview(frontendUrl, slug) {
  if (frontendUrl === null || frontendUrl === undefined) {
    return { status: 'missing', url: null }
  }

  if (typeof frontendUrl !== 'string') {
    return { status: 'invalid', url: null }
  }

  if (frontendUrl.trim() === '') {
    return { status: 'missing', url: null }
  }

  try {
    const configuredUrl = new URL(frontendUrl.trim())
    if (
      !['http:', 'https:'].includes(configuredUrl.protocol) ||
      !configuredUrl.hostname ||
      configuredUrl.username ||
      configuredUrl.password ||
      configuredUrl.search ||
      configuredUrl.hash
    ) {
      return { status: 'invalid', url: null }
    }

    const templateUrl = new URL('/catalog', configuredUrl.origin)
    const templateSlug = typeof slug === 'string' ? slug.trim() : ''
    templateUrl.searchParams.set('template', templateSlug || exampleTemplateSlug)

    return { status: 'valid', url: templateUrl.toString() }
  } catch {
    return { status: 'invalid', url: null }
  }
}
