import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'Culqi card checkout refreshes a stale plan offer and waits for another user action',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      define: {
        'import.meta.env.VITE_CULQI_PUBLIC_KEY': JSON.stringify('pk_test_browser_fixture'),
        'import.meta.env.VITE_DEFAULT_PRICE_CURRENCY': JSON.stringify('PEN'),
      },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: [
        'const nativeFetch = window.fetch.bind(window);',
        'window.planCatalogRequests = 0;',
        'window.checkoutPostCount = 0;',
        'window.culqiOpenAmounts = [];',
        'window.subscriptionQuoteRequests = 0;',
        'window.CulqiCheckout = class {',
        '  constructor(publicKey, config) { window.activeCulqiCheckout = this; this.config = config; }',
        '  open() { window.culqiOpenAmounts.push(this.config.settings.amount); }',
        '  close() {}',
        '};',
        'window.issueCardToken = () => {',
        '  window.activeCulqiCheckout.token = { id: "tkn_test_offer_conflict" };',
        '  window.activeCulqiCheckout.culqi();',
        '};',
        'window.fetch = (request, ...options) => {',
        '  const path = new URL(typeof request === "string" ? request : request.url, location.href).pathname;',
        '  const body = options[0]?.body ? JSON.parse(options[0].body) : null;',
        '  const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));',
        '  if (path === "/sanctum/csrf-cookie") { document.cookie = "XSRF-TOKEN=pricing-test-token; path=/"; return Promise.resolve(new Response(null, { status: 204 })); }',
        '  if (path === "/api/v1/account/me") return response({ data: { id: 42, name: "Pricing User", email: "pricing@example.test", permissions: { manage_templates: false }, roles: ["user"] } });',
        '  if (path === "/api/v1/public/plans/availability") return response({ available: true });',
        '  if (path === "/api/v1/public/plans") {',
        '    window.planCatalogRequests += 1;',
        '    const amount = window.planCatalogRequests === 1 ? 4200 : 4500;',
        '    const offerVersion = (window.planCatalogRequests === 1 ? "a" : "b").repeat(64);',
        '    return response({ data: [{ key: "pro", name: "PRO", description: "For creating multiple digital experiences.", icon: "pi pi-crown", is_recommended: true, price_state: "confirmed", benefits: [], prices: [{ id: 77, currency: "PEN", amount_minor: amount, billing_mode: "prepaid_pass", period_days: 30, credits_included: null, checkout_methods: [{ key: "card", provider: "culqi" }], offer_version: offerVersion }] }] });',
        '  }',
        '  if (path === "/api/v1/account/checkout/subscription-options") return response({ subscriptions: [] });',
        '  if (path === "/api/v1/account/checkout/subscription-quotes" && options[0]?.method === "POST") {',
        '    window.subscriptionQuoteRequests += 1;',
        '    const amount = body.offer_version === "a".repeat(64) ? 4200 : 4500;',
        '    return response({ data: { quote_id: window.subscriptionQuoteRequests === 1 ? "00000000-0000-4000-8000-000000000071" : "00000000-0000-4000-8000-000000000072", operation: body.action, plan_key: "pro", price_id: body.price_id, payment_method: body.payment_method, currency: "PEN", amount_minor: amount, credit_minor: 0, total_minor: amount, period_days: 30, start_rule: "payment_confirmation", effective_starts_at: null, effective_ends_at: null, expires_at: new Date(Date.now() + 3600000).toISOString(), requires_deferred_change_consent: false, terms_version: "subscription-stage-2-v1", offer_version: body.offer_version, quote_version: "c".repeat(64) } }, 201);',
        '  }',
        '  if (path === "/api/v1/account/checkout/attempts" && options[0]?.method === "POST") {',
        '    window.checkoutPostCount += 1;',
        '    return response({ message: "The selected plan offer has changed." }, 409);',
        '  }',
        '  return nativeFetch(request, ...options);',
        '};',
      ].join('\n'),
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/pricing' })
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(".pricing-card--recommended .pricing-continue-button"))',
        ),
      'subscription plan cards without an individual purchase tab',
    )
    assert.equal(await evaluate('Boolean(document.querySelector(".pricing-mode-selector"))'), false)
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(".pricing-card--recommended .pricing-continue-button"))',
        ),
      'PRO card checkout button',
    )
    await evaluate(
      'document.querySelector(".pricing-card--recommended .pricing-continue-button")?.click()',
    )
    await waitFor(
      () => evaluate('Boolean(document.querySelector(".checkout-quote-terms"))'),
      'initial server quote terms',
    )
    await evaluate(
      'document.querySelector(".checkout-quote-actions .p-button:last-child")?.click()',
    )
    await waitFor(() => evaluate('window.culqiOpenAmounts.length === 1'), 'initial Culqi card form')

    await evaluate('window.issueCardToken()')
    await waitFor(
      () =>
        evaluate(
          'window.planCatalogRequests === 2 && window.checkoutPostCount === 1 && Boolean(document.querySelector(".pricing-section [role=alert]"))',
        ),
      'refreshed offer and conflict message',
    )

    const offerMessage = await evaluate(
      'document.querySelector(".pricing-section [role=alert]")?.innerText || ""',
    )
    assert.match(offerMessage, /La oferta cambi|The offer changed/)
    const refreshedPrice = await evaluate(
      'document.querySelector(".pricing-card--recommended .pricing-price-amount")?.innerText || ""',
    )
    assert.match(refreshedPrice, /45/)
    assert.equal(await evaluate('window.culqiOpenAmounts.length'), 1)
    assert.equal(await evaluate('window.checkoutPostCount'), 1)

    await waitFor(
      () =>
        evaluate(
          '!document.querySelector(".pricing-card--recommended .pricing-continue-button")?.disabled',
        ),
      'enabled checkout button for refreshed offer',
    )
    await evaluate(
      'document.querySelector(".pricing-card--recommended .pricing-continue-button")?.click()',
    )
    await waitFor(
      () => evaluate('Boolean(document.querySelector(".checkout-quote-terms"))'),
      'reconfirmed server quote terms',
    )
    await evaluate(
      'document.querySelector(".checkout-quote-actions .p-button:last-child")?.click()',
    )
    await waitFor(
      () => evaluate('window.culqiOpenAmounts.length === 2'),
      'new user initiated checkout',
    )
    assert.deepEqual(await evaluate('window.culqiOpenAmounts'), [4200, 4500])
    assert.equal(await evaluate('window.checkoutPostCount'), 1)
  },
)
