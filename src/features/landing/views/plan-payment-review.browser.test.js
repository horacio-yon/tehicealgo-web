import assert from 'node:assert/strict'
import test from 'node:test'
import { checkoutAttemptStorageKey } from '@/shared/services/checkout.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'a succeeded capture awaiting access review is not shown as granted access',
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

    const userId = 42
    const attemptUuid = '00000000-0000-4000-8000-000000000042'
    const idempotencyKey = 'payment-awaiting-access-review'
    const storageKey = checkoutAttemptStorageKey(userId)
    const savedAttempt = {
      price_id: 18,
      payment_method: 'card',
      idempotency_key: idempotencyKey,
      attempt_uuid: attemptUuid,
      plan_key: 'plus',
      action: 'purchase',
      provider: 'culqi',
    }

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        sessionStorage.setItem(${JSON.stringify(storageKey)}, ${JSON.stringify(JSON.stringify(savedAttempt))});
        window.__attemptGets = 0;
        const nativeFetch = window.fetch.bind(window);
        const plans = [{
          key: 'plus', name: 'PLUS', type: 'subscription', description: 'PLUS plan',
          icon: 'pi pi-bolt', is_recommended: false, price_state: 'confirmed', benefits: [],
          prices: [{ id: 18, currency: 'PEN', amount_minor: 2000, billing_mode: 'prepaid_pass',
            period_days: 30, credits_included: null, offer_version: '${'a'.repeat(64)}',
            checkout_methods: [{ key: 'card', provider: 'culqi' }] }],
        }];
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
          const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status, headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') return Promise.resolve(new Response(null, { status: 204 }));
          if (path === '/api/v1/account/me') return response({ data: {
            id: ${userId}, name: 'Buyer', email: 'buyer@example.test', permissions: {}, roles: ['user'],
          } });
          if (path === '/api/v1/public/plans/availability') return response({ available: true });
          if (path === '/api/v1/public/plans') return response({ data: plans });
          if (path === '/api/v1/account/checkout/subscription-options') return response({ subscriptions: [] });
          if (path === '/api/v1/account/checkout/attempts/${attemptUuid}') {
            window.__attemptGets++;
            return response({
              uuid: '${attemptUuid}', price_id: 18, plan_key: 'plus', action: 'purchase',
              provider: 'culqi', payment_method: 'card', status: 'succeeded',
              application_status: 'review_required',
              application_failure_reason: 'subscription_timeline_conflict',
              terminal_confirmed: true, requires_reconciliation: false,
              manual_review_required: true, idempotency_key: '${idempotencyKey}',
            });
          }
          return nativeFetch(request, ...options);
        };
      `,
    })
    await send('Runtime.enable')
    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/pricing',
    })

    await waitFor(
      () =>
        evaluate(
          `document.body.innerText.includes('Your payment was received and confirmed. Access is under review.') && document.body.innerText.includes('pay again while the review is in progress.')`,
        ),
      'manual review message for a succeeded payment',
    )
    const state = await evaluate(`(() => ({
      reviewMessage: document.body.innerText.includes('Your payment was received and confirmed. Access is under review.') && document.body.innerText.includes('pay again while the review is in progress.'),
      successMessage: document.body.innerText.includes('Your payment is confirmed and your access period is active.'),
      savedAttempt: sessionStorage.getItem(${JSON.stringify(storageKey)}),
      statusLookups: window.__attemptGets,
    }))()`)

    assert.equal(state.reviewMessage, true)
    assert.equal(state.successMessage, false)
    assert.equal(state.savedAttempt, JSON.stringify(savedAttempt))
    assert.ok(state.statusLookups >= 1)
  },
)
