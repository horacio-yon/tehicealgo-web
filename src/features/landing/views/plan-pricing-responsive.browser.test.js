import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const plans = [
  {
    key: 'free',
    name: 'FREE',
    type: 'free',
    description: 'Empieza con una dedicatoria.',
    icon: 'pi pi-sparkles',
    is_recommended: false,
    price_state: 'free_reference',
    prices: [],
    benefits: [
      {
        key: 'max_active_pages',
        label: 'Páginas activas',
        value_type: 'number',
        value: 1,
        included: true,
      },
      {
        key: 'max_images',
        label: 'Imágenes por página',
        value_type: 'number',
        value: 3,
        included: true,
      },
      {
        key: 'premium_templates_quota',
        label: 'Plantillas premium por período',
        value_type: 'number',
        value: 0,
        included: true,
      },
      {
        key: 'premium_templates_preview',
        label: 'Vista previa de plantillas premium',
        value_type: 'boolean',
        value: true,
        included: true,
      },
      {
        key: 'premium_templates_unlimited',
        label: 'Plantillas premium ilimitadas',
        value_type: 'boolean',
        value: false,
        included: false,
      },
      {
        key: 'remove_watermark',
        label: 'Sin marca de agua',
        value_type: 'boolean',
        value: false,
        included: false,
      },
      {
        key: 'permanent_publications',
        label: 'Publicaciones permanentes',
        value_type: 'boolean',
        value: false,
        included: false,
      },
      {
        key: 'page_lifetime_value',
        label: 'Vigencia de publicación',
        value_type: 'number',
        value: 48,
        included: true,
      },
    ],
  },
  ...[
    ['plus', 'PLUS', 'pi pi-bolt', 990, 3, 6, 2, 5, false],
    ['pro', 'PRO', 'pi pi-crown', 1990, 5, 10, 4, 10, true],
    ['ultra', 'ULTRA', 'pi pi-infinity', 3990, 10, 15, 10, 20, false],
  ].map(
    ([key, name, icon, amount_minor, activePages, images, subdomains, musicSize, recommended]) => ({
      key,
      name,
      type: 'subscription',
      description: `${name} plan description from the catalog.`,
      icon,
      is_recommended: recommended,
      price_state: 'confirmed',
      prices: [
        {
          id: amount_minor,
          currency: 'PEN',
          amount_minor,
          billing_mode: 'prepaid_pass',
          period_days: 30,
          credits_included: null,
          checkout_methods: [
            { key: 'card', provider: 'culqi' },
            { key: 'card', provider: 'mercadopago' },
          ],
          offer_version: 'a'.repeat(64),
        },
        {
          id: amount_minor + 10_000,
          currency: 'USD',
          amount_minor,
          billing_mode: 'prepaid_pass',
          period_days: 30,
          credits_included: null,
          checkout_methods: [
            { key: 'card', provider: 'culqi' },
            { key: 'card', provider: 'mercadopago' },
          ],
          offer_version: 'a'.repeat(64),
        },
      ],
      benefits: [
        {
          key: 'max_active_pages',
          label: 'Páginas activas',
          value_type: 'number',
          value: activePages,
          included: true,
        },
        {
          key: 'max_images',
          label: 'Imágenes por página',
          value_type: 'number',
          value: images,
          included: true,
        },
        {
          key: 'max_custom_subdomains',
          label: 'Subdominios personalizados',
          value_type: 'number',
          value: subdomains,
          included: true,
        },
        {
          key: 'music_enabled',
          label: 'Música personalizada',
          value_type: 'boolean',
          value: true,
          included: true,
        },
        {
          key: 'max_music_files',
          label: 'Archivos de música por página',
          value_type: 'number',
          value: 1,
          included: true,
        },
        {
          key: 'max_music_size_mb',
          label: 'Tamaño máximo de música',
          value_type: 'number',
          value: musicSize,
          included: true,
        },
        {
          key: 'premium_templates_quota',
          label: 'Plantillas premium por período',
          value_type: 'number',
          value: key === 'ultra' ? 0 : key === 'pro' ? 5 : 2,
          included: true,
        },
        {
          key: 'premium_templates_unlimited',
          label: 'Plantillas premium ilimitadas',
          value_type: 'boolean',
          value: key === 'ultra',
          included: key === 'ultra',
        },
        {
          key: 'remove_watermark',
          label: 'Sin marca de agua',
          value_type: 'boolean',
          value: true,
          included: true,
        },
        {
          key: 'page_lifetime_mode',
          label: 'Vigencia de publicación',
          value_type: 'enum',
          value: key === 'ultra' ? 'permanent' : 'plan_period',
          included: true,
        },
        {
          key: 'permanent_publications',
          label: 'Publicaciones permanentes',
          value_type: 'boolean',
          value: key === 'ultra',
          included: key === 'ultra',
        },
      ],
    }),
  ),
]

test(
  'pricing cards remain responsive at requested widths and render catalog restrictions',
  { timeout: 60_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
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
        'window.fetch = (request, ...options) => {',
        '  const path = new URL(typeof request === "string" ? request : request.url, location.href).pathname;',
        '  const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));',
        '  if (path === "/api/v1/account/me") return response({ message: "Unauthenticated." }, 401);',
        '  if (path === "/api/v1/public/plans/availability") return response({ available: true });',
        `  if (path === "/api/v1/public/plans") return response({ data: ${JSON.stringify(plans)} });`,
        '  return nativeFetch(request, ...options);',
        '};',
      ].join('\n'),
    })

    await send('Page.navigate', {
      url: `http://127.0.0.1:${vite.httpServer.address().port}/pricing`,
    })
    await waitFor(
      () => evaluate('document.querySelectorAll(".pricing-card").length === 4'),
      'four plan cards from the catalog',
    )
    await waitFor(
      () =>
        evaluate(
          'document.querySelector(".pricing-gift-image")?.complete && document.querySelector(".pricing-gift-image")?.naturalWidth > 0',
        ),
      'transparent gift-box illustration',
    )
    assert.equal(
      await evaluate('new URL(document.querySelector(".pricing-gift-image").src).pathname'),
      '/gift-detail/gift-box-includes.webp',
    )
    await waitFor(
      () =>
        evaluate(
          'document.querySelector(".pricing-renewal-note")?.innerText.includes("Sin cobros automáticos")',
        ),
      'manual renewal note',
    )
    await waitFor(
      () => evaluate('!document.querySelector("#app-boot")'),
      'application boot screen dismissal',
    )

    const freeBenefits = await evaluate(
      'Array.from(document.querySelectorAll(".pricing-card:first-child .pricing-benefits li"), (item) => item.innerText).join(" | ")',
    )
    assert.match(freeBenefits, /Publicación durante 2 días/)
    assert.match(freeBenefits, /marca de agua/i)
    assert.match(freeBenefits, /Vista previa de plantillas premium/)
    assert.doesNotMatch(freeBenefits, /0|ilimitadas|permanentes|Sin marca de agua/)
    assert.match(
      await evaluate(
        'document.querySelector(".pricing-card--recommended .pricing-plan-description")?.innerText || ""',
      ),
      /posibilidades para sorprender/i,
    )
    assert.equal(
      await evaluate('document.querySelectorAll(".pricing-card--recommended").length'),
      1,
    )
    assert.equal(
      await evaluate(
        'document.querySelector(".pricing-card--recommended .pricing-plan-icon i")?.className',
      ),
      'pi pi-crown',
    )
    assert.equal(
      await evaluate('Boolean(document.querySelector(".pricing-plan-diamond"))'),
      true,
      'ULTRA uses a drawn diamond instead of the infinity icon',
    )
    assert.equal(
      await evaluate('Boolean(document.querySelector(".pricing-card .pi-infinity"))'),
      false,
    )
    const visualAlignment = await evaluate(`(() => {
      const cards = Array.from(document.querySelectorAll('.pricing-card'));
      const positions = cards.map((card) => {
        const cardTop = card.getBoundingClientRect().top;
        const icon = card.querySelector('.pricing-plan-icon').getBoundingClientRect();
        const title = card.querySelector('.pricing-plan-title-row h2').getBoundingClientRect();
        const price = card.querySelector('.pricing-price-block').getBoundingClientRect();
        const button = card.querySelector('.pricing-continue-button').getBoundingClientRect();
        return {
          iconAboveTitle: icon.bottom < title.top,
          priceTop: price.top - cardTop,
          separatorBottom: price.bottom - cardTop,
          buttonTop: button.top - cardTop,
        };
      });
      return {
        positions,
        columns: getComputedStyle(document.querySelector('.pricing-grid--subscriptions'))
          .gridTemplateColumns.trim().split(/\\s+/).length,
        headingWeight: Number(getComputedStyle(document.querySelector('.pricing-heading .public-title')).fontWeight),
        priceWeight: Number(getComputedStyle(document.querySelector('.pricing-price-amount')).fontWeight),
        freePrice: document.querySelector('.pricing-card:first-child .pricing-price-amount')?.innerText.trim(),
        paidPeriod: document.querySelector('.pricing-card:nth-child(2) .pricing-price-details')?.innerText.trim(),
      };
    })()`)
    assert.ok(visualAlignment.positions.every(({ iconAboveTitle }) => iconAboveTitle))
    for (const key of ['priceTop', 'separatorBottom', 'buttonTop']) {
      if (key === 'separatorBottom' && visualAlignment.columns === 1) continue
      const values = visualAlignment.positions.map((position) => position[key])
      assert.ok(
        Math.max(...values) - Math.min(...values) <= 1.5,
        `${key} should align across the cards: ${JSON.stringify(visualAlignment.positions)}`,
      )
    }
    assert.ok(visualAlignment.headingWeight >= 600 && visualAlignment.headingWeight <= 700)
    assert.ok(visualAlignment.priceWeight >= 600 && visualAlignment.priceWeight <= 700)
    assert.equal(visualAlignment.freePrice, 'S/ 0')
    assert.match(visualAlignment.paidPeriod, /30 days|30 días/i)

    const openCurrencyMenu = async () => {
      const point = await evaluate(`(() => {
        const { x, y, width, height } = document.querySelector('.public-currency-select').getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2 };
      })()`)
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        ...point,
        button: 'left',
        clickCount: 1,
      })
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        ...point,
        button: 'left',
        clickCount: 1,
      })
      await waitFor(
        () =>
          evaluate(
            'document.querySelectorAll(".public-currency-overlay [role=option]").length === 2',
          ),
        'currency options',
      )
    }
    const chooseCurrency = async (index, code) => {
      await openCurrencyMenu()
      await evaluate(
        `document.querySelectorAll('.public-currency-overlay [role=option]')[${index}].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`,
      )
      await waitFor(
        () =>
          evaluate(
            `document.querySelector('.public-currency-select .p-select-label')?.textContent.trim() === '${code}'`,
          ),
        `${code} currency selection`,
      )
    }
    await chooseCurrency(1, 'USD')
    assert.match(
      await evaluate(
        'document.querySelector(".pricing-card--recommended .pricing-price-amount")?.innerText || ""',
      ),
      /19[,.]90/,
    )
    assert.match(
      await evaluate(
        'document.querySelector(".pricing-card--recommended .pricing-price-amount")?.innerText || ""',
      ),
      /US\$/,
    )
    await chooseCurrency(0, 'PEN')
    await evaluate('document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }))')
    await waitFor(
      () =>
        evaluate(
          'document.querySelectorAll(".public-currency-overlay [role=option]").length === 0',
        ),
      'currency menu dismissal before screenshots',
    )

    const screenshotDir = process.env.PRICING_SCREENSHOT_DIR
      ? resolve(process.env.PRICING_SCREENSHOT_DIR)
      : null
    if (screenshotDir) await mkdir(screenshotDir, { recursive: true })

    for (const width of [360, 390, 768, 1024, 1280, 1440, 1920]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: width < 768 ? 1000 : 900,
        deviceScaleFactor: 1,
        mobile: width < 768,
      })
      const layout = await evaluate(`(() => {
        const page = document.querySelector('.plan-pricing-page');
        const grid = document.querySelector('.pricing-grid--subscriptions');
        const columns = getComputedStyle(grid).gridTemplateColumns.trim().split(/\\s+/).length;
        return {
          columns,
          rows: getComputedStyle(grid).gridAutoRows,
          cardHeights: Array.from(document.querySelectorAll('.pricing-card'), (card) =>
            card.getBoundingClientRect().height,
          ),
          pageWidth: page.getBoundingClientRect().width,
          documentWidth: document.documentElement.scrollWidth,
          viewportWidth: window.innerWidth,
        };
      })()`)
      const expectedColumns = width < 768 ? 1 : width < 1280 ? 2 : 4
      assert.equal(
        layout.columns,
        expectedColumns,
        `${width}px should use ${expectedColumns} columns`,
      )
      if (width < 768)
        assert.equal(layout.rows, 'auto', `${width}px cards should use natural heights`)
      if (width < 768)
        assert.ok(
          Math.max(...layout.cardHeights) - Math.min(...layout.cardHeights) > 1.5,
          `${width}px mobile cards should retain natural content heights: ${JSON.stringify(layout.cardHeights)}`,
        )
      assert.ok(
        layout.documentWidth <= layout.viewportWidth + 1,
        `${width}px layout should not overflow horizontally: ${JSON.stringify(layout)}`,
      )
      if (width >= 768) {
        assert.ok(
          Math.max(...layout.cardHeights) - Math.min(...layout.cardHeights) <= 1.5,
          `${width}px multi-column cards should have equal heights: ${JSON.stringify(layout.cardHeights)}`,
        )
      }
      if (width >= 1280) {
        assert.ok(
          Math.max(...layout.cardHeights) <= 620,
          `${width}px desktop cards should be about 20% shorter: ${JSON.stringify(layout.cardHeights)}`,
        )
      }
      const checkoutLayout = await evaluate(`(() => {
        const cards = Array.from(document.querySelectorAll('.pricing-card'));
        return cards.map((card) => {
          const cardRect = card.getBoundingClientRect();
          const block = card.querySelector('.pricing-price-block');
          const blockRect = block.getBoundingClientRect();
          const headingRect = card.querySelector('.pricing-card-heading').getBoundingClientRect();
          const notice = block.querySelector('.purchase-legal-notice');
          const benefits = card.querySelector('.pricing-benefits').getBoundingClientRect();
          const primaryButton = card.querySelector('.pricing-continue-button').getBoundingClientRect();
          const buttons = Array.from(block.querySelectorAll('button')).filter((button) => {
            const rect = button.getBoundingClientRect();
            return rect.width > 0 && rect.height > 0;
          });
          const lastButtonBottom = Math.max(
            blockRect.top,
            ...buttons.map((button) => button.getBoundingClientRect().bottom),
          );
          return {
            separator: blockRect.bottom - cardRect.top,
            priceTop: blockRect.top - cardRect.top,
            primaryButtonTop: primaryButton.top - cardRect.top,
            primaryButtonHeight: primaryButton.height,
            benefitsTop: benefits.top - cardRect.top,
            headingPriceGap: blockRect.top - headingRect.bottom,
            priceBenefitsGap: benefits.top - blockRect.bottom,
            buttonsHaveEqualHeight: buttons.every(
              (button) => Math.abs(button.getBoundingClientRect().height - primaryButton.height) <= 1,
            ),
            buttonSeparatorGap: blockRect.bottom - lastButtonBottom,
            noticeRemoved: !notice,
            buttonsInside: buttons.every((button) => {
              const rect = button.getBoundingClientRect();
              return rect.top >= blockRect.top && rect.bottom <= blockRect.bottom;
            }),
            benefitsBelow: benefits.top >= blockRect.bottom - 1,
            noClippedContent: block.scrollHeight <= block.clientHeight + 1,
          };
        });
      })()`)
      const separatorPositions = checkoutLayout.map(({ separator }) => separator)
      for (const key of ['priceTop', 'primaryButtonTop', 'benefitsTop']) {
        const positions = checkoutLayout.map((position) => position[key])
        if (layout.columns > 1)
          assert.ok(
            Math.max(...positions) - Math.min(...positions) <= 1.5,
            `${width}px ${key} should align across plans: ${JSON.stringify(positions)}`,
          )
      }
      assert.ok(
        checkoutLayout.every(
          ({ headingPriceGap, priceBenefitsGap, buttonsHaveEqualHeight }) =>
            Math.abs(headingPriceGap - 24) <= 1.5 &&
            Math.abs(priceBenefitsGap - 24) <= 1.5 &&
            buttonsHaveEqualHeight,
        ),
        `${width}px sections should be 24px apart and checkout buttons equal: ${JSON.stringify(checkoutLayout)}`,
      )
      const primaryButtonHeights = checkoutLayout.map(
        ({ primaryButtonHeight }) => primaryButtonHeight,
      )
      assert.ok(
        Math.max(...primaryButtonHeights) - Math.min(...primaryButtonHeights) <= 1.5,
        `${width}px primary buttons should have equal heights: ${JSON.stringify(primaryButtonHeights)}`,
      )
      if (layout.columns > 1)
        assert.ok(
          Math.max(...separatorPositions) - Math.min(...separatorPositions) <= 1.5,
          `${width}px price separators should remain aligned: ${JSON.stringify(checkoutLayout)}`,
        )
      if (layout.columns === 1)
        assert.ok(
          checkoutLayout.every(({ buttonSeparatorGap }) => buttonSeparatorGap <= 20),
          `${width}px benefits should follow the payment buttons without excess space: ${JSON.stringify(checkoutLayout)}`,
        )
      assert.ok(
        checkoutLayout.every(
          ({ noticeRemoved, buttonsInside, benefitsBelow, noClippedContent }) =>
            noticeRemoved && buttonsInside && benefitsBelow && noClippedContent,
        ),
        `${width}px payment buttons and benefits must fit below the pricing separator: ${JSON.stringify(checkoutLayout)}`,
      )

      if (screenshotDir && [390, 1280, 1440].includes(width)) {
        const theme = width === 390 ? 'light' : 'dark'
        await evaluate(`document.documentElement.setAttribute("data-theme", "${theme}")`)
        await evaluate(
          'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
        )
        const pageSurface = await evaluate(
          'getComputedStyle(document.querySelector(".plan-pricing-page")).getPropertyValue("--public-bg").trim()',
        )
        assert.equal(pageSurface, theme === 'light' ? '#fcf8ff' : '#1a1023')
        const screenshot = await send('Page.captureScreenshot', {
          format: 'png',
          captureBeyondViewport: true,
        })
        await writeFile(
          join(screenshotDir, `pricing-${width}-${theme}.png`),
          Buffer.from(screenshot.data, 'base64'),
        )
        if (width === 390)
          await evaluate('document.documentElement.setAttribute("data-theme", "light")')
      }
    }
  },
)
