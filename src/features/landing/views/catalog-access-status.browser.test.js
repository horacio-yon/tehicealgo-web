import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const templates = [
  { id: 1, slug: 'status-premium', name: 'Premium gift', catalog_access: 'premium' },
  { id: 2, slug: 'status-purchased', name: 'Purchased gift', catalog_access: 'purchased' },
  { id: 3, slug: 'status-included', name: 'Included gift', catalog_access: 'included' },
].map((template) => ({
  ...template,
  description: `${template.name} description`,
  is_premium: true,
  prices: [{ id: template.id, currency: 'PEN', amount_minor: 1000, rights: {} }],
  category: null,
  tags: [],
  thumbnail: { status: 'missing', url: null },
  cover: null,
}))

test(
  'renders Premium, Purchased and Included catalog states in Spanish, English, dark mode and mobile',
  { timeout: 45_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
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
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/api/v1/account/me') return reply({ data: { id: 73, name: 'Catalog buyer' } });
          if (path === '/api/v1/public/plans/availability') return reply({ available: false });
          if (path === '/api/v1/public/categories') return reply({ data: [], meta: { current_page: 1, last_page: 1 } });
          if (path === '/api/v1/public/tags') return reply({ data: [] });
          if (path === '/api/v1/public/templates') return reply({ data: ${JSON.stringify(templates)}, meta: { current_page: 1, last_page: 1, total: 3 } });
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', { url: origin + '/catalog?view=all' })

    await waitFor(
      () => evaluate("document.querySelectorAll('.catalog-product').length === 3"),
      'all three catalog cards',
    )

    const spanishStates =
      await evaluate(`(() => [...document.querySelectorAll('.catalog-product')].map((card) => ({
      state: card.dataset.catalogAccess,
      badge: card.querySelector('.catalog-product-badge')?.innerText.trim(),
      icon: card.querySelector('.catalog-product-badge i')?.className,
      description: card.querySelector('.catalog-product-access-copy, .catalog-product-included-strip > span:last-child')?.innerText.trim(),
    })))()`)
    assert.deepEqual(
      spanishStates.map(({ state }) => state),
      ['premium', 'purchased', 'included'],
    )
    assert.deepEqual(
      spanishStates.map(({ badge }) => badge),
      ['Premium', 'Comprado', 'Incluido'],
    )
    assert.deepEqual(
      spanishStates.map(({ description }) => description),
      [
        'Plantilla disponible para comprar.',
        'Plantilla adquirida por el usuario.',
        'Plantilla incluida en su suscripción.',
      ],
    )
    assert.match(spanishStates[1].icon, /pi-check/)
    assert.match(spanishStates[2].icon, /pi-crown/)

    await evaluate(`(() => [...document.querySelectorAll('.public-header .public-languages:not(.public-currencies) button')]
      .find((button) => button.textContent.trim() === 'EN')?.click())()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-product-access-copy')?.textContent.includes('Template available to purchase.')",
        ),
      'English state descriptions',
    )
    const englishLabels = await evaluate(`([...document.querySelectorAll('.catalog-product-badge')]
      .map((badge) => badge.innerText.trim()))`)
    assert.deepEqual(englishLabels, ['Premium', 'Purchased', 'Included'])

    await evaluate(`(() => {
      if (document.documentElement.dataset.theme !== 'dark')
        document.querySelector('.public-header .public-theme')?.click();
    })()`)
    await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 'dark theme')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    assert.equal(await evaluate("document.querySelectorAll('.catalog-product-badge').length"), 3)
  },
)
