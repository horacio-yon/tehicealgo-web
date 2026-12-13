import assert from 'node:assert/strict'
import { createServer, STATUS_CODES } from 'node:http'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

const fixtureLatencyMs = 300
const category = {
  id: 1,
  slug: 'cache-category',
  name: 'Cache category',
  public_name: 'Cache category',
}
const artwork =
  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="4" height="3" viewBox="0 0 4 3"%3E%3Crect width="4" height="3" fill="%23e8c8a8"/%3E%3C/svg%3E'

function template(id, slug, name, premium) {
  return {
    id,
    slug,
    name,
    description: `${name} description`,
    category,
    tags: [],
    is_premium: premium,
    prices: premium
      ? [
          {
            id: 101,
            currency: 'PEN',
            amount_minor: 1900,
            rights: {},
            benefits: [],
            duration_packages: [{ id: 201, key: 'duration-30-days' }],
          },
        ]
      : [],
    cover: { url: artwork },
    thumbnail: { status: 'absent', url: null },
    capabilities: { product_details: true, anonymous_guest_create: false },
  }
}

const freeTemplate = template(1, 'cache-free-gift', 'Cached free gift', false)
const premiumTemplate = template(2, 'cache-premium-gift', 'Cached premium gift', true)
const premiumDetailTemplate = {
  ...premiumTemplate,
  prices: [
    ...premiumTemplate.prices,
    {
      ...premiumTemplate.prices[0],
      id: 102,
      currency: 'USD',
    },
  ],
}

const hostedQuote = (revision, currency = 'USD') => ({
  template_price_id: currency === 'USD' ? 102 : 101,
  base_amount_minor: 1900 + 100 * (revision - 1),
  amount_minor: 1900 + 100 * (revision - 1),
  currency,
  rights: { customize: true, publish: true, download: false },
  benefits: [],
  duration_packages: [
    {
      id: 201,
      key: 'duration-30-days',
      name: '30 days',
      product_type: 'page_package',
      validity_days: 30,
      is_permanent: false,
      billing_mode: 'one_time',
      amount_minor: 500,
      currency,
      version: 1,
    },
  ],
  selected_addon_snapshot: [
    {
      key: 'page_duration_package',
      assignment_type: 'optional',
      optional_product_id: 201,
      optional_product: {
        id: 201,
        key: 'duration-30-days',
        product_type: 'page_package',
        validity_days: 30,
        is_permanent: false,
        billing_mode: 'one_time',
        amount_minor: 500,
        currency,
        version: 1,
      },
    },
  ],
  selected_addon_product_ids: [201],
  payment_methods: [{ key: 'paypal', provider: 'paypal' }],
  offer_version: String(revision).repeat(64),
})

function responseFor(path, url, revision) {
  if (path === '/sanctum/csrf-cookie') return { status: 204, body: null }
  if (path === '/api/v1/auth/me') return { body: { data: { id: 1 } } }
  if (path === '/api/v1/plans/availability') return { body: { available: false } }
  if (path === '/api/v1/individual-products') {
    return {
      body: {
        data: [
          {
            id: 201,
            key: 'duration-30-days',
            product_type: 'page_package',
            name: '30 days',
            validity_days: 30,
            is_permanent: false,
            is_recommended: true,
            commercially_available: true,
            price_state: 'confirmed',
            prices: [
              { currency: 'PEN', amount_minor: 500, version: 1 },
              { currency: 'USD', amount_minor: 500, version: 1 },
            ],
          },
        ],
      },
    }
  }
  if (path === '/api/v1/categories') {
    return {
      body: { data: [category], meta: { current_page: 1, last_page: 1 } },
    }
  }
  if (path === '/api/v1/tags') return { body: { data: [] } }
  if (path.endsWith('/purchase-offers')) {
    const currency = url.searchParams.get('selected_currency') || 'USD'
    return {
      body: {
        data: {
          purchase_offers: path.includes(premiumTemplate.slug)
            ? [hostedQuote(revision, currency)]
            : [],
        },
      },
    }
  }
  if (path === '/api/v1/templates') {
    const tier = url.searchParams.get('tier')
    const data =
      url.searchParams.get('category') === category.slug
        ? [freeTemplate, premiumTemplate]
        : tier === 'premium'
          ? [premiumTemplate]
          : tier === 'free'
            ? [freeTemplate]
            : [freeTemplate, premiumTemplate]
    const currentPage = Number(url.searchParams.get('page') || 1)
    return {
      body: {
        data,
        meta: {
          total: data.length,
          current_page: currentPage,
          last_page: 1,
          from: data.length ? 1 : null,
          to: data.length,
        },
      },
    }
  }
  const experience = path.match(/^\/api\/v1\/templates\/([^/]+)\/experience$/)
  if (experience) {
    const item = experience[1] === freeTemplate.slug ? freeTemplate : premiumTemplate
    return {
      body: {
        data: {
          template: {
            id: item.id,
            slug: item.slug,
            name: item.name,
            description: item.description,
          },
          template_features: [],
          plans: [],
        },
      },
    }
  }
  const detail = path.match(/^\/api\/v1\/templates\/([^/]+)$/)
  if (detail) {
    const item =
      detail[1] === freeTemplate.slug
        ? freeTemplate
        : detail[1] === premiumTemplate.slug
          ? premiumDetailTemplate
          : premiumTemplate
    return { body: { data: item } }
  }
  return { body: { data: [] } }
}

test(
  'keeps the public catalog and visited template detail warm across route changes',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const requests = []
    let offerRevision = 1
    const postedOffers = []
    const catalogRequestCount = () =>
      requests.filter(({ url }) => /^\/api\/v1\/(templates|categories|tags)(\/|\?|$)/.test(url))
        .length
    let secondCatalogAddedRequests
    let reopenedDetailAddedRequests
    const apiServer = createServer(async (request, response) => {
      const startedAt = Date.now()
      const url = new URL(request.url, 'http://127.0.0.1')
      let payload = null
      if (request.method === 'POST') {
        let body = ''
        for await (const chunk of request) body += chunk
        payload = JSON.parse(body)
      }
      setTimeout(() => {
        let result = responseFor(url.pathname, url, offerRevision)
        if (url.pathname === '/api/v1/templates/2/checkout/attempts' && payload) {
          postedOffers.push(payload)
          offerRevision = 3
          result = { status: 409, body: { message: 'The selected offer has changed.' } }
        }
        requests.push({
          method: request.method,
          url: url.pathname + url.search,
          startedDateTime: new Date(startedAt).toISOString(),
          durationMs: Date.now() - startedAt,
          status: result.status || 200,
        })
        response.writeHead(result.status || 200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...(url.pathname === '/sanctum/csrf-cookie'
            ? { 'Set-Cookie': 'XSRF-TOKEN=fixture; Path=/' }
            : {}),
        })
        response.end(result.body === null ? '' : JSON.stringify(result.body))
      }, fixtureLatencyMs)
    })
    await new Promise((resolve) => apiServer.listen(0, '127.0.0.1', resolve))
    context.after(
      () =>
        new Promise((resolve, reject) =>
          apiServer.close((error) => (error ? reject(error) : resolve())),
        ),
    )

    const apiOrigin = `http://127.0.0.1:${apiServer.address().port}`
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: {
          '/api': { target: apiOrigin, changeOrigin: true },
          '/sanctum': { target: apiOrigin, changeOrigin: true },
        },
      },
    })
    await vite.listen()
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`
    await send('Page.enable')
    await send('Runtime.enable')
    const viewport = (width) =>
      send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: false,
      })

    await viewport(1440)
    await send('Page.navigate', { url: origin + '/' })
    await waitFor(
      () => evaluate('Boolean(document.querySelector(\'.gift-actions a[href="/catalog"]\'))'),
      'home catalog link',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.gift-product'))"),
      'home collection card',
    )

    await evaluate('document.querySelector(\'.gift-actions a[href="/catalog"]\').click()')
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && Boolean(document.querySelector('.catalog-shelves [data-template-detail-trigger=cache-free-gift]'))",
        ),
      'first catalog visit and category shelf',
    )
    await waitFor(
      () => evaluate("!document.querySelector('.catalog-shelf-loading')"),
      'first catalog shelf response',
    )
    const premiumCard =
      'document.querySelector(\'[data-template-detail-trigger="cache-premium-gift"]\').closest("article")'
    assert.match(await evaluate(`${premiumCard}.innerText`), /Disponible en PEN|Available in PEN/)
    await evaluate(`${premiumCard}.querySelector('.alternate-currency').focus()`)
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'char',
      key: 'Enter',
      code: 'Enter',
      text: '\r',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await waitFor(
      () => evaluate(`${premiumCard}.innerText.includes('S/ 19')`),
      'PEN price after keyboard activation',
    )
    const initialLanguage = await evaluate('document.documentElement.lang')
    await evaluate(
      `[...document.querySelectorAll('.public-header .public-languages:not(.public-currencies) button')].find(button => button.getAttribute('aria-pressed') === 'false').click()`,
    )
    await waitFor(
      () => evaluate(`document.documentElement.lang !== '${initialLanguage}'`),
      'independent locale change',
    )
    assert.equal(await evaluate(`${premiumCard}.innerText.includes('S/ 19')`), true)
    assert.equal(
      await evaluate(
        "document.querySelector('.public-header .public-currency-select [role=combobox]').textContent.trim()",
      ),
      'PEN',
    )
    await evaluate(
      `[...document.querySelectorAll('.public-header .public-languages:not(.public-currencies) button')].find(button => button.getAttribute('aria-pressed') === 'false').click()`,
    )
    await evaluate("document.querySelector('.public-header .public-currency-select').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.public-currency-overlay [role=option]').length === 2",
        ),
      'currency options',
    )
    await evaluate(
      "document.querySelector('.public-currency-overlay [role=option]:last-child').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))",
    )
    const firstCatalogRequestCount = catalogRequestCount()

    await evaluate('document.querySelector(\'.public-brand[href="/"]\').click()')
    await waitFor(() => evaluate("location.pathname === '/'"), 'return to home')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.gift-product'))"),
      'cached home collection',
    )
    await evaluate('document.querySelector(\'.public-links a[href="/catalog"]\').click()')
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && Boolean(document.querySelector('.catalog-shelves [data-template-detail-trigger=cache-free-gift]'))",
        ),
      'second catalog visit',
    )
    assert.equal(await evaluate("Boolean(document.querySelector('.catalog-shelf-loading'))"), false)
    secondCatalogAddedRequests = catalogRequestCount() - firstCatalogRequestCount
    assert.equal(secondCatalogAddedRequests, 0)
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)

    const evidenceDirectory = process.env.CATALOG_CACHE_EVIDENCE_DIR
    if (evidenceDirectory) {
      await mkdir(evidenceDirectory, { recursive: true })
      const desktop = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'catalog-cache-desktop.png'),
        Buffer.from(desktop.data, 'base64'),
      )
      await viewport(390)
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      await evaluate("document.querySelector('.public-header .public-theme').click()")
      await waitFor(
        () => evaluate("document.documentElement.dataset.theme === 'dark'"),
        'dark mobile theme',
      )
      const mobile = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'catalog-cache-mobile.png'),
        Buffer.from(mobile.data, 'base64'),
      )
      await evaluate("document.querySelector('.public-header .public-theme').click()")
      await viewport(1440)
    }

    await evaluate(`(() => {
      const panel = document.querySelector('.catalog-advanced-filters');
      panel.open = true;
      const tier = document.querySelector('.catalog-filters select');
      tier.value = 'premium';
      tier.dispatchEvent(new Event('input', { bubbles: true }));
      tier.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.catalog-apply-filters').click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "new URL(location.href).searchParams.get('tier') === 'premium' && Boolean(document.querySelector('[data-template-detail-trigger=cache-premium-gift]')) && document.querySelector('.catalog-results')?.getAttribute('aria-busy') === 'false'",
        ),
      'premium-only filtered catalog results',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.catalog-results [data-template-detail-trigger]').length",
      ),
      1,
    )

    await evaluate(`(() => {
      const tier = document.querySelector('.catalog-filters select');
      tier.value = 'free';
      tier.dispatchEvent(new Event('input', { bubbles: true }));
      tier.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.catalog-apply-filters').click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "new URL(location.href).searchParams.get('tier') === 'free' && Boolean(document.querySelector('[data-template-detail-trigger=cache-free-gift]')) && document.querySelector('.catalog-results')?.getAttribute('aria-busy') === 'false'",
        ),
      'free-only filtered catalog results',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.catalog-results [data-template-detail-trigger]').length",
      ),
      1,
    )

    await evaluate(
      "document.querySelector('[data-template-detail-trigger=cache-free-gift]').click()",
    )
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template') === 'cache-free-gift'"),
      'first template detail route',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-experience #experience-title')?.textContent.trim() === 'Cached free gift'",
        ),
      'title rendered from the catalog card preview',
    )
    assert.ok(
      await evaluate("document.querySelector('.experience-art img')?.alt === 'Cached free gift'"),
      'cover image comes from the catalog card preview',
    )
    assert.equal(
      requests.filter(({ url }) => url.includes('/templates/cache-free-gift')).length,
      0,
      'the title and cover render before the detail and experience API responses arrive',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-experience')?.getAttribute('aria-busy') === 'false'",
        ),
      'first experience response',
    )
    const detailCallCount = () =>
      requests.filter(
        ({ url }) =>
          url.includes('/templates/cache-free-gift') && !url.endsWith('/purchase-offers'),
      ).length
    const firstDetailCalls = detailCallCount()
    assert.equal(
      firstDetailCalls,
      2,
      'the public detail and locale-specific experience each load once',
    )

    await evaluate("document.querySelector('.experience-back-button').click()")
    await waitFor(
      () => evaluate("!new URL(location.href).searchParams.has('template')"),
      'return to the filtered collection',
    )
    await evaluate(
      "document.querySelector('[data-template-detail-trigger=cache-free-gift]').click()",
    )
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template') === 'cache-free-gift'"),
      'reopened template detail route',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-experience #experience-title')?.textContent.trim() === 'Cached free gift'",
        ),
      'cached detail title',
    )
    assert.equal(await evaluate("Boolean(document.querySelector('.experience-state'))"), false)
    assert.equal(
      await evaluate("document.querySelector('.template-experience')?.getAttribute('aria-busy')"),
      'false',
    )
    assert.equal(
      detailCallCount(),
      firstDetailCalls,
      'reopening a visited template reuses its public detail and experience responses',
    )
    reopenedDetailAddedRequests = detailCallCount() - firstDetailCalls

    if (evidenceDirectory) {
      const desktopDetail = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'template-detail-cache-desktop.png'),
        Buffer.from(desktopDetail.data, 'base64'),
      )
    }
    await viewport(390)
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    if (evidenceDirectory) {
      const mobile = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'template-detail-cache-mobile.png'),
        Buffer.from(mobile.data, 'base64'),
      )
    }

    await evaluate(`(() => {
      const link = document.createElement('a');
      link.href = '/catalog?template=cache-premium-gift';
      document.body.append(link);
      link.click();
      link.remove();
    })()`)
    const hostedButton = '.hosted-checkout button'
    const offerPrice = (amount) =>
      evaluate(
        `document.querySelector('.experience-purchase-price strong')?.textContent.includes('${amount}') && Boolean(document.querySelector('${hostedButton}'))`,
      )
    await waitFor(() => offerPrice('19'), 'first hosted quote')
    await evaluate('document.querySelector(\'.public-links a[href="/catalog"]\').click()')
    await waitFor(
      () => evaluate("!new URL(location.href).searchParams.has('template')"),
      'collection',
    )
    await evaluate(`(() => {
      const link = document.createElement('a');
      link.href = '/catalog?template=cache-premium-gift';
      document.body.append(link);
      link.click();
      link.remove();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#experience-title')?.textContent.includes('Cached premium gift')",
        ),
      'cached premium detail',
    )
    await waitFor(() => offerPrice('19'), 'fresh quote after reopening')
    await evaluate("document.querySelector('.experience-purchase-callout .p-button').click()")
    offerRevision = 2
    await evaluate(`document.querySelector('${hostedButton}').click()`)
    await waitFor(() => offerPrice('20'), 'the changed offer')
    const conflictNotice = () =>
      evaluate(
        "document.querySelector('#inline-template-checkout [role=alert]')?.textContent.includes('La oferta cambió')",
      )
    assert.equal(await conflictNotice(), true)
    assert.deepEqual(postedOffers, [])
    assert.equal(await evaluate("Boolean(document.querySelector('.hosted-checkout a'))"), false)

    await evaluate(`document.querySelector('${hostedButton}').click()`)
    await waitFor(() => offerPrice('21'), 'quote refreshed after Laravel returned 409')
    assert.equal(await conflictNotice(), true)
    assert.equal(postedOffers.length, 1)
    assert.equal(postedOffers[0].template_price_id, 102)
    assert.equal(postedOffers[0].offer_version, hostedQuote(2).offer_version)
    assert.equal(await evaluate("Boolean(document.querySelector('.hosted-checkout a'))"), false)
    assert.equal(
      await evaluate("sessionStorage.getItem('manage-template.hosted.1.template.2')"),
      null,
    )

    if (evidenceDirectory) {
      await evaluate(
        "document.querySelector('.experience-purchase-callout').scrollIntoView({ block: 'center', behavior: 'instant' })",
      )
      const conflict = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'checkout-offer-conflict-mobile.png'),
        Buffer.from(conflict.data, 'base64'),
      )
      await viewport(1440)
      await evaluate(
        "document.querySelector('.experience-purchase-callout').scrollIntoView({ block: 'center', behavior: 'instant' })",
      )
      const desktopConflict = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        join(evidenceDirectory, 'checkout-offer-conflict-desktop.png'),
        Buffer.from(desktopConflict.data, 'base64'),
      )
      await writeFile(
        join(evidenceDirectory, 'catalog-cache-waterfall.har'),
        JSON.stringify(
          {
            log: {
              version: '1.2',
              creator: { name: 'manage-template-web catalog cache regression', version: '1.0' },
              entries: requests.map(({ method, url, startedDateTime, durationMs, status }) => ({
                startedDateTime,
                time: durationMs,
                request: {
                  method,
                  url: origin + url,
                  httpVersion: 'HTTP/1.1',
                  headers: [],
                  queryString: [],
                  headersSize: -1,
                  bodySize: -1,
                },
                response: {
                  status,
                  statusText: STATUS_CODES[status],
                  httpVersion: 'HTTP/1.1',
                  headers: [],
                  cookies: [],
                  content: { size: -1, mimeType: 'application/json' },
                  redirectURL: '',
                  headersSize: -1,
                  bodySize: -1,
                },
                cache: {},
                timings: { send: 0, wait: durationMs, receive: 0 },
              })),
              _cacheRegression: {
                fixtureApiLatencyMs: fixtureLatencyMs,
                firstCatalogRequestCount,
                secondCatalogAddedRequests,
                firstDetailCalls,
                reopenedDetailAddedRequests,
              },
            },
          },
          null,
          2,
        ),
      )
    }
  },
)
