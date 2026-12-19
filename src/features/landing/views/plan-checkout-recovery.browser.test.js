import assert from 'node:assert/strict'
import test from 'node:test'
import { hostedStorageKey } from '@/shared/services/hostedCheckout.js'
import { yapeStorageKey } from '@/shared/services/yapeCheckout.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'a pending PLUS Mercado Pago or Yape attempt stays recoverable and blocks other plan charges',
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
    const hostedUuid = '00000000-0000-4000-8000-000000000018'
    const yapeUuid = '00000000-0000-4000-8000-000000000019'
    const hostedKey = 'plus-hosted-uncertain-key'
    const yapeKey = 'plus-yape-uncertain-key'
    const pending = (uuid, key, method) => ({
      priceId: 18,
      method,
      key,
      uuid,
      action: 'purchase',
      subscriptionLink: null,
      option: { key: method, provider: 'mercadopago' },
      postMayHaveStarted: true,
    })

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        localStorage.setItem('manage-template.commercial-currency', 'PEN');
        sessionStorage.setItem(${JSON.stringify(hostedStorageKey(userId, 'pass'))}, ${JSON.stringify(JSON.stringify(pending(hostedUuid, hostedKey, 'card')))});
        sessionStorage.setItem(${JSON.stringify(yapeStorageKey(userId, 'pass'))}, ${JSON.stringify(JSON.stringify(pending(yapeUuid, yapeKey, 'yape')))});
        const nativeFetch = window.fetch.bind(window);
        window.__checkoutPosts = [];
        window.__checkoutGets = [];
        const plans = [
          { key: 'plus', name: 'PLUS', type: 'subscription', description: 'PLUS plan', icon: 'pi pi-bolt', is_recommended: false, price_state: 'confirmed', benefits: [], prices: [
            { id: 18, currency: 'PEN', amount_minor: 2000, billing_mode: 'prepaid_pass', period_days: 30, credits_included: null, offer_version: '${'a'.repeat(64)}', checkout_methods: [{ key: 'card', provider: 'mercadopago' }, { key: 'yape', provider: 'mercadopago' }] },
          ] },
          { key: 'pro', name: 'PRO', type: 'subscription', description: 'PRO plan', icon: 'pi pi-crown', is_recommended: true, price_state: 'confirmed', benefits: [], prices: [
            { id: 28, currency: 'PEN', amount_minor: 4000, billing_mode: 'prepaid_pass', period_days: 30, credits_included: null, offer_version: '${'b'.repeat(64)}', checkout_methods: [{ key: 'card', provider: 'mercadopago' }, { key: 'yape', provider: 'mercadopago' }] },
          ] },
        ];
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
          if (path === '/sanctum/csrf-cookie') { document.cookie = 'XSRF-TOKEN=plan-recovery-test; path=/'; return Promise.resolve(new Response(null, { status: 204 })); }
          if (path === '/api/v1/account/me') return response({ data: { id: ${userId}, name: 'Buyer', email: 'buyer@example.test', permissions: {}, roles: ['user'] } });
          if (path === '/api/v1/public/plans/availability') return response({ available: true });
          if (path === '/api/v1/public/plans') return response({ data: plans });
          if (path === '/api/v1/account/checkout/subscription-options') return response({ subscriptions: [] });
          if (path.startsWith('/api/v1/account/checkout/attempts/') && path !== '/api/v1/account/checkout/attempts/by-idempotency-key') {
            const uuid = path.split('/').pop();
            const yape = uuid === '${yapeUuid}';
            window.__checkoutGets.push({ uuid, yape });
            const mismatch = new URL(location.href).searchParams.get('mismatch');
            const provider = mismatch === 'provider' && !yape ? 'paypal' : 'mercadopago';
            const paymentMethod = mismatch === 'method' && yape ? 'card' : yape ? 'yape' : 'card';
            return response({ uuid, price_id: 18, plan_key: 'plus', action: 'purchase', provider, payment_method: paymentMethod, status: 'pending', amount_minor: 2000, currency: 'PEN', terminal_confirmed: false, requires_reconciliation: true, manual_review_required: false, approval_url: null, idempotency_key: yape ? '${yapeKey}' : '${hostedKey}' });
          }
          if (path === '/api/v1/account/checkout/attempts' && method === 'POST') {
            window.__checkoutPosts.push(JSON.parse(options[0]?.body || '{}'));
          }
          return nativeFetch(request, ...options);
        };
      `,
    })

    await send('Runtime.enable')
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/pricing' })

    await waitFor(
      () => evaluate("document.querySelectorAll('.pricing-card').length === 2"),
      'PLUS and PRO plan cards',
    )
    await waitFor(
      () =>
        evaluate(`(() => {
          const plus = [...document.querySelectorAll('.pricing-card')].find(card => card.querySelector('h2')?.textContent.trim().toLowerCase() === 'plus');
          return Boolean(plus?.querySelector('.hosted-checkout__state-content [role=status]')) && plus?.querySelector('.yape-checkout button')?.textContent.includes('Check Yape');
        })()`),
      'the PLUS recovery state for both providers',
    )

    const states = await evaluate(`(() => {
      const cards = [...document.querySelectorAll('.pricing-card')];
      const find = name => cards.find(card => card.querySelector('h2')?.textContent.trim().toLowerCase() === name.toLowerCase());
      const plus = find('PLUS');
      const pro = find('PRO');
      return {
        plusHostedStatus: Boolean(plus?.querySelector('.hosted-checkout__state-content [role=status]')),
        proHostedStatus: Boolean(pro?.querySelector('.hosted-checkout__state-content [role=status]')),
        plusYapeAction: plus?.querySelector('.yape-checkout button')?.textContent.trim() || '',
        proYapeAction: pro?.querySelector('.yape-checkout button')?.textContent.trim() || '',
        proCheckoutActionCount: pro?.querySelectorAll('.hosted-checkout button, .yape-checkout > button, .pricing-continue-button').length || 0,
        hostedRecovery: JSON.parse(sessionStorage.getItem(${JSON.stringify(hostedStorageKey(userId, 'pass', null, 'plus', 18, 'purchase', 'mercadopago', 'template', null, 'card'))}) || 'null'),
        yapeRecovery: JSON.parse(sessionStorage.getItem(${JSON.stringify(yapeStorageKey(userId, 'pass', null, 'plus', 18, 'purchase', 'template', null, 'yape'))}) || 'null'),
        proHostedRecovery: sessionStorage.getItem(${JSON.stringify(hostedStorageKey(userId, 'pass', null, 'pro', 28, 'purchase', 'mercadopago', 'template', null, 'card'))}),
        proYapeRecovery: sessionStorage.getItem(${JSON.stringify(yapeStorageKey(userId, 'pass', null, 'pro', 28, 'purchase', 'template', null, 'yape'))}),
        checkoutPosts: window.__checkoutPosts,
      };
    })()`)

    assert.equal(states.plusHostedStatus, true)
    assert.equal(states.proHostedStatus, false)
    assert.match(states.plusYapeAction, /Check Yape/i)
    assert.equal(states.proYapeAction, '')
    assert.equal(states.proCheckoutActionCount, 0)
    assert.equal(states.hostedRecovery?.uuid, hostedUuid)
    assert.equal(states.hostedRecovery?.key, hostedKey)
    assert.equal(states.yapeRecovery?.uuid, yapeUuid)
    assert.equal(states.yapeRecovery?.key, yapeKey)
    assert.equal(states.proHostedRecovery, null)
    assert.equal(states.proYapeRecovery, null)
    assert.deepEqual(states.checkoutPosts, [])

    for (const mismatch of ['provider', 'method']) {
      await send('Page.navigate', { url: origin + '/pricing?mismatch=' + mismatch })
      await waitFor(
        () =>
          evaluate(
            '(() => { const plus = document.querySelectorAll(".pricing-card")[0]; return Boolean(plus && [...plus.querySelectorAll(".hosted-checkout [role=status], .yape-checkout [role=alert]")].some(message => message.textContent.includes("An unresolved payment does not match"))); })()',
          ),
        'plan checkout recovery selection mismatch (' + mismatch + ')',
      )
      const conflictState = await evaluate(
        "(() => { const plus = document.querySelectorAll('.pricing-card')[0]; const hostedWarning = [...plus.querySelectorAll('.hosted-checkout [role=status], .hosted-checkout [role=alert]')].map(message => message.textContent.trim()).find(text => text.includes('An unresolved payment does not match')) || ''; const yapeWarning = [...plus.querySelectorAll('.yape-checkout [role=alert]')].map(message => message.textContent.trim()).find(text => text.includes('An unresolved payment does not match')) || ''; return { hostedWarning, yapeWarning, hostedStatusButton: [...plus.querySelectorAll('.hosted-checkout button')].some(button => button.textContent.includes('Check payment status')), yapeStatusButton: [...plus.querySelectorAll('.yape-checkout button')].some(button => button.textContent.includes('Check payment status')), yapeDialog: Boolean(document.querySelector('.yape-checkout-dialog')), posts: window.__checkoutPosts, gets: window.__checkoutGets.length }; })()",
      )
      if (mismatch === 'provider') {
        assert.match(conflictState.hostedWarning, /unresolved payment does not match/i)
        assert.equal(conflictState.hostedStatusButton, true)
      } else {
        assert.equal(conflictState.hostedWarning, '')
        assert.match(conflictState.yapeWarning, /unresolved payment does not match/i)
        assert.equal(conflictState.yapeStatusButton, true)
      }
      assert.equal(conflictState.yapeDialog, false)
      assert.deepEqual(conflictState.posts, [])

      const selector = mismatch === 'provider' ? '.hosted-checkout' : '.yape-checkout'
      await evaluate(
        `(() => { const root = document.querySelector('.pricing-card:nth-child(1) ${selector}'); const button = [...root.querySelectorAll('button')].find(item => item.textContent.includes('Check payment status')); button?.click(); })()`,
      )
      await waitFor(
        () => evaluate(`window.__checkoutGets.length > ${conflictState.gets}`),
        'status lookup for mismatched ' + mismatch + ' attempt',
      )
      assert.equal(await evaluate('window.__checkoutPosts.length'), 0)
    }
  },
)
