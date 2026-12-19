import assert from 'node:assert/strict'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../tests/chromium.js'
import { createBrowserViteServer } from '../../tests/vite.js'

test(
  'public SEO follows localized URLs, removes query duplicates and leaves private routes out',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        if (!localStorage.getItem('manage-template.locale'))
          localStorage.setItem('manage-template.locale', 'es')
        if (!localStorage.getItem('manage-template.theme'))
          localStorage.setItem('manage-template.theme', 'light')
        const nativeFetch = window.fetch.bind(window)
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname
          if (!path.startsWith('/api/v1/')) return nativeFetch(request, ...options)
          if (path === '/api/v1/account/me') return Promise.resolve(Response.json({ data: null }))
          if (path.endsWith('/plans/availability')) return Promise.resolve(Response.json({ available: true }))
          return Promise.resolve(Response.json({ data: [], meta: { total: 0 } }))
        }
      `,
    })

    await send('Page.navigate', { url: origin + '/es' })
    await waitFor(
      () =>
        evaluate(
          `document.title === 'Dedicatorias digitales personalizadas | Te hice algo' && document.querySelector('link[data-public-seo="canonical"]')?.href === '${origin}/es'`,
        ),
      'Spanish localized metadata',
    )
    assert.equal(await evaluate('document.documentElement.lang'), 'es')
    assert.equal(await evaluate('document.querySelectorAll("link[hreflang]").length'), 2)

    await evaluate(`(() => {
      [...document.querySelectorAll('.public-languages button')]
        .find((button) => button.textContent.trim() === 'EN')
        .click()
    })()`)
    await waitFor(() => evaluate('location.pathname === "/en"'), 'English localized route')
    await waitFor(
      () =>
        evaluate(
          `document.title === 'Personalized Digital Greetings | Te hice algo' && document.querySelector('meta[name="description"]')?.content === 'Create and share a personalized digital greeting. Choose a template to surprise someone special.'`,
        ),
      'English title and description',
    )
    assert.equal(await evaluate('document.documentElement.lang'), 'en')
    assert.equal(
      await evaluate('document.querySelector("link[hreflang=es]")?.href'),
      origin + '/es',
    )
    assert.equal(
      await evaluate('document.querySelector("link[rel=canonical]")?.href'),
      origin + '/en',
    )

    await send('Page.navigate', { url: origin + '/en/catalog?per_page=12' })
    await waitFor(
      () =>
        evaluate(
          'document.querySelector("link[rel=canonical]")?.href === location.origin + "/en/catalog"',
        ),
      'catalog canonical without query parameters',
    )

    await send('Page.navigate', { url: origin + '/catalog' })
    await waitFor(
      () =>
        evaluate(
          'location.pathname === "/catalog" && Boolean(document.querySelector(".public-header")) && document.documentElement.lang === "en"',
        ),
      'legacy catalog alias application mount',
    )
    const legacyMetadata = await evaluate(`({
      language: document.documentElement.lang,
      title: document.title,
      canonical: document.querySelector('link[rel="canonical"]')?.href,
      alternates: document.querySelectorAll('link[hreflang]').length,
    })`)
    assert.equal(legacyMetadata.canonical, origin + '/en/catalog', JSON.stringify(legacyMetadata))
    assert.equal(await evaluate('document.querySelectorAll("link[hreflang]").length'), 0)

    await send('Page.navigate', { url: origin + '/dashboard' })
    await waitFor(
      () => evaluate('location.pathname === "/login"'),
      'private route session redirect',
    )
    assert.equal(await evaluate('document.querySelectorAll("link[data-public-seo]").length'), 0)
    assert.equal(
      await evaluate('document.querySelector("meta[name=robots]")?.content'),
      'noindex, follow',
    )

    await send('Page.navigate', { url: origin + '/en/pricing' })
    await waitFor(
      () =>
        evaluate(
          'document.querySelector("link[rel=canonical]")?.href === location.origin + "/en/pricing"',
        ),
      'public pricing route after leaving the private screen',
    )
    assert.equal(await evaluate('document.documentElement.lang'), 'en')
    assert.equal(await evaluate('document.querySelector("meta[name=robots]")'), null)
    assert.equal(await evaluate('document.querySelectorAll("link[hreflang]").length'), 2)
  },
)
