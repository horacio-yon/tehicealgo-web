import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const reviewDirectory = new URL('../../../../review-artifacts/admin-purchases/', import.meta.url)

async function captureScreenshot(browser, name) {
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  })
  await mkdir(reviewDirectory, { recursive: true })
  await writeFile(new URL(name, reviewDirectory), Buffer.from(data, 'base64'))
}

test(
  'admin reviews credited template and plan purchases on desktop and mobile',
  { timeout: 60_000 },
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
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        const purchases = [
          {
            id: 'template:1', purchase_type: 'template', buyer_name: 'Ana Buyer',
            buyer_email: 'ana@example.test', product_name: 'Winter Gift',
            purchase_action: 'addon', amount_minor: 2500, currency: 'PEN',
            purchased_at: '2026-12-12T12:00:00.000Z', access_status: 'active',
            rights: { customize: true, publish: false, download: true },
            benefits: [{ key: 'music_addon', label: 'Música personalizada', label_en: 'Personalized music' }],
            payment_attempt: {
              uuid: 'bd973d73-6113-4ee7-b53c-9bfae65134c2', product_type: 'template',
            },
          },
          {
            id: 'plan:3', purchase_type: 'plan', buyer_name: 'Ben Buyer',
            buyer_email: 'ben@example.test', product_name: 'Plus',
            purchase_action: 'renew', amount_minor: 4200, currency: 'USD',
            purchased_at: '2026-12-10T12:00:00.000Z', access_status: 'grace',
            rights: {
              template: { premium: { preview: true, customize: true, publish: true } },
              project: { paid_license: { download: true } },
            },
            benefits: [],
            payment_attempt: {
              uuid: '2b26df3c-72d5-4791-81c9-b4f709ab9f18', product_type: 'pass',
            },
          },
          {
            id: 'template:2', purchase_type: 'template', buyer_name: 'Casey Buyer',
            buyer_email: 'casey@example.test', product_name: 'Legacy Gift',
            purchase_action: 'purchase', amount_minor: 1200, currency: 'USD',
            purchased_at: '2026-12-09T12:00:00.000Z', access_status: 'revoked',
            rights: { customize: false, publish: false, download: false },
            benefits: [], payment_attempt: null,
          },
        ];
        window.adminPurchaseRequests = [];
        const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status, headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=browser-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return reply({ data: {
            id: 92, name: 'Administrator', email: 'admin@example.test',
            permissions: { manage_templates: true }, roles: ['Admin'],
          }});
          if (path === '/api/v1/admin/payment-notifications')
            return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/admin/purchases') {
            window.adminPurchaseRequests.push(url.search);
            const query = url.searchParams;
            const search = (query.get('q') || '').toLowerCase();
            const productType = query.get('product_type');
            const accessStatus = query.get('access_status');
            const filtered = purchases.filter((purchase) => {
              const matchesSearch = !search || [purchase.buyer_name, purchase.buyer_email,
                purchase.product_name, purchase.payment_attempt?.uuid || '']
                .some((value) => value.toLowerCase().includes(search));
              return matchesSearch
                && (!productType || purchase.purchase_type === productType)
                && (!accessStatus || purchase.access_status === accessStatus);
            });
            const perPage = Number(query.get('per_page') || 20);
            const page = Number(query.get('page') || 1);
            return reply({ data: filtered.slice((page - 1) * perPage, page * perPage), meta: {
              current_page: page, last_page: Math.max(1, Math.ceil(filtered.length / perPage)),
              per_page: perPage, total: filtered.length,
            }});
          }
          if (path.startsWith('/api/v1/admin/payment-attempts/')) return reply({ data: {
            uuid: path.split('/').at(-1), product_type: 'template', product_name: 'Winter Gift',
            provider: 'mercadopago', environment: 'live', payment_method: 'card', status: 'succeeded',
            amount_minor: 2500, currency: 'PEN', manual_review_required: false,
            review_reason: null, created_at: '2026-12-12T12:00:00.000Z',
          }});
          return path.startsWith('/api/v1/') ? reply({ data: [], meta: { total: 0 } }) : nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/admin/purchases' })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'application boot screen dismissal',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-purchase-history-desktop-table tbody')?.innerText.includes('ana@example.test')",
        ),
      'desktop purchase history rows',
    )
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-purchase-history-desktop-table')?.classList.contains('p-datatable-loading')",
        ),
      'desktop purchase history loading completion',
    )

    const desktopLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      tableDisplay: getComputedStyle(document.querySelector('.admin-purchase-history-desktop-table')).display,
      tableClientWidth: document.querySelector('.admin-purchase-history-desktop-table .p-datatable-table-container')?.clientWidth,
      tableScrollWidth: document.querySelector('.admin-purchase-history-desktop-table .p-datatable-table-container')?.scrollWidth,
      rows: document.querySelectorAll('.admin-purchase-history-desktop-table tbody tr').length,
      text: document.querySelector('.admin-purchase-history-desktop-table tbody')?.innerText,
    }))()`)
    assert.equal(desktopLayout.viewport, 1366)
    assert.ok(desktopLayout.document <= desktopLayout.viewport)
    assert.equal(desktopLayout.tableDisplay, 'block')
    assert.equal(desktopLayout.rows, 3)
    assert.ok(
      desktopLayout.tableScrollWidth <= desktopLayout.tableClientWidth + 1,
      `desktop table should keep the payment-attempt link visible without horizontal scrolling (${desktopLayout.tableScrollWidth}/${desktopLayout.tableClientWidth})`,
    )
    assert.match(desktopLayout.text, /Renovación/)
    assert.match(desktopLayout.text, /Personalización/)
    assert.match(desktopLayout.text, /Ver intento/)
    assert.match(desktopLayout.text, /Sin intento asociado/)
    assert.match(desktopLayout.text, /Complemento de m/)
    const attemptHref = await evaluate(
      "document.querySelector('.admin-purchase-history-desktop-table tbody a')?.getAttribute('href')",
    )
    assert.match(attemptHref || '', /attempt_uuid=bd973d73-6113-4ee7-b53c-9bfae65134c2/)
    assert.match(attemptHref || '', /product_type=template/)
    assert.ok(attemptHref, 'a credited template purchase links to its payment attempt')
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-purchase-history-type-filter .p-select-label')?.textContent.trim()",
      ),
      'the product type filter displays its initial option',
    )
    await captureScreenshot(browser, 'desktop-light.png')

    await evaluate("document.querySelector('.admin-topbar .pi-moon')?.closest('button')?.click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-topbar .pi-sun') !== null && !document.querySelector('.admin-purchase-history-desktop-table')?.classList.contains('p-datatable-loading')",
        ),
      'dark theme activation',
    )
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('.admin-purchase-history-desktop-table .p-datatable-tbody > tr > td')].every((cell) => getComputedStyle(cell).backgroundColor === 'rgb(24, 24, 27)')",
        ),
      'dark table theme transition',
    )
    const darkSurfaces = await evaluate(`(() => ({
      table: getComputedStyle(document.querySelector('.admin-purchase-history-desktop-table .p-datatable-tbody > tr > td')).backgroundColor,
    }))()`)
    for (const [surface, color] of Object.entries(darkSurfaces)) {
      const channels = color.match(/\d+/g)?.slice(0, 3).map(Number) || []
      assert.ok(
        color !== 'rgba(0, 0, 0, 0)' &&
          channels.length === 3 &&
          channels.every((channel) => channel < 100),
        `dark mode should render the ${surface} on a dark surface (${color})`,
      )
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
    await captureScreenshot(browser, 'desktop-dark.png')
    await evaluate("document.querySelector('.admin-topbar .pi-sun')?.closest('button')?.click()")
    await waitFor(
      () => evaluate("document.querySelector('.admin-topbar .pi-moon') !== null"),
      'light theme restoration',
    )

    await evaluate(`(() => {
      const input = document.querySelector('.admin-purchase-history-search input');
      input.value = 'ana';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.admin-purchase-history-filters button[type="submit"]').click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.admin-purchase-history-desktop-table tbody tr').length === 1",
        ),
      'filtered purchase row',
    )
    assert.ok(
      await evaluate("window.adminPurchaseRequests.some((query) => query.includes('q=ana'))"),
      'the search field sends the buyer query to the API',
    )

    await send('Page.navigate', { url: origin + '/admin/purchases' })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'mobile application boot screen dismissal',
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await waitFor(
      () =>
        evaluate("getComputedStyle(document.querySelector('.admin-body')).marginLeft === '0px'"),
      'responsive admin shell transition',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-purchase-history-mobile') && getComputedStyle(document.querySelector('.admin-purchase-history-mobile')).display !== 'none'",
        ),
      'mobile purchase cards',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-purchase-history-card')?.innerText.includes('ana@example.test')",
        ),
      'mobile buyer details',
    )

    const mobileLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      tableDisplay: getComputedStyle(document.querySelector('.admin-purchase-history-desktop-table')).display,
      cardCount: document.querySelectorAll('.admin-purchase-history-card').length,
      contentRight: document.querySelector('.admin-purchase-history').getBoundingClientRect().right,
      contentWidth: document.querySelector('.admin-purchase-history').clientWidth,
      contentScrollWidth: document.querySelector('.admin-purchase-history').scrollWidth,
    }))()`)
    assert.equal(mobileLayout.viewport, 390)
    assert.ok(mobileLayout.contentWidth >= 320)
    assert.ok(
      mobileLayout.contentRight <= mobileLayout.viewport,
      `Purchase content extends past the viewport: ${JSON.stringify(mobileLayout)}`,
    )
    assert.ok(mobileLayout.contentScrollWidth <= mobileLayout.contentWidth + 1)
    assert.equal(mobileLayout.tableDisplay, 'none')
    assert.equal(mobileLayout.cardCount, 3)
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-purchase-history-card')?.innerText.includes('Complemento de m')",
      ),
      'the mobile purchase card identifies the add-on separately from the template purchase',
    )
    await captureScreenshot(browser, 'mobile-light.png')

    await evaluate("document.querySelector('.admin-topbar .pi-moon')?.closest('button')?.click()")
    await waitFor(
      () => evaluate("document.querySelector('.admin-topbar .pi-sun') !== null"),
      'mobile dark theme activation',
    )
    await waitFor(
      () =>
        evaluate(`(() => {
          const card = document.querySelector('.admin-purchase-history-card');
          const color = getComputedStyle(card).backgroundColor;
          const channels = color.match(/\\d+/g)?.slice(0, 3).map(Number) || [];
          return channels.length === 3 && channels.every((channel) => channel < 100);
        })()`),
      'mobile dark purchase cards',
    )
    await new Promise((resolve) => setTimeout(resolve, 250))
    await captureScreenshot(browser, 'mobile-dark.png')
  },
)
