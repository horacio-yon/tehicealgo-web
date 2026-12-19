import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'saves the selected PEN card provider and reloads the persisted selection',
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
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        const settings = () => ({ data: {
          active_pen_card_provider: localStorage.getItem('browser-provider-selection') || 'mercadopago',
          real_charges_enabled: false,
          providers: { mercadopago: { selectable: true }, culqi: { selectable: true } },
        }});
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          const reply = (body) => Promise.resolve(new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=browser-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return reply({ data: {
            id: 92, name: 'Admin', email: 'admin@example.test', permissions: { manage_templates: true },
          }});
          if (path === '/api/v1/admin/payment-notifications') return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/admin/payment-provider-settings' && method === 'PUT') {
            const body = JSON.parse(options[0]?.body || '{}');
            localStorage.setItem('browser-provider-selection', body.active_pen_card_provider);
            localStorage.setItem('browser-provider-save-count', String(Number(localStorage.getItem('browser-provider-save-count') || '0') + 1));
            return reply(settings());
          }
          if (path === '/api/v1/admin/payment-provider-settings') return reply(settings());
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', { url: origin + '/admin/settings' })

    await waitFor(
      () =>
        evaluate('document.querySelector(\'input[value=\\"mercadopago\\"]\')?.checked === true'),
      'initial provider selection',
    )
    await evaluate('document.querySelector(\'input[value=\\"culqi\\"]\').click()')
    await waitFor(
      () => evaluate("!document.querySelector('.admin-payment-provider-actions button')?.disabled"),
      'enabled save action',
    )
    await evaluate("document.querySelector('.admin-payment-provider-actions button').click()")
    await waitFor(
      () => evaluate("document.querySelector('[role=status]')?.textContent.includes('Se guardó')"),
      'save confirmation',
    )
    assert.equal(await evaluate("localStorage.getItem('browser-provider-selection')"), 'culqi')
    assert.equal(await evaluate("localStorage.getItem('browser-provider-save-count')"), '1')

    await send('Page.reload')
    await waitFor(
      () => evaluate('document.querySelector(\'input[value=\\"culqi\\"]\')?.checked === true'),
      'provider selection after reload',
    )
    assert.equal(await evaluate("localStorage.getItem('browser-provider-save-count')"), '1')
  },
)
