import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../tests/chromium.js'
import { createBrowserViteServer } from '../../tests/vite.js'

async function saveScreenshot(page, filename) {
  const directory = process.env.INIT_REVIEW_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
}

async function waitForBootStyles(page) {
  await waitFor(
    () =>
      page.evaluate(
        "getComputedStyle(document.querySelector('.boot-envelope')).filter.includes('drop-shadow')",
      ),
    'the standalone boot stylesheet',
  )
}

async function createVite(context, season = 'default') {
  const vite = await createBrowserViteServer(context, {
    define: { 'import.meta.env.VITE_APP_SEASON': JSON.stringify(season) },
    plugins: [
      {
        name: 'boot-test-season',
        transformIndexHtml: {
          order: 'post',
          handler(html) {
            return html.replace(/(<meta name="app-season" content=")[^"]*(")/, `$1${season}$2`)
          },
        },
      },
    ],
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  return 'http://127.0.0.1:' + vite.httpServer.address().port
}

function installApiFixture(page, source) {
  return page.send('Page.addScriptToEvaluateOnNewDocument', { source })
}

test(
  'pre-Vue splash paints in both themes and respects mobile and reduced motion',
  { timeout: 45_000 },
  async (context) => {
    const origin = await createVite(context)

    for (const theme of ['light', 'dark']) {
      const page = await openChromiumPage(context)
      if (!page) return
      await page.send('Page.enable')
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await installApiFixture(
        page,
        `
          localStorage.setItem('manage-template.theme', ${JSON.stringify(theme)});
          localStorage.setItem('manage-template.locale', ${JSON.stringify(theme === 'dark' ? 'en' : 'es')});
          window.__bootRequests = [];
          const nativeFetch = window.fetch.bind(window);
          window.fetch = (request, ...options) => {
            const url = new URL(typeof request === 'string' ? request : request.url, location.href);
            window.__bootRequests.push(url.pathname);
            if (url.pathname === '/api/v1/account/me') return new Promise(() => {});
            if (url.pathname === '/api/v1/public/plans/availability') return Promise.resolve(Response.json({ available: false }));
            if (url.pathname.startsWith('/api/v1/')) return Promise.resolve(Response.json({ data: [] }));
            return nativeFetch(request, ...options);
          };
        `,
      )
      await page.send('Page.navigate', { url: origin + '/dashboard' })
      await waitFor(
        () => page.evaluate("window.__bootRequests?.includes('/api/v1/account/me')"),
        'the private session check while the pre-Vue splash remains visible',
      )
      assert.equal(
        await page.evaluate("document.querySelector('#app-boot')?.dataset.state"),
        'loading',
      )
      await waitForBootStyles(page)
      await waitFor(
        () =>
          page.evaluate(
            `[...document.querySelectorAll('.boot-brand use')].filter(mark => mark.getBBox().width > 0).length === 2`,
          ),
        'the shared underline and gift render before Vue mounts',
      )
      assert.equal(await page.evaluate("document.querySelector('#app').childElementCount"), 0)
      const firstFrame = await page.evaluate(`(() => {
        const screen = document.querySelector('#app-boot');
        const envelope = document.querySelector('.boot-envelope');
        return {
          theme: document.documentElement.dataset.theme,
          locale: document.documentElement.lang,
          season: document.documentElement.dataset.season,
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          message: document.querySelector('#boot-message')?.textContent,
          progressLabel: document.querySelector('[role=progressbar]')?.getAttribute('aria-label'),
          animation: getComputedStyle(envelope).animationName,
        };
      })()`)
      assert.equal(firstFrame.theme, theme)
      assert.equal(firstFrame.locale, theme === 'dark' ? 'en' : 'es')
      assert.equal(firstFrame.season, 'default')
      assert.equal(firstFrame.scrollWidth, firstFrame.width)
      assert.match(
        firstFrame.message,
        theme === 'dark' ? /Preparing something special/ : /Preparando algo especial/,
      )
      assert.ok(firstFrame.progressLabel)
      assert.equal(
        await page.evaluate("getComputedStyle(document.querySelector('.boot-snowflake')).display"),
        'none',
      )
      assert.equal(
        await page.evaluate("getComputedStyle(document.querySelector('.boot-seal-heart')).display"),
        'inline',
      )
      assert.equal(
        await page.evaluate("getComputedStyle(document.querySelector('.boot-seal-star')).display"),
        'none',
      )
      await saveScreenshot(page, `boot-splash-${theme}-desktop.png`)

      if (theme === 'dark') {
        await page.send('Emulation.setDeviceMetricsOverride', {
          width: 390,
          height: 844,
          deviceScaleFactor: 1,
          mobile: true,
        })
        await page.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
        })
        const mobile = await page.evaluate(`(() => ({
          width: innerWidth,
          scrollWidth: document.documentElement.scrollWidth,
          envelope: getComputedStyle(document.querySelector('.boot-envelope')).animationName,
          progress: getComputedStyle(document.querySelector('.boot-progress'), '::after').animationName,
        }))()`)
        assert.equal(mobile.width, 390)
        assert.equal(mobile.scrollWidth, 390)
        assert.equal(mobile.envelope, 'none')
        assert.equal(mobile.progress, 'none')
        await saveScreenshot(page, 'boot-splash-dark-mobile-reduced-motion.png')
      }
    }
  },
)

test(
  'a failed entry module shows a bilingual recovery action that reloads into the application',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const origin = await createVite(context)
    await page.send('Page.enable')
    await page.send('Network.enable')
    await installApiFixture(
      page,
      `
        localStorage.setItem('manage-template.theme', 'light');
        localStorage.setItem('manage-template.locale', 'es');
        window.__bootRequests = [];
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          window.__bootRequests.push(url.pathname);
          if (url.pathname === '/api/v1/public/plans/availability') return Promise.resolve(Response.json({ available: false }));
          if (url.pathname === '/api/v1/public/templates') return Promise.resolve(Response.json({ data: [] }));
          if (url.pathname.startsWith('/api/v1/')) return Promise.resolve(Response.json({ data: [] }));
          return nativeFetch(request, ...options);
        };
      `,
    )
    await page.send('Network.setBlockedURLs', { urls: ['*src/main.js*'] })
    await page.send('Page.navigate', { url: origin + '/' })
    await waitFor(
      () => page.evaluate("document.querySelector('#app-boot')?.dataset.state === 'failure'"),
      'the standalone recovery screen after the entry module fails',
    )
    await waitForBootStyles(page)
    assert.match(
      await page.evaluate("document.querySelector('#boot-error-title').textContent"),
      /Algo no salió/,
    )
    assert.match(
      await page.evaluate("document.querySelector('#boot-error-message').textContent"),
      /No pudimos preparar todo/,
    )
    assert.equal(await page.evaluate('document.activeElement?.id'), 'boot-retry')
    await saveScreenshot(page, 'boot-module-recovery-es.png')

    await page.send('Network.setBlockedURLs', { urls: [] })
    await page.evaluate("document.querySelector('#boot-retry').click()").catch(() => {})
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.public-layout') && !document.querySelector('#app-boot'))",
        ),
      'the real retry action to load and reveal the public application',
    )
    assert.equal(await page.evaluate("window.__bootRequests.includes('/api/v1/account/me')"), true)
    assert.equal(await page.evaluate('document.documentElement.dataset.theme'), 'light')
  },
)

test(
  'public content stays visible while session restoration is pending and keeps a private 401 guard',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const origin = await createVite(context)
    await page.send('Page.enable')
    await installApiFixture(
      page,
      `
        window.__bootRequests = [];
        let collectionAttempts = 0;
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          window.__bootRequests.push(url.pathname);
          if (url.pathname === '/api/v1/account/me')
            return new Promise(resolve => { window.__resolveAuthMe = () => resolve(Response.json({ message: 'Unauthenticated.' }, { status: 401 })); });
          if (url.pathname === '/api/v1/public/plans/availability')
            return Promise.resolve(Response.json({ message: 'Internal plan service details.' }, { status: 500 }));
          if (url.pathname === '/api/v1/public/templates') {
            collectionAttempts++;
            if (collectionAttempts === 1)
              return new Promise(resolve => setTimeout(() => resolve(Response.json({ message: 'Internal stack trace.' }, { status: 500 })), 1300));
            return Promise.resolve(Response.json({ data: [] }));
          }
          if (url.pathname.startsWith('/api/v1/')) return Promise.resolve(Response.json({ data: [] }));
          return nativeFetch(request, ...options);
        };
      `,
    )
    await page.send('Page.navigate', { url: origin + '/' })
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.public-layout') && document.querySelector('.gift-collection-skeleton'))",
        ),
      'the Home shell and collection-local skeleton while public API requests are pending',
    )
    await waitFor(
      () => page.evaluate("document.querySelector('#app-boot') === null"),
      'the splash exit transition to finish after content is visible',
    )
    assert.equal(await page.evaluate("document.querySelector('#app-boot') === null"), true)
    assert.equal(await page.evaluate("window.__bootRequests.includes('/api/v1/account/me')"), true)
    await page.evaluate('window.__resolveAuthMe()')
    assert.equal(
      await page.evaluate(
        "document.querySelector('.gift-collection-skeleton')?.getAttribute('aria-busy')",
      ),
      'true',
    )

    await waitFor(
      () => page.evaluate("Boolean(document.querySelector('#collection [role=alert]'))"),
      'a localized collection-only 500 state',
    )
    const message = await page.evaluate(
      "document.querySelector('#collection [role=alert]').innerText",
    )
    assert.match(message, /no está disponible|not available/i)
    assert.doesNotMatch(message, /Internal stack trace|Internal plan service details/)
    await page.evaluate("document.querySelector('#collection [role=alert] button').click()")
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('#collection p.gift-state') && !document.querySelector('#collection [role=alert]'))",
        ),
      'the collection retry to restore its empty state',
    )

    await page.evaluate('document.querySelector(\'a[href="/privacy"]\').click()')
    await waitFor(
      () => page.evaluate("Boolean(document.querySelector('.legal-document-body'))"),
      'a same-app public route change',
    )
    await page.evaluate(
      "history.pushState({}, '', '/dashboard'); dispatchEvent(new PopStateEvent('popstate'))",
    )
    await waitFor(
      () =>
        page.evaluate(
          "location.pathname === '/login' && Boolean(document.querySelector('#auth-form-title'))",
        ),
      'an unauthenticated private deep link to remain protected after a 401',
    )
    assert.ok(
      await page.evaluate("new URLSearchParams(location.search).get('redirect') === '/dashboard'"),
    )
    assert.ok(await page.evaluate("window.__bootRequests.includes('/api/v1/account/me')"))
  },
)

test(
  'long private initialization becomes recoverable at 20 seconds and retry restores the authenticated route',
  { timeout: 50_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const origin = await createVite(context, 'christmas')
    await page.send('Page.enable')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await installApiFixture(
      page,
      `
        localStorage.setItem('manage-template.theme', 'dark');
        localStorage.setItem('manage-template.locale', 'en');
        window.__bootRequests = [];
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          window.__bootRequests.push(url.pathname);
          if (url.pathname === '/api/v1/account/me') {
            const attempts = Number(localStorage.getItem('boot-auth-attempts') || 0) + 1;
            localStorage.setItem('boot-auth-attempts', String(attempts));
            if (attempts === 1) return new Promise(() => {});
            return Promise.resolve(Response.json({
              data: { id: 12, name: 'Alicia', email: 'alicia@example.test', permissions: { manage_templates: false } },
            }));
          }
          if (url.pathname === '/api/v1/public/plans/availability') return Promise.resolve(Response.json({ available: false }));
          if (url.pathname === '/api/v1/account/overview')
            return Promise.resolve(Response.json({
              data: {
                profile: { plan: 'guest' },
                metrics: { available: 0, customized: 0, purchased: 0, published: 0 },
              },
            }));
          if (url.pathname === '/api/v1/account/templates')
            return Promise.resolve(Response.json({ data: [], meta: { total: 0 } }));
          if (url.pathname.startsWith('/api/v1/')) return Promise.resolve(Response.json({ data: [] }));
          return nativeFetch(request, ...options);
        };
      `,
    )
    await page.send('Page.navigate', { url: origin + '/dashboard' })
    await waitFor(
      () => page.evaluate("window.__bootRequests?.includes('/api/v1/account/me')"),
      'the authenticated route guard to wait for session verification',
    )
    await waitForBootStyles(page)
    const season = await page.evaluate(`(() => ({
      theme: document.documentElement.dataset.theme,
      season: document.documentElement.dataset.season,
      locale: document.documentElement.lang,
      snow: getComputedStyle(document.querySelector('.boot-snowflake')).display,
      heart: getComputedStyle(document.querySelector('.boot-seal-heart')).display,
      star: getComputedStyle(document.querySelector('.boot-seal-star')).display,
      progressMotion: getComputedStyle(document.querySelector('.boot-progress'), '::after').animationName,
    }))()`)
    assert.deepEqual(season, {
      theme: 'dark',
      season: 'christmas',
      locale: 'en',
      snow: 'block',
      heart: 'none',
      star: 'block',
      progressMotion: 'none',
    })
    await saveScreenshot(page, 'boot-christmas-reduced-motion-dark.png')

    await delay(8_300)
    assert.equal(await page.evaluate("document.querySelector('#app-boot')?.dataset.state"), 'slow')
    assert.match(
      await page.evaluate("document.querySelector('#boot-wait-message').textContent"),
      /taking a little longer/i,
    )
    await delay(12_200)
    assert.equal(
      await page.evaluate("document.querySelector('#app-boot')?.dataset.state"),
      'recovery',
    )
    assert.match(
      await page.evaluate("document.querySelector('#boot-error-title').textContent"),
      /didn't go as expected/i,
    )
    assert.match(
      await page.evaluate("document.querySelector('#boot-error-message').textContent"),
      /couldn't get everything ready/i,
    )
    assert.ok(
      await page.evaluate(
        "document.querySelector('#boot-retry').getBoundingClientRect().width < 260",
      ),
      'the retry control stays sized to its label after the application styles load',
    )
    await saveScreenshot(page, 'boot-recovery-christmas-dark.png')

    await page.evaluate("document.querySelector('#boot-retry').click()").catch(() => {})
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.user-shell') && !document.querySelector('#app-boot'))",
        ),
      'the retry to recheck authentication and reveal the protected dashboard',
    )
    assert.equal(await page.evaluate('location.pathname'), '/dashboard')
    assert.equal(await page.evaluate("localStorage.getItem('boot-auth-attempts')"), '2')
  },
)

test('the pre-Vue splash resolves auto season in America/Lima before the first frame', async (context) => {
  const page = await openChromiumPage(context)
  if (!page) return
  const origin = await createVite(context, 'auto')
  await page.send('Page.enable')
  await installApiFixture(
    page,
    `window.__bootRequests = [];
    const nativeFetch = window.fetch.bind(window);
    window.fetch = (request, ...options) => {
      const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
      window.__bootRequests.push(path);
      if (path === '/api/v1/account/me') return new Promise(() => {});
      if (path === '/api/v1/public/plans/availability') return Promise.resolve(Response.json({ available: false }));
      if (path.startsWith('/api/v1/')) return Promise.resolve(Response.json({ data: [] }));
      return nativeFetch(request, ...options);
    };`,
  )
  await page.send('Page.navigate', { url: origin + '/dashboard' })
  await waitFor(
    () => page.evaluate("window.__bootRequests?.includes('/api/v1/account/me')"),
    'the private session check while the automatic seasonal splash stays visible',
  )
  await waitForBootStyles(page)
  const state = await page.evaluate(`(() => {
    const month = Number(new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Lima', month: 'numeric'
    }).format(new Date()));
    return {
      season: document.documentElement.dataset.season,
      heartVisible: getComputedStyle(document.querySelector('.boot-seal-heart')).display !== 'none',
      starVisible: getComputedStyle(document.querySelector('.boot-seal-star')).display !== 'none',
      appChildren: document.querySelector('#app').childElementCount,
      expected: month === 12 ? 'christmas' : 'default',
    };
  })()`)
  assert.equal(state.season, state.expected)
  assert.equal(state.heartVisible, state.expected !== 'christmas')
  assert.equal(state.starVisible, state.expected === 'christmas')
  assert.equal(state.appChildren, 0)
})
