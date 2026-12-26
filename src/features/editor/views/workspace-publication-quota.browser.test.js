import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveScreenshot(page, filename) {
  const screenshotDirectory = process.env.PUBLICATION_QUOTA_SCREENSHOT_DIR
  if (!screenshotDirectory) return
  await mkdir(screenshotDirectory, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(join(screenshotDirectory, filename), Buffer.from(data, 'base64'))
}

test(
  'dashboard explains publication capacity and links to active project controls',
  { timeout: 60_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return

    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await page.send('Page.enable')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'es');
        localStorage.setItem('manage-template.theme', 'light');
        window.__publicationCount = 0;
        window.fetch = (input, options = {}) => {
          const url = new URL(typeof input === 'string' ? input : input.url, location.href);
          const method = options.method || 'GET';
          if (url.pathname === '/api/v1/account/me')
            return Promise.resolve(Response.json({ data: { id: 72, name: 'Prueba', email: 'quota@example.test', permissions: {} } }));
          if (url.pathname === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=test-token; Path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (url.pathname === '/api/v1/account/overview') {
            const scenario = new URL(location.href).searchParams.get('scenario');
            const published = scenario === 'full' ? 1 : scenario === 'over-limit' ? 2 : scenario === 'exempt' ? 3 : scenario === 'over-limit-exempt' ? 4 : scenario === 'over-limit-exempt-many' ? 5 : window.__publicationCount;
            const hasQuotaExemptions = ['exempt', 'over-limit-exempt', 'over-limit-exempt-many'].includes(scenario);
            const limit = hasQuotaExemptions ? 3 : 1;
            return Promise.resolve(Response.json({ data: {
              profile: { plan: 'free' },
              metrics: { available: 1, customized: 0, purchased: 0, published },
              capabilities: { max_active_publications: limit, quota_exempt_active_publications: hasQuotaExemptions ? 2 : 0, publication_domain: 'sites.example.test', preview_origin: 'http://127.0.0.2:8001' },
            } }));
          }
          if (url.pathname === '/api/v1/public/categories')
            return Promise.resolve(Response.json({ data: [] }));
          if (url.pathname === '/api/v1/account/templates')
            return Promise.resolve(Response.json({ data: [{
              id: 81,
              name: 'Plantilla cupo',
              description: 'Proyecto de prueba',
              is_premium: false,
              rights: { preview: true, customize: true, publish: true, download: true, content_ready: true },
              cover: null,
              project_id: null,
              thumbnail: { status: 'missing', url: null },
              category: null,
              tags: [],
              prices: [],
            }], meta: { total: 1 } }));
          if (url.pathname === '/api/v1/account/templates/81/projects' && method === 'POST')
            return Promise.resolve(Response.json({ data: { id: 99, last_revision: 1, publication: null } }, { status: 201 }));
          if (url.pathname === '/api/v1/account/projects/99/publication' && method === 'PUT')
            if (new URL(location.href).searchParams.get('scenario') === 'full')
              return Promise.resolve(Response.json({
                message: 'The active publication limit for the current plan has been reached.',
                errors: { publication: ['The active publication limit for the current plan has been reached.'] },
              }, { status: 422 }));
            else {
              window.__publicationCount = 1;
              return Promise.resolve(Response.json({ data: { id: 99, publication: { active: true, live: true } } }));
            }
          if (url.pathname === '/api/v1/account/projects')
            return Promise.resolve(Response.json({ data: [{
              id: 101,
              name: 'Proyecto vigente',
              is_premium: false,
              status: 'published',
              last_revision: 2,
              rights: { preview: true, customize: true, publish: true, download: true, content_ready: true },
              thumbnail: { status: 'missing', url: null },
              category: null,
              publication: { active: true, live: true, url: 'https://sites.example.test/live-project/', is_custom_subdomain: false, subdomain: 'live-project' },
            }, {
              id: 102,
              name: 'Proyecto vencido',
              is_premium: false,
              status: 'suspended',
              last_revision: 2,
              rights: { preview: true, customize: true, publish: true, download: true, content_ready: true },
              thumbnail: { status: 'missing', url: null },
              category: null,
              publication: { active: true, live: false, url: 'https://sites.example.test/expired-project/', is_custom_subdomain: false, subdomain: 'expired-project' },
            }], meta: { total: 2 } }));
          return Promise.resolve(Response.json({ data: [] }));
        };
      `,
    })

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=available' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'the available publication quota',
    )
    const available = await page.evaluate(`(() => ({
      count: document.querySelector('.publication-quota-count')?.textContent.trim() || '',
      warning: Boolean(document.querySelector('[data-publication-quota-full]')),
      unavailable: Boolean(document.querySelector('.publication-quota-unavailable')),
      exemptionNote: Boolean(document.querySelector('.publication-quota-note')),
    }))()`)
    assert.match(available.count, /0 de 1 publicaciones activas/)
    assert.equal(available.warning, false)
    assert.equal(available.unavailable, false)
    assert.equal(available.exemptionNote, false)
    await page.evaluate(
      'document.querySelector(\'[aria-label=\\"Publicar: Plantilla cupo\\"]\')?.click()',
    )
    await waitFor(
      () => page.evaluate("Boolean(document.querySelector('#workspace-publish-form'))"),
      'the publication form with a free slot',
    )
    await page.evaluate("document.querySelector('#workspace-publish-form')?.requestSubmit()")
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.publication-quota-count')?.textContent.includes('1 de 1')",
        ),
      'the refreshed publication quota after publishing',
    )
    assert.equal(
      await page.evaluate("Boolean(document.querySelector('[data-publication-quota-full]'))"),
      true,
      'the dashboard warns as soon as the current plan capacity is full',
    )

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=full' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'the full publication quota',
    )
    const full = await page.evaluate(`(() => ({
      count: document.querySelector('.publication-quota-count')?.textContent.trim() || '',
      warning: document.querySelector('[data-publication-quota-full]')?.textContent.trim() || '',
      manageLink: document.querySelector('a[href="/dashboard/publications"]')?.textContent.trim() || '',
    }))()`)
    assert.match(full.count, /1 de 1 publicaciones activas/)
    assert.match(full.warning, /Tu plan ya usa todas sus publicaciones disponibles/)
    assert.match(full.manageLink, /Mis publicaciones/)
    assert.equal(
      await page.evaluate("Boolean(document.querySelector('[data-publication-quota-over-limit]'))"),
      false,
      'an exact-limit account uses the full state, not the over-limit state',
    )
    await waitFor(
      () => page.evaluate('!document.querySelector("#app-boot")'),
      'the application boot overlay to fade out',
    )
    await saveScreenshot(page, 'workspace-publication-quota-desktop.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () => page.evaluate('window.innerWidth === 390'),
      'the mobile viewport to resize to 390 CSS pixels',
    )
    assert.equal(
      await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
      true,
      'the quota panel fits the mobile viewport without horizontal overflow',
    )
    await page.evaluate(
      "document.querySelector('.publication-quota-panel')?.scrollIntoView({ block: 'center' })",
    )
    await saveScreenshot(page, 'workspace-publication-quota-mobile.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=full' })
    await waitFor(
      () =>
        page.evaluate(
          'Boolean(document.querySelector(\'[aria-label=\\"Publicar: Plantilla cupo\\"]\'))',
        ),
      'the full-plan project publish action',
    )
    await page.evaluate(
      'document.querySelector(\'[aria-label=\\"Publicar: Plantilla cupo\\"]\')?.click()',
    )
    await waitFor(
      () => page.evaluate("Boolean(document.querySelector('#workspace-publish-form'))"),
      'the publish dialog',
    )
    await page.evaluate("document.querySelector('#workspace-publish-form')?.requestSubmit()")
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.publication-form .p-message')?.textContent.includes('Tu plan ya usa todas sus publicaciones disponibles. Despublica una publicación que consume el cupo del plan')",
        ),
      'the translated publication limit error',
    )

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=over-limit' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'the over-limit publication quota',
    )
    const overLimit = await page.evaluate(`(() => ({
      count: document.querySelector('.publication-quota-count')?.textContent.trim() || '',
      warning: document.querySelector('[data-publication-quota-over-limit]')?.textContent.trim() || '',
      fullWarning: Boolean(document.querySelector('[data-publication-quota-full]')),
    }))()`)
    assert.match(overLimit.count, /2 publicaciones activas; límite actual: 1/)
    assert.match(
      overLimit.warning,
      /Tienes 1 publicación por encima del límite del plan\. Despublica esa publicación para volver al límite\./,
    )
    assert.doesNotMatch(overLimit.warning, /liberar un espacio|recuperar un espacio/)
    assert.equal(overLimit.fullWarning, false)
    await waitFor(
      () => page.evaluate('!document.querySelector("#app-boot")'),
      'the application boot overlay to fade out for the over-limit state',
    )
    await saveScreenshot(page, 'workspace-publication-quota-over-limit-desktop.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () => page.evaluate('window.innerWidth === 390'),
      'the over-limit mobile viewport to resize to 390 CSS pixels',
    )
    assert.equal(
      await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
      true,
      'the over-limit quota panel fits the mobile viewport without horizontal overflow',
    )
    await page.evaluate(
      "document.querySelector('.publication-quota-panel')?.scrollIntoView({ block: 'center' })",
    )
    await saveScreenshot(page, 'workspace-publication-quota-over-limit-mobile.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=over-limit-exempt' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'the over-limit publication quota with exemptions',
    )
    const overLimitWithExemptions = await page.evaluate(`(() => ({
      count: document.querySelector('.publication-quota-count')?.textContent.trim() || '',
      note: document.querySelector('.publication-quota-note')?.textContent.trim() || '',
      warning: document.querySelector('[data-publication-quota-over-limit]')?.textContent.trim() || '',
      fullWarning: Boolean(document.querySelector('[data-publication-quota-full]')),
    }))()`)
    assert.match(overLimitWithExemptions.count, /4 publicaciones activas; límite actual: 3/)
    assert.match(overLimitWithExemptions.note, /2 publicaciones activas tienen beneficios/)
    assert.match(
      overLimitWithExemptions.warning,
      /Tienes 1 publicación por encima del cupo del plan\. Despublica esa publicación que consume cupo del plan para volver al límite\./,
    )
    assert.doesNotMatch(overLimitWithExemptions.warning, /liberar un espacio|recuperar un espacio/)
    assert.equal(overLimitWithExemptions.fullWarning, false)
    await waitFor(
      () => page.evaluate('!document.querySelector("#app-boot")'),
      'the application boot overlay to fade out for the over-limit exemption state',
    )
    await saveScreenshot(page, 'workspace-publication-quota-over-limit-with-exemptions.png')

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=over-limit-exempt-many' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'multiple over-limit publications with exemptions',
    )
    const multipleOverLimitWithExemptions = await page.evaluate(
      "document.querySelector('[data-publication-quota-over-limit]')?.textContent.trim() || ''",
    )
    assert.match(
      multipleOverLimitWithExemptions,
      /Tienes 2 publicaciones por encima del cupo del plan/,
    )
    assert.match(
      multipleOverLimitWithExemptions,
      /Despublica 2 publicaciones que exceden el cupo para volver al límite\./,
    )
    assert.doesNotMatch(multipleOverLimitWithExemptions, /liberar un espacio|recuperar un espacio/)

    await page.send('Page.navigate', { url: origin + '/dashboard?scenario=exempt' })
    await waitFor(
      () => page.evaluate("document.querySelector('.publication-quota-count')?.textContent.trim()"),
      'the effective publication capacity with a purchased exemption',
    )
    const exempt = await page.evaluate(`(() => ({
      count: document.querySelector('.publication-quota-count')?.textContent.trim() || '',
      note: document.querySelector('.publication-quota-note')?.textContent.trim() || '',
      fullWarning: document.querySelector('[data-publication-quota-full]')?.textContent.trim() || '',
      overLimitWarning: Boolean(document.querySelector('[data-publication-quota-over-limit]')),
    }))()`)
    assert.match(exempt.count, /3 de 3 publicaciones activas/)
    assert.match(
      exempt.note,
      /2 publicaciones activas tienen beneficios que no consumen el cupo del plan/,
    )
    assert.match(
      exempt.fullWarning,
      /Despublica una publicación que consume el cupo del plan para liberar un espacio\./,
    )
    assert.equal(exempt.overLimitWarning, false)
    await waitFor(
      () => page.evaluate('!document.querySelector("#app-boot")'),
      'the application boot overlay to fade out for the exemption state',
    )
    await saveScreenshot(page, 'workspace-publication-quota-exempt-desktop.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () => page.evaluate('window.innerWidth === 390'),
      'the exemption mobile viewport to resize to 390 CSS pixels',
    )
    assert.equal(
      await page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
      true,
      'the quota panel with exemptions fits the mobile viewport without horizontal overflow',
    )
    await page.evaluate(
      "document.querySelector('.publication-quota-panel')?.scrollIntoView({ block: 'center' })",
    )
    await saveScreenshot(page, 'workspace-publication-quota-exempt-mobile.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await page.send('Page.navigate', { url: origin + '/dashboard/publications?scenario=full' })
    await waitFor(
      () =>
        page.evaluate(
          'Boolean(document.querySelector(\'[aria-label=\\"Despublicar: Proyecto vigente\\"]\'))',
        ),
      'the active publication unpublish action',
    )
    assert.equal(
      await page.evaluate(
        'Boolean(document.querySelector(\'[aria-label=\\"Despublicar: Proyecto vencido\\"]\'))',
      ),
      true,
    )
  },
)
