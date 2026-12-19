import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'a plan change requires explicit consent and submits only the confirmed quote terms',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      define: {
        'import.meta.env.VITE_CULQI_PUBLIC_KEY': JSON.stringify('pk_test_subscription_fixture'),
        'import.meta.env.VITE_DEFAULT_PRICE_CURRENCY': JSON.stringify('PEN'),
      },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    const terms = {
      quote_id: '00000000-0000-4000-8000-000000000077',
      operation: 'plan_change',
      plan_key: 'pro',
      price_id: 13,
      payment_method: 'card',
      currency: 'PEN',
      amount_minor: 1990,
      credit_minor: 0,
      total_minor: 1990,
      period_days: 30,
      start_rule: 'paid_period_end',
      effective_starts_at: '2027-01-14T05:00:00.000Z',
      effective_ends_at: '2027-02-13T05:00:00.000Z',
      expires_at: '2026-12-16T23:59:00.000Z',
      requires_deferred_change_consent: true,
      terms_version: 'subscription-stage-2-v1',
      offer_version: 'b'.repeat(64),
      quote_version: 'c'.repeat(64),
    }
    const plans = [
      {
        key: 'free',
        name: 'FREE',
        type: 'free',
        description: 'Start here.',
        icon: 'pi pi-sparkles',
        is_recommended: false,
        price_state: 'free_reference',
        prices: [],
        benefits: [],
      },
      ...[
        ['plus', 'PLUS', 12, 990, false],
        ['pro', 'PRO', 13, 1990, true],
      ].map(([key, name, id, amount, recommended]) => ({
        key,
        name,
        type: 'subscription',
        description: `${name} plan.`,
        icon: 'pi pi-bolt',
        is_recommended: recommended,
        price_state: 'confirmed',
        prices: [
          {
            id,
            currency: 'PEN',
            amount_minor: amount,
            billing_mode: 'prepaid_pass',
            period_days: 30,
            credits_included: null,
            checkout_methods: [{ key: 'card', provider: 'culqi' }],
            offer_version: 'a'.repeat(64),
          },
        ],
        benefits: [],
      })),
    ]

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        localStorage.setItem('manage-template.commercial-currency', 'PEN');
        window.__quotePosts = [];
        window.__attemptPosts = [];
        window.__culqiOpens = 0;
        window.CulqiCheckout = class {
          constructor(publicKey, config) { this.config = config; window.__activeCulqi = this; }
          open() { window.__culqiOpens++; }
          close() {}
        };
        window.__submitTestToken = () => {
          window.__activeCulqi.token = { id: 'tkn_test_stage2_plan_change' };
          window.__activeCulqi.culqi();
        };
        const nativeFetch = window.fetch.bind(window);
        const planCatalog = ${JSON.stringify(plans)};
        const quoteTerms = ${JSON.stringify(terms)};
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
          const method = options[0]?.method || 'GET';
          const body = options[0]?.body ? JSON.parse(options[0].body) : null;
          const response = (value, status = 200) => Promise.resolve(new Response(JSON.stringify(value), {
            status, headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=subscription-test-token; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return response({ data: {
            id: 77, name: 'Subscription Buyer', email: 'buyer@example.test', permissions: {}, roles: ['user'],
          } });
          if (path === '/api/v1/public/plans/availability') return response({ available: true });
          if (path === '/api/v1/public/plans') return response({ data: planCatalog });
          if (path === '/api/v1/account/checkout/subscription-options') return response({
            subscriptions: [{ plan_key: 'plus', paid_until: '2027-01-14T05:00:00.000Z' }],
            conflicts: [], has_conflict: false, has_future_period: false,
            actions_by_plan: {
              plus: { operation: 'renewal', start_rule: 'paid_period_end' },
              pro: { operation: 'plan_change', start_rule: 'paid_period_end', effective_starts_at: '2027-01-14T05:00:00.000Z' },
            },
          });
          if (path === '/api/v1/account/checkout/subscription-quotes' && method === 'POST') {
            window.__quotePosts.push(body);
            return response({ data: quoteTerms }, 201);
          }
          if (path === '/api/v1/account/checkout/attempts' && method === 'POST') {
            window.__attemptPosts.push(body);
            return response({
              uuid: '00000000-0000-4000-8000-000000000078',
              price_id: 13,
              plan_key: 'pro',
              action: 'plan_change',
              provider: 'culqi',
              payment_method: 'card',
              status: 'succeeded',
              application_status: 'applied',
              amount_minor: 1990,
              currency: 'PEN',
              idempotency_key: body.idempotency_key,
              subscription_quote: quoteTerms,
              terminal_confirmed: true,
              requires_reconciliation: false,
              manual_review_required: false,
            }, 201);
          }
          return nativeFetch(request, ...options);
        };
      `,
    })

    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url: `${origin}/pricing` })
    await waitFor(
      () =>
        evaluate(
          '!document.querySelector("#app-boot") && document.querySelectorAll(".pricing-card").length === 3',
        ),
      'authenticated subscription plan cards',
    )
    await waitFor(
      () =>
        evaluate(
          '!document.querySelector(".pricing-card--recommended .pricing-continue-button")?.disabled',
        ),
      'enabled plan change checkout action',
    )
    await evaluate(
      'document.querySelector(".pricing-card--recommended .pricing-continue-button")?.click()',
    )
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(".checkout-quote-terms .checkout-deferred-consent input"))',
        ),
      'deferred plan change quote and consent',
    )
    await waitFor(
      () =>
        evaluate(`(() => {
        const dialog = document.querySelector('.checkout-quote-terms')?.closest('.public-checkout-dialog');
        if (!dialog) return false;
        const style = getComputedStyle(dialog);
        const background = style.backgroundColor.match(/rgba?\\(([^)]+)\\)/)?.[1]?.split(',').map((part) => part.trim());
        const alpha = background?.length === 4 ? Number(background[3]) : 1;
        return style.opacity === '1' && alpha === 1 && dialog.getAnimations().every((animation) => animation.playState === 'finished');
      })()`),
      'fully visible, opaque quote dialog',
    )
    const quoteLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.checkout-quote-terms')?.closest('.public-checkout-dialog');
      const content = dialog?.querySelector('.p-dialog-content');
      const label = dialog?.querySelector('.checkout-deferred-consent');
      const text = label?.querySelector('span');
      const input = label?.querySelector('input');
      const textRect = text?.getBoundingClientRect();
      const contentRect = content?.getBoundingClientRect();
      return {
        scrollWidth: content?.scrollWidth,
        clientWidth: content?.clientWidth,
        textRight: textRect?.right,
        contentRight: contentRect?.right,
        label: label?.innerText,
        checkboxWidth: input?.getBoundingClientRect().width,
      };
    })()`)
    assert.ok(quoteLayout.scrollWidth <= quoteLayout.clientWidth + 1)
    assert.ok(quoteLayout.textRight <= quoteLayout.contentRight + 1)
    assert.ok(quoteLayout.checkboxWidth >= 16 && quoteLayout.checkboxWidth <= 20)
    assert.match(quoteLayout.label, /I agree to schedule this full-price plan change/)
    assert.deepEqual(await evaluate('window.__quotePosts[0]'), {
      price_id: 13,
      payment_method: 'card',
      action: 'plan_change',
      offer_version: 'a'.repeat(64),
    })

    const desktopEvidence = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    const evidenceDirectory = resolve(
      process.cwd(),
      '..',
      'review-artifacts',
      'subscriptions-stage2',
    )
    await mkdir(evidenceDirectory, { recursive: true })
    await writeFile(
      join(evidenceDirectory, 'plan-change-quote-desktop.png'),
      Buffer.from(desktopEvidence.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () =>
        evaluate(`(() => {
        const dialog = document.querySelector('.checkout-quote-terms')?.closest('.public-checkout-dialog');
        return dialog && getComputedStyle(dialog).opacity === '1';
      })()`),
      'stable mobile quote dialog',
    )
    const mobileLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.checkout-quote-terms')?.closest('[role="dialog"]');
      const content = dialog?.querySelector('.p-dialog-content');
      const text = dialog?.querySelector('.checkout-deferred-consent span');
      const rect = dialog?.getBoundingClientRect();
      const contentRect = content?.getBoundingClientRect();
      const textRect = text?.getBoundingClientRect();
      return { scrollWidth: document.documentElement.scrollWidth, viewportWidth: innerWidth,
        left: rect?.left ?? null, right: rect?.right ?? null, consent: Boolean(document.querySelector('.checkout-deferred-consent input')),
        contentScrollWidth: content?.scrollWidth ?? null, contentClientWidth: content?.clientWidth ?? null,
        textRight: textRect?.right ?? null, contentRight: contentRect?.right ?? null };
    })()`)
    assert.equal(mobileLayout.consent, true)
    assert.ok(mobileLayout.scrollWidth <= mobileLayout.viewportWidth + 1)
    assert.ok(mobileLayout.left >= 0 && mobileLayout.right <= mobileLayout.viewportWidth + 1)
    assert.ok(mobileLayout.contentScrollWidth <= mobileLayout.contentClientWidth + 1)
    assert.ok(mobileLayout.textRight <= mobileLayout.contentRight + 1)
    const mobileEvidence = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    await writeFile(
      join(evidenceDirectory, 'plan-change-quote-mobile.png'),
      Buffer.from(mobileEvidence.data, 'base64'),
    )

    await evaluate('document.querySelector(".checkout-deferred-consent input")?.click()')
    const enabledAfterConsent = await evaluate(
      '!document.querySelector(".checkout-quote-actions button:last-child")?.disabled',
    )
    assert.equal(enabledAfterConsent, true)
    await evaluate('document.querySelector(".checkout-quote-actions button:last-child")?.click()')
    await waitFor(
      () => evaluate('window.__culqiOpens === 1'),
      'test card form after accepting deferred change',
    )
    await evaluate('window.__submitTestToken()')
    await waitFor(
      () => evaluate('window.__attemptPosts.length === 1'),
      'quote-backed payment attempt',
    )

    const attemptBody = await evaluate('window.__attemptPosts[0]')
    assert.equal(attemptBody.quote_id, terms.quote_id)
    assert.equal(attemptBody.consent_to_deferred_change, true)
    assert.equal(attemptBody.source_id, 'tkn_test_stage2_plan_change')
    for (const forbidden of [
      'price_id',
      'action',
      'payment_method',
      'offer_version',
      'amount_minor',
      'currency',
    ]) {
      assert.equal(
        Object.hasOwn(attemptBody, forbidden),
        false,
        `${forbidden} is server-owned quote data`,
      )
    }
    await waitFor(
      () =>
        evaluate(
          'document.body.innerText.includes("Your payment is confirmed. The plan change is scheduled for Jan 14, 2027; benefits start then.")',
        ),
      'scheduled benefits date after payment confirmation',
    )
  },
)

test(
  'an immediate upgrade shows its frozen credit and submits explicit replacement consent',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      define: {
        'import.meta.env.VITE_CULQI_PUBLIC_KEY': JSON.stringify('pk_test_subscription_fixture'),
        'import.meta.env.VITE_DEFAULT_PRICE_CURRENCY': JSON.stringify('PEN'),
      },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    const terms = {
      quote_id: '00000000-0000-4000-8000-000000000088',
      operation: 'immediate_upgrade',
      plan_key: 'pro',
      price_id: 13,
      payment_method: 'card',
      currency: 'PEN',
      amount_minor: 1990,
      credit_minor: 495,
      total_minor: 1495,
      period_days: 30,
      start_rule: 'proration_cutoff',
      effective_starts_at: '2026-12-16T12:00:00.000Z',
      effective_ends_at: '2027-01-15T12:00:00.000Z',
      credit_cutoff_at: '2026-12-16T12:00:00.000Z',
      source_plan_key: 'plus',
      source_paid_until: '2027-01-14T05:00:00.000Z',
      replaced_future_coverage: [
        {
          plan_key: 'plus',
          starts_at: '2027-01-14T05:00:00.000Z',
          ends_at: '2027-02-13T05:00:00.000Z',
        },
      ],
      expires_at: '2026-12-16T12:15:00.000Z',
      requires_deferred_change_consent: false,
      requires_immediate_upgrade_consent: true,
      terms_version: 'subscription-stage-3-proration-v1',
      offer_version: 'b'.repeat(64),
      quote_version: 'c'.repeat(64),
    }
    const plans = [
      {
        key: 'free',
        name: 'FREE',
        type: 'free',
        description: 'Start here.',
        icon: 'pi pi-sparkles',
        is_recommended: false,
        price_state: 'free_reference',
        prices: [],
        benefits: [],
      },
      ...[
        ['plus', 'PLUS', 12, 990, false],
        ['pro', 'PRO', 13, 1990, true],
      ].map(([key, name, id, amount, recommended]) => ({
        key,
        name,
        type: 'subscription',
        description: `${name} plan.`,
        icon: 'pi pi-bolt',
        is_recommended: recommended,
        price_state: 'confirmed',
        prices: [
          {
            id,
            currency: 'PEN',
            amount_minor: amount,
            billing_mode: 'prepaid_pass',
            period_days: 30,
            credits_included: null,
            checkout_methods: [{ key: 'card', provider: 'culqi' }],
            offer_version: 'a'.repeat(64),
          },
        ],
        benefits: [],
      })),
    ]

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        localStorage.setItem('manage-template.commercial-currency', 'PEN');
        window.__quotePosts = [];
        window.__attemptPosts = [];
        window.__culqiOpens = 0;
        window.CulqiCheckout = class {
          constructor(publicKey, config) { this.config = config; window.__activeCulqi = this; }
          open() { window.__culqiOpens++; }
          close() {}
        };
        window.__submitTestToken = () => {
          window.__activeCulqi.token = { id: 'tkn_test_stage3_immediate' };
          window.__activeCulqi.culqi();
        };
        const nativeFetch = window.fetch.bind(window);
        const planCatalog = ${JSON.stringify(plans)};
        const quoteTerms = ${JSON.stringify(terms)};
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
          const method = options[0]?.method || 'GET';
          const body = options[0]?.body ? JSON.parse(options[0].body) : null;
          const response = (value, status = 200) => Promise.resolve(new Response(JSON.stringify(value), {
            status, headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=subscription-test-token; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return response({ data: {
            id: 88, name: 'Subscription Buyer', email: 'buyer@example.test', permissions: {}, roles: ['user'],
          } });
          if (path === '/api/v1/public/plans/availability') return response({ available: true });
          if (path === '/api/v1/public/plans') return response({ data: planCatalog });
          if (path === '/api/v1/account/checkout/subscription-options') return response({
            subscriptions: [{ plan_key: 'plus', paid_until: '2027-01-14T12:00:00.000Z' }],
            conflicts: [], has_conflict: false, has_future_period: true,
            actions_by_plan: {
              plus: { operation: 'renewal', start_rule: 'paid_period_end' },
              pro: { operation: 'immediate_upgrade', start_rule: 'proration_cutoff', requires_immediate_upgrade_consent: true },
            },
          });
          if (path === '/api/v1/account/checkout/subscription-quotes' && method === 'POST') {
            window.__quotePosts.push(body);
            return response({ data: quoteTerms }, 201);
          }
          if (path === '/api/v1/account/checkout/attempts' && method === 'POST') {
            window.__attemptPosts.push(body);
            return response({
              uuid: '00000000-0000-4000-8000-000000000089', price_id: 13, plan_key: 'pro',
              action: 'immediate_upgrade', provider: 'culqi', payment_method: 'card', status: 'succeeded',
              application_status: 'applied', amount_minor: 1495, currency: 'PEN',
              idempotency_key: body.idempotency_key, subscription_quote: quoteTerms,
              terminal_confirmed: true, requires_reconciliation: false, manual_review_required: false,
            }, 201);
          }
          return nativeFetch(request, ...options);
        };
      `,
    })

    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url: `${origin}/pricing` })
    await waitFor(
      () =>
        evaluate(
          '!document.querySelector("#app-boot") && document.querySelectorAll(".pricing-card").length === 3',
        ),
      'authenticated plan cards with immediate upgrade action',
    )
    await waitFor(
      () =>
        evaluate(
          '!document.querySelector(".pricing-card--recommended .pricing-continue-button")?.disabled',
        ),
      'enabled immediate upgrade checkout action',
    )
    await evaluate(
      'document.querySelector(".pricing-card--recommended .pricing-continue-button")?.click()',
    )
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(".checkout-quote-terms .checkout-deferred-consent input"))',
        ),
      'immediate upgrade quote consent',
    )
    await waitFor(
      () =>
        evaluate(`(() => {
        const dialog = document.querySelector('.checkout-quote-terms')?.closest('.public-checkout-dialog');
        if (!dialog) return false;
        const style = getComputedStyle(dialog);
        const background = style.backgroundColor.match(/rgba?\\(([^)]+)\\)/)?.[1]?.split(',').map((part) => part.trim());
        const alpha = background?.length === 4 ? Number(background[3]) : 1;
        return style.opacity === '1' && alpha === 1 && dialog.getAnimations().every((animation) => animation.playState === 'finished');
      })()`),
      'fully visible immediate upgrade quote dialog',
    )
    const quoteUi = await evaluate(
      'document.querySelector(".checkout-quote-terms")?.innerText || ""',
    )
    assert.match(quoteUi, /Full price:.*19\.90/)
    assert.match(quoteUi, /Upgrade from Plus to Pro/)
    assert.match(quoteUi, /Current Plus coverage is paid through/)
    assert.match(quoteUi, /Scheduled Plus coverage runs from/)
    assert.match(quoteUi, /Unused paid coverage credit:.*4\.95/)
    assert.match(quoteUi, /Amount due:.*14\.95/)
    assert.match(quoteUi, /Publication rights already acquired remain unchanged/)
    assert.match(quoteUi, /I agree to replace the prepaid coverage/)
    assert.equal(await evaluate('window.__quotePosts[0].action'), 'immediate_upgrade')

    const evidenceDirectory = resolve(
      process.cwd(),
      '..',
      'review-artifacts',
      'subscriptions-stage3',
    )
    await mkdir(evidenceDirectory, { recursive: true })
    const desktopEvidence = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    await writeFile(
      join(evidenceDirectory, 'immediate-upgrade-quote-desktop.png'),
      Buffer.from(desktopEvidence.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const mobileLayout = await evaluate(`(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
      dialog: document.querySelector('.checkout-quote-terms')?.closest('[role="dialog"]')?.getBoundingClientRect().toJSON() || null,
    }))()`)
    assert.ok(mobileLayout.scrollWidth <= mobileLayout.viewportWidth + 1)
    assert.ok(
      mobileLayout.dialog &&
        mobileLayout.dialog.left >= 0 &&
        mobileLayout.dialog.right <= mobileLayout.viewportWidth + 1,
    )
    const mobileEvidence = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    await writeFile(
      join(evidenceDirectory, 'immediate-upgrade-quote-mobile.png'),
      Buffer.from(mobileEvidence.data, 'base64'),
    )

    await evaluate('document.querySelector(".checkout-deferred-consent input")?.click()')
    await evaluate('document.querySelector(".checkout-quote-actions button:last-child")?.click()')
    await waitFor(
      () => evaluate('window.__culqiOpens === 1'),
      'card tokenization after explicit immediate consent',
    )
    await evaluate('window.__submitTestToken()')
    await waitFor(
      () => evaluate('window.__attemptPosts.length === 1'),
      'immediate upgrade payment attempt',
    )
    const attemptBody = await evaluate('window.__attemptPosts[0]')
    assert.equal(attemptBody.quote_id, terms.quote_id)
    assert.equal(attemptBody.consent_to_immediate_upgrade, true)
    assert.equal(Object.hasOwn(attemptBody, 'consent_to_deferred_change'), false)
    for (const forbidden of [
      'price_id',
      'action',
      'payment_method',
      'offer_version',
      'amount_minor',
      'currency',
    ]) {
      assert.equal(
        Object.hasOwn(attemptBody, forbidden),
        false,
        `${forbidden} remains server-owned quote data`,
      )
    }
    await waitFor(
      () =>
        evaluate(
          'document.body.innerText.includes("Your payment is confirmed and your access period is active.")',
        ),
      'confirmed immediate upgrade state',
    )
  },
)
