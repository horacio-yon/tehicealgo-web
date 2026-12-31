import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function setup(context, path) {
  const browser = await openChromiumPage(context)
  if (!browser) return null
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  const { send } = browser
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
    localStorage.setItem('manage-template.locale', 'es');
    const nativeFetch = window.fetch.bind(window);
    window.template = { id: 71, name: 'Titulo original', description: 'Descripcion original', name_en: 'English title', description_en: null,
      slug: 'metadatos', status: 'published', is_premium: false, tag_ids: [], tags: [], prices: [], category: null,
      capabilities: { product_details: true }, cover: { url: 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200"></svg>' } };
    window.saves = [];
    const reply = (body) => Promise.resolve(Response.json(body));
    window.fetch = (request, ...options) => {
      const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
      const method = options[0]?.method || 'GET';
      if (path === '/sanctum/csrf-cookie') { document.cookie = 'XSRF-TOKEN=metadata; path=/'; return Promise.resolve(new Response(null, { status: 204 })); }
      if (path === '/api/v1/account/me') return reply({ data: { id: 1, name: 'Admin', permissions: { manage_templates: true } } });
      if (path === '/api/v1/admin/templates/71' && method === 'PUT') {
        const body = JSON.parse(options[0].body); window.saves.push(body); Object.assign(window.template, body);
        return reply({ data: window.template });
      }
      if (path === '/api/v1/admin/template-benefits') return reply({ data: { features: [], optional_products: [], duration_packages: [] } });
      if (path === '/api/v1/admin/templates' || path === '/api/v1/public/templates') return reply({ data: [window.template], meta: { total: 1, current_page: 1, last_page: 1 } });
      if (path.endsWith('/metadatos/experience')) return reply({ data: { template: window.template, template_features: [], plans: [] } });
      if (path === '/api/v1/public/templates/metadatos') return reply({ data: window.template });
      if (path === '/api/v1/public/platform-config') return reply({ data: { frontend_url: 'https://tehicealgo.test' } });
      return path.startsWith('/api/v1/') ? reply({ data: [], meta: { total: 0, current_page: 1, last_page: 1 } }) : nativeFetch(request, ...options);
    };
  `,
  })
  await send('Page.navigate', { url: 'http://127.0.0.1:' + vite.httpServer.address().port + path })
  return browser
}

async function screenshot(browser, name, width) {
  const directory = process.env.TEMPLATE_METADATA_SCREENSHOT_DIR
  if (!directory) return
  await browser.send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await browser.evaluate(
    `document.documentElement.dataset.theme = '${width === 390 ? 'dark' : 'light'}'`,
  )
  await browser.evaluate('document.fonts.ready')
  await mkdir(directory, { recursive: true })
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  })
  await writeFile(join(directory, name + '-' + width + '.png'), Buffer.from(data, 'base64'))
}

test(
  'admin edits both metadata languages without filling absent English content from Spanish',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/admin/templates')
    if (!browser) return
    const { evaluate } = browser
    const editButton =
      "[...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Editar: Titulo original')"
    await waitFor(() => evaluate(`Boolean(${editButton})`), 'edit template')
    await evaluate(`${editButton}.click()`)
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#template-description-en'))"),
      'English inputs',
    )
    assert.equal(
      await evaluate("document.querySelector('#template-name-en').value"),
      'English title',
    )
    assert.equal(await evaluate("document.querySelector('#template-description-en').value"), '')
    assert.equal(
      await evaluate("document.querySelector('#item-description').value"),
      'Descripcion original',
    )
    await evaluate(
      "document.querySelector('#template-description-en').value = 'English description'; document.querySelector('#template-description-en').dispatchEvent(new Event('input', { bubbles: true }))",
    )
    await screenshot(browser, 'admin-metadata', 1280)
    await screenshot(browser, 'admin-metadata', 390)
    await evaluate("document.querySelector('#admin-item-form').requestSubmit()")
    await waitFor(() => evaluate('window.saves.length === 1'), 'saved metadata')
    const body = await evaluate('window.saves[0]')
    assert.equal(body.name, 'Titulo original')
    assert.equal(body.name_en, 'English title')
    assert.equal(body.description, 'Descripcion original')
    assert.equal(body.description_en, 'English description')
    assert.equal(body.slug, 'metadatos')
  },
)

test(
  'catalog, artwork, detail, home and SEO update on language changes with per-field fallback',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/catalog?view=all&template=metadatos')
    if (!browser) return
    const { evaluate } = browser
    const changeLocale = (language) =>
      evaluate(
        `import('/src/core/i18n.js').then(({ i18n }) => { i18n.global.locale.value = '${language}' })`,
      )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#experience-title')?.textContent.includes('Titulo original')",
        ),
      'Spanish detail',
    )
    await changeLocale('en')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#experience-title')?.textContent.includes('English title') && document.title === 'English title | Te hice algo'",
        ),
      'English detail and SEO',
    )
    assert.equal(
      await evaluate("document.querySelector('meta[name=description]').content"),
      'Descripcion original',
    )
    assert.ok(
      await evaluate(
        "[...document.querySelectorAll('img')].some(img => img.alt === 'English title')",
      ),
    )
    await screenshot(browser, 'catalog-english', 1280)
    await screenshot(browser, 'catalog-english', 390)
    await changeLocale('es')
    await waitFor(
      () => evaluate("document.title === 'Titulo original | Te hice algo'"),
      'Spanish SEO restored',
    )
    assert.equal(
      await evaluate("document.querySelector('meta[name=description]').content"),
      'Descripcion original',
    )
    await evaluate(
      "import('/src/router.js').then(({ router }) => router.push('/catalog?view=all'))",
    )
    await changeLocale('en')
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('a')].some(a => a.getAttribute('aria-label')?.startsWith('English title'))",
        ),
      'English catalog accessible labels',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.template-card-body').textContent.includes('English title') && document.querySelector('.template-card-body').textContent.includes('Descripcion original')",
      ),
    )
    await changeLocale('es')
    await evaluate("import('/src/router.js').then(({ router }) => router.push('/'))")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.gift-cover-card h3')?.textContent.includes('Titulo original')",
        ),
      'Spanish home collection',
    )
    await changeLocale('en')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.gift-cover-card h3')?.textContent.includes('English title')",
        ),
      'English home collection',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.gift-cover-card').textContent.includes('Descripcion original')",
      ),
    )
    await screenshot(browser, 'home-english', 390)
  },
)
