import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createServer } from 'vite'

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const result = await check()
    if (result) return result
    await delay(50)
  }
  throw new Error('Timed out waiting for ' + description)
}

async function findChromium() {
  if (process.env.CHROMIUM_PATH) {
    await access(process.env.CHROMIUM_PATH)
    return process.env.CHROMIUM_PATH
  }
  const paths = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
    join(
      process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)',
      'Google/Chrome/Application/chrome.exe',
    ),
  ]
  for (const path of paths) {
    if (
      await access(path).then(
        () => true,
        () => false,
      )
    )
      return path
  }
  return undefined
}

async function connect(port) {
  const page = await waitFor(async () => {
    const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null)
    return response?.ok && (await response.json()).find(({ type }) => type === 'page')
  }, 'Chromium page')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let id = 0
  const pending = new Map()
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.error) request.reject(new Error(message.error.message))
    else request.resolve(message.result)
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }
  return { send, evaluate, close: () => socket.close() }
}

test(
  'catalog detail navigation restores collection state and ignores a late response',
  { timeout: 45_000 },
  async (context) => {
    const backend = await fetch('http://127.0.0.1:8000/api/v1/templates?per_page=1').catch(
      () => null,
    )
    if (!backend?.ok)
      return context.skip('A local Laravel catalog is needed for this browser check.')
    const catalog = await backend.json()
    const template = catalog.data?.[0]
    if (!template?.slug) return context.skip('The local Laravel catalog has no published template.')
    const [experienceResponse, plansResponse] = await Promise.all([
      fetch(
        `http://127.0.0.1:8000/api/v1/templates/${encodeURIComponent(template.slug)}/experience?locale=es`,
      ),
      fetch('http://127.0.0.1:8000/api/v1/plans?locale=es'),
    ])
    if (!experienceResponse.ok || !plansResponse.ok)
      return context.skip(
        'The local Laravel experience and plan catalogs are needed for this check.',
      )
    const experience = (await experienceResponse.json()).data
    const plans = (await plansResponse.json()).data
    const offer = experience.purchase_offers?.[0]
    if (!offer) return context.skip('The local template has no active individual purchase offer.')
    const expectedOfferPrice = offer
      ? new Intl.NumberFormat('es-PE', { style: 'currency', currency: offer.currency }).format(
          offer.amount_minor /
            10 **
              new Intl.NumberFormat('es-PE', {
                style: 'currency',
                currency: offer.currency,
              }).resolvedOptions().maximumFractionDigits,
        )
      : ''
    const paidPlan = plans.find((plan) => plan.key === 'gold')

    const chromium = await findChromium()
    if (!chromium)
      return context.skip('Set CHROMIUM_PATH or install Chromium for this browser check.')

    const vite = await createServer({
      logLevel: 'error',
      server: {
        host: '127.0.0.1',
        port: 0,
        proxy: {
          '/api': { target: 'http://127.0.0.1:8000', changeOrigin: true },
          '/sanctum': { target: 'http://127.0.0.1:8000', changeOrigin: true },
        },
      },
    })
    context.after(() => vite.close())
    await vite.listen()

    const profile = await mkdtemp(join(tmpdir(), 'te-hice-catalog-chromium-'))
    const browser = spawn(
      chromium,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    )
    const stopped = new Promise((resolve) => {
      browser.once('exit', resolve)
      browser.once('error', resolve)
    })
    context.after(async () => {
      browser.kill()
      await stopped
      await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
    })
    const port = await waitFor(
      async () =>
        (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
          '\n',
        )[0],
      'Chromium remote debugging port',
    )
    const { send, evaluate, close } = await connect(port)
    context.after(close)
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const catalogNativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          if (/\\/api\\/v1\\/templates\\/[^/]+$/.test(url.pathname)) {
            return new Promise((resolve) => setTimeout(() => resolve(catalogNativeFetch(request, ...options)), 1000));
          }
          return catalogNativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.gift-product[href]'))"),
      'home template link',
    )
    const homeTemplateHref = await evaluate(
      "document.querySelector('.gift-product')?.getAttribute('href') || ''",
    )
    const homeTemplateUrl = new URL(homeTemplateHref, 'http://127.0.0.1')
    assert.equal(homeTemplateUrl.pathname, '/catalog')
    assert.equal(homeTemplateUrl.searchParams.get('template'), template.slug)
    await evaluate("document.querySelector('.gift-product')?.click()")
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template')"),
      'home to template detail route',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
      'template detail opened from home',
    )
    await evaluate("document.querySelector('.experience-purchase-callout .p-button')?.click()")
    await waitFor(
      () => evaluate("document.activeElement?.id === 'individual-license'"),
      'home detail primary action to payment options',
    )
    await new Promise((resolve) => setTimeout(resolve, 450))
    const paymentAnchorPosition = await evaluate(`(() => ({
      top: document.querySelector('#individual-license').getBoundingClientRect().top,
      headerBottom: document.querySelector('.public-header-shell').getBoundingClientRect().bottom,
    }))()`)
    assert.ok(
      paymentAnchorPosition.top >= paymentAnchorPosition.headerBottom - 1,
      `sticky header should not cover payment options: ${JSON.stringify(paymentAnchorPosition)}`,
    )
    await evaluate("document.querySelector('.experience-back-button')?.click()")
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/catalog' && !new URL(location.href).searchParams.has('template')",
        ),
      'home detail back to collection',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card .text-button'))"),
      'collection after returning from home detail',
    )
    const collectionCard = await evaluate(`(() => ({
      count: document.querySelector('.catalog-resultbar span')?.textContent.trim(),
      image: Boolean(document.querySelector('.template-card .public-template-artwork > img')),
      fallback: Boolean(document.querySelector('.template-card .public-template-artwork-fallback')),
    }))()`)
    assert.match(collectionCard.count, /1 plantilla/)
    if (template.thumbnail?.status === 'ready' && template.thumbnail.url) {
      assert.equal(collectionCard.image, true)
    } else {
      assert.equal(collectionCard.fallback, true)
    }
    await evaluate('window.scrollTo(0, 500)')
    await new Promise((resolve) => setTimeout(resolve, 120))
    const stickyHeader = await evaluate(`(() => {
      const header = document.querySelector('.public-header-shell');
      const styles = getComputedStyle(header);
      const activeNavigation = document.querySelector('.public-links a[aria-current="page"]');
      const activeLanguage = document.querySelector('.public-languages button[aria-pressed="true"]');
      return {
        top: header.getBoundingClientRect().top,
        position: styles.position,
        background: styles.backgroundColor,
        navigationBackground: getComputedStyle(activeNavigation).backgroundColor,
        navigationDecoration: getComputedStyle(activeNavigation).textDecorationLine,
        languageBackground: getComputedStyle(activeLanguage).backgroundColor,
        languageDecoration: getComputedStyle(activeLanguage).textDecorationLine,
      };
    })()`)
    assert.equal(stickyHeader.position, 'sticky')
    assert.ok(Math.abs(stickyHeader.top) <= 1)
    assert.notEqual(stickyHeader.background, 'rgba(0, 0, 0, 0)')
    assert.notEqual(stickyHeader.navigationBackground, 'rgba(0, 0, 0, 0)')
    assert.equal(stickyHeader.navigationDecoration, 'none')
    assert.notEqual(stickyHeader.languageBackground, 'rgba(0, 0, 0, 0)')
    assert.equal(stickyHeader.languageDecoration, 'none')

    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/catalog',
    })

    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card .text-button'))"),
      'catalog result',
    )
    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = ${JSON.stringify(template.name)};
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const tier = document.querySelector('.catalog-filters select');
      tier.value = ${JSON.stringify(template.is_premium ? 'premium' : 'free')};
      tier.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.catalog-filters').requestSubmit();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-results')?.getAttribute('aria-busy') === 'true'",
        ),
      'filtered catalog request',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-results')?.getAttribute('aria-busy') === 'false'",
        ),
      'filtered catalog results',
    )
    const savedPosition = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.template-card button')]
        .find((item) => item.textContent.includes('Ver detalles') || item.textContent.includes('View details'));
      button.scrollIntoView({ block: 'center', behavior: 'instant' });
      button.focus();
      return {
        scrollY: window.scrollY,
        focusSlug: ${JSON.stringify(template.slug)},
        search: document.querySelector('.catalog-search input').value,
        tier: document.querySelector('.catalog-filters select').value,
      };
    })()`)
    await evaluate(`[...document.querySelectorAll('.template-card button')]
      .find((item) => item.textContent.includes('Ver detalles') || item.textContent.includes('View details')).click()`)
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template')"),
      'template query navigation',
    )
    assert.equal(await evaluate('location.pathname'), '/catalog')
    assert.equal(
      await evaluate("new URL(location.href).searchParams.get('template')"),
      template.slug,
    )
    assert.equal(
      await evaluate("getComputedStyle(document.querySelector('.catalog-collection')).display"),
      'none',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
      'template detail',
    )

    const purchaseSummary = await evaluate(`(() => {
      const section = document.querySelector('.individual-license');
      const comparison = document.querySelector('.experience-includes');
      const button = document.querySelector('.experience-purchase-callout .p-button');
      return {
        price: document.querySelector('.experience-purchase-price strong')?.textContent.trim() || '',
        button: button?.textContent.trim() || '',
        methods: [...document.querySelectorAll('.template-purchase-methods .p-button')]
          .map((item) => item.textContent.trim()),
        rights: [...document.querySelectorAll('.individual-license-rights li span')]
          .map((item) => item.textContent.trim()),
        paymentBeforeComparison: Boolean(section && comparison &&
          (section.compareDocumentPosition(comparison) & Node.DOCUMENT_POSITION_FOLLOWING)),
      };
    })()`)
    const normalizedPrice = (value) => value.replace(/[\s\u00a0]/g, '')
    assert.equal(normalizedPrice(purchaseSummary.price), normalizedPrice(expectedOfferPrice))
    assert.ok(
      purchaseSummary.button.includes(purchaseSummary.price),
      JSON.stringify({ button: purchaseSummary.button, price: purchaseSummary.price }),
    )
    assert.equal(purchaseSummary.methods.length, offer.payment_methods.length)
    assert.deepEqual(
      purchaseSummary.rights.sort(),
      Object.entries(offer.rights)
        .filter(([, included]) => included)
        .map(
          ([right]) =>
            ({ customize: 'Personalizar', publish: 'Publicar', download: 'Descargar' })[right],
        )
        .sort(),
    )
    assert.equal(purchaseSummary.paymentBeforeComparison, true)
    await evaluate("document.querySelector('.experience-purchase-callout .p-button').click()")
    await waitFor(
      () => evaluate("document.activeElement?.id === 'individual-license'"),
      'focus to move to payment actions',
    )

    await evaluate("document.querySelector('.experience-topbar .p-button').click()")
    await waitFor(
      () =>
        evaluate(
          `!new URL(location.href).searchParams.has('template') && document.activeElement?.dataset?.templateDetailTrigger === ${JSON.stringify(template.slug)}`,
        ),
      'collection filters, position and focus restoration',
    )
    const returnedCollection = await evaluate(`({
      search: document.querySelector('.catalog-search input')?.value,
      tier: document.querySelector('.catalog-filters select')?.value,
      scrollY: window.scrollY,
      focusSlug: document.activeElement?.dataset?.templateDetailTrigger || null,
    })`)
    assert.equal(returnedCollection.search, savedPosition.search)
    assert.equal(returnedCollection.tier, savedPosition.tier)
    assert.equal(returnedCollection.focusSlug, savedPosition.focusSlug)
    assert.ok(Math.abs(returnedCollection.scrollY - savedPosition.scrollY) < 4)
    await evaluate(
      `document.querySelector('[data-template-detail-trigger="${template.slug}"]').click()`,
    )
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template')"),
      'reopen the detail before comparing plans',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
      'reopened detail',
    )

    const returnPath = await evaluate(`(() => {
      const button = [...document.querySelectorAll('.experience-actions button')]
        .find((item) => item.textContent.includes('Comparar planes') || item.textContent.includes('Compare plans'));
      button?.click();
      return Boolean(button);
    })()`)
    assert.equal(returnPath, true, 'the existing plan comparison return action remains available')
    await waitFor(() => evaluate("location.pathname === '/pricing'"), 'pricing return route')
    assert.match(
      await evaluate("new URL(location.href).searchParams.get('return_to') || ''"),
      /catalog\?template=/,
    )
    await waitFor(() => evaluate("Boolean(document.querySelector('.pricing-card'))"), 'plan cards')
    const pricingSummary = await evaluate(`(() => ({
      heading: document.querySelector('#pricing-title')?.innerText.replace(/\\s+/g, ' ').trim(),
      cards: [...document.querySelectorAll('.pricing-card')].map((card) => ({
        name: card.querySelector('.pricing-plan-title-row h2')?.textContent.trim(),
        text: card.innerText.replace(/\\s+/g, ' ').trim(),
        order: ['.pricing-plan-title-row h2', '.pricing-price-block', '.pricing-benefits']
          .map((selector) => [...card.querySelectorAll('*')].findIndex((node) => node.matches(selector))),
      })),
      width: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    }))()`)
    assert.equal(pricingSummary.heading, 'Compara los planes')
    assert.deepEqual(
      pricingSummary.cards.map(({ name }) => name),
      plans.map(({ name }) => name),
    )
    assert.ok(pricingSummary.cards.every(({ order }) => order[0] < order[1] && order[1] < order[2]))
    if (paidPlan?.prices?.[0]?.billing_mode === 'prepaid_pass') {
      const gold = pricingSummary.cards.find(({ name }) => name === paidPlan.name)?.text || ''
      assert.ok(gold.includes('Pago único'))
      assert.ok(gold.includes('30 días'))
    }
    const guest = pricingSummary.cards.find(({ name }) => name === 'Invitado')
    if (guest) assert.ok(guest.text.includes('Opción gratuita'))
    assert.ok(pricingSummary.width <= pricingSummary.viewport)

    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/catalog',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-card .text-button'))"),
      'catalog after route reset',
    )
    const latePosition = await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = 'remember this search';
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const tier = document.querySelector('.catalog-filters select');
      tier.value = 'premium';
      tier.dispatchEvent(new Event('change', { bubbles: true }));
      const button = [...document.querySelectorAll('.template-card button')]
        .find((item) => item.textContent.includes('Ver detalles') || item.textContent.includes('View details'));
      button.scrollIntoView({ block: 'center', behavior: 'instant' });
      button.focus();
      button.click();
      return { scrollY: window.scrollY, focusSlug: button.dataset.templateDetailTrigger };
    })()`)
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template')"),
      'second template query navigation',
    )
    await evaluate('history.back()')
    await waitFor(
      () => evaluate("!new URL(location.href).searchParams.has('template')"),
      'browser back to collection',
    )
    await delay(1200)
    const restored = await evaluate(`({
      search: document.querySelector('.catalog-search input')?.value,
      tier: document.querySelector('.catalog-filters select')?.value,
      display: getComputedStyle(document.querySelector('.catalog-collection')).display,
      detailVisible: Boolean(document.querySelector('.template-experience')),
      focusSlug: document.activeElement?.dataset?.templateDetailTrigger || null,
      scrollY: window.scrollY,
      width: document.documentElement.scrollWidth,
      viewport: window.innerWidth,
    })`)
    assert.equal(restored.search, 'remember this search')
    assert.equal(restored.display, 'block')
    assert.equal(restored.detailVisible, false, 'a late detail response must not reopen the detail')
    assert.equal(restored.focusSlug, latePosition.focusSlug)
    assert.equal(restored.tier, 'premium')
    assert.ok(
      Math.abs(restored.scrollY - latePosition.scrollY) < 4,
      `collection scroll should be restored: ${JSON.stringify({ latePosition, restored })}`,
    )
    assert.ok(restored.width <= restored.viewport)

    for (const width of [320, 390, 768, 1024, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 600,
      })
      await send('Page.navigate', {
        url:
          'http://127.0.0.1:' +
          vite.httpServer.address().port +
          '/catalog?template=' +
          encodeURIComponent(template.slug),
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
        `detail at ${width}px`,
      )
      const detailWidth = await evaluate(
        '({ width: document.documentElement.scrollWidth, viewport: window.innerWidth })',
      )
      assert.ok(
        detailWidth.width <= detailWidth.viewport,
        `detail overflows at ${width}px: ${JSON.stringify(detailWidth)}`,
      )
      await send('Page.navigate', {
        url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/pricing',
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.pricing-card'))"),
        `pricing at ${width}px`,
      )
      const pricingWidth = await evaluate(
        '({ width: document.documentElement.scrollWidth, viewport: window.innerWidth })',
      )
      assert.ok(
        pricingWidth.width <= pricingWidth.viewport,
        `pricing overflows at ${width}px: ${JSON.stringify(pricingWidth)}`,
      )
    }

    await send('Page.navigate', {
      url:
        'http://127.0.0.1:' +
        vite.httpServer.address().port +
        '/catalog?template=' +
        encodeURIComponent(template.slug),
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
      'detail for payment contrast check',
    )
    await evaluate(
      "document.querySelector('#individual-license')?.scrollIntoView({ block: 'center', behavior: 'instant' })",
    )
    const readPaymentContrast = () =>
      evaluate(`(() => {
        const button = document.querySelector('.template-purchase-methods .p-button');
        if (!button) return null;
        const icon = button.querySelector('.p-button-icon');
        const luminance = (color) => {
          const values = color.match(/[\\d.]+/g).slice(0, 3).map(Number).map((value) => {
            const channel = value / 255;
            return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
        };
        const read = () => {
          const styles = getComputedStyle(button);
          const foregroundLuminance = luminance(styles.color);
          const backgroundLuminance = luminance(styles.backgroundColor);
          const ratio = (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
            (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
          const iconColor = icon ? getComputedStyle(icon).color : styles.color;
          return { foreground: styles.color, background: styles.backgroundColor, iconColor, contrast: ratio };
        };
        const active = read();
        button.disabled = true;
        const inactive = read();
        button.disabled = false;
        return { active, inactive };
      })()`)
    const lightContrast = await readPaymentContrast()
    assert.ok(lightContrast, 'Laravel payment methods should render for the light theme check')
    await evaluate("document.querySelector('.public-theme')?.click()")
    await waitFor(() => evaluate("document.documentElement.dataset.theme === 'dark'"), 'dark theme')
    const darkContrast = await readPaymentContrast()
    for (const [theme, states] of [
      ['light', lightContrast],
      ['dark', darkContrast],
    ]) {
      for (const state of ['active', 'inactive']) {
        assert.ok(
          states[state].contrast >= 4.5,
          `${theme} ${state} payment button contrast: ${JSON.stringify(states[state])}`,
        )
        assert.equal(
          states[state].iconColor,
          states[state].foreground,
          `${theme} ${state} payment icon should stay readable with the label`,
        )
      }
    }
  },
)
