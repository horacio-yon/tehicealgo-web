import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../tests/vite.js'

test(
  'the shared signature fits public, account, workspace and editor layouts',
  { timeout: 60_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      define: { 'import.meta.env.VITE_DEMO_LOGIN': JSON.stringify('false') },
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const screenshots = process.env.BRAND_REVIEW_SCREENSHOT_DIR
    if (screenshots) await mkdir(screenshots, { recursive: true })

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      localStorage.setItem('manage-template.theme', innerWidth < 600 ? 'light' : 'dark');
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        if (!path.startsWith('/api/v1/')) return nativeFetch(request, ...options);
        const reply = (body) => Promise.resolve(Response.json(body));
        if (path === '/api/v1/account/me') return reply({ data: /^\\/(admin|dashboard|editor)/.test(location.pathname)
          ? { id: 1, name: 'Ana', permissions: { manage_templates: location.pathname.startsWith('/admin') } } : null });
        if (path.endsWith('/availability')) return reply({ available: true });
        if (path.endsWith('/overview')) return reply({ data: { profile: { plan: 'free' }, capabilities: {} } });
        if (path.endsWith('/projects/123')) return reply({ data: {
          id: 123, name: 'Dedicatoria de prueba', overrides: {}, editable_schema: [],
          image_assets: [], publication: { active: false }, rights: { customize: false }, last_revision: 1,
        }, server_now: new Date().toISOString() });
        return reply({ data: [], meta: { total: 0 } });
      };
    `,
    })

    const cases = [
      ['public', '/catalog', '.public-brand', 1440, '.public-controls'],
      ['public-mobile-wide', '/catalog', '.public-brand', 390, '.public-controls'],
      ['public-mobile', '/catalog', '.public-brand', 360, '.public-controls'],
      ['access-mobile', '/login', '.auth-wordmark', 320, '.auth-controls'],
      ['admin', '/admin/templates', '.admin-brand', 1440],
      ['dashboard', '/dashboard/templates', '.admin-brand', 1440],
      ['editor', '/editor/projects/123', '.editor-topbar-start', 1440, '.editor-topbar-actions'],
      ['guest-mobile', '/guest/projects/123', '.guest-brand', 390, '.guest-header-actions'],
    ]

    for (const [name, path, container, width, controls] of cases) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await send('Page.navigate', { url: origin + path })
      await waitFor(
        () =>
          evaluate(
            `Boolean(document.querySelector('${container} .brand-logo') && !document.querySelector('#app-boot'))`,
          ),
        name + ' visible signature',
      )
      const bounds = await evaluate(`(() => {
      const logo = document.querySelector('${container} .brand-logo');
      const { left, right, top, bottom } = logo.getBoundingClientRect();
      const controls = ${controls ? `document.querySelector('${controls}').getBoundingClientRect()` : 'null'};
      return {
        label: logo.getAttribute('aria-label'),
        hasGift: Boolean(logo.querySelector('.brand-logo-gift svg')),
        hasWordmark: Boolean(logo.querySelector('.brand-logo-wordmark > em > svg')),
        fits: left >= 0 && right <= document.documentElement.clientWidth,
        overlap: Boolean(controls && top < controls.bottom && bottom > controls.top && right > controls.left),
      };
    })()`)
      assert.deepEqual(
        bounds,
        {
          label: 'Te hice algo',
          hasGift: true,
          hasWordmark: true,
          fits: true,
          overlap: false,
        },
        name,
      )

      if (screenshots) {
        const clip = await evaluate(`(() => {
          const element = document.querySelector('${container}');
          const header = element.closest('header') || element;
          const { x, y, width, height } = header.getBoundingClientRect();
          return { x, y, width, height, scale: 1 };
        })()`)
        const { data } = await send('Page.captureScreenshot', { format: 'png', clip })
        await writeFile(join(screenshots, `brand-${name}.png`), Buffer.from(data, 'base64'))
      }

      if (container === '.admin-brand') {
        await evaluate("document.querySelector('.topbar-start > button').click()")
        await waitFor(
          () => evaluate("Boolean(document.querySelector('.admin-brand .brand-logo--icon'))"),
          name + ' compact signature',
        )
        assert.equal(
          await evaluate(
            "document.querySelector('.admin-brand .brand-logo--icon .brand-logo-wordmark') === null",
          ),
          true,
        )
        assert.equal(
          await evaluate("document.querySelector('.admin-brand').getAttribute('aria-label')"),
          'Te hice algo',
        )
      }
    }
  },
)
