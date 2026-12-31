import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

test(
  'catalog preview is lazy, coordinated, accessible, and usable on touch',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate, onEvent } = browser
    const browserErrors = []
    onEvent('Runtime.exceptionThrown', ({ exceptionDetails }) =>
      browserErrors.push(exceptionDetails.exception?.description || exceptionDetails.text),
    )
    onEvent('Runtime.consoleAPICalled', ({ type, args }) => {
      if (type === 'error') browserErrors.push(args.map(({ value }) => value).join(' '))
    })
    const mediaRequests = []
    const mediaContent = await readFile(
      new URL('../../../../tests/fixtures/catalog-preview.mp4', import.meta.url),
    )
    const mediaFixture = {
      name: 'catalog-preview-media-fixture',
      configureServer(server) {
        server.middlewares.use((request, response, next) => {
          const pathname = new URL(request.url || '/', 'http://localhost').pathname
          if (pathname === '/__preview__/cover.svg') {
            response.writeHead(200, {
              'Content-Type': 'image/svg+xml',
              'Cache-Control': 'no-store',
            })
            response.end(
              '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"><defs><linearGradient id="g"><stop stop-color="#361c43"/><stop offset="1" stop-color="#a547c1"/></linearGradient></defs><rect width="800" height="600" fill="url(#g)"/><circle cx="400" cy="300" r="150" fill="#f2d583" opacity=".92"/><path d="M280 300h240v160H280z" fill="#872b75"/><path d="M280 300l120-95 120 95-120 75z" fill="#d584c6"/><path d="M400 205v170" stroke="#ffe6a5" stroke-width="18"/></svg>',
            )
            return
          }
          if (!pathname.startsWith('/__preview__/') || !pathname.endsWith('.mp4')) {
            next()
            return
          }

          const requestRecord = { pathname, range: request.headers.range || null, status: null }
          mediaRequests.push(requestRecord)
          if (pathname.endsWith('/broken.mp4')) {
            requestRecord.status = 404
            response.writeHead(404, { 'Content-Type': 'video/mp4', 'Cache-Control': 'no-store' })
            response.end()
            return
          }

          const requestedRange = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
          const start = requestedRange ? Number(requestedRange[1]) : 0
          const end = requestedRange?.[2]
            ? Math.min(Number(requestedRange[2]), mediaContent.length - 1)
            : mediaContent.length - 1
          if (start >= mediaContent.length || start > end) {
            response.writeHead(416, { 'Content-Range': `bytes */${mediaContent.length}` })
            response.end()
            return
          }
          const body = mediaContent.subarray(start, end + 1)
          requestRecord.status = requestedRange ? 206 : 200
          response.writeHead(requestRecord.status, {
            'Content-Type': 'video/mp4',
            'Accept-Ranges': 'bytes',
            'Cache-Control': 'no-store',
            'Content-Length': body.length,
            ...(requestedRange
              ? { 'Content-Range': `bytes ${start}-${end}/${mediaContent.length}` }
              : {}),
          })
          response.end(body)
        })
      },
    }
    const vite = await createBrowserViteServer(context, {
      mode: 'catalog-preview',
      define: { 'import.meta.env.VITE_APP_SEASON': JSON.stringify('default') },
      logLevel: 'error',
      plugins: [mediaFixture],
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Network.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const originalFetch = window.fetch.bind(window);
      window.catalogPreviewErrors = [];
      window.catalogPreviewResourceRequests = [];
      window.catalogPreviewPlayCalls = 0;
      window.catalogPreviewPauseCalls = 0;
      addEventListener('error', event => window.catalogPreviewErrors.push(event.message));
      addEventListener('unhandledrejection', event => window.catalogPreviewErrors.push(String(event.reason)));
      new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (entry.name.toLowerCase().includes('.mp4')) window.catalogPreviewResourceRequests.push(entry.name);
        }
      }).observe({ type: 'resource', buffered: true });
      const nativePlay = HTMLMediaElement.prototype.play;
      const nativePause = HTMLMediaElement.prototype.pause;
      HTMLMediaElement.prototype.play = function () {
        window.catalogPreviewPlayCalls++;
        return nativePlay.call(this);
      };
      HTMLMediaElement.prototype.pause = function () {
        window.catalogPreviewPauseCalls++;
        return nativePause.call(this);
      };
      const gift = (id, name, video) => ({
        id, slug: 'preview-' + id, name, description: 'Un detalle para compartir.',
        cover: { url: '/__preview__/cover.svg' }, thumbnail: null,
        preview_video_url: video ? '/__preview__/' + video + '.mp4' : null,
        category: { id: 1, slug: 'details', name: 'Detalles' },
        tags: [], is_premium: false, prices: [],
      });
      window.fetch = (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        if (url.pathname === '/api/v1/public/templates') {
          return Promise.resolve(Response.json({
            data: [
              gift(1, 'Una sorpresa especial', 'preview-one'),
              gift(2, 'Un detalle para compartir', 'preview-two'),
              gift(3, 'Recuerdo luminoso', 'broken'),
              gift(4, 'Sin video', null),
            ],
            meta: { current_page: 1, last_page: 1, total: 4, from: 1, to: 4 },
          }));
        }
        if (url.pathname.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({ data: url.pathname.endsWith('/me') ? null : [] }));
        return originalFetch(request, ...options);
      };
    `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/catalog?view=all' })
    await waitFor(
      () => evaluate("document.querySelectorAll('.template-card').length === 4"),
      'catalog preview fixtures',
    )
    await waitFor(() => evaluate("!document.querySelector('#app-boot')"), 'application boot')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card img'))"),
      'cover image',
    )

    const outputDirectory = join(process.cwd(), 'review-artifacts', 'template-preview-video')
    await mkdir(outputDirectory, { recursive: true })
    const capture = async (filename) => {
      await evaluate(`(async () => {
        document.querySelector('.template-grid').scrollIntoView({ block: 'start', behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        const headerHeight = document.querySelector('.public-header')?.getBoundingClientRect().height || 0;
        window.scrollBy({ top: -headerHeight - 10, behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      })()`)
      await evaluate('document.fonts.ready')
      const screenshot = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      })
      await writeFile(join(outputDirectory, filename), Buffer.from(screenshot.data, 'base64'))
    }
    await evaluate("document.documentElement.dataset.theme = 'light'")
    await capture('catalog-preview-desktop-light.png')
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await capture('catalog-preview-desktop-dark.png')
    await evaluate("document.documentElement.dataset.theme = 'light'")

    await send('Emulation.setDeviceMetricsOverride', {
      width: 800,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    assert.equal(
      await evaluate(`(() => {
        const { width, height } = document.querySelector('.public-template-artwork').getBoundingClientRect();
        return Math.abs(width / height - 4 / 3) < 0.01;
      })()`),
      true,
    )
    await capture('catalog-preview-tablet.png')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })

    assert.deepEqual(mediaRequests, [], 'the initial catalog must not request MP4 files')
    assert.deepEqual(await evaluate('window.catalogPreviewResourceRequests'), [])
    const initialCatalogMp4RequestCount = mediaRequests.length
    const initialCatalogResourceRequestCount = await evaluate(
      'window.catalogPreviewResourceRequests.length',
    )
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('.public-template-artwork video')].every(video => !video.hasAttribute('src'))",
      ),
      true,
    )

    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })

    const moveTo = async (selector) => {
      const point = await evaluate(`(() => {
      const element = document.querySelector(${JSON.stringify(selector)});
      const box = element.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    }
    await moveTo('.template-card:first-child .public-template-artwork')
    await delay(120)
    await moveTo('.public-header')
    await delay(260)
    assert.deepEqual(mediaRequests, [], 'leaving before the delay cancels hover loading')

    await moveTo('.template-card:first-child .public-template-artwork')
    await waitFor(
      () => mediaRequests.some(({ pathname }) => pathname === '/__preview__/preview-one.mp4'),
      'first MP4 request after hover',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:first-child .public-template-artwork-preview-toggle')?.getAttribute('aria-pressed') === 'true'",
        ),
      'hover preview starts',
    )
    assert.equal(
      mediaRequests.some(({ range }) => range !== null),
      true,
    )
    await waitFor(
      () => evaluate('window.catalogPreviewResourceRequests.length > 0'),
      'MP4 appears in the browser resource network entries',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.template-card:first-child video').getAttribute('src')",
      ),
      '/__preview__/preview-one.mp4',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:first-child video').classList.contains('is-visible')",
        ),
      'video shows its first decoded frame',
    )
    await waitFor(
      () =>
        evaluate(
          "Number(getComputedStyle(document.querySelector('.template-card:first-child video')).opacity) > 0.99",
        ),
      'video opacity transition completes',
    )
    const desktopHoverRequests = mediaRequests
      .filter(({ pathname }) => pathname === '/__preview__/preview-one.mp4')
      .map(({ range, status }) => ({ range, status }))
    await capture('catalog-preview-playing-desktop.png')

    await moveTo('.template-card:nth-child(2) .public-template-artwork')
    await waitFor(
      () => mediaRequests.some(({ pathname }) => pathname === '/__preview__/preview-two.mp4'),
      'second MP4 request after hover',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:nth-child(2) .public-template-artwork-preview-toggle')?.getAttribute('aria-pressed') === 'true'",
        ),
      'second preview starts',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.template-card:first-child .public-template-artwork-preview-toggle').getAttribute('aria-pressed')",
      ),
      'false',
    )
    assert.equal(await evaluate('window.catalogPreviewPlayCalls'), 2)

    await evaluate(
      "document.querySelector('.template-card:nth-child(3) .public-template-artwork-preview-toggle').focus()",
    )
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'char',
      key: 'Enter',
      code: 'Enter',
      text: '\r',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    })
    await waitFor(
      () => mediaRequests.some(({ pathname }) => pathname === '/__preview__/broken.mp4'),
      'keyboard starts a preview',
    )
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.template-card:nth-child(3) .public-template-artwork-preview-toggle')",
        ),
      'failed media falls back to its cover',
    )
    assert.equal(
      await evaluate(
        "Boolean(document.querySelector('.template-card:nth-child(3) .public-template-artwork img'))",
      ),
      true,
    )

    assert.equal(
      await evaluate(`(() => {
        const button = document.querySelector('.template-card:nth-child(2) .public-template-artwork-preview-toggle');
        button.focus();
        return document.activeElement === button;
      })()`),
      true,
    )
    const pressSpace = async () => {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: ' ',
        code: 'Space',
        text: ' ',
        unmodifiedText: ' ',
        windowsVirtualKeyCode: 32,
        nativeVirtualKeyCode: 32,
      })
      await send('Input.dispatchKeyEvent', {
        type: 'char',
        key: ' ',
        code: 'Space',
        text: ' ',
        unmodifiedText: ' ',
        windowsVirtualKeyCode: 32,
        nativeVirtualKeyCode: 32,
      })
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key: ' ',
        code: 'Space',
        windowsVirtualKeyCode: 32,
        nativeVirtualKeyCode: 32,
      })
    }
    await pressSpace()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:nth-child(2) .public-template-artwork-preview-toggle').getAttribute('aria-pressed') === 'true'",
        ),
      'Space starts the preview from the keyboard',
    )
    await pressSpace()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:nth-child(2) .public-template-artwork-preview-toggle').getAttribute('aria-pressed') === 'false'",
        ),
      'Space stops the preview from the keyboard',
    )

    const requestCountBeforeReducedMotionHover = mediaRequests.length
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await moveTo('.template-card:first-child .public-template-artwork')
    await delay(340)
    assert.equal(mediaRequests.length, requestCountBeforeReducedMotionHover)
    assert.equal(
      await evaluate(
        "document.querySelector('.template-card:first-child .public-template-artwork-preview-toggle').getAttribute('aria-pressed')",
      ),
      'false',
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    const mediaRequestCountBeforeTouchNavigation = mediaRequests.length
    await send('Page.reload', { ignoreCache: true })
    await waitFor(
      () => evaluate("document.querySelectorAll('.template-card').length === 4"),
      'mobile catalog after reload',
    )
    await waitFor(() => evaluate("!document.querySelector('#app-boot')"), 'mobile application boot')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card img'))"),
      'mobile cover image',
    )
    assert.equal(
      mediaRequests.length,
      mediaRequestCountBeforeTouchNavigation,
      'reloading the mobile catalog must not request MP4 files',
    )
    const mediaRequestCountBeforeTouch = mediaRequests.length
    await delay(100)
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    await evaluate('document.activeElement?.blur()')
    await moveTo('.public-header')
    await evaluate("document.documentElement.dataset.theme = 'light'")
    await capture('catalog-preview-mobile-light.png')
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await capture('catalog-preview-mobile-dark.png')
    await evaluate("document.documentElement.dataset.theme = 'light'")

    const touchPoint = await evaluate(`(() => {
    const button = document.querySelector('.template-card:first-child .public-template-artwork-preview-toggle');
    button.scrollIntoView({ block: 'center', behavior: 'instant' });
    const box = button.getBoundingClientRect();
    return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  })()`)
    const firstPreviewRequestCountBeforeTouch = mediaRequests.filter(
      ({ pathname }) => pathname === '/__preview__/preview-one.mp4',
    ).length
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint] })
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:first-child .public-template-artwork-preview-toggle')?.getAttribute('aria-pressed') === 'true'",
        ),
      'touch starts an inline preview',
    )
    await waitFor(
      () =>
        mediaRequests.filter(({ pathname }) => pathname === '/__preview__/preview-one.mp4').length >
        firstPreviewRequestCountBeforeTouch,
      'touch loads a video on demand',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-card:first-child video').classList.contains('is-visible')",
        ),
      'touch video shows its first frame',
    )
    const touchPreviewRequests = mediaRequests
      .filter(({ pathname }) => pathname === '/__preview__/preview-one.mp4')
      .slice(firstPreviewRequestCountBeforeTouch)
      .map(({ range, status }) => ({ range, status }))
    await capture('catalog-preview-playing-mobile.png')
    assert.equal(await evaluate('document.fullscreenElement'), null)
    assert.equal(
      await evaluate(
        "document.querySelector('.template-card:first-child video').hasAttribute('playsinline')",
      ),
      true,
    )

    await evaluate(`document.querySelectorAll('.public-template-artwork video').forEach(video => {
    video.pause(); video.removeAttribute('src'); video.load();
  })`)
    assert.deepEqual(await evaluate('window.catalogPreviewErrors'), [])
    assert.deepEqual(browserErrors, [])
    await writeFile(
      join(outputDirectory, 'catalog-preview-network.json'),
      JSON.stringify(
        {
          browser: 'Chromium',
          checks: {
            initialCatalog: {
              mp4RequestCount: initialCatalogMp4RequestCount,
              resourceTimingCount: initialCatalogResourceRequestCount,
            },
            desktopHover: { requests: desktopHoverRequests },
            mobileCatalogReloadBeforeTouch: {
              requestCount: mediaRequestCountBeforeTouch - mediaRequestCountBeforeTouchNavigation,
            },
            touch: { requests: touchPreviewRequests },
            brokenPreview: {
              status: mediaRequests.find(({ pathname }) => pathname === '/__preview__/broken.mp4')
                ?.status,
              coverRestored: true,
            },
          },
        },
        null,
        2,
      ),
    )

    await send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const beforeHome = mediaRequests.length
    await send('Page.navigate', { url: origin + '/' })
    await waitFor(
      () => evaluate("document.querySelectorAll('.gift-cover-card').length === 4"),
      'home collection',
    )
    await waitFor(() => evaluate("!document.querySelector('#app-boot')"), 'home application boot')
    await evaluate(
      `document.querySelector('#collection').scrollIntoView({block:'center', behavior:'instant'})`,
    )
    await delay(350)
    assert.equal(mediaRequests.length, beforeHome)
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.gift-cover-card .public-template-artwork-preview-toggle').length",
      ),
      0,
    )
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })
    const homePlaying = () =>
      evaluate(
        `Array.from(document.querySelectorAll('.gift-cover-card video')).filter(video => !video.paused && video.classList.contains('is-visible')).map(video => Number(video.closest('li').dataset.coverIndex))`,
      )
    const moveToHome = async (index) => {
      let previous
      let stableSamples = 0
      const point = await waitFor(async () => {
        const current = await evaluate(`(() => {
          const card = document.querySelector('[data-cover-index="${index}"]');
          const box = card.querySelector('.public-template-artwork').getBoundingClientRect();
          const y = box.top + box.height / 2;
          for (let x = box.right - 8; x > box.left; x -= 8) {
            if (document.elementFromPoint(x, y)?.closest('.gift-cover-card') === card) return { x, y };
          }
          return null;
        })()`)
        const stable =
          current &&
          previous &&
          Math.abs(current.x - previous.x) < 0.1 &&
          Math.abs(current.y - previous.y) < 0.1
        stableSamples = stable ? stableSamples + 1 : 0
        previous = current
        return stableSamples >= 2 ? current : false
      }, `stable exposed hover area for home card ${index}`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    }
    await moveToHome(0)
    await waitFor(async () => (await homePlaying()).join() === '0', 'home hover plays first video')
    assert.equal(
      await evaluate(
        "document.querySelector('.gift-cover-card video.is-visible').muted && !document.querySelector('.gift-cover-card video.is-visible').controls",
      ),
      true,
    )
    await moveToHome(1)
    await waitFor(async () => (await homePlaying()).join() === '1', 'only hovered neighbor plays')
    assert.equal(
      await evaluate('document.querySelector(\'[data-cover-index="0"] video\').paused'),
      true,
    )
    await moveTo('.public-header')
    await waitFor(async () => (await homePlaying()).length === 0, 'home video stops on leave')
    assert.equal(
      await evaluate(
        "Array.from(document.querySelectorAll('.gift-cover-card video')).every(video => video.paused && !video.classList.contains('is-visible'))",
      ),
      true,
    )
    const captureHome = async (filename) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(outputDirectory, filename), Buffer.from(data, 'base64'))
    }
    await captureHome('home-collection-cover-desktop.png')
    await moveToHome(0)
    await waitFor(async () => (await homePlaying()).join() === '0', 'home hover resumes')
    await captureHome('home-collection-hover-desktop.png')

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    await send('Page.navigate', { url: origin + '/?mobile-preview=1' })
    await waitFor(
      () => evaluate("document.querySelectorAll('.gift-cover-card').length === 4"),
      'mobile home collection',
    )
    await evaluate(
      `document.querySelector('#collection').scrollIntoView({block:'center', behavior:'instant'})`,
    )
    await delay(350)
    const beforeMobileHover = mediaRequests.length
    await moveToHome(0)
    await delay(400)
    assert.equal(mediaRequests.length, beforeMobileHover)
    assert.deepEqual(await homePlaying(), [])
    assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true)
    await captureHome('home-collection-cover-mobile.png')
  },
)
