import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'admin publication details show effective states, countdown, links and stop refreshing when closed',
  { timeout: 60000 },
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
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
    localStorage.setItem('manage-template.locale', 'es');
    const nativeFetch = window.fetch.bind(window);
    window.projectRequests = 0;
    window.clock = Date.now();
    const nativeNow = performance.now.bind(performance);
    window.clockOffset = 0;
    performance.now = () => nativeNow() + window.clockOffset;
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (value) => { window.copied = value; } } });
    const owner = { id: 92, name: 'Usuario de revisión', email: 'review@example.test', roles: [], projects_count: 6 };
    const reply = (body) => Promise.resolve(new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json' } }));
    window.fetch = (request, ...options) => {
      const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
      if (path === '/sanctum/csrf-cookie') return Promise.resolve(new Response(null, { status: 204 }));
      if (path === '/api/v1/account/me') return reply({ data: { id: 1, name: 'Admin', permissions: { manage_templates: true } } });
      if (path === '/api/v1/admin/users') return reply({ data: [owner], meta: { total: 1 } });
      if (path === '/api/v1/admin/users/92/projects') {
        window.projectRequests++;
        if (window.projectRequests === 2) return Promise.resolve(new Response(JSON.stringify({ message: 'Temporarily unavailable' }), { status: 503, headers: { 'Content-Type': 'application/json' } }));
        return reply({ data: ['live', 'expired', 'permanent', 'unpublished', 'blocked', 'never'].map((state, i) => ({
          id: i + 1, name: state, template_name: 'Plantilla', version_number: 1, last_revision: 1,
          publication: state === 'never' ? null : {
            status: state === 'permanent' ? 'live' : state === 'live' && window.clockOffset > 1000000000 ? 'expired' : state,
            url: 'https://public.example.test/p/canonical-' + state,
            permanent: state === 'permanent', timezone: 'America/Lima',
            quota_exempt: state === 'permanent',
            consumes_plan_quota: state === 'live' && window.clockOffset === 0,
            server_now: new Date(window.clock + window.clockOffset).toISOString(),
            effective_expires_at: state === 'permanent' ? null : new Date(window.clock + (state === 'expired' ? -1000 : 184520000)).toISOString(),
          }
        })), meta: { total: 6 } });
      }
      return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
    };
  `,
    })
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 1100,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/admin/users',
    })
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Ver proyectos'))",
        ),
      'projects action',
    )
    await evaluate(
      "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Ver proyectos')).click()",
    )
    await waitFor(
      () => evaluate("document.querySelectorAll('.admin-publication-details').length === 6"),
      'publication rows',
    )
    const contents = () => evaluate("document.querySelector('.admin-projects-table').textContent")
    for (const label of [
      'Vigente',
      'Vencida',
      'Despublicada',
      'Bloqueada',
      'Sin publicar',
      'Publicación permanente',
      'America/Lima',
    ])
      assert.ok((await contents()).includes(label), label)
    assert.match(await contents(), /2 días, 3 horas, 15 minutos y/)
    assert.equal(
      await evaluate("document.querySelector('.publication-url').href"),
      'https://public.example.test/p/canonical-live',
    )
    await evaluate(
      "[...document.querySelectorAll('.admin-publication-details button')].find(b => b.textContent.includes('Copiar')).click()",
    )
    assert.equal(await evaluate('window.copied'), 'https://public.example.test/p/canonical-live')
    assert.equal(
      await evaluate("document.querySelector('.admin-publication-details a.p-button').target"),
      '_blank',
    )
    const before = await contents()
    await waitFor(async () => (await contents()) !== before, 'second countdown tick')
    const directory = process.env.ADMIN_PUBLICATIONS_SCREENSHOT_DIR
    for (const [width, theme] of [
      [1280, 'light'],
      [390, 'dark'],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1100,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await evaluate('document.documentElement.dataset.theme = ' + JSON.stringify(theme))
      await evaluate('document.fonts.ready')
      await waitFor(() => evaluate("!document.querySelector('.p-datatable-mask')"), 'table ready')
      await evaluate('new Promise(resolve => setTimeout(resolve, 400))')
      if (directory) {
        await mkdir(directory, { recursive: true })
        const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
        await writeFile(
          join(directory, 'admin-publications-' + width + '.png'),
          Buffer.from(data, 'base64'),
        )
        for (const state of ['live', 'expired', 'permanent', 'unpublished']) {
          await evaluate(
            `[...document.querySelectorAll('.admin-publication-details')].find(el => el.querySelector('a')?.href.endsWith(${JSON.stringify('canonical-' + state)})).scrollIntoView({ block: 'center' })`,
          )
          const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
          await writeFile(
            join(directory, `admin-${state}-${width}.png`),
            Buffer.from(shot.data, 'base64'),
          )
        }
      }
      assert.equal(
        await evaluate('document.documentElement.scrollWidth > window.innerWidth'),
        false,
      )
    }
    await evaluate(
      "import('/src/core/i18n.js').then(({ i18n }) => { i18n.global.locale.value = 'en' })",
    )
    await waitFor(
      async () => (await contents()).includes('Permanent publication'),
      'English translations',
    )
    assert.ok((await contents()).includes('Unpublished'))
    assert.ok((await contents()).includes('Exempt from plan quota'))
    assert.ok((await contents()).includes('Uses plan quota'))
    await evaluate(
      "import('/src/core/i18n.js').then(({ i18n }) => { i18n.global.locale.value = 'es' })",
    )
    await evaluate('window.clockOffset = 2000000000')
    await waitFor(() => evaluate('window.projectRequests === 2'), 'refresh at zero')
    await waitFor(
      async () => (await contents()).includes('Verificando estado'),
      'unconfirmed expiry status',
    )
    assert.equal((await contents()).includes('Tiempo restante: 0'), false)
    await waitFor(
      () => evaluate("document.body.textContent.includes('Temporarily unavailable')"),
      'first refresh error',
    )
    await evaluate('new Promise(resolve => setTimeout(resolve, 1200))')
    assert.equal(await evaluate('window.projectRequests'), 2, 'does not retry on every tick')
    await evaluate('window.clockOffset += 5000')
    await waitFor(
      () => evaluate('window.projectRequests === 3'),
      'controlled retry after refresh failure',
    )
    await waitFor(
      async () => (await contents()).match(/Vencida/g)?.length === 2,
      'backend expired status',
    )
    await evaluate("document.querySelector('.p-dialog-close-button').click()")
    await waitFor(
      () => evaluate("!document.querySelector('.admin-projects-table')"),
      'panel closed',
    )
    assert.equal(await evaluate('window.projectRequests'), 3)
    await evaluate('window.clockOffset = 0')
    await evaluate(
      "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Ver proyectos')).click()",
    )
    await waitFor(() => evaluate('window.projectRequests === 4'), 'reopened panel')
    await waitFor(
      () => evaluate("document.querySelectorAll('.admin-publication-details').length === 6"),
      'reopened rows',
    )
    await evaluate("document.querySelector('.p-dialog-close-button').click()")
    await waitFor(
      () => evaluate("!document.querySelector('.admin-projects-table')"),
      'closed live countdown',
    )
    await evaluate(
      'window.clockOffset = 2000000000; new Promise(resolve => setTimeout(resolve, 1200))',
    )
    assert.equal(
      await evaluate('window.projectRequests'),
      4,
      'closing clears the live countdown timer',
    )
  },
)
