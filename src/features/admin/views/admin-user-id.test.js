import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'admin users table shows real backend user ID and copies it on desktop and mobile, and dashboard shows support banner',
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
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        window.__copiedIds = [];
        window.__logoutCalled = 0;
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: {
            writeText: (text) => {
              window.__copiedIds.push(text);
              return Promise.resolve();
            },
          },
        });
        const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status, headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          if (url.pathname === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (!url.pathname.startsWith('/api/')) {
            return nativeFetch(request, ...options);
          }
          if (url.pathname === '/api/v1/auth/logout') {
            window.__logoutCalled += 1;
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (url.pathname === '/api/v1/account/me') {
            return response({
              data: {
                id: 4,
                name: 'Admin Tester',
                email: 'admin@example.test',
                permissions: { manage_templates: true },
                roles: ['Admin'],
                email_verified: true,
                support_session: new URL(location.href).searchParams.get('support') === '1'
                  ? { active: true, id: '11111111-1111-4111-8111-111111111111', expires_at: '2026-12-26T18:30:00Z' }
                  : undefined,
              },
            });
          }
          if (url.pathname === '/api/v1/public/platform-config') {
            return response({ data: { frontend_url: location.origin } });
          }
          if (url.pathname === '/api/v1/account/overview') {
            return response({ data: {
              profile: { plan: 'free' },
              metrics: { available: 0, customized: 0, purchased: 0, published: 0 },
              capabilities: { max_active_publications: 1, quota_exempt_active_publications: 0 },
            } });
          }
          if (url.pathname === '/api/v1/admin/users') {
            return response({
              data: [
                { id: 42, name: 'Ana Gómez', email: 'ana@example.test', is_anonymous_guest: false, email_verified: true, email_verified_by_admin: false, roles: ['Invitado'], projects_count: 2, created_at: '2026-12-01T00:00:00Z' },
                { id: 109, name: 'Luis Pérez', email: 'luis@example.test', is_anonymous_guest: false, email_verified: true, email_verified_by_admin: false, roles: [], projects_count: 0, created_at: '2026-12-02T00:00:00Z' },
              ],
              meta: { current_page: 1, last_page: 1, per_page: 20, total: 2 },
            });
          }
          if (url.pathname === '/api/v1/admin/templates') return response({ data: [], meta: { total: 0 } });
          if (url.pathname === '/api/v1/admin/payment-notifications/unread-count') return response({ count: 0 });
          return response({ data: [] });
        };
      `,
    })

    const port = vite.httpServer.address().port
    for (const width of [1440, 390]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      })
      await send('Page.navigate', { url: `http://127.0.0.1:${port}/admin/users` })
      const ids = await waitFor(
        () =>
          evaluate(`(() => {
            const cells = Array.from(document.querySelectorAll('[data-testid="admin-user-id"]')).map(el => el.textContent.trim());
            return cells.length === 2 ? cells : null;
          })()`),
        10_000,
      )
      assert.deepEqual(ids, ['#42', '#109'])

      await evaluate(`document.querySelector('button[aria-label*="42"]')?.click()`)
      const copied = await waitFor(() => evaluate(`window.__copiedIds.slice()`), 5_000)
      assert.equal(copied.includes('42'), true)
    }

    await send('Page.navigate', { url: `http://127.0.0.1:${port}/dashboard?support=1` })
    const bannerText = await waitFor(
      () =>
        evaluate(`document.querySelector('.support-session-banner')?.textContent?.trim() || null`),
      10_000,
    )
    assert.ok(bannerText && bannerText.length > 0)
    await evaluate(`document.querySelector('.support-session-banner button')?.click()`)
    const redirectedToLogin = await waitFor(
      () => evaluate(`location.pathname === '/login' || window.__logoutCalled > 0 ? true : null`),
      5_000,
    )
    assert.equal(redirectedToLogin, true)
  },
)
