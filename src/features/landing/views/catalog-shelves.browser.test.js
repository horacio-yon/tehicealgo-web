import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

test(
  'public catalog discovers real categories and opens filtered results',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const season = process.env.CATALOG_TEST_SEASON || 'default'
    const vite = await createBrowserViteServer(context, {
      mode: 'catalog-shelves',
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
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window);
      const live = new URLSearchParams(location.search).has('live');
      const categories = [
        { id: 1, slug: 'landing-pages', name: 'Landing pages' },
        { id: 2, slug: 'portfolios', name: 'Portfolios' },
        { id: 3, slug: 'business', name: 'Business' },
        { id: 4, slug: 'new-category', name: 'New real category' },
        { id: 5, slug: 'special-events', name: 'Special events' },
      ];
      const gift = (category, index) => ({
        id: category.id * 100 + index, name: category.name + ' ' + (index + 1),
        slug: category.slug + '-gift-' + index, description: 'Una sorpresa para compartir.',
        category, tags: [{ slug: 'responsive', name: 'Responsive' }], is_premium: true,
        prices: [{ id: index + 1, currency: 'PEN', amount_minor: 1000, rights: {} }],
      });
      window.catalogShelfRequests = [];
      window.catalogShelfErrors = [];
      window.catalogFetchCount = 0;
      addEventListener('error', event => window.catalogShelfErrors.push(event.message));
      addEventListener('unhandledrejection', event => window.catalogShelfErrors.push(String(event.reason)));
      window.fetch = (request, ...options) => {
        window.catalogFetchCount++;
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        if (live && !url.pathname.endsWith('/me')) return nativeFetch(request, ...options);
        if (url.pathname === '/api/v1/public/categories') {
          const page = Number(url.searchParams.get('page'));
          return Promise.resolve(Response.json({ data: page === 1 ? categories.slice(0, 3) : categories.slice(3), meta: { last_page: 2 } }));
        }
        if (url.pathname === '/api/v1/public/templates') {
          const slug = url.searchParams.get('category');
          const size = Number(url.searchParams.get('per_page'));
          window.catalogShelfRequests.push({ slug, size });
          const category = categories.find(item => item.slug === slug) || categories[0];
          const total = [8, 2, 1, 4, 3][category.id - 1];
          return Promise.resolve(Response.json({
            data: Array.from({ length: Math.min(total, size) }, (_, index) => gift(category, index)),
            meta: { total, last_page: Math.ceil(total / size), current_page: 1 },
          }));
        }
        if (url.pathname.startsWith('/api/v1/public/templates/')) {
          const [slug, index] = url.pathname.split('/').at(-1).split('-gift-');
          return Promise.resolve(Response.json({ data: gift(categories.find(item => item.slug === slug), Number(index)) }));
        }
        if (url.pathname.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({ data: url.pathname.endsWith('/me') ? null : [] }));
        return nativeFetch(request, ...options);
      };
    `,
    })
    const viewport = (width) =>
      send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1020,
        deviceScaleFactor: 1,
        mobile: false,
      })
    const assertRailControlsMatchOverflow = async (width) => {
      await viewport(width)
      await waitFor(
        () =>
          evaluate(`(() => [...document.querySelectorAll('.catalog-rail-viewport[data-catalog-rail^="gifts-"]')].every(viewport => {
            const controls = viewport.closest('.catalog-rail').querySelector('.catalog-rail-buttons');
            const overflows = viewport.scrollWidth - viewport.clientWidth > 2;
            return Boolean(controls) === overflows;
          }))()`),
        `carousel controls follow measured overflow at ${width}px`,
      )
      const states =
        await evaluate(`([...document.querySelectorAll('.catalog-rail-viewport[data-catalog-rail^="gifts-"]')].map(viewport => ({
        count: viewport.querySelectorAll('.catalog-product').length,
        overflows: viewport.scrollWidth - viewport.clientWidth > 2,
        controls: Boolean(viewport.closest('.catalog-rail').querySelector('.catalog-rail-buttons')),
      })))`)
      assert.ok(states.every(({ overflows, controls }) => overflows === controls))
      return states
    }
    const loaded = () => evaluate("Boolean(document.querySelector('.catalog-product--shelf'))")
    const screenshots = process.env.CATALOG_EDITORIAL_SCREENSHOT_DIR
    if (screenshots) {
      await mkdir(screenshots, { recursive: true })
      await viewport(1440)
      await send('Page.navigate', { url: origin + '/catalog?live=1' })
      await waitFor(loaded, 'local catalog shelves')
      for (const width of [1440, 900, 390]) {
        await viewport(width)
        for (const theme of ['light', 'dark']) {
          await evaluate(`(async () => {
          document.documentElement.dataset.theme = '${theme}';
          window.scrollTo({ top: 0, behavior: 'instant' });
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
        })()`)
          const cover = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          })
          await writeFile(
            join(screenshots, `${season}-${theme}-${width}-cover.png`),
            Buffer.from(cover.data, 'base64'),
          )
          await evaluate(`(async () => {
          document.querySelector('.catalog-shelves').scrollIntoView({ block: 'start', behavior: 'instant' });
          await Promise.all([...document.querySelectorAll('.catalog-product img')].map(img => img.decode().catch(() => {})));
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
        })()`)
          assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
          const rows = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: false,
          })
          await writeFile(
            join(screenshots, `${season}-${theme}-${width}-shelves.png`),
            Buffer.from(rows.data, 'base64'),
          )
        }
      }
    }

    await viewport(390)
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })
    await send('Page.navigate', { url: origin + '/catalog' })
    await waitFor(
      () => evaluate("document.querySelectorAll('.catalog-shelves .catalog-rail').length === 5"),
      'five fixture categories',
    )
    await waitFor(
      () =>
        evaluate(
          "Number(getComputedStyle(document.querySelector('[data-catalog-object]')).opacity) < 1",
        ),
      'GSAP cover entrance',
    )
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await waitFor(
      () =>
        evaluate(
          "getComputedStyle(document.querySelector('[data-catalog-object]')).opacity === '1'",
        ),
      'cover animation cleanup when motion is reduced',
    )
    assert.equal(await evaluate("document.querySelectorAll('[data-category-slug]').length"), 6)
    assert.equal(await evaluate("document.querySelector('.catalog-pagination')"), null)
    assert.match(
      await evaluate("document.querySelector('[data-category-slug=new-category]').textContent"),
      /New real category/,
    )
    await evaluate(`[...document.querySelectorAll('.public-languages button')]
      .find(button => button.textContent.trim() === 'EN').click()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-taxonomy h2').textContent === 'Explore by category'",
        ),
      'English catalog controls',
    )
    assert.deepEqual(
      await evaluate('window.catalogShelfRequests.sort((a, b) => a.slug.localeCompare(b.slug))'),
      ['business', 'landing-pages', 'new-category', 'portfolios', 'special-events'].map((slug) => ({
        slug,
        size: 8,
      })),
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('[data-catalog-rail=gifts-business] .catalog-product').length",
      ),
      1,
    )
    const landing = '[data-catalog-rail=gifts-landing-pages]'
    const shelf = '.catalog-rail:has([data-catalog-rail=gifts-landing-pages])'
    await evaluate(
      `document.querySelector("${shelf} .catalog-rail-buttons button:last-child").click()`,
    )
    await waitFor(
      () => evaluate(`document.querySelector("${landing}").scrollLeft > 50`),
      'independent row scrolling',
    )
    const left = await evaluate(`document.querySelector("${landing}").scrollLeft`)
    const requestCount = await evaluate('window.catalogFetchCount')
    for (const selector of ['button:first-child', 'button:last-child']) {
      const button = `${shelf} .catalog-rail-buttons ${selector}`
      const position = await evaluate(`(() => {
        const button = document.querySelector("${button}");
        button.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = button.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position })
      assert.equal(
        await evaluate(`getComputedStyle(document.querySelector("${button}")).cursor`),
        'pointer',
      )
    }
    assert.equal(await evaluate('window.catalogFetchCount'), requestCount)
    assert.equal(await evaluate(`document.querySelector("${landing}").scrollLeft`), left)
    assert.equal(
      await evaluate(`getComputedStyle(document.querySelector("${landing}")).scrollbarWidth`),
      'none',
    )

    // A true mouse drag over a linked card must scroll the row without opening the detail.
    const point = await evaluate(`(() => {
      const row = document.querySelector("${landing}");
      const box = row.getBoundingClientRect();
      return { x: box.left + 255, y: box.top + 62 };
    })()`)
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...point,
      button: 'left',
      buttons: 1,
      clickCount: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: point.x - 180,
      y: point.y,
      buttons: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: point.x - 180,
      y: point.y,
      button: 'left',
      clickCount: 1,
    })
    await waitFor(
      () => evaluate(`document.querySelector("${landing}").scrollLeft > ${left} + 100`),
      'mouse drag and snap',
    )
    assert.equal(await evaluate("new URLSearchParams(location.search).has('template')"), false)

    // Native touch scrolling remains enabled for the same rail.
    const beforeSwipe = await evaluate(`document.querySelector("${landing}").scrollLeft`)
    await evaluate(
      `document.querySelector("${landing}").addEventListener('scrollend', () => window.swipeEnded = true, { once: true })`,
    )
    await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
    for (const movement of [50, 110, 180]) {
      await send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: point.x - movement, y: point.y }],
      })
    }
    await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await waitFor(
      () => evaluate(`document.querySelector("${landing}").scrollLeft > ${beforeSwipe} + 80`),
      'native swipe',
    )
    await waitFor(() => evaluate('window.swipeEnded === true'), 'native swipe settles')

    await viewport(1440)
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.catalog-rail:has([data-catalog-rail=gifts-new-category]) .catalog-rail-buttons')",
        ),
      'four cards fit on desktop',
    )
    assert.equal(
      await evaluate(
        "Boolean(document.querySelector('.catalog-rail:has([data-catalog-rail=gifts-portfolios]) .catalog-rail-buttons'))",
      ),
      false,
    )
    const desktopRailStates = await assertRailControlsMatchOverflow(1440)
    assert.deepEqual(
      desktopRailStates
        .map(({ count, controls }) => ({ count, controls }))
        .sort((left, right) => left.count - right.count),
      [
        { count: 1, controls: false },
        { count: 2, controls: false },
        { count: 3, controls: false },
        { count: 4, controls: false },
        { count: 8, controls: true },
      ],
    )
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }],
    })
    for (const [target, animated] of [
      ['[data-category-slug=landing-pages]', '[data-category-slug=landing-pages] svg'],
      [
        '[data-catalog-rail=gifts-business] .catalog-product',
        '[data-catalog-rail=gifts-business] .catalog-product',
      ],
    ]) {
      const position = await evaluate(`(() => {
        const tile = document.querySelector("${target}");
        tile.scrollIntoView({ block: 'center', behavior: 'instant' });
        const box = tile.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position })
      await waitFor(
        () =>
          evaluate(
            `new DOMMatrixReadOnly(getComputedStyle(document.querySelector("${animated}")).transform).m42 < -2`,
          ),
        'subtle hover elevation',
      )
    }
    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    const mobileRailStates = await assertRailControlsMatchOverflow(390)
    assert.deepEqual(
      mobileRailStates
        .map(({ count, controls }) => ({ count, controls }))
        .sort((left, right) => left.count - right.count),
      [
        { count: 1, controls: false },
        { count: 2, controls: true },
        { count: 3, controls: true },
        { count: 4, controls: true },
        { count: 8, controls: true },
      ],
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.catalog-rail:has([data-catalog-rail=gifts-portfolios]) .catalog-rail-buttons'))",
        ),
      'two cards overflow on mobile',
    )
    await send('Page.navigate', { url: origin + '/catalog' })
    await waitFor(
      () =>
        evaluate(
          `document.querySelector("${shelf} .catalog-rail-buttons button:first-child")?.disabled === true`,
        ),
      'left arrow disabled at start',
    )
    assert.equal(
      await evaluate(
        `getComputedStyle(document.querySelector("${shelf} .catalog-rail-buttons button:first-child")).cursor`,
      ),
      'default',
    )
    await evaluate(`(() => {
      const rail = document.querySelector("${landing}");
      rail.focus({ preventScroll: true });
      rail.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true }));
    })()`)
    await waitFor(
      () => evaluate(`document.querySelector("${landing}").scrollLeft > 50`),
      'keyboard advances the rail',
    )
    const restoredLeft = await evaluate(`document.querySelector("${landing}").scrollLeft`)
    await evaluate("document.querySelector('.public-header .public-currency-select').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.public-currency-overlay [role=option]').length === 2",
        ),
      'currency options',
    )
    await evaluate(
      "document.querySelector('.public-currency-overlay [role=option]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))",
    )
    const firstVisibleCard = await evaluate(`(() => {
      const row = document.querySelector("${landing}");
      const rowBox = row.getBoundingClientRect();
      const card = [...row.querySelectorAll('.catalog-product')].find(item => {
        const box = item.getBoundingClientRect();
        return box.left >= rowBox.left && box.right <= rowBox.right;
      });
      const link = card?.querySelector('[data-template-detail-trigger]');
      if (!card || !link) return null;
      const cardBox = card.getBoundingClientRect();
      const linkBox = link.getBoundingClientRect();
      return {
        slug: link.dataset.templateDetailTrigger,
        label: link.getAttribute('aria-label'),
        card: { left: cardBox.left, right: cardBox.right, top: cardBox.top, bottom: cardBox.bottom },
        link: { left: linkBox.left, right: linkBox.right, top: linkBox.top, bottom: linkBox.bottom },
      };
    })()`)
    assert.ok(firstVisibleCard, 'a complete product card is visible in the row')
    assert.match(firstVisibleCard.label || '', /Landing pages \d+, View detail/)
    for (const edge of ['left', 'right', 'top', 'bottom']) {
      assert.ok(
        Math.abs(firstVisibleCard.card[edge] - firstVisibleCard.link[edge]) <= 2,
        `the accessible card link covers its ${edge} edge`,
      )
    }

    for (const zone of [
      '.catalog-product-art',
      '.template-card-body > p',
      '.template-card-price',
    ]) {
      const position = await evaluate(`(() => {
        const link = [...document.querySelectorAll("${landing} [data-template-detail-trigger]")]
          .find(item => item.dataset.templateDetailTrigger === ${JSON.stringify(firstVisibleCard.slug)});
        const target = link.closest('.catalog-product').querySelector(${JSON.stringify(zone)});
        target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
        const box = target.getBoundingClientRect();
        return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      })()`)
      await send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        ...position,
      })
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...position,
        button: 'left',
        buttons: 1,
        clickCount: 1,
      })
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        ...position,
        button: 'left',
        clickCount: 1,
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#template-detail-heading'))"),
        `detail opens from ${zone}`,
      )
      await evaluate("document.querySelector('.close-detail').click()")
      await waitFor(
        () =>
          evaluate(
            `document.activeElement.dataset.templateDetailTrigger === ${JSON.stringify(firstVisibleCard.slug)}`,
          ),
        'shelf focus restored',
      )
      assert.ok(
        Math.abs(
          (await evaluate(`document.querySelector("${landing}").scrollLeft`)) - restoredLeft,
        ) < 3,
      )
    }
    const nextButton = `${shelf} .catalog-rail-buttons button:last-child`
    await evaluate(`(() => {
      const next = document.querySelector("${nextButton}");
      for (let press = 0; press < 8; press++) next.click();
    })()`)
    await waitFor(
      () => evaluate(`document.querySelector("${nextButton}").disabled`),
      'consecutive clicks stop at the end of the rail',
    )
    assert.equal(
      await evaluate(`getComputedStyle(document.querySelector("${nextButton}")).cursor`),
      'default',
    )
    await evaluate(`document.querySelector("${shelf} .catalog-all-link").click()`)
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.catalog-pagination'))"),
      'filtered results pagination',
    )
    assert.equal(
      await evaluate("new URLSearchParams(location.search).get('category')"),
      'landing-pages',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('[data-category-slug=landing-pages]').getAttribute('aria-pressed')",
      ),
      'true',
    )
    assert.deepEqual(await evaluate('window.catalogShelfRequests.at(-1)'), {
      slug: 'landing-pages',
      size: 6,
    })
    assert.deepEqual(await evaluate('window.catalogShelfErrors'), [])
  },
)
