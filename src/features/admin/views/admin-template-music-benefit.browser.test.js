import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'admin configures included and paid own-MP3 benefits in desktop and mobile layouts',
  { timeout: 60_000 },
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
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
          const method = options[0]?.method || 'GET';
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=music-benefit-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/auth/me') return reply({ data: {
            id: 1,
            name: 'Admin',
            email: 'admin@example.test',
            permissions: { manage_templates: true },
            roles: ['administrator'],
          }});
          if (path === '/api/v1/platform-config')
            return reply({ data: { frontend_url: 'https://tehicealgo.test/' } });
          if (path === '/api/v1/admin/templates' && method === 'GET')
            return reply({ data: [], meta: { total: 0, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/categories' || path === '/api/v1/admin/tags')
            return reply({ data: [], meta: { total: 0, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/template-benefits') return reply({ data: {
            features: [
              { id: 71, key: 'music_enabled', label: 'Custom music', label_en: 'Custom music', value_type: 'boolean' },
              { id: 72, key: 'max_music_files', label: 'Music files per page', label_en: 'Music files per page', value_type: 'number' },
              { id: 73, key: 'max_music_size_mb', label: 'Maximum music size (MB)', label_en: 'Maximum music size (MB)', value_type: 'number' },
            ],
            optional_products: [
              { id: 99, key: 'music_addon', name: 'Custom music', name_en: 'Custom music' },
            ],
            duration_packages: [
              { id: 33, key: 'page_permanent', name: 'Permanente', name_en: 'Lifetime', tagline: 'Sin vencimiento programado', tagline_en: 'No scheduled expiry', validity_days: null, is_permanent: true, prices: [] },
            ],
          }});
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/admin/templates' })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.page-heading > .p-button'))"),
      'admin create-template action',
    )
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'application boot overlay',
    )
    await evaluate("document.querySelector('.page-heading > .p-button').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#template-allows-mp3-upload'))"),
      'template editor',
    )
    await evaluate("document.querySelector('.switch-field .p-toggleswitch-input')?.click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#offer-active-PEN'))"),
      'premium template currency fields',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-music-benefit-settings .p-select').length === 1",
        ),
      'own-MP3 offer mode selector',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.template-music-benefit-settings .p-select [role=combobox]')?.getAttribute('aria-disabled')",
      ),
      'true',
      'own MP3 offers stay disabled until the template allows uploads',
    )
    await evaluate("document.querySelector('#template-allows-mp3-upload').click()")
    await waitFor(
      () => evaluate("document.querySelector('#template-allows-mp3-upload')?.checked === true"),
      'technical MP3 upload permission',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-music-benefit-settings .p-select [role=combobox]')?.getAttribute('aria-disabled') === 'false'",
        ),
      'own-MP3 offer mode enabled by the template technical setting',
    )
    await evaluate(`(() => {
      for (const currency of ['PEN', 'USD']) {
        const input = document.querySelector('#offer-active-' + currency);
        if (!input.checked) input.click();
      }
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#offer-active-PEN')?.checked && document.querySelector('#offer-active-USD')?.checked",
        ),
      'active PEN and USD template prices',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.template-music-benefit-settings .p-select-label')?.textContent.trim()",
      ),
      'No ofrecer subida de MP3 propios',
      'the default is the no-MP3-benefit option',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.template-music-benefit-settings .music-benefit-limits input').length",
      ),
      0,
      'the no-offer mode does not expose benefit or price inputs',
    )

    const chooseMusicMode = async (index) => {
      await evaluate(
        "document.querySelector('.template-music-benefit-settings').scrollIntoView({ block: 'center' })",
      )
      await evaluate("document.querySelector('.template-music-benefit-settings .p-select').click()")
      await waitFor(
        () => evaluate("document.querySelectorAll('.p-select-option').length === 3"),
        'three own-MP3 offer modes',
      )
      const point = await evaluate(`(() => {
        const option = Array.from(document.querySelectorAll('.p-select-option'))
          .filter((element) => element.getBoundingClientRect().height > 0)[${index}];
        if (!option) return null;
        const rect = option.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`)
      assert.ok(point, `Could not find own-MP3 mode ${index}`)
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', {
          type,
          ...point,
          ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
        })
      }
    }

    await chooseMusicMode(1)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-music-benefit-settings .music-benefit-limits input').length === 2",
        ),
      'included benefit limits',
    )
    assert.deepEqual(
      await evaluate(
        `Array.from(document.querySelectorAll('.template-music-benefit-settings .music-benefit-limits input')).map((input) => input.value)`,
      ),
      ['1', '20'],
      'included mode exposes persisted file and size limits',
    )

    await chooseMusicMode(2)
    const selectorPoint = await evaluate(`(() => {
      const rect = document.querySelector('.template-music-benefit-settings .p-select').getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    })()`)
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {
        type,
        ...selectorPoint,
        ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
      })
    }
    await waitFor(
      () =>
        evaluate(
          "![...document.querySelectorAll('.p-select-option')].some((option) => option.getBoundingClientRect().height > 0)",
        ),
      'close the mode selector before reviewing the form',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.template-music-benefit-settings .music-benefit-limits input').length === 2",
        ),
      'one add-on amount field per active currency',
    )
    const desktopLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.admin-editor-dialog').getBoundingClientRect();
      const settings = document.querySelector('.template-music-benefit-settings').getBoundingClientRect();
      return {
        width: innerWidth,
        dialog: { left: dialog.left, right: dialog.right },
        settings: { left: settings.left, right: settings.right },
        currencies: Array.from(document.querySelectorAll('.template-music-benefit-settings .music-benefit-limits input'))
          .map((input) => input.getAttribute('aria-label')?.split(' ').at(-1)),
      };
    })()`)
    assert.deepEqual(desktopLayout.currencies, ['PEN', 'USD'])
    assert.ok(desktopLayout.settings.left >= desktopLayout.dialog.left)
    assert.ok(desktopLayout.settings.right <= desktopLayout.dialog.right)

    const screenshotDirectory = resolve(process.cwd(), 'review-artifacts', 'template-music-benefit')
    await mkdir(screenshotDirectory, { recursive: true })
    await evaluate(
      "document.querySelector('.template-music-benefit-settings').scrollIntoView({ block: 'center' })",
    )
    const desktopScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(screenshotDirectory, 'admin-addon-desktop.png'),
      Buffer.from(desktopScreenshot.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await waitFor(() => evaluate('window.innerWidth === 390'), '390px responsive viewport')
    await evaluate(
      "document.querySelector('.template-music-benefit-settings').scrollIntoView({ block: 'center' })",
    )
    const mobileLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.admin-editor-dialog').getBoundingClientRect();
      const settings = document.querySelector('.template-music-benefit-settings').getBoundingClientRect();
      return {
        width: innerWidth,
        dialog: { left: dialog.left, right: dialog.right },
        settings: { left: settings.left, right: settings.right },
      };
    })()`)
    assert.equal(mobileLayout.width, 390)
    assert.ok(mobileLayout.dialog.left >= 0 && mobileLayout.dialog.right <= 390)
    assert.ok(mobileLayout.settings.left >= mobileLayout.dialog.left)
    assert.ok(mobileLayout.settings.right <= mobileLayout.dialog.right)
    const mobileScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(screenshotDirectory, 'admin-addon-mobile.png'),
      Buffer.from(mobileScreenshot.data, 'base64'),
    )
  },
)
