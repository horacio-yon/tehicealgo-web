import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const visiblePaymentBrandMetrics = `(() => {
  const section = document.querySelector('.experience-payment-brands')?.getBoundingClientRect()
  const items = [...document.querySelectorAll('.experience-payment-labels li')]
  const content = items.map(item => {
    const image = item.querySelector('img')
    const loaded = Boolean(image && image.complete && image.naturalWidth > 0 && !image.classList.contains('experience-brand-loading'))
    const element = loaded ? image : item.querySelector('span')
    const box = element?.getBoundingClientRect()
    return {
      brand: item.dataset.brand,
      kind: loaded ? 'image' : 'text-fallback',
      naturalWidth: image?.naturalWidth || 0,
      naturalHeight: image?.naturalHeight || 0,
      left: box?.left ?? null,
      right: box?.right ?? null,
      top: box?.top ?? null,
      width: box?.width ?? null,
      height: box?.height ?? null,
    }
  })
  const heading = document.querySelector('.experience-payment-brands h2')?.getBoundingClientRect()
  const cards = document.querySelector('.experience-cards-accepted')?.getBoundingClientRect()
  const groupCenter = content.length ? (content[0].left + content.at(-1).right) / 2 : null
  return {
    brands: items.map(item => item.dataset.brand),
    content,
    sameRow: content.length < 2 || Math.abs(content[0].top - content[1].top) <= 1,
    visibleContentGap: content.length > 1 ? content[1].left - content[0].right : null,
    loadedImageCount: content.filter(item => item.kind === 'image').length,
    imageCount: items.filter(item => item.querySelector('img')).length,
    groupCenterOffset: section && groupCenter !== null ? Math.abs((section.left + section.width / 2) - groupCenter) : null,
    headingCenterOffset: section && heading ? Math.abs((section.left + section.width / 2) - (heading.left + heading.width / 2)) : null,
    cardsCenterOffset: section && cards ? Math.abs((section.left + section.width / 2) - (cards.left + cards.width / 2)) : null,
    cards: document.querySelector('.experience-cards-accepted')?.textContent.trim() || '',
  }
})()`

const assertVisiblePaymentBrandLayout = (metrics, label) => {
  assert.equal(metrics.sameRow, true, `${label}: payment brands share a row`)
  assert.ok(
    metrics.visibleContentGap >= 16 && metrics.visibleContentGap <= 24,
    `${label}: visible content gap is ${metrics.visibleContentGap}px`,
  )
  assert.ok(metrics.groupCenterOffset <= 1, `${label}: payment brands are centered`)
  if (metrics.loadedImageCount === metrics.imageCount) {
    assert.ok(
      metrics.content.every((item) => item.height >= 40 && item.height <= 44),
      `${label}: loaded logos render at 40–44px high`,
    )
  }
}

test(
  'gift detail adapts the purchase, access and gallery states across viewport sizes',
  { timeout: 180_000 },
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
    const captureCommerce = async (filename) => {
      if (!quoteCaptureDir) return
      const clip = await evaluate(`(() => {
        const { x, top, width, height } = document.querySelector('.experience-commerce').getBoundingClientRect()
        return { x: Math.max(0, x - 12), y: Math.max(0, top + scrollY - 24), width: width + 24, height: height + 24, scale: 1 }
      })()`)
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip,
      })
      await writeFile(join(quoteCaptureDir, filename), Buffer.from(data, 'base64'))
    }
    const captureViewport = async (directory, filename) => {
      if (!directory) return
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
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
        if (
          ['currency-slow', 'currency-failure', 'quote-refresh-slow', 'unavailable'].includes(
            scenario,
          )
        ) {
          sessionStorage.clear();
        }
        localStorage.setItem('manage-template.locale', fixture.get('locale') || 'es');
        localStorage.setItem('manage-template.theme', fixture.get('theme') || 'light');
        localStorage.setItem('manage-template.commercial-currency', currency);
        const gift = ${JSON.stringify(template)};
        if (zeroBase) gift.prices.forEach((price) => { price.amount_minor = 0; });
        if (scenario === 'hosted-addon-total') {
          gift.prices.forEach((price) => { price.amount_minor = 3400; });
        }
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
        window.__attemptStartBodies = [];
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
          if (path === '/api/v1/account/me' && fixture.has('guest')) return reply({ message: 'Unauthenticated' }, 401);
          if (path === '/api/v1/account/me') return reply({ data: { id: 91, name: 'Buyer', permissions: {} } });
          if (path === '/api/v1/account/overview') return reply({ data: {
            profile: { plan: 'free', roles: [] }, metrics: {}, capabilities: {},
          }});
          if (path === '/api/v1/account/purchases') return reply({ data: [], meta: {
            total: 0, current_page: 1, last_page: 1, from: null, to: null,
          }});
          if (path === '/api/v1/public/categories') return reply({ data: [] });
          if (path === '/api/v1/public/tags') return reply({ data: [] });
          if (path === '/api/v1/public/plans/availability') return reply({ available: false });
          if (path === '/api/v1/public/templates/purchased-gift') return reply({ data: gift });
          if (path === '/api/v1/public/templates') return reply({ data: [], meta: {
            total: 0, current_page: 1, last_page: 1, from: null, to: null,
          }});
          if (path === '/api/v1/public/templates/purchased-gift/experience' && scenario === 'error')
            return reply({ message: 'Fixture unavailable' }, 503);
          if (path === '/api/v1/public/templates/purchased-gift/experience') return reply({ data: {
            template: gift,
            template_features: [], plans: [],
          }});
          if (path === '/api/v1/public/individual-products') return reply({ data: [{
            id: 701,
            key: scenario === 'permanent-duration' ? 'duration-permanent' : 'duration-30-days',
            product_type: 'page_package',
            name: scenario === 'permanent-duration' ? 'Permanent' : '30 days',
            validity_days: scenario === 'permanent-duration' ? null : 30,
            is_permanent: scenario === 'permanent-duration',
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
            name: fixture.get('locale') === 'en' ? 'Custom music' : '\u004d\u00fasica personalizada',
            name_en: 'Custom music',
            commercially_available: true,
            price_state: addonPriceMissing ? 'pending' : 'confirmed',
            prices: addonPriceMissing || scenario === 'music-addon-configured'
              ? []
              : [
                  { id: 7021, currency: 'PEN', amount_minor: scenario === 'hosted-addon-total' ? 1000 : 250, billing_mode: 'one_time', version: 1 },
                  { id: 7022, currency: 'USD', amount_minor: scenario === 'hosted-addon-total' ? 1000 : 250, billing_mode: 'one_time', version: 1 },
                ],
          }] });
          if (path === '/api/v1/public/templates/purchased-gift/purchase-offers') {
            const selectedCurrency = url.searchParams.get('selected_currency') || currency;
            const selectedAddonIds = url.searchParams.getAll('selected_addon_product_ids[]').map(Number);
            const durationPackage = {
              id: 701,
              key: scenario === 'permanent-duration' ? 'duration-permanent' : 'duration-30-days',
              product_type: 'page_package',
              validity_days: scenario === 'permanent-duration' ? null : 30,
              is_permanent: scenario === 'permanent-duration',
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
                amount_minor: scenario === 'hosted-addon-total' ? 1000 : scenario === 'music-addon-configured' ? 350 : 250,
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
                  : ['hosted-mercadopago', 'hosted-mercadopago-usd', 'hosted-state', 'hosted-failure', 'hosted-addon-total', 'permanent-duration', 'feature-layout'].includes(scenario)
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
              billing_mode: 'one_time',
              base_amount_minor: zeroBase ? 0 : scenario === 'hosted-addon-total' ? 3400 : 1000,
              amount_minor:
                (zeroBase ? 0 : scenario === 'hosted-addon-total' ? 3400 : 1000) +
                (selectDuration
                  ? selectedAddonIds.reduce(
                      (total, id) =>
                        total +
                        (id === 702
                          ? scenario === 'hosted-addon-total'
                            ? 1000
                            : scenario === 'music-addon-configured'
                              ? 350
                              : 250
                          : 0),
                      0,
                    )
                  : 0),
              currency: price.currency,
              offer_version: '${'a'.repeat(64)}',
              rights: { customize: true, publish: true, download: true },
              benefits: benefitRows,
              included_benefit_snapshot: scenario === 'feature-layout' ? Array.from({ length: Number(fixture.get('features') || 0) }, (_, index) => ({ key: 'feature_' + index, label: 'Caracteristica ' + index + ' con una descripcion extensa que debe envolver naturalmente sin truncarse ni desbordar el contenedor.', label_en: 'Feature ' + index + ' with a long description that wraps naturally without clipping or overflowing its container.', assignment_type: 'included', value_type: 'boolean', value: true })) : scenario === 'included' ? [{
                key: 'music_enabled',
                label: 'MÃºsica personalizada',
                label_en: 'Custom music',
                assignment_type: 'included',
                value_type: 'boolean',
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
            if (scenario === 'hosted-addon-total') {
              const body = JSON.parse(options[0]?.body || '{}');
              window.__attemptStartBodies.push(body);
              return reply({
                uuid: '00000000-0000-4000-8000-000000000044',
                template_id: 91,
                template_price_id: 501,
                idempotency_key: body.idempotency_key,
                status: 'pending',
                amount_minor: body.selected_addon_product_ids?.includes(702) ? 4400 : 3400,
                currency: 'PEN',
                provider: 'mercadopago',
                payment_method: 'card',
                environment: 'test',
                selected_addon_product_ids: body.selected_addon_product_ids || [],
                approval_url: 'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTSTABCDEFGHIJKLMNOPQRSTUVWXYZ',
                purchase_confirmed: false,
                preference_retry_available: false,
              });
            }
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
              window.__attemptStartBodies.push(body);
              sessionStorage.setItem(
                'hosted-attempt-addon-ids',
                JSON.stringify(body.selected_addon_product_ids || []),
              );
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
                selected_addon_product_ids: body.selected_addon_product_ids || [],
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
            path === '/api/v1/account/template-checkout/attempts/00000000-0000-4000-8000-000000000001'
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
              selected_addon_product_ids: JSON.parse(
                sessionStorage.getItem('hosted-attempt-addon-ids') || '[]',
              ),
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
    assert.deepEqual(illustrationWidths, [1536])

    const details = await evaluate(`(() => ({
      seal: document.querySelector('.template-experience-access-badge')?.innerText.trim(),
      calloutButtons: [...document.querySelectorAll('.experience-purchased-copy button')].map((button) => button.innerText.trim()),
      title: document.querySelector('.experience-purchased-copy h2')?.textContent.trim(),
      description: document.querySelector('.experience-purchased-copy p')?.textContent.trim(),
      enabled: document.querySelector('.experience-purchased-enabled')?.textContent.trim(),
      methods: document.querySelectorAll('.template-purchase-methods, .individual-license-list').length,
      includesIllustration: document.querySelector('.experience-gift-decoration')?.getAttribute('src') ?? null,
      includesObjectFit: (() => {
        const image = document.querySelector('.experience-gift-decoration')
        return image ? getComputedStyle(image).objectFit : null
      })(),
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
    assert.deepEqual(details.calloutButtons, ['Personalizar mi regalo'])
    assert.equal(details.title, '\u00a1Tu regalo est\u00e1 listo!')
    assert.equal(
      details.description,
      'Personal\u00edzalo ahora y sorprende a esa persona especial.',
    )
    assert.equal(details.enabled, 'Acceso habilitado')
    assert.equal(details.includesIllustration, null)
    assert.equal(details.includesObjectFit, null)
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
      const purchasedCopy = await evaluate(`(() => ({
        title: document.querySelector('.experience-purchased-copy h2')?.textContent.trim(),
        description: document.querySelector('.experience-purchased-copy p')?.textContent.trim(),
        action: document.querySelector('.experience-purchased-copy button')?.innerText.trim(),
        status: document.querySelector('.experience-purchased-enabled')?.textContent.trim(),
      }))()`)
      assert.deepEqual(
        purchasedCopy,
        locale === 'es'
          ? {
              title: '\u00a1Tu regalo est\u00e1 listo!',
              description: 'Personal\u00edzalo ahora y sorprende a esa persona especial.',
              action: 'Personalizar mi regalo',
              status: 'Acceso habilitado',
            }
          : {
              title: 'Your gift is ready!',
              description: 'Personalize it now and surprise someone special.',
              action: 'Personalize my gift',
              status: 'Access enabled',
            },
      )
      const enjoymentImageLoaded = await evaluate(`(() => {
        const image = document.querySelector('.experience-enjoy-box')
        image.loading = 'eager'
        image.scrollIntoView({ block: 'center' })
        return image.decode().then(() => image.naturalWidth > 0)
      })()`)
      assert.equal(enjoymentImageLoaded, true)
      const purchasedGiftLoaded = await evaluate(`(() => {
        const image = document.querySelector('.experience-purchased-visual img')
        image.loading = 'eager'
        return image.decode().then(() => image.naturalWidth > 0)
      })()`)
      assert.equal(purchasedGiftLoaded, true)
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
      if (width === 1440 || width === 390) {
        assert.ok(
          purchasedLayout.accessCard.height < 450,
          JSON.stringify({ width, accessCard: purchasedLayout.accessCard }),
        )
      }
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
      const isGuest = Boolean(index % 2 && width !== 1440 && width !== 430)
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
          (isGuest ? '&guest' : ''),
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
        brandSizes: [...document.querySelectorAll('.experience-payment-labels li')].map(item => { const box = item.getBoundingClientRect(); return [box.width, box.height] }),
        methodHeadingCenterOffset: (() => { const section = document.querySelector('.experience-payment-brands')?.getBoundingClientRect(); const heading = document.querySelector('.experience-payment-brands h2')?.getBoundingClientRect(); return section && heading ? Math.abs((section.left + section.width / 2) - (heading.left + heading.width / 2)) : null })(),
        cardsCenterOffset: (() => { const section = document.querySelector('.experience-payment-brands')?.getBoundingClientRect(); const cards = document.querySelector('.experience-cards-accepted')?.getBoundingClientRect(); return section && cards ? Math.abs((section.left + section.width / 2) - (cards.left + cards.width / 2)) : null })(),
        cardsAccepted: document.querySelector('.experience-cards-accepted')?.textContent.trim() || null,
        compareInline: Boolean(document.querySelector('.plan-picker, .plan-benefits-section')),
        steps: document.querySelectorAll('.experience-steps li').length,
      }))()`)
      assert.ok(layout.documentWidth <= layout.viewport, 'overflow at ' + width)
      assert.equal(layout.columns, width > 1080 ? 3 : width > 700 ? 2 : 1)
      assert.equal(layout.images, scenario === 'gallery' ? 2 : 0)
      assert.deepEqual(layout.providers, currency === 'USD' ? ['paypal'] : [])
      assert.ok(layout.brandSizes.every(([width, height]) => width > 0 && height === 44))
      assert.ok(layout.methodHeadingCenterOffset === null || layout.methodHeadingCenterOffset <= 1)
      assert.ok(layout.cardsCenterOffset === null || layout.cardsCenterOffset <= 1)
      assert.equal(layout.cardsAccepted, currency === 'PEN' ? 'Tarjetas de crédito y débito' : null)
      assert.equal(layout.compareInline, false)
      assert.equal(layout.steps, 3)
      if (theme === 'dark' && (width === 1440 || width === 430)) {
        const purchaseButtonStyle = await evaluate(`(() => {
          const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button')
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
            .querySelector('#individual-license .hosted-checkout__template-action--ready button')
            .getBoundingClientRect()
          return { x: x + width / 2, y: y + height / 2 }
        })()`)
        await send('Input.dispatchMouseEvent', {
          type: 'mouseMoved',
          x: buttonPoint.x,
          y: buttonPoint.y,
        })
        const purchaseButtonHoverStyle = await evaluate(`(() => {
          const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button')
          const style = getComputedStyle(button)
          return {
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            color: style.color,
            className: button.className,
            parentClass: button.parentElement?.className,
            cardClass: button.closest('.experience-inline-checkout')?.className,
            rootClass: button.closest('.template-experience')?.className,
            matchesSelector: button.matches('.template-experience .experience-inline-checkout .p-button:not(.p-button-outlined, .p-button-text)'),
          }
        })()`)
        assert.match(
          purchaseButtonHoverStyle.backgroundImage,
          /linear-gradient/,
          JSON.stringify(purchaseButtonHoverStyle),
        )
        assert.notEqual(purchaseButtonHoverStyle.backgroundColor, 'rgb(255, 255, 255)')
        assert.equal(purchaseButtonHoverStyle.color, 'rgb(255, 255, 255)')
        if (captures) {
          const clip = await evaluate(`(() => {
            const { x, y, width, height } = document
              .querySelector('#individual-license .hosted-checkout__template-action--ready button')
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
      if ([1920, 1440, 430, 390].includes(width) && !isGuest) {
        const compactCard = await evaluate(`(() => {
          const card = document.querySelector('#individual-license')
          const commerce = document.querySelector('.experience-commerce')
          const action = document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)')
          const { width: cardWidth, right: cardRight } = card.getBoundingClientRect()
          const { width: commerceWidth, right: commerceRight } = commerce.getBoundingClientRect()
          const actionBox = action.getBoundingClientRect()
          return {
            cardDisplay: getComputedStyle(card).display,
            cardWidth,
            commerceWidth,
            withinCommerce: cardRight <= commerceRight + 1,
            actionTop: actionBox.top,
            actionBottom: actionBox.bottom,
            viewportHeight: innerHeight,
            amount: document.querySelector('.experience-purchase-total')?.textContent.trim() || '',
            addonChecked: document.querySelector('.template-offer-extras input[type=checkbox]')?.checked ?? null,
            breakdown: Boolean(document.querySelector('.template-purchase-summary')),
            summaryText: document.querySelector('.template-purchase-summary')?.innerText || null,
            selectedAddonIds: window.__purchaseOfferRequests.at(-1)?.selectedAddonIds || [],
            checkedOptions: [...document.querySelectorAll('#individual-license input[type=checkbox]')].filter(input => input.checked).map(input => input.closest('label')?.innerText.trim()),
            purchaseHeading: (() => {
              const heading = document.querySelector('#individual-license-title')
              return heading ? { className: heading.className, width: heading.getBoundingClientRect().width, height: heading.getBoundingClientRect().height } : null
            })(),
            repeatedRights: document.querySelectorAll('#individual-license .individual-license-rights').length,
            startButtons: document.querySelectorAll('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)').length,
            hasWizard: Boolean(document.querySelector('.purchase-wizard-progress, .purchase-wizard-actions, .purchase-wizard-next')),
            hasCompare: [...document.querySelectorAll('button, a')].some(node => /compare plans|comparar planes/i.test(node.textContent)),
            scrollY,
          }
        })()`)
        assert.equal(compactCard.cardDisplay, 'grid')
        assert.ok(compactCard.cardWidth <= compactCard.commerceWidth + 1)
        assert.equal(compactCard.withinCommerce, true)
        assert.match(compactCard.amount, /10\.00/)
        assert.equal(compactCard.addonChecked, false)
        assert.equal(
          compactCard.breakdown,
          false,
          `no breakdown element or blank space without add-ons: ${JSON.stringify(compactCard)}`,
        )
        assert.equal(
          compactCard.purchaseHeading?.className,
          'individual-license-title-visually-hidden',
        )
        assert.ok(
          compactCard.purchaseHeading?.width <= 1 && compactCard.purchaseHeading?.height <= 1,
        )
        assert.equal(
          compactCard.repeatedRights,
          0,
          'offer rights are not repeated in the purchase card',
        )
        assert.equal(compactCard.startButtons, 1, 'the card has one checkout action')
        assert.equal(compactCard.hasWizard, false)
        assert.equal(compactCard.hasCompare, false)
        assert.equal(await evaluate('window.__checkoutPostCount'), 0)
        if (width > 700) assert.ok(compactCard.actionBottom <= compactCard.viewportHeight)
        if (width === 1920) {
          assert.equal(
            await evaluate("document.querySelector('.template-offer-packages') !== null"),
            false,
          )
          if (captures) await captureElement('.experience-commerce', 'compact-no-addon-desktop.png')
          const before = compactCard.actionTop
          await evaluate(
            "document.querySelector('.template-offer-extras input[type=checkbox]').click()",
          )
          await waitFor(
            () =>
              evaluate(
                "document.querySelector('.experience-purchase-total')?.textContent.includes('12.50') && document.querySelector('.template-purchase-summary') !== null && document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)') !== null",
              ),
            'updated total and add-on breakdown',
          )
          const selectedLayout = await evaluate(`(() => {
            const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)')
            const summary = document.querySelector('.template-purchase-summary')
            return {
              checked: document.querySelector('.template-offer-extras input[type=checkbox]')?.checked,
              buttonTop: button.getBoundingClientRect().top,
              buttonBottom: button.getBoundingClientRect().bottom,
              summaryTop: summary.getBoundingClientRect().top,
              redirectNotice: Boolean(document.querySelector('.purchase-redirect-notice')),
              scrollY,
            }
          })()`)
          assert.equal(selectedLayout.checked, true)
          assert.ok(
            Math.abs(selectedLayout.buttonTop - before) <= 1,
            'add-on does not move the checkout CTA',
          )
          assert.ok(selectedLayout.summaryTop >= selectedLayout.buttonBottom)
          assert.equal(selectedLayout.redirectNotice, scenario.startsWith('hosted-'))
          assert.equal(
            selectedLayout.scrollY,
            compactCard.scrollY,
            'selecting an add-on does not scroll the page',
          )
          assert.equal(await evaluate('window.__checkoutPostCount'), 0)
          if (captures)
            await captureElement('.experience-commerce', 'compact-with-addon-desktop.png')
        }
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

    const compactLayoutMeasurements = []
    for (const [width, height, theme, locale, currency] of [
      [1920, 1080, 'light', 'es', 'PEN'],
      [1440, 900, 'dark', 'en', 'USD'],
      [1366, 768, 'light', 'en', 'USD'],
      [1366, 650, 'light', 'es', 'PEN'],
      [768, 1024, 'dark', 'es', 'PEN'],
      [1280, 720, 'dark', 'es', 'PEN'],
      [390, 844, 'light', 'es', 'PEN'],
      [390, 844, 'dark', 'en', 'USD'],
      [360, 780, 'light', 'en', 'USD'],
    ]) {
      const mobile = width <= 430
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: mobile ? 2 : 1,
        mobile,
      })
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario: 'hosted-mercadopago', theme, locale, currency }),
      })
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready button') && document.querySelector('.template-offer-extras input[type=checkbox]') && document.querySelector('.experience-art img')?.naturalWidth)",
          ),
        'compact purchase card at ' + width + 'x' + height,
      )
      const initial = await evaluate(`(() => {
        const hero = document.querySelector('.experience-hero')
        const heroBox = hero.getBoundingClientRect()
        const artBox = document.querySelector('.experience-art').getBoundingClientRect()
        const copyBox = document.querySelector('.experience-panel').getBoundingClientRect()
        const commerceBox = document.querySelector('.experience-commerce').getBoundingClientRect()
        const buttonElement = document.querySelector('#individual-license .hosted-checkout__template-action--ready button')
        const button = buttonElement.getBoundingClientRect()
        const checkout = document.querySelector('#inline-template-checkout').getBoundingClientRect()
        const bowElement = document.querySelector('.experience-bow')
        const bow = bowElement?.getBoundingClientRect()
        const intersects = (first, second) => Boolean(first && second && first.left < second.right && first.right > second.left && first.top < second.bottom && first.bottom > second.top)
        const bowConflictSelectors = ['.experience-purchase-total', '.experience-purchase-price > span', '.experience-safe-payment', '.template-offer-extras', '#inline-template-checkout .p-button', '.purchase-redirect-notice']
        return {
          viewport: { width: innerWidth, height: innerHeight },
          documentWidth: document.documentElement.scrollWidth,
          heroColumns: getComputedStyle(hero).gridTemplateColumns.trim().split(/\\s+/).length,
          heroTopAligned: Math.max(artBox.top, copyBox.top, commerceBox.top) - Math.min(artBox.top, copyBox.top, commerceBox.top) <= 1,
          commerceShare: commerceBox.width / heroBox.width,
          scrollY,
          buttonTop: button.top,
          buttonBottom: button.bottom,
          buttonWidth: button.width,
          checkoutWidth: checkout.width,
          buttonCenter: button.left + button.width / 2,
          checkoutCenter: checkout.left + checkout.width / 2,
          total: document.querySelector('.experience-purchase-total')?.textContent.trim() || '',
          totalLabel: document.querySelector('#individual-license .experience-purchase-price > span')?.textContent.trim() || '',
          safePaymentParts: [...document.querySelectorAll('#individual-license .experience-safe-payment span')].map(part => part.textContent.trim()),
          addon: document.querySelector('.template-offer-extras input[type=checkbox]')?.checked,
          summary: Boolean(document.querySelector('.template-purchase-summary')),
          ctaLabel: buttonElement.textContent.trim(),
          redirectNotice: document.querySelector('.purchase-redirect-notice')?.textContent.trim() || '',
          bow: bow ? { width: bow.width, height: bow.height, top: bow.top, right: bow.right } : null,
          bowConflicts: bow ? bowConflictSelectors.filter(selector => intersects(bow, document.querySelector(selector)?.getBoundingClientRect())).map(selector => selector) : ['missing'],
          titleVisible: (() => { const title = document.querySelector('.experience-hero h1'); return Boolean(title && title.getBoundingClientRect().width > 0 && title.getBoundingClientRect().height > 0) })(),
          descriptionVisible: (() => { const description = document.querySelector('.experience-lede'); return Boolean(description && description.getBoundingClientRect().width > 0 && description.getBoundingClientRect().height > 0) })(),
          previewLoaded: (document.querySelector('.experience-art img')?.naturalWidth || 0) > 0,
          benefitCount: document.querySelectorAll('.experience-highlights li').length,
          includesVisible: (() => { const includes = document.querySelector('.experience-gift-includes'); return Boolean(includes && includes.getBoundingClientRect().height > 0) })(),
          includeCount: document.querySelectorAll('.experience-gift-includes li').length,
          permanentBenefit: [...document.querySelectorAll('.experience-gift-includes li')].some(item => /permanent|permanente/i.test(item.textContent)),
          startButtons: document.querySelectorAll('#individual-license .hosted-checkout__template-action--ready button').length,
          wizard: Boolean(document.querySelector('.purchase-wizard-progress, .purchase-wizard-actions, .purchase-wizard-next')),
        }
      })()`)
      const mobilePaymentBrandLayout =
        mobile && locale === 'es' && currency === 'PEN'
          ? await evaluate(visiblePaymentBrandMetrics)
          : null
      assert.deepEqual(initial.viewport, { width, height })
      assert.ok(initial.documentWidth <= width)
      assert.equal(
        initial.heroColumns,
        width <= 700 ? 1 : width <= 1080 ? 2 : 3,
        `hero columns fit ${width}px`,
      )
      if (width > 1080) {
        assert.equal(initial.heroTopAligned, true, 'desktop columns share a top edge')
        assert.ok(initial.commerceShare >= 0.2 && initial.commerceShare <= 0.29)
      }
      assert.equal(initial.scrollY, 0)
      assert.ok(initial.buttonTop >= 0)
      assert.ok(Math.abs(initial.buttonWidth - initial.checkoutWidth) <= 1)
      assert.ok(Math.abs(initial.buttonCenter - initial.checkoutCenter) <= 1)
      if (!mobile)
        assert.ok(
          initial.buttonBottom <= height,
          `CTA is visible without scrolling at ${width}x${height}`,
        )
      assert.match(initial.total, currency === 'PEN' ? /S\// : /US\$/)
      assert.equal(initial.totalLabel, locale === 'es' ? 'Total a pagar' : 'Total to pay')
      assert.deepEqual(
        initial.safePaymentParts,
        locale === 'es'
          ? ['Pago único ·', 'Compra segura']
          : ['One-time payment ·', 'Secure checkout'],
      )
      assert.equal(initial.addon, false, 'backend add-ons start unselected')
      assert.equal(initial.summary, false, 'no empty breakdown space is reserved')
      assert.deepEqual(
        initial.bowConflicts,
        [],
        'the decorative bow does not cover the price, text, add-on controls or CTA',
      )
      assert.ok(initial.bow?.width >= 80 && initial.bow?.width <= 123)
      assert.equal(initial.ctaLabel, locale === 'es' ? 'Comprar mi regalo' : 'Buy my gift')
      assert.equal(
        initial.redirectNotice,
        locale === 'es'
          ? 'Serás redirigido a Mercado Pago'
          : 'You will be redirected to Mercado Pago',
      )
      assert.equal(
        initial.permanentBenefit,
        false,
        'a non-permanent quote does not claim permanent duration',
      )
      if (mobile) {
        assert.equal(initial.titleVisible, true)
        assert.equal(initial.descriptionVisible, true)
        assert.equal(initial.previewLoaded, true)
        assert.ok(initial.benefitCount > 0)
        assert.equal(initial.includesVisible, false)
        assert.equal(initial.includeCount, 0)
      }
      assert.equal(initial.startButtons, 1)
      assert.equal(initial.wizard, false)
      assert.equal(await evaluate('window.__checkoutPostCount'), 0)
      if (mobilePaymentBrandLayout) {
        assert.deepEqual(mobilePaymentBrandLayout.brands, ['mercadopago', 'yape'])
        assertVisiblePaymentBrandLayout(mobilePaymentBrandLayout, 'mobile 390x844')
        if (mobilePaymentBrandLayout.loadedImageCount < mobilePaymentBrandLayout.imageCount) {
          context.diagnostic(
            `Mobile payment logos loaded ${mobilePaymentBrandLayout.loadedImageCount}/${mobilePaymentBrandLayout.imageCount}; tested visible text fallback spacing.`,
          )
        }
      }
      if (captures)
        await captureCommerce(`compact-${width}x${height}-${theme}-${locale}-no-addon.png`)
      if (mobilePaymentBrandLayout && quoteCaptureDir)
        await captureElement('.experience-payment-brands', 'payment-brand-row-mobile-390x844.png')
      if (mobilePaymentBrandLayout && quoteCaptureDir) {
        await writeFile(
          join(quoteCaptureDir, 'payment-method-layout-390x844.json'),
          `${JSON.stringify(mobilePaymentBrandLayout, null, 2)}\n`,
        )
      }

      await evaluate(
        "document.querySelector('.template-offer-extras input[type=checkbox]').click()",
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.template-offer-extras input[type=checkbox]')?.checked === true && Boolean(document.querySelector('.template-purchase-summary')) && document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null",
          ),
        'selected add-on total and breakdown at ' + width + 'x' + height,
      )
      const selected = await evaluate(`(() => {
        const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button').getBoundingClientRect()
        const summary = document.querySelector('.template-purchase-summary').getBoundingClientRect()
        const addon = document.querySelector('.template-offer-extras label.template-offer-addon')
        const addonBox = addon.getBoundingClientRect()
        const checkboxBox = addon.querySelector('input[type=checkbox]').getBoundingClientRect()
        const summaryRows = [...document.querySelectorAll('.template-purchase-summary__row:not(.template-purchase-summary__row--total)')]
        const summaryAddon = summaryRows.at(-1)
        const summaryName = summaryAddon?.querySelector('dt span')?.getBoundingClientRect()
        const summaryPrice = summaryAddon?.querySelector('dd')?.getBoundingClientRect()
        return {
          buttonTop: button.top,
          buttonBottom: button.bottom,
          summaryTop: summary.top,
          total: document.querySelector('.experience-purchase-total')?.textContent.trim() || '',
          totalLabel: document.querySelector('#individual-license .experience-purchase-price > span')?.textContent.trim() || '',
          summaryRows: [...document.querySelectorAll('.template-purchase-summary__row')].map(row => row.innerText.trim()),
          summaryTitle: document.querySelector('.template-purchase-summary h3')?.textContent.trim() || '',
          summaryOptionalLabelCount: document.querySelectorAll('.template-purchase-summary__row dt small').length,
          summaryAddonAlignment: summaryName && summaryPrice ? Math.abs((summaryName.top + summaryName.height / 2) - (summaryPrice.top + summaryPrice.height / 2)) : null,
          addonDescription: document.querySelector('.template-offer-extras .template-offer-addon-copy small')?.textContent.trim() || '',
          addonName: document.querySelector('.template-offer-extras .template-offer-addon-copy strong')?.textContent.trim() || '',
          addonRow: { tag: addon.tagName, height: addonBox.height, checkboxWidth: checkboxBox.width, checkboxHeight: checkboxBox.height },
          redirectNotice: document.querySelector('.purchase-redirect-notice')?.textContent.trim() || '',
          paymentAttemptStatus: document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() || null,
          scrollY,
          startButtons: document.querySelectorAll('#individual-license .hosted-checkout__template-action--ready button').length,
        }
      })()`)
      compactLayoutMeasurements.push({
        viewport: `${width}x${height}`,
        theme,
        locale,
        currency,
        withoutAddon: {
          ctaTop: initial.buttonTop,
          ctaBottom: initial.buttonBottom,
          total: initial.total,
          addonChecked: initial.addon,
          summaryVisible: initial.summary,
          bow: initial.bow,
          bowConflicts: initial.bowConflicts,
          redirectNotice: initial.redirectNotice,
          scrollY: initial.scrollY,
        },
        withAddon: {
          ctaTop: selected.buttonTop,
          ctaBottom: selected.buttonBottom,
          summaryTop: selected.summaryTop,
          total: selected.total,
          summaryVisible: true,
          redirectNotice: selected.redirectNotice,
          scrollY: selected.scrollY,
        },
      })
      assert.ok(
        Math.abs(selected.buttonTop - initial.buttonTop) <= 1,
        `add-on selection moved the CTA at ${width}x${height}: ${initial.buttonTop} -> ${selected.buttonTop}`,
      )
      assert.ok(selected.summaryTop >= selected.buttonBottom)
      assert.equal(
        selected.addonDescription,
        locale === 'es' ? 'Añade una canción especial' : 'Add a special song',
      )
      assert.equal(selected.addonName, locale === 'es' ? 'Música personalizada' : 'Custom music')
      assert.match(selected.total, /12\.50/)
      assert.ok(
        selected.summaryRows.some((row) =>
          row.includes(locale === 'es' ? 'Total a pagar' : 'Total to pay'),
        ),
      )
      assert.equal(
        selected.summaryTitle,
        locale === 'es' ? 'Desglose de compra' : 'Purchase breakdown',
      )
      assert.equal(selected.summaryOptionalLabelCount, 0)
      assert.ok(selected.summaryAddonAlignment <= 1)
      assert.equal(selected.addonRow.tag, 'LABEL', 'the full add-on row is clickable')
      assert.ok(selected.addonRow.height >= 56)
      assert.ok(selected.addonRow.checkboxWidth >= 22 && selected.addonRow.checkboxHeight >= 22)
      assert.match(selected.summaryRows.join(' '), /2\.50/)
      assert.doesNotMatch(selected.summaryRows.join(' '), /vigencia|duration|permanent|permanente/i)
      assert.equal(selected.redirectNotice, initial.redirectNotice)
      assert.equal(
        selected.paymentAttemptStatus,
        null,
        'selecting a feature add-on does not enter an active payment state',
      )
      assert.equal(selected.scrollY, 0, 'selecting an add-on does not auto-scroll')
      assert.equal(selected.startButtons, 1)
      assert.equal(await evaluate('window.__checkoutPostCount'), 0)
      if (captures)
        await captureCommerce(`compact-${width}x${height}-${theme}-${locale}-with-addon.png`)
    }
    if (quoteCaptureDir) {
      await writeFile(
        join(quoteCaptureDir, 'compact-layout-measurements.json'),
        `${JSON.stringify(compactLayoutMeasurements, null, 2)}\n`,
      )
    }

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 768,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=hosted-addon-total&currency=PEN&locale=es&theme=light',
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null && document.querySelector('.experience-purchase-total')?.textContent.includes('34.00')",
        ),
      'S/34.00 template offer before selecting the S/10.00 music add-on',
    )
    const paymentBrandLayout = await evaluate(visiblePaymentBrandMetrics)
    assert.deepEqual(paymentBrandLayout.brands, ['mercadopago', 'yape'])
    assertVisiblePaymentBrandLayout(paymentBrandLayout, 'desktop 1366x768')
    assert.ok(paymentBrandLayout.headingCenterOffset <= 1)
    assert.ok(paymentBrandLayout.cardsCenterOffset <= 1)
    if (paymentBrandLayout.loadedImageCount < paymentBrandLayout.imageCount) {
      context.diagnostic(
        `Desktop payment logos loaded ${paymentBrandLayout.loadedImageCount}/${paymentBrandLayout.imageCount}; tested visible text fallback spacing.`,
      )
    }
    assert.match(paymentBrandLayout.cards, /cr[eé]dito/i)
    if (quoteCaptureDir) {
      await captureCommerce('mercadopago-yape-initial-no-music-1366x768.png')
      await captureElement('.experience-payment-brands', 'payment-brand-row-desktop-1366x768.png')
      await writeFile(
        join(quoteCaptureDir, 'payment-method-layout-1366x768.json'),
        `${JSON.stringify(paymentBrandLayout, null, 2)}\n`,
      )
    }
    assert.equal(
      await evaluate(
        "document.querySelector('.template-offer-extras input[type=checkbox]')?.checked",
      ),
      false,
    )
    const addonStartCount = await evaluate('window.__purchaseOfferRequests.length')
    await evaluate(
      "document.querySelector('.template-offer-extras label.template-offer-addon').click()",
    )
    await waitFor(
      () =>
        evaluate(
          'window.__purchaseOfferRequests.length > ' +
            addonStartCount +
            " && document.querySelector('.experience-purchase-total')?.textContent.includes('44.00') && document.querySelector('.template-purchase-summary') !== null",
        ),
      'S/44.00 confirmed quote after adding S/10.00 music',
    )
    const selectedCardViewport = await evaluate(`(() => {
      const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button')?.getBoundingClientRect()
      return { height: innerHeight, buttonTop: button?.top, buttonBottom: button?.bottom, scrollY }
    })()`)
    assert.equal(selectedCardViewport.scrollY, 0)
    assert.ok(selectedCardViewport.buttonBottom <= selectedCardViewport.height)
    if (quoteCaptureDir) await captureCommerce('mercadopago-yape-initial-with-music-1366x768.png')
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)
    assert.equal(
      await evaluate(
        "document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null",
      ),
      true,
    )
    await evaluate(
      "document.querySelector('#individual-license .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 1 && document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() === 'Pago pendiente' && document.querySelector('.experience-purchase-total')?.textContent.includes('44.00')",
        ),
      'one simulated Mercado Pago attempt for the S/44.00 selected quote',
    )
    const addonAttemptState = await evaluate(`(() => {
      const primary = document.querySelector('#individual-license .hosted-checkout__template-actions--continue .hosted-checkout__template-continue')
      const status = document.querySelector('#individual-license .hosted-checkout__next-step')
      const redirect = document.querySelector('#individual-license .hosted-checkout__template-action--payment-ready > .purchase-redirect-notice')
      const secondary = document.querySelector('#individual-license .hosted-checkout__template-actions--status button')
      const icon = status?.querySelector('.pi-check-circle')
      const box = (element) => element?.getBoundingClientRect()
      const primaryBox = box(primary)
      const statusBox = box(status)
      const redirectBox = box(redirect)
      const secondaryBox = box(secondary)
      const actionBox = primary?.parentElement?.getBoundingClientRect()
      return {
        body: window.__attemptStartBodies[0] || null,
        status: status?.textContent.trim() || '',
        statusHasAmount: Boolean(status?.querySelector('.hosted-checkout__template-amount')),
        statusMentionsNextPage: /next page/i.test(status?.textContent || ''),
        iconClass: icon?.className || '',
        iconColor: icon ? getComputedStyle(icon).color : '',
        continuation: primary?.textContent.trim() || '',
        secondary: secondary?.textContent.trim() || '',
        order: [primaryBox?.top, statusBox?.top, redirectBox?.top, secondaryBox?.top],
        gaps: [statusBox?.top - primaryBox?.bottom, redirectBox?.top - statusBox?.bottom, secondaryBox?.top - redirectBox?.bottom],
        buttonWidth: primaryBox?.width,
        actionWidth: actionBox?.width,
        checkoutWidth: document.querySelector('#inline-template-checkout')?.getBoundingClientRect().width,
        buttonCenter: primaryBox?.left + primaryBox?.width / 2,
        actionCenter: actionBox?.left + actionBox?.width / 2,
        checkoutCenter: (() => { const checkout = document.querySelector('#inline-template-checkout')?.getBoundingClientRect(); return checkout ? checkout.left + checkout.width / 2 : null })(),
        statusCenter: statusBox?.left + statusBox?.width / 2,
        redirectCenter: redirectBox?.left + redirectBox?.width / 2,
        secondaryCenter: secondaryBox?.left + secondaryBox?.width / 2,
        total: document.querySelector('.experience-purchase-total')?.textContent.trim() || '',
      }
    })()`)
    assert.deepEqual(addonAttemptState.body?.selected_addon_product_ids, [701, 702])
    assert.equal(addonAttemptState.body?.template_price_id, 501)
    assert.equal(addonAttemptState.status, 'Pago pendiente')
    assert.equal(addonAttemptState.statusHasAmount, false)
    assert.equal(addonAttemptState.statusMentionsNextPage, false)
    assert.equal(addonAttemptState.continuation, 'Continuar con el pago')
    assert.match(addonAttemptState.secondary, /Consultar estado del pago/)
    assert.ok(addonAttemptState.order.every((position) => Number.isFinite(position)))
    assert.ok(
      addonAttemptState.order.every(
        (position, index, positions) => index === 0 || position >= positions[index - 1],
      ),
    )
    assert.ok(addonAttemptState.gaps.every((gap) => gap >= 0 && gap <= 12))
    assert.ok(Math.abs(addonAttemptState.buttonWidth - addonAttemptState.actionWidth) <= 1)
    assert.ok(Math.abs(addonAttemptState.buttonWidth - addonAttemptState.checkoutWidth) <= 1)
    assert.ok(Math.abs(addonAttemptState.buttonCenter - addonAttemptState.checkoutCenter) <= 1)
    for (const center of [
      addonAttemptState.statusCenter,
      addonAttemptState.redirectCenter,
      addonAttemptState.secondaryCenter,
    ]) {
      assert.ok(Math.abs(center - addonAttemptState.actionCenter) <= 1)
    }
    assert.match(addonAttemptState.iconClass, /pi-check-circle/)
    const greenChannels = addonAttemptState.iconColor.match(/\d+/g)?.map(Number) || []
    assert.ok(greenChannels[1] > greenChannels[0] && greenChannels[1] > greenChannels[2])
    assert.match(addonAttemptState.total, /44\.00/)
    if (captures) await captureCommerce('active-payment-ready-with-music.png')
    if (quoteCaptureDir) await captureCommerce('mercadopago-yape-prepared-with-music-1366x768.png')

    await evaluate('sessionStorage.clear()')
    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=hosted-addon-total&currency=PEN&locale=es&theme=light',
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null && document.querySelector('.experience-purchase-total')?.textContent.includes('34.00') && document.querySelector('.template-offer-extras input[type=checkbox]')?.checked === false",
        ),
      'a clean mocked purchase state without music',
    )
    await evaluate(
      "document.querySelector('#individual-license .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 1 && document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() === 'Pago pendiente' && document.querySelector('.experience-purchase-total')?.textContent.includes('34.00')",
        ),
      'one mocked prepared payment without the music add-on',
    )
    const baseAttemptState = await evaluate(`(() => {
      const continuation = document.querySelector('#individual-license .hosted-checkout__template-actions--continue .hosted-checkout__template-continue')
      const box = continuation?.getBoundingClientRect()
      return {
        selectedAddons: window.__attemptStartBodies[0]?.selected_addon_product_ids || [],
        status: document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() || '',
        total: document.querySelector('.experience-purchase-total')?.textContent.trim() || '',
        continuationCount: document.querySelectorAll('#individual-license .hosted-checkout__template-continue').length,
        buttonBottom: box?.bottom,
        viewportHeight: innerHeight,
        scrollY,
      }
    })()`)
    assert.equal(baseAttemptState.selectedAddons.includes(702), false)
    assert.equal(baseAttemptState.status, 'Pago pendiente')
    assert.match(baseAttemptState.total, /34\.00/)
    assert.equal(baseAttemptState.continuationCount, 1)
    assert.ok(baseAttemptState.buttonBottom <= baseAttemptState.viewportHeight)
    assert.equal(baseAttemptState.scrollY, 0)
    if (quoteCaptureDir)
      await captureCommerce('mercadopago-yape-prepared-without-music-1366x768.png')

    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=permanent-duration&currency=PEN&locale=es',
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.experience-gift-includes')?.innerText.includes('Vigencia permanente de la página.') && document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null",
        ),
      'backend-confirmed permanent duration benefit',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-purchase-summary') !== null"),
      false,
    )
    const permanentAddonCount = await evaluate('window.__purchaseOfferRequests.length')
    await evaluate("document.querySelector('.template-offer-extras input[type=checkbox]').click()")
    await waitFor(
      () =>
        evaluate(
          'window.__purchaseOfferRequests.length > ' +
            permanentAddonCount +
            " && document.querySelector('.experience-purchase-total')?.textContent.includes('12.50') && Boolean(document.querySelector('.template-purchase-summary')) && document.querySelector('#individual-license .hosted-checkout__template-action--ready button') !== null",
        ),
      'permanent duration quote with a separately selected feature add-on',
    )
    const permanentAddonSummary = await evaluate(`(() => ({
      benefit: [...document.querySelectorAll('.experience-gift-includes li')].map(item => item.textContent.trim()).find(text => text.includes('Vigencia permanente de la página.')) || null,
      rows: [...document.querySelectorAll('.template-purchase-summary__row')].map(row => row.innerText.trim()),
    }))()`)
    assert.equal(permanentAddonSummary.benefit, 'Vigencia permanente de la página.')
    assert.doesNotMatch(
      permanentAddonSummary.rows.join(' '),
      /vigencia|duration|permanent|permanente/i,
    )
    if (captures) await captureCommerce('compact-permanent-benefit.png')

    const includedBenefitLayouts = []
    for (const [width, height, theme, locale, currency] of [
      [1920, 1080, 'light', 'es', 'PEN'],
      [1440, 900, 'dark', 'en', 'PEN'],
      [1366, 768, 'light', 'en', 'PEN'],
      [768, 1024, 'dark', 'es', 'PEN'],
      [390, 844, 'light', 'es', 'PEN'],
      [360, 780, 'dark', 'en', 'PEN'],
    ]) {
      const mobile = width <= 430
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: mobile ? 2 : 1,
        mobile,
      })
      await evaluate('sessionStorage.clear()')
      await send('Page.navigate', {
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario: 'permanent-duration', theme, locale, currency }),
      })
      try {
        await waitFor(
          () =>
            evaluate(
              "Boolean(document.querySelector('.experience-gift-includes li')) && Boolean(document.querySelector('.experience-commerce'))",
            ),
          `verified include section at ${width}px (${locale}/${theme})`,
        )
      } catch (failure) {
        const state = await evaluate(`(() => ({
          url: location.href,
          locale: document.documentElement.lang,
          busy: document.querySelector('.template-experience')?.getAttribute('aria-busy'),
          error: document.querySelector('.experience-message')?.innerText || null,
          quote: document.querySelector('.experience-purchase-total')?.textContent || null,
          offerNote: document.querySelector('.experience-offer-note')?.textContent || null,
          body: document.querySelector('.template-experience')?.innerText.slice(0, 700) || null,
          requests: window.__purchaseOfferRequests,
        }))()`)
        throw new Error(`${failure.message}: ${JSON.stringify(state)}`, { cause: failure })
      }
      const includeCopy = await evaluate(
        "document.querySelector('.experience-gift-includes')?.textContent || ''",
      )
      assert.match(includeCopy, /permanent|permanente/i)
      const layout = await evaluate(`(() => {
        const hero = document.querySelector('.experience-hero')
        const heroBox = hero.getBoundingClientRect()
        const art = document.querySelector('.experience-gift-includes__art img')
        const section = document.querySelector('.experience-gift-includes')
        const sectionBox = section.getBoundingClientRect()
        const list = section.querySelector('ul')
        const commerce = document.querySelector('.experience-commerce').getBoundingClientRect()
        return {
          viewport: innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          heroColumns: getComputedStyle(hero).gridTemplateColumns.trim().split(/\\s+/).length,
          heroTopAligned: Math.max(
            document.querySelector('.experience-art').getBoundingClientRect().top,
            document.querySelector('.experience-panel').getBoundingClientRect().top,
            commerce.top,
          ) - Math.min(
            document.querySelector('.experience-art').getBoundingClientRect().top,
            document.querySelector('.experience-panel').getBoundingClientRect().top,
            commerce.top,
          ) <= 1,
          commerceShare: commerce.width / heroBox.width,
          sectionStartsAfterHero: sectionBox.top >= heroBox.bottom,
          sectionAlignsWithHero: Math.abs(sectionBox.left - heroBox.left) <= 1 && Math.abs(sectionBox.width - heroBox.width) <= 1,
          itemCount: list.querySelectorAll('li').length,
          listColumns: getComputedStyle(list).gridTemplateColumns.trim().split(/\\s+/).length,
          listFits: list.scrollHeight <= list.clientHeight + 1,
          decorationWidth: art.getBoundingClientRect().width,
          decorationLoaded: art.complete && art.naturalWidth > 0,
        }
      })()`)
      includedBenefitLayouts.push(layout)
      assert.equal(layout.viewport, width)
      assert.ok(layout.documentWidth <= width)
      assert.equal(layout.sectionStartsAfterHero, true)
      assert.equal(layout.sectionAlignsWithHero, true)
      assert.equal(layout.itemCount, 1)
      assert.equal(layout.listColumns, 1)
      assert.equal(layout.listFits, true)
      assert.ok(layout.decorationWidth > 0)
      if (width > 1080) {
        assert.equal(layout.heroColumns, 3)
        assert.equal(layout.heroTopAligned, true)
        assert.ok(layout.commerceShare >= 0.2 && layout.commerceShare <= 0.29)
      } else if (width > 700) {
        assert.equal(layout.heroColumns, 2)
      } else {
        assert.equal(layout.heroColumns, 1)
      }

      if (quoteCaptureDir && [1920, 768, 390].includes(width)) {
        await evaluate(`(() => {
          const image = document.querySelector('.experience-gift-includes__art img')
          image.loading = 'eager'
          return image.decode()
        })()`)
        await captureElement(
          '.experience-gift-includes',
          `gift-detail-includes-${width}-${theme}-${locale}.png`,
        )
        if (width === 1920)
          await captureElement('.template-experience', 'gift-detail-redesign-desktop-1920.png')
      }
    }
    assert.equal(includedBenefitLayouts.length, 6)
    for (const width of [1440, 768, 390, 360]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width < 700,
      })
      for (const count of [0, 1, 2, 3, 4, 5, 6, 7, 8, 11]) {
        await evaluate('sessionStorage.clear()')
        await send('Page.navigate', {
          url:
            origin +
            '/catalog?template=purchased-gift&scenario=feature-layout&features=' +
            count +
            '&locale=' +
            (width === 768 ? 'en' : 'es') +
            '&theme=' +
            (width === 768 ? 'dark' : 'light'),
        })
        await waitFor(
          () =>
            evaluate(
              "Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready button'))",
            ),
          'feature quote ready',
        )
        await waitFor(
          () =>
            evaluate(
              `document.querySelectorAll('.experience-gift-includes li').length === ${count}`,
            ),
          'feature list rendered',
        )
        const state = await evaluate(`(() => {
          const section = document.querySelector('.experience-gift-includes')
          const list = section?.querySelector('ul')
          const items = [...(list?.querySelectorAll('li') || [])].map(item => { const r = item.getBoundingClientRect(); return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height, fits: item.scrollWidth <= item.clientWidth + 1 } })
          const box = list?.getBoundingClientRect()
          return { visible: Boolean(section), overflow: document.documentElement.scrollWidth > innerWidth, height: section?.getBoundingClientRect().height, artWidth: section?.querySelector('img').getBoundingClientRect().width, columns: list ? getComputedStyle(list).gridTemplateColumns.split(/\\s+/).length : 0, fits: !list || list.scrollHeight <= list.clientHeight + 1, items, box: box ? { right: box.right, bottom: box.bottom } : null }
        })()`)
        assert.equal(state.visible, count > 0)
        assert.equal(state.overflow, false)
        if (!count) continue
        assert.equal(state.columns, width <= 700 || count <= 2 ? 1 : 2)
        assert.equal(state.fits, true)
        for (let i = 0; i < state.items.length; i++) {
          const item = state.items[i]
          assert.ok(
            item.fits && item.right <= state.box.right + 1 && item.bottom <= state.box.bottom + 1,
          )
          for (const other of state.items.slice(i + 1))
            assert.ok(
              item.right <= other.x + 1 ||
                other.right <= item.x + 1 ||
                item.bottom <= other.y + 1 ||
                other.bottom <= item.y + 1,
            )
        }
        if (count === 8 && width > 700)
          assert.equal(new Set(state.items.map((item) => Math.round(item.y))).size, 4)
        if (count <= 2 && width > 1080) assert.ok(state.height < 190)
        if (width <= 700) assert.ok(state.artWidth <= 72)
        if (quoteCaptureDir && [1, 8, 11].includes(count) && [1440, 390].includes(width))
          await captureElement('.experience-gift-includes', `features-${count}-${width}.png`)
      }
    }

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    })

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
        "[...document.querySelectorAll('#individual-license button')].some(button => !button.disabled && /continue|pay|pagar|continuar/i.test(button.textContent))",
      ),
      false,
      'a zero-value offer exposes no payment action',
    )
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)

    await send('Page.navigate', {
      url:
        origin +
        '/catalog?template=purchased-gift&scenario=unconfirmed-addon&currency=PEN&locale=es',
    })
    await waitFor(
      () =>
        evaluate("Boolean(document.querySelector('.template-offer-extras input[type=checkbox]'))"),
      'the unconfirmed add-on purchase action',
    )
    await evaluate("document.querySelector('.template-offer-addon input').click()")
    await waitFor(
      () => evaluate("document.querySelectorAll('[role=alert]').length > 0"),
      'unconfirmed add-on rejection',
    )
    assert.equal(
      await evaluate(
        "[...document.querySelectorAll('#individual-license button')].some(button => !button.disabled && /continue|pay|pagar|continuar/i.test(button.textContent))",
      ),
      false,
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
    assert.match(initialMusicAddonState.total, /10\.00/)
    assert.equal(
      await evaluate("!!document.querySelector('.experience-gift-includes')"),
      false,
      'an optional music add-on is not advertised as included',
    )
    assert.equal(
      await evaluate("document.querySelector('.template-purchase-summary') !== null"),
      false,
    )
    const noAddonActionTop = await evaluate(
      "document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)').getBoundingClientRect().top",
    )

    const musicAddonQuoteCount = await evaluate('window.__purchaseOfferRequests.length')
    await evaluate("document.querySelector('.template-offer-extras input[type=checkbox]').click()")
    await waitFor(
      () => evaluate(`window.__purchaseOfferRequests.length > ${musicAddonQuoteCount}`),
      'the updated quote for the configured music add-on',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-offer-extras input[type=checkbox]')?.checked === true && document.querySelector('.experience-purchase-total')?.textContent.includes('13.50') && document.querySelector('.template-purchase-summary') !== null && document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)') !== null",
        ),
      'the add-on selection and its per-template price in the confirmed total',
    )
    assert.equal(
      await evaluate('window.__purchaseOfferRequests.at(-1)?.selectedAddonIds.includes(702)'),
      true,
    )
    assert.equal(
      await evaluate("!!document.querySelector('.experience-gift-includes')"),
      false,
      'selecting the paid music add-on does not turn it into an included benefit',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('#individual-license [role=alert], .experience-purchase-callout [role=alert]') !== null",
      ),
      false,
    )
    const confirmedAddonTotal = await evaluate(
      "document.querySelector('#individual-license .template-purchase-summary__row--total dd')?.textContent.trim() || ''",
    )
    assert.match(confirmedAddonTotal, /13\.50/)
    const configuredAddonLayout = await evaluate(`(() => {
      const action = document.querySelector('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)').getBoundingClientRect()
      const summary = document.querySelector('.template-purchase-summary').getBoundingClientRect()
      return { actionTop: action.top, actionBottom: action.bottom, summaryTop: summary.top }
    })()`)
    assert.ok(Math.abs(configuredAddonLayout.actionTop - noAddonActionTop) <= 1)
    assert.ok(configuredAddonLayout.summaryTop >= configuredAddonLayout.actionBottom)
    assert.equal(
      await evaluate(
        "document.querySelectorAll('#individual-license .hosted-checkout__template-action--ready button, #individual-license .experience-inline-checkout > .p-button:not(.p-button-text), #individual-license .yape-checkout button:not(:disabled)').length",
      ),
      1,
    )
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)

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
      await evaluate('sessionStorage.clear()')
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
    for (const [width, motionPreference, theme] of [
      [1280, 'no-preference', 'light'],
      [390, 'reduce', 'light'],
      [1280, 'reduce', 'dark'],
      [390, 'reduce', 'dark'],
      [320, 'reduce', 'light'],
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
        url:
          origin +
          '/catalog?template=purchased-gift&' +
          new URLSearchParams({ scenario: 'hosted-state', locale: 'es', theme }),
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
        'hosted purchase offer at ' + width,
      )
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready button')) && document.querySelector('.template-experience')?.getAttribute('aria-busy') === 'false'",
          ),
        'compact checkout card at ' + width,
      )
      assert.equal(await evaluate('document.documentElement.dataset.theme'), theme)
      const cardLayout = await evaluate(`(() => {
        const card = document.querySelector('#individual-license').getBoundingClientRect()
        const commerce = document.querySelector('.experience-commerce').getBoundingClientRect()
        const action = document.querySelector('#individual-license .hosted-checkout__template-action--ready button').getBoundingClientRect()
        return {
          width: card.width,
          right: card.right,
          commerceWidth: commerce.width,
          commerceRight: commerce.right,
          actionBottom: action.bottom,
          viewportHeight: innerHeight,
          viewport: document.documentElement.clientWidth,
          document: document.documentElement.scrollWidth,
          scrollY,
        }
      })()`)
      assert.ok(cardLayout.width <= cardLayout.commerceWidth + 1)
      assert.ok(cardLayout.right <= cardLayout.commerceRight + 1)
      assert.ok(cardLayout.document <= cardLayout.viewport)
      assert.equal(cardLayout.scrollY, 0, 'the card renders without moving the page')
      if (width > 700) assert.ok(cardLayout.actionBottom <= cardLayout.viewportHeight)
      if (purchaseStateCaptures && width !== 320) {
        await evaluate(
          "document.querySelector('#individual-license').scrollIntoView({ block: 'center', behavior: 'instant' })",
        )
        await captureViewport(
          purchaseStateCaptures,
          'compact-card-' + theme + '-' + width + 'px.png',
        )
      }
      assert.equal(
        await evaluate("document.querySelectorAll('#individual-license .hosted-checkout').length"),
        1,
      )
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready'))",
          ),
        'hosted purchase action at ' + width,
      )
      await waitFor(
        () =>
          evaluate(
            "getComputedStyle(document.querySelector('#individual-license .hosted-checkout__template-action')).opacity === '1'",
          ),
        'purchase action animation at ' + width,
      )
      if (purchaseStateCaptures && width !== 320)
        await captureViewport(
          purchaseStateCaptures,
          'compact-purchase-action-' + theme + '-' + width + 'px.png',
        )
      const purchaseCardHeight = await evaluate(
        "document.querySelector('#individual-license').getBoundingClientRect().height",
      )
      assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .experience-inline-checkout').length",
        ),
        1,
        'the card mounts a single checkout flow',
      )
      assert.equal(
        await evaluate("document.querySelectorAll('#individual-license .hosted-checkout').length"),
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
        const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button');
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
            "document.querySelector('#individual-license .hosted-checkout__template-action--ready button')?.disabled === true",
          ),
        'the inline action to disable while preparing at ' + width,
      )
      assert.equal(await evaluate('window.__checkoutPostCount'), 1)
      if (purchaseStateCaptures && width !== 320)
        await captureViewport(
          purchaseStateCaptures,
          'purchase-preparing-' + theme + '-' + width + 'px.png',
        )
      await evaluate('window.__releaseCheckoutStart()')
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() === 'Pago pendiente' && window.__checkoutPostCount === 1",
          ),
        'Mercado Pago attempt state at ' + width,
      )
      const activeStatusLayout = await evaluate(`(() => {
        const status = document.querySelector('#individual-license .hosted-checkout__next-step')
        const actions = document.querySelector('#individual-license .hosted-checkout__template-actions')
        const icon = status.querySelector('.pi-check-circle')
        const color = icon ? getComputedStyle(icon).color.match(/\\d+/g)?.map(Number) || [] : []
        return {
          width: status.clientWidth,
          scrollWidth: status.scrollWidth,
          text: status.textContent.trim(),
          statusTop: status.getBoundingClientRect().top,
          actionsBottom: actions.getBoundingClientRect().bottom,
          fontSize: Number.parseFloat(getComputedStyle(status).fontSize),
          iconClass: icon?.className || '',
          iconColorIsGreen: color.length === 3 && color[1] > color[0] && color[1] > color[2],
          includesAmount: Boolean(status.querySelector('.hosted-checkout__template-amount')),
          hasNextPageInstruction: /siguiente página|next page/i.test(status.textContent),
        }
      })()`)
      assert.ok(
        activeStatusLayout.scrollWidth <= activeStatusLayout.width + 1,
        'the active payment status wraps inside its card at ' + width + 'px',
      )
      assert.equal(activeStatusLayout.text, 'Pago pendiente')
      assert.ok(activeStatusLayout.statusTop >= activeStatusLayout.actionsBottom)
      assert.ok(activeStatusLayout.fontSize <= 13)
      assert.match(activeStatusLayout.iconClass, /pi-check-circle/)
      assert.equal(activeStatusLayout.iconColorIsGreen, true)
      assert.equal(activeStatusLayout.includesAmount, false)
      assert.equal(activeStatusLayout.hasNextPageInstruction, false)
      assert.equal(
        await evaluate("document.querySelector('.hosted-checkout__template-actions a')?.href"),
        'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDABCDEFGHIJKLMNOPQRSTUVWXYZ',
      )
      assert.equal(
        await evaluate(`(() => {
          const callout = document.querySelector('#individual-license').getBoundingClientRect()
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
        await captureViewport(
          purchaseStateCaptures,
          'mercadopago-live-ready-' + theme + '-' + width + 'px.png',
        )
      }
      assert.equal(
        await evaluate(
          "document.querySelector('#individual-license .hosted-checkout__template-action--ready') === null",
        ),
        true,
        'the purchase action is replaced in place after starting Mercado Pago',
      )
      assert.ok(
        (await evaluate(
          "document.querySelector('#individual-license').getBoundingClientRect().height",
        )) <
          purchaseCardHeight + 180,
        `the active attempt should not reserve a large blank area at ${width}px`,
      )
      assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .experience-inline-checkout').length",
        ),
        1,
        'the compact card keeps one checkout component for the active attempt',
      )

      if (width === 1280 && theme === 'light') {
        await send('Page.reload', { ignoreCache: true })
        await waitFor(
          () =>
            evaluate(
              "window.__checkoutPostCount === 0 && document.querySelector('#individual-license-title')?.textContent.trim() === 'Completa tu regalo' && document.querySelector('#individual-license-title')?.getBoundingClientRect().width <= 1 && document.querySelector('#individual-license .hosted-checkout__next-step')?.textContent.trim() === 'Pago pendiente' && Boolean(document.querySelector('#individual-license .hosted-checkout__template-continue')) && Boolean(document.querySelector('#individual-license .hosted-checkout__template-actions button'))",
            ),
          'restoring the same active attempt after returning from Mercado Pago',
        )
        assert.deepEqual(
          await evaluate(`(() => ({
            heading: document.querySelector('#individual-license-title')?.textContent.trim(),
            headingHidden: document.querySelector('#individual-license-title')?.getBoundingClientRect().width <= 1,
            continuationLinks: document.querySelectorAll('#individual-license .hosted-checkout__template-continue').length,
            statusButtons: document.querySelectorAll('#individual-license .hosted-checkout__template-actions button').length,
            retryButtons: [...document.querySelectorAll('#individual-license .hosted-checkout__template-actions button')].filter(button => button.textContent.includes('Reintentar el mismo intento')).length,
            newAttemptButtons: document.querySelectorAll('#individual-license .hosted-checkout__template-action--ready').length,
            continuationActionCount: document.querySelectorAll('#individual-license .hosted-checkout__template-actions a').length,
            hasWizard: Boolean(document.querySelector('.purchase-wizard-progress, .purchase-wizard-actions, .purchase-wizard-next')),
            postCount: window.__checkoutPostCount,
          }))()`),
          {
            heading: 'Completa tu regalo',
            headingHidden: true,
            continuationLinks: 1,
            statusButtons: 1,
            retryButtons: 0,
            newAttemptButtons: 0,
            continuationActionCount: 1,
            hasWizard: false,
            postCount: 0,
          },
        )
        await evaluate(
          "document.querySelector('#individual-license .hosted-checkout__template-actions button').click()",
        )
        await waitFor(
          () =>
            evaluate(
              "document.querySelector('#individual-license .hosted-checkout__template-continue') !== null && window.__checkoutPostCount === 0",
            ),
          'checking the recovered payment without creating another attempt',
        )
      }

      await evaluate(
        "window.__hostedAttemptStatus = 'succeeded'; document.querySelector('#individual-license .hosted-checkout__template-actions button').click()",
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchased-card .experience-purchased-copy button')?.textContent.includes('Personalizar mi regalo')",
          ),
        'confirmed purchase and personalization action at ' + width,
      )
      assert.equal(
        await evaluate("document.querySelector('#individual-license .hosted-checkout') === null"),
        true,
        'the confirmed purchase replaces checkout with the personalization state',
      )
      assert.equal(
        await evaluate('window.__checkoutPostCount'),
        width === 1280 && theme === 'light' ? 0 : 1,
        'status checks never create another payment attempt at ' + width + 'px',
      )
      if (purchaseStateCaptures)
        await captureViewport(
          purchaseStateCaptures,
          'purchase-confirmed-' + theme + '-' + width + 'px.png',
        )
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
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'#inline-template-checkout select[aria-label="Medio de pago"]\'))',
        ),
      'the provider selector next to the inline checkout',
    )
    assert.match(
      await evaluate(
        "document.querySelector('#individual-license .hosted-checkout__template-action--ready button').innerText",
      ),
      /Comprar mi regalo/,
    )
    await evaluate(`(() => {
      const selector = document.querySelector('#inline-template-checkout select[aria-label="Medio de pago"]');
      selector.value = 'paypal';
      selector.dispatchEvent(new Event('change', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#individual-license .hosted-checkout__template-action--ready button')?.innerText.includes('PayPal')",
        ),
      'the continuation label to follow the selected provider',
    )
    const mobileProviderLayout = await evaluate(`(() => {
      const selector = document.querySelector('#inline-template-checkout select[aria-label="Medio de pago"]').getBoundingClientRect();
      const button = document.querySelector('#individual-license .hosted-checkout__template-action--ready button').getBoundingClientRect();
      return {
        viewport: document.documentElement.clientWidth,
        document: document.documentElement.scrollWidth,
        selectorRight: selector.right,
        selectorBottom: selector.bottom,
        buttonTop: button.top,
        buttonRight: button.right,
        sameRow: Math.abs(selector.top - button.top) < 12,
        checkoutCount: document.querySelectorAll('#individual-license .experience-inline-checkout').length,
      };
    })()`)
    assert.ok(mobileProviderLayout.document <= mobileProviderLayout.viewport)
    assert.ok(mobileProviderLayout.selectorRight <= mobileProviderLayout.viewport + 1)
    assert.ok(mobileProviderLayout.buttonRight <= mobileProviderLayout.viewport + 1)
    assert.ok(mobileProviderLayout.selectorBottom <= mobileProviderLayout.buttonTop)
    assert.equal(mobileProviderLayout.sameRow, false)
    assert.equal(mobileProviderLayout.checkoutCount, 1)
    await captureViewport(purchaseStateCaptures, 'purchase-provider-selector-mobile.png')

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=yape-direct&locale=es&theme=dark',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'the Yape purchase offer',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('#inline-template-checkout .yape-checkout button:not(:disabled)'))",
        ),
      'the inline Yape action',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('#individual-license .experience-inline-checkout').length",
      ),
      1,
    )
    assert.equal(
      await evaluate("document.querySelectorAll('#individual-license .yape-checkout').length"),
      1,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('#individual-license .experience-purchase-total')?.textContent.includes('10.00')",
      ),
      true,
      'the confirmed total remains visible in the purchase card',
    )
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)
    await captureViewport(purchaseStateCaptures, 'purchase-review-yape-dark-mobile.png')

    const captureInlineCulqiState = async (filename) => {
      await captureViewport(purchaseStateCaptures, filename)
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
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#inline-template-checkout select'))"),
        'Culqi provider selector at ' + width,
      )
      assert.match(
        await evaluate(
          "document.querySelector('#individual-license-title')?.textContent.trim() || ''",
        ),
        /completa tu regalo/i,
      )
      assert.equal(
        await evaluate(
          "document.querySelectorAll('#individual-license .hosted-checkout, #individual-license .yape-checkout').length",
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
        callout: document.querySelector('#individual-license').getBoundingClientRect().height,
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

    await evaluate(`(() => {
      sessionStorage.removeItem('manage-template.template-payment.91.91');
      sessionStorage.removeItem('manage-template.hosted.91.template.91');
      sessionStorage.removeItem('manage-template.yape.91.template.91');
    })()`)
    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=hosted-failure&locale=es',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.experience-safe-payment'))"),
      'the retryable purchase offer',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready button'))",
        ),
      'the review step continuation action',
    )
    await evaluate(
      "document.querySelector('#individual-license .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 1 && Boolean(document.querySelector('#individual-license .hosted-checkout__template-action--ready button'))",
        ),
      'the inline continuation action to return after a payment preparation failure',
    )
    assert.equal(
      await evaluate(
        "document.querySelector('#inline-template-checkout').contains(document.querySelector('#individual-license .hosted-checkout__template-action--ready button'))",
      ),
      true,
      'retry stays in the same purchase card',
    )
    assert.equal(await evaluate("document.querySelector('#individual-license').hidden"), false)
    assert.match(
      await evaluate(
        "document.querySelector('#individual-license-title')?.textContent.trim() || ''",
      ),
      /complete your gift|completa tu regalo/i,
      'the purchase card remains visible after a recoverable start error',
    )
    assert.equal(
      await evaluate(
        "document.querySelectorAll('#individual-license .experience-inline-checkout').length",
      ),
      1,
    )
    await captureElement('#individual-license', 'inline-checkout-options-1280px.png')
    await evaluate(
      "document.querySelector('#individual-license .hosted-checkout__template-action--ready button').click()",
    )
    await waitFor(
      () =>
        evaluate(
          "window.__checkoutPostCount === 2 && Boolean(document.querySelector('#individual-license .hosted-checkout__next-step'))",
        ),
      'payment preparation to succeed when retried in the review step',
    )

    await send('Page.navigate', {
      url: origin + '/catalog?template=purchased-gift&scenario=hosted-mercadopago&guest',
    })
    await waitFor(
      () => evaluate("!!document.querySelector('.experience-safe-payment')"),
      'guest purchase summary',
    )
    assert.equal(await evaluate("!!document.querySelector('#individual-license')"), false)
    const guestButtonState = await evaluate(`(() => ({
      label: document.querySelector('.experience-purchase-callout button')?.textContent.replace(/\\s+/g, ' ').trim(),
      language: document.documentElement.lang,
    }))()`)
    assert.equal(
      guestButtonState.label,
      guestButtonState.language.startsWith('es') ? 'Comprar mi regalo' : 'Buy my gift',
    )
    if (quoteCaptureDir) {
      for (const [name, width, height, mobile] of [
        ['desktop', 1280, 900, false],
        ['mobile', 390, 844, true],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile,
        })
        await waitFor(() => evaluate(`window.innerWidth === ${width}`), `${name} guest viewport`)
        await captureElement('.experience-purchase-callout', `mercadopago-guest-pay-${name}.png`)
      }
    }
    await evaluate("document.querySelector('.experience-purchase-callout button').click()")
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/login' && new URLSearchParams(location.search).get('redirect') === '/catalog?template=purchased-gift'",
        ),
      'sign-in with return path',
    )
    assert.equal(await evaluate('window.__checkoutPostCount'), 0)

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
      try {
        await waitFor(
          () => evaluate('Boolean(document.querySelector(' + JSON.stringify(selector) + '))'),
          scenario,
        )
      } catch (failure) {
        const state = await evaluate(`(() => ({
          path: location.href,
          commerceText: document.querySelector('.experience-commerce')?.innerText,
          calloutText: document.querySelector('.experience-purchase-callout')?.innerText,
          calloutDisplay: document.querySelector('.experience-purchase-callout') ? getComputedStyle(document.querySelector('.experience-purchase-callout')).display : null,
          cardHidden: document.querySelector('#individual-license')?.hidden ?? null,
          busy: document.querySelector('.template-experience')?.getAttribute('aria-busy'),
          offerNote: document.querySelector('.experience-offer-note')?.textContent.trim() || null,
          summary: document.querySelector('.template-purchase-summary')?.innerText || null,
          quoteRequests: window.__purchaseOfferRequests,
        }))()`)
        throw new Error(`${failure.message}: ${JSON.stringify(state)}`, { cause: failure })
      }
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
    const assertSingleQuoteLoading = async (_panelOpen, label) => {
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
      assert.equal(state.panelHidden, false, label + ': compact card stays visible')
      assert.equal(state.titleVisible, true, label + ': title stays visible')
      assert.equal(state.calloutMessages + state.panelMessages, 1, label + ': one loading message')
      assert.equal(state.calloutMessages, 0, label + ': loading message stays in the compact card')
      assert.equal(state.panelMessages, 1, label + ': loading message stays in the compact card')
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
            methods: Boolean(document.querySelector('.experience-payment-brands, .experience-inline-checkout')),
            status: document.querySelector('#individual-license [role=status]')?.textContent.trim() || '',
          })`)
          assert.equal(loadingState.stalePrice, false)
          assert.equal(loadingState.methods, false)
          assert.match(
            loadingState.status,
            /loading individual purchase options|cargando las opciones de compra individual/i,
          )
          await assertSingleQuoteLoading(
            false,
            'currency change with the panel closed at ' + width + 'px',
          )
          await captureElement('#individual-license', 'currency-loading-' + width + 'px.png')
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
            () => evaluate("Boolean(document.querySelector('#individual-license [role=alert]'))"),
            'a visible error for the failed USD quote at ' + width + 'px',
          )
          const failedState = await evaluate(`({
            stalePrice: Boolean(document.querySelector('.experience-purchase-total')),
            methods: Boolean(document.querySelector('.experience-payment-brands, .experience-inline-checkout')),
            error: document.querySelector('#individual-license [role=alert]')?.textContent.trim() || '',
          })`)
          assert.equal(failedState.stalePrice, false)
          assert.equal(failedState.methods, false)
          assert.match(
            failedState.error,
            /could not|couldn.t|no pudimos|no se pudieron|no se pudo|unavailable/i,
          )
          await captureElement('#individual-license', 'currency-failed-' + width + 'px.png')
          const previousRequestCount = await evaluate('window.__purchaseOfferRequests.length')
          await waitFor(
            () =>
              evaluate(
                "[...document.querySelectorAll('#individual-license button')].some(button => /retry|reintentar/i.test(button.textContent) && !button.disabled)",
              ),
            'a retry action for the failed quote at ' + width + 'px',
          )
          await evaluate(
            "[...document.querySelectorAll('#individual-license button')].find(button => /retry|reintentar/i.test(button.textContent) && !button.disabled).click()",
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
          assert.equal(retryLoadingState.panelHidden, false)
          assert.equal(retryLoadingState.titleVisible, true)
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
      assert.equal(await evaluate("document.querySelector('#individual-license')?.hidden"), false)
      assert.equal(
        await evaluate(
          "Boolean(document.querySelector('#individual-license-title')?.getClientRects().length)",
        ),
        true,
      )

      let requestCount = await evaluate('window.__purchaseOfferRequests.length')
      await selectCurrency('USD')
      await waitForOfferRefresh(requestCount, 'USD', 'es', 'PEN to USD quote at ' + width + 'px')
      await assertSingleQuoteLoading(false, 'PEN to USD in the compact card at ' + width + 'px')
      if (quoteCaptureDir)
        await captureElement(
          '#individual-license',
          'currency-pen-to-usd-loading-' + width + 'px.png',
        )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.experience-purchase-total')?.textContent.includes('US$')",
          ),
        'confirmed USD quote at ' + width + 'px',
      )
      assert.equal(await evaluate("document.querySelector('#individual-license')?.hidden"), false)
      assert.equal(
        await evaluate(
          "Boolean(document.querySelector('#individual-license-title')?.getClientRects().length)",
        ),
        true,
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
        'Completa tu regalo',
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
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Complete your gift' && document.querySelector('.template-offer-extras input[type=checkbox]') !== null && document.querySelector('.experience-purchase-total')?.textContent.includes('S/')",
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
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Completa tu regalo' && document.querySelector('.template-offer-extras input[type=checkbox]') !== null && document.querySelector('.experience-purchase-total')?.textContent.includes('S/')",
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
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Completa tu regalo' && document.querySelector('.template-offer-extras input[type=checkbox]')?.checked === true && document.querySelector('.experience-purchase-total')?.textContent.includes('12.50') && document.querySelector('.template-purchase-summary') !== null",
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
            "document.querySelector('#individual-license-title')?.textContent.trim() === 'Completa tu regalo' && document.querySelector('.template-offer-packages input[type=radio]:checked') !== null && document.querySelector('.experience-purchase-total')?.textContent.includes('12.50')",
          ),
        'confirmed duration options at ' + width + 'px',
      )
    }
  },
)
