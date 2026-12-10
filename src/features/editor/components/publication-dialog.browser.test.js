import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function openPublicationDialog(context, plan, { guest = false } = {}) {
  const page = await openChromiumPage(context)
  if (!page) return null
  const { send, evaluate } = page
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1366,
    height: 900,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        const plan = new URLSearchParams(location.search).get('plan') || 'free';
        const isGuestEditor = location.pathname.startsWith('/guest/');
        const isExistingCustomPublication = plan.endsWith('-existing');
        const response = (body) => Promise.resolve(Response.json(body));
        if (path === '/api/v1/auth/me') return response({ data: isGuestEditor ? null : {
          id: 42, name: 'Publication User', email: 'publication@example.test',
          permissions: { manage_templates: false }, roles: ['user'],
        }});
        if (path === '/api/v1/guest/projects/123') return response({
          data: {
            id: 123, name: 'A guest gift', description: '', is_premium: false,
            last_revision: 1, status: 'published', version_number: 1,
            rights: { customize: true, publish: true, download: false, preview: true },
            publication: {
              active: true, live: true, is_custom_subdomain: true,
              subdomain: 'legacy-guest-gift', url: 'https://legacy-guest-gift.sites.example.test',
              lifetime_mode: 'hours', expires_at: new Date(Date.now() + 3600000).toISOString(),
            },
            editable_schema: [], image_assets: [], overrides: {},
          },
          server_now: new Date().toISOString(),
          preview: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
          preview_origin: 'https://preview.example.test',
        });
        if (path === '/api/v1/workspace/overview') return response({ data: {
          profile: { name: 'Publication User', plan, plan_ends_at: null },
          capabilities: {
            preview_origin: 'https://preview.example.test',
            publication_domain: 'sites.example.test',
            custom_publication_subdomain: plan.startsWith('gold'),
          },
        }});
        if (path === '/api/v1/workspace/projects/123') return response({
          data: {
            id: 123, name: 'A special gift', description: '', is_premium: false,
            last_revision: 1, status: 'draft', version_number: 1,
            rights: { customize: true, publish: true, download: false, preview: true },
            publication: isExistingCustomPublication ? {
              subdomain: 'old-gift', is_custom_subdomain: true, active: true, live: true,
              url: 'https://old-gift.sites.example.test',
            } : null,
            editable_schema: [], image_assets: ['uploads/11111111-1111-4111-8111-111111111111.png'], overrides: {},
            thumbnail: { status: 'missing', url: null },
          },
          preview: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
        });
        return nativeFetch(request, ...options);
      };
    `,
  })

  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  await send('Page.navigate', {
    url: origin + (guest ? '/guest/projects/123' : '/editor/projects/123') + '?plan=' + plan,
  })
  if (guest) {
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.guest-gift-summary'))"),
      'guest editor content',
    )
    await evaluate("document.querySelector('.guest-editor-actions button:last-child')?.click()")
  } else {
    await waitFor(
      () =>
        evaluate(
          "Boolean([...document.querySelectorAll('button')].find(button => button.innerText.trim() === 'Publicar'))",
        ),
      'publish button',
    )
    await evaluate(`(() => {
      const button = [...document.querySelectorAll('button')].find(candidate => candidate.innerText.trim() === 'Publicar');
      button.click();
    })()`)
  }
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.publication-form'))"),
    'publication dialog',
  )

  return { ...page, screenshotDir: process.env.PUBLICATION_DIALOG_SCREENSHOT_DIR }
}

async function saveScreenshot(page, filename) {
  if (!page.screenshotDir) return
  await mkdir(page.screenshotDir, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(join(page.screenshotDir, filename), Buffer.from(data, 'base64'))
}

test('subscribers can select a project image with a visible preview', async (context) => {
  const page = await openPublicationDialog(context, 'gold')
  if (!page) return
  const { evaluate, send } = page
  await waitFor(
    () => evaluate("document.querySelector('#publication-share-image')?.options.length === 2"),
    'share image options',
  )
  await evaluate(`(() => {
    const select = document.querySelector('#publication-share-image');
    select.value = select.options[1].value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  assert.equal(
    await evaluate(
      'Boolean(document.querySelector(\'img[alt="Imagen seleccionada para compartir"]\'))',
    ),
    true,
  )
  await saveScreenshot(page, 'publication-share-image-desktop.png')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await saveScreenshot(page, 'publication-share-image-mobile.png')
})

test(
  'free account gets an automatic isolated link without subdomain input',
  { timeout: 45_000 },
  async (context) => {
    const page = await openPublicationDialog(context, 'free')
    if (!page) return
    const { send, evaluate } = page

    assert.equal(await evaluate("Boolean(document.querySelector('#project-subdomain'))"), false)
    assert.match(
      await evaluate("document.querySelector('.publication-form')?.innerText || ''"),
      /Tu enlace se genera automáticamente/,
    )

    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 500))
    await saveScreenshot(page, 'publication-free-desktop-dark.png')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const geometry = await evaluate(`(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    dialog: document.querySelector('.p-dialog').getBoundingClientRect().width,
  }))()`)
    assert.ok(geometry.document <= geometry.viewport)
    assert.ok(geometry.dialog <= geometry.viewport)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await saveScreenshot(page, 'publication-free-mobile-dark.png')
  },
)

test(
  'guest editor hides the generated-link switch for an existing custom publication',
  { timeout: 45_000 },
  async (context) => {
    const page = await openPublicationDialog(context, 'guest-existing', { guest: true })
    if (!page) return
    const { evaluate } = page

    assert.equal(
      await evaluate("Boolean(document.querySelector('[data-use-generated-link]'))"),
      false,
    )
    assert.equal(await evaluate("Boolean(document.querySelector('#project-subdomain'))"), false)
  },
)

test(
  'active subscriber can optionally choose a custom subdomain',
  { timeout: 45_000 },
  async (context) => {
    const page = await openPublicationDialog(context, 'gold')
    if (!page) return
    const { send, evaluate } = page

    assert.equal(await evaluate("Boolean(document.querySelector('#project-subdomain'))"), true)
    assert.equal(await evaluate("document.querySelector('#project-subdomain')?.required"), false)
    assert.match(
      await evaluate("document.querySelector('label[for=project-subdomain]')?.innerText || ''"),
      /Subdominio personalizado/,
    )
    await evaluate(`(() => {
      const input = document.querySelector('#project-subdomain');
      input.value = 'gold-gift';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    assert.equal(
      await evaluate(
        "document.querySelector('.publication-form')?.innerText.includes('gold-gift.sites.example.test')",
      ),
      true,
    )

    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 500))
    await saveScreenshot(page, 'publication-subscriber-desktop-dark.png')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const geometry = await evaluate(`(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    dialog: document.querySelector('.p-dialog').getBoundingClientRect().width,
  }))()`)
    assert.ok(geometry.document <= geometry.viewport)
    assert.ok(geometry.dialog <= geometry.viewport)
    await new Promise((resolve) => setTimeout(resolve, 300))
    await saveScreenshot(page, 'publication-subscriber-mobile-dark.png')
  },
)

test(
  'subscriber can explicitly switch a published custom link to a generated link',
  { timeout: 45_000 },
  async (context) => {
    const page = await openPublicationDialog(context, 'gold-existing')
    if (!page) return
    const { evaluate } = page

    assert.equal(await evaluate("document.querySelector('#project-subdomain')?.value"), 'old-gift')
    await evaluate("document.querySelector('[data-use-generated-link]')?.click()")
    assert.match(
      await evaluate("document.querySelector('.publication-form')?.innerText || ''"),
      /reemplazará el subdominio personalizado y su URL actual dejará de funcionar/,
    )
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 400))
    await saveScreenshot(page, 'publication-switch-generated-desktop-dark.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const geometry = await evaluate(`(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      dialog: document.querySelector('.p-dialog').getBoundingClientRect().width,
    }))()`)
    assert.ok(geometry.document <= geometry.viewport)
    assert.ok(geometry.dialog <= geometry.viewport)
    await saveScreenshot(page, 'publication-switch-generated-mobile-dark.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await evaluate("document.querySelector('[data-keep-custom-subdomain]')?.click()")
    assert.equal(await evaluate("document.querySelector('#project-subdomain')?.value"), 'old-gift')

    await evaluate(`(() => {
      const input = document.querySelector('#project-subdomain');
      input.value = 'new-gift';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    assert.match(
      await evaluate("document.querySelector('.publication-form')?.innerText || ''"),
      /Al cambiar el subdominio publicado, la URL actual dejará de funcionar/,
    )
  },
)

test(
  'an expired subscription can replace its existing custom link with a generated link',
  { timeout: 45_000 },
  async (context) => {
    const page = await openPublicationDialog(context, 'expired-existing')
    if (!page) return
    const { evaluate } = page

    assert.equal(await evaluate("Boolean(document.querySelector('#project-subdomain'))"), false)
    await evaluate("document.querySelector('[data-use-generated-link]')?.click()")
    assert.match(
      await evaluate("document.querySelector('.publication-form')?.innerText || ''"),
      /subdominio personalizado y su URL actual/,
    )
    assert.equal(
      await evaluate("Boolean(document.querySelector('[data-keep-custom-subdomain]'))"),
      true,
    )

    await evaluate("document.querySelector('[data-keep-custom-subdomain]')?.click()")
    assert.match(
      await evaluate("document.querySelector('.publication-form')?.innerText || ''"),
      /enlace personalizado actual/,
    )
  },
)
