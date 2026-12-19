import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const reviewDirectory = new URL('../../../../review-artifacts/template-grants/', import.meta.url)

async function captureReviewScreenshot(browser, name, width, height, theme, mobile) {
  await browser.send('Page.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: 1,
    mobile,
  })
  await browser.evaluate(`document.documentElement.dataset.theme = ${JSON.stringify(theme)}`)
  await waitFor(
    () => browser.evaluate(`window.innerWidth === ${width}`),
    `${width}px ${theme} viewport`,
  )
  await new Promise((resolve) => setTimeout(resolve, 350))
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  })
  await mkdir(reviewDirectory, { recursive: true })
  await writeFile(new URL(name, reviewDirectory), Buffer.from(data, 'base64'))
}

async function clickVisible(browser, selector) {
  const clicked = await browser.evaluate(`(() => {
    const element = document.querySelector(${JSON.stringify(selector)});
    if (!element) return false;
    element.click();
    return true;
  })()`)
  assert.ok(clicked, `Could not find element: ${selector}`)
}

async function clickOption(browser, label) {
  const selected = await browser.evaluate(`(() => {
    const option = Array.from(document.querySelectorAll('.p-select-option')).find((element) =>
      element.textContent.includes(${JSON.stringify(label)}) && element.getBoundingClientRect().height > 0,
    );
    if (!option) return false;
    option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }));
    return true;
  })()`)
  assert.ok(selected, `Could not find select option: ${label}`)
}

test(
  'admin selects a user, template and premium offer and sees the active grant status',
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
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        let grants = [];
        const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }));
        const user = {
          id: 92, name: 'Pending User', email: 'pending@example.test', roles: [],
          projects_count: 0, email_verified: false, email_verified_by_admin: false,
          created_at: '2026-01-01T00:00:00Z',
        };
        const premium = {
          id: 41, name: 'Premium studio', slug: 'premium-studio', is_premium: true,
          status: 'published', published_at: '2026-01-01T00:00:00Z',
          prices: [
            { id: 81, currency: 'PEN', amount_minor: 1290, is_active: true,
              rights: { customize: true, publish: false, download: false } },
            { id: 82, currency: 'USD', amount_minor: 590, is_active: true,
              rights: { customize: false, publish: true, download: true } },
          ],
        };
        const grant = (sourceOffer) => ({
          id: 101, access_source: 'admin_grant', user, template: premium,
          granted_by: { id: 1, name: 'Admin' },
          rights: { customize: false, publish: true, download: true },
          source_offer: sourceOffer, granted_at: '2026-12-08T12:00:00.000Z',
          expires_at: '2026-12-23T12:00:00.000Z', revoked_at: null, status: 'active',
        });
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=browser-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return reply({ data: {
            id: 1, name: 'Admin', email: 'admin@example.test', permissions: { manage_templates: true },
          }});
          if (path === '/api/v1/admin/users' && method === 'GET')
            return reply({ data: [user], meta: { total: 1, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/templates' && method === 'GET') {
            localStorage.setItem('admin-template-grantable-filter', url.searchParams.get('grantable'));
            return reply({ data: [premium], meta: { total: 1, current_page: 1, last_page: 1 } });
          }
          if (path === '/api/v1/admin/users/92/template-grants' && method === 'GET')
            return reply({ data: grants, meta: { total: grants.length, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/users/92/template-grants' && method === 'POST') {
            const payload = JSON.parse(options[0]?.body || '{}');
            localStorage.setItem('admin-template-grant-payload', JSON.stringify(payload));
            grants = [grant({ id: payload.template_price_id, currency: 'USD', amount_minor: 590 }), ...grants];
            return reply({ data: grants[0], created: true }, 201);
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', { url: origin + '/admin/users' })
    await waitFor(
      () =>
        evaluate(
          "Array.from(document.querySelectorAll('button')).some((button) => button.textContent.includes('Otorgar plantilla'))",
        ),
      'user row action',
    )
    await evaluate(
      "Array.from(document.querySelectorAll('button')).find((button) => button.textContent.includes('Otorgar plantilla'))?.click()",
    )
    await waitFor(
      () => evaluate("document.body.innerText.includes('Concesión para Pending User')"),
      'template grant form for selected user',
    )
    assert.equal(
      await evaluate("localStorage.getItem('admin-template-grantable-filter')"),
      '1',
      'the template selector requests only grantable templates',
    )

    await clickVisible(browser, '.template-grant-form .grant-field .p-select')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-select-option'))"),
      'template options',
    )
    await clickOption(browser, 'Premium studio')
    try {
      await waitFor(
        () =>
          evaluate(
            "document.querySelectorAll('.template-grant-form .grant-field .p-select').length === 2",
          ),
        'premium offer selector',
      )
    } catch (error) {
      const state = await evaluate(`JSON.stringify({
        selects: Array.from(document.querySelectorAll('.template-grant-form .grant-field .p-select')).map((select) => select.innerText),
        options: Array.from(document.querySelectorAll('.p-select-option')).map((option) => option.innerText),
        body: document.body.innerText.slice(-900),
      })`)
      throw new Error(error.message + ': ' + state, { cause: error })
    }
    await clickVisible(browser, '.template-grant-form .grant-field:nth-of-type(2) .p-select')
    try {
      await waitFor(
        () =>
          evaluate(
            "Array.from(document.querySelectorAll('.p-select-option')).some((option) => option.textContent.includes('USD'))",
          ),
        'active premium offers with currency and rights',
      )
    } catch (error) {
      const state = await evaluate(`JSON.stringify({
        selects: Array.from(document.querySelectorAll('.p-select')).map((select) => select.innerText),
        options: Array.from(document.querySelectorAll('.p-select-option')).map((option) => option.innerText),
        body: document.body.innerText.slice(-900),
      })`)
      throw new Error(error.message + ': ' + state, { cause: error })
    }
    await clickOption(browser, 'USD')
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-grant-form .grant-field .p-select')[1]?.innerText.includes('USD')",
        ),
      'selected USD offer',
    )
    assert.equal(
      await evaluate(
        'document.querySelector(".template-grant-form button[type=submit]")?.disabled',
      ),
      false,
      'the button becomes enabled after choosing a premium offer',
    )
    await evaluate('document.querySelector(".template-grant-form button[type=submit]")?.click()')
    try {
      await waitFor(
        () => evaluate("localStorage.getItem('admin-template-grant-payload') !== null"),
        'premium grant submission',
      )
    } catch (error) {
      const state = await evaluate(`JSON.stringify({
        selects: Array.from(document.querySelectorAll('.template-grant-form .grant-field .p-select')).map((select) => select.innerText),
        submit: document.querySelector('.template-grant-form button[type="submit"]')?.outerHTML,
        body: document.body.innerText.slice(-700),
      })`)
      throw new Error(error.message + ': ' + state, { cause: error })
    }
    assert.deepEqual(
      JSON.parse(await evaluate("localStorage.getItem('admin-template-grant-payload')")),
      {
        template_id: 41,
        template_price_id: 82,
        idempotency_key: JSON.parse(
          await evaluate("localStorage.getItem('admin-template-grant-payload')"),
        ).idempotency_key,
      },
    )
    await waitFor(
      () =>
        evaluate(
          "document.body.innerText.includes('Vigente') && document.body.innerText.includes('USD')",
        ),
      'active grant status, offer source and expiry row',
    )
    await waitFor(
      () => evaluate("!document.querySelector('.p-toast-message')"),
      'success notification dismissal',
    )

    await captureReviewScreenshot(browser, 'grants-desktop-light.png', 1440, 1000, 'light', false)
    await captureReviewScreenshot(browser, 'grants-desktop-dark.png', 1440, 1000, 'dark', false)
    await captureReviewScreenshot(browser, 'grants-mobile-light.png', 390, 844, 'light', true)
    assert.equal(
      await evaluate("getComputedStyle(document.querySelector('.grant-mobile-list')).display"),
      'grid',
      'mobile grants show as cards rather than a horizontally scrolling table',
    )
    assert.match(
      await evaluate("document.querySelector('.grant-mobile-list')?.innerText || ''"),
      /Vigente.*Vence/s,
      'mobile grant card shows its status and expiry',
    )
    await captureReviewScreenshot(browser, 'grants-mobile-dark.png', 390, 844, 'dark', true)
  },
)
