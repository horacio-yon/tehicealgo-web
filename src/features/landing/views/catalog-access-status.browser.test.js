import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const templates = [
  {
    id: 1,
    slug: 'status-premium',
    name: 'A remarkably long premium gift title that must remain fully accessible',
    name_en: 'A remarkably long premium gift title that must remain fully accessible',
    description:
      'A very long catalog description **with emphasis** and *a soft phrase*, limited to two visible lines while retaining 2 * 3 plus **unfinished markup.',
    description_en:
      'A very long catalog description **with emphasis** and *a soft phrase*, limited to two visible lines while retaining 2 * 3 plus **unfinished markup.',
    catalog_access: 'premium',
    is_premium: false,
    prices: [],
    tags: [
      { slug: 'responsive', name: 'Responsive', name_en: 'Responsive' },
      { slug: 'minimal', name: 'Minimal', name_en: 'Minimal' },
      { slug: 'interactive', name: 'Interactiva', name_en: 'Interactive' },
      { slug: 'music', name: 'Con música', name_en: 'With music' },
    ],
  },
  {
    id: 2,
    slug: 'status-purchased',
    name: 'Purchased gift',
    name_en: 'Purchased gift',
    catalog_access: 'purchased',
    tags: [{ slug: 'interactive', name: 'Interactiva', name_en: 'Interactive' }],
    prices: [{ id: 2, currency: 'USD', amount_minor: 1500, rights: {} }],
  },
  {
    id: 3,
    slug: 'status-included',
    name: 'Included gift',
    name_en: 'Included gift',
    catalog_access: 'included',
    tags: [],
  },
  {
    id: 4,
    slug: 'status-administrative',
    name: 'Administrative gift',
    name_en: 'Administrative gift',
    catalog_access: 'administrative_grant',
  },
].map((template) => ({
  ...template,
  description: template.description || `${template.name} description`,
  description_en: template.description_en || `${template.name_en} description`,
  is_premium: template.is_premium ?? true,
  prices: template.prices || [{ id: template.id, currency: 'PEN', amount_minor: 1000, rights: {} }],
  category: null,
  tags: template.tags || [],
  thumbnail: { status: 'missing', url: null },
  cover: { url: '/gift-detail/gift-box-includes.webp' },
}))

test(
  'catalog cards keep access states, compact layout, localization and responsive columns',
  { timeout: 45_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.commercial-currency', 'PEN');
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/api/v1/account/me') return reply({ data: { id: 73, name: 'Catalog buyer' } });
          if (path === '/api/v1/public/plans/availability') return reply({ available: false });
          if (path === '/api/v1/public/categories') return reply({ data: [], meta: { current_page: 1, last_page: 1 } });
          if (path === '/api/v1/public/tags') return reply({ data: [] });
          if (path === '/api/v1/public/templates') return reply({ data: ${JSON.stringify(templates)}, meta: { current_page: 1, last_page: 1, total: 4 } });
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', { url: origin + '/catalog?view=all&per_page=12' })

    await waitFor(
      () => evaluate("document.querySelectorAll('.catalog-product').length === 4"),
      'all four catalog cards',
    )
    await waitFor(
      () => evaluate("!document.querySelector('#app-boot')"),
      'application boot overlay',
    )

    const spanishStates =
      await evaluate(`(() => [...document.querySelectorAll('.catalog-product')].map((card) => ({
      state: card.dataset.catalogAccess,
      badge: card.querySelector('.catalog-product-badge')?.innerText.trim(),
      icon: card.querySelector('.catalog-product-badge i')?.className,
      description: card.querySelector('.catalog-product-access-strip > span:last-child')?.innerText.trim(),
    })))()`)
    assert.deepEqual(
      spanishStates.map(({ state }) => state),
      ['premium', 'purchased', 'included', 'administrative_grant'],
    )
    assert.deepEqual(
      spanishStates.map(({ badge }) => badge),
      ['Premium', 'Comprado', 'Incluido', 'Acceso administrativo'],
    )
    assert.deepEqual(
      spanishStates.map(({ description }) => description),
      [
        undefined,
        'Plantilla adquirida por el usuario.',
        'Plantilla incluida en su suscripción.',
        'Acceso otorgado por un administrador durante un tiempo limitado.',
      ],
    )
    assert.match(spanishStates[1].icon, /pi-check/)
    assert.match(spanishStates[2].icon, /pi-crown/)
    assert.match(spanishStates[3].icon, /pi-gift/)
    assert.equal(
      await evaluate("document.querySelectorAll('.catalog-product-included-strip').length"),
      0,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .template-card-price')?.textContent.trim()",
      ),
      'Gratis',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-badge')?.textContent.trim()",
      ),
      'Premium',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-tags')?.children.length",
      ),
      2,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-tags span:nth-child(2) i')?.classList.contains('pi-minus')",
      ),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=purchased] .catalog-product-tags i')?.classList.contains('pi-play-circle')",
      ),
      true,
    )
    assert.ok(
      await evaluate(`(() => [...document.querySelectorAll(
        '.catalog-product[data-catalog-access=premium] .catalog-product-tags i, .catalog-product[data-catalog-access=purchased] .catalog-product-tags i'
      )].every((icon) => {
        const content = getComputedStyle(icon, '::before').content;
        return content && content !== 'none' && content !== 'normal';
      }))()`),
      'replacement tag icon glyphs are provided by the installed PrimeIcons stylesheet',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=included] .catalog-product-tags')",
      ),
      null,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=purchased] .alternate-currency')?.textContent.trim()",
      ),
      'Disponible en USD',
    )
    assert.match(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium]').textContent",
      ),
      /2 \* 3 plus \*\*unfinished markup/,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-description strong')?.textContent",
      ),
      'with emphasis',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-description em')?.textContent",
      ),
      'a soft phrase',
    )
    assert.match(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] [data-template-detail-trigger]')?.getAttribute('aria-label')",
      ),
      /A remarkably long premium gift title that must remain fully accessible/,
    )

    const desktopMetrics = await evaluate(`(() => {
      const cards = [...document.querySelectorAll('.catalog-product')];
      const title = cards[0].querySelector('.template-title h2');
      const description = cards[0].querySelector('.catalog-product-description');
      const art = cards[0].querySelector('.catalog-product-art').getBoundingClientRect();
      const line = element => ({
        clamp: getComputedStyle(element).webkitLineClamp,
        height: element.getBoundingClientRect().height,
        lineHeight: parseFloat(getComputedStyle(element).lineHeight),
      });
      return {
        columns: getComputedStyle(document.querySelector('.catalog-results .template-grid')).gridTemplateColumns.split(' ').length,
        heights: cards.map(card => card.getBoundingClientRect().height),
        footerBottoms: cards.map(card =>
          card.querySelector('.template-card-bottom').getBoundingClientRect().bottom,
        ),
        ctaHeights: cards.map((card) =>
          card.querySelector('.template-card-detail').getBoundingClientRect().height,
        ),
        title: line(title),
        description: line(description),
        artworkRatio: art.width / art.height,
      };
    })()`)
    assert.equal(desktopMetrics.columns, 4)
    assert.ok(
      Math.max(...desktopMetrics.heights) <= 500,
      'cards stay within the compact desktop target',
    )
    assert.ok(Math.max(...desktopMetrics.heights) - Math.min(...desktopMetrics.heights) <= 1)
    assert.ok(
      Math.max(...desktopMetrics.footerBottoms) - Math.min(...desktopMetrics.footerBottoms) <= 1,
      'card footers remain aligned across different content lengths',
    )
    assert.ok(desktopMetrics.ctaHeights.every((height) => height >= 44))
    assert.equal(desktopMetrics.title.clamp, '2')
    assert.ok(desktopMetrics.title.height <= desktopMetrics.title.lineHeight * 2 + 1)
    assert.equal(desktopMetrics.description.clamp, '2')
    assert.ok(desktopMetrics.description.height <= desktopMetrics.description.lineHeight * 2 + 1)
    assert.ok(Math.abs(desktopMetrics.artworkRatio - 4 / 3) < 0.01)

    const screenshotDirectory = process.env.CATALOG_CARD_SCREENSHOT_DIR
    if (screenshotDirectory) await mkdir(screenshotDirectory, { recursive: true })
    await evaluate(`(async () => {
      if (document.documentElement.dataset.theme !== 'light')
        document.querySelector('.public-header .public-theme')?.click();
      document.querySelector('.catalog-results').scrollIntoView({ block: 'start', behavior: 'instant' });
      await Promise.all([...document.querySelectorAll('.catalog-product img')].map(img => img.decode().catch(() => {})));
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      const headerHeight = document.querySelector('.public-header')?.getBoundingClientRect().height || 0;
      window.scrollBy({ top: -headerHeight - 10, behavior: 'instant' });
      document.activeElement?.blur();
      await new Promise(requestAnimationFrame);
    })()`)
    await waitFor(
      () => evaluate("document.documentElement.dataset.theme === 'light'"),
      'light theme',
    )

    const captureCatalogScreenshot = async (fileName) => {
      if (!screenshotDirectory) return
      const capture = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      })
      await writeFile(join(screenshotDirectory, fileName), Buffer.from(capture.data, 'base64'))
    }
    const inspectArrowState = () =>
      evaluate(`(() => {
        const card = document.querySelector('.catalog-product');
        const cta = card.querySelector('.template-card-detail');
        const arrow = cta.querySelector(':scope > span');
        const arrowBounds = arrow.getBoundingClientRect();
        const ctaStyle = getComputedStyle(cta);
        const arrowStyle = getComputedStyle(arrow);
        return {
          theme: document.documentElement.dataset.theme,
          ctaBackground: ctaStyle.backgroundColor,
          ctaBackgroundImage: ctaStyle.backgroundImage,
          ctaShadow: ctaStyle.boxShadow,
          background: arrowStyle.backgroundColor,
          arrowBackgroundImage: arrowStyle.backgroundImage,
          arrowColor: arrowStyle.color,
          arrowBorderWidth: parseFloat(arrowStyle.borderTopWidth),
          arrowRadius: arrowStyle.borderRadius,
          arrowWidth: arrowBounds.width,
          arrowHeight: arrowBounds.height,
          hovered: card.matches(':hover'),
          focused: card.matches(':focus-within'),
          focusVisible: card.querySelector('.catalog-product-hit-area').matches(':focus-visible'),
        };
      })()`)
    const assertArrowContrast = (state, label) => {
      assert.equal(
        state.ctaBackground,
        'rgba(0, 0, 0, 0)',
        `${label}: CTA has no filled button background`,
      )
      assert.equal(state.ctaBackgroundImage, 'none', `${label}: CTA has no gradient`)
      assert.equal(state.ctaShadow, 'none', `${label}: CTA has no button shadow`)
      assert.notEqual(state.background, 'rgba(0, 0, 0, 0)', `${label}: arrow keeps its circle fill`)
      assert.equal(state.arrowBackgroundImage, 'none', `${label}: arrow circle has no gradient`)
      assert.equal(state.arrowRadius, '50%', `${label}: arrow remains inside a circular outline`)
      assert.ok(state.arrowBorderWidth >= 1, `${label}: arrow circle retains its border`)
      assert.ok(
        state.arrowWidth >= 30 && state.arrowHeight >= 30,
        `${label}: circle stays touch-visible`,
      )
      assert.notEqual(
        state.arrowColor,
        state.background,
        `${label}: arrow contrasts with its circle`,
      )
    }

    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1438, y: 998 })
    let arrowState = await inspectArrowState()
    assert.equal(arrowState.theme, 'light')
    assert.equal(arrowState.hovered, false)
    assert.equal(arrowState.focused, false)
    assertArrowContrast(arrowState, 'light/default')
    await captureCatalogScreenshot('catalog-cards-1440-es-light.png')
    if (screenshotDirectory) {
      await writeFile(
        join(screenshotDirectory, 'catalog-cards-after-layout-metrics.json'),
        JSON.stringify({ viewport: { width: 1440, height: 1000 }, ...desktopMetrics }, null, 2),
      )
    }

    const arrowPoint = await evaluate(`(() => {
      const bounds = document.querySelector('.catalog-product .template-card-detail > span').getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...arrowPoint })
    arrowState = await inspectArrowState()
    assert.equal(arrowState.hovered, true, 'CTA hover state is active')
    assert.equal(arrowState.focused, false)
    assertArrowContrast(arrowState, 'light/hover')
    await captureCatalogScreenshot('catalog-cta-1440-es-light-hover.png')

    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1438, y: 998 })
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await evaluate(
      "document.querySelector('.catalog-product-hit-area').focus({ focusVisible: true })",
    )
    arrowState = await inspectArrowState()
    assert.equal(arrowState.focused, true, 'keyboard focus activates the catalog card CTA state')
    assert.equal(arrowState.focusVisible, true, 'catalog card focus indicator is visible')
    assertArrowContrast(arrowState, 'light/focus')
    await captureCatalogScreenshot('catalog-cta-1440-es-light-focus.png')

    await evaluate(`(() => {
      document.activeElement?.blur();
      if (document.documentElement.dataset.theme !== 'dark')
        document.querySelector('.public-header .public-theme')?.click();
    })()`)
    await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 'dark theme')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1438, y: 998 })
    arrowState = await inspectArrowState()
    assert.equal(arrowState.hovered, false)
    assert.equal(arrowState.focused, false)
    assertArrowContrast(arrowState, 'dark/default')

    const darkArrowPoint = await evaluate(`(() => {
      const bounds = document.querySelector('.catalog-product .template-card-detail > span').getBoundingClientRect();
      return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...darkArrowPoint })
    arrowState = await inspectArrowState()
    assert.equal(arrowState.hovered, true, 'dark theme CTA hover state is active')
    assertArrowContrast(arrowState, 'dark/hover')
    await captureCatalogScreenshot('catalog-cta-1440-es-dark-hover.png')

    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1438, y: 998 })
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await evaluate(
      "document.querySelector('.catalog-product-hit-area').focus({ focusVisible: true })",
    )
    arrowState = await inspectArrowState()
    assert.equal(arrowState.focused, true)
    assert.equal(arrowState.focusVisible, true)
    assertArrowContrast(arrowState, 'dark/focus')
    await captureCatalogScreenshot('catalog-cta-1440-es-dark-focus.png')

    await evaluate(`(() => [...document.querySelectorAll('.public-header .public-languages:not(.public-currencies) button')]
      .find((button) => button.textContent.trim() === 'EN')?.click())()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-product-access-strip')?.textContent.includes('Template purchased by the user.')",
        ),
      'English access descriptions',
    )
    const englishLabels = await evaluate(`([...document.querySelectorAll('.catalog-product-badge')]
      .map((badge) => badge.innerText.trim()))`)
    assert.deepEqual(englishLabels, ['Premium', 'Purchased', 'Included', 'Administrative access'])
    assert.match(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=purchased] .template-card-detail')?.textContent",
      ),
      /View details/,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-description')?.textContent.includes('**with emphasis**')",
      ),
      false,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=premium] .catalog-product-description')?.textContent.includes('2 * 3 plus **unfinished markup')",
      ),
      true,
    )
    await evaluate(
      "document.querySelector('.catalog-product[data-catalog-access=purchased] .alternate-currency')?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.catalog-product[data-catalog-access=purchased] .alternate-currency')",
        ),
      'alternate currency selection updates the card price',
    )
    assert.match(
      await evaluate(
        "document.querySelector('.catalog-product[data-catalog-access=purchased] .template-card-price')?.textContent",
      ),
      /15/,
    )

    await evaluate(`(() => {
      if (document.documentElement.dataset.theme !== 'dark')
        document.querySelector('.public-header .public-theme')?.click();
    })()`)
    await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 'dark theme')
    for (const width of [1920, 1440, 1366, 1024, 768, 390, 360]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width <= 600,
      })
      assert.equal(
        await evaluate('document.documentElement.scrollWidth > innerWidth'),
        false,
        `no horizontal overflow at ${width}px`,
      )
      const columns = await evaluate(
        "getComputedStyle(document.querySelector('.catalog-results .template-grid')).gridTemplateColumns.split(' ').length",
      )
      assert.equal(columns, width <= 600 ? 1 : width <= 850 ? 2 : width <= 1279 ? 3 : 4)
    }

    if (screenshotDirectory) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 390,
        height: 844,
        deviceScaleFactor: 1,
        mobile: true,
      })
      await evaluate(`(async () => {
        document.querySelector('.catalog-results').scrollIntoView({ block: 'start', behavior: 'instant' });
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      })()`)
      const mobileCapture = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
      })
      await writeFile(
        join(screenshotDirectory, 'catalog-cards-390-en-dark.png'),
        Buffer.from(mobileCapture.data, 'base64'),
      )
    }
  },
)
