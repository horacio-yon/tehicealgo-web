import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'

let skipReason = ''
let template
let plans = []
let offers = []
let offer
let paidPlan
let expectedOfferPrice = ''

const localCatalogResponse = await fetch(
  'http://127.0.0.1:8000/api/v1/public/templates?per_page=1',
).catch(() => null)

if (!localCatalogResponse?.ok) {
  skipReason = 'A local Laravel catalog is needed for this browser check.'
} else {
  const catalog = await localCatalogResponse.json()
  template = catalog.data?.[0]
  if (!template?.slug) {
    skipReason = 'The local Laravel catalog has no published template.'
  } else {
    const [productsResponse, plansResponse] = await Promise.all([
      fetch('http://127.0.0.1:8000/api/v1/public/individual-products?locale=es'),
      fetch('http://127.0.0.1:8000/api/v1/public/plans?locale=es'),
    ])
    if (!productsResponse.ok || !plansResponse.ok) {
      skipReason = 'The local Laravel experience and plan catalogs are needed for this check.'
    } else {
      const products = (await productsResponse.json()).data ?? []
      plans = (await plansResponse.json()).data
      const templatePrice = (template.prices ?? []).find((price) => price.duration_packages?.length)
      const durationProducts = (templatePrice?.duration_packages ?? [])
        .map((packageOption) => products.find((product) => product.id === packageOption.id))
        .filter((product) => product?.product_type === 'page_package')
      const selectedDuration =
        durationProducts.find((product) => product.is_recommended === true) || durationProducts[0]
      paidPlan = plans.find((plan) => plan.key === 'plus')

      if (!templatePrice || !selectedDuration) {
        skipReason = 'The local template has no confirmed duration package for its purchase offer.'
      } else {
        const selectedCurrency = String(templatePrice.currency).toUpperCase()
        const offerUrl = new URL(
          `http://127.0.0.1:8000/api/v1/public/templates/${encodeURIComponent(template.slug)}/purchase-offers`,
        )
        offerUrl.searchParams.set('selected_currency', selectedCurrency)
        offerUrl.searchParams.append('selected_addon_product_ids[]', String(selectedDuration.id))
        const offersResponse = await fetch(offerUrl)
        if (!offersResponse.ok) {
          skipReason = 'The local Laravel experience and plan catalogs are needed for this check.'
        } else {
          const { purchase_offers: localOffers } = (await offersResponse.json()).data
          offers = localOffers ?? []
          offer = offers.find(
            (candidate) => String(candidate.currency).toUpperCase() === selectedCurrency,
          )
          if (!offer) skipReason = 'The local template has no active individual purchase offer.'
        }
      }

      if (
        !skipReason &&
        offer &&
        !offer.payment_methods?.some(
          ({ key, provider }) => ['card', 'qr'].includes(key) && provider === 'culqi',
        )
      ) {
        skipReason = 'The local template has no backend-enabled checkout method.'
      }

      if (!skipReason && offer) {
        expectedOfferPrice = new Intl.NumberFormat('es-PE', {
          style: 'currency',
          currency: offer.currency,
        }).format(
          offer.amount_minor /
            10 **
              new Intl.NumberFormat('es-PE', {
                style: 'currency',
                currency: offer.currency,
              }).resolvedOptions().maximumFractionDigits,
        )
      }
    }
  }
}

let chromium
if (!skipReason) {
  chromium = await findChromium()
  if (!chromium) skipReason = 'Set CHROMIUM_PATH or install Chromium for this browser check.'
}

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
  { timeout: 45_000, skip: skipReason || false },
  async (context) => {
    const vite = await createBrowserViteServer(context, {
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
    const dispatchKey = async (key, code, keyCode) => {
      const params = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode }
      await send('Input.dispatchKeyEvent', { ...params, type: 'keyDown' })
      if (key === 'Enter') {
        await send('Input.dispatchKeyEvent', { ...params, type: 'char', text: '\r' })
      }
      await send('Input.dispatchKeyEvent', { ...params, type: 'keyUp' })
    }
    const tabAndEnter = async (selector) => {
      const previousElementFocused = await evaluate(`(() => {
        const target = document.querySelector(${JSON.stringify(selector)});
        const focusables = [...document.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), summary, [tabindex]:not([tabindex="-1"])',
        )].filter((element) =>
          element.getClientRects().length && getComputedStyle(element).visibility === 'visible'
        );
        const targetIndex = focusables.indexOf(target);
        if (targetIndex < 1) return false;
        focusables[targetIndex - 1].focus({ preventScroll: true });
        return document.activeElement === focusables[targetIndex - 1];
      })()`)
      assert.equal(previousElementFocused, true, `focusable element before ${selector} exists`)
      await dispatchKey('Tab', 'Tab', 9)
      const focusedTarget = await evaluate(`(() => ({
        isTarget: document.activeElement === document.querySelector(${JSON.stringify(selector)}),
        scrollY: window.scrollY,
        focusSlug: document.activeElement?.dataset?.templateDetailTrigger || null,
        search: document.querySelector('.catalog-search input')?.value || '',
        tier: document.querySelector('.catalog-filters select')?.value || '',
      }))()`)
      assert.equal(focusedTarget.isTarget, true, `Tab should move focus to ${selector}`)
      await dispatchKey('Enter', 'Enter', 13)
      return focusedTarget
    }
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const catalogNativeFetch = window.fetch.bind(window);
        const catalogNativeSetTimeout = window.setTimeout.bind(window);
        const catalogNativeClearTimeout = window.clearTimeout.bind(window);
        window.catalogSearchRequests = [];
        window.catalogControlledSearches = {};
        const catalogSearchDebounces = new Map();
        let catalogSearchDebounceId = 0;
        window.fireCatalogSearchDebounce = () => {
          const pending = catalogSearchDebounces.entries().next().value;
          if (!pending) return false;
          const [id, timer] = pending;
          catalogSearchDebounces.delete(id);
          timer.callback(...timer.args);
          return true;
        };
        window.setTimeout = (callback, delay, ...args) => {
          if (delay === 280) {
            const id = 'catalog-search-' + (++catalogSearchDebounceId);
            catalogSearchDebounces.set(id, { callback, args });
            return id;
          }
          return catalogNativeSetTimeout(callback, delay, ...args);
        };
        window.clearTimeout = (id) => {
          if (catalogSearchDebounces.delete(id)) return;
          catalogNativeClearTimeout(id);
        };
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          if (/\\/api\\/v1\\/templates\\/[^/]+$/.test(url.pathname)) {
            return new Promise((resolve) => setTimeout(() => resolve(catalogNativeFetch(request, ...options)), 1000));
          }
          if (url.pathname === '/api/v1/public/templates' && url.searchParams.has('q')) {
            const query = url.searchParams.get('q');
            window.catalogSearchRequests.push(query);
            if (query === '__ux01_search_a__' || query === '__older_search__') {
              return new Promise((resolve) => {
                window.catalogControlledSearches[query] = async () => {
                  resolve(await catalogNativeFetch(request, ...options));
                };
              });
            }
            const delay = 80;
            return new Promise((resolve) => setTimeout(() => resolve(catalogNativeFetch(request, ...options)), delay));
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
    await tabAndEnter('.gift-product')
    await waitFor(
      () => evaluate("new URL(location.href).searchParams.get('template')"),
      'home to template detail route',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-experience #experience-title'))"),
      'template detail opened from home',
    )
    await waitFor(
      () => evaluate("document.activeElement?.id === 'experience-title'"),
      'home keyboard navigation focuses the detail title',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-purchase-callout .p-button'))"),
      'fresh checkout offer',
    )
    await tabAndEnter('.experience-purchase-callout .p-button')
    await waitFor(
      () =>
        evaluate(
          `location.pathname === '/login' && new URLSearchParams(location.search).get('redirect') === '/catalog?template=' + ${JSON.stringify(template.slug)}`,
        ),
      'visitor login preserves the product return path',
    )
    await evaluate('history.back()')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#experience-title'))"),
      'return to the same product page',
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
      () =>
        evaluate(
          "Boolean(document.querySelector('.template-card [data-template-detail-trigger]'))",
        ),
      'collection after returning from home detail',
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('.catalog-category-tile')].some((chip) => chip.dataset.categorySlug === 'landing-pages')",
        ),
      'catalog category chip',
    )
    await evaluate("document.querySelector('.catalog-toolbar .catalog-all-link').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.catalog-results .template-card'))"),
      'all catalog results',
    )
    const collectionPresentation = await evaluate(`(() => ({
      heading: document.querySelector('#catalog-title')?.innerText.replace(/\\s+/g, ' ').trim(),
      description: document.querySelector('.catalog-heading p')?.textContent.trim(),
      placeholder: document.querySelector('.catalog-search input')?.placeholder,
      searchLabelBounds: (() => {
        const label = document.querySelector('.catalog-search .sr-only');
        const bounds = label?.getBoundingClientRect();
        return bounds ? { width: bounds.width, height: bounds.height } : null;
      })(),
      searchButtonBounds: (() => {
        const bounds = document.querySelector('.catalog-search-row .catalog-search-button')?.getBoundingClientRect();
        return bounds ? { left: bounds.left, right: bounds.right, width: bounds.width } : null;
      })(),
      filtersOpen: document.querySelector('.catalog-advanced-filters')?.open,
      categoryChips: [...document.querySelectorAll('.catalog-category-tile[data-category-slug]')]
        .map((chip) => chip.dataset.categorySlug),
      categoryLabels: [...document.querySelectorAll('.catalog-category-tile strong')]
        .map((label) => label.textContent.trim()),
      cardCategory: document.querySelector('.template-category-label')?.textContent.trim() || null,
      detailAction: [...document.querySelectorAll('.template-card-detail')]
        .find((item) => item.textContent.includes('Ver detalle') || item.textContent.includes('View detail'))?.textContent.trim(),
      firstCardTop: document.querySelector('.template-card')?.getBoundingClientRect().top,
      viewport: innerHeight,
      width: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
    }))()`)
    assert.equal(collectionPresentation.heading, 'Encuentra una forma especial de decirlo')
    assert.equal(
      collectionPresentation.description,
      'Descubre detalles digitales para sorprender a alguien especial.',
    )
    assert.equal(collectionPresentation.placeholder, 'Cumpleaños, amor, Navidad…')
    assert.equal(collectionPresentation.filtersOpen, false)
    assert.ok(collectionPresentation.searchLabelBounds?.width < 2)
    assert.ok(collectionPresentation.searchLabelBounds?.height < 2)
    assert.ok(collectionPresentation.searchButtonBounds?.width >= 44)
    assert.ok(collectionPresentation.searchButtonBounds?.left >= 0)
    assert.ok(
      collectionPresentation.searchButtonBounds?.right <= collectionPresentation.viewportWidth,
    )
    assert.ok(collectionPresentation.categoryChips.includes('landing-pages'))
    const landingCategory = (
      await (await fetch('http://127.0.0.1:8000/api/v1/public/categories?per_page=48')).json()
    ).data.find((category) => category.slug === 'landing-pages')
    assert.ok(
      collectionPresentation.categoryLabels.includes(
        landingCategory.public_name || landingCategory.name,
      ),
    )
    assert.equal(collectionPresentation.cardCategory, template.category?.public_name || null)
    assert.match(collectionPresentation.detailAction, /Ver detalle/)
    assert.ok(Number.isFinite(collectionPresentation.firstCardTop))
    assert.ok(collectionPresentation.width <= collectionPresentation.viewportWidth)

    await evaluate(`document.querySelectorAll('.public-languages button')
      && [...document.querySelectorAll('.public-languages button')]
        .find((button) => button.textContent.trim() === 'EN')?.click()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#catalog-title')?.innerText.replace(/\\s+/g, ' ').trim() === 'Find a special way to say it'",
        ),
      'English catalog copy',
    )
    const englishCollection = await evaluate(`({
      description: document.querySelector('.catalog-heading p')?.textContent.trim(),
      placeholder: document.querySelector('.catalog-search input')?.placeholder,
      count: document.querySelector('.catalog-resultbar span')?.textContent.trim(),
      detailAction: [...document.querySelectorAll('.template-card-detail')]
        .find((item) => item.textContent.includes('View detail'))?.textContent.trim(),
    })`)
    assert.equal(
      englishCollection.description,
      'Discover digital gifts to surprise someone special.',
    )
    assert.equal(englishCollection.placeholder, 'Birthday, love, Christmas…')
    assert.match(englishCollection.count, /\d+ details? available/)
    assert.match(englishCollection.detailAction, /View detail/)
    await evaluate(`[...document.querySelectorAll('.public-languages button')]
      .find((button) => button.textContent.trim() === 'ES')?.click()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#catalog-title')?.innerText.replace(/\\s+/g, ' ').trim() === 'Encuentra una forma especial de decirlo'",
        ),
      'Spanish catalog copy restored',
    )

    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = '__ux01_search_a__';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await evaluate('window.fireCatalogSearchDebounce()')
    await waitFor(
      () => evaluate("Boolean(window.catalogControlledSearches?.['__ux01_search_a__'])"),
      'controlled search A request',
    )
    const requestCountAfterA = await evaluate('window.catalogSearchRequests.length')
    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = ${JSON.stringify(template.name)};
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await evaluate("window.catalogControlledSearches['__ux01_search_a__']()")
    await evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    )
    assert.equal(
      await evaluate('window.catalogSearchRequests.length'),
      requestCountAfterA,
      'search B must still be waiting for its debounce when response A resolves',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-card h2')?.textContent.trim()"),
      template.name,
      'response A must not replace the visible results after the search text changes to B',
    )
    await evaluate('window.fireCatalogSearchDebounce()')
    await waitFor(
      () =>
        evaluate(
          `window.catalogSearchRequests.slice(${requestCountAfterA}).includes(${JSON.stringify(template.name)})`,
        ),
      'debounced search B request',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-resultbar span')?.textContent.includes('1 detalle disponible')",
        ),
      'search B result',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-card h2')?.textContent.trim()"),
      template.name,
      'search B must load its own matching results normally',
    )

    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = '__older_search__';
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await evaluate('window.fireCatalogSearchDebounce()')
    await waitFor(
      () => evaluate("Boolean(window.catalogControlledSearches?.['__older_search__'])"),
      'first debounced search request',
    )
    const requestCountAfterOlder = await evaluate('window.catalogSearchRequests.length')
    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = ${JSON.stringify(template.name)};
      search.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await evaluate('window.fireCatalogSearchDebounce()')
    await waitFor(
      () =>
        evaluate(
          `window.catalogSearchRequests.slice(${requestCountAfterOlder}).includes(${JSON.stringify(template.name)})`,
        ),
      'newest debounced search request',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.catalog-resultbar span')?.textContent.includes('1 detalle disponible')",
        ),
      'newest search result',
    )
    await evaluate("window.catalogControlledSearches['__older_search__']()")
    await evaluate(
      'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-card h2')?.textContent.trim()"),
      template.name,
      'the slow older search must not replace the newest results',
    )

    const collectionCard = await evaluate(`(() => ({
      count: document.querySelector('.catalog-resultbar span')?.textContent.trim(),
      image: Boolean(document.querySelector('.template-card .public-template-artwork > img')),
      fallback: Boolean(document.querySelector('.template-card .public-template-artwork-fallback')),
    }))()`)
    assert.match(collectionCard.count, /1 detalle disponible/)
    if (template.cover?.url || (template.thumbnail?.status === 'ready' && template.thumbnail.url)) {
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
      () =>
        evaluate(
          "Boolean(document.querySelector('.template-card [data-template-detail-trigger]'))",
        ),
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
    await evaluate(`(() => {
      const button = document.querySelector('.template-card [data-template-detail-trigger]');
      button.scrollIntoView({ block: 'center', behavior: 'instant' });
    })()`)
    const savedPosition = await tabAndEnter('.template-card [data-template-detail-trigger]')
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
    await waitFor(
      () => evaluate("document.activeElement?.id === 'experience-title'"),
      'catalog keyboard navigation focuses the detail title',
    )

    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-purchase-callout .p-button'))"),
      'fresh checkout offer after opening from the catalog',
    )
    const purchaseSummary = await evaluate(`(() => {
      const button = document.querySelector('.experience-purchase-callout .p-button');
      return {
        price: document.querySelector('.experience-purchase-price strong')?.textContent.trim() || '',
        button: button?.textContent.trim() || '',
        checkoutPresent: Boolean(document.querySelector('#individual-license')),
        legal: Boolean(document.querySelector('.experience-legal a[href="/refunds"]')),
        heroRights: [...document.querySelectorAll('.experience-gift-includes li:not(:first-child) strong')]
          .map((item) => item.textContent.trim()),
        includesTitle: document.querySelector('#gift-includes-title')?.textContent.trim(),
        hasInlineComparison: Boolean(document.querySelector('.experience-includes, .plan-picker')),
      };
    })()`)
    const normalizedPrice = (value) => value.replace(/[\s\u00a0]/g, '')
    assert.equal(normalizedPrice(purchaseSummary.price), normalizedPrice(expectedOfferPrice))
    assert.equal(purchaseSummary.button, 'Comprar este detalle')
    assert.equal(purchaseSummary.checkoutPresent, false)
    assert.equal(purchaseSummary.legal, true)
    assert.equal(purchaseSummary.includesTitle, '\u00bfQu\u00e9 incluye?')
    assert.deepEqual(
      purchaseSummary.heroRights.sort(),
      Object.entries(offer.rights)
        .filter(
          ([key, included]) =>
            included &&
            offers
              .filter(({ currency }) => currency === offer.currency)
              .every((entry) => entry.rights?.[key]),
        )
        .map(
          ([right]) =>
            ({
              customize: 'Personalización del mensaje.',
              publish: 'Enlace único para compartir.',
              download: 'Descarga de una copia digital.',
            })[right],
        )
        .sort(),
    )
    assert.equal(purchaseSummary.hasInlineComparison, false)
    await evaluate("document.querySelector('.experience-purchase-callout .p-button').click()")
    await waitFor(
      () =>
        evaluate(
          `location.pathname === '/login' && new URLSearchParams(location.search).get('redirect') === '/catalog?template=' + ${JSON.stringify(template.slug)}`,
        ),
      'checkout login preserves the product return path',
    )
    await evaluate('history.back()')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#experience-title'))"),
      'return to the same product page',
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
      const subscription =
        pricingSummary.cards.find(({ name }) => name === paidPlan.name)?.text || ''
      assert.ok(subscription.includes('Suscripción mensual con renovación manual'))
      assert.ok(subscription.includes('30 días'))
    }
    const guest = pricingSummary.cards.find(({ name }) => name === 'Invitado')
    if (guest) assert.ok(guest.text.includes('Opción gratuita'))
    assert.ok(pricingSummary.width <= pricingSummary.viewport)

    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/catalog',
    })
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.template-card [data-template-detail-trigger]'))",
        ),
      'catalog after route reset',
    )
    const lateRequestCount = await evaluate('window.catalogSearchRequests.length')
    await evaluate(`(() => {
      const search = document.querySelector('.catalog-search input');
      search.value = ${JSON.stringify(template.name)};
      search.dispatchEvent(new Event('input', { bubbles: true }));
      const tier = document.querySelector('.catalog-filters select');
      tier.value = 'premium';
      tier.dispatchEvent(new Event('change', { bubbles: true }));
      document.querySelector('.catalog-filters').requestSubmit();
    })()`)
    await waitFor(
      () => evaluate(`window.catalogSearchRequests.length > ${lateRequestCount}`),
      'late-response search results',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.template-card [data-template-detail-trigger]')) && document.querySelector('.catalog-results')?.getAttribute('aria-busy') === 'false'",
        ),
      'matching result before opening the delayed detail',
    )
    const latePosition = await evaluate(`(() => {
      const button = document.querySelector('.template-card [data-template-detail-trigger]');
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
    await waitFor(
      () =>
        evaluate(
          `document.activeElement?.dataset?.templateDetailTrigger === ${JSON.stringify(latePosition.focusSlug)}`,
        ),
      'collection focus restored after pending results settle',
    )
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
    assert.equal(restored.search, template.name)
    assert.equal(restored.display, 'block')
    assert.equal(restored.detailVisible, false, 'a late detail response must not reopen the detail')
    assert.equal(restored.focusSlug, latePosition.focusSlug)
    assert.equal(restored.tier, 'premium')
    assert.ok(
      Math.abs(restored.scrollY - latePosition.scrollY) < 4,
      `collection scroll should be restored: ${JSON.stringify({ latePosition, restored })}`,
    )
    assert.ok(restored.width <= restored.viewport)

    for (const width of [320, 375, 390, 768, 1024, 1440]) {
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
      if (width <= 390) {
        const purchaseLayout = await evaluate(`(() => {
          const price = document.querySelector('.experience-purchase-price')?.getBoundingClientRect();
          const button = document.querySelector('.experience-purchase-callout .p-button')?.getBoundingClientRect();
          return price && button ? { priceBottom: price.bottom, buttonTop: button.top } : null;
        })()`)
        assert.ok(
          purchaseLayout?.buttonTop >= purchaseLayout?.priceBottom,
          `mobile purchase button should follow the price at ${width}px: ${JSON.stringify(purchaseLayout)}`,
        )
      }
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
    await waitFor(
      () => evaluate("!!document.querySelector('.experience-purchase-callout .p-button')"),
      'purchase action for contrast check',
    )
    const readPaymentContrast = () =>
      evaluate(`(() => {
        const button = document.querySelector('.experience-purchase-callout .p-button');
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
          const colors = styles.backgroundImage.match(/rgba?\\([^)]+\\)/g) || [styles.backgroundColor];
          const ratio = Math.min(...colors.map((color) => {
            const backgroundLuminance = luminance(color);
            return (Math.max(foregroundLuminance, backgroundLuminance) + 0.05) /
              (Math.min(foregroundLuminance, backgroundLuminance) + 0.05);
          }));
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
    assert.ok(lightContrast, 'the purchase action should render for the light theme check')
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
