import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const reviewDirectory = new URL(
  '../../../../review-artifacts/admin-payment-attempts/',
  import.meta.url,
)

async function captureScreenshot(browser, name) {
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  })
  await mkdir(reviewDirectory, { recursive: true })
  await writeFile(new URL(name, reviewDirectory), Buffer.from(data, 'base64'))
}

test(
  'admin reviews purchase attempts on desktop and mobile and opens an attempt detail',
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
        const attempts = [
          {
            uuid: 'bd973d73-6113-4ee7-b53c-9bfae65134c2', product_type: 'template',
            buyer_name: 'Marta Buyer', buyer_email: 'marta@example.test',
            product_name: 'Holiday Gift', provider: 'mercadopago', environment: 'live',
            payment_method: 'card', status: 'pending', amount_minor: 2000, currency: 'PEN',
            created_at: '2026-12-13T08:13:45.000Z', manual_review_required: true,
          },
          {
            uuid: '2b26df3c-72d5-4791-81c9-b4f709ab9f18', product_type: 'pass',
            buyer_name: 'Alex Buyer', buyer_email: 'alex@example.test',
            product_name: 'plus', provider: 'culqi', environment: 'test',
            payment_method: 'card', status: 'succeeded', amount_minor: 4200, currency: 'PEN',
            created_at: '2026-12-12T12:00:00.000Z', manual_review_required: false,
          },
        ];
        window.adminPaymentAttemptRequests = [];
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
          if (path === '/api/v1/auth/me') return reply({ data: {
            id: 92, name: 'Administrator', email: 'admin@example.test',
            permissions: { manage_templates: true }, roles: ['Admin'],
          }});
          if (path === '/api/v1/admin/payment-notifications')
            return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/admin/payment-attempts') {
            window.adminPaymentAttemptRequests.push(url.search);
            const query = url.searchParams;
            const search = (query.get('q') || '').toLowerCase();
            const productType = query.get('product_type');
            const filtered = attempts.filter((attempt) => {
              const matchesSearch = !search || [attempt.buyer_name, attempt.buyer_email,
                attempt.product_name, attempt.uuid].some((value) => value.toLowerCase().includes(search));
              return matchesSearch && (!productType || attempt.product_type === productType);
            });
            const perPage = Number(query.get('per_page') || 20);
            const page = Number(query.get('page') || 1);
            return reply({ data: filtered.slice((page - 1) * perPage, page * perPage), meta: {
              current_page: page, last_page: Math.max(1, Math.ceil(filtered.length / perPage)),
              per_page: perPage, total: filtered.length,
            }});
          }
          if (path.startsWith('/api/v1/admin/payment-attempts/')) {
            const attempt = attempts.find((item) => item.uuid === path.split('/').at(-1));
            return reply({ data: {
              uuid: attempt.uuid, product_type: attempt.product_type, product_name: attempt.product_name,
              provider: attempt.provider, environment: attempt.environment,
              payment_method: attempt.payment_method, status: attempt.status,
              amount_minor: attempt.amount_minor, currency: attempt.currency,
              manual_review_required: attempt.manual_review_required,
              review_reason: attempt.manual_review_required ? 'hosted_payment_mismatch' : null,
              created_at: attempt.created_at,
            }});
          }
          return path.startsWith('/api/v1/') ? reply({ data: [], meta: { total: 0 } }) : nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/admin/payments' })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'application boot screen dismissal',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempts-desktop-table tbody')?.innerText.includes('marta@example.test')",
        ),
      'desktop purchase attempt rows',
    )

    const desktopLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      tableDisplay: getComputedStyle(document.querySelector('.admin-payment-attempts-desktop-table')).display,
      rows: document.querySelectorAll('.admin-payment-attempts-desktop-table tbody tr').length,
    }))()`)
    assert.equal(desktopLayout.viewport, 1366)
    assert.ok(desktopLayout.document <= desktopLayout.viewport)
    assert.equal(desktopLayout.tableDisplay, 'block')
    assert.equal(desktopLayout.rows, 2)
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-payment-attempts-type-filter .p-select-label')?.textContent.trim()",
      ),
      'the product type filter displays its initial option',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-payment-attempts-desktop-table tbody tr:nth-child(2)')?.innerText.includes('Plus')",
      ),
      'plan names use the same capitalization in the list and detail view',
    )
    await captureScreenshot(browser, 'desktop.png')

    await evaluate(`(() => {
      const input = document.querySelector('.admin-payment-attempts-search input');
      input.value = 'marta';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.admin-payment-attempts-filters button[type="submit"]').click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.admin-payment-attempts-desktop-table tbody tr').length === 1",
        ),
      'filtered attempt row',
    )
    assert.ok(
      await evaluate(
        "window.adminPaymentAttemptRequests.some((query) => query.includes('q=marta'))",
      ),
      'the search field sends the buyer query to the API',
    )
    await evaluate(
      "document.querySelector('.admin-payment-attempts-desktop-table tbody a')?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-review-status h2')?.textContent === 'Holiday Gift'",
        ),
      'attempt detail view',
    )

    await send('Page.navigate', { url: origin + '/admin/payments' })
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
          "document.querySelector('.admin-payment-attempts-mobile') && getComputedStyle(document.querySelector('.admin-payment-attempts-mobile')).display !== 'none'",
        ),
      'mobile purchase attempt cards',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempt-card')?.innerText.includes('marta@example.test')",
        ),
      'mobile buyer details',
    )

    const mobileLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      desktopTableDisplay: getComputedStyle(document.querySelector('.admin-payment-attempts-desktop-table')).display,
      cardCount: document.querySelectorAll('.admin-payment-attempt-card').length,
      contentRight: document.querySelector('.admin-payment-attempts').getBoundingClientRect().right,
      contentWidth: document.querySelector('.admin-payment-attempts').clientWidth,
      contentScrollWidth: document.querySelector('.admin-payment-attempts').scrollWidth,
    }))()`)
    assert.equal(mobileLayout.viewport, 390)
    assert.ok(mobileLayout.contentWidth >= 320)
    assert.ok(
      mobileLayout.contentRight <= mobileLayout.viewport,
      `Payment content extends past the viewport: ${JSON.stringify(mobileLayout)}`,
    )
    assert.ok(mobileLayout.contentScrollWidth <= mobileLayout.contentWidth + 1)
    assert.equal(mobileLayout.desktopTableDisplay, 'none')
    assert.equal(mobileLayout.cardCount, 2)
    await captureScreenshot(browser, 'mobile.png')
  },
)
