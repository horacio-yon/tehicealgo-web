import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function setup(context) {
  const browser = await openChromiumPage(context)
  if (!browser) return null
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  const { send, evaluate } = browser
  await send('Page.enable')
  await send('Runtime.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
    localStorage.setItem('manage-template.locale', 'en');
    const nativeFetch = window.fetch.bind(window);
    const nativeInterval = window.setInterval.bind(window);
    const nativeClear = window.clearInterval.bind(window);
    window.clock = 0;
    performance.now = () => window.clock;
    const ticks = new Map();
    let intervalId = -1;
    window.setInterval = (callback, delay, ...args) => {
      if (delay !== 1000) return nativeInterval(callback, delay, ...args);
      ticks.set(--intervalId, () => callback(...args));
      return intervalId;
    };
    window.clearInterval = (id) => { ticks.delete(id); nativeClear(id); };
    window.advance = (ms) => { window.clock += ms; [...ticks.values()].forEach(tick => tick()); };
    window.requests = [];
    window.mode = 'stale';
    const pending = [];
    const epoch = Date.parse('2027-01-01T00:00:00Z');
    const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    const project = (id, status = 'live', name = 'Owner ' + id + ' project') => ({
      id, name, template_name: 'Template', version_number: 1, last_revision: 1,
      publication: { status, url: 'https://public.example.test/p/' + id,
        quota_exempt: false, consumes_plan_quota: status === 'live', permanent: false,
        timezone: 'UTC', server_now: new Date(epoch + window.clock).toISOString(),
        effective_expires_at: new Date(epoch + (id === 92 ? 1000 : 86400000)).toISOString() }
    });
    window.finishPending = (failure) => pending.splice(0).forEach(({ resolve, id }) => resolve(
      failure ? response({ message: 'Obsolete request failed' }, 503)
        : response({ data: [project(id, 'expired', 'Obsolete project')], meta: { total: 1 } })
    ));
    window.fetch = (request, ...options) => {
      const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
      if (path === '/sanctum/csrf-cookie') return Promise.resolve(new Response(null, { status: 204 }));
      if (path === '/api/v1/account/me') return Promise.resolve(response({ data: { id: 1, name: 'Admin', permissions: { manage_templates: true } } }));
      if (path === '/api/v1/admin/users') return Promise.resolve(response({ data: [92, 93].map(id => ({ id, name: 'Owner ' + id, email: id + '@example.test', roles: [], projects_count: 1 })), meta: { total: 2 } }));
      if (['/api/v1/admin/users/92/projects', '/api/v1/admin/users/93/projects'].includes(path)) {
        const id = Number(path.split('/')[5]);
        window.requests.push({ id, clock: window.clock });
        if (id === 92 && window.mode === 'pending') return new Promise(resolve => pending.push({ resolve, id }));
        if (id === 92 && window.clock > 0 && window.mode === 'http') return Promise.resolve(response({ message: 'Temporarily unavailable' }, 503));
        return Promise.resolve(response({ data: [project(id, id === 92 && window.mode === 'expired' ? 'expired' : 'live')], meta: { total: 1 } }));
      }
      return path.startsWith('/api/v1/') ? Promise.resolve(response({ data: [] })) : nativeFetch(request, ...options);
    };
  `,
  })
  await send('Page.navigate', {
    url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/admin/users',
  })
  const openOwner = async (index = 0) => {
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('button')].filter(b => b.textContent.includes('View projects')).length === 2",
        ),
      'owner actions',
    )
    await evaluate(
      `[...document.querySelectorAll('button')].filter(b => b.textContent.includes('View projects'))[${index}].click()`,
    )
  }
  await openOwner()
  await waitFor(
    () =>
      evaluate(
        "document.querySelector('.admin-projects-table')?.textContent.includes('Owner 92 project')",
      ),
    'initial project',
  )
  await waitFor(
    () => evaluate("!document.querySelector('.p-datatable-mask')"),
    'initial request completed',
  )
  return { ...browser, openOwner }
}

for (const mode of ['http', 'stale']) {
  test(
    `manual expiry confirmation remains available after three ${mode} automatic results`,
    { timeout: 60000 },
    async (context) => {
      const browser = await setup(context)
      if (!browser) return
      const { evaluate } = browser
      const count = () => evaluate('window.requests.length')
      const text = () => evaluate("document.querySelector('.admin-projects-table').textContent")
      const settled = () =>
        waitFor(() => evaluate("!document.querySelector('.p-datatable-mask')"), 'request settled')
      await evaluate(`window.mode = '${mode}'; window.advance(1000)`)
      await waitFor(async () => (await count()) === 2, 'first automatic request')
      await settled()
      await evaluate('window.advance(4999)')
      assert.equal(await count(), 2, 'waits five seconds before the second automatic request')
      await evaluate('window.advance(1)')
      await waitFor(async () => (await count()) === 3, 'second automatic request')
      await settled()
      await evaluate('window.advance(9999)')
      assert.equal(await count(), 3, 'waits ten seconds before the third automatic request')
      await evaluate('window.advance(1)')
      await waitFor(async () => (await count()) === 4, 'third automatic request')
      await settled()
      const manualButton =
        "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Check publication status'))"
      await waitFor(() => evaluate(`Boolean(${manualButton})`), 'manual action after exhaustion')
      assert.ok((await text()).includes('Verifying status'))
      assert.equal((await text()).includes('Time remaining: 0'), false)
      if (mode === 'stale')
        assert.equal(
          await evaluate("document.body.textContent.includes('Temporarily unavailable')"),
          false,
          'manual action needs no HTTP error',
        )
      await evaluate('window.advance(60000); window.advance(60000)')
      assert.equal(await count(), 4, 'never starts a fourth automatic request')
      const directory = process.env.ADMIN_PUBLICATIONS_SCREENSHOT_DIR
      if (directory) {
        await mkdir(directory, { recursive: true })
        for (const width of [1280, 390]) {
          await browser.send('Emulation.setDeviceMetricsOverride', {
            width,
            height: 1000,
            deviceScaleFactor: 1,
            mobile: false,
          })
          await evaluate(`${manualButton}.scrollIntoView({ block: 'center' })`)
          const { data } = await browser.send('Page.captureScreenshot', {
            format: 'png',
            fromSurface: true,
          })
          await writeFile(
            join(directory, `exhausted-${mode}-${width}.png`),
            Buffer.from(data, 'base64'),
          )
        }
      }
      await evaluate(`window.mode = 'expired'; ${manualButton}.click()`)
      await waitFor(async () => (await count()) === 5, 'manual request')
      await waitFor(async () => (await text()).includes('Expired'), 'manual backend confirmation')
      assert.equal(
        await evaluate(`Boolean(${manualButton})`),
        false,
        'confirmation removes exhausted action',
      )
      assert.deepEqual(
        await evaluate('window.requests.slice(1, 4).map(r => r.clock)'),
        [1000, 6000, 16000],
      )
    },
  )
}

for (const action of ['close', 'change owner']) {
  for (const failure of [false, true]) {
    test(
      `${action} invalidates a pending expiry ${failure ? 'error' : 'success'} response`,
      { timeout: 60000 },
      async (context) => {
        const browser = await setup(context)
        if (!browser) return
        const { evaluate, openOwner } = browser
        await evaluate("window.mode = 'pending'; window.advance(1000)")
        await waitFor(() => evaluate('window.requests.length === 2'), 'pending automatic request')
        if (action === 'close') {
          await evaluate("document.querySelector('.p-dialog-close-button').click()")
          await waitFor(
            () => evaluate("!document.querySelector('.admin-projects-table')"),
            'closed panel',
          )
          await evaluate('window.advance(60000)')
          assert.equal(await evaluate('window.requests.length'), 2, 'close stops automatic checks')
          await evaluate("window.mode = 'stale'; window.clock = 0")
          await openOwner()
        } else {
          await openOwner(1)
        }
        const owner = action === 'close' ? 92 : 93
        await waitFor(
          () =>
            evaluate(
              `document.querySelector('.admin-projects-table')?.textContent.includes('Owner ${owner} project')`,
            ),
          'current owner rows',
        )
        await waitFor(
          () => evaluate("!document.querySelector('.p-datatable-mask')"),
          'current request completed',
        )
        await evaluate(`window.finishPending(${failure})`)
        await evaluate('new Promise(resolve => setTimeout(resolve, 100))')
        assert.equal(
          await evaluate(
            "document.body.textContent.includes('Obsolete project') || document.body.textContent.includes('Obsolete request failed')",
          ),
          false,
          'late response cannot replace rows or errors',
        )
        assert.ok(
          await evaluate(
            `document.querySelector('.admin-projects-table').textContent.includes('Owner ${owner} project')`,
          ),
        )
        await evaluate('window.advance(1)')
        assert.equal(
          await evaluate('window.requests.length'),
          3,
          'late response cannot restart expired checks',
        )
      },
    )
  }
}
