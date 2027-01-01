import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'Purchases keeps pending and reviewed attempts and opens review by UUID without starting another payment',
  { timeout: 90_000 },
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
    const pendingUuid = 'a7b56bcd-1f77-4b58-9917-21747b2b0001'
    const reviewUuid = 'b8c67cde-2f88-4c69-8a28-32858c3c0002'
    const applicationReviewUuid = 'c9d78def-3f99-4d7a-9b39-43969d4d0003'
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'es');
        localStorage.setItem('manage-template.theme', 'light');
        window.__apiCalls = [];
        window.__paymentStatusReads = [];
        window.__paymentStatusResponses = [];
        window.__workspacePurchaseReads = [];
        window.__postCount = 0;
        window.__attemptResolved = false;
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          window.__apiCalls.push({ path, method });
          if (method !== 'GET') window.__postCount++;
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/api/v1/account/me')
            return reply({ data: { id: 91, name: 'Buyer', permissions: {} } });
          if (path === '/api/v1/account/overview')
            return reply({ data: { profile: { plan: 'free' }, metrics: {} } });
          if (path === '/api/v1/account/notifications') return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/account/purchases') {
            window.__workspacePurchaseReads.push({ path, method });
            return reply({
              data: window.__attemptResolved ? [{
                id: 14, template_id: 4, name: 'Navidad 4', amount_minor: 1000,
                currency: 'PEN', status: 'confirmed', confirmed_at: '2026-12-06T16:05:00Z',
                access: { customize: true, publish: true, download: true },
              }] : [],
              links: {}, meta: { total: window.__attemptResolved ? 1 : 0, current_page: 1, per_page: 20 },
            });
          }
          if (path === '/api/v1/account/payment-attempts') {
            const rows = [
              {
                uuid: '${pendingUuid}', product: 'template', name: 'Navidad 2', plan_key: null,
                amount_minor: 1000, currency: 'PEN', created_at: '2026-12-06T16:00:00Z', status: 'pending',
              },
              {
                uuid: '${reviewUuid}', product: 'template', name: 'Navidad 4', plan_key: null,
                amount_minor: 1000, currency: 'PEN', created_at: '2026-12-06T16:05:00Z', status: 'review',
              },
              {
                uuid: '${applicationReviewUuid}', product: 'pass', name: null, plan_key: 'plus',
                amount_minor: 2500, currency: 'PEN', created_at: '2026-12-06T16:07:00Z',
                status: 'review', application_status: 'review_required',
              },
              {
                uuid: 'd9e89ef0-4010-4e8b-8b4a-54a70e5b0004', product: 'pass', name: null,
                plan_key: 'plus', amount_minor: 2500, currency: 'PEN',
                created_at: '2026-12-06T16:10:00Z', status: 'pending',
              },
            ];
            return reply({ data: window.__attemptResolved
              ? rows.filter((row) => row.uuid !== '${reviewUuid}')
              : rows });
          }
          const templatePrefix = '/api/v1/account/template-checkout/attempts/';
          const planPrefix = '/api/v1/account/checkout/attempts/';
          if (path.startsWith(templatePrefix) || path.startsWith(planPrefix)) {
            const prefix = path.startsWith(templatePrefix) ? templatePrefix : planPrefix;
            const uuid = path.slice(prefix.length);
            const template = path.startsWith(templatePrefix);
            const resolved = window.__attemptResolved && uuid === '${reviewUuid}';
            const manualReview = uuid === '${reviewUuid}' && !resolved;
            const applicationReview = uuid === '${applicationReviewUuid}';
            window.__paymentStatusReads.push({ path, method });
            const response = {
              uuid, product: template ? 'template' : 'pass',
              ...(template ? { template_id: 4, template_slug: 'navidad4' } : { plan_key: 'plus' }),
              status: applicationReview || resolved ? 'succeeded' : 'pending',
              application_status: applicationReview ? 'review_required' : null,
              application_failure_reason: applicationReview ? 'subscription_timeline_conflict' : null,
              manual_review_required: applicationReview || manualReview,
              terminal_confirmed: applicationReview || resolved,
              purchase_confirmed: resolved,
              amount_minor: 1000, currency: 'PEN',
              provider: 'mercadopago', capture_available: false,
            };
            window.__paymentStatusResponses.push(response);
            return reply(response);
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/dashboard/purchases' })
    await waitFor(
      () => evaluate("document.body?.innerText.includes('Pagos por confirmar')"),
      'persistent payment attempts section',
    )
    assert.equal(await evaluate("document.body?.innerText.includes('Navidad 2')"), true)
    assert.equal(await evaluate("document.body?.innerText.includes('Navidad 4')"), true)
    assert.equal(await evaluate("document.body?.innerText.includes('PLUS')"), true)
    assert.equal(await evaluate("document.body?.innerText.includes('Verificando')"), true)
    assert.equal(await evaluate("document.body?.innerText.includes('En revisión')"), true)
    assert.equal(
      await evaluate(
        "document.body?.innerText.includes('No pudimos confirmar el resultado. No vuelvas a pagar mientras lo revisamos')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.body?.innerText.includes('Pago confirmado · acceso en revisi\\u00f3n')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.body?.innerText.includes('Recibimos y confirmamos el pago. El acceso est\\u00e1 en revisi\\u00f3n. No vuelvas a pagar mientras se completa la revisi\\u00f3n.')",
      ),
      true,
    )

    await evaluate(`document.querySelector('a[href*="attempt=${pendingUuid}"]').click()`)
    await waitFor(
      () => evaluate('window.__paymentStatusReads.length === 1'),
      'GET of the pending attempt by UUID',
    )
    assert.equal(await evaluate('window.__paymentStatusReads[0].method'), 'GET')
    assert.equal(await evaluate('window.__paymentStatusResponses[0].status'), 'pending')
    await waitFor(
      () => evaluate("document.body?.innerText.includes('Consultando el estado del pago...')"),
      'pending attempt is shown as being verified',
    )
    await new Promise((resolve) => setTimeout(resolve, 5200))
    assert.equal(await evaluate('window.__paymentStatusReads.length'), 2)
    assert.equal(await evaluate('window.__postCount'), 0)

    await send('Page.navigate', { url: origin + '/dashboard/purchases' })
    await waitFor(
      () => evaluate("document.body?.innerText.includes('Pagos por confirmar')"),
      'Purchases reload before inspecting the review attempt',
    )

    const reviewHref = await evaluate(`
      document.querySelector('a[href*="attempt=${reviewUuid}"]')?.getAttribute('href')
    `)
    assert.equal(
      reviewHref,
      '/dashboard/payment-return?product=template&attempt=' + reviewUuid + '&inspect=1',
    )
    await evaluate(`document.querySelector('a[href*="attempt=${reviewUuid}"]').click()`)
    await waitFor(
      () => evaluate('window.__paymentStatusReads.length === 1'),
      'GET of the existing attempt by UUID',
    )
    assert.equal(
      await evaluate(
        "document.body?.innerText.includes('No pudimos confirmar el resultado. No vuelvas a pagar mientras lo revisamos')",
      ),
      true,
    )
    assert.equal(
      await evaluate('window.__paymentStatusReads[0].path.endsWith("' + reviewUuid + '")'),
      true,
    )
    assert.equal(await evaluate('window.__paymentStatusReads[0].method'), 'GET')
    assert.equal(await evaluate('new URLSearchParams(location.search).get("inspect")'), '1')
    assert.equal(await evaluate('window.__postCount'), 0)

    await new Promise((resolve) => setTimeout(resolve, 5200))
    assert.equal(await evaluate('window.__paymentStatusReads.length'), 1)
    assert.equal(await evaluate('window.__postCount'), 0)

    await evaluate(`
      window.__attemptResolved = true;
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Consultar estado del pago'))
        ?.click();
    `)
    await waitFor(
      () => evaluate('window.__paymentStatusReads.length === 2'),
      'manual GET observes Laravel-confirmed payment',
    )
    await waitFor(
      () =>
        evaluate(
          "document.body?.innerText.includes('El pago está confirmado y tu período de acceso está activo.')",
        ),
      'Laravel-confirmed success state',
    )
    assert.equal(await evaluate('window.__paymentStatusResponses.at(-1).status'), 'succeeded')
    assert.equal(await evaluate('window.__postCount'), 0)

    await evaluate('document.querySelector(\'a[href="/dashboard/purchases"]\').click()')
    await waitFor(
      () => evaluate("location.pathname === '/dashboard/purchases'"),
      'confirmed payment returns to Purchases',
    )
    await waitFor(
      () => evaluate('window.__workspacePurchaseReads.length >= 2'),
      'Purchases refreshes its normal verified history',
    )
    await waitFor(
      () => evaluate("document.querySelector('.admin-surface')?.innerText.includes('Navidad 4')"),
      'confirmed template appears as a normal purchase',
    )
    assert.equal(
      await evaluate(
        `document.querySelector('.pending-payment-list a[href*="attempt=${reviewUuid}"]') === null`,
      ),
      true,
      'resolved attempt is removed from the pending list',
    )
    assert.equal(await evaluate('window.__postCount'), 0)

    await evaluate(`
      window.__paymentStatusReads = [];
      window.__paymentStatusResponses = [];
      document.querySelector('a[href*="attempt=${applicationReviewUuid}"]').click();
    `)
    await waitFor(
      () => evaluate('window.__paymentStatusReads.length === 1'),
      'GET of the captured payment awaiting access application',
    )
    await waitFor(
      () =>
        evaluate(
          "document.body?.innerText.includes('Recibimos y confirmamos el pago. El acceso est\\u00e1 en revisi\\u00f3n. No vuelvas a pagar mientras se completa la revisi\\u00f3n.')",
        ),
      'history status explains confirmed payment and access review',
    )
    assert.equal(await evaluate('window.__paymentStatusResponses[0].status'), 'succeeded')
    assert.equal(
      await evaluate('window.__paymentStatusResponses[0].application_status'),
      'review_required',
    )
    assert.equal(
      await evaluate(
        "document.body?.innerText.includes('No pudimos confirmar el resultado. No vuelvas a pagar mientras lo revisamos')",
      ),
      false,
    )
    assert.equal(await evaluate('window.__postCount'), 0)
  },
)

test(
  'Purchases refreshes its lists and inspects PayPal attempts with GET only while preserving normal return capture',
  { timeout: 90_000 },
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
    const paypalAttemptUuid = 'd9e89ef0-4010-4e8b-8b4a-54a70e5b0004'
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'es');
        localStorage.setItem('manage-template.theme', 'light');
        document.cookie = 'XSRF-TOKEN=browser-test';
        window.__apiCalls = [];
        window.__purchaseReads = 0;
        window.__attemptListReads = 0;
        window.__statusReads = [];
        window.__capturePosts = [];
        window.__attemptCreatePosts = [];
        window.__postCount = 0;
        window.__normalReturn = sessionStorage.getItem('paypal-normal-return') === '1';
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          window.__apiCalls.push({ path, method });
          if (method !== 'GET') window.__postCount++;
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie')
            return Promise.resolve(new Response(null, { status: 204 }));
          if (path === '/api/v1/account/me')
            return reply({ data: { id: 91, name: 'Buyer', permissions: {} } });
          if (path === '/api/v1/account/overview')
            return reply({ data: { profile: { plan: 'free' }, metrics: {} } });
          if (path === '/api/v1/account/notifications') return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/account/purchases') {
            window.__purchaseReads++;
            return reply({ data: [], links: {}, meta: { total: 0, current_page: 1, per_page: 20 } });
          }
          if (path === '/api/v1/account/payment-attempts') {
            window.__attemptListReads++;
            return reply({ data: [{
              uuid: '${paypalAttemptUuid}', product: 'pass', name: null, plan_key: 'plus',
              amount_minor: 3000, currency: 'PEN', created_at: '2026-12-07T12:00:00Z',
              status: 'pending',
            }] });
          }
          const passAttemptPath = '/api/v1/account/checkout/attempts/${paypalAttemptUuid}';
          if (path === passAttemptPath) {
            window.__statusReads.push({ path, method });
            return reply({
              uuid: '${paypalAttemptUuid}', product: 'pass', plan_key: 'plus',
              provider: 'paypal', status: 'pending', terminal_confirmed: false,
              manual_review_required: false, capture_available: window.__capturePosts.length === 0,
              amount_minor: 3000, currency: 'PEN',
            });
          }
          const capturePath = '/api/v1/account/hosted-checkout/pass/attempts/${paypalAttemptUuid}/capture';
          if (path === capturePath) {
            window.__capturePosts.push({ path, method });
            return reply({ status: 'pending' });
          }
          if (method === 'POST' && path === '/api/v1/account/checkout/attempts')
            window.__attemptCreatePosts.push({ path, method });
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/dashboard/purchases' })
    await waitFor(
      () =>
        evaluate(
          "document.body?.innerText.includes('Pagos por confirmar') && document.body?.innerText.includes('PLUS')",
        ),
      'Purchases loads the pending PayPal attempt',
    )
    assert.ok(await evaluate('window.__purchaseReads >= 1'))
    assert.ok(await evaluate('window.__attemptListReads >= 1'))

    await evaluate(`
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Actualizar'))
        ?.click();
    `)
    await waitFor(
      () => evaluate('window.__purchaseReads >= 2 && window.__attemptListReads >= 2'),
      'Refresh reloads both purchase history and pending attempts',
    )

    const paypalAttemptHref = await evaluate(`
      document.querySelector('a[href*="attempt=${paypalAttemptUuid}"]')?.getAttribute('href')
    `)
    assert.equal(
      paypalAttemptHref,
      '/dashboard/payment-return?product=pass&attempt=' + paypalAttemptUuid + '&inspect=1',
    )
    await evaluate(`document.querySelector('a[href*="attempt=${paypalAttemptUuid}"]').click()`)
    await waitFor(() => evaluate('window.__statusReads.length === 1'), 'PayPal attempt GET')
    assert.equal(await evaluate('window.__statusReads[0].method'), 'GET')
    assert.equal(await evaluate('new URLSearchParams(location.search).get("inspect")'), '1')
    assert.equal(await evaluate('window.__capturePosts.length'), 0)
    assert.equal(await evaluate('window.__attemptCreatePosts.length'), 0)
    assert.equal(await evaluate('window.__postCount'), 0)

    await new Promise((resolve) => setTimeout(resolve, 5200))
    assert.equal(await evaluate('window.__statusReads.length'), 2)
    assert.equal(
      await evaluate('window.__statusReads.every((call) => call.method === "GET")'),
      true,
    )
    assert.equal(await evaluate('window.__capturePosts.length'), 0)
    assert.equal(await evaluate('window.__attemptCreatePosts.length'), 0)
    assert.equal(await evaluate('window.__postCount'), 0)

    await waitFor(
      () =>
        evaluate(
          '[...document.querySelectorAll("button")].some((button) => button.textContent.includes("Consultar estado del pago") && !button.disabled)',
        ),
      'manual status button is ready',
    )
    await evaluate(`
      [...document.querySelectorAll('button')]
        .find((button) => button.textContent.includes('Consultar estado del pago'))
        ?.click();
    `)
    await waitFor(() => evaluate('window.__statusReads.length === 3'), 'manual PayPal status GET')
    assert.equal(await evaluate('window.__statusReads[2].method'), 'GET')
    assert.equal(await evaluate('window.__capturePosts.length'), 0)
    assert.equal(await evaluate('window.__attemptCreatePosts.length'), 0)
    assert.equal(await evaluate('window.__postCount'), 0)

    await evaluate("sessionStorage.setItem('paypal-normal-return', '1')")
    await send('Page.navigate', {
      url: origin + '/dashboard/payment-return?product=pass&attempt=' + paypalAttemptUuid,
    })
    await waitFor(
      () => evaluate('window.__normalReturn === true'),
      'normal PayPal return mode is loaded without inspect',
    )
    await waitFor(
      () => evaluate('window.__statusReads.length >= 1'),
      'normal PayPal return still checks the same attempt',
    )
    await waitFor(
      () => evaluate('window.__capturePosts.length === 1'),
      'normal PayPal return still captures when Laravel reports capture_available',
    )
    await waitFor(() => evaluate('window.__statusReads.length >= 2'), 'post-capture status GET')
    assert.equal(
      await evaluate('window.__capturePosts[0].path'),
      '/api/v1/account/hosted-checkout/pass/attempts/' + paypalAttemptUuid + '/capture',
    )
    assert.equal(await evaluate('window.__capturePosts[0].method'), 'POST')
    assert.equal(await evaluate('window.__attemptCreatePosts.length'), 0)
    assert.equal(await evaluate('window.__postCount'), 1)
  },
)
