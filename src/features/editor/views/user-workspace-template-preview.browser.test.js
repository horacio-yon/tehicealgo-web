import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'premium workspace preview requests only its public video or cover before entitlement',
  { timeout: 60_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return

    const previewRequests = []
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
      plugins: [
        {
          name: 'workspace-preview-video-fixture',
          configureServer(server) {
            server.middlewares.use((request, response, next) => {
              if (request.url?.startsWith('/api/v1/public/templates/premium-demo/cover/')) {
                response.statusCode = 200
                response.setHeader('Content-Type', 'image/png')
                response.end(
                  Buffer.from(
                    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9l8AAAAASUVORK5CYII=',
                    'base64',
                  ),
                )
                return
              }
              if (
                !request.url?.startsWith('/api/v1/public/templates/premium-demo/preview-video/')
              ) {
                next()
                return
              }
              response.statusCode = 200
              response.setHeader('Content-Type', 'video/mp4')
              response.setHeader('Cache-Control', 'public, max-age=60')
              response.end(
                Buffer.from([0, 0, 0, 16, 102, 116, 121, 112, 105, 115, 111, 109, 0, 0, 0, 0]),
              )
            })
          },
        },
      ],
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await page.send('Page.enable')
    await page.send('Network.enable')
    await page.send('Network.setBlockedURLs', { urls: ['http://127.0.0.2:8001/*'] })
    page.onEvent('Network.requestWillBeSent', ({ request }) => previewRequests.push(request.url))
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        localStorage.setItem('manage-template.theme', 'light');
        window.__workspaceCalls = [];
        window.fetch = (input, options = {}) => {
          const url = new URL(typeof input === 'string' ? input : input.url, location.href);
          const method = options.method || 'GET';
          window.__workspaceCalls.push({ path: url.pathname, method });
          if (url.pathname === '/api/v1/account/me')
            return Promise.resolve(Response.json({ data: { id: 71, name: 'Preview tester', email: 'preview@example.test', permissions: {} } }));
          if (url.pathname === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=test-token; Path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (url.pathname === '/api/v1/account/overview')
            return Promise.resolve(Response.json({ data: { profile: { plan: 'free' }, metrics: { available: 1, customized: 0, purchased: 0, published: 0 }, capabilities: { preview_origin: 'http://127.0.0.2:8001' } } }));
          if (url.pathname === '/api/v1/public/categories')
            return Promise.resolve(Response.json({ data: [] }));
          if (url.pathname === '/api/v1/account/templates') {
            const scenario = new URL(location.href).searchParams.get('scenario');
            const hasAccess = scenario === 'free' || scenario === 'purchased';
            return Promise.resolve(Response.json({ data: [{
              id: 81,
              name: 'Premium demo',
              slug: 'premium-demo',
              description: 'A restricted preview fixture',
              is_premium: scenario !== 'free',
              rights: { preview: hasAccess, customize: hasAccess, publish: hasAccess, download: hasAccess, purchased: scenario === 'purchased', content_ready: true },
              cover: scenario === 'cover' ? { url: '/api/v1/public/templates/premium-demo/cover/00000000-0000-4000-8000-000000000082' } : null,
              preview_video_url: scenario === 'video' ? '/api/v1/public/templates/premium-demo/preview-video/00000000-0000-4000-8000-000000000081' : null,
              access_sources: [],
              project_id: null,
              version: { id: 1, number: 1 },
              thumbnail: { status: 'missing', url: null },
              category: null,
              tags: [],
              prices: [],
            }], meta: { total: 1 } }));
          }
          if (url.pathname === '/api/v1/account/templates/81/preview')
            return Promise.resolve(Response.json({ data: { url: 'http://127.0.0.2:8001/preview/' + 'a'.repeat(64) + '/index.html', expires_at: new Date(Date.now() + 300000).toISOString() } }));
          return Promise.resolve(Response.json({ data: [] }));
        };
      `,
    })

    for (const scenario of ['video', 'cover', 'free', 'purchased']) {
      await page.send('Page.navigate', { url: origin + '/dashboard/explore?scenario=' + scenario })
      await waitFor(
        () =>
          page.evaluate(
            'Boolean(document.querySelector(\'[aria-label=\\"Preview: Premium demo\\"]\'))',
          ),
        'the premium preview action for ' + scenario,
      )
      await page.evaluate(
        'document.querySelector(\'[aria-label=\\"Preview: Premium demo\\"]\')?.click()',
      )
      await waitFor(
        () => page.evaluate("Boolean(document.querySelector('.workspace-preview-dialog'))"),
        'the restricted preview dialog for ' + scenario,
      )

      const state = await page.evaluate(`(() => ({
        video: Boolean(document.querySelector('.workspace-preview-pane video')),
        iframe: Boolean(document.querySelector('.workspace-preview-pane iframe')),
        cover: Boolean(document.querySelector('.workspace-preview-cover')),
        purchaseLink: Boolean(document.querySelector(".workspace-preview-dialog a[href^='/catalog?template=']")),
        previewPosts: (window.__workspaceCalls || []).filter(({ path, method }) => method === 'POST' && path === '/api/v1/account/templates/81/preview').length,
        calls: window.__workspaceCalls || [],
        error: document.querySelector('.workspace-preview-dialog .p-message')?.textContent.trim() || '',
      }))()`)
      assert.equal(state.video, scenario === 'video')
      assert.equal(state.cover, scenario === 'cover')
      const hasAccess = scenario === 'free' || scenario === 'purchased'
      assert.equal(state.iframe, hasAccess, scenario + ': ' + JSON.stringify(state))
      assert.equal(state.purchaseLink, !hasAccess, scenario + ': ' + JSON.stringify(state))
      assert.equal(state.previewPosts, hasAccess ? 1 : 0, scenario + ': ' + JSON.stringify(state))
      if (!hasAccess) {
        assert.equal(
          previewRequests.some((url) => new URL(url).pathname.startsWith('/preview/')),
          false,
          'the isolated package endpoint must not be requested before access',
        )
        assert.equal(
          previewRequests.some((url) => new URL(url).origin === 'http://127.0.0.2:8001'),
          false,
          'the isolated package origin must not be contacted before access',
        )
      } else {
        await waitFor(
          () =>
            previewRequests.some((url) =>
              new URL(url).pathname.startsWith('/preview/' + 'a'.repeat(64) + '/'),
            ),
          'the authorized interactive preview request',
        )
      }
      if (scenario === 'video') {
        await waitFor(
          () =>
            previewRequests.some((url) =>
              new URL(url).pathname.includes('/preview-video/00000000-0000-4000-8000-000000000081'),
            ),
          'the existing public MP4 request',
        )
      }
      if (scenario === 'cover') {
        await waitFor(
          () =>
            page.evaluate(
              "document.querySelector('.workspace-preview-cover img')?.complete && document.querySelector('.workspace-preview-cover img')?.naturalWidth === 1",
            ),
          'the public template cover image',
        )
      }
    }
  },
)
