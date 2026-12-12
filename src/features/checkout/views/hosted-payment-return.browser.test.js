import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'hosted payment return keeps the attempt pending and offers the template destination after a rejected provider return',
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
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'es');
        localStorage.setItem('manage-template.theme', 'light');
        window.__paymentAttemptCalls = [];
        window.__paymentAttemptResponses = [];
        window.__paymentPostCount = 0;
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          if (method === 'POST' && path.includes('/attempts')) window.__paymentPostCount++;
          const fixture = new URLSearchParams(location.search);
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/api/v1/auth/me') return reply({ data: { id: 91, name: 'Buyer', permissions: {} } });
          if (path === '/api/v1/workspace/overview') return reply({ data: { profile: { plan: 'free' }, metrics: {} } });
          if (path === '/api/v1/notifications') return reply({ data: [], unread_count: 0 });
          const template = {
            id: 2,
            name: 'navidad2',
            slug: 'navidad2',
            description: 'A digital gift template.',
            status: 'published',
            is_premium: true,
            prices: [],
            rights: { preview: true, customize: false, publish: false, download: false },
            capabilities: { product_details: true },
            category: null,
            tags: [],
            thumbnail: { status: 'missing', url: null },
            cover: null,
          };
          if (path === '/api/v1/templates/navidad2') return reply({ data: template });
          if (path === '/api/v1/templates/navidad2/experience')
            return reply({ data: { template, template_features: [], plans: [] } });
          if (path === '/api/v1/templates/navidad2/purchase-offers')
            return reply({ data: { purchase_offers: [] } });
          const templatePrefix = '/api/v1/template-checkout/attempts/';
          const planPrefix = '/api/v1/checkout/attempts/';
          const templateAttempt = path.startsWith(templatePrefix) ? path.slice(templatePrefix.length) : null;
          const planAttempt = path.startsWith(planPrefix) ? path.slice(planPrefix.length) : null;
          if (templateAttempt || planAttempt) {
            window.__paymentAttemptCalls.push(path);
            const product = templateAttempt ? 'template' : 'pass';
            const scenario = fixture.get('scenario');
            const status = scenario === 'yape-pending' ? 'pending'
              : scenario === 'manual-review' ? 'review'
                : scenario === 'card-expired' ? 'expired'
                  : scenario === 'template-confirmed' ? 'succeeded' : 'failed';
            const response = {
              uuid: templateAttempt || planAttempt,
              product,
              template_id: 2,
              template_slug: 'navidad2',
              provider: product === 'pass' ? 'paypal' : 'mercadopago',
              payment_method: fixture.get('method') || 'yape',
              status,
              terminal_confirmed: ['failed', 'expired', 'succeeded'].includes(status),
              manual_review_required: scenario === 'manual-review',
              purchase_confirmed: scenario === 'template-confirmed',
              capture_available: false,
              amount_minor: 1000,
              currency: 'PEN',
            };
            window.__paymentAttemptResponses.push(response);
            return reply(response);
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })

    const attemptUuid = '5fc2c7fb-5636-40d8-b67c-a9a9d3e6777f'
    const navigateToReturn = async (product, scenario, method, collectionStatus = 'rejected') => {
      const query = new URLSearchParams({
        product,
        attempt: attemptUuid,
        collection_status: collectionStatus,
        scenario,
        method,
      })
      await send('Page.navigate', { url: origin + '/dashboard/payment-return?' + query })
      await waitFor(
        () => evaluate('window.__paymentAttemptCalls.length > 0'),
        scenario + ' Laravel attempt lookup',
      )
      await waitFor(
        () => evaluate("document.querySelector('.user-shell') && document.body.innerText"),
        scenario + ' return page render',
      )
      assert.equal(
        await evaluate("new URLSearchParams(location.search).get('attempt')"),
        attemptUuid,
      )
      assert.equal(
        await evaluate("new URLSearchParams(location.search).get('collection_status')"),
        collectionStatus,
      )
      const calls = await evaluate('window.__paymentAttemptCalls')
      assert.equal(calls.at(-1).endsWith(attemptUuid), true)
    }

    await navigateToReturn('template', 'yape-pending', 'yape', 'approved')
    assert.equal(await evaluate("location.pathname === '/dashboard/payment-return'"), true)
    assert.equal(
      await evaluate("document.body.innerText.includes('Consultando el estado del pago...')"),
      true,
    )
    assert.equal(
      await evaluate("document.body.innerText.includes('El pago no se completó.')"),
      false,
    )
    assert.equal(
      await evaluate(
        'document.querySelector(\'a[href="/catalog?template=navidad2"]\')?.textContent.trim()',
      ),
      'Volver a esta plantilla',
    )
    assert.equal(
      await evaluate("document.body.innerText.includes('Consultar estado del pago')"),
      true,
    )
    assert.equal(await evaluate('window.__paymentAttemptResponses.at(-1).status'), 'pending')
    assert.equal(await evaluate('window.__paymentPostCount'), 0)

    await evaluate('document.querySelector(\'a[href="/catalog?template=navidad2"]\').click()')
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && new URLSearchParams(location.search).get('template') === 'navidad2'",
        ),
      'return link opens the same template detail',
    )
    await waitFor(
      () =>
        evaluate("document.querySelector('#experience-title')?.textContent.trim() === 'navidad2'"),
      'same template detail is rendered',
    )
    assert.equal(await evaluate('window.__paymentAttemptResponses.at(-1).status'), 'pending')
    assert.equal(await evaluate('window.__paymentPostCount'), 0)

    const confirmedReturn = new URLSearchParams({
      product: 'template',
      attempt: attemptUuid,
      collection_status: 'rejected',
      scenario: 'template-confirmed',
      method: 'card',
    })
    await send('Page.navigate', {
      url: origin + '/dashboard/payment-return?' + confirmedReturn,
    })
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && new URLSearchParams(location.search).get('template') === 'navidad2'",
        ),
      'Laravel-confirmed template purchase redirects to its detail despite the provider URL status',
    )
    assert.equal(await evaluate('window.__paymentAttemptResponses.at(-1).purchase_confirmed'), true)
    assert.equal(await evaluate('window.__paymentPostCount'), 0)

    await navigateToReturn('template', 'yape-failed', 'yape')
    await waitFor(
      () =>
        evaluate("document.body.innerText.includes('El pago falló. Puedes intentarlo de nuevo.')"),
      'Laravel-confirmed Yape failure message',
    )
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('El intento de pago venció. Puedes iniciar un nuevo pago.')",
      ),
      false,
    )
    assert.equal(
      await evaluate(
        'document.querySelector(\'a[href="/catalog?template=navidad2"]\')?.textContent.trim()',
      ),
      'Volver a esta plantilla',
    )

    await navigateToReturn('template', 'card-expired', 'card')
    await waitFor(
      () =>
        evaluate(
          "document.body.innerText.includes('El intento de pago venció. Puedes iniciar un nuevo pago.')",
        ),
      'Laravel-confirmed card expiration message',
    )
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('El pago falló. Puedes intentarlo de nuevo.')",
      ),
      false,
    )
    assert.equal(
      await evaluate(
        'document.querySelector(\'a[href="/catalog?template=navidad2"]\')?.textContent.trim()',
      ),
      'Volver a esta plantilla',
    )

    await navigateToReturn('pass', 'plan-failed', 'card')
    await waitFor(
      () =>
        evaluate("document.body.innerText.includes('El pago falló. Puedes intentarlo de nuevo.')"),
      'Laravel-confirmed plan failure message',
    )
    assert.equal(
      await evaluate('document.querySelector(\'a[href="/pricing"]\')?.textContent.trim()'),
      'Volver a los planes',
    )

    await navigateToReturn('template', 'manual-review', 'card')
    await waitFor(
      () =>
        evaluate(
          "document.body.innerText.includes('No pudimos confirmar el resultado. No vuelvas a pagar mientras lo revisamos')",
        ),
      'manual-review guidance for an order without a provider terminal status',
    )
    assert.equal(await evaluate('window.__paymentAttemptResponses.at(-1).status'), 'review')
    assert.equal(
      await evaluate('window.__paymentAttemptResponses.at(-1).terminal_confirmed'),
      false,
    )
    assert.equal(
      await evaluate("document.body.innerText.includes('El pago no se completó.')"),
      false,
    )
    const manualReviewResponseCount = await evaluate('window.__paymentAttemptResponses.length')
    await new Promise((resolve) => setTimeout(resolve, 5200))
    assert.equal(
      await evaluate('window.__paymentAttemptResponses.length'),
      manualReviewResponseCount,
      'manual review stops automatic status polling',
    )
  },
)
