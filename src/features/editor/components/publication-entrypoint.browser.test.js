import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'a same-origin base allowed by the publication CSP loads nested CSS, JavaScript, and images',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return

    const requestedAssets = []
    let origin = ''
    const publicationFixture = {
      name: 'publication-entrypoint-fixture',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const path = new URL(request.url, 'http://127.0.0.1').pathname
          if (!path.startsWith('/__publication__/')) {
            next()
            return
          }

          requestedAssets.push(path)
          response.statusCode = 200
          if (path === '/__publication__/') {
            response.setHeader('Content-Type', 'text/html; charset=utf-8')
            response.setHeader(
              'Content-Security-Policy',
              `sandbox allow-scripts; default-src 'none'; script-src ${origin} 'unsafe-inline'; ` +
                `style-src ${origin} 'unsafe-inline'; img-src ${origin} data: blob:; ` +
                `connect-src 'none'; object-src 'none'; ` +
                `base-uri ${origin}/__publication__/; frame-src 'none'; worker-src 'none'; form-action 'none'`,
            )
            response.end(
              '<!doctype html><html><head>' +
                `<base href="${origin}/__publication__/pages/">` +
                '<link rel="stylesheet" href="style.css">' +
                '<script src="app.js" defer></script>' +
                '</head><body><img id="cover" src="cover.png"></body></html>',
            )
            return
          }

          if (path === '/__publication__/pages/style.css') {
            response.setHeader('Content-Type', 'text/css')
            response.end('html { background-color: rgb(1, 2, 3); }')
            return
          }

          if (path === '/__publication__/pages/app.js') {
            response.setHeader('Content-Type', 'text/javascript')
            response.end("document.documentElement.dataset.nestedScript = 'loaded'")
            return
          }

          if (path === '/__publication__/pages/cover.png') {
            response.setHeader('Content-Type', 'image/png')
            response.end(
              Buffer.from(
                'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j9l8AAAAASUVORK5CYII=',
                'base64',
              ),
            )
            return
          }

          response.statusCode = 404
          response.end()
        })
      },
    }
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      plugins: [publicationFixture],
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await page.send('Page.enable')
    await page.send('Page.navigate', { url: origin + '/__publication__/' })
    await waitFor(
      () =>
        page.evaluate(
          "document.documentElement.dataset.nestedScript === 'loaded' && document.querySelector('#cover')?.naturalWidth === 1",
        ),
      'nested publication assets to load under the emitted CSP',
    )

    assert.equal(
      await page.evaluate('getComputedStyle(document.documentElement).backgroundColor'),
      'rgb(1, 2, 3)',
    )
    assert.deepEqual(
      requestedAssets
        .filter((path) => path.endsWith('.css') || path.endsWith('.js') || path.endsWith('.png'))
        .sort(),
      [
        '/__publication__/pages/app.js',
        '/__publication__/pages/cover.png',
        '/__publication__/pages/style.css',
      ],
    )
  },
)
