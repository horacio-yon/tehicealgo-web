import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

async function setup(context, path) {
  const browser = await openChromiumPage(context)
  if (!browser) return null
  const bytes = await readFile(
    new URL('../../../../tests/fixtures/catalog-preview.mp4', import.meta.url),
  )
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    plugins: [
      {
        name: 'bilingual-media-fixture',
        configureServer(server) {
          server.middlewares.use((request, response, next) => {
            const url = new URL(request.url, 'http://localhost')
            if (url.pathname.startsWith('/media/') && url.pathname.endsWith('.mp4')) {
              response.writeHead(200, {
                'Content-Type': 'video/mp4',
                'Content-Length': bytes.length,
              })
              response.end(bytes)
            } else if (url.pathname.startsWith('/media/') && url.pathname.endsWith('.svg')) {
              response.writeHead(200, { 'Content-Type': 'image/svg+xml' })
              response.end(
                '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="' +
                  (url.pathname.includes('en') ? '#a78bfa' : '#efb3c9') +
                  '"/></svg>',
              )
            } else next()
          })
        },
      },
    ],
  })
  await vite.listen()
  await browser.send('Page.enable')
  await browser.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await browser.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
    localStorage.setItem('manage-template.locale', 'es');
    window.mediaBytesBase64 = ${JSON.stringify(bytes.toString('base64'))};
    const params = new URLSearchParams(location.search);
    const nativeFetch = window.fetch.bind(window);
    window.item = { id: 91, slug: 'bilingual', name: 'Bilingual media', description: 'Presentation only',
      status: 'published', category: null, tags: [], prices: [], is_premium: false,
      cover: { url: '/media/es.svg' }, cover_en: params.has('no-cover') ? null : { url: '/media/en.svg' },
      preview_video_url: params.has('no-es-video') ? null : '/media/es.mp4', preview_video_en_url: params.has('no-video') ? null : '/media/en.mp4',
      capabilities: { product_details: true } };
    window.saves = []; window.coverRequests = []; window.pauses = [];
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () { window.pauses.push(this.currentSrc || this.src); return pause.call(this); };
    const reply = body => Promise.resolve(Response.json(body));
    const list = data => reply({ data, meta: { total: data.length, current_page: 1, last_page: 1 } });
    window.fetch = (request, options = {}) => {
      const url = new URL(typeof request === 'string' ? request : request.url, location.href);
      const path = url.pathname; const method = options.method || 'GET';
      if (path === '/sanctum/csrf-cookie') { document.cookie = 'XSRF-TOKEN=media; path=/'; return Promise.resolve(new Response(null, { status: 204 })); }
      if (path === '/api/v1/account/me') return reply({ data: { id: 1, name: 'Admin', permissions: { manage_templates: true } } });
      if (path === '/api/v1/public/platform-config') return reply({ data: { frontend_url: 'https://tehicealgo.test' } });
      if (path === '/api/v1/admin/template-preview-video/config') return reply({ data: { max_size_bytes: 10485760 } });
      if (path.endsWith('/preview-video/status')) {
        const value = url.searchParams.get('locale') === 'en' ? window.item.preview_video_en_url : window.item.preview_video_url;
        return reply({ data: { status: value ? 'available' : 'none', url: value, exists: Boolean(value), size_bytes: 1024 } });
      }
      if (path === '/api/v1/admin/templates/91/cover') {
        window.coverRequests.push({ locale: url.searchParams.get('locale'), method });
        window.item.cover_en = method === 'DELETE' ? null : { url: '/media/en-new.svg' };
        if (window.holdCover && method === 'POST') return new Promise(resolve => { window.finishCover = () => resolve(Response.json({ data: window.item })); });
        return method === 'DELETE' ? Promise.resolve(new Response(null, { status: 204 })) : reply({ data: window.item });
      }
      if (path === '/api/v1/admin/templates/91' && method === 'PUT') {
        const body = JSON.parse(options.body); window.saves.push(body);
        if (body.remove_preview_video_en) window.item.preview_video_en_url = null;
        return reply({ data: window.item });
      }
      if (['/api/v1/admin/templates', '/api/v1/public/templates'].includes(path)) return list([window.item]);
      if (path === '/api/v1/public/templates/bilingual') return reply({ data: window.item });
      if (path.endsWith('/bilingual/experience')) return reply({ data: { template: window.item, template_features: [], plans: [] } });
      if (path === '/api/v1/admin/template-benefits') return reply({ data: { features: [], optional_products: [], duration_packages: [] } });
      return path.startsWith('/api/v1/') ? list([]) : nativeFetch(request, options);
    };
    class UploadXHR {
      constructor() { this.events = {}; this.upload = { addEventListener() {} }; }
      open(method, path) { this.path = path; this.method = method; }
      addEventListener(type, callback) { this.events[type] = callback; }
      setRequestHeader() {}
      getResponseHeader() { return null; }
      send(form) {
        const fields = [...form.keys()]; const body = JSON.parse(form.get('template_data'));
        window.saves.push({ fields, body });
        if (form.has('preview_video')) window.item.preview_video_url = '/media/es-new.mp4';
        if (form.has('preview_video_en')) window.item.preview_video_en_url = '/media/en-new.mp4';
        if (body.remove_preview_video_en) window.item.preview_video_en_url = null;
        this.status = 200; this.responseText = JSON.stringify({ data: window.item });
        queueMicrotask(() => this.events.load());
      }
    }
    window.XMLHttpRequest = UploadXHR;
  `,
  })
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  await browser.send('Page.navigate', { url: origin + path })
  return { ...browser, origin }
}

async function locale(browser, language) {
  await browser.evaluate(
    `import('/src/core/i18n.js').then(({ i18n }) => { i18n.global.locale.value = '${language}' })`,
  )
}

async function capture(browser, label, width) {
  const directory = process.env.TEMPLATE_MEDIA_SCREENSHOT_DIR
  if (!directory) return
  await waitFor(() => browser.evaluate("!document.querySelector('#app-boot')"), 'boot dismissed')
  await browser.send('Emulation.setDeviceMetricsOverride', {
    width,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await browser.evaluate(
    `document.documentElement.dataset.theme = '${width === 390 ? 'dark' : 'light'}'`,
  )
  if (label.startsWith('admin'))
    await browser.evaluate(
      "document.querySelector('[data-testid=english-presentation-media]').scrollIntoView({ block: 'start' })",
    )
  await browser.evaluate('document.fonts.ready')
  await browser.evaluate(
    'new Promise(requestAnimationFrame).then(() => new Promise(requestAnimationFrame))',
  )
  const { data } = await browser.send('Page.captureScreenshot', { format: 'png' })
  await mkdir(directory, { recursive: true })
  await writeFile(join(directory, label + '-' + width + '.png'), Buffer.from(data, 'base64'))
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
}

for (const missing of ['', '&no-cover', '&no-video']) {
  test(
    'catalog changes media reactively and stops the previous video ' + missing,
    { timeout: 60000 },
    async (context) => {
      const browser = await setup(context, '/catalog?view=all' + missing)
      if (!browser) return
      const { evaluate, send, origin } = browser
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.template-card img'))"),
        'Spanish artwork',
      )
      assert.equal(
        await evaluate("new URL(document.querySelector('.template-card img').src).pathname"),
        '/media/es.svg',
      )
      await evaluate("document.querySelector('.public-template-artwork-preview-toggle').click()")
      await waitFor(
        () => evaluate("document.querySelector('.template-card video')?.paused === false"),
        'Spanish playback',
      )
      const pauses = await evaluate('window.pauses.length')
      await locale(browser, 'en')
      await waitFor(
        () => evaluate("document.querySelector('.template-card video')?.paused === true"),
        'previous player stopped',
      )
      assert.ok((await evaluate('window.pauses.length')) > pauses)
      assert.equal(
        await evaluate("new URL(document.querySelector('.template-card img').src).pathname"),
        missing === '&no-cover' ? '/media/es.svg' : '/media/en.svg',
      )
      await evaluate("document.querySelector('.public-template-artwork-preview-toggle').click()")
      const expected = missing === '&no-video' ? '/media/es.mp4' : '/media/en.mp4'
      await waitFor(
        () =>
          evaluate(
            `document.querySelector('.template-card video')?.currentSrc.endsWith('${expected}') && !document.querySelector('.template-card video').paused`,
          ),
        'resolved English video',
      )
      await capture(browser, 'catalog-en' + (missing || '-both'), 1280)
      await capture(browser, 'catalog-en' + (missing || '-both'), 390)
      await send('Page.navigate', { url: origin + '/?test=1' + missing })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.gift-cover-card img'))"),
        'home artwork',
      )
      await locale(browser, 'en')
      assert.equal(
        await evaluate("new URL(document.querySelector('.gift-cover-card img').src).pathname"),
        missing === '&no-cover' ? '/media/es.svg' : '/media/en.svg',
      )
      await send('Page.navigate', { url: origin + '/catalog?template=bilingual' + missing })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.public-template-artwork--detail'))"),
        'detail artwork',
      )
      await locale(browser, 'en')
      await waitFor(
        () =>
          evaluate(
            `document.querySelector('.public-template-artwork-detail-video')?.src.endsWith('${expected}')`,
          ),
        'detail video source',
      )
    },
  )
}

test(
  'switching to a language without any video pauses and removes the English-only player',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/catalog?view=all&no-es-video')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card'))"),
      'Spanish card without video',
    )
    assert.equal(await evaluate("document.querySelector('.template-card video') === null"), true)
    await locale(browser, 'en')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.public-template-artwork-preview-toggle'))"),
      'English-only player',
    )
    await evaluate("document.querySelector('.public-template-artwork-preview-toggle').click()")
    await waitFor(
      () => evaluate("document.querySelector('.template-card video')?.paused === false"),
      'English-only playback',
    )
    await evaluate("window.previousPlayer = document.querySelector('.template-card video')")
    await locale(browser, 'es')
    await waitFor(
      () => evaluate("document.querySelector('.template-card video') === null"),
      'player removed',
    )
    assert.equal(await evaluate('window.previousPlayer.paused'), true)
  },
)

test(
  'admin retains a replaced English cover and clears only that cover on removal',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/admin/templates')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'button[aria-label="Editar: Bilingual media"]\'))',
        ),
      'admin row',
    )
    await evaluate(
      'document.querySelector(\'button[aria-label="Editar: Bilingual media"]\').click()',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('[data-testid=english-presentation-media] img')?.src.endsWith('/media/en.svg')",
        ),
      'existing English cover',
    )
    await evaluate(`(async () => {
    const canvas = document.createElement('canvas'); canvas.width = 12; canvas.height = 9;
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'replacement-en.png', { type: 'image/png' }));
    const input = document.querySelector('#template-cover-file-en'); input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
    await evaluate("document.querySelector('[data-testid=upload-cover-en]').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('[data-testid=english-presentation-media] img')?.src.endsWith('/media/en-new.svg') && !document.querySelector('button[form=admin-item-form]').disabled",
        ),
      'replacement retained after parent update',
    )
    assert.equal(await evaluate('window.item.cover.url'), '/media/es.svg')
    await evaluate("document.querySelector('[data-testid=remove-cover-en]').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-confirmdialog-accept-button'))"),
      'removal confirmation',
    )
    await evaluate("document.querySelector('.p-confirmdialog-accept-button').click()")
    await waitFor(
      () =>
        evaluate(
          "window.coverRequests.length === 2 && !document.querySelector('[data-testid=english-presentation-media] img')",
        ),
      'English cover removed',
    )
    assert.equal(await evaluate('window.item.cover.url'), '/media/es.svg')
    assert.equal(await evaluate('window.item.preview_video_en_url'), '/media/en.mp4')
  },
)

test(
  'admin keeps raw English absence and submits both videos together',
  { timeout: 60000 },
  async (context) => {
    const browser = await setup(context, '/admin/templates?no-cover&no-video')
    if (!browser) return
    const { evaluate } = browser
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'button[aria-label="Editar: Bilingual media"]\'))',
        ),
      'admin row',
    )
    await evaluate(
      'document.querySelector(\'button[aria-label="Editar: Bilingual media"]\').click()',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('#template-preview-video-file-en:not([disabled])'))",
        ),
      'English controls',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('[data-testid=english-presentation-media] img') === null",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('[data-testid=english-presentation-media] video') === null",
      ),
      true,
    )
    await capture(browser, 'admin-absence', 1280)
    await capture(browser, 'admin-absence', 390)
    await evaluate(`(async () => {
      const canvas = document.createElement('canvas'); canvas.width = 12; canvas.height = 9;
      const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
      const transfer = new DataTransfer(); transfer.items.add(new File([blob], 'cover-en.png', { type: 'image/png' }));
      const input = document.querySelector('#template-cover-file-en'); input.files = transfer.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await evaluate(
      "window.holdCover = true; document.querySelector('[data-testid=upload-cover-en]').click()",
    )
    await waitFor(() => evaluate('Boolean(window.finishCover)'), 'English cover upload pending')
    assert.equal(
      await evaluate("document.querySelector('button[form=admin-item-form]').disabled"),
      true,
    )
    await evaluate('window.finishCover()')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('[data-testid=english-presentation-media] img')?.src.endsWith('/media/en-new.svg')",
        ),
      'English cover uploaded',
    )
    assert.deepEqual(await evaluate('window.coverRequests[0]'), { locale: 'en', method: 'POST' })
    assert.equal(await evaluate('window.item.cover.url'), '/media/es.svg')
    await capture(browser, 'admin-cover-en', 1280)
    await capture(browser, 'admin-cover-en', 390)
    await evaluate("document.querySelector('[data-testid=remove-cover-en]').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-confirmdialog-accept-button'))"),
      'confirm English cover removal',
    )
    await evaluate("document.querySelector('.p-confirmdialog-accept-button').click()")
    await waitFor(() => evaluate('window.coverRequests.length === 2'), 'English cover deleted')
    assert.deepEqual(await evaluate('window.coverRequests[1]'), { locale: 'en', method: 'DELETE' })
    assert.equal(await evaluate('window.item.cover.url'), '/media/es.svg')
    await evaluate(`(() => {
    for (const selector of ['#template-preview-video-file', '#template-preview-video-file-en']) {
      const transfer = new DataTransfer(); transfer.items.add(new File([Uint8Array.from(atob(window.mediaBytesBase64), char => char.charCodeAt(0))], selector.endsWith('-en') ? 'english.mp4' : 'spanish.mp4', { type: 'video/mp4' }));
      const input = document.querySelector(selector); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  })()`)
    assert.equal(await evaluate('window.saves.length'), 0)
    await evaluate("document.querySelector('#admin-item-form').requestSubmit()")
    await waitFor(() => evaluate('window.saves.length === 1'), 'atomic multipart submission')
    const write = await evaluate('window.saves[0]')
    assert.ok(write.fields.includes('preview_video'))
    assert.ok(write.fields.includes('preview_video_en'))
    assert.equal(write.body.slug, 'bilingual')
    await waitFor(
      () => evaluate("!document.querySelector('#template-preview-video-file-en').disabled"),
      'save completed',
    )
    await evaluate(
      "[...document.querySelectorAll('[data-testid=english-presentation-media] button')].find(button => button.textContent.includes('Quitar video')).click()",
    )
    assert.equal(await evaluate('window.saves.length'), 1)
    await evaluate("document.querySelector('#admin-item-form').requestSubmit()")
    await waitFor(() => evaluate('window.saves.length === 2'), 'English-only removal')
    assert.equal((await evaluate('window.saves[1]')).remove_preview_video_en, true)
    assert.equal(await evaluate('window.item.preview_video_url'), '/media/es-new.mp4')
  },
)
