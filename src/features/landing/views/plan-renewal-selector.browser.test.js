import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const plans = [
  {
    key: 'free',
    name: 'FREE',
    type: 'free',
    description: 'Empieza gratis.',
    icon: 'pi pi-sparkles',
    is_recommended: false,
    price_state: 'free_reference',
    prices: [],
    benefits: [],
  },
  ...[
    ['plus', 'PLUS', 12, false],
    ['pro', 'PRO', 13, true],
    ['ultra', 'ULTRA', 14, false],
  ].map(([key, name, id, recommended]) => ({
    key,
    name,
    type: 'subscription',
    description: name + ' plan description.',
    icon: key === 'ultra' ? 'pi pi-infinity' : 'pi pi-bolt',
    is_recommended: recommended,
    price_state: 'confirmed',
    prices: [
      {
        id,
        currency: 'PEN',
        amount_minor: id * 100,
        billing_mode: 'prepaid_pass',
        period_days: 30,
        credits_included: null,
        checkout_methods: [{ key: 'card', provider: 'culqi' }],
        offer_version: 'a'.repeat(64),
      },
      {
        id: id + 20,
        currency: 'USD',
        amount_minor: id * 100,
        billing_mode: 'prepaid_pass',
        period_days: 30,
        credits_included: null,
        checkout_methods: [{ key: 'card', provider: 'culqi' }],
        offer_version: 'a'.repeat(64),
      },
    ],
    benefits: [
      {
        key: 'max_active_pages',
        label: 'Páginas activas',
        value_type: 'number',
        value: id,
        included: true,
      },
    ],
  })),
]

const renewableSubscriptions = [
  {
    plan_key: 'plus',
    logical_subscription_id: '11111111-1111-4111-8111-111111111111',
    paid_until: '2027-01-14T04:59:00.000Z',
  },
  {
    plan_key: 'plus',
    logical_subscription_id: '22222222-2222-4222-8222-222222222222',
    paid_until: '2027-02-14T04:59:00.000Z',
  },
]

test(
  'renewal cards and selectors handle zero, one and multiple subscriptions across themes and viewports',
  { timeout: 90_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      define: {
        'import.meta.env.VITE_DEFAULT_PRICE_CURRENCY': JSON.stringify('PEN'),
      },
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: [
        'const nativeFetch = window.fetch.bind(window);',
        'const query = new URL(location.href).searchParams;',
        'localStorage.setItem("manage-template.locale", "es");',
        'localStorage.setItem("manage-template.commercial-currency", "PEN");',
        'localStorage.setItem("manage-template.theme", query.get("theme") || "light");',
        'const planCatalog = ' + JSON.stringify(plans) + ';',
        'const renewalOptions = ' + JSON.stringify(renewableSubscriptions) + ';',
        'if (query.get("providers") === "all") {',
        '  for (const plan of planCatalog) for (const price of plan.prices || []) price.checkout_methods = [',
        '    { key: "card", provider: "culqi" },',
        '    { key: "card", provider: "mercadopago" },',
        '    { key: "yape", provider: "mercadopago" },',
        '  ];',
        '}',
        'window.fetch = (request, ...options) => {',
        '  const path = new URL(typeof request === "string" ? request : request.url, location.href).pathname;',
        '  const response = (body, status = 200) => Promise.resolve(new Response(body === null ? null : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));',
        '  if (path === "/sanctum/csrf-cookie") return response(null, 204);',
        '  if (path === "/api/v1/auth/me") return response({ data: { id: 64, name: "Renewal Buyer", email: "renewal@example.test", permissions: {}, roles: ["user"] } });',
        '  if (path === "/api/v1/plans/availability") return response({ available: true });',
        '  if (path === "/api/v1/plans") return response({ data: planCatalog });',
        '  if (path === "/api/v1/checkout/subscription-options") return response({ subscriptions: renewalOptions.slice(0, Number(query.get("count") || 0)) });',
        '  if (path.startsWith("/api/v1/")) return response({ data: [] });',
        '  return nativeFetch(request, ...options);',
        '};',
      ].join('\n'),
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const screenshots = process.env.PLAN_RENEWAL_SCREENSHOT_DIR
      ? resolve(process.env.PLAN_RENEWAL_SCREENSHOT_DIR)
      : null
    if (screenshots) await mkdir(screenshots, { recursive: true })
    const cases = []
    for (const count of [0, 1, 2]) {
      for (const width of [390, 1440]) {
        for (const theme of ['light', 'dark']) cases.push({ count, width, theme })
      }
    }

    for (const scenario of cases) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: scenario.width,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: scenario.width < 768,
      })
      await send('Page.navigate', {
        url: origin + '/pricing?count=' + scenario.count + '&theme=' + scenario.theme,
      })
      await waitFor(
        () => evaluate('document.querySelectorAll(".pricing-card").length === 4'),
        'four pricing cards (' +
          scenario.count +
          ', ' +
          scenario.theme +
          ', ' +
          scenario.width +
          'px)',
      )
      await waitFor(
        () => evaluate('!document.querySelector("#app-boot")'),
        'application boot screen dismissal',
      )
      await waitFor(
        () =>
          evaluate(
            'Array.from(document.querySelectorAll(".pricing-card")).every((card) => card.getAnimations().every((animation) => animation.playState === "finished"))',
          ),
        'pricing card entrance animations to finish',
      )
      const actionLabel = scenario.count === 0 ? 'Obtener Plus' : 'Renovar Plus'
      await waitFor(
        () =>
          evaluate(
            'document.querySelector(".pricing-card:nth-child(2) .pricing-continue-button")?.innerText.trim() === ' +
              JSON.stringify(actionLabel),
          ),
        'PLUS ' + actionLabel + ' label (' + scenario.count + ' subscriptions)',
      )

      const layout = await evaluate(
        "(() => { const cards = Array.from(document.querySelectorAll('.pricing-card')); const plus = cards[1]; return { label: plus.querySelector('.pricing-continue-button')?.innerText.trim() || '', selectors: plus.querySelectorAll('.hosted-checkout select').length, summary: plus.querySelector('.pricing-current-plan')?.innerText.trim() || '', cardRows: cards.map((card) => { const button = card.querySelector('.pricing-continue-button').getBoundingClientRect(); const benefits = card.querySelector('.pricing-benefits').getBoundingClientRect(); return { buttonTop: button.top, buttonBottom: button.bottom, benefitsTop: benefits.top }; }), scrollWidth: document.documentElement.scrollWidth, viewportWidth: window.innerWidth }; })()",
      )
      assert.equal(layout.label, actionLabel)
      assert.equal(layout.selectors, 0)
      assert.equal(Boolean(layout.summary), scenario.count > 0)
      if (scenario.count === 1) assert.match(layout.summary, /Tu plan actual.*13 ene\.? 2027/)
      if (scenario.count > 1) assert.equal(layout.summary, 'Tu plan actual')
      assert.ok(layout.scrollWidth <= layout.viewportWidth + 1)
      assert.ok(
        layout.cardRows.every(({ buttonBottom, benefitsTop }) => buttonBottom <= benefitsTop),
      )
      if (scenario.width >= 768) {
        for (const key of ['buttonTop', 'benefitsTop']) {
          const positions = layout.cardRows.map((row) => row[key])
          assert.ok(
            Math.max(...positions) - Math.min(...positions) <= 3,
            key +
              ' should align for ' +
              scenario.count +
              ' renewals in ' +
              scenario.theme +
              ': ' +
              JSON.stringify(layout.cardRows),
          )
        }
      }

      const capture =
        (scenario.count === 0 && scenario.width === 1440 && scenario.theme === 'dark') ||
        (scenario.count === 1 && scenario.width === 1440 && scenario.theme === 'light') ||
        (scenario.count === 2 && scenario.width === 1440 && scenario.theme === 'dark') ||
        (scenario.count === 0 && scenario.width === 390 && scenario.theme === 'light') ||
        (scenario.count === 1 && scenario.width === 390 && scenario.theme === 'dark') ||
        (scenario.count === 2 && scenario.width === 390 && scenario.theme === 'light')
      if (screenshots && capture) {
        const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
        await writeFile(
          join(
            screenshots,
            'renewals-' + scenario.count + '-' + scenario.width + '-' + scenario.theme + '.png',
          ),
          Buffer.from(data, 'base64'),
        )
      }
    }

    for (const count of [1, 2]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: 1440,
        height: 1050,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await send('Page.navigate', {
        url: origin + '/pricing?count=' + count + '&theme=light&providers=all',
      })
      await waitFor(
        () =>
          evaluate(
            '!document.querySelector("#app-boot") && document.querySelectorAll(".pricing-card").length === 4',
          ),
        'renewal checkout providers loaded for ' + count + ' subscriptions',
      )
      await waitFor(
        () =>
          evaluate(
            'Array.from(document.querySelectorAll(".pricing-card")).every((card) => card.getAnimations().every((animation) => animation.playState === "finished"))',
          ),
        'provider pricing card entrance animations to finish',
      )

      const hostedState = await evaluate(
        "(() => { const cards = Array.from(document.querySelectorAll('.pricing-card')); const card = cards[1]; return { hostedLabel: card.querySelector('.hosted-checkout button')?.innerText.trim() || '', hostedSelectorCount: card.querySelectorAll('.hosted-checkout select').length, cardSummary: card.querySelector('.pricing-current-plan')?.innerText.trim() || '', yapeLabel: card.querySelector('.yape-checkout > button')?.innerText.trim() || '', cardRows: cards.map((entry) => { const button = entry.querySelector('.pricing-continue-button').getBoundingClientRect(); const benefits = entry.querySelector('.pricing-benefits').getBoundingClientRect(); return { buttonTop: button.top, benefitsTop: benefits.top }; }) }; })()",
      )
      assert.equal(hostedState.hostedLabel, 'Renovar Plus')
      assert.equal(hostedState.yapeLabel, 'Renovar Plus')
      assert.equal(hostedState.hostedSelectorCount, count > 1 ? 1 : 0)
      assert.equal(Boolean(hostedState.cardSummary), true)
      if (count === 1) assert.match(hostedState.cardSummary, /Tu plan actual.*13 ene\.? 2027/)
      const buttonPositions = hostedState.cardRows.map((row) => row.buttonTop)
      assert.ok(
        Math.max(...buttonPositions) - Math.min(...buttonPositions) <= 3,
        'primary buttons should stay aligned with all payment providers and ' +
          count +
          ' renewals: ' +
          JSON.stringify(hostedState.cardRows),
      )

      if (count > 1) {
        const selectedHostedSubscription = await evaluate(
          "(() => { const select = document.querySelector('.pricing-card:nth-child(2) .hosted-checkout select'); select.value = '22222222-2222-4222-8222-222222222222'; select.dispatchEvent(new Event('change', { bubbles: true })); return select.value; })()",
        )
        assert.equal(selectedHostedSubscription, '22222222-2222-4222-8222-222222222222')
      }

      await evaluate(
        "document.querySelector('.pricing-card:nth-child(2) .yape-checkout > button')?.click()",
      )
      await waitFor(
        () =>
          evaluate('Boolean(document.querySelector(".yape-checkout-dialog .yape-dialog-panel"))'),
        'Yape renewal dialog for ' + count + ' subscriptions',
      )
      const yapeDialog = await evaluate(
        "(() => ({ selectorCount: document.querySelectorAll('.yape-checkout-dialog .yape-field select').length, summary: document.querySelector('.yape-checkout-dialog .renewal-current-plan')?.innerText.trim() || '', optionLabels: Array.from(document.querySelectorAll('.yape-checkout-dialog .yape-field option'), (option) => option.textContent.trim()) }))()",
      )
      assert.equal(yapeDialog.selectorCount, count > 1 ? 1 : 0)
      if (count === 1) assert.match(yapeDialog.summary, /Tu plan actual.*13 ene\.? 2027/)
      if (count > 1) {
        assert.match(yapeDialog.optionLabels[1], /Tu plan actual.*13 ene\.? 2027/)
        assert.match(yapeDialog.optionLabels[2], /Tu plan actual.*13 feb\.? 2027/)
        const selectedYapeSubscription = await evaluate(
          "(() => { const select = document.querySelector('.yape-checkout-dialog .yape-field select'); select.value = '22222222-2222-4222-8222-222222222222'; select.dispatchEvent(new Event('change', { bubbles: true })); return select.value; })()",
        )
        assert.equal(selectedYapeSubscription, '22222222-2222-4222-8222-222222222222')
      }
      await evaluate(
        "document.querySelector('.yape-checkout-dialog .p-dialog-close-button')?.click()",
      )
      await waitFor(
        () => evaluate('!document.querySelector(".yape-checkout-dialog .yape-dialog-panel")'),
        'Yape renewal dialog close',
      )

      const cardButtonPoint = await evaluate(
        "(() => { const rect = document.querySelector('.pricing-card:nth-child(2) .pricing-continue-button').getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }; })()",
      )
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...cardButtonPoint,
        button: 'left',
        clickCount: 1,
      })
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        ...cardButtonPoint,
        button: 'left',
        clickCount: 1,
      })
      await waitFor(
        () => evaluate('Boolean(document.querySelector(".checkout-panel"))'),
        'card checkout dialog',
      )
      const cardCheckout = await evaluate(
        "(() => ({ selectorCount: document.querySelectorAll('.checkout-panel .checkout-subscription-link select').length, summary: document.querySelector('.checkout-renewal-summary')?.innerText.trim() || '', optionLabels: Array.from(document.querySelectorAll('.checkout-subscription-link option'), (option) => option.textContent.trim()) }))()",
      )
      assert.equal(cardCheckout.selectorCount, count > 1 ? 1 : 0)
      assert.equal(Boolean(cardCheckout.summary), count === 1)
      if (count === 1) assert.match(cardCheckout.summary, /Tu plan actual.*13 ene\.? 2027/)
      if (count > 1) {
        assert.match(cardCheckout.optionLabels[1], /Tu plan actual.*13 ene\.? 2027/)
        assert.match(cardCheckout.optionLabels[2], /Tu plan actual.*13 feb\.? 2027/)
        const selectedCardSubscription = await evaluate(
          "(() => { const select = document.querySelector('.checkout-panel .checkout-subscription-link select'); select.value = '22222222-2222-4222-8222-222222222222'; select.dispatchEvent(new Event('change', { bubbles: true })); return select.value; })()",
        )
        assert.equal(selectedCardSubscription, '22222222-2222-4222-8222-222222222222')
      }
    }

    await vite.close()
  },
)
