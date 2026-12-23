import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, unlink, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'Mercado Pago template cancellation actions fit desktop and mobile and require provider eligibility',
  { timeout: 45_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const fixtureId = randomUUID()
    const projectRoot = fileURLToPath(new URL('../../../../', import.meta.url))
    const htmlPath = join(projectRoot, 'tests', `hosted-cancel-preview-${fixtureId}.html`)
    const scriptPath = join(projectRoot, 'tests', `hosted-cancel-preview-${fixtureId}.js`)
    const attemptUuid = '00000000-0000-4000-8000-000000000023'
    const script = `
      import { createApp, h } from 'vue';
      import { createPinia } from 'pinia';
      import PrimeVue from 'primevue/config';
      import Aura from '@primeuix/themes/aura';
      import { createMemoryHistory, createRouter } from 'vue-router';
      import { i18n } from '../src/core/i18n.js';
      import { useAuthStore } from '../src/shared/stores/auth.js';
      import HostedCheckout from '../src/features/landing/components/HostedCheckout.vue';
      import 'primeicons/primeicons.css';

      const uuid = ${JSON.stringify(attemptUuid)};
      const key = 'template-order-cancel-key';
      const path = '/api/v1/account/template-checkout/attempts/' + uuid;
      const storageKey = 'manage-template.hosted.1.template.7';
      sessionStorage.setItem(storageKey, JSON.stringify({
        priceId: 9, method: 'card', key, uuid, action: 'purchase',
        purchaseKind: 'template', templateId: 7,
        option: { key: 'card', provider: 'mercadopago' }, postMayHaveStarted: false,
      }));
      document.cookie = 'XSRF-TOKEN=test';
      window.__canCancel = true;
      window.__approvalUrl = true;
      window.__cancelCalls = 0;
      window.confirm = () => true;
      window.fetch = async (request, options = {}) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        if (url.pathname === '/sanctum/csrf-cookie') return new Response(null, { status: 204 });
        if (url.pathname === path + '/cancel') {
          window.__cancelCalls++;
          return new Response(JSON.stringify({
            uuid, template_id: 7, template_price_id: 9, purchase_kind: 'template',
            idempotency_key: key, status: 'cancelled', terminal_confirmed: true,
            provider: 'mercadopago', payment_method: 'card', selected_addon_product_ids: [], can_retry: true,
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        if (url.pathname === path) {
          return new Response(JSON.stringify({
            uuid, template_id: 7, template_price_id: 9, purchase_kind: 'template',
            action: 'purchase', idempotency_key: key, status: 'pending',
            amount_minor: 1000, currency: 'PEN', provider: 'mercadopago',
            payment_method: 'card', selected_addon_product_ids: [],
            environment: 'test', can_cancel: window.__canCancel,
            preference_retry_available: false,
            approval_url: window.__approvalUrl ? 'https://www.mercadopago.com.pe/checkout/v1/redirect?order_id=ORDTST01KS5AJ6HTK2HRQ3XJ3C2JCKP9' : null,
          }), { headers: { 'Content-Type': 'application/json' } });
        }
        throw new Error('Unexpected request ' + url.pathname);
      };
      i18n.global.locale.value = 'es';
      const pinia = createPinia();
      useAuthStore(pinia).user = { id: 1 };
      const router = createRouter({ history: createMemoryHistory(), routes: [] });
      const app = createApp({
        render: () => h(HostedCheckout, {
          product: 'template', templateId: 7, purchaseKind: 'template',
          provider: 'mercadopago', showPurchaseLegalNotice: false,
          price: {
            template_price_id: 9, amount_minor: 1000, currency: 'PEN',
            offer_version: '${'a'.repeat(64)}',
            payment_methods: [{ key: 'card', provider: 'mercadopago' }],
          },
        }),
      });
      app.use(pinia).use(i18n).use(PrimeVue, { theme: { preset: Aura } }).use(router);
      app.mount('#app');
      window.__checkoutApp = app;
    `
    const html = `<!doctype html>
      <html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
      <title>Revisión de cancelación de Mercado Pago</title>
      <style>
        body { margin: 0; background: #f3f4f6; color: #202522; font: 16px/1.5 system-ui, sans-serif; }
        .preview { max-width: 820px; margin: 44px auto; padding: 28px; background: #fff; border-radius: 18px; box-shadow: 0 12px 36px #18231d14; }
        #app { width: 100%; }
        h1 { margin: 0 0 8px; font-size: 1.5rem; } .preview-copy { margin: 0 0 20px; color: #555; }
        @media (max-width: 30rem) { .preview { margin: 12px; padding: 18px 16px; } }
      </style></head><body><main class="preview"><h1>Compra de plantilla</h1>
      <p class="preview-copy">Orden de Mercado Pago pendiente de confirmación.</p>
      <div id="app"></div></main><script type="module" src="/tests/hosted-cancel-preview-${fixtureId}.js"></script></body></html>`
    await writeFile(htmlPath, html, 'utf8')
    await writeFile(scriptPath, script, 'utf8')
    context.after(async () => {
      await Promise.all([htmlPath, scriptPath].map((path) => unlink(path).catch(() => {})))
    })

    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 820,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url: `http://127.0.0.1:${vite.httpServer.address().port}/tests/hosted-cancel-preview-${fixtureId}.html`,
    })
    await waitFor(
      () => evaluate("document.body.innerText.includes('Cancelar intento')"),
      'the pending Mercado Pago cancellation button',
    )

    const desktopLayout = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('button')];
      const cancel = buttons.find((node) => node.textContent.includes('Cancelar intento'));
      const continueLink = [...document.querySelectorAll('a')].find((node) => node.textContent.includes('Continuar con el pago'));
      const first = continueLink.getBoundingClientRect();
      const second = cancel.getBoundingClientRect();
      const container = cancel.closest('.hosted-checkout__template-actions--continue');
      return { cancelVisible: !!cancel && second.width > 0, continueVisible: !!continueLink && first.width > 0,
        sameRow: Math.abs(first.top - second.top) < 3,
        sameContainer: continueLink.closest('.hosted-checkout__template-actions--continue') === container,
        horizontalOverflow: document.documentElement.scrollWidth > innerWidth };
    })()`)
    assert.equal(desktopLayout.cancelVisible, true)
    assert.equal(desktopLayout.continueVisible, true)
    assert.equal(desktopLayout.sameRow, true)
    assert.equal(desktopLayout.sameContainer, true)
    assert.equal(desktopLayout.horizontalOverflow, false)
    await evaluate('document.fonts.ready.then(() => true)')
    const screenshotDirectory = resolve(projectRoot, 'review-artifacts')
    await mkdir(screenshotDirectory, { recursive: true })
    const desktopCapture = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
    })
    await writeFile(
      join(screenshotDirectory, 'mercadopago-cancel-desktop.png'),
      Buffer.from(desktopCapture.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const mobileLayout = await evaluate(`(() => {
      const buttons = [...document.querySelectorAll('button')];
      const cancel = buttons.find((node) => node.textContent.includes('Cancelar intento'));
      const continueLink = [...document.querySelectorAll('a')].find((node) => node.textContent.includes('Continuar con el pago'));
      const first = continueLink.getBoundingClientRect();
      const second = cancel.getBoundingClientRect();
      return { cancelVisible: !!cancel && second.width > 0, continueVisible: !!continueLink && first.width > 0,
        stacked: second.top >= first.bottom - 1, horizontalOverflow: document.documentElement.scrollWidth > innerWidth };
    })()`)
    assert.equal(mobileLayout.cancelVisible, true)
    assert.equal(mobileLayout.continueVisible, true)
    assert.equal(mobileLayout.stacked, true)
    assert.equal(mobileLayout.horizontalOverflow, false)
    const mobileCapture = await send('Page.captureScreenshot', {
      format: 'png',
      fromSurface: true,
      captureBeyondViewport: true,
    })
    await writeFile(
      join(screenshotDirectory, 'mercadopago-cancel-mobile.png'),
      Buffer.from(mobileCapture.data, 'base64'),
    )

    await evaluate(
      "window.__approvalUrl = false; [...document.querySelectorAll('button')].find((node) => node.textContent.includes('Consultar estado del pago'))?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('button')].some((node) => node.textContent.includes('Continuar con el pago')) && [...document.querySelectorAll('button')].some((node) => node.textContent.includes('Cancelar intento'))",
        ),
      'the cancellation action to remain visible without an approval URL',
    )

    await evaluate(
      "window.__canCancel = false; [...document.querySelectorAll('button')].find((node) => node.textContent.includes('Consultar estado del pago'))?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "![...document.querySelectorAll('button')].some((node) => node.textContent.includes('Cancelar intento'))",
        ),
      'the cancellation action to hide when the backend disallows it',
    )
    await evaluate(
      "window.__canCancel = true; [...document.querySelectorAll('button')].find((node) => node.textContent.includes('Consultar estado del pago'))?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('button')].some((node) => node.textContent.includes('Cancelar intento'))",
        ),
      'the provider-eligible cancellation action to return',
    )
    await evaluate(
      "[...document.querySelectorAll('button')].find((node) => node.textContent.includes('Cancelar intento'))?.click()",
    )
    await waitFor(
      () => evaluate('window.__cancelCalls === 1'),
      'the confirmed backend cancellation',
    )
    await waitFor(
      () =>
        evaluate(
          "![...document.querySelectorAll('button')].some((node) => node.textContent.includes('Cancelar intento'))",
        ),
      'the canceled attempt to leave checkout state',
    )
  },
)
