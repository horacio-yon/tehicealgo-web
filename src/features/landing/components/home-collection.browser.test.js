import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

test(
  'Home coverflow displays, rotates, and opens real template routes',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const season = process.env.COVERFLOW_TEST_SEASON || 'default'
    const vite = await createBrowserViteServer(context, {
      mode: 'coverflow-test',
      define: { 'import.meta.env.VITE_APP_SEASON': JSON.stringify(season) },
      logLevel: 'error',
      server: {
        host: '127.0.0.1',
        port: 0,
        watch: null,
        hmr: false,
        proxy: { '/api': 'http://127.0.0.1:8000' },
      },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window);
      const params = new URLSearchParams(location.search);
      const count = Number(params.get('count') ?? 5);
      const gift = index => ({
        id: index + 1, slug: 'gift-' + (index + 1), name: 'Detalle ' + (index + 1),
        description: 'Una sorpresa especial para celebrar un gran momento.',
        is_premium: true, tags: [], prices: [{ id: 1, currency: 'PEN', amount_minor: 1000, rights: {} }],
      });
      window.coverflowRequests = [];
      window.coverflowErrors = [];
      addEventListener('error', event => window.coverflowErrors.push(event.message));
      addEventListener('unhandledrejection', event => window.coverflowErrors.push(String(event.reason)));
      window.fetch = (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        if (url.pathname === '/api/v1/public/templates') {
          window.coverflowRequests.push(url.searchParams.get('per_page'));
          if (params.has('live')) return nativeFetch(request, ...options);
          if (params.has('error')) return Promise.resolve(Response.json({ message: 'Fixture unavailable' }, { status: 503 }));
          return new Promise(resolve => setTimeout(() => resolve(Response.json({
            data: Array.from({ length: count }, (_, index) => gift(index)),
            meta: { total: count, current_page: 1, last_page: 1 },
          })), 160));
        }
        if (url.pathname.startsWith('/api/v1/public/templates/gift-'))
          return Promise.resolve(Response.json({ data: gift(Number(url.pathname.split('-').at(-1)) - 1) }));
        if (url.pathname.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({ data: url.pathname.endsWith('/me') ? null : [] }));
        return nativeFetch(request, ...options);
      };
    `,
    })

    async function viewport(width) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 950,
        deviceScaleFactor: 1,
        mobile: false,
      })
    }

    const reduced = (value) =>
      send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value }] })
    const ready = () => evaluate("Boolean(document.querySelector('.gift-product[href]'))")
    const index = () =>
      evaluate("Number(document.querySelector('.gift-cover-card.is-current').dataset.coverIndex)")
    const at = (expected) =>
      waitFor(async () => (await index()) === expected, `active gift ${expected + 1}`)
    const press = (selector) =>
      evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
    const go = (query = '') => send('Page.navigate', { url: origin + '/' + query })
    const centers = () =>
      evaluate(`(() => {
    const stage = document.querySelector('.gift-cover-stage').getBoundingClientRect();
    const cards = [...document.querySelectorAll('.gift-cover-card')];
    const visible = cards.filter(card => Number(getComputedStyle(card).opacity) > 0.12);
    const center = document.querySelector('.gift-cover-card.is-current').getBoundingClientRect();
    return {
      visible: visible.length,
      centered: Math.abs((stage.left + stage.right) - (center.left + center.right)) < 3,
      fullyVisible: center.left >= stage.left && center.right <= stage.right,
      clippedNeighbors: visible.filter(card => {
        const bounds = card.getBoundingClientRect();
        return bounds.left < stage.left || bounds.right > stage.right;
      }).length,
      overflow: document.documentElement.scrollWidth > innerWidth,
    };
  })()`)

    const screenshots = process.env.COVERFLOW_SCREENSHOT_DIR
    await viewport(1440)
    await reduced('reduce')
    await go(screenshots ? '?live' : '')
    await waitFor(ready, 'featured gifts')
    if (screenshots) await mkdir(screenshots, { recursive: true })
    for (const [width, visible] of [
      [1920, 5],
      [1440, 5],
      [1024, 3],
      [768, 3],
      [390, 3],
    ]) {
      await viewport(width)
      for (const theme of ['light', 'dark']) {
        await evaluate(`(async () => {
        document.documentElement.dataset.theme = '${theme}';
        document.querySelector('#collection').scrollIntoView({ block: 'center', behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      })()`)
        const geometry = await centers()
        assert.equal(geometry.visible, visible, `visible cards at ${width}`)
        assert.equal(geometry.centered, true)
        assert.equal(geometry.fullyVisible, true)
        assert.equal(geometry.overflow, false)
        if (width === 390) assert.equal(geometry.clippedNeighbors, 2)
        if (screenshots) {
          await waitFor(
            () =>
              evaluate(`[...document.querySelectorAll('.gift-cover-card')]
                .filter(card => getComputedStyle(card).visibility === 'visible')
                .every(card => card.querySelector('img')?.naturalWidth > 0)`),
            'visible local catalog covers',
          )
          await evaluate(`(async () => {
            await Promise.all([...document.querySelectorAll('.gift-cover-card img')]
              .filter(img => img.naturalWidth > 0)
              .map(img => img.decode()));
            await new Promise(requestAnimationFrame);
            await new Promise(requestAnimationFrame);
          })()`)
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          })
          await writeFile(
            join(screenshots, `${season}-${width}-${theme}.png`),
            Buffer.from(data, 'base64'),
          )
        }
      }
    }

    await go()
    await waitFor(ready, 'fixture cards')
    assert.deepEqual(await evaluate('window.coverflowRequests'), ['5'])
    assert.equal(await evaluate("document.querySelectorAll('.gift-cover-card').length"), 5)
    assert.equal(await evaluate("document.querySelectorAll('.gift-product[href]').length"), 1)
    await press('.gift-cover-arrow:first-child')
    assert.equal(await index(), 4, 'reduced motion snaps immediately and wraps')
    await evaluate("document.querySelector('.gift-coverflow').focus()")
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'ArrowRight',
      code: 'ArrowRight',
      windowsVirtualKeyCode: 39,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'ArrowRight',
      code: 'ArrowRight',
      windowsVirtualKeyCode: 39,
    })
    assert.equal(await index(), 0)
    await reduced('no-preference')
    await evaluate(`(() => {
    const next = document.querySelector('.gift-cover-arrow:last-child');
    const prev = document.querySelector('.gift-cover-arrow:first-child');
    next.click(); next.click(); prev.click();
  })()`)
    await at(1)
    await press('[data-cover-index="2"]')
    await at(2)
    await press('.gift-cover-dot:first-child')
    await at(0)

    const point = await evaluate(`(() => {
    const stage = document.querySelector('.gift-cover-stage');
    stage.scrollIntoView({block: 'center', behavior: 'instant'});
    const box = stage.getBoundingClientRect();
    return { x: Math.round(box.left + box.width / 2), y: Math.round(box.top + 92) };
  })()`)
    const mouse = (type, x, buttons) =>
      send('Input.dispatchMouseEvent', {
        type,
        x,
        y: point.y,
        button: type === 'mouseMoved' ? 'none' : 'left',
        buttons,
        clickCount: 1,
      })
    const initial = await evaluate("document.querySelector('.is-current').style.transform")
    await mouse('mousePressed', point.x, 1)
    await mouse('mouseMoved', point.x - 135, 1)
    assert.notEqual(
      await evaluate("document.querySelector('.is-current').style.transform"),
      initial,
    )
    await delay(110)
    await mouse('mouseReleased', point.x - 135, 0)
    await at(1)
    assert.equal(await evaluate('location.pathname'), '/')

    const touch = (type, x) =>
      send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: point.y }],
      })
    await touch('touchStart', point.x)
    await touch('touchMove', point.x + 55)
    await touch('touchMove', point.x + 150)
    await delay(110)
    await touch('touchEnd')
    await at(0)
    assert.deepEqual(await evaluate('window.coverflowErrors'), [])
    await evaluate("document.querySelector('.gift-coverflow').focus()")
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    })
    assert.equal(await evaluate("document.activeElement.matches('.gift-product')"), true)
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && new URLSearchParams(location.search).get('template') === 'gift-1'",
        ),
      'product route',
    )

    await reduced('reduce')
    await go('?error')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#collection [role=alert]'))"),
      'collection error',
    )
    await viewport(1440)
    for (const count of [0, 1, 2, 3, 4, 5]) {
      await go(`?count=${count}`)
      await waitFor(
        () =>
          evaluate(
            `document.querySelectorAll('.gift-cover-card').length === ${count} && !document.querySelector('#collection [role=status]') && new URLSearchParams(location.search).get('count') === '${count}'`,
          ),
        `${count} gifts loaded`,
      )
      assert.equal(
        await evaluate("Boolean(document.querySelector('.gift-cover-controls'))"),
        count > 1,
      )
      if (count > 1) {
        await press('.gift-cover-arrow:first-child')
        assert.equal(await index(), count - 1)
      }
      if (count > 0) {
        const geometry = await centers()
        assert.equal(geometry.visible, count < 5 ? Math.min(count, 3) : 5)
      }
      assert.deepEqual(await evaluate('window.coverflowErrors'), [])
    }
  },
)
