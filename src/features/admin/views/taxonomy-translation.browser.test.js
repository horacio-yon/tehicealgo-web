import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

async function setup(context, path) {
  const browser = await openChromiumPage(context)
  if (!browser) return null
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  await browser.send('Page.enable')
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      localStorage.setItem('manage-template.locale', 'es');
      const nativeFetch = window.fetch.bind(window);
      window.taxonomyFixture = {
        categories: [{ id: 31, slug: 'categoria', name: 'Categoria ES', name_en: 'Category EN', public_name: 'Obsolete category' },
          { id: 32, slug: 'sin-traduccion', name: 'Categoria sin ingles', name_en: null }],
        tags: [{ id: 41, slug: 'responsive', name: 'Adaptable ES', name_en: 'Custom responsive EN', public_name: 'Obsolete tag' },
          { id: 42, slug: 'sin-ingles', name: 'Tag sin ingles', name_en: null }],
      };
      window.saves = [];
      window.requests = [];
      const template = { id: 71, name: 'Detalle', slug: 'detalle', description: 'Una descripcion.', status: 'published',
        category: window.taxonomyFixture.categories[0], tags: window.taxonomyFixture.tags, prices: [], is_premium: false,
        capabilities: { product_details: false }, rights: { preview: true, create_project: true },
        cover: { url: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="200" height="200"%3E%3C/svg%3E' } };
      const reply = (data) => Promise.resolve(Response.json(data));
      const list = (data) => reply({ data, meta: { total: data.length, current_page: 1, last_page: 1 } });
      window.fetch = (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        const path = url.pathname;
        const method = options[0]?.method || 'GET';
        window.requests.push(path);
        if (path === '/sanctum/csrf-cookie') { document.cookie = 'XSRF-TOKEN=taxonomy; path=/'; return Promise.resolve(new Response(null, { status: 204 })); }
        if (path === '/api/v1/account/me') return reply({ data: { id: 1, name: 'Admin', email_verified: true, permissions: { manage_templates: true } } });
        for (const kind of ['categories','tags']) {
          if (path === '/api/v1/admin/' + kind && method === 'POST') {
            const body = JSON.parse(options[0].body); window.saves.push(body);
            const item = { ...body, id: 99 }; window.taxonomyFixture[kind].push(item); return reply({ data: item });
          }
          if (path.startsWith('/api/v1/admin/' + kind + '/') && method === 'PUT') {
            const body = JSON.parse(options[0].body); window.saves.push(body);
            const item = window.taxonomyFixture[kind].find(item => item.id === Number(path.split('/').at(-1)));
            Object.assign(item, body, { name_en: body.name_en?.trim() || null }); return reply({ data: item });
          }
          if (path === '/api/v1/admin/' + kind || path === '/api/v1/public/' + kind) return list(window.taxonomyFixture[kind]);
        }
        if (path === '/api/v1/account/overview') return reply({ data: { profile: { plan: 'free' }, metrics: { published: 0 }, capabilities: { max_active_publications: 1 } } });
        if (path === '/api/v1/admin/templates' || path === '/api/v1/public/templates' || path === '/api/v1/account/templates') return list([template]);
        if (path === '/api/v1/public/templates/detalle') return reply({ data: template });
        if (path.endsWith('/detalle/experience')) return reply({ data: { template, template_features: [], plans: [] } });
        if (path === '/api/v1/admin/template-benefits') return reply({ data: { features: [], optional_products: [], duration_packages: [] } });
        if (path === '/api/v1/public/platform-config') return reply({ data: { frontend_url: 'https://tehicealgo.test' } });
        return path.startsWith('/api/v1/') ? list([]) : nativeFetch(request, ...options);
      };
    `,
  })
  await browser.send('Page.navigate', {
    url: 'http://127.0.0.1:' + vite.httpServer.address().port + path,
  })
  return browser
}

const setLocale = (browser, locale) =>
  browser.evaluate(
    `import('/src/core/i18n.js').then(({ i18n }) => { i18n.global.locale.value = '${locale}' })`,
  )
const input = (browser, selector, value) =>
  browser.evaluate(`(() => {
  const input = document.querySelector(${JSON.stringify(selector)});
  input.value = ${JSON.stringify(value)}; input.dispatchEvent(new Event('input', { bubbles: true }));
})()`)

async function capture(browser, name, width) {
  const directory = process.env.TAXONOMY_SCREENSHOT_DIR
  if (!directory) return
  await waitFor(
    () => browser.evaluate("document.querySelector('#app-boot') === null"),
    'boot overlay dismissed',
  )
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
  await browser.evaluate(
    'new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))',
  )
  await mkdir(directory, { recursive: true })
  const { data } = await browser.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(directory, name + '-' + width + '.png'), Buffer.from(data, 'base64'))
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
}

for (const [kind, name] of [
  ['categories', 'Categoria ES'],
  ['tags', 'Adaptable ES'],
]) {
  test(
    `admin edits ${kind} translations without fallback or slug changes`,
    { timeout: 60000 },
    async (context) => {
      const browser = await setup(context, '/admin/' + kind)
      if (!browser) return
      const { evaluate } = browser
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.p-datatable')?.textContent.includes('Sin traducción al inglés')",
          ),
        'raw absent translation',
      )
      const edit = (name) =>
        evaluate(
          `[...document.querySelectorAll('button')].find(button => button.getAttribute('aria-label') === 'Editar: ${name}').click()`,
        )
      await edit(name)
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#taxonomy-name-en'))"),
        'English field',
      )
      assert.equal(await evaluate("document.querySelector('#item-name').value"), name)
      assert.notEqual(await evaluate("document.querySelector('#taxonomy-name-en').value"), name)
      await input(browser, '#taxonomy-name-en', 'Updated English')
      await input(browser, '#item-name', 'Nuevo nombre ES')
      assert.equal(
        await evaluate("document.querySelector('#item-slug').value"),
        kind === 'categories' ? 'categoria' : 'responsive',
      )
      await capture(browser, kind + '-admin', 1280)
      await capture(browser, kind + '-admin', 390)
      await evaluate("document.querySelector('#admin-item-form').requestSubmit()")
      await waitFor(
        () => evaluate("window.saves.length === 1 && !document.querySelector('#taxonomy-name-en')"),
        'saved English',
      )
      assert.equal((await evaluate('window.saves[0]')).name_en, 'Updated English')
      await edit('Nuevo nombre ES')
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#taxonomy-name-en'))"),
        'reopened editor',
      )
      await input(browser, '#taxonomy-name-en', '')
      await evaluate("document.querySelector('#admin-item-form').requestSubmit()")
      await waitFor(
        () => evaluate("window.saves.length === 2 && !document.querySelector('#taxonomy-name-en')"),
        'cleared English',
      )
      await edit('Nuevo nombre ES')
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#taxonomy-name-en'))"),
        'reopened absent translation',
      )
      assert.equal(await evaluate("document.querySelector('#taxonomy-name-en').value"), '')
      await setLocale(browser, 'en')
      assert.equal(await evaluate("document.querySelector('#item-name').value"), 'Nuevo nombre ES')
      assert.equal(await evaluate("document.querySelector('#taxonomy-name-en').value"), '')
    },
  )
}

test(
  'catalog filters, cards, detail and home react to taxonomy language with Spanish fallback',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/catalog?view=all')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-category-label')?.textContent === 'Categoria ES'",
        ),
      'Spanish catalog',
    )
    await setLocale(browser, 'en')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-category-label')?.textContent === 'Category EN'",
        ),
      'English card',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('[data-category-slug=categoria]').textContent.includes('Category EN')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('[data-category-slug=sin-traduccion]').textContent.includes('Categoria sin ingles')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-tags').textContent.includes('Custom responsive EN')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product-tags').textContent.includes('Custom responsive EN')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product-tags').textContent.includes('Tag sin ingles')",
      ),
      true,
    )
    await capture(browser, 'catalog-en', 1280)
    await capture(browser, 'catalog-en', 390)
    await setLocale(browser, 'es')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-category-label')?.textContent === 'Categoria ES'",
        ),
      'Spanish card restored',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-tags').textContent.includes('Adaptable ES')",
      ),
      true,
    )
    await evaluate("document.querySelector('.catalog-product-hit-area').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-detail'))"),
      'detail taxonomy',
    )
    await setLocale(browser, 'en')
    assert.equal(
      await evaluate(
        "document.querySelector('.template-detail').textContent.includes('Category EN')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.template-detail').textContent.includes('Custom responsive EN')",
      ),
      true,
    )
    await browser.send('Page.navigate', { url: await evaluate('location.origin') })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.gift-product-category'))"),
      'home taxonomy',
    )
    await setLocale(browser, 'en')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.gift-product-category').textContent.includes('Category EN')",
        ),
      'English home taxonomy',
    )
    await setLocale(browser, 'es')
    assert.equal(
      await evaluate(
        "document.querySelector('.gift-product-category').textContent.includes('Categoria ES')",
      ),
      true,
    )
  },
)

test(
  'admin template category and tag selectors and accessible options react to language',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/admin/templates')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () => evaluate('Boolean(document.querySelector(\'button[aria-label="Editar: Detalle"]\'))'),
      'template row',
    )
    await evaluate('document.querySelector(\'button[aria-label="Editar: Detalle"]\').click()')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#item-category'))"),
      'category selector',
    )
    await setLocale(browser, 'en')
    await waitFor(
      () =>
        evaluate("document.querySelector('#item-category').textContent.includes('Category EN')"),
      'selected English category',
    )
    await evaluate("document.querySelector('#item-category').click()")
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('[role=option]')].some(option => option.getAttribute('aria-label') === 'Category EN')",
        ),
      'English accessible category',
    )
    await setLocale(browser, 'es')
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('[role=option]')].some(option => option.getAttribute('aria-label') === 'Categoria ES')",
        ),
      'Spanish accessible category',
    )
    await evaluate(
      `[...document.querySelectorAll('[role=option]')].find(option => option.getAttribute('aria-label') === 'Categoria ES').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`,
    )
    await evaluate("document.querySelector('#item-tags').closest('.p-multiselect').click()")
    await setLocale(browser, 'en')
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('[role=option]')].some(option => option.getAttribute('aria-label') === 'Custom responsive EN')",
        ),
      'English accessible tag',
    )
  },
)

test(
  'workspace category filters and badges react to language and preserve the selected slug',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/dashboard/explore')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.workspace-category-tag')?.textContent === 'Categoria ES'",
        ),
      'Spanish workspace category',
    )
    await evaluate("document.querySelector('.workspace-filters .p-select').click()")
    await waitFor(
      () =>
        evaluate('Boolean(document.querySelector(\'[role=option][aria-label="Categoria ES"]\'))'),
      'category options',
    )
    await evaluate(
      'document.querySelector(\'[role=option][aria-label="Categoria ES"]\').dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))',
    )
    await setLocale(browser, 'en')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.workspace-filters .p-select').textContent.includes('Category EN')",
        ),
      'English selected category',
    )
    assert.equal(
      await evaluate("document.querySelector('.workspace-category-tag').textContent"),
      'Category EN',
    )
    await evaluate("document.querySelector('.workspace-filters .p-select').click()")
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'[role=option][aria-label="Category EN"][aria-selected=true]\'))',
        ),
      'selection retained',
    )
    assert.equal(
      await evaluate(
        'Boolean(document.querySelector(\'[role=option][aria-label="Categoria sin ingles"]\'))',
      ),
      true,
    )
    await setLocale(browser, 'es')
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'[role=option][aria-label="Categoria ES"][aria-selected=true]\'))',
        ),
      'Spanish selection retained',
    )
  },
)
