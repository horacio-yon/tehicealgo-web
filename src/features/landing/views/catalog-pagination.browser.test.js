import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

test(
  'public catalog paginates on the server and restores the collection',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      mode: 'catalog-pagination',
      define: {
        'import.meta.env.VITE_APP_SEASON': JSON.stringify(
          process.env.CATALOG_TEST_SEASON || 'default',
        ),
      },
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    await send('Page.enable')
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      localStorage.setItem('manage-template.theme', 'light');
      const nativeFetch = window.fetch.bind(window);
      window.catalogRequests = [];
      window.catalogErrors = [];
      addEventListener('error', event => window.catalogErrors.push(event.message));
      addEventListener('unhandledrejection', event => window.catalogErrors.push(String(event.reason)));
      const gift = id => ({
        id, slug: 'gift-' + id, name: 'Un detalle para ti ' + id,
        description: 'Una pequeña sorpresa para celebrar un gran momento.',
        thumbnail: null, tags: [], is_premium: true, prices: [{ id: 1, currency: 'PEN', amount_minor: 1000, rights: {} }],
      });
      window.fetch = (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        if (url.pathname === '/api/v1/public/templates') {
          const page = Number(url.searchParams.get('page') || 1);
          const size = Number(url.searchParams.get('per_page'));
          const q = url.searchParams.get('q');
          const total = q ? 2 : 96;
          const from = (page - 1) * size + 1;
          const to = Math.min(total, page * size);
          window.catalogRequests.push({ page, size, q, sort: url.searchParams.get('sort') });
          return new Promise(resolve => setTimeout(() => resolve(Response.json({
            data: Array.from({ length: Math.max(0, to - from + 1) }, (_, index) => gift(from + index)),
            meta: { current_page: page, last_page: Math.ceil(total / size), total, from, to },
          })), 250));
        }
        if (url.pathname.startsWith('/api/v1/public/templates/gift-'))
          return Promise.resolve(Response.json({ data: gift(Number(url.pathname.split('-').at(-1))) }));
        if (url.pathname.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({ data: url.pathname.endsWith('/me') ? null : [] }));
        return nativeFetch(request, ...options);
      };
    `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/catalog?view=all' })
    await waitFor(
      () => evaluate("document.querySelectorAll('.catalog-skeleton').length === 6"),
      'six skeletons',
    )
    const loaded = () => evaluate("Boolean(document.querySelector('.catalog-range'))")
    await waitFor(loaded, 'initial results')
    assert.equal(await evaluate('window.catalogRequests[0].size'), 6)
    assert.equal(await evaluate("document.querySelectorAll('.template-card').length"), 6)
    assert.equal(await evaluate("document.querySelectorAll('.catalog-page-gap').length"), 1)

    const screenshots = process.env.CATALOG_SCREENSHOT_DIR
    if (screenshots) await mkdir(screenshots, { recursive: true })
    for (const [width, columns] of [
      [1440, 3],
      [800, 2],
      [390, 1],
      [320, 1],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 940,
        deviceScaleFactor: 1,
        mobile: false,
      })
      for (const theme of ['light', 'dark']) {
        const geometry = await evaluate(`(async () => {
        document.documentElement.dataset.theme = '${theme}';
        await new Promise(requestAnimationFrame);
        const grid = document.querySelector('.template-grid');
        const artwork = grid.querySelector('.public-template-artwork').getBoundingClientRect();
        const pages = [...document.querySelectorAll('.catalog-pagination button')]
          .map(button => button.getBoundingClientRect());
        return {
          columns: getComputedStyle(grid).gridTemplateColumns.split(' ').length,
          ratio: artwork.width / artwork.height,
          overflow: document.documentElement.scrollWidth > innerWidth,
          christmas: Boolean(document.querySelector('.catalog--christmas')),
          pageButtons: pages.map(({ width, height }) => ({ width, height })),
          pageRows: new Set(pages.map(({ top }) => top)).size,
        };
      })()`)
        assert.equal(geometry.columns, columns)
        assert.ok(Math.abs(geometry.ratio - 4 / 3) < 0.01)
        assert.equal(geometry.overflow, false)
        assert.equal(geometry.christmas, process.env.CATALOG_TEST_SEASON === 'christmas')
        assert.ok(geometry.pageButtons.length > 0)
        for (const button of geometry.pageButtons) {
          assert.ok(button.width >= 44 && button.height >= 44, `Pagination target at ${width}px`)
        }
        if (width === 320) assert.ok(geometry.pageRows > 1, 'pagination wraps at 320px')
        if (screenshots) {
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          })
          await writeFile(
            join(
              screenshots,
              `${process.env.CATALOG_TEST_SEASON || 'default'}-${width}-${theme}.png`,
            ),
            Buffer.from(data, 'base64'),
          )
          if (width === 1440) {
            await evaluate(
              "document.querySelector('.catalog-pagination').scrollIntoView({ block: 'center' })",
            )
            const pagination = await send('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: false,
            })
            await writeFile(
              join(
                screenshots,
                `${process.env.CATALOG_TEST_SEASON || 'default'}-pagination-${theme}.png`,
              ),
              Buffer.from(pagination.data, 'base64'),
            )
            await evaluate('window.scrollTo(0, 0)')
          }
        }
      }
    }

    await evaluate(
      "document.querySelector('.catalog-pagination button[aria-current] + button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-pagination [aria-current]')?.textContent.trim() === '2' && !document.querySelector('.catalog-skeleton')",
        ),
      'page two',
    )
    assert.equal(await evaluate("new URLSearchParams(location.search).get('page')"), '2')
    assert.match(await evaluate("document.querySelector('.catalog-range').textContent"), /7.12.*96/)
    const position = await evaluate(`(() => {
    const link = document.querySelectorAll('[data-template-detail-trigger]')[2];
    link.scrollIntoView({ block: 'center' });
    const position = window.scrollY;
    link.click();
    return position;
  })()`)
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#template-detail-heading'))"),
      'gift detail',
    )
    await evaluate("document.querySelector('.close-detail').click()")
    await waitFor(
      () => evaluate("document.activeElement.dataset.templateDetailTrigger === 'gift-9'"),
      'restored focus',
    )
    assert.ok(Math.abs((await evaluate('window.scrollY')) - position) < 4)
    assert.equal(await evaluate("new URLSearchParams(location.search).get('page')"), '2')

    await evaluate(`(() => {
    const size = document.querySelector('select[name=per_page]');
    size.value = '24';
    size.dispatchEvent(new Event('change'));
  })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-card').length === 24 && !document.querySelector('.catalog-skeleton')",
        ),
      '24 results',
    )
    assert.deepEqual(await evaluate('window.catalogRequests.at(-1)'), {
      page: 1,
      size: 24,
      q: null,
      sort: 'latest',
    })
    assert.equal(await evaluate("new URLSearchParams(location.search).get('per_page')"), '24')
    assert.equal(await evaluate("new URLSearchParams(location.search).has('page')"), false)

    assert.deepEqual(await evaluate('window.catalogErrors'), [])
    await send('Page.navigate', { url: origin + '/catalog?page=3&per_page=12' })
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-pagination [aria-current]')?.textContent.trim() === '3'",
        ),
      'direct page link',
    )
    assert.deepEqual(await evaluate('window.catalogRequests.at(-1)'), {
      page: 3,
      size: 12,
      q: null,
      sort: 'latest',
    })
    await evaluate(`(() => {
      const sort = document.querySelector('select[name=sort]');
      sort.value = 'name';
      sort.dispatchEvent(new Event('change'));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "window.catalogRequests.at(-1).sort === 'name' && Boolean(document.querySelector('.catalog-range'))",
        ),
      'ordered results',
    )
    assert.equal(await evaluate('window.catalogRequests.at(-1).page'), 1)
    assert.equal(await evaluate("new URLSearchParams(location.search).get('sort')"), 'name')

    await evaluate(`(() => {
    const search = document.querySelector('.catalog-search input');
    search.value = 'detalle';
    search.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-card').length === 2 && !document.querySelector('.catalog-skeleton')",
        ),
      'filtered results',
    )
    assert.equal(await evaluate("document.querySelector('.catalog-pagination') === null"), true)
    assert.equal(await evaluate("new URLSearchParams(location.search).get('q')"), 'detalle')
    assert.deepEqual(await evaluate('window.catalogErrors'), [])
  },
)
