import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function openAudioEditor(
  context,
  {
    readonly = false,
    guest = false,
    uploadAudio = false,
    addon = false,
    recoverAddon = false,
    recoverYapeAddon = false,
    staleRecoverySelection = false,
    checkoutFlow = false,
    checkoutFailureFlow = false,
    checkoutConflictFailureFlow = false,
  } = {},
) {
  const page = await openChromiumPage(context)
  if (!page) return null
  const { send, evaluate } = page
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    ...(checkoutFlow
      ? {
          define: {
            'import.meta.env.VITE_MERCADOPAGO_PUBLIC_KEY': JSON.stringify(
              'TEST-public-yape-key-12345678',
            ),
          },
        }
      : {}),
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const nativeFetch = window.fetch.bind(window);
      const readonly = new URLSearchParams(location.search).get('readonly') === '1';
      const uploadAudio = new URLSearchParams(location.search).get('uploadAudio') === '1';
      const addonAvailable = new URLSearchParams(location.search).get('addon') === '1';
      const recoverAddon = new URLSearchParams(location.search).get('recoverAddon') === '1';
      const recoverYapeAddon = new URLSearchParams(location.search).get('recoverYapeAddon') === '1';
      const staleRecoverySelection = new URLSearchParams(location.search).get('staleRecoverySelection') === '1';
      const currentAddonProductIds = staleRecoverySelection ? [10] : [9];
      const checkoutFlow = new URLSearchParams(location.search).get('checkout') === '1';
      const checkoutFailureFlow = new URLSearchParams(location.search).get('checkoutFailure') === '1';
      const checkoutConflictFailureFlow = new URLSearchParams(location.search).get('checkoutConflictFailure') === '1';
      const isGuestEditor = location.pathname.startsWith('/guest/');
      window.__addonRecoveryStatusRequests = 0;
      window.__addonRecoveryPostCount = 0;
      window.__addonQuoteRequestCount = 0;
      window.__addonCheckoutPosts = [];
      window.__addonCheckoutPostStatuses = [];
      window.__addonNetworkRequests = [];
      window.__releaseAddonQuote = null;
      window.MercadoPago = class FakeMercadoPago {
        yape() {
          return { create: async () => ({ id: 'yape_token_test_12345678' }) };
        }
      };
      if (recoverAddon || recoverYapeAddon) {
        localStorage.setItem('manage-template.commercial-currency', 'USD');
        sessionStorage.setItem(
          recoverYapeAddon
            ? 'manage-template.yape.42.template.addon.123.501.mercadopago'
            : 'manage-template.hosted.42.template.addon.123.501.mercadopago',
          JSON.stringify({
          purchaseKind: 'addon',
          projectId: 123,
          templateId: 17,
          priceId: 501,
          selectedAddonProductIds: [9],
          method: recoverYapeAddon ? 'yape' : 'card',
          option: { key: recoverYapeAddon ? 'yape' : 'card', provider: 'mercadopago' },
          key: 'uncertain-addon-key',
          uuid: '00000000-0000-4000-8000-000000000099',
          }),
        );
      } else if (addonAvailable) {
        localStorage.setItem('manage-template.commercial-currency', 'PEN');
      }
      const response = (body, init) => Promise.resolve(Response.json(body, init));
      const project = {
        id: 123,
        template_id: 17,
        name: 'Regalo de Navidad',
        description: '',
        is_premium: false,
        last_revision: 1,
        status: 'draft',
        version_number: 1,
        rights: {
          customize: !readonly,
          publish: true,
          download: false,
          preview: true,
          upload_audio: uploadAudio,
          play_audio: false,
          delete_audio: false,
        },
        publication: null,
        editable_schema: [{
          key: 'background_music',
          label: 'Música de fondo',
          type: 'audio',
          default: 'assets/musica-referencia.m4a',
        }],
        image_assets: [],
        audio_assets: ['assets/musica-referencia.m4a'],
        overrides: {},
        audio: { track: null, max_size_mb: 0 },
        thumbnail: { status: 'missing', url: null },
      };
      window.fetch = async (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        const method = options[0]?.method || request.method || 'GET';
        window.__addonNetworkRequests.push({ path, method });
        if (path === '/sanctum/csrf-cookie') {
          document.cookie = 'XSRF-TOKEN=addon-checkout-test; path=/';
          return new Response(null, { status: 204 });
        }
        if (path === '/api/v1/account/me') return response({ data: isGuestEditor ? null : {
          id: 42, name: 'Audio Editor', email: 'audio@example.test',
          permissions: { manage_templates: false }, roles: ['user'],
        }});
        if (path === '/api/v1/guest/projects/123') return response({
          data: project,
          server_now: new Date().toISOString(),
          preview: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
          preview_origin: 'https://preview.example.test',
        });
        if (path === '/api/v1/account/overview') return response({ data: {
          profile: { name: 'Audio Editor', plan: 'plus', plan_ends_at: null },
          capabilities: {
            preview_origin: 'https://preview.example.test',
            publication_domain: 'sites.example.test',
            custom_publication_subdomain: false,
          },
        }});
        if (path === '/api/v1/account/projects/123') return response({
          data: project,
          preview: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
        });
        if (path === '/api/v1/account/projects/123/music-addon') {
          window.__addonQuoteRequestCount++;
          const quote = {
            eligible: addonAvailable,
            already_enabled: false,
            already_purchased: false,
            allows_mp3_upload: true,
            has_purchased_template: true,
            template_id: 17,
            template_slug: 'music-gift',
            offers: addonAvailable ? [
              {
                id: 501,
                template_price_id: 501,
                purchase_kind: 'addon',
                amount_minor: 350,
                base_amount_minor: 350,
                currency: 'PEN',
                selected_addon_product_ids: currentAddonProductIds,
            payment_methods: checkoutFlow || recoverYapeAddon
                  ? [
                      { key: 'card', provider: 'mercadopago' },
                      { key: 'yape', provider: 'mercadopago' },
                    ]
                  : [{ key: 'card', provider: 'mercadopago' }],
                offer_version: 'a'.repeat(64),
              },
              {
                id: 502,
                template_price_id: 502,
                purchase_kind: 'addon',
                amount_minor: 450,
                base_amount_minor: 450,
                currency: 'USD',
                selected_addon_product_ids: currentAddonProductIds,
                payment_methods: checkoutFlow || recoverYapeAddon
                  ? [
                      { key: 'card', provider: 'mercadopago' },
                      { key: 'yape', provider: 'mercadopago' },
                    ]
                  : [{ key: 'card', provider: 'mercadopago' }],
                offer_version: 'b'.repeat(64),
              },
            ] : [],
          };
          if (
            (checkoutFailureFlow && window.__addonQuoteRequestCount === 2) ||
            (checkoutConflictFailureFlow && window.__addonQuoteRequestCount === 3)
          ) {
            return response({ message: 'Temporary quote failure.' }, { status: 503 });
          }
          if (checkoutConflictFailureFlow && window.__addonQuoteRequestCount >= 4) {
            const refreshedQuote = JSON.parse(JSON.stringify(quote));
            Object.assign(
              refreshedQuote.offers.find((offer) => offer.currency === 'PEN'),
              {
                id: 503,
                template_price_id: 503,
                amount_minor: 475,
                base_amount_minor: 475,
                offer_version: 'c'.repeat(64),
              },
            );
            return response(refreshedQuote);
          }
          if (
            checkoutFlow &&
            !checkoutConflictFailureFlow &&
            window.__addonQuoteRequestCount === 2
          ) {
            return new Promise((resolve) => {
              window.__releaseAddonQuote = () => resolve(response(quote));
            });
          }
          return response(quote);
        }
        if (path === '/api/v1/account/templates/17/checkout/attempts' && method === 'POST') {
          const rawBody = options[0]?.body ?? (await request.clone().text());
          const body = JSON.parse(rawBody || '{}');
          window.__addonCheckoutPosts.push(body);
          if (checkoutConflictFailureFlow && window.__addonCheckoutPosts.length === 1) {
            window.__addonCheckoutPostStatuses.push(409);
            return response({ message: 'The offer changed.' }, { status: 409 });
          }
          window.__addonCheckoutPostStatuses.push(200);
          return response({
            uuid: body.payment_method === 'yape'
              ? '00000000-0000-4000-8000-000000000102'
              : '00000000-0000-4000-8000-000000000101',
            template_id: 17,
            project_id: body.project_id,
            purchase_kind: body.purchase_kind,
            template_price_id: body.template_price_id,
            selected_addon_product_ids: body.selected_addon_product_ids,
            idempotency_key: body.idempotency_key,
            provider: 'mercadopago',
            environment: 'test',
            payment_method: body.payment_method,
            status: 'pending',
            amount_minor: body.template_price_id === 503 ? 475 : 350,
            currency: 'PEN',
            manual_review_required: false,
            preference_retry_available: false,
            reconciliation_pending: true,
            purchase_confirmed: false,
            terminal_confirmed: false,
          });
        }
        if (path === '/api/v1/account/template-checkout/attempts/00000000-0000-4000-8000-000000000099') {
          window.__addonRecoveryStatusRequests++;
          return response({
            uuid: '00000000-0000-4000-8000-000000000099',
            template_id: 17,
            project_id: 123,
            template_price_id: 501,
            purchase_kind: 'addon',
            idempotency_key: 'uncertain-addon-key',
            selected_addon_product_ids: [9],
            provider: 'mercadopago',
            environment: 'test',
            payment_method: recoverYapeAddon ? 'yape' : 'card',
            status: 'pending',
            amount_minor: 350,
            currency: 'PEN',
            manual_review_required: false,
            preference_retry_available: false,
            reconciliation_pending: true,
            purchase_confirmed: false,
            terminal_confirmed: false,
          });
        }
        if (path === '/api/v1/account/templates/17/checkout/attempts' && options[0]?.method === 'POST') {
          window.__addonRecoveryPostCount++;
          return response({ message: 'Unexpected duplicate checkout.' }, 409);
        }
        if (path === '/api/v1/account/projects/123/preview') return response({
          data: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
        });
        return nativeFetch(request, ...options);
      };
    `,
  })

  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  await send('Page.navigate', {
    url:
      origin +
      (guest ? '/guest/projects/123' : '/editor/projects/123') +
      (() => {
        const params = new URLSearchParams()
        if (readonly) params.set('readonly', '1')
        if (uploadAudio) params.set('uploadAudio', '1')
        if (addon) params.set('addon', '1')
        if (recoverAddon) params.set('recoverAddon', '1')
        if (recoverYapeAddon) params.set('recoverYapeAddon', '1')
        if (staleRecoverySelection) params.set('staleRecoverySelection', '1')
        if (checkoutFlow) params.set('checkout', '1')
        if (checkoutFailureFlow) params.set('checkoutFailure', '1')
        if (checkoutConflictFailureFlow) params.set('checkoutConflictFailure', '1')
        const query = params.toString()
        return query ? '?' + query : ''
      })(),
  })
  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('#' + (location.pathname.startsWith('/guest/') ? 'guest-desktop' : 'desktop') + '-prop-background_music'))",
      ),
    'background audio selector',
  )

  return { ...page, screenshotDir: process.env.EDITOR_AUDIO_SCREENSHOT_DIR }
}

async function saveScreenshot(page, filename) {
  if (!page.screenshotDir) return
  await mkdir(page.screenshotDir, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(join(page.screenshotDir, filename), Buffer.from(data, 'base64'))
}

test('audio source choices work in desktop and mobile editors without upload entitlement', async (context) => {
  const page = await openAudioEditor(context)
  if (!page) return
  const { send, evaluate } = page

  assert.equal(
    await evaluate("Boolean(document.querySelector('#desktop-prop-background_music'))"),
    true,
  )
  assert.equal(
    await evaluate("document.querySelector('#desktop-prop-background_music-url') === null"),
    true,
  )
  assert.equal(
    await evaluate("document.querySelector('#desktop-prop-background_music')?.disabled || false"),
    false,
  )
  await waitFor(
    () =>
      evaluate(`(() => {
        const text = document.querySelector('.project-audio-panel')?.innerText || '';
        return (text.includes('MP3 propio') || text.includes('your own MP3')) &&
          (text.includes('M4A incluido') || text.includes('M4A included'));
      })()`),
    'audio entitlement fallback message',
  )
  const uploadNotice = await evaluate(
    "document.querySelector('.project-audio-panel')?.innerText || ''",
  )
  assert.ok(uploadNotice.includes('MP3 propio') || uploadNotice.includes('your own MP3'))
  assert.ok(uploadNotice.includes('M4A incluido') || uploadNotice.includes('M4A included'))
  await saveScreenshot(page, 'background-music-desktop.png')

  await evaluate(
    "document.querySelector('#desktop-prop-background_music')?.closest('.p-select')?.click()",
  )
  await waitFor(
    () =>
      evaluate(
        "Boolean([...document.querySelectorAll('[role=option]')].find(item => item.innerText.includes('URL de audio externa')))",
      ),
    'external audio option',
  )
  const optionPoint = await evaluate(`(() => {
    const option = [...document.querySelectorAll('[role=option]')]
      .find(item => item.innerText.includes('URL de audio externa'));
    const rect = option.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`)
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', {
      type,
      ...optionPoint,
      ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
    })
  }
  await waitFor(
    () => evaluate("Boolean(document.querySelector('#desktop-prop-background_music-url'))"),
    'external audio URL field',
  )

  await evaluate(`(() => {
    const input = document.querySelector('#desktop-prop-background_music-url');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'http://invalid.example.test/music.m4a');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await waitFor(
    () =>
      evaluate(
        "document.querySelector('#desktop-prop-background_music-url')?.getAttribute('aria-invalid') === 'true'",
      ),
    'invalid audio URL validation state',
  )
  const invalidState = await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button')];
    const save = buttons.find((button) => ['Guardar', 'Save'].includes(button.innerText.trim()));
    const publish = buttons.find((button) => ['Publicar', 'Publish'].includes(button.innerText.trim()));
    const status = document.querySelector('.editor-statusbar')?.innerText || '';
    return { saveDisabled: save?.disabled, publishDisabled: publish?.disabled, status };
  })()`)
  assert.equal(invalidState.saveDisabled, true)
  assert.equal(invalidState.publishDisabled, true)
  assert.ok(
    invalidState.status.includes('Cambios sin guardar') ||
      invalidState.status.includes('Changes not saved'),
  )

  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await evaluate("document.querySelector('.mobile-properties-button')?.click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('#mobile-prop-background_music-url'))"),
    'mobile audio properties drawer',
  )
  await waitFor(
    () =>
      evaluate(
        "(() => { const rect = document.querySelector('.p-drawer')?.getBoundingClientRect(); return Boolean(rect && rect.left >= 0 && rect.right <= innerWidth); })()",
      ),
    'mobile properties drawer transition',
  )
  const geometry = await evaluate(`(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    drawer: (() => {
      const rect = document.querySelector('.p-drawer')?.getBoundingClientRect();
      return rect && { left: rect.left, right: rect.right, width: rect.width };
    })(),
  }))()`)
  assert.ok(geometry.document <= geometry.viewport)
  assert.ok(geometry.drawer.left >= 0 && geometry.drawer.right <= geometry.viewport)
  await saveScreenshot(page, 'background-music-mobile.png')
})

test('the audio help message wraps within its panel on desktop and in the narrow properties drawer', async (context) => {
  const page = await openAudioEditor(context)
  if (!page) return
  const { send, evaluate } = page

  const measureMessage = async (selector) =>
    evaluate(`(() => {
      const panel = document.querySelector('${selector}');
      const message = panel?.querySelector('.p-message');
      const text = message?.querySelector('.p-message-text');
      if (!panel || !message || !text) return null;
      const panelRect = panel.getBoundingClientRect();
      const messageRect = message.getBoundingClientRect();
      return {
        panelWidth: panelRect.width,
        messageWidth: messageRect.width,
        textWidth: text.getBoundingClientRect().width,
        textScrollWidth: text.scrollWidth,
        textClientWidth: text.clientWidth,
        textScrollHeight: text.scrollHeight,
        textClientHeight: text.clientHeight,
        messageWithinPanel: messageRect.right <= panelRect.right - 8,
      };
    })()`)

  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('.editor-properties .project-audio-panel .p-message-text'))",
      ),
    'desktop audio help text',
  )
  const desktop = await measureMessage('.editor-properties .project-audio-panel')
  assert.ok(desktop.panelWidth > 200)
  assert.ok(desktop.textWidth > 120)
  assert.equal(desktop.textScrollWidth <= desktop.textClientWidth + 1, true)
  assert.ok(desktop.textClientHeight > 20)
  assert.equal(desktop.textScrollHeight <= desktop.textClientHeight + 1, true)
  assert.equal(desktop.messageWithinPanel, true)
  await saveScreenshot(page, 'audio-help-desktop.png')

  await send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 850,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await evaluate("document.querySelector('.mobile-properties-button')?.click()")
  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('.editor-mobile-properties .project-audio-panel .p-message-text'))",
      ),
    'audio help text in the narrow properties drawer',
  )
  await waitFor(
    () =>
      evaluate(
        "document.querySelector('.editor-mobile-properties')?.getBoundingClientRect().left < 30",
      ),
    'the narrow properties drawer animation to finish',
  )
  const narrow = await measureMessage('.editor-mobile-properties .project-audio-panel')
  assert.ok(narrow.panelWidth > 250)
  assert.ok(narrow.textWidth > 120)
  assert.equal(narrow.textScrollWidth <= narrow.textClientWidth + 1, true)
  assert.ok(narrow.textClientHeight > 20)
  assert.equal(narrow.textScrollHeight <= narrow.textClientHeight + 1, true)
  assert.equal(narrow.messageWithinPanel, true)
  await saveScreenshot(page, 'audio-help-narrow.png')
})

test('the audio rights label wraps beside its checkbox on desktop and in the narrow properties drawer', async (context) => {
  const page = await openAudioEditor(context, { uploadAudio: true })
  if (!page) return
  const { send, evaluate } = page

  const measureRights = async (selector) =>
    evaluate(`(() => {
      const panel = document.querySelector('${selector}');
      const label = panel?.querySelector('.project-audio-rights');
      const text = label?.querySelector('span');
      const checkbox = label?.querySelector('input[type="checkbox"]');
      if (!panel || !label || !text || !checkbox) return null;
      const panelRect = panel.getBoundingClientRect();
      const labelRect = label.getBoundingClientRect();
      const textRect = text.getBoundingClientRect();
      return {
        panelWidth: panelRect.width,
        labelWidth: labelRect.width,
        textWidth: text.getBoundingClientRect().width,
        textScrollWidth: text.scrollWidth,
        textClientWidth: text.clientWidth,
        textHeight: text.clientHeight,
        checkboxWidth: checkbox.getBoundingClientRect().width,
        checkboxChecked: checkbox.checked,
        labelWithinPanel: labelRect.right <= panelRect.right - 8,
        textWithinPanel: textRect.left >= panelRect.left && textRect.right <= panelRect.right,
      };
    })()`)

  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('.editor-properties .project-audio-panel .project-audio-rights span'))",
      ),
    'desktop audio rights text',
  )
  const desktop = await measureRights('.editor-properties .project-audio-panel')
  assert.ok(desktop.panelWidth > 200)
  assert.ok(desktop.textWidth > 100)
  assert.equal(desktop.textScrollWidth <= desktop.textClientWidth + 1, true)
  assert.ok(desktop.textHeight > 18)
  assert.ok(desktop.checkboxWidth > 0)
  assert.equal(desktop.checkboxChecked, false)
  assert.equal(desktop.labelWithinPanel, true)
  assert.equal(desktop.textWithinPanel, true)
  assert.ok(desktop.checkboxWidth < desktop.labelWidth)
  await evaluate("document.querySelector('.editor-properties .project-audio-rights span').click()")
  assert.equal(
    await evaluate(
      "document.querySelector('.editor-properties .project-audio-rights input').checked",
    ),
    true,
    'clicking the rights text still toggles its checkbox',
  )
  await saveScreenshot(page, 'audio-rights-desktop.png')

  await send('Emulation.setDeviceMetricsOverride', {
    width: 360,
    height: 850,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await evaluate("document.querySelector('.mobile-properties-button')?.click()")
  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('.editor-mobile-properties .project-audio-panel .project-audio-rights span'))",
      ),
    'audio rights text in the narrow properties drawer',
  )
  await waitFor(
    () =>
      evaluate(
        "document.querySelector('.editor-mobile-properties')?.getBoundingClientRect().left < 30",
      ),
    'the narrow properties drawer animation to finish',
  )
  const narrow = await measureRights('.editor-mobile-properties .project-audio-panel')
  assert.ok(narrow.panelWidth > 250)
  assert.ok(narrow.textWidth > 100)
  assert.equal(narrow.textScrollWidth <= narrow.textClientWidth + 1, true)
  assert.ok(narrow.textHeight > 18)
  assert.ok(narrow.checkboxWidth > 0)
  assert.equal(narrow.checkboxChecked, false)
  assert.equal(narrow.labelWithinPanel, true)
  assert.equal(narrow.textWithinPanel, true)
  assert.ok(narrow.checkboxWidth < narrow.labelWidth)
  await evaluate(
    "document.querySelector('.editor-mobile-properties .project-audio-rights span').click()",
  )
  assert.equal(
    await evaluate(
      "document.querySelector('.editor-mobile-properties .project-audio-rights input').checked",
    ),
    true,
    'clicking the narrow drawer rights text still toggles its checkbox',
  )
  await saveScreenshot(page, 'audio-rights-narrow.png')
})

test('audio source controls are disabled when the project is read-only', async (context) => {
  const page = await openAudioEditor(context, { readonly: true })
  if (!page) return
  const { evaluate } = page

  assert.equal(
    await evaluate(
      "document.querySelector('#desktop-prop-background_music')?.getAttribute('aria-disabled')",
    ),
    'true',
  )
})

test('music add-on offer is visible on desktop and in the mobile properties drawer', async (context) => {
  const page = await openAudioEditor(context, { addon: true })
  if (!page) return
  const { send, evaluate } = page

  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon button'))"),
    'desktop music add-on checkout',
  )
  const desktop = await evaluate(`(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    panel: document.querySelector('.project-music-addon')?.innerText || '',
    button: document.querySelector('.project-music-addon button')?.innerText || '',
  }))()`)
  assert.equal(desktop.viewport, 1440)
  assert.ok(desktop.document <= desktop.viewport)
  assert.match(desktop.panel, /S\/\s*3[,.]50/)
  assert.ok(desktop.button.includes('Mercado Pago'))
  await saveScreenshot(page, 'music-addon-desktop.png')

  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await evaluate("document.querySelector('.mobile-properties-button')?.click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon button'))"),
    'mobile music add-on checkout',
  )
  await waitFor(
    () =>
      evaluate(`(() => {
        const rect = document.querySelector('.project-music-addon')?.getBoundingClientRect();
        return Boolean(rect && rect.left >= 0 && rect.right <= innerWidth);
      })()`),
    'mobile add-on card after the properties drawer finishes opening',
  )
  const mobile = await evaluate(`(() => ({
    viewport: innerWidth,
    document: document.documentElement.scrollWidth,
    panel: (() => {
      const rect = document.querySelector('.project-music-addon')?.getBoundingClientRect();
      return rect && { left: rect.left, right: rect.right, width: rect.width };
    })(),
    button: document.querySelector('.project-music-addon button')?.innerText || '',
  }))()`)
  assert.equal(mobile.viewport, 390)
  assert.ok(mobile.document <= mobile.viewport)
  assert.ok(
    mobile.panel.left >= 0 && mobile.panel.right <= mobile.viewport,
    `music add-on card extends past the viewport: ${JSON.stringify(mobile)}`,
  )
  assert.ok(mobile.button.includes('Mercado Pago'))
  await saveScreenshot(page, 'music-addon-mobile.png')
})

test('Mercado Pago Hosted starts a project add-on checkout after the refreshed quote resolves', async (context) => {
  const page = await openAudioEditor(context, { addon: true, checkoutFlow: true })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 1 && Boolean(document.querySelector('.project-music-addon .hosted-checkout button'))",
      ),
    'initial Hosted Checkout offer',
  )
  await evaluate("document.querySelector('.project-music-addon .hosted-checkout button').click()")
  await waitFor(
    () => evaluate('window.__addonQuoteRequestCount === 2 && Boolean(window.__releaseAddonQuote)'),
    'deferred refreshed music add-on quote',
  )

  const pendingRefresh = await evaluate(`(() => ({
    checkoutMounted: Boolean(document.querySelector('.project-music-addon .hosted-checkout')),
    quoteLoading: Boolean(document.querySelector('.project-music-addon [role=status]')),
    methodDisabled: Boolean(document.querySelector('.project-music-addon select[aria-label="Método de pago"]')?.disabled),
    requestCount: window.__addonCheckoutPosts.length,
  }))()`)
  assert.equal(pendingRefresh.checkoutMounted, true)
  assert.equal(pendingRefresh.methodDisabled, true)
  assert.equal(pendingRefresh.requestCount, 0)
  await evaluate('window.__releaseAddonQuote()')
  try {
    await waitFor(
      () => evaluate('window.__addonCheckoutPosts.length === 1'),
      'Hosted Checkout add-on request',
    )
  } catch (failure) {
    const state = await evaluate(`JSON.stringify({
      quoteRequests: window.__addonQuoteRequestCount,
      posts: window.__addonCheckoutPosts,
      network: window.__addonNetworkRequests,
      addon: document.querySelector('.project-music-addon')?.innerText,
      checkout: document.querySelector('.hosted-checkout')?.innerText,
      recovery: Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]),
    })`)
    throw new Error(`${failure.message}: ${state}`, { cause: failure })
  }

  const request = await evaluate('window.__addonCheckoutPosts[0]')
  assert.equal(request.payment_method, 'card')
  assert.equal(request.purchase_kind, 'addon')
  assert.equal(request.project_id, 123)
  assert.equal(request.template_price_id, 501)
  assert.equal(request.offer_version, 'a'.repeat(64))
  assert.deepEqual(request.selected_addon_product_ids, [9])
})

test('Yape starts a project add-on checkout after the refreshed quote resolves', async (context) => {
  const page = await openAudioEditor(context, { addon: true, checkoutFlow: true })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 1 && Boolean(document.querySelector('.project-music-addon select'))",
      ),
    'initial Yape add-on offer',
  )
  await evaluate(`(() => {
    const selector = [...document.querySelectorAll('.project-music-addon select')]
      .find((element) => [...element.options].some((option) => option.value === 'yape'));
    selector.value = 'yape';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon .yape-checkout button'))"),
    'Yape checkout option',
  )
  await evaluate("document.querySelector('.project-music-addon .yape-checkout button').click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.yape-form #yape-phone'))"),
    'Yape phone and OTP form',
  )
  await evaluate(`(() => {
    const setValue = (element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setValue(document.querySelector('#yape-phone'), '999999999');
    setValue(document.querySelector('#yape-otp'), '123456');
    document.querySelector('.yape-form button[type=submit]').click();
  })()`)
  await waitFor(
    () => evaluate('window.__addonQuoteRequestCount === 2 && Boolean(window.__releaseAddonQuote)'),
    'deferred refreshed Yape quote',
  )

  const pendingRefresh = await evaluate(`(() => ({
    checkoutMounted: Boolean(document.querySelector('.project-music-addon .yape-checkout')),
    yapeDialogMounted: Boolean(document.querySelector('.yape-form')),
    methodDisabled: Boolean(document.querySelector('.project-music-addon select[aria-label="Método de pago"]')?.disabled),
    requestCount: window.__addonCheckoutPosts.length,
  }))()`)
  assert.equal(pendingRefresh.checkoutMounted, true)
  assert.equal(pendingRefresh.yapeDialogMounted, true)
  assert.equal(pendingRefresh.methodDisabled, true)
  assert.equal(pendingRefresh.requestCount, 0)
  await evaluate('window.__releaseAddonQuote()')
  try {
    await waitFor(() => evaluate('window.__addonCheckoutPosts.length === 1'), 'Yape add-on request')
  } catch (failure) {
    const state = await evaluate(`JSON.stringify({
      quoteRequests: window.__addonQuoteRequestCount,
      posts: window.__addonCheckoutPosts,
      network: window.__addonNetworkRequests,
      addon: document.querySelector('.project-music-addon')?.innerText,
      yape: document.querySelector('.yape-checkout')?.innerText,
      yapeForm: Boolean(document.querySelector('.yape-form')),
      recovery: Object.keys(sessionStorage).map((key) => [key, sessionStorage.getItem(key)]),
    })`)
    throw new Error(`${failure.message}: ${state}`, { cause: failure })
  }

  const request = await evaluate('window.__addonCheckoutPosts[0]')
  assert.equal(request.payment_method, 'yape')
  assert.equal(request.purchase_kind, 'addon')
  assert.equal(request.project_id, 123)
  assert.equal(request.template_price_id, 501)
  assert.equal(request.offer_version, 'a'.repeat(64))
  assert.deepEqual(request.selected_addon_product_ids, [9])
})

test('Hosted Checkout blocks a stale music add-on quote and allows retrying it', async (context) => {
  const page = await openAudioEditor(context, {
    addon: true,
    checkoutFlow: true,
    checkoutFailureFlow: true,
  })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 1 && Boolean(document.querySelector('.project-music-addon .hosted-checkout button'))",
      ),
    'initial Hosted Checkout offer before quote failure',
  )
  await evaluate("document.querySelector('.project-music-addon .hosted-checkout button').click()")
  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 2 && Boolean(document.querySelector('[data-testid=music-addon-retry-quote]'))",
      ),
    'failed Hosted Checkout quote and retry action',
  )

  const failedQuote = await evaluate(`(() => ({
    error: document.querySelector('.project-music-addon [role=alert]')?.innerText || '',
    oldPriceVisible: Boolean(document.querySelector('.project-music-addon__price')?.innerText),
    paymentUnavailable: (() => {
      const paymentButton = document.querySelector('.project-music-addon .hosted-checkout button')
      return !paymentButton || paymentButton.disabled
    })(),
    paymentButtonVisible: Boolean(
      document.querySelector('.project-music-addon .hosted-checkout button'),
    ),
    retryVisible: Boolean(document.querySelector('[data-testid="music-addon-retry-quote"]')),
    checkoutPosts: window.__addonCheckoutPosts.length,
  }))()`)
  assert.match(failedQuote.error, /confirmar el precio|confirm the current/i)
  assert.equal(failedQuote.oldPriceVisible, true)
  assert.equal(failedQuote.paymentUnavailable, true)
  assert.equal(failedQuote.paymentButtonVisible, false)
  assert.equal(failedQuote.retryVisible, true)
  assert.equal(failedQuote.checkoutPosts, 0)

  await evaluate("document.querySelector('[data-testid=music-addon-retry-quote]').click()")
  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 3 && !document.querySelector('.project-music-addon [role=alert]')",
      ),
    'successful Hosted Checkout quote retry',
  )
  assert.equal(
    await evaluate(
      'document.querySelector(".project-music-addon .hosted-checkout button").disabled',
    ),
    false,
  )

  await evaluate("document.querySelector('.project-music-addon .hosted-checkout button').click()")
  await waitFor(
    () =>
      evaluate('window.__addonQuoteRequestCount === 4 && window.__addonCheckoutPosts.length === 1'),
    'Hosted Checkout request after retrying the quote',
  )
  const request = await evaluate('window.__addonCheckoutPosts[0]')
  assert.equal(request.purchase_kind, 'addon')
  assert.equal(request.project_id, 123)
  assert.equal(request.template_price_id, 501)
  assert.equal(request.offer_version, 'a'.repeat(64))
  assert.deepEqual(request.selected_addon_product_ids, [9])
})

test('Yape blocks a stale music add-on quote inside its dialog and allows retrying it', async (context) => {
  const page = await openAudioEditor(context, {
    addon: true,
    checkoutFlow: true,
    checkoutFailureFlow: true,
  })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 1 && Boolean(document.querySelector('.project-music-addon select'))",
      ),
    'initial Yape add-on offer before quote failure',
  )
  await evaluate(`(() => {
    const selector = [...document.querySelectorAll('.project-music-addon select')]
      .find((element) => [...element.options].some((option) => option.value === 'yape'));
    selector.value = 'yape';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon .yape-checkout button'))"),
    'Yape checkout selection',
  )
  await evaluate("document.querySelector('.project-music-addon .yape-checkout button').click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.yape-form #yape-phone'))"),
    'Yape phone and OTP form',
  )
  await evaluate(`(() => {
    const setValue = (element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setValue(document.querySelector('#yape-phone'), '999999999');
    setValue(document.querySelector('#yape-otp'), '123456');
    document.querySelector('.yape-form button[type=submit]').click();
  })()`)
  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 2 && Boolean(document.querySelector('.yape-dialog-panel [data-testid=music-addon-retry-quote]'))",
      ),
    'failed Yape quote and in-dialog retry action',
  )

  const failedQuote = await evaluate(`(() => ({
    error: document.querySelector('.yape-dialog-panel [role=alert]')?.innerText || '',
    oldPriceVisible: Boolean(document.querySelector('.yape-price')?.innerText),
    paymentDisabled: Boolean(document.querySelector('.yape-form button[type=submit]')?.disabled),
    dialogMounted: Boolean(document.querySelector('.yape-form')),
    checkoutPosts: window.__addonCheckoutPosts.length,
  }))()`)
  assert.match(failedQuote.error, /confirmar el precio|confirm the current/i)
  assert.equal(failedQuote.oldPriceVisible, true)
  assert.equal(failedQuote.paymentDisabled, true)
  assert.equal(failedQuote.dialogMounted, true)
  assert.equal(failedQuote.checkoutPosts, 0)

  await evaluate(
    "document.querySelector('.yape-dialog-panel [data-testid=music-addon-retry-quote]').click()",
  )
  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 3 && !document.querySelector('.yape-dialog-panel [role=alert]')",
      ),
    'successful Yape quote retry inside the dialog',
  )
  assert.equal(
    await evaluate('document.querySelector(".yape-form button[type=submit]").disabled'),
    false,
  )

  await evaluate("document.querySelector('.yape-form button[type=submit]').click()")
  await waitFor(
    () =>
      evaluate('window.__addonQuoteRequestCount === 4 && window.__addonCheckoutPosts.length === 1'),
    'Yape add-on request after retrying the quote',
  )
  const request = await evaluate('window.__addonCheckoutPosts[0]')
  assert.equal(request.payment_method, 'yape')
  assert.equal(request.purchase_kind, 'addon')
  assert.equal(request.project_id, 123)
  assert.equal(request.template_price_id, 501)
  assert.equal(request.offer_version, 'a'.repeat(64))
  assert.deepEqual(request.selected_addon_product_ids, [9])
})

test('Yape preserves the quote error and retry action when a 409 is followed by a failed requote', async (context) => {
  const page = await openAudioEditor(context, {
    addon: true,
    checkoutFlow: true,
    checkoutConflictFailureFlow: true,
  })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 1 && Boolean(document.querySelector('.project-music-addon select'))",
      ),
    'initial Yape add-on offer before conflict',
  )
  const originalPrice = await evaluate(
    "document.querySelector('.project-music-addon__price')?.innerText || ''",
  )
  assert.match(originalPrice, /3[,.]50/)
  await evaluate(`(() => {
    const selector = [...document.querySelectorAll('.project-music-addon select')]
      .find((element) => [...element.options].some((option) => option.value === 'yape'));
    selector.value = 'yape';
    selector.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon .yape-checkout button'))"),
    'Yape checkout selection before conflict',
  )
  await evaluate("document.querySelector('.project-music-addon .yape-checkout button').click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.yape-form #yape-phone'))"),
    'Yape phone and OTP form before conflict',
  )
  await evaluate(`(() => {
    const setValue = (element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setValue(document.querySelector('#yape-phone'), '999999999');
    setValue(document.querySelector('#yape-otp'), '123456');
    document.querySelector('.yape-form button[type=submit]').click();
  })()`)
  try {
    await waitFor(
      () =>
        evaluate(`window.__addonQuoteRequestCount === 3 &&
          window.__addonCheckoutPostStatuses[0] === 409 &&
          Boolean(document.querySelector('.yape-dialog-panel [data-testid=music-addon-retry-quote]'))`),
      '409 conflict followed by failed quote refresh and in-dialog retry action',
    )
  } catch (failure) {
    const state = await evaluate(`JSON.stringify({
      quoteRequests: window.__addonQuoteRequestCount,
      checkoutPosts: window.__addonCheckoutPosts,
      postStatuses: window.__addonCheckoutPostStatuses,
      network: window.__addonNetworkRequests,
      addon: document.querySelector('.project-music-addon')?.innerText,
      dialog: document.querySelector('.yape-dialog-panel')?.innerText,
      retry: Boolean(document.querySelector('.yape-dialog-panel [data-testid="music-addon-retry-quote"]')),
    })`)
    throw new Error(`${failure.message}: ${state}`, { cause: failure })
  }

  const failedRefresh = await evaluate(`(() => ({
    error: document.querySelector('.yape-dialog-panel [role=alert]')?.innerText || '',
    retryVisible: Boolean(document.querySelector('.yape-dialog-panel [data-testid="music-addon-retry-quote"]')),
    paymentDisabled: Boolean(document.querySelector('.yape-form button[type=submit]')?.disabled),
    dialogMounted: Boolean(document.querySelector('.yape-form')),
    quoteRequests: window.__addonQuoteRequestCount,
    checkoutPosts: window.__addonCheckoutPosts.length,
    postStatuses: window.__addonCheckoutPostStatuses,
  }))()`)
  assert.match(failedRefresh.error, /confirmar el precio|confirm the current/i)
  assert.equal(failedRefresh.retryVisible, true)
  assert.equal(failedRefresh.paymentDisabled, true)
  assert.equal(failedRefresh.dialogMounted, true)
  assert.equal(failedRefresh.quoteRequests, 3)
  assert.equal(failedRefresh.checkoutPosts, 1)
  assert.deepEqual(failedRefresh.postStatuses, [409])
  const originalRequest = await evaluate('window.__addonCheckoutPosts[0]')
  assert.equal(originalRequest.template_price_id, 501)
  assert.equal(originalRequest.offer_version, 'a'.repeat(64))

  await evaluate(
    "document.querySelector('.yape-dialog-panel [data-testid=music-addon-retry-quote]').click()",
  )
  await waitFor(
    () =>
      evaluate(
        "window.__addonQuoteRequestCount === 4 && !document.querySelector('.yape-dialog-panel [role=alert]')",
      ),
    'successful quote retry after the Yape 409 conflict',
  )
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon .yape-checkout button'))"),
    'Yape checkout remounted with the refreshed offer',
  )
  const refreshedPrice = await evaluate(
    "document.querySelector('.project-music-addon__price')?.innerText || ''",
  )
  assert.match(refreshedPrice, /4[,.]75/)
  assert.doesNotMatch(refreshedPrice, /3[,.]50/)
  assert.equal(await evaluate('window.__addonCheckoutPosts.length'), 1)

  await evaluate("document.querySelector('.project-music-addon .yape-checkout button').click()")
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.yape-form #yape-phone'))"),
    'Yape form with the refreshed quote',
  )
  await evaluate(`(() => {
    const setValue = (element, value) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(element, value);
      element.dispatchEvent(new Event('input', { bubbles: true }));
    };
    setValue(document.querySelector('#yape-phone'), '999999999');
    setValue(document.querySelector('#yape-otp'), '123456');
    document.querySelector('.yape-form button[type=submit]').click();
  })()`)
  await waitFor(
    () =>
      evaluate('window.__addonQuoteRequestCount === 5 && window.__addonCheckoutPosts.length === 2'),
    'new Yape checkout after quote recovery',
  )
  const result = await evaluate(`({
    request: window.__addonCheckoutPosts[1],
    postStatuses: window.__addonCheckoutPostStatuses,
  })`)
  assert.deepEqual(result.postStatuses, [409, 200])
  assert.equal(result.request.payment_method, 'yape')
  assert.equal(result.request.purchase_kind, 'addon')
  assert.equal(result.request.project_id, 123)
  assert.equal(result.request.template_price_id, 503)
  assert.equal(result.request.offer_version, 'c'.repeat(64))
  assert.deepEqual(result.request.selected_addon_product_ids, [9])
})

test('a pending add-on is recovered from its persisted attempt after its offer selection changes', async (context) => {
  const page = await openAudioEditor(context, {
    addon: true,
    recoverAddon: true,
    staleRecoverySelection: true,
  })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () => evaluate('window.__addonRecoveryStatusRequests === 1'),
    'existing pending music add-on status request',
  )
  await waitFor(
    () =>
      evaluate(`(() => {
        const text = document.querySelector('.project-music-addon')?.innerText || '';
        return text.includes('Payment is pending') || text.includes('pago está pendiente') ||
          text.includes('Check payment status') || text.includes('Consultar estado del pago');
      })()`),
    'pending music add-on recovery state',
  )

  const result = await evaluate(`(() => ({
    currency: localStorage.getItem('manage-template.commercial-currency'),
    statusRequests: window.__addonRecoveryStatusRequests,
    checkoutPosts: window.__addonRecoveryPostCount,
    savedAttempt: JSON.parse(sessionStorage.getItem(
      'manage-template.hosted.42.template.addon.123.501.mercadopago'
    ) || 'null'),
  }))()`)
  assert.equal(result.currency, 'USD')
  assert.equal(result.statusRequests, 1)
  assert.equal(result.checkoutPosts, 0)
  assert.equal(result.savedAttempt.uuid, '00000000-0000-4000-8000-000000000099')
})

test('Yape recovers a pending add-on from its persisted attempt after its offer selection changes', async (context) => {
  const page = await openAudioEditor(context, {
    addon: true,
    recoverYapeAddon: true,
    staleRecoverySelection: true,
  })
  if (!page) return
  const { evaluate } = page

  await waitFor(
    () =>
      evaluate(
        "[...document.querySelectorAll('.project-music-addon select')].some(select => [...select.options].some(option => option.value === 'yape'))",
      ),
    'add-on payment method selector',
  )
  await evaluate(`(() => {
    const select = [...document.querySelectorAll('.project-music-addon select')]
      .find(item => [...item.options].some(option => option.value === 'yape'));
    select.value = 'yape';
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)

  await waitFor(
    () => evaluate('window.__addonRecoveryStatusRequests === 1'),
    'existing pending Yape add-on status request',
  )
  await waitFor(
    () => evaluate("Boolean(document.querySelector('.project-music-addon .yape-checkout'))"),
    'Yape pending music add-on recovery state',
  )

  const result = await evaluate(`(() => ({
    statusRequests: window.__addonRecoveryStatusRequests,
    checkoutPosts: window.__addonRecoveryPostCount,
    savedAttempt: JSON.parse(sessionStorage.getItem(
      'manage-template.yape.42.template.addon.123.501.mercadopago'
    ) || 'null'),
  }))()`)
  assert.equal(result.statusRequests, 1)
  assert.equal(result.checkoutPosts, 0)
  assert.equal(result.savedAttempt.uuid, '00000000-0000-4000-8000-000000000099')
})

test('guest projects cannot save or publish an invalid audio URL draft', async (context) => {
  const page = await openAudioEditor(context, { guest: true })
  if (!page) return
  const { evaluate } = page

  await evaluate(`(() => {
    const select = document.querySelector('#guest-desktop-prop-background_music')?.closest('.p-select');
    select?.click();
  })()`)
  await waitFor(
    () =>
      evaluate(
        "[...document.querySelectorAll('[role=option]')].some(item => item.innerText.includes('URL de audio externa'))",
      ),
    'guest external audio option',
  )
  const optionPoint = await evaluate(`(() => {
    const option = [...document.querySelectorAll('[role=option]')]
      .find(item => item.innerText.includes('URL de audio externa'));
    const rect = option.getBoundingClientRect();
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  })()`)
  // Use a real pointer sequence so PrimeVue Select commits the chosen option.
  const { send } = page
  for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', {
      type,
      ...optionPoint,
      ...(type === 'mouseMoved' ? {} : { button: 'left', clickCount: 1 }),
    })
  }
  await waitFor(
    () => evaluate("Boolean(document.querySelector('#guest-desktop-prop-background_music-url'))"),
    'guest external audio URL field',
  )
  await evaluate(`(() => {
    const input = document.querySelector('#guest-desktop-prop-background_music-url');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, 'http://invalid.example.test/music.m4a');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  })()`)
  await waitFor(
    () =>
      evaluate(
        "document.querySelector('#guest-desktop-prop-background_music-url')?.getAttribute('aria-invalid') === 'true'",
      ),
    'guest invalid audio URL validation state',
  )

  const invalidState = await evaluate(`(() => {
    const buttons = [...document.querySelectorAll('.guest-editor-actions button')];
    const save = buttons.find((button) => ['Guardar', 'Save'].includes(button.innerText.trim()));
    const publish = buttons.find((button) => ['Publicar', 'Publish'].includes(button.innerText.trim()));
    const status = document.querySelector('.guest-editor-footer')?.innerText || '';
    return { saveDisabled: save?.disabled, publishDisabled: publish?.disabled, status };
  })()`)
  assert.equal(invalidState.saveDisabled, true)
  assert.equal(invalidState.publishDisabled, true)
  assert.ok(
    invalidState.status.includes('Cambios sin guardar') ||
      invalidState.status.includes('Changes not saved'),
  )
})
