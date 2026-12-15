import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'gift detail adapts the purchase, access and gallery states across viewport sizes',
  { timeout: 90_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const originalCulqiPublicKey = process.env.VITE_CULQI_PUBLIC_KEY
    process.env.VITE_CULQI_PUBLIC_KEY = 'pk_test_browser'
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    if (originalCulqiPublicKey === undefined) delete process.env.VITE_CULQI_PUBLIC_KEY
    else process.env.VITE_CULQI_PUBLIC_KEY = originalCulqiPublicKey
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const quoteCaptureDir = process.env.TEMPLATE_QUOTE_CAPTURES
    if (quoteCaptureDir) await mkdir(quoteCaptureDir, { recursive: true })
    const captureElement = async (selector, filename) => {
      if (!quoteCaptureDir) return
      const clip = await evaluate(`(() => {
        const { x, top, width, height } = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect()
        return { x, y: top + scrollY, width, height, scale: 1 }
      })()`)
      if (clip.width <= 0 || clip.height <= 0) return
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip,
      })
      await writeFile(join(quoteCaptureDir, filename), Buffer.from(data, 'base64'))
    }
    const template = {
      id: 91,
      name: 'Purchased gift',
      slug: 'purchased-gift',
      description: 'A gift already acquired by this user.',
      is_premium: true,
      catalog_access: 'purchased',
      rights: {
        preview: true,
        customize: true,
        publish: true,
        download: true,
        purchased: true,
        content_ready: true,
      },
      prices: [
        {
          id: 501,
          amount_minor: 1000,
          currency: 'PEN',
          rights: { customize: true },
          benefits: [{ assignment_type: 'optional', optional_product_id: 702 }],
          duration_packages: [{ id: 701, key: 'duration-30-days' }],
        },
        {
          id: 502,
          amount_minor: 1000,
          currency: 'USD',
          rights: { customize: true },
          benefits: [{ assignment_type: 'optional', optional_product_id: 702 }],
          duration_packages: [{ id: 701, key: 'duration-30-days' }],
        },
      ],
      category: null,
      tags: [],
      capabilities: { product_details: true, anonymous_guest_create: false },
      thumbnail: { status: 'missing', url: null },
      cover: null,
    }
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const fixture = new URLSearchParams(location.search);
        const scenario = fixture.get('scenario') || 'purchased';
        const currency = fixture.get('currency') || 'PEN';
        const zeroBase = fixture.has('zero-base');
        const addonPriceMissing = scenario === 'unconfirmed-addon';
        if (['currency-slow', 'currency-failure', 'quote-refresh-slow'].includes(scenario)) {
          sessionStorage.clear();
        }
        localStorage.setItem('manage-template.locale', fixture.get('locale') || 'es');
        localStorage.setItem('manage-template.theme', fixture.get('theme') || 'light');
        localStorage.setItem('manage-template.commercial-currency', currency);
        const gift = ${JSON.stringify(template)};
        if (zeroBase) gift.prices.forEach((price) => { price.amount_minor = 0; });
        if (scenario === 'music-addon-configured') {
          gift.prices.forEach((price) => {
            const musicBenefit = price.benefits.find((benefit) => benefit.optional_product_id === 702);
            if (musicBenefit) musicBenefit.addon_amount_minor = 350;
          });
        }
        if (scenario === 'quote-refresh-slow') {
          gift.prices.forEach((price) => price.duration_packages.push({
            id: 703,
            key: 'duration-365-days',
          }));
        }
        if (scenario === 'purchased-limited') {
          gift.rights = {
            preview: true,
            customize: false,
            publish: false,
            download: true,
            purchased: true,
            content_ready: true,
          };
        }
        if (scenario !== 'purchased' && scenario !== 'purchased-limited') {
          gift.catalog_access = scenario === 'included' ? 'included' : 'premium';
          gift.name = 'A very long personalized gift for someone special';
          gift.description = 'A special gift to share with your favorite person, wherever they are.';
          gift.cover = { url: location.origin + '/codea-con-horacio.jpg' };
          if (scenario === 'gallery') gift.thumbnail = { status: 'ready', url: location.origin + '/email-brand-gift.png' };
        }
        const nativeFetch = window.fetch.bind(window);
        window.__checkoutPostCount = 0;
        window.__purchaseOfferRequests = [];
        window.__usdQuoteFailureServed = false;
        window.__hostedAttemptStatus = 'pending';
        window.__culqiOpenCount = 0;
        window.__culqiCloseCount = 0;
        window.__failCulqiOpen = false;
        window.__uncertainCheckoutStart = false;
        window.CulqiCheckout = class {
          constructor(_publicKey, config) {
            this.config = config;
            window.__culqiInstance = this;
          }
          open() {
            window.__culqiOpenCount++;
            if (window.__failCulqiOpen) throw new Error('Culqi Checkout could not be opened.');
          }
          close() {
            window.__culqiCloseCount++;
          }
        };
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=template-layout-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/auth/me' && fixture.has('guest')) return reply({ message: 'Unauthenticated' }, 401);
          if (path === '/api/v1/auth/me') return reply({ data: { id: 91, name: 'Buyer', permissions: {} } });
          if (path === '/api/v1/workspace/overview') return reply({ data: {
            profile: { plan: 'free', roles: [] }, metrics: {}, capabilities: {},
          }});
          if (path === '/api/v1/workspace/purchases') return reply({ data: [], meta: {
            total: 0, current_page: 1, last_page: 1, from: null, to: null,
          }});
          if (path === '/api/v1/categories') return reply({ data: [] });
          if (path === '/api/v1/tags') return reply({ data: [] });
          if (path === '/api/v1/plans/availability') return reply({ available: false });
          if (path === '/api/v1/templates/purchased-gift') return reply({ data: gift });
          if (path === '/api/v1/templates') return reply({ data: [], meta: {
            total: 0, current_page: 1, last_page: 1, from: null, to: null,
          }});
          if (path === '/api/v1/templates/purchased-gift/experience' && scenario === 'error')
            return reply({ message: 'Fixture unavailable' }, 503);
          if (path === '/api/v1/templates/purchased-gift/experience') return reply({ data: {
            template: gift,
            template_features: [], plans: [],
          }});
          if (path === '/api/v1/individual-products') return reply({ data: [{
            id: 701,
            key: 'duration-30-days',
            product_type: 'page_package',
            name: '30 days',
            is_recommended: true,
            commercially_available: true,
            price_state: 'confirmed',
            prices: [
              { id: 7011, currency: 'PEN', amount_minor: 590, billing_mode: 'one_time', version: 1 },
              { id: 7012, currency: 'USD', amount_minor: 199, billing_mode: 'one_time', version: 1 },
            ],
          }, ...(scenario === 'quote-refresh-slow' ? [{
            id: 703,
            key: 'duration-365-days',
            product_type: 'page_package',
            name: '365 days',
            is_recommended: false,
            commercially_available: true,
            price_state: 'confirmed',
            prices: [
              { id: 7031, currency: 'PEN', amount_minor: 1290, billing_mode: 'one_time', version: 1 },
              { id: 7032, currency: 'USD', amount_minor: 399, billing_mode: 'one_time', version: 1 },
            ],
          }] : []), {
            id: 702,
            key: scenario === 'music-addon-configured' ? 'music_addon' : 'music-addon',
            product_type: 'page_addon',
            name: 'Custom music',
            commercially_available: true,
            price_state: addonPriceMissing ? 'pending' : 'confirmed',
            prices: addonPriceMissing || scenario === 'music-addon-configured'
              ? []
              : [
                  { id: 7021, currency: 'PEN', amount_minor: 250, billing_mode: 'one_time', version: 1 },
                  { id: 7022, currency: 'USD', amount_minor: 250, billing_mode: 'one_time', version: 1 },
                ],
          }] });
          if (path === '/api/v1/templates/purchased-gift/purchase-offers') {
            const selectedCurrency = url.searchParams.get('selected_currency') || currency;
            const selectedAddonIds = url.searchParams.getAll('selected_addon_product_ids[]').map(Number);
            const durationPackage = {
              id: 701,
              key: 'duration-30-days',
              product_type: 'page_package',
              validity_days: 30,
              is_permanent: false,
            };
            const annualDurationPackage = {
              id: 703,
              key: 'duration-365-days',
              product_type: 'page_package',
              validity_days: 365,
              is_permanent: false,
            };
            const offeredDurationPackages = scenario === 'quote-refresh-slow'
              ? [durationPackage, annualDurationPackage]
              : [durationPackage];
            const durationSnapshot = {
              key: 'page_duration_package',
              assignment_type: 'optional',
              optional_product_id: 701,
              optional_product: durationPackage,
            };
            const benefitRows = [{
              key: 'music_enabled',
              label: 'Música personalizable',
              label_en: 'Customizable music',
              assignment_type: 'optional',
              optional_product_id: 702,
              optional_product: {
                id: 702,
                key: scenario === 'music-addon-configured' ? 'music_addon' : 'music-addon',
                name: 'Custom music',
                product_type: 'page_addon',
                amount_minor: scenario === 'music-addon-configured' ? 350 : 250,
                currency: selectedCurrency,
                version: 1,
              },
            }];
            const paymentMethods = zeroBase || scenario === 'unavailable'
                ? []
                : scenario === 'hosted-mercadopago-paypal'
                  ? [
                      { key: 'card', provider: 'mercadopago' },
                      { key: 'paypal', provider: 'paypal' },
                    ]
                  : ['hosted-mercadopago', 'hosted-mercadopago-usd', 'hosted-state', 'hosted-failure'].includes(scenario)
                  ? [{ key: 'card', provider: 'mercadopago' }]
                  : scenario === 'yape-direct'
                    ? [{ key: 'yape', provider: 'mercadopago' }]
                    : scenario === 'culqi-inline'
                      ? [
                          { key: 'card', provider: 'culqi' },
                          { key: 'card', provider: 'mercadopago' },
                        ]
                    : selectedCurrency === 'USD'
                      ? [{ key: 'paypal', provider: 'paypal' }]
                      : [{ key: 'card', provider: 'culqi' }];
            const offer = (price, selectDuration) => ({
              template_price_id: price.id,
              base_amount_minor: zeroBase ? 0 : 1000,
              amount_minor:
                (zeroBase ? 0 : 1000) +
                (selectDuration
                  ? selectedAddonIds.reduce(
                      (total, id) =>
                        total +
                        (id === 702 ? (scenario === 'music-addon-configured' ? 350 : 250) : 0),
                      0,
                    )
                  : 0),
              currency: price.currency,
              offer_version: '${'a'.repeat(64)}',
              rights: { customize: true, publish: true, download: true },
              benefits: benefitRows,
              included_benefit_snapshot: scenario === 'included' ? [{
                key: 'music_enabled',
                assignment_type: 'included',
                value: true,
              }] : [],
              duration_packages: offeredDurationPackages,
              selected_addon_snapshot: selectDuration
                ? [
                    ...benefitRows.filter((benefit) => selectedAddonIds.includes(benefit.optional_product_id)),
                    ...(selectedAddonIds.includes(701) ? [durationSnapshot] : []),
                    ...(selectedAddonIds.includes(703) ? [{
                      ...durationSnapshot,
                      optional_product_id: 703,
                      optional_product: annualDurationPackage,
                    }] : []),
                  ]
                : [],
              selected_addon_product_ids: selectDuration ? selectedAddonIds : [],
              payment_methods: paymentMethods,
            });
            window.__purchaseOfferRequests.push({
              selectedCurrency,
              selectedAddonIds,
              selectedLocale: document.documentElement.lang,
            });
            const purchaseOfferResponse = { data: {
              purchase_offers: gift.prices.map((price) => offer(
                price,
                price.currency === selectedCurrency,
              )),
            }};
            if (scenario === 'currency-slow' && selectedCurrency === 'USD') {
              return new Promise((resolve) => setTimeout(() => resolve(reply(purchaseOfferResponse)), 1800));
            }
            if (
              scenario === 'currency-failure' &&
              selectedCurrency === 'USD' &&
              !window.__usdQuoteFailureServed
            ) {
              window.__usdQuoteFailureServed = true;
              return reply({ message: 'The USD offer could not be confirmed.' }, 503);
            }
            if (
              scenario === 'currency-failure' &&
              selectedCurrency === 'USD' &&
              window.__usdQuoteFailureServed
            ) {
              return new Promise((resolve) =>
                setTimeout(() => resolve(reply(purchaseOfferResponse)), 450),
              );
            }
            if (scenario === 'quote-refresh-slow' && window.__purchaseOfferRequests.length > 1) {
              return new Promise((resolve) =>
                setTimeout(() => resolve(reply(purchaseOfferResponse)), 450),
              );
            }
            return reply(purchaseOfferResponse);
          }
          if (path.endsWith('/attempts') && method === 'POST') {
            window.__checkoutPostCount++;
            if (scenario === 'culqi-inline') {
              if (window.__uncertainCheckoutStart) return Promise.reject(new TypeError('Failed to fetch'));
              const body = JSON.parse(options[0]?.body || '{}');
              return reply({
                uuid: '00000000-0000-4000-8000-000000000091',
                template_id: 91,
                template_price_id: 501,
                idempotency_key: body.idempotency_key,
                status: 'pending',
                amount_minor: 1000,
                currency: 'PEN',
                provider: 'culqi',
                payment_method: body.payment_method,
                purchase_confirmed: false,
              });
            }
            if (['hosted-state', 'hosted-failure'].includes(scenario)) {
              const body = JSON.parse(options[0]?.body || '{}');
              if (scenario === 'hosted-failure' && window.__checkoutPostCount === 1)
                return reply({ message: 'The payment service is temporarily unavailable.' }, 503);
              const response = {
                uuid: '00000000-0000-4000-8000-000000000001',
                template_id: 91,
                template_price_id: 501,
                idempotency_key: body.idempotency_key,
                status: 'pending',
                amount_minor: 1000,
                currency: 'PEN',
                provider: 'mercadopago',
                payment_method: 'card',
                environment: scenario === 'hosted-state' ? 'live' : 'test',
                approval_url: 'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=' +
                  (scenario === 'hosted-state' ? 'ORD' : 'ORDTST') + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
                purchase_confirmed: false,
                preference_retry_available: false,
              };
              if (window.__holdCheckoutStart) {
                return new Promise((resolve) => {
                  window.__releaseCheckoutStart = () => {
                    window.__holdCheckoutStart = false;
                    resolve(reply(response));
                  };
                });
              }
              return reply(response);
            }
            return reply({ message: 'The purchased template must not start another payment.' }, 422);
          }
          if (path.endsWith('/attempts/by-idempotency-key'))
            return reply({ found: false, attempt: null });
          if (
            ['hosted-state', 'hosted-failure'].includes(scenario) &&
            path === '/api/v1/template-checkout/attempts/00000000-0000-4000-8000-000000000001'
          ) {
            return reply({
              uuid: '00000000-0000-4000-8000-000000000001',
              template_id: 91,
              template_price_id: 501,
              idempotency_key: 'template-layout-test',
              status: window.__hostedAttemptStatus,
              amount_minor: 1000,
              currency: 'PEN',
              provider: 'mercadopago',
              payment_method: 'card',
              environment: scenario === 'hosted-state' ? 'live' : 'test',
              approval_url: 'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=' +
                (scenario === 'hosted-state' ? 'ORD' : 'ORDTST') + 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
              purchase_confirmed: window.__hostedAttemptStatus === 'succeeded',
              preference_retry_available: false,
            });
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', { url: origin + '/catalog?template=purchased-gift' })

    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.experience-hero h1')?.textContent.includes('Purchased gift')",
        ),
      'purchased template details',
    )
    const illustrationWidths = await evaluate(`Promise.all(
      [...document.querySelectorAll('.experience-gift-decoration, .experience-enjoy-box')].map((image) => {
        image.loading = 'eager'
        return image.decode().then(() => image.naturalWidth)
      }),
    )`)
    assert.deepEqual(illustrationWidths, [1312, 1536])

    const details = await evaluate(`(() => ({
      seal: document.querySelector('.template-experience-access-badge')?.innerText.trim(),
      calloutButtons: [...document.querySelectorAll('.experience-purchased-copy button')].map((button) => button.innerText.trim()),
      title: document.querySelector('.experience-purchased-copy h2')?.textContent.trim(),
      enabled: document.querySelector('.experience-purchased-enabled')?.textContent.trim(),
      methods: document.querySelectorAll('.template-purchase-methods, .individual-license-list').length,
      includesIllustration: document.querySelector('.experience-gift-decoration')?.getAttribute('src'),
      includesObjectFit: getComputedStyle(document.querySelector('.experience-gift-decoration')).objectFit,
      giftIllustration: document.querySelector('.experience-purchased-visual img')?.getAttribute('src'),
      purchasedBadgeIsFirst: document.querySelector('.experience-purchased-card')?.firstElementChild
        ?.classList.contains('template-experience-access-badge'),
      giftWidth: document.querySelector('.experience-purchased-visual img')
        ? Number.parseFloat(getComputedStyle(document.querySelector('.experience-purchased-visual img')).width)
        : null,
      accessCardHeight: document.querySelector('.experience-purchased-card')
        ? document.querySelector('.experience-purchased-card').getBoundingClientRect().height
        : null,
      accessCardMinHeight: document.querySelector('.experience-purchased-card')
        ? getComputedStyle(document.querySelector('.experience-purchased-card')).minHeight
        : null,
      giftAnimation: document.querySelector('.experience-purchased-visual img')
        ? getComputedStyle(document.querySelector('.experience-purchased-visual img')).animationName
        : null,
      enjoyArtAnimation: document.querySelector('.experience-enjoy-box')
        ? getComputedStyle(document.querySelector('.experience-enjoy-box')).animationName
        : null,
      enjoyIllustration: document.querySelector('.experience-enjoy-box')?.getAttribute('src'),
      enjoyObjectFit: getComputedStyle(document.querySelector('.experience-enjoy-box')).objectFit,
      legacyEnjoyDecorations: document.querySelectorAll('.experience-enjoy-ribbon, .experience-enjoy-sparkle').length,
      enjoyNumberCount: document.querySelectorAll('.experience-enjoy-step .experience-step-icon > span').length,
      connectors: document.querySelectorAll('.experience-enjoy-connector').length,
      connectorWidth: document.querySelector('.experience-enjoy-connector')
        ? document.querySelector('.experience-enjoy-connector').getBoundingClientRect().width
        : 0,
      stepLabels: [...document.querySelectorAll('.experience-steps--purchased .experience-enjoy-step strong')].map((node) => node.textContent.trim()),
      features: [...document.querySelectorAll('.experience-highlights strong')].map((node) => node.textContent.trim()),
      purchasePostCount: window.__checkoutPostCount,
    }))()`)
    assert.equal(details.seal, 'Comprado')
    assert.deepEqual(details.calloutButtons, ['Ir a Mis compras'])
    assert.equal(details.title, '¡Ya tienes acceso!')
    assert.equal(details.enabled, 'Acceso habilitado')
    assert.equal(details.includesIllustration, '/gift-detail/gift-box-includes.webp')
    assert.equal(details.includesObjectFit, 'contain')
    assert.equal(details.giftIllustration, '/gift-detail/open-gift-box.webp')
    assert.equal(details.purchasedBadgeIsFirst, true)
    assert.ok(details.giftWidth <= 180)
    assert.equal(details.accessCardMinHeight, '0px')
    assert.ok(details.accessCardHeight < 450)
    assert.equal(details.giftAnimation, 'none')
    assert.equal(details.enjoyArtAnimation, 'none')
    assert.equal(details.enjoyIllustration, '/gift-detail/gift-enjoy-composition.webp')
    assert.equal(details.enjoyObjectFit, 'contain')
    assert.equal(details.legacyEnjoyDecorations, 0)
    assert.equal(details.enjoyNumberCount, 0)
    assert.equal(details.connectors, 2)
    assert.ok(details.connectorWidth >= 20)
    assert.deepEqual(details.stepLabels, ['Abre', 'Personaliza', 'Comparte'])
    assert.equal(details.features.length, 3)
    assert.equal(details.methods, 0)
    assert.equal(details.purchasePostCount, 0)

    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=purchased-limited',
    })
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.experience-purchased-card') && document.querySelector('.experience-steps--purchased'))",
        ),
      'purchased rights are rendered from the authenticated catalog payload',
    )
    const limitedAccess = await evaluate(`(() => ({
      features: document.querySelectorAll('.experience-highlights li').length,
      steps: [...document.querySelectorAll('.experience-steps--purchased .experience-enjoy-step strong')].map((node) => node.textContent.trim()),
    }))()`)
    assert.equal(limitedAccess.features, 1)
    assert.deepEqual(limitedAccess.steps, ['Abre'])

    await evaluate("document.querySelector('.experience-purchased-copy button').click()")
    await waitFor(
      () => evaluate("location.pathname === '/dashboard/purchases'"),
      'purchased gift action opens My purchases',
    )

    const captures = process.env.GIFT_DETAIL_CAPTURES
    if (captures) await mkdir(captures, { recursive: true })
    for (const [width, theme, locale] of [
      [1440, 'light', 'es'],
      [1024, 'dark', 'en'],
      [768, 'light', 'es'],
      [430, 'dark', 'en'],
      [390, 'light', 'es'],
      [375, 'dark', 'en'],
      [320, 'light', 'es'],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      })
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario: 'purchased', theme, locale }),
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.experience-purchased-card'))"),
        'purchased access state at ' + width,
      )
      const enjoymentImageLoaded = await evaluate(`(() => {
        const image = document.querySelector('.experience-enjoy-box')
        image.loading = 'eager'
        image.scrollIntoView({ block: 'center' })
        return image.decode().then(() => image.naturalWidth > 0)
      })()`)
      assert.equal(enjoymentImageLoaded, true)
      const purchasedLayout = await evaluate(`(() => ({
        viewport: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        hasPurchase: Boolean(document.querySelector('.experience-purchase-price, .experience-payment-labels, #individual-license')),
        accessCard: (() => {
          const card = document.querySelector('.experience-purchased-card');
          const style = getComputedStyle(card);
          const children = [...card.children];
          const naturalHeight = children.reduce((sum, child) => sum + child.getBoundingClientRect().height, 0)
            + Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
            + Number.parseFloat(style.borderTopWidth) + Number.parseFloat(style.borderBottomWidth)
            + Number.parseFloat(style.rowGap) * Math.max(0, children.length - 1);
          return {
            height: card.getBoundingClientRect().height,
            minHeight: style.minHeight,
            naturalHeight,
          };
        })(),
        theme: document.documentElement.getAttribute('data-theme'),
        hasEnjoySteps: document.querySelectorAll('.experience-steps--purchased .experience-enjoy-step').length,
        sectionColumns: getComputedStyle(document.querySelector('.experience-steps--purchased')).gridTemplateColumns.split(' ').length,
        introDisplay: getComputedStyle(document.querySelector('.experience-enjoy-intro')).display,
        introColumns: getComputedStyle(document.querySelector('.experience-enjoy-intro')).gridTemplateColumns.split(' ').length,
        introChildren: [...document.querySelector('.experience-enjoy-intro').children].map((node) => node.className),
        decorativeSparkle: Boolean(document.querySelector('.experience-enjoy-heading-sparkle')),
        illustrationObjectFit: getComputedStyle(document.querySelector('.experience-enjoy-box')).objectFit,
        artCentered: (() => {
          const intro = document.querySelector('.experience-enjoy-intro').getBoundingClientRect();
          const art = document.querySelector('.experience-enjoy-art').getBoundingClientRect();
          return Math.abs((intro.left + intro.right) / 2 - (art.left + art.right) / 2) < 2;
        })(),
        verticalDivider: getComputedStyle(document.querySelector('.experience-enjoy-intro')).borderInlineEndStyle !== 'none',
        horizontalDivider: getComputedStyle(document.querySelector('.experience-enjoy-intro')).borderBottomStyle !== 'none',
        stepColumns: getComputedStyle(document.querySelector('.experience-enjoy-steps')).gridTemplateColumns.split(' ').length,
        stepTextFits: [...document.querySelectorAll('.experience-enjoy-step > div')].every((node) => node.scrollWidth <= node.clientWidth + 1),
        firstStep: (() => {
          const step = document.querySelector('.experience-enjoy-step');
          const icon = step.querySelector('.experience-step-icon').getBoundingClientRect();
          const copy = step.querySelector(':scope > div').getBoundingClientRect();
          return {
            display: getComputedStyle(step).display,
            textAlign: getComputedStyle(step).textAlign,
            iconLeft: icon.left,
            copyLeft: copy.left,
            iconRight: icon.right,
          };
        })(),
      }))()`)
      assert.ok(purchasedLayout.documentWidth <= purchasedLayout.viewport)
      assert.equal(purchasedLayout.hasPurchase, false)
      assert.equal(purchasedLayout.accessCard.minHeight, '0px')
      assert.ok(
        Math.abs(purchasedLayout.accessCard.height - purchasedLayout.accessCard.naturalHeight) <= 1,
      )
      if (width === 1440 || width === 390) assert.ok(purchasedLayout.accessCard.height < 450)
      assert.equal(purchasedLayout.hasEnjoySteps, 3)
      assert.equal(purchasedLayout.sectionColumns, width > 1080 ? 2 : 1)
      assert.equal(purchasedLayout.stepColumns, width >= 390 ? 3 : 1)
      assert.equal(purchasedLayout.stepTextFits, true)
      assert.equal(purchasedLayout.decorativeSparkle, true)
      assert.equal(purchasedLayout.illustrationObjectFit, 'contain')
      if (width <= 700) {
        assert.equal(purchasedLayout.introDisplay, 'flex')
        assert.deepEqual(purchasedLayout.introChildren, [
          'experience-enjoy-art',
          'experience-enjoy-copy',
        ])
        assert.equal(purchasedLayout.artCentered, true)
        assert.equal(purchasedLayout.verticalDivider, false)
        assert.equal(purchasedLayout.horizontalDivider, true)
      } else if (width <= 1080) {
        assert.equal(purchasedLayout.introColumns, 2)
        assert.equal(purchasedLayout.verticalDivider, false)
        assert.equal(purchasedLayout.horizontalDivider, true)
      } else {
        assert.equal(purchasedLayout.introColumns, 2)
        assert.equal(purchasedLayout.verticalDivider, true)
        assert.equal(purchasedLayout.horizontalDivider, false)
      }
      if (width < 390) {
        assert.equal(purchasedLayout.firstStep.display, 'grid')
        assert.equal(purchasedLayout.firstStep.textAlign, 'start')
        assert.ok(purchasedLayout.firstStep.copyLeft >= purchasedLayout.firstStep.iconRight)
      }
      if (captures) {
        if (width === 1440 || width === 390) {
          const cardClip = await evaluate(`(() => {
            const card = document.querySelector('.experience-purchased-card');
            card.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
            const { x, top, width, height } = card.getBoundingClientRect();
            return { x, y: top + scrollY, width, height, scale: 1 }
          })()`)
          const { data: cardData } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
            clip: cardClip,
          })
          await writeFile(
            join(
              captures,
              width === 1440 ? 'purchased-card-desktop.png' : 'purchased-card-mobile.png',
            ),
            Buffer.from(cardData, 'base64'),
          )
        }
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.experience-steps--purchased').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(captures, 'enjoy-' + theme + '-' + locale + '-' + width + '.png'),
          Buffer.from(data, 'base64'),
        )
      }
    }

    for (const [index, width] of [1920, 1440, 1280, 1024, 768, 430, 390, 375, 320].entries()) {
      const theme = index % 2 ? 'dark' : 'light'
      const currency = index % 2 ? 'USD' : 'PEN'
      const locale = index % 2 ? 'en' : 'es'
      const scenario = index % 3 === 0 || width === 1440 ? 'gallery' : 'single'
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
      })
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario, theme, currency, locale }) +
          (index % 2 && width !== 1440 && width !== 430 ? '&guest' : ''),
      })
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('.experience-safe-payment') && document.querySelector('.experience-art img')?.naturalWidth)",
          ),
        'purchase summary at ' + width,
      )
      const layout = await evaluate(`(() => ({
        viewport: innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        columns: getComputedStyle(document.querySelector('.experience-hero')).gridTemplateColumns.split(' ').length,
        images: document.querySelectorAll('.public-template-artwork-gallery button').length,
        providers: [...document.querySelectorAll('.experience-payment-labels li')].map(item => item.dataset.brand),
        cardsAccepted: document.querySelector('.experience-cards-accepted')?.textContent.trim() || null,
        compareInline: Boolean(document.querySelector('.plan-picker, .plan-benefits-section')),
        steps: document.querySelectorAll('.experience-steps li').length,
      }))()`)
      assert.ok(layout.documentWidth <= layout.viewport, 'overflow at ' + width)
      assert.equal(layout.columns, width > 1080 ? 3 : width > 700 ? 2 : 1)
      assert.equal(layout.images, scenario === 'gallery' ? 2 : 0)
      assert.deepEqual(layout.providers, currency === 'USD' ? ['paypal'] : [])
      assert.equal(layout.cardsAccepted, currency === 'PEN' ? 'Tarjetas de crédito y débito' : null)
      assert.equal(layout.compareInline, false)
      assert.equal(layout.steps, 3)
      if (theme === 'dark' && (width === 1440 || width === 430)) {
        const purchaseButtonStyle = await evaluate(`(() => {
          const button = document.querySelector('.experience-purchase-callout button')
          const style = getComputedStyle(button)
          return {
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            color: style.color,
          }
        })()`)
        assert.match(purchaseButtonStyle.backgroundImage, /linear-gradient/)
        assert.notEqual(purchaseButtonStyle.backgroundColor, 'rgb(255, 255, 255)')
        assert.equal(purchaseButtonStyle.color, 'rgb(255, 255, 255)')
        const buttonPoint = await evaluate(`(() => {
          const { x, y, width, height } = document
            .querySelector('.experience-purchase-callout button')
            .getBoundingClientRect()
          return { x: x + width / 2, y: y + height / 2 }
        })()`)
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: buttonPoint.x,
          y: buttonPoint.y,
        })
        const purchaseButtonHoverStyle = await evaluate(`(() => {
          const style = getComputedStyle(document.querySelector('.experience-purchase-callout button'))
          return {
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            color: style.color,
          }
        })()`)
        assert.match(purchaseButtonHoverStyle.backgroundImage, /linear-gradient/)
        assert.notEqual(purchaseButtonHoverStyle.backgroundColor, 'rgb(255, 255, 255)')
        assert.equal(purchaseButtonHoverStyle.color, 'rgb(255, 255, 255)')
        if (captures) {
          const clip = await evaluate(`(() => {
            const { x, y, width, height } = document
              .querySelector('.experience-purchase-callout button')
              .getBoundingClientRect()
            return { x, y: y + scrollY, width, height, scale: 1 }
          })()`)
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
            clip,
          })
          await writeFile(
            join(
              captures,
              `purchase-button-dark-hover-${width === 430 ? 'mobile' : 'desktop'}.png`,
            ),
            Buffer.from(data, 'base64'),
          )
        }
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 0 })
      }
      assert.equal(
        await evaluate("document.querySelectorAll('.experience-purchase-price').length"),
        1,
      )
      assert.equal(
        await evaluate(
          "document.querySelector('.experience-commerce > .experience-legal') !== null",
        ),
        false,
      )
      if ([1920, 1440, 430, 390].includes(width)) {
        assert.equal(
          await evaluate("getComputedStyle(document.querySelector('#individual-license')).display"),
          'none',
        )
        const button =
          width === 390 ? '.experience-mobile-buy' : '.experience-purchase-callout button'
        await evaluate('document.querySelector(' + JSON.stringify(button) + ').click()')
        await waitFor(
          () => evaluate("Boolean(document.activeElement?.closest('#inline-template-checkout'))"),
          'focused checkout',
        )
        assert.equal(
          await evaluate(
            "document.querySelector('.experience-commerce #individual-license') !== null",
          ),
          true,
        )
        assert.equal(await evaluate('window.__checkoutPostCount'), 0)
        assert.ok(
          await evaluate(
            "document.querySelector('.experience-purchase-total')?.textContent.includes('10.00')",
          ),
          `the confirmed template price remains the total at ${width}px`,
        )
        if (width === 1920) {
          assert.equal(
            await evaluate("document.querySelector('.template-offer-packages') !== null"),
            false,
            'a single duration is applied without displaying a choice selector',
          )
          assert.equal(
            await evaluate("document.querySelector('.template-purchase-summary') !== null"),
            false,
            'without optional extras, only the confirmed total is shown',
          )
          if (captures) {
            const fullClip = await evaluate(`(() => {
              const { x, top, width, height } = document.querySelector('.template-experience').getBoundingClientRect()
              return { x, y: top + scrollY, width, height, scale: 1 }
            })()`)
            const fullPage = await send('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: true,
              clip: fullClip,
            })
            await writeFile(
              join(captures, 'purchase-total-no-extras-desktop-full.png'),
              Buffer.from(fullPage.data, 'base64'),
            )
            const commerceClip = await evaluate(`(() => {
              const { x, top, width, height } = document.querySelector('.experience-commerce').getBoundingClientRect()
              return { x, y: top + scrollY, width, height, scale: 1 }
            })()`)
            const { data } = await send('Page.captureScreenshot', {
              format: 'png',
              captureBeyondViewport: true,
              clip: commerceClip,
            })
            await writeFile(
              join(captures, 'purchase-total-no-extras-desktop.png'),
              Buffer.from(data, 'base64'),
            )
          }
          const readSummary = () =>
            evaluate(`(() => ({
            lineAmounts: [...document.querySelectorAll(
              '.template-purchase-summary__row:not(.template-purchase-summary__row--total) dd',
            )].map((node) => node.textContent.trim()),
            total: document.querySelector('.template-purchase-summary__row--total dd')
              ?.textContent.trim() || null,
          }))()`)
          await evaluate(
            "document.querySelector('.template-offer-extras input[type=checkbox]').click()",
          )
          await waitFor(
            () =>
              evaluate(
                "document.querySelector('.template-purchase-summary__row--total dd')?.textContent.includes('12.50')",
              ),
            'confirmed purchase summary with an extra',
          )
          assert.deepEqual(await readSummary(), {
            lineAmounts: ['S/ 10.00', 'S/ 2.50'],
            total: 'S/ 12.50',
          })
        } else if (width === 390 && captures) {
          const clip = await evaluate(`(() => {
            const { x, top, width, height } = document.querySelector('.experience-commerce').getBoundingClientRect()
            return { x, y: top + scrollY, width, height, scale: 1 }
          })()`)
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
            clip,
          })
          await writeFile(
            join(captures, 'purchase-total-no-extras-mobile.png'),
            Buffer.from(data, 'base64'),
          )
        }
        await evaluate("scrollTo({ top: 0, behavior: 'instant' })")
      }

      if (scenario === 'gallery') {
        await evaluate(
          "document.querySelectorAll('.public-template-artwork-gallery button')[1].click()",
        )
        assert.equal(
          await evaluate(
            "document.querySelector('.experience-art .public-template-artwork-trigger img').src.endsWith('/email-brand-gift.png')",
          ),
          true,
        )
        await evaluate(
          "document.querySelector('.experience-art .public-template-artwork-trigger').click()",
        )
        await waitFor(
          () => evaluate("!!document.querySelector('.public-template-artwork-viewer-image')"),
          'image viewer',
        )
        await send('Input.dispatchKeyEvent', {
          type: 'keyDown',
          key: 'Escape',
          code: 'Escape',
          windowsVirtualKeyCode: 27,
        })
        await waitFor(
          () => evaluate("!document.querySelector('.public-template-artwork-viewer-image')"),
          'viewer closed',
        )
        await evaluate("document.querySelector('.public-template-artwork-gallery button').click()")
      }
      if (captures && [1920, 1440, 1024, 768, 430, 390, 375, 320].includes(width)) {
        await evaluate('document.fonts.ready.then(() => true)')
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.template-experience').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(captures, 'detail-' + theme + '-' + width + '.png'),
          Buffer.from(data, 'base64'),
        )
      }
    }

    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=single&currency=PEN&locale=es&zero-base',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-purchase-price'))"),
      'zero-base template purchase options',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-purchase-summary') !== null"),
      false,
      'zero-base offers without extras show no unnecessary breakdown',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.experience-purchase-total')?.textContent.includes('0.00')",
      ),
      'a zero-price template has no duration surcharge',
    )
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('.template-purchase-methods button')].some(button => !button.disabled)",
      ),
      false,
      'a zero-value offer cannot start a payment',
    )

    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=unconfirmed-addon&currency=PEN&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-offer-addon input'))"),
      'optional add-on without a confirmed price',
    )
    await evaluate("document.querySelector('.template-offer-addon input').click()")
    await waitFor(
      () => evaluate("document.querySelectorAll('[role=alert]').length > 0"),
      'unconfirmed add-on rejection',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('.template-purchase-methods button:not([disabled])').length",
      ),
      0,
      'an add-on without a confirmed price cannot be included in a purchasable quote',
    )
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=music-addon-configured&currency=PEN&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'the template offer with a per-template music add-on price',
    )
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.template-offer-extras input[type=checkbox]')) && !document.querySelector('#individual-license')?.hidden",
        ),
      'the selectable music add-on despite having no global product price',
    )
    const initialMusicAddonState = await evaluate(`({
      key: window.__purchaseOfferRequests.at(-1)?.selectedAddonIds || [],
      total: document.querySelector('.experience-purchase-total')?.textContent || '',
    })`)
    assert.equal(initialMusicAddonState.key.includes(702), false)

    const musicAddonQuoteCount = await evaluate('window.__purchaseOfferRequests.length')
    await evaluate("document.querySelector('.template-offer-extras input[type=checkbox]').click()")
    await waitFor(
      () => evaluate(`window.__purchaseOfferRequests.length > ${musicAddonQuoteCount}`),
      'the updated quote for the configured music add-on',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-offer-extras input[type=checkbox]')?.checked === true && document.querySelector('.experience-purchase-total')?.textContent.includes('13.50')",
        ),
      'the add-on selection and its per-template price in the confirmed total',
    )
    assert.equal(
      await evaluate('window.__purchaseOfferRequests.at(-1)?.selectedAddonIds.includes(702)'),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('#individual-license [role=alert], .experience-purchase-callout [role=alert]') !== null",
      ),
      false,
    )

    for (const [scenario, currency, expectedBrands, cardsAccepted, locale = 'es'] of [
      ['hosted-mercadopago', 'PEN', ['mercadopago', 'yape'], 'Tarjetas de crédito y débito'],
      [
        'hosted-mercadopago-paypal',
        'PEN',
        ['mercadopago', 'yape', 'paypal'],
        'Tarjetas de crédito y débito',
      ],
      ['hosted-mercadopago-usd', 'USD', ['mercadopago'], 'Credit and debit cards', 'en'],
      ['yape-direct', 'PEN', ['mercadopago', 'yape'], null],
      ['single', 'USD', ['paypal'], null],
      ['single', 'PEN', [], 'Tarjetas de crédito y débito'],
    ]) {
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario, currency, locale }),
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
        'payment brands for ' + scenario + ' in ' + currency,
      )
      const paymentMethods = await evaluate(`(() => ({
        brands: [...document.querySelectorAll('.experience-payment-labels li')].map(item => item.dataset.brand),
        cardsAccepted: document.querySelector('.experience-cards-accepted')?.textContent.trim() || null,
      }))()`)
      assert.deepEqual(paymentMethods.brands, expectedBrands)
      assert.equal(paymentMethods.cardsAccepted, cardsAccepted)
      if (captures && scenario === 'hosted-mercadopago') {
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.experience-commerce').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(captures, 'payment-methods-mercadopago-pen.png'),
          Buffer.from(data, 'base64'),
        )
      }
    }

    const purchaseStateCaptures = process.env.TEMPLATE_PURCHASE_STATE_CAPTURES
    if (purchaseStateCaptures) await mkdir(purchaseStateCaptures, { recursive: true })
    for (const [width, motionPreference] of [
      [1280, 'no-preference'],
      [390, 'reduce'],
      [320, 'reduce'],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      await send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: motionPreference }],
      })
      await send('Page.navigate', {
        url: origin + '/catalog?template=purchased-gift&scenario=hosted-state&locale=es',
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
        'hosted purchase offer at ' + width,
      )
      await evaluate("document.querySelector('.experience-purchase-callout button').click()")
      await waitFor(
        () =>
          evaluate("Boolean(document.querySelector('.hosted-checkout__template-action--ready'))"),
        'hosted purchase action at ' + width,
      )
      await waitFor(
        () =>
          evaluate(
            "getComputedStyle(document.querySelector('.hosted-checkout__template-action')).opacity === '1'",
          ),
        'purchase action animation at ' + width,
      )
      const purchaseCalloutHeight = await evaluate(
        "document.querySelector('.experience-purchase-callout').getBoundingClientRect().height",
      )
      assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout, #individual-license .template-purchase-methods').length",
        ),
        0,
        'the lower purchase details do not add a second checkout button',
      )
      assert.equal(
        await evaluate(
          "document.querySelectorAll('.experience-purchase-callout .hosted-checkout').length",
        ),
        1,
      )
      assert.equal(
        await evaluate(
          "getComputedStyle(document.querySelector('.hosted-checkout__template-action')).minHeight",
        ),
        '0px',
      )
      assert.deepEqual(
        await evaluate(`(() => {
          const host = document.querySelector('.hosted-checkout')
          const action = document.querySelector('.hosted-checkout__template-action')
          return {
            duration: getComputedStyle(host).getPropertyValue('--hosted-checkout-state-duration').trim(),
            animationDuration: getComputedStyle(action).animationDuration,
          }
        })()`),
        motionPreference === 'reduce'
          ? { duration: '0ms', animationDuration: '0s' }
          : { duration: '160ms', animationDuration: '0.16s' },
      )

      await evaluate(`(() => {
        window.__holdCheckoutStart = true;
        const button = document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button');
        button.click();
        button.click();
      })()`)
      await waitFor(
        () => evaluate('window.__checkoutPostCount === 1'),
        'one request after rapid repeated clicks at ' + width,
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button')?.disabled === true",
          ),
        'the inline action to disable while preparing at ' + width,
      )
      assert.equal(await evaluate('window.__checkoutPostCount'), 1)
      if (purchaseStateCaptures && width !== 320) {
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(purchaseStateCaptures, 'purchase-preparing-' + width + 'px.png'),
          Buffer.from(data, 'base64'),
        )
      }
      await evaluate('window.__releaseCheckoutStart()')
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-callout .hosted-checkout__next-step')?.textContent.includes('Todo listo para pagar') && window.__checkoutPostCount === 1",
          ),
        'Mercado Pago attempt state at ' + width,
      )
      assert.equal(
        await evaluate("document.querySelector('.hosted-checkout__template-actions a')?.href"),
        'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',
      )
      assert.equal(
        await evaluate(`(() => {
          const callout = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
          return [...document.querySelectorAll('.hosted-checkout__next-step, .hosted-checkout__template-actions .p-button')]
            .every(element => element.getBoundingClientRect().right <= callout.right + 1)
        })()`),
        true,
        'payment status and actions fit the purchase callout at ' + width,
      )
      if (purchaseStateCaptures && width !== 320) {
        await waitFor(
          () =>
            evaluate(
              "getComputedStyle(document.querySelector('.hosted-checkout__template-action--attempt')).opacity === '1'",
            ),
          'Mercado Pago attempt animation at ' + width,
        )
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(purchaseStateCaptures, 'mercadopago-live-ready-' + width + 'px.png'),
          Buffer.from(data, 'base64'),
        )
      }
      assert.equal(
        await evaluate(
          "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready') === null",
        ),
        true,
        'the purchase action is replaced in place after starting Mercado Pago',
      )
      assert.ok(
        (await evaluate(
          "document.querySelector('.experience-purchase-callout').getBoundingClientRect().height",
        )) <
          purchaseCalloutHeight + 180,
        `the inline action should not reserve a large blank area at ${width}px`,
      )
      assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout, #individual-license .template-purchase-methods').length",
        ),
        0,
      )

      await evaluate(
        "window.__hostedAttemptStatus = 'succeeded'; document.querySelector('.experience-purchase-callout .hosted-checkout__template-actions button').click()",
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.hosted-checkout__template-action--confirmed [role=status]')?.textContent.includes('El pago está confirmado')",
          ),
        'confirmed payment state at ' + width,
      )
      assert.equal(
        await evaluate(
          "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--attempt') === null",
        ),
        true,
        'the Mercado Pago attempt message is replaced by confirmation in place',
      )
      assert.equal(await evaluate('window.__checkoutPostCount'), 1)
      await waitFor(
        () =>
          evaluate(
            "getComputedStyle(document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--confirmed')).opacity === '1'",
          ),
        'purchase state animation at ' + width,
      )

      if (purchaseStateCaptures) {
        const clip = await evaluate(`(() => {
          const { x, top, width, height } = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
          return { x, y: top + scrollY, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
          clip,
        })
        await writeFile(
          join(purchaseStateCaptures, 'purchase-confirmed-' + width + 'px.png'),
          Buffer.from(data, 'base64'),
        )
      }
    }

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=hosted-mercadopago-paypal&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'the multiple-provider purchase offer',
    )
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'#inline-template-checkout select[aria-label="Medio de pago"]\'))',
        ),
      'the provider selector next to the inline checkout',
    )
    assert.match(
      await evaluate(
        "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button').innerText",
      ),
      /Mercado Pago/,
    )
    await evaluate(`(() => {
      const selector = document.querySelector('#inline-template-checkout select[aria-label="Medio de pago"]');
      selector.value = 'paypal';
      selector.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button')?.innerText.includes('PayPal')",
        ),
      'the continuation label to follow the selected provider',
    )
    const mobileProviderLayout = await evaluate(`(() => {
      const selector = document.querySelector('#inline-template-checkout select[aria-label="Medio de pago"]').getBoundingClientRect();
      const button = document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button').getBoundingClientRect();
      return {
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        selectorRight: selector.right,
        buttonLeft: button.left,
        sameRow: Math.abs(selector.top - button.top) < 12,
        lowerCheckoutButtonCount: document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout, #individual-license .template-purchase-methods').length,
      };
    })()`)
    assert.ok(mobileProviderLayout.document <= mobileProviderLayout.viewport)
    assert.ok(mobileProviderLayout.selectorRight <= mobileProviderLayout.buttonLeft + 1)
    assert.equal(mobileProviderLayout.sameRow, true)
    assert.equal(mobileProviderLayout.lowerCheckoutButtonCount, 0)
    if (purchaseStateCaptures) {
      const clip = await evaluate(`(() => {
        const { x, top, width, height } = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
        return { x, y: top + scrollY, width, height, scale: 1 }
      })()`)
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip,
      })
      await writeFile(
        join(purchaseStateCaptures, 'purchase-provider-selector-mobile.png'),
        Buffer.from(data, 'base64'),
      )
    }

    const captureInlineCulqiState = async (filename) => {
      if (!purchaseStateCaptures) return
      const clip = await evaluate(`(() => {
        const { x, top, width, height } = document.querySelector('.experience-purchase-callout').getBoundingClientRect()
        return { x, y: top + scrollY, width, height, scale: 1 }
      })()`)
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip,
      })
      await writeFile(join(purchaseStateCaptures, filename), Buffer.from(data, 'base64'))
    }
    const verifyInlineCulqiAtWidth = async (width) => {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 844,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      await send('Page.navigate', {
        url: origin + '/catalog?template=purchased-gift&scenario=culqi-inline&locale=es',
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
        'Culqi inline offer at ' + width,
      )
      await evaluate("document.querySelector('.experience-purchase-callout button').click()")
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#inline-template-checkout select'))"),
        'Culqi provider selector at ' + width,
      )
      assert.match(
        await evaluate(
          "document.querySelector('#individual-license-title')?.textContent.trim() || ''",
        ),
        /configura tu compra/i,
      )
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout, #individual-license .template-purchase-methods').length",
        ),
        0,
      )
      if (width === 390)
        await captureElement('#individual-license', 'inline-culqi-options-390px.png')
      await evaluate(`(() => {
        window.__failCulqiOpen = true;
        document.querySelector('#inline-template-checkout button').click();
      })()`)
      await waitFor(
        () =>
          evaluate(
            "window.__culqiOpenCount === 1 && document.querySelector('#inline-template-checkout select')?.disabled === false",
          ),
        'Culqi setup failure unlocks the selector at ' + width,
      )
      assert.equal(await evaluate('window.__checkoutPostCount'), 0)
      await evaluate(`(() => {
        window.__failCulqiOpen = false;
        document.querySelector('#inline-template-checkout button').click();
      })()`)
      await waitFor(
        () =>
          evaluate(
            "window.__culqiOpenCount === 2 && [...document.querySelectorAll('#inline-template-checkout button')].some(button => button.textContent.includes('Cancelar pago con tarjeta')) && document.querySelector('#inline-template-checkout select')?.disabled === true",
          ),
        'the cancellable Culqi form locks only the selector at ' + width,
      )
      const responsiveLayout = await evaluate(`(() => ({
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        callout: document.querySelector('.experience-purchase-callout').getBoundingClientRect().height,
        selector: document.querySelector('#inline-template-checkout select')?.getBoundingClientRect().right,
      }))()`)
      assert.ok(responsiveLayout.document <= responsiveLayout.viewport)
      assert.ok(responsiveLayout.callout > 0)
      assert.ok(responsiveLayout.selector <= responsiveLayout.viewport)
      await captureInlineCulqiState('culqi-card-tokenizing-' + width + 'px.png')
      const closesBeforeCancel = await evaluate('window.__culqiCloseCount')
      await evaluate(`(() => {
        [...document.querySelectorAll('#inline-template-checkout button')]
          .find(button => button.textContent.includes('Cancelar pago con tarjeta'))
          .click();
      })()`)
      await waitFor(
        () =>
          evaluate(
            'window.__culqiCloseCount > ' +
              closesBeforeCancel +
              " && document.querySelector('#inline-template-checkout select')?.disabled === false",
          ),
        'cancelling the Culqi form unlocks selection at ' + width,
      )
      assert.equal(await evaluate('window.__checkoutPostCount'), 0)
    }
    await verifyInlineCulqiAtWidth(1280)
    await verifyInlineCulqiAtWidth(390)

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 1050,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=culqi-inline&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'Culqi uncertain-result offer',
    )
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#inline-template-checkout select'))"),
      'Culqi provider selector before submission',
    )
    await evaluate("document.querySelector('#inline-template-checkout button').click()")
    await waitFor(
      () => evaluate('window.__culqiOpenCount === 1'),
      'Culqi card form before the uncertain request',
    )
    await evaluate(`(() => {
      window.__uncertainCheckoutStart = true;
      window.__culqiInstance.token = { id: 'tkn_test_browser' };
      window.__culqiInstance.culqi();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 1 && document.querySelector('#inline-template-checkout [role=alert]')?.textContent.includes('Failed to fetch') && document.querySelector('#inline-template-checkout select')?.disabled === true",
        ),
      'uncertain payment result keeps provider selection locked',
    )
    await captureInlineCulqiState('culqi-result-uncertain-1280px.png')

    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=hosted-failure&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'the retryable purchase offer',
    )
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button'))",
        ),
      'the initial inline continuation action',
    )
    await evaluate(
      "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 1 && Boolean(document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button'))",
        ),
      'the inline continuation action to return after a payment preparation failure',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('#inline-template-checkout').contains(document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button'))",
      ),
      true,
      'retry stays in the original callout',
    )
    assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
    assert.match(
      await evaluate(
        "document.querySelector('#individual-license-title')?.textContent.trim() || ''",
      ),
      /configure your purchase|configura tu compra/i,
      'the secondary panel describes purchase options without repeating a payment heading',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout, #individual-license .template-purchase-methods').length",
      ),
      0,
    )
    await captureElement('.experience-purchase-callout', 'inline-checkout-callout-1280px.png')
    await captureElement('#individual-license', 'inline-checkout-options-1280px.png')
    await evaluate(
      "document.querySelector('.experience-purchase-callout .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 2 && Boolean(document.querySelector('.experience-purchase-callout .hosted-checkout__next-step'))",
        ),
      'payment preparation to succeed when retried in the callout',
    )

    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=single&guest',
    })
    await waitFor(
      () => evaluate("!!document.querySelector('.experience-safe-payment')"),
      'guest purchase summary',
    )
    assert.equal(await evaluate("!!document.querySelector('#individual-license')"), false)
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/login' && new URLSearchParams(location.search).get('redirect') === '/catalog?template=purchased-gift'",
        ),
      'sign-in with return path',
    )

    for (const scenario of ['included', 'unavailable', 'error']) {
      await send('Page.navigate', {
        url: origin + '/catalog?template=purchased-gift&scenario=' + scenario,
      })
      const selector =
        scenario === 'included'
          ? '.experience-commerce [role=status]'
          : scenario === 'unavailable'
            ? '.experience-offer-note'
            : '.experience-message'
      await waitFor(
        () => evaluate('Boolean(document.querySelector(' + JSON.stringify(selector) + '))'),
        scenario,
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.template-experience')?.getAttribute('aria-busy') === 'false'",
          ),
        'loaded ' + scenario,
      )
      assert.equal(
        await evaluate(
          "!!document.querySelector('.experience-safe-payment, .experience-payment-labels')",
        ),
        false,
      )
      if (scenario === 'included') {
        assert.ok(
          await evaluate(
            "document.querySelector('.experience-gift-includes')?.innerText.includes('Música personalizable incluida')",
          ),
          'the detail page lists personalizable music as an included offer benefit',
        )
        assert.equal(await evaluate("!!document.querySelector('#individual-license')"), false)
        assert.equal(
          await evaluate("!!document.querySelector('.experience-purchased-card')"),
          false,
        )
        assert.equal(
          await evaluate(
            "document.querySelector('.experience-purchase-callout .experience-gift-badge')?.textContent.includes('Incluido')",
          ),
          true,
        )
        assert.equal(
          await evaluate("document.querySelector('.experience-purchase-callout button').innerText"),
          'Mis plantillas',
        )
      }
    }

    const selectCurrency = async (code) => {
      await evaluate("document.querySelector('.public-header .public-currency-select').click()")
      await waitFor(
        () =>
          evaluate(
            "document.querySelectorAll('.public-currency-overlay [role=option]').length === 2",
          ),
        'currency options for ' + code,
      )
      await evaluate(`(() => {
        const option = [...document.querySelectorAll('.public-currency-overlay [role=option]')]
          .find((entry) => entry.textContent.includes('${code}'));
        option?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      })()`)
      await waitFor(
        () =>
          evaluate(
            `document.querySelector('.public-currency-select .p-select-label')?.textContent.trim() === '${code}'`,
          ),
        'selected currency ' + code,
      )
    }
    const selectLanguage = async (code, width) => {
      if (width <= 430) {
        await evaluate("document.querySelector('.public-language-select').click()")
        await waitFor(
          () =>
            evaluate(
              "document.querySelectorAll('.public-language-overlay [role=option]').length === 2",
            ),
          'language options for ' + code,
        )
        await evaluate(`(() => {
          const option = [...document.querySelectorAll('.public-language-overlay [role=option]')]
            .find((entry) => entry.textContent.trim().toLowerCase() === '${code}');
          option?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        })()`)
      } else {
        await evaluate(`(() => {
          const button = [...document.querySelectorAll('.public-languages button')]
            .find((entry) => entry.textContent.trim().toLowerCase() === '${code}' && entry.getClientRects().length);
          button?.click();
        })()`)
      }
      await waitFor(
        () => evaluate(`document.documentElement.lang === '${code}'`),
        'selected language ' + code,
      )
    }
    const waitForOfferRefresh = async (count, currency, language, label) => {
      await waitFor(
        () =>
          evaluate(`(() => {
            const requests = window.__purchaseOfferRequests || [];
            const request = requests[requests.length - 1];
            return requests.length > ${count} && request?.selectedCurrency === '${currency}' && request?.selectedLocale === '${language}';
          })()`),
        label,
      )
    }
    const assertSingleQuoteLoading = async (panelOpen, label) => {
      const state = await evaluate(`(() => {
        const matches = (node) => /confirm|confirmando|loading individual purchase options|cargando.*opciones de compra individual/i.test(node.textContent);
        const visible = (selector) => [...document.querySelectorAll(selector)].filter((node) => node.getClientRects().length && matches(node)).length;
        return {
          panelHidden: document.querySelector('#individual-license')?.hidden ?? true,
          titleVisible: Boolean(
            document.querySelector('#individual-license-title')?.getClientRects().length,
          ),
          calloutMessages: visible('.experience-purchase-callout [role=status]'),
          panelMessages: visible('#individual-license [role=status]'),
        };
      })()`)
      assert.equal(state.panelHidden, !panelOpen, label + ': panel visibility')
      assert.equal(state.titleVisible, false, label + ': title waits for confirmed options')
      assert.equal(state.calloutMessages + state.panelMessages, 1, label + ': one loading message')
      assert.equal(state.calloutMessages, panelOpen ? 0 : 1, label + ': loading message location')
      assert.equal(state.panelMessages, panelOpen ? 1 : 0, label + ': loading message location')
    }

    for (const width of [1440, 390]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      for (const scenario of ['currency-slow', 'currency-failure']) {
        await send('Page.navigate', {
          url: origin + '/catalog?template=purchased-gift&scenario=' + scenario + '&currency=PEN',
        })
        await waitFor(
          () => evaluate("Boolean(document.querySelector('.experience-purchase-total'))"),
          'confirmed PEN quote before switching to USD at ' + width + 'px',
        )
        await selectCurrency('USD')
        await waitFor(
          () =>
            evaluate(
              "window.__purchaseOfferRequests.some((request) => request.selectedCurrency === 'USD')",
            ),
          'the USD offer request at ' + width + 'px',
        )

        if (scenario === 'currency-slow') {
          const loadingState = await evaluate(`({
            stalePrice: Boolean(document.querySelector('.experience-purchase-total')),
            methods: Boolean(document.querySelector('.experience-payment-brands, .template-purchase-methods')),
            status: document.querySelector('.experience-purchase-callout [role=status]')?.textContent.trim() || '',
          })`)
          assert.equal(loadingState.stalePrice, false)
          assert.equal(loadingState.methods, false)
          assert.match(loadingState.status, /confirm|verif/i)
          await assertSingleQuoteLoading(
            false,
            'currency change with the panel closed at ' + width + 'px',
          )
          await captureElement(
            '.experience-purchase-callout',
            'currency-loading-' + width + 'px.png',
          )
          await waitFor(
            () => evaluate("Boolean(document.querySelector('.experience-purchase-total'))"),
            'the confirmed USD quote after the delayed response at ' + width + 'px',
          )
          assert.match(
            await evaluate(
              "document.querySelector('.experience-purchase-total')?.textContent || ''",
            ),
            /US\$/,
          )
          await captureElement(
            '#individual-license',
            'currency-confirmed-options-' + width + 'px.png',
          )
        } else {
          await waitFor(
            () =>
              evaluate(
                "Boolean(document.querySelector('.experience-purchase-callout [role=alert]'))",
              ),
            'a visible error for the failed USD quote at ' + width + 'px',
          )
          const failedState = await evaluate(`({
            stalePrice: Boolean(document.querySelector('.experience-purchase-total')),
            methods: Boolean(document.querySelector('.experience-payment-brands, .template-purchase-methods')),
            error: document.querySelector('.experience-purchase-callout [role=alert]')?.textContent.trim() || '',
          })`)
          assert.equal(failedState.stalePrice, false)
          assert.equal(failedState.methods, false)
          assert.match(failedState.error, /could not|couldn’t|no pudimos|no se pudo|unavailable/i)
          await captureElement(
            '.experience-purchase-callout',
            'currency-failed-' + width + 'px.png',
          )
          const previousRequestCount = await evaluate('window.__purchaseOfferRequests.length')
          await evaluate(
            "document.querySelector('.experience-purchase-callout [role=alert] button').click()",
          )
          await waitFor(
            () => evaluate(`window.__purchaseOfferRequests.length > ${previousRequestCount}`),
            'a quote retry request at ' + width + 'px',
          )
          const retryLoadingState = await evaluate(`({
            panelHidden: document.querySelector('#individual-license')?.hidden,
            titleVisible: Boolean(
              document.querySelector('#individual-license-title')?.getClientRects().length,
            ),
            quoteMessages: [...document.querySelectorAll('.experience-purchase-callout [role=status], #individual-license [role=status]')]
              .filter((node) => node.getClientRects().length && /confirm|confirmando|loading individual purchase options|cargando.*opciones de compra individual/i.test(node.textContent))
              .length,
          })`)
          assert.equal(retryLoadingState.panelHidden, true)
          assert.equal(retryLoadingState.titleVisible, false)
          assert.equal(retryLoadingState.quoteMessages, 1)
          await waitFor(
            () =>
              evaluate(
                "document.querySelector('.experience-purchase-total')?.textContent.includes('US$')",
              ),
            'the retry to show its confirmed USD quote at ' + width + 'px',
          )
        }
      }
    }

    for (const width of [1440, 390]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1000,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&scenario=quote-refresh-slow&currency=PEN&locale=es',
      })
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-total')?.textContent.includes('S/')",
          ),
        'initial PEN quote in Spanish at ' + width + 'px',
      )
      assert.equal(await evaluate("document.querySelector('#individual-license')?.hidden"), true)
      assert.equal(
        await evaluate(
          "Boolean(document.querySelector('#individual-license-title')?.getClientRects().length)",
        ),
        false,
      )

      let requestCount = await evaluate('window.__purchaseOfferRequests.length')
      await selectCurrency('USD')
      await waitForOfferRefresh(requestCount, 'USD', 'es', 'PEN to USD quote at ' + width + 'px')
      await assertSingleQuoteLoading(false, 'PEN to USD with the panel closed at ' + width + 'px')
      if (quoteCaptureDir)
        await captureElement(
          '.experience-purchase-callout',
          'currency-pen-to-usd-loading-closed-' + width + 'px.png',
        )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-total')?.textContent.includes('US$')",
          ),
        'confirmed USD quote at ' + width + 'px',
      )
      assert.equal(await evaluate("document.querySelector('#individual-license')?.hidden"), true)
      assert.equal(
        await evaluate(
          "Boolean(document.querySelector('#individual-license-title')?.getClientRects().length)",
        ),
        false,
      )

      const buySelector =
        width <= 430 ? '.experience-mobile-buy' : '.experience-purchase-callout button'
      await evaluate('document.querySelector(' + JSON.stringify(buySelector) + ').click()')
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('#inline-template-checkout') && !document.querySelector('#individual-license')?.hidden && document.querySelector('#individual-license-title')?.textContent.includes('Configura tu compra'))",
          ),
        'the user opened purchase options after the USD quote at ' + width + 'px',
      )

      requestCount = await evaluate('window.__purchaseOfferRequests.length')
      await selectCurrency('PEN')
      await waitForOfferRefresh(requestCount, 'PEN', 'es', 'USD to PEN quote at ' + width + 'px')
      await assertSingleQuoteLoading(true, 'USD to PEN with the panel open at ' + width + 'px')
      if (quoteCaptureDir)
        await captureElement(
          '#individual-license',
          'currency-usd-to-pen-loading-open-' + width + 'px.png',
        )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-total')?.textContent.includes('S/')",
          ),
        'confirmed PEN quote at ' + width + 'px',
      )
      assert.equal(
        await evaluate("document.querySelector('#individual-license-title')?.textContent.trim()"),
        'Configura tu compra',
      )

      requestCount = await evaluate('window.__purchaseOfferRequests.length')
      await selectLanguage('en', width)
      await waitForOfferRefresh(
        requestCount,
        'PEN',
        'en',
        'Spanish to English quote at ' + width + 'px',
      )
      await assertSingleQuoteLoading(
        true,
        'Spanish to English with the panel open at ' + width + 'px',
      )
      if (quoteCaptureDir)
        await captureElement(
          '#individual-license',
          'locale-es-to-en-loading-open-' + width + 'px.png',
        )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Configure your purchase'",
          ),
        'confirmed English options at ' + width + 'px',
      )

      requestCount = await evaluate('window.__purchaseOfferRequests.length')
      await selectLanguage('es', width)
      await waitForOfferRefresh(
        requestCount,
        'PEN',
        'es',
        'English to Spanish quote at ' + width + 'px',
      )
      await assertSingleQuoteLoading(
        true,
        'English to Spanish with the panel open at ' + width + 'px',
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Configura tu compra'",
          ),
        'confirmed Spanish options at ' + width + 'px',
      )

      const addonRequestCount = await evaluate('window.__purchaseOfferRequests.length')
      await evaluate(
        "document.querySelector('.template-offer-extras input[type=checkbox]').click()",
      )
      await waitFor(
        () => evaluate(`window.__purchaseOfferRequests.length > ${addonRequestCount}`),
        'the add-on quote request at ' + width + 'px',
      )
      await assertSingleQuoteLoading(true, 'add-on change with the panel open at ' + width + 'px')
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Configura tu compra'",
          ),
        'confirmed add-on options at ' + width + 'px',
      )

      const durationRequestCount = await evaluate('window.__purchaseOfferRequests.length')
      await evaluate(
        "document.querySelectorAll('.template-offer-packages input[type=radio]')[1].click()",
      )
      await waitFor(
        () => evaluate(`window.__purchaseOfferRequests.length > ${durationRequestCount}`),
        'the duration quote request at ' + width + 'px',
      )
      await assertSingleQuoteLoading(true, 'duration change with the panel open at ' + width + 'px')
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Configura tu compra'",
          ),
        'confirmed duration options at ' + width + 'px',
      )
    }
  },
)
