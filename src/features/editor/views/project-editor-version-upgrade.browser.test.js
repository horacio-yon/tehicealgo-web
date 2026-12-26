import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { dirname, extname, resolve, sep } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveScreenshot(page, filename) {
  const directory = process.env.PROJECT_EDITOR_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(resolve(directory, filename), Buffer.from(data, 'base64'))
}

async function startTemplateServer(directory, context) {
  const contentTypes = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.mp3': 'audio/mpeg',
    '.svg': 'image/svg+xml',
  }
  const server = createServer(async (request, response) => {
    const pathname = decodeURIComponent(new URL(request.url || '/', 'http://127.0.0.1').pathname)
    const filePath = resolve(directory, `.${pathname}`)
    if (filePath !== directory && !filePath.startsWith(directory + sep)) {
      response.writeHead(403).end()
      return
    }
    try {
      const contents = await readFile(filePath)
      response.writeHead(200, {
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
      })
      response.end(contents)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise((resolveListen, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolveListen)
  })
  context.after(() => new Promise((resolveClose) => server.close(resolveClose)))
  return `http://127.0.0.1:${server.address().port}`
}

async function waitForPaint(page) {
  await page.evaluate(
    'new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))',
  )
}

async function pressEnter(page) {
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyDown',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
    text: '\r',
    unmodifiedText: '\r',
  })
  await page.send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Enter',
    code: 'Enter',
    windowsVirtualKeyCode: 13,
  })
}

const controlMetricsExpression = `(() => {
  const rect = element => {
    const { x, y, width, height, left, top, right, bottom } = element.getBoundingClientRect();
    return { x, y, width, height, left, top, right, bottom };
  };
  const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
  const controls = document.querySelector('#controls');
  const mail = document.querySelector('#mail');
  const scene = rect(document.querySelector('#world'));
  const group = rect(controls);
  const target = rect(mail);
  const mailHit = document.elementFromPoint(target.left + target.width / 2, target.top + target.height / 2);
  const buttons = [...controls.querySelectorAll('button')].map(button => ({
    label: button.innerText.trim(),
    rect: rect(button),
    touchHeight: rect(button).height,
    focusable: button.tabIndex >= 0,
  }));
  return {
    group,
    target,
    scene,
    safeGap: group.top - scene.bottom,
    mailHit: {
      id: mailHit?.id || '',
      insideMail: mailHit === mail || mail.contains(mailHit),
    },
    overlaps: {
      groupTarget: overlaps(group, target),
      groupScene: overlaps(group, scene),
      buttonsTarget: buttons.map(button => overlaps(button.rect, target)),
      buttonsEachOther: buttons.length > 1 && overlaps(buttons[0].rect, buttons[1].rect),
    },
    buttons,
  };
})()`

async function readPublishedLetter(page, activeScreenshotName) {
  await waitFor(
    () =>
      page.evaluate(
        "Boolean(document.querySelector('#cover') && !document.querySelector('#cover').hidden)",
      ),
    'the published template to finish loading',
  )
  await page.evaluate(`(() => {
    document.querySelector('#soundBtn').hidden = true;
    document.querySelector('#cover').click();
  })()`)
  await waitFor(
    () =>
      page.evaluate(
        "Boolean(document.querySelector('#mail') && !document.querySelector('#mail').hidden && !document.querySelector('#controls').hidden)",
      ),
    'the open scene controls to appear',
  )
  await waitForPaint(page)
  const controls = await page.evaluate(controlMetricsExpression)
  if (activeScreenshotName) await saveScreenshot(page, activeScreenshotName)
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: controls.target.left + controls.target.width / 2,
    y: controls.target.top + controls.target.height / 2,
    button: 'left',
    clickCount: 1,
  })
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: controls.target.left + controls.target.width / 2,
    y: controls.target.top + controls.target.height / 2,
    button: 'left',
    clickCount: 1,
  })
  await waitFor(
    () =>
      page.evaluate(
        "Boolean(document.querySelector('#letter') && !document.querySelector('#letter').hidden && !document.querySelector('#letter').inert)",
      ),
    'the published letter to open',
  )
  const letter = await page.evaluate(`(() => {
    const rect = document.querySelector('#letter').getBoundingClientRect();
    return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
  })()`)
  const viewport = await page.evaluate('({ width: innerWidth, height: innerHeight })')
  const activate = async (selector) => {
    await page.evaluate(
      `document.querySelector(${JSON.stringify(selector)}).focus({ preventScroll: true })`,
    )
    await pressEnter(page)
  }
  await activate('#back')
  await waitFor(
    () =>
      page.evaluate(
        "document.querySelector('#letter').hidden && document.body.dataset.state === 'final'",
      ),
    'the published letter to close by keyboard',
  )
  await activate('#closeBook')
  await waitFor(
    () => page.evaluate("document.body.dataset.state === 'closed'"),
    'the close-card control to work by keyboard',
  )
  await activate('#cover')
  await waitFor(
    () => page.evaluate("document.body.dataset.state === 'active'"),
    'the published scene to reopen by keyboard',
  )
  await activate('#repeat')
  await waitFor(
    () => page.evaluate("document.body.dataset.state === 'active'"),
    'the repeat-show control to work by keyboard',
  )
  await activate('#mail')
  await waitFor(
    () =>
      page.evaluate(
        "!document.querySelector('#letter').hidden && !document.querySelector('#letter').inert",
      ),
    'the CTA to open the letter by keyboard',
  )
  return { viewport, letter, controls }
}

async function previewPresentationMetrics(page) {
  return page.evaluate(`(() => {
    const scroller = document.querySelector('.editor-preview-scroll');
    const stage = document.querySelector('.editor-preview-fit');
    const viewport = document.querySelector('.editor-viewport');
    const frame = viewport.querySelector('iframe');
    const statusbar = document.querySelector('.editor-statusbar');
    const scrollStyle = getComputedStyle(scroller);
    const scrollRect = scroller.getBoundingClientRect();
    const stageRect = stage.getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();
    const frameRect = frame.getBoundingClientRect();
    const statusRect = statusbar.getBoundingClientRect();
    const scale = viewportRect.height / viewport.offsetHeight;
    const paddingTop = Number.parseFloat(scrollStyle.paddingTop);
    const paddingBottom = Number.parseFloat(scrollStyle.paddingBottom);
    return {
      scale,
      viewport: { width: viewportRect.width, height: viewportRect.height },
      stage: { height: stageRect.height },
      scene: { x: frameRect.x, y: frameRect.y, width: frameRect.width, height: frameRect.height },
      scroll: { clientHeight: scroller.clientHeight, scrollHeight: scroller.scrollHeight, scrollTop: scroller.scrollTop },
      fitsVisibleArea:
        stageRect.top >= scrollRect.top + paddingTop - 1 &&
        stageRect.bottom <= scrollRect.bottom - paddingBottom + 1,
      sceneFitsVisibleArea:
        frameRect.top >= scrollRect.top + paddingTop - 1 &&
        frameRect.bottom <= scrollRect.bottom - paddingBottom + 1,
      footerVisible: statusRect.bottom <= innerHeight + 1,
      displayedLetter: {
        width: window.__editorTemplateMetrics.letter.width * scale,
        height: window.__editorTemplateMetrics.letter.height * scale,
      },
    };
  })()`)
}

function assertPreviewFits(metrics, label) {
  assert.ok(metrics.scale > 0 && metrics.scale <= 1, `${label} preview scale is in range`)
  assert.ok(metrics.fitsVisibleArea, `${label} preview fits inside the visible panel`)
  assert.ok(metrics.sceneFitsVisibleArea, `${label} full scene is not clipped`)
  assert.ok(
    metrics.scroll.scrollHeight <= metrics.scroll.clientHeight + 1 &&
      metrics.scroll.scrollTop === 0,
    `${label} preview does not need scrolling`,
  )
  assert.ok(metrics.footerVisible, `${label} editor footer remains visible`)
}

function assertControlsSafe(metrics, label) {
  if (!metrics) return
  assert.equal(
    metrics.overlaps.groupTarget,
    false,
    `${label} controls do not cover the other button`,
  )
  assert.equal(
    metrics.overlaps.buttonsEachOther,
    false,
    `${label} controls do not overlap each other`,
  )
  assert.equal(
    metrics.overlaps.groupScene,
    false,
    `${label} controls stay outside the scene canvas`,
  )
  assert.ok(metrics.safeGap >= -1, `${label} scene leaves the controls safe zone clear`)
  assert.ok(
    metrics.target.bottom <= metrics.scene.bottom + 1,
    `${label} CTA stays inside the scene`,
  )
  assert.equal(metrics.mailHit.insideMail, true, `${label} CTA receives pointer hit-testing`)
  assert.ok(metrics.buttons.length === 2, `${label} keeps both scene controls`)
  for (const button of metrics.buttons) {
    assert.ok(button.touchHeight >= 44, `${label} ${button.label} keeps a 44px touch target`)
    assert.ok(button.focusable, `${label} ${button.label} remains keyboard focusable`)
  }
}

async function waitForBrowserState(check, description, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const result = await check()
    if (result) return result
    await new Promise((resolve) => setTimeout(resolve, 50))
  }
  throw new Error(`Timed out waiting for ${description}`)
}

async function loadTemplateInEditor(page, html, description) {
  await page.evaluate(`(() => {
    const frame = document.querySelector('.project-editor iframe');
    window.__editorTemplateMetrics = null;
    window.__editorTemplateError = null;
    window.__editorTemplateState = null;
    window.__editorFocusedElement = null;
    if (!window.__editorTemplateMetricsListenerAttached) {
      window.addEventListener('message', (event) => {
        if (event.source !== frame.contentWindow) return;
        if (event.data?.type === 'fixture:template-metrics') window.__editorTemplateMetrics = event.data;
        if (event.data?.type === 'fixture:template-error') window.__editorTemplateError = event.data.message;
        if (event.data?.type === 'fixture:template-state') window.__editorTemplateState = event.data;
        if (event.data?.type === 'fixture:focused') window.__editorFocusedElement = event.data.id;
      });
      window.__editorTemplateMetricsListenerAttached = true;
    }
    frame.srcdoc = ${JSON.stringify(html)};
  })()`)
  await waitForBrowserState(
    () => page.evaluate('Boolean(window.__editorTemplateMetrics || window.__editorTemplateError)'),
    description,
  )
  assert.ok(
    await page.evaluate('Boolean(window.__editorTemplateMetrics)'),
    `${description}: ${await page.evaluate('window.__editorTemplateError')}`,
  )
  return page.evaluate('window.__editorTemplateMetrics')
}

async function editorTemplateState(page) {
  return page.evaluate('window.__editorTemplateState')
}

async function focusEditorTemplateElement(page, id) {
  await page.evaluate(`(() => {
    const frame = document.querySelector('.project-editor iframe');
    frame.contentWindow.postMessage({ type: 'fixture:focus', id: ${JSON.stringify(id)} }, '*');
    frame.focus({ preventScroll: true });
  })()`)
  await waitForBrowserState(
    () => page.evaluate(`window.__editorFocusedElement === ${JSON.stringify(id)}`),
    `the ${id} template element to receive keyboard focus`,
  )
  await pressEnter(page)
}

async function waitForEditorTemplateState(page, predicate, description) {
  await waitForBrowserState(async () => predicate(await editorTemplateState(page)), description)
}

async function exerciseEditorKeyboard(page) {
  await focusEditorTemplateElement(page, 'back')
  await waitForEditorTemplateState(
    page,
    (state) => state?.letterHidden && state.state === 'final',
    'the editor letter to close by keyboard',
  )
  await focusEditorTemplateElement(page, 'closeBook')
  await waitForEditorTemplateState(
    page,
    (state) => state?.state === 'closed',
    'the editor close-card control to work by keyboard',
  )
  await focusEditorTemplateElement(page, 'cover')
  await waitForEditorTemplateState(
    page,
    (state) => state?.state === 'active',
    'the editor scene to reopen by keyboard',
  )
  await focusEditorTemplateElement(page, 'repeat')
  await waitForEditorTemplateState(
    page,
    (state) => state?.state === 'active',
    'the editor repeat-show control to work by keyboard',
  )
}

async function openEditorMailByKeyboard(page) {
  await focusEditorTemplateElement(page, 'mail')
  await waitForEditorTemplateState(
    page,
    (state) => state?.letterHidden === false && state?.letterInert === false,
    'the editor CTA to open the letter by keyboard',
  )
}

async function clickEditorMail(page) {
  const point = await page.evaluate(`(() => {
    const frame = document.querySelector('.project-editor iframe');
    const frameRect = frame.getBoundingClientRect();
    const { viewport, controls } = window.__editorTemplateMetrics;
    const scaleX = frameRect.width / viewport.width;
    const scaleY = frameRect.height / viewport.height;
    return {
      x: frameRect.left + (controls.target.left + controls.target.width / 2) * scaleX,
      y: frameRect.top + (controls.target.top + controls.target.height / 2) * scaleY,
    };
  })()`)
  await page.send('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    ...point,
    button: 'left',
    clickCount: 1,
  })
  await page.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    ...point,
    button: 'left',
    clickCount: 1,
  })
  await waitForBrowserState(async () => {
    const state = await editorTemplateState(page)
    return state?.letterHidden === false && state?.letterInert === false
  }, 'the editor CTA to open the letter from a real pointer click')
}

async function openProjectEditor(
  context,
  query = '',
  viewport = { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false },
) {
  const page = await openChromiumPage(context)
  if (!page) return null

  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  await page.send('Page.enable')
  await page.send('Emulation.setDeviceMetricsOverride', viewport)
  await page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const params = new URL(location.href).searchParams;
      localStorage.setItem('manage-template.locale', 'es');
      localStorage.setItem('manage-template.theme', 'light');
      const previewOrigin = 'https://preview.example.test';
      const token = (letter) => letter.repeat(64);
      const editableSchema = [
        { key: 'title', label: 'Título', type: 'text', default: 'Título guardado' },
      ];
      const initialOverrides = { title: 'Título guardado' };
      const hasDynamicAddons = params.get('dynamic-addons') === '1';
      const hasUsage = params.get('usage') === '1' || params.get('addons') === '1' || hasDynamicAddons;
      const hasAddons = params.get('addons') === '1' || hasDynamicAddons;
      if (hasDynamicAddons) {
        editableSchema.push({ key: 'photo', label: 'Foto', type: 'image', default: null });
      }
      if (params.get('modal-field') === '1' || params.get('ambiguous-field') === '1') {
        for (let index = 0; index < 12; index++) {
          editableSchema.push({
            key: 'extra_' + index, label: 'Campo adicional ' + index,
            type: 'text', default: 'Valor ' + index,
          });
        }
        const caption = params.get('ambiguous-field') === '1'
          ? 'Texto repetido de modal' : 'Caption dinámico original';
        editableSchema.push({
          key: 'memory_one_message', label: 'Texto de la fotografía',
          type: 'text', multiline: true, default: caption,
        });
        initialOverrides.memory_one_message = caption;
        if (params.get('ambiguous-field') === '1') {
          editableSchema.push({
            key: 'duplicate_caption', label: 'Otro texto coincidente',
            type: 'text', default: caption,
          });
          initialOverrides.duplicate_caption = caption;
        }
      }
      const project = {
        id: 123, name: 'Mi regalo', template_id: 12, last_revision: 1,
        version_number: 1, editable_schema: editableSchema,
        overrides: initialOverrides, image_assets: [], audio_assets: [],
        audio: { track: null, max_size_mb: 0 },
        asset_usage: hasUsage ? {
          images: {
            used: hasDynamicAddons ? 17 : 12,
            limit: 20,
            remaining: hasDynamicAddons ? 3 : 8,
          },
          project_storage: {
            used_bytes: (hasDynamicAddons ? 20 : 30) * 1024 * 1024,
            limit_bytes: 50 * 1024 * 1024,
            remaining_bytes: (hasDynamicAddons ? 30 : 20) * 1024 * 1024,
          },
          image_upload: {
            max_upload_bytes: 5 * 1024 * 1024 - 1,
            max_processed_bytes: 5 * 1024 * 1024,
          },
        } : undefined,
        access_expires_at: hasUsage ? new Date(Date.now() + 11 * 86400000).toISOString() : null,
        rights: {
          customize: params.get('readonly') !== '1', download: true, publish: false,
          upload_audio: false, play_audio: false, delete_audio: false,
        },
        publication: hasUsage
          ? { active: true, live: true, effective_expires_at: new Date(Date.now() + 4 * 86400000).toISOString() }
          : { live: false },
      };
      window.__upgradeFixture = {
        project, previewBodies: [], previewCallTimes: [], upgradeBodies: [], saveBodies: [],
        upgradeCalls: 0, latestPreviewCalls: 0, addonCalls: 0, imageUploadCalls: 0,
        pendingAttemptReads: 0,
      };
      if (hasDynamicAddons) {
        sessionStorage.setItem(
          'manage-template.hosted.82.template.addon.123.publication_extension_30d.701.mercadopago',
          JSON.stringify({
            uuid: '11111111-1111-4111-8111-111111111111',
            key: 'fixture-idempotency-key',
            offerVersion: 'a'.repeat(64),
            priceId: 701,
            method: 'card',
            option: { provider: 'mercadopago', key: 'card' },
            purchaseKind: 'addon',
            projectId: 123,
            templateId: 12,
            projectAddonProductKey: 'publication_extension_30d',
            selectedAddonProductIds: [],
          }),
        );
      }
      window.__templateSelectionFixture = { captions: [], selections: [] };
      window.addEventListener('message', (event) => {
        if (event.data?.type === 'fixture:caption') {
          window.__templateSelectionFixture.captions.push(event.data.caption);
        }
        if (event.data?.type === 'template:select') {
          window.__templateSelectionFixture.selections.push(event.data.key);
        }
      });
      const json = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
        status, headers: { 'Content-Type': 'application/json' },
      }));
      window.fetch = (request, options = {}) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        const method = options.method || 'GET';
        if (url.pathname === '/sanctum/csrf-cookie') {
          document.cookie = 'XSRF-TOKEN=preview-test; path=/';
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (url.pathname === '/api/v1/account/me') return json({ data: {
          id: 82, name: 'Cliente', email: 'cliente@example.test', permissions: {}, roles: ['Usuario'],
        }});
        if (url.pathname === '/api/v1/account/overview') return json({ data: {
          profile: { name: 'Cliente', email: 'cliente@example.test', roles: ['Usuario'], plan: 'free' },
          metrics: { available: 0, customized: 1, purchased: 0, published: 0 },
          capabilities: { preview_origin: previewOrigin, checkout: false },
        }});
        if (url.pathname === '/api/v1/account/projects/123/addons' && method === 'GET') {
          window.__upgradeFixture.addonCalls++;
          return json({
            timezone: 'UTC',
            pending_publication_extensions: params.get('pending-addons') === '1' ? 1 : 0,
            offers: (hasAddons ? [
            {
              key: 'publication_extension_30d', name: 'Extensión de publicación',
              individual_product_price_id: 701, amount_minor: 600, currency: 'PEN',
              publication_expires_at: project.publication.effective_expires_at,
              benefit: { publication_extension_days: 30 },
              payment_methods: [{ key: 'card', provider: 'mercadopago' }],
              offer_version: 'a'.repeat(64),
            },
            {
              key: 'project_capacity_2_images_20_mib', name: 'Ampliación de imágenes y almacenamiento',
              individual_product_price_id: 702, amount_minor: 500, currency: 'PEN',
              benefit: { additional_images: 2, additional_storage_bytes: 20 * 1024 * 1024 },
              payment_methods: [{ key: 'card', provider: 'mercadopago' }],
              offer_version: 'b'.repeat(64),
            },
            ] : []).filter((offer) => !hasDynamicAddons
              || offer.key !== 'project_capacity_2_images_20_mib'
              || window.__upgradeFixture.imageUploadCalls > 0),
          });
        }
        if (url.pathname === '/api/v1/account/template-checkout/attempts/11111111-1111-4111-8111-111111111111') {
          window.__upgradeFixture.pendingAttemptReads++;
          return json({ data: {
            uuid: '11111111-1111-4111-8111-111111111111',
            status: 'pending', purchase_kind: 'addon', project_id: 123, template_id: 12,
            provider: 'mercadopago', payment_method: 'card', individual_product_price_id: 701,
            selected_addon_product_ids: [], purchase_confirmed: false,
          } });
        }
        if (url.pathname === '/api/v1/account/projects/123/images' && method === 'POST') {
          window.__upgradeFixture.imageUploadCalls++;
          const assetUsage = {
            images: { used: 18, limit: 20, remaining: 2 },
            project_storage: {
              used_bytes: 20 * 1024 * 1024 + 1,
              limit_bytes: 50 * 1024 * 1024,
              remaining_bytes: 30 * 1024 * 1024 - 1,
            },
            image_upload: project.asset_usage.image_upload,
          };
          return json({ data: { path: 'uploads/threshold-crossing.png', asset_usage: assetUsage } }, 201);
        }
        if (url.pathname === '/api/v1/account/projects/123' && method === 'GET') return json({
          data: project, has_newer_version: true,
          preview: { url: previewOrigin + '/preview/' + token('a') + '/index.html', expires_at: '2027-01-01T00:00:00Z' },
        });
        if (url.pathname === '/api/v1/account/projects/123/preview' && method === 'POST') {
          const body = JSON.parse(options.body || '{}');
          window.__upgradeFixture.previewCallTimes.push(performance.now());
          const targetLatest = url.searchParams.get('target') === 'latest';
          window.__upgradeFixture.previewBodies.push({ target: targetLatest ? 'latest' : 'current', body });
          if (targetLatest) {
            window.__upgradeFixture.latestPreviewCalls++;
            if (params.get('failPreview') === 'incompatible') {
              return json({
                code: 'incompatible_project_overrides',
                message: 'Some saved customizations cannot be preserved by this template version.',
                incompatible_fields: ['music_enabled'],
                errors: { overrides: ['Some saved customizations cannot be preserved by this template version.'] },
              }, 422);
            }
            if (params.get('failPreview') === 'reason') {
              return json({
                message: 'The latest version is missing its selected music asset.',
                errors: { 'overrides.music_url': ['The selected music asset is not available.'] },
              }, 422);
            }
            return json({
              data: { url: previewOrigin + '/preview/' + token('b') + '/index.html' },
              template_version_id: 22, version_number: 2,
            });
          }
          return json({ data: { url: previewOrigin + '/preview/' + token('c') + '/index.html' } });
        }
        if (url.pathname === '/api/v1/account/projects/123' && method === 'PUT') {
          const body = JSON.parse(options.body || '{}');
          window.__upgradeFixture.saveBodies.push(body);
          project.name = body.name;
          project.overrides = body.overrides;
          project.last_revision++;
          return json({ data: project });
        }
        if (url.pathname === '/api/v1/account/projects/123/upgrade-version' && method === 'POST') {
          const body = JSON.parse(options.body || '{}');
          window.__upgradeFixture.upgradeCalls++;
          window.__upgradeFixture.upgradeBodies.push(body);
          if (params.get('failUpgrade') === '1') {
            return json({
              code: 'incompatible_project_overrides',
              message: 'Some saved customizations cannot be preserved by this template version.',
              incompatible_fields: ['title'],
              errors: {
                overrides: ['Some saved customizations cannot be preserved by this template version.'],
                'overrides.title': ['Some saved customizations cannot be preserved by this template version.'],
              },
            }, 422);
          }
          if (params.get('failUpgrade') === '2') {
            return json({
              message: 'The selected music asset is not available in the latest version.',
              errors: { 'overrides.music_url': ['The selected music asset is not available.'] },
            }, 422);
          }
          project.version_number = 2;
          project.last_revision++;
          return json({ data: project, has_newer_version: false });
        }
        if (url.pathname.startsWith('/api/v1/')) return json({ data: [] });
        return Promise.reject(new Error('Unexpected request: ' + method + ' ' + url.pathname));
      };
    `,
  })
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  await page.send('Page.navigate', { url: origin + '/editor/projects/123' + query })
  await waitFor(
    () => page.evaluate("Boolean(document.querySelector('.project-editor .editor-feedback'))"),
    'the project editor to load',
  )
  await waitFor(
    () => page.evaluate("Boolean(document.querySelector('.project-editor iframe'))"),
    'the current saved preview to load',
  )
  await waitFor(
    () => page.evaluate("!document.querySelector('#app-boot')"),
    'the application boot overlay to close',
  )
  return page
}

test('shows project image and storage allowance with separate expiry indicators on desktop and mobile', async (context) => {
  const desktop = await openProjectEditor(context, '?usage=1')
  if (!desktop) return

  const desktopSummary = await desktop.evaluate(
    "document.querySelector('.project-usage-summary')?.innerText || ''",
  )
  assert.match(desktopSummary, /Imágenes disponibles: 8/)
  assert.match(desktopSummary, /Imágenes usadas: 12 \/ 20/)
  assert.match(desktopSummary, /Espacio disponible: 20 MiB/)
  assert.match(desktopSummary, /Espacio usado: 30 \/ 50 MiB/)
  assert.match(desktopSummary, /Cada imagen debe pesar menos de 5 MiB/)
  assert.match(desktopSummary, /Límite de imagen procesada: 5 MiB/)
  assert.match(desktopSummary, /Acceso a la plantilla/)
  assert.match(desktopSummary, /Vence en 11 días/)
  assert.match(desktopSummary, /Enlace publicado/)
  assert.match(desktopSummary, /Vence en 4 días/)
  await saveScreenshot(desktop, 'project-usage-desktop.png')
  await desktop.evaluate(
    "document.querySelector('.editor-topbar-actions .pi-moon')?.closest('button')?.click()",
  )
  await waitFor(
    () => desktop.evaluate("document.documentElement.dataset.theme === 'dark'"),
    'the editor dark theme to be applied',
  )
  await waitForPaint(desktop)
  const darkSummary = await desktop.evaluate(
    "document.querySelector('.project-usage-summary')?.innerText || ''",
  )
  assert.match(darkSummary, /Imágenes disponibles: 8/)
  await saveScreenshot(desktop, 'project-usage-desktop-dark.png')

  const mobile = await openProjectEditor(context, '?usage=1', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  })
  if (!mobile) return
  await mobile.evaluate("document.querySelector('.mobile-properties-button')?.click()")
  await waitFor(
    () =>
      mobile.evaluate(
        "Boolean(document.querySelector('.editor-mobile-properties .project-usage-summary'))",
      ),
    'the project usage summary to open in the mobile properties drawer',
  )
  await waitFor(
    () =>
      mobile.evaluate(`(() => {
      const summary = document.querySelector('.editor-mobile-properties .project-usage-summary');
      return Boolean(summary && summary.getBoundingClientRect().right <= window.innerWidth);
    })()`),
    'the mobile properties drawer to finish opening',
  )
  const mobileState = await mobile.evaluate(`(() => {
    const summary = document.querySelector('.editor-mobile-properties .project-usage-summary');
    return {
      text: summary?.innerText || '',
      right: summary?.getBoundingClientRect().right || 0,
      viewport: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
    };
  })()`)
  await saveScreenshot(mobile, 'project-usage-mobile.png')
  assert.match(mobileState.text, /Imágenes disponibles: 8/)
  assert.match(mobileState.text, /Espacio usado: 30 \/ 50 MiB/)
  assert.match(mobileState.text, /Vence en 11 días/)
  assert.match(mobileState.text, /Enlace publicado/)
  assert.match(mobileState.text, /Vence en 4 días/)
  assert.ok(mobileState.right <= mobileState.viewport, JSON.stringify(mobileState))
  assert.ok(mobileState.scrollWidth <= mobileState.viewport, JSON.stringify(mobileState))
})

test('shows both project add-on offers on desktop and mobile', async (context) => {
  const screenshotDirectory = resolve(process.cwd(), '..', 'review-artifacts', 'project-addons')
  const previousScreenshotDirectory = process.env.PROJECT_EDITOR_SCREENSHOT_DIR
  process.env.PROJECT_EDITOR_SCREENSHOT_DIR = screenshotDirectory
  try {
    const desktop = await openProjectEditor(context, '?addons=1&pending-addons=1')
    if (!desktop) return
    await waitForBrowserState(
      () =>
        desktop.evaluate("document.querySelectorAll('.project-addon-offers__card').length === 2"),
      'both project add-on offers on desktop',
    )
    const desktopState = await desktop.evaluate(`(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      panel: document.querySelector('.project-addon-offers')?.innerText || '',
    }))()`)
    assert.equal(desktopState.viewport, 1440)
    assert.ok(desktopState.document <= desktopState.viewport)
    assert.match(desktopState.panel, /Extender publicación por 30 días/)
    assert.match(desktopState.panel, /Agregar 2 imágenes y 20 MiB de almacenamiento/)
    assert.match(desktopState.panel, /Extensiones de publicación pendientes: 1/)
    await saveScreenshot(desktop, 'project-addons-desktop.png')

    const mobile = await openProjectEditor(context, '?addons=1&pending-addons=1', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    if (!mobile) return
    await mobile.evaluate("document.querySelector('.mobile-properties-button')?.click()")
    await waitForBrowserState(
      () =>
        mobile.evaluate(
          "document.querySelectorAll('.editor-mobile-properties .project-addon-offers__card').length === 2",
        ),
      'both project add-on offers in the mobile properties drawer',
    )
    await waitForBrowserState(
      () =>
        mobile.evaluate(`(() => {
          const panel = document.querySelector('.editor-mobile-properties .project-addon-offers');
          return Boolean(panel && panel.getBoundingClientRect().right <= innerWidth);
        })()`),
      'the mobile properties drawer to finish opening',
    )
    await mobile.evaluate(
      "document.querySelector('.editor-mobile-properties .project-addon-offers')?.scrollIntoView({ block: 'start' })",
    )
    const mobileState = await mobile.evaluate(`(() => ({
      viewport: innerWidth,
      document: document.documentElement.scrollWidth,
      panel: document.querySelector('.editor-mobile-properties .project-addon-offers')?.innerText || '',
      right: document.querySelector('.editor-mobile-properties .project-addon-offers')?.getBoundingClientRect().right || 0,
    }))()`)
    assert.equal(mobileState.viewport, 390)
    assert.ok(mobileState.document <= mobileState.viewport)
    assert.ok(
      mobileState.right <= mobileState.viewport,
      `mobile project add-on card extends past the viewport: ${JSON.stringify(mobileState)}`,
    )
    assert.match(mobileState.panel, /Extender publicación por 30 días/)
    assert.match(mobileState.panel, /Agregar 2 imágenes y 20 MiB de almacenamiento/)
    assert.match(mobileState.panel, /Extensiones de publicación pendientes: 1/)
    await saveScreenshot(mobile, 'project-addons-mobile.png')
  } finally {
    if (previousScreenshotDirectory === undefined) delete process.env.PROJECT_EDITOR_SCREENSHOT_DIR
    else process.env.PROJECT_EDITOR_SCREENSHOT_DIR = previousScreenshotDirectory
  }
})

test('refreshes project add-ons after an image crosses the threshold and keeps a pending checkout mounted', async (context) => {
  const page = await openProjectEditor(context, '?dynamic-addons=1')
  if (!page) return

  await waitForBrowserState(
    () => page.evaluate(`document.querySelectorAll('.project-addon-offers__card').length === 1`),
    'the initial extension offer',
    8_000,
  )
  await waitForBrowserState(
    () => page.evaluate('window.__upgradeFixture.pendingAttemptReads > 0'),
    'the pending extension attempt recovery request',
    8_000,
  )
  const initialState = await page.evaluate(`(() => ({
    cards: document.querySelectorAll('.project-addon-offers__card').length,
    text: document.body.innerText,
    attemptReads: window.__upgradeFixture.pendingAttemptReads,
  }))()`)
  assert.equal(initialState.cards, 1)
  assert.match(initialState.text, /Continuar con el pago|Consultar estado del pago|Pago pendiente/)

  await page.evaluate(`(() => {
    const input = document.querySelector('input[type="file"][accept="image/png,image/jpeg,image/webp"]');
    if (!input) throw new Error('The project image upload control was not rendered.');
    const files = new DataTransfer();
    files.items.add(new File([new Uint8Array([1, 2, 3])], 'threshold-crossing.png', { type: 'image/png' }));
    input.files = files.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  })()`)

  await waitForBrowserState(
    () =>
      page.evaluate(`document.querySelectorAll('.project-addon-offers__card').length === 2
      && window.__upgradeFixture.addonCalls >= 2
      && window.__upgradeFixture.imageUploadCalls === 1`),
    'the capacity offer after the image upload while preserving the pending attempt',
  )
  const updatedState = await page.evaluate(`(() => ({
    cards: document.querySelectorAll('.project-addon-offers__card').length,
    text: document.body.innerText,
    addonCalls: window.__upgradeFixture.addonCalls,
    imageUploadCalls: window.__upgradeFixture.imageUploadCalls,
    pendingAttemptReads: window.__upgradeFixture.pendingAttemptReads,
    savedAttempt: JSON.parse(sessionStorage.getItem(
      'manage-template.hosted.82.template.addon.123.publication_extension_30d.701.mercadopago',
    ) || 'null'),
  }))()`)

  assert.equal(updatedState.cards, 2)
  assert.match(updatedState.text, /Continuar con el pago|Consultar estado del pago|Pago pendiente/)
  assert.ok(updatedState.addonCalls >= 2, JSON.stringify(updatedState))
  assert.equal(updatedState.imageUploadCalls, 1)
  assert.ok(updatedState.pendingAttemptReads >= 1, JSON.stringify(updatedState))
  assert.equal(updatedState.savedAttempt.uuid, '11111111-1111-4111-8111-111111111111')
})

async function editorBridge(page) {
  const source = await readFile(
    resolve(process.cwd(), '..', 'manage_template', 'resources/js/template-editor-bridge.js'),
    'utf8',
  )
  return source.replace(
    '__TEMPLATE_EDITOR_PARENT_ORIGIN__',
    JSON.stringify(await page.evaluate('location.origin')),
  )
}

function modalPreviewDocument(bridge, caption, sourceKeys, clickTargets = ['#photoCaption']) {
  const escaped = caption.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  const sources = sourceKeys.map((key) => `<span data-editable="${key}">${escaped}</span>`).join('')
  return `<!doctype html><html><body>
    <div hidden>${sources}</div>
    <div class="photo-modal">
      <p id="photoCaption">${escaped}</p>
      <button id="modalButton" type="button">${escaped}</button>
    </div>
    <p id="outsideCaption">${escaped}</p>
    <script>${bridge}</script>
    <script>
      addEventListener('DOMContentLoaded', () => {
        const caption = document.querySelector('#photoCaption');
        parent.postMessage({ type: 'fixture:caption', caption: caption.textContent }, '*');
        for (const selector of ${JSON.stringify(clickTargets)}) {
          document.querySelector(selector)?.click();
        }
      }, { once: true });
    </script>
  </body></html>`
}

async function loadModalPreview(page, bridge, caption, sourceKeys, clickTargets) {
  const document = modalPreviewDocument(bridge, caption, sourceKeys, clickTargets)
  await page.evaluate(
    `document.querySelector('.project-editor iframe').srcdoc = ${JSON.stringify(document)}`,
  )
}

async function clickButton(page, label) {
  const clicked = await page.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find((item) =>
      item.innerText.trim().includes(${JSON.stringify(label)})
    );
    if (!button || button.disabled) return false;
    button.click();
    return true;
  })()`)
  assert.equal(clicked, true, `Expected enabled button containing “${label}”.`)
}

async function selectPreviewDevice(page, optionIndex) {
  const selected = await page.evaluate(`(() => {
    const options = document.querySelectorAll('.editor-preview-toolbar .p-selectbutton button');
    if (options.length !== 3) return false;
    options[${optionIndex}]?.click();
    return true;
  })()`)
  assert.equal(selected, true, 'Expected desktop, tablet, and mobile preview controls.')
}

test(
  'a newer version is previewed without changing the project until explicit apply',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context)
    if (!page) return

    const originalPreviewTop = await page.evaluate(
      "document.querySelector('.editor-preview-scroll').getBoundingClientRect().top",
    )
    const originalLogicalViewportHeight = await page.evaluate(
      'Number.parseFloat(getComputedStyle(document.querySelector(".editor-viewport")).height)',
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 0)
    await clickButton(page, 'Ver nueva versión')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.latestPreviewCalls === 1'),
      'the latest version preview request',
    )
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.project-editor iframe')?.src.includes('/preview/' + 'b'.repeat(64))",
        ),
      'the latest version to appear in the isolated preview',
    )
    await waitFor(
      () =>
        page.evaluate(
          `(() => {
            const buttons = [...document.querySelectorAll('.version-preview-actions button')];
            return buttons.length === 2 && buttons.every((button) => {
              const style = getComputedStyle(button);
              const box = button.getBoundingClientRect();
              return style.display !== 'none' && style.visibility === 'visible' && Number(style.opacity) > 0 && box.height > 0;
            });
          })()`,
        ),
      'both preview and apply actions to render',
    )
    await waitFor(
      () =>
        page.evaluate(`(() => {
          const message = document.querySelector('.version-preview-actions')?.closest('.p-message');
          return message && getComputedStyle(message).opacity === '1';
        })()`),
      'the preview controls to finish their enter transition',
    )
    const stagedPreview = await page.evaluate(`(() => ({
      messageHeight: document.querySelector('.version-preview-message').getBoundingClientRect().height,
      previewTop: document.querySelector('.editor-preview-scroll').getBoundingClientRect().top,
    }))()`)
    assert.ok(stagedPreview.messageHeight <= 100, 'the preview notice should remain compact')
    assert.ok(
      stagedPreview.previewTop <= originalPreviewTop + 20,
      'the staged preview should not push the template design far down',
    )
    assert.equal(
      await page.evaluate("getComputedStyle(document.querySelector('.editor-feedback')).maxHeight"),
      'none',
    )
    const desktopViewport = await page.evaluate(`(() => {
      const viewport = document.querySelector('.editor-viewport');
      const bounds = viewport.getBoundingClientRect();
      const style = getComputedStyle(viewport);
      const panel = document.querySelector('.editor-preview-scroll');
      const panelStyle = getComputedStyle(panel);
      return {
        width: bounds.width,
        renderedHeight: bounds.height,
        logicalWidth: Number.parseFloat(style.width),
        logicalHeight: Number.parseFloat(style.height),
        availableHeight:
          panel.clientHeight -
          Number.parseFloat(panelStyle.paddingTop) -
          Number.parseFloat(panelStyle.paddingBottom),
      };
    })()`)
    assert.equal(
      desktopViewport.logicalHeight,
      originalLogicalViewportHeight,
      'showing the update notice must not change the iframe logical viewport height',
    )
    assert.ok(
      desktopViewport.logicalWidth <= 1100,
      'desktop preview should respect its maximum logical width',
    )
    assert.ok(
      desktopViewport.logicalWidth > 900,
      'desktop preview should retain a desktop layout before visual scaling',
    )
    assert.ok(desktopViewport.renderedHeight > 0, 'desktop preview should remain visible')
    assert.ok(
      desktopViewport.renderedHeight <= desktopViewport.availableHeight + 1,
      'desktop preview should fit within the available panel height',
    )
    for (const [index, expectedWidth] of [
      [1, 768],
      [2, 390],
      [0, null],
    ]) {
      await selectPreviewDevice(page, index)
      if (expectedWidth !== null) {
        await waitFor(
          () =>
            page.evaluate(
              `Math.round(Number.parseFloat(getComputedStyle(document.querySelector('.editor-viewport')).width)) === ${expectedWidth}`,
            ),
          `${expectedWidth}px logical device preview width`,
        )
        assert.equal(
          Math.round(
            await page.evaluate(
              'Number.parseFloat(getComputedStyle(document.querySelector(".editor-viewport")).width)',
            ),
          ),
          expectedWidth,
        )
      }
    }
    await waitFor(
      () =>
        page.evaluate(
          'Number.parseFloat(getComputedStyle(document.querySelector(".editor-viewport")).width) > 900',
        ),
      'the desktop logical width after checking device modes',
    )
    assert.match(
      await page.evaluate('document.querySelector(".editor-feedback").innerText'),
      /no ha cambiado/i,
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.project.version_number'), 1)
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 0)
    assert.equal(
      await page.evaluate(
        'window.__upgradeFixture.previewBodies.find((item) => item.target === "latest").body.overrides.title',
      ),
      'Título guardado',
    )
    await saveScreenshot(page, 'version-preview-desktop.png')

    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(
      () => page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'),
      'the version preview to fit a mobile viewport without horizontal scrolling',
    )
    await selectPreviewDevice(page, 2)
    await waitFor(
      () =>
        page.evaluate(
          'document.querySelector(".editor-viewport").getBoundingClientRect().width <= 390',
        ),
      'the mobile preview to fit the phone viewport',
    )
    assert.equal(await page.evaluate('window.innerWidth'), 390)
    assert.equal(
      await page.evaluate(
        "[...document.querySelectorAll('.version-preview-actions button')].every((button) => button.getBoundingClientRect().height >= 44)",
      ),
      true,
    )
    await saveScreenshot(page, 'version-preview-mobile.png')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await clickButton(page, 'Cancelar vista previa')
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.project-editor iframe')?.src.includes('/preview/' + 'a'.repeat(64))",
        ),
      'the saved current-version preview after cancel',
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 0)

    await clickButton(page, 'Ver nueva versión')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.latestPreviewCalls === 2'),
      'the latest version preview to reopen',
    )
    await waitFor(
      () =>
        page.evaluate(
          "[...document.querySelectorAll('button')].some((item) => item.innerText.includes('Aplicar actualización'))",
        ),
      'the explicit apply action',
    )
    await clickButton(page, 'Aplicar actualización')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.project.version_number === 2'),
      'the explicit version update',
    )
    assert.equal(
      Math.round(
        await page.evaluate(
          "Number.parseFloat(getComputedStyle(document.querySelector('.editor-viewport')).height)",
        ),
      ),
      Math.round(originalLogicalViewportHeight),
      'applying the update must not change the template logical height',
    )
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.project-editor iframe')?.src.includes('/preview/' + 'c'.repeat(64))",
        ),
      'the current preview to refresh after applying the latest version',
    )
    assert.deepEqual(await page.evaluate('window.__upgradeFixture.upgradeBodies[0]'), {
      expected_template_version_id: 22,
      expected_revision: 1,
    })
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 1)
  },
)

test(
  'unsaved editor changes must be saved before the latest version can be previewed',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context)
    if (!page) return

    await page.evaluate(`(() => {
      const input = document.querySelector('#desktop-prop-title');
      input.value = 'Personalización sin guardar';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.editor-feedback').innerText.includes('Guarda los cambios')",
        ),
      'the save-before-preview explanation',
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.latestPreviewCalls'), 0)
    assert.equal(
      await page.evaluate(
        "[...document.querySelectorAll('button')].find((item) => item.innerText.includes('Ver nueva versión'))?.disabled",
      ),
      true,
    )

    await clickButton(page, 'Guardar')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.saveBodies.length === 1'),
      'the current form changes to be saved',
    )
    assert.equal(
      await page.evaluate('window.__upgradeFixture.saveBodies[0].overrides.title'),
      'Personalización sin guardar',
    )

    await waitFor(
      () =>
        page.evaluate(
          "![...document.querySelectorAll('button')].find((item) => item.innerText.includes('Ver nueva versión'))?.disabled",
        ),
      'the preview action to become available after saving',
    )
    await clickButton(page, 'Ver nueva versión')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.latestPreviewCalls === 1'),
      'the latest version preview request with the saved draft',
    )
    assert.equal(
      await page.evaluate(
        'window.__upgradeFixture.previewBodies.find((item) => item.target === "latest").body.overrides.title',
      ),
      'Personalización sin guardar',
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.project.version_number'), 1)
  },
)

test(
  'a failed apply keeps the current project and the latest-version preview available to cancel',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?failUpgrade=1')
    if (!page) return

    await clickButton(page, 'Ver nueva versión')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.latestPreviewCalls === 1'),
      'the latest version preview request',
    )
    await waitFor(
      () =>
        page.evaluate(
          "[...document.querySelectorAll('button')].some((item) => item.innerText.includes('Aplicar actualización'))",
        ),
      'the explicit apply action',
    )
    await clickButton(page, 'Aplicar actualización')
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.editor-feedback').innerText.includes('sin cambios')",
        ),
      'the failed update explanation',
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.project.version_number'), 1)
    assert.equal(await page.evaluate('window.__upgradeFixture.project.last_revision'), 1)
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 1)
    assert.equal(
      await page.evaluate(
        "document.querySelector('.project-editor iframe')?.src.includes('/preview/' + 'b'.repeat(64))",
      ),
      true,
    )

    await clickButton(page, 'Cancelar vista previa')
    assert.equal(await page.evaluate('window.__upgradeFixture.project.version_number'), 1)
  },
)

test(
  'a latest-version 422 only shows the loss warning for structured incompatible overrides',
  { timeout: 45_000 },
  async (context) => {
    const incompatiblePage = await openProjectEditor(context, '?failPreview=incompatible')
    if (!incompatiblePage) return

    await clickButton(incompatiblePage, 'Ver nueva versión')
    await waitFor(
      () =>
        incompatiblePage.evaluate(
          "document.querySelector('.editor-feedback').innerText.includes('sin cambios')",
        ),
      'the structured customization loss warning',
    )
    assert.match(
      await incompatiblePage.evaluate("document.querySelector('.editor-feedback').innerText"),
      /Algunas personalizaciones guardadas no se pueden conservar/i,
    )
    assert.equal(
      await incompatiblePage.evaluate('window.__upgradeFixture.project.version_number'),
      1,
    )
    assert.equal(await incompatiblePage.evaluate('window.__upgradeFixture.upgradeCalls'), 0)
    const reasonPage = await openProjectEditor(context, '?failPreview=reason')
    if (!reasonPage) return

    await clickButton(reasonPage, 'Ver nueva versión')
    await waitFor(
      () =>
        reasonPage.evaluate(
          "document.querySelector('.editor-feedback').innerText.includes('The selected music asset is not available.')",
        ),
      'the actual reason for the unrelated validation error',
    )
    assert.doesNotMatch(
      await reasonPage.evaluate("document.querySelector('.editor-feedback').innerText"),
      /Algunas personalizaciones guardadas no se pueden conservar/i,
    )
    assert.equal(await reasonPage.evaluate('window.__upgradeFixture.upgradeCalls'), 0)
  },
)

test(
  'an apply 422 shows its actual validation reason instead of the customization loss warning',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?failUpgrade=2')
    if (!page) return

    await clickButton(page, 'Ver nueva versión')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.latestPreviewCalls === 1'),
      'the latest version preview request',
    )
    await clickButton(page, 'Aplicar actualización')
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelector('.editor-feedback').innerText.includes('The selected music asset is not available.')",
        ),
      'the actual apply validation reason',
    )
    assert.doesNotMatch(
      await page.evaluate("document.querySelector('.editor-feedback').innerText"),
      /Algunas personalizaciones guardadas no se pueden conservar/i,
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.project.version_number'), 1)
    assert.equal(await page.evaluate('window.__upgradeFixture.upgradeCalls'), 1)
  },
)

test(
  'a read-only project explains the newer version without offering an update action',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?readonly=1')
    if (!page) return

    const notice = await page.evaluate("document.querySelector('.editor-feedback').innerText")
    assert.match(notice, /no permite actualizar/i)
    assert.equal(
      await page.evaluate(
        "[...document.querySelectorAll('button')].some((item) => /Ver nueva versión|Aplicar actualización/.test(item.innerText))",
      ),
      false,
    )
    assert.equal(await page.evaluate('window.__upgradeFixture.latestPreviewCalls'), 0)
  },
)

test(
  'a unique dynamic modal caption selects, saves, and reopens with its updated editable value',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?modal-field=1')
    if (!page) return

    const bridge = await editorBridge(page)
    await page.evaluate("document.querySelector('.editor-properties').scrollTop = 0")
    await loadModalPreview(page, bridge, 'Caption dinámico original', ['memory_one_message'])

    await waitFor(
      () =>
        page.evaluate(`(() => {
          const field = document.querySelector('#desktop-prop-memory_one_message');
          return field && document.activeElement === field &&
            field.closest('.property-field')?.classList.contains('selected');
        })()`),
      'the dynamic caption to select and focus its unique editable field',
    )
    const scrolledField = await page.evaluate(`(() => {
      const panel = document.querySelector('.editor-properties');
      const field = document.querySelector('#desktop-prop-memory_one_message');
      const panelBounds = panel.getBoundingClientRect();
      const fieldBounds = field.getBoundingClientRect();
      return {
        scrollTop: panel.scrollTop,
        visible: fieldBounds.top >= panelBounds.top && fieldBounds.bottom <= panelBounds.bottom,
      };
    })()`)
    assert.ok(scrolledField.scrollTop > 0, 'the property panel should scroll to the caption field')
    assert.equal(scrolledField.visible, true, 'the focused field should be visible in the panel')

    const updatedCaption = 'Un recuerdo guardado desde el editor.'
    await page.evaluate(`(() => {
      const field = document.querySelector('#desktop-prop-memory_one_message');
      field.value = ${JSON.stringify(updatedCaption)};
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await clickButton(page, 'Guardar')
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.saveBodies.length === 1'),
      'the updated modal caption to be saved',
    )
    assert.equal(
      await page.evaluate('window.__upgradeFixture.saveBodies[0].overrides.memory_one_message'),
      updatedCaption,
    )
    await waitFor(
      () =>
        page.evaluate(`window.__upgradeFixture.previewBodies.some((item) =>
          item.target === 'current' && item.body.overrides.memory_one_message === ${JSON.stringify(updatedCaption)}
        )`),
      'the saved caption to refresh the current preview',
    )

    await loadModalPreview(page, bridge, updatedCaption, ['memory_one_message'])
    await waitFor(
      () =>
        page.evaluate(
          `window.__templateSelectionFixture.captions.includes(${JSON.stringify(updatedCaption)})`,
        ),
      'the reopened modal to display the saved caption',
    )
    assert.equal(
      await page.evaluate('window.__templateSelectionFixture.captions.at(-1)'),
      updatedCaption,
    )
    assert.equal(
      await page.evaluate('window.__templateSelectionFixture.selections.at(-1)'),
      'memory_one_message',
    )
    assert.equal(
      await page.evaluate(
        "document.querySelector('#desktop-prop-memory_one_message')?.closest('.property-field')?.classList.contains('selected')",
      ),
      true,
      'the reopened dynamic caption should still map to its editable field',
    )
  },
)

test(
  'an ambiguous dynamic modal caption does not select either matching editable field',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?ambiguous-field=1')
    if (!page) return

    const bridge = await editorBridge(page)
    await page.evaluate("document.querySelector('.editor-properties').scrollTop = 0")
    await loadModalPreview(page, bridge, 'Texto repetido de modal', [
      'memory_one_message',
      'duplicate_caption',
    ])
    await waitFor(
      () => page.evaluate('window.__templateSelectionFixture.captions.length === 1'),
      'the ambiguous-caption fixture to load and click its modal text',
    )
    assert.equal(
      await page.evaluate("document.querySelectorAll('.property-field.selected').length"),
      0,
      'ambiguous text must not focus or highlight a possibly incorrect field',
    )
    assert.equal(
      await page.evaluate("document.querySelector('.editor-properties').scrollTop"),
      0,
      'ambiguous text must not scroll the property panel to either candidate',
    )
  },
)

test(
  'matching text outside the modal or inside a modal control is not mapped to an editable field',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context, '?modal-field=1')
    if (!page) return

    const bridge = await editorBridge(page)
    await page.evaluate("document.querySelector('.editor-properties').scrollTop = 0")
    await loadModalPreview(
      page,
      bridge,
      'Caption dinámico original',
      ['memory_one_message'],
      ['#modalButton', '#outsideCaption'],
    )
    await waitFor(
      () => page.evaluate('window.__templateSelectionFixture.captions.length === 1'),
      'the matching text outside the modal and control to be clicked',
    )
    assert.equal(
      await page.evaluate('window.__templateSelectionFixture.selections.length'),
      0,
      'a matching label outside the modal or an interactive control must not send template:select',
    )
    assert.equal(
      await page.evaluate("document.querySelectorAll('.property-field.selected').length"),
      0,
    )
  },
)

test(
  'edited fields refresh once 1300ms after the last edit while manual refresh remains immediate',
  { timeout: 45_000 },
  async (context) => {
    const page = await openProjectEditor(context)
    if (!page) return

    assert.equal(await page.evaluate('window.__upgradeFixture.previewBodies.length'), 0)
    await page.evaluate(`(() => {
      const field = document.querySelector('#desktop-prop-title');
      field.value = 'Primer cambio';
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await new Promise((resolve) => setTimeout(resolve, 400))
    await page.evaluate(`(() => {
      const field = document.querySelector('#desktop-prop-title');
      field.value = 'Último cambio';
      field.dispatchEvent(new Event('input', { bubbles: true }));
      window.__lastEditorEditAt = performance.now();
    })()`)

    await new Promise((resolve) => setTimeout(resolve, 900))
    assert.equal(
      await page.evaluate('window.__upgradeFixture.previewBodies.length'),
      0,
      'consecutive edits do not refresh before the extended debounce expires',
    )
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.previewBodies.length === 1'),
      'one debounced preview after the last edit',
    )
    const automaticRefresh = await page.evaluate(`(() => ({
      elapsed: window.__upgradeFixture.previewCallTimes[0] - window.__lastEditorEditAt,
      body: window.__upgradeFixture.previewBodies[0].body,
    }))()`)
    assert.ok(
      automaticRefresh.elapsed >= 1250 && automaticRefresh.elapsed < 1800,
      `the automatic refresh started ${automaticRefresh.elapsed}ms after the last edit`,
    )
    assert.equal(automaticRefresh.body.overrides.title, 'Último cambio')
    await new Promise((resolve) => setTimeout(resolve, 200))
    assert.equal(
      await page.evaluate('window.__upgradeFixture.previewBodies.length'),
      1,
      'the edit burst produces a single preview refresh',
    )

    await page.evaluate(`(() => {
      window.__manualRefreshClickAt = performance.now();
      document.querySelector('.editor-preview-toolbar button[aria-label="Actualizar vista previa"]').click();
    })()`)
    await waitFor(
      () => page.evaluate('window.__upgradeFixture.previewBodies.length === 2'),
      'the manual preview refresh request',
    )
    const manualRefreshDelay = await page.evaluate(
      'window.__upgradeFixture.previewCallTimes[1] - window.__manualRefreshClickAt',
    )
    assert.ok(
      manualRefreshDelay < 500,
      `the manual refresh starts immediately (${manualRefreshDelay}ms)`,
    )
    await new Promise((resolve) => setTimeout(resolve, 150))
    assert.equal(
      await page.evaluate('window.__upgradeFixture.previewBodies.length'),
      2,
      'manual refresh does not schedule an extra debounced request',
    )
    context.diagnostic(
      `Automatic refresh started ${Math.round(automaticRefresh.elapsed)}ms after the last edit; manual refresh started ${Math.round(manualRefreshDelay)}ms after click.`,
    )
  },
)

test(
  'the editor viewport preserves the published letter dimensions on desktop and mobile',
  { timeout: 180_000 },
  async (context) => {
    const sourcePath = resolve(
      process.cwd(),
      '..',
      'manage_template',
      'storage',
      'app',
      'private',
      'templates',
      '2',
      'versions',
      '46f14516-7e6e-433f-a9b4-65043cacefc0',
      'files',
      'index.html',
    )
    const fallbackHtml = `<!doctype html><html><head><style>
      * { box-sizing: border-box; }
      html, body { margin: 0; width: 100%; height: 100%; background: #06150f; }
      #letter {
        position: absolute; left: 50%; top: 50%; translate: -50% -50%;
        width: min(92vw, 575px); height: min(86dvh, 730px); background: #fff2d2;
      }
    </style></head><body><section id="letter" hidden>Letter preview</section></body></html>`
    const sourceHtml = await readFile(sourcePath, 'utf8').catch(() => fallbackHtml)
    const usingStoredTemplate = sourceHtml !== fallbackHtml
    const templateOrigin = usingStoredTemplate
      ? await startTemplateServer(dirname(sourcePath), context)
      : null
    const editor = await openProjectEditor(context)
    const published = await openChromiumPage(context)
    if (!editor || !published) return
    await editor.send('Page.reload')
    await waitFor(
      () =>
        editor.evaluate(
          "Boolean(window.__upgradeFixture && document.querySelector('.project-editor iframe'))",
        ),
      'the editor preview to reload with the current fit behavior',
    )
    await waitFor(
      () => editor.evaluate("!document.querySelector('#app-boot')"),
      'the editor reload to finish',
    )

    const desktopMetrics = { width: 1457, height: 850, deviceScaleFactor: 1, mobile: false }
    await editor.send('Emulation.setDeviceMetricsOverride', desktopMetrics)
    await editor.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await published.send('Page.enable')
    await published.send('Emulation.setDeviceMetricsOverride', desktopMetrics)
    await published.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    const publishedUrl = usingStoredTemplate
      ? `${templateOrigin}/index.html`
      : `data:text/html;base64,${Buffer.from(sourceHtml).toString('base64')}`
    await published.send('Page.navigate', { url: publishedUrl })
    await waitFor(
      () =>
        published.evaluate(
          "document.readyState !== 'loading' && Boolean(document.querySelector('#letter'))",
        ),
      'the original published template to load',
    )

    const publishedDesktop = await readPublishedLetter(
      published,
      'scene-controls-published-desktop.png',
    )
    await waitForPaint(published)
    const probe = `<script>
      const rect = element => {
        const { x, y, width, height, left, top, right, bottom } = element.getBoundingClientRect();
        return { x, y, width, height, left, top, right, bottom };
      };
      const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      const waitForCondition = async predicate => {
        const started = performance.now();
        while (!predicate()) {
          if (performance.now() - started > 20000) throw new Error('Timed out measuring the template controls.');
          await new Promise(resolve => setTimeout(resolve, 50));
        }
      };
      const templateLetter = document.querySelector('#letter');
      const reportTemplateState = () => parent.postMessage({
        type: 'fixture:template-state',
        state: document.body.dataset.state,
        letterHidden: templateLetter.hidden,
        letterInert: templateLetter.inert,
      }, '*');
      new MutationObserver(reportTemplateState).observe(document.body, {
        attributes: true,
        attributeFilter: ['data-state'],
      });
      new MutationObserver(reportTemplateState).observe(templateLetter, {
        attributes: true,
        attributeFilter: ['hidden', 'inert'],
      });
      addEventListener('message', event => {
        if (event.data?.type !== 'fixture:focus') return;
        const element = document.getElementById(event.data.id);
        element?.focus({ preventScroll: true });
        parent.postMessage({ type: 'fixture:focused', id: event.data.id }, '*');
      });
      reportTemplateState();
      const reportTemplateMetrics = async () => {
        const letter = templateLetter;
        let controls = null;
        if (document.querySelector('#cover') && document.querySelector('#mail')) {
          await waitForCondition(() => !document.querySelector('#cover').hidden);
          document.querySelector('#soundBtn').hidden = true;
          document.querySelector('#cover').click();
          await waitForCondition(() => !document.querySelector('#controls').hidden && !document.querySelector('#mail').hidden);
          await new Promise(resolve => requestAnimationFrame(resolve));
          const group = rect(document.querySelector('#controls'));
          const scene = rect(document.querySelector('#world'));
          const mail = document.querySelector('#mail');
          const target = rect(mail);
          const mailHit = document.elementFromPoint(
            target.left + target.width / 2,
            target.top + target.height / 2,
          );
          const buttons = [...document.querySelectorAll('#controls button')].map(button => ({
            label: button.innerText.trim(),
            rect: rect(button),
            touchHeight: rect(button).height,
            focusable: button.tabIndex >= 0,
          }));
            controls = {
            group,
            target,
            scene,
            safeGap: group.top - scene.bottom,
            mailHit: {
              id: mailHit?.id || '',
              insideMail: mailHit === mail || mail.contains(mailHit),
            },
            overlaps: {
              groupTarget: overlaps(group, target),
              groupScene: overlaps(group, scene),
              buttonsTarget: buttons.map(button => overlaps(button.rect, target)),
              buttonsEachOther: buttons.length > 1 && overlaps(buttons[0].rect, buttons[1].rect),
            },
            buttons,
          };
        }
        const wasHidden = letter.hidden;
        const visibility = letter.style.visibility;
        letter.hidden = false;
        letter.style.visibility = 'hidden';
        const letterRect = rect(letter);
        letter.style.visibility = visibility;
        letter.hidden = wasHidden;
        parent.postMessage({
          type: 'fixture:template-metrics',
          viewport: { width: innerWidth, height: innerHeight },
          letter: { x: letterRect.x, y: letterRect.y, width: letterRect.width, height: letterRect.height },
          controls,
        }, '*');
      };
      addEventListener('DOMContentLoaded', () => reportTemplateMetrics().catch(error => {
        parent.postMessage({ type: 'fixture:template-error', message: error.message }, '*');
      }), { once: true });
    </script>`
    const editorSource = usingStoredTemplate
      ? sourceHtml.replace(/<head>/i, `<head><base href="${templateOrigin}/">`)
      : sourceHtml
    const editorHtml = editorSource.replace(/<\/body>/i, `${probe}</body>`)
    assert.notEqual(editorHtml, sourceHtml, 'the original template has a body closing tag')
    const editorDesktop = await loadTemplateInEditor(
      editor,
      editorHtml,
      'the desktop editor iframe template and control measurements',
    )
    await saveScreenshot(editor, 'scene-controls-editor-desktop.png')
    await openEditorMailByKeyboard(editor)
    await exerciseEditorKeyboard(editor)
    await loadTemplateInEditor(
      editor,
      editorHtml,
      'the desktop editor iframe reset for pointer-click verification',
    )
    await clickEditorMail(editor)
    const desktopPresentation = await previewPresentationMetrics(editor)
    context.diagnostic(
      usingStoredTemplate
        ? 'Measured the stored original template.'
        : 'Measured the isolated CSS fixture.',
    )
    await saveScreenshot(published, 'letter-published-desktop.png')
    await saveScreenshot(editor, 'letter-editor-desktop.png')
    context.diagnostic(
      `Desktop original: ${JSON.stringify(publishedDesktop)}; editor iframe: ${JSON.stringify(editorDesktop)}`,
    )
    context.diagnostic(`Desktop fitted presentation: ${JSON.stringify(desktopPresentation)}`)
    assert.ok(
      Math.abs(editorDesktop.letter.width - publishedDesktop.letter.width) < 1 &&
        Math.abs(editorDesktop.letter.height - publishedDesktop.letter.height) < 1,
      `Desktop letter dimensions differ: original=${JSON.stringify(publishedDesktop)}, editor=${JSON.stringify(editorDesktop)}`,
    )
    assertPreviewFits(desktopPresentation, 'desktop')
    assertControlsSafe(publishedDesktop.controls, 'published desktop')
    assertControlsSafe(editorDesktop.controls, 'editor desktop')
    if (publishedDesktop.controls && editorDesktop.controls) {
      context.diagnostic(
        `Desktop controls overlap: published=${JSON.stringify(publishedDesktop.controls.overlaps)}; editor=${JSON.stringify(editorDesktop.controls.overlaps)}`,
      )
    }

    const tabletPublished = await openChromiumPage(context)
    if (!tabletPublished) return
    await editor.evaluate(`(() => {
      document.querySelectorAll('.editor-preview-toolbar .p-togglebutton')[1]?.click();
    })()`)
    await waitFor(
      () =>
        editor.evaluate(
          "Math.abs(document.querySelector('.editor-viewport').offsetWidth - 768) < 1",
        ),
      'the tablet preview width',
    )
    await tabletPublished.send('Page.enable')
    await tabletPublished.send('Emulation.setDeviceMetricsOverride', {
      width: 768,
      height: 850,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await tabletPublished.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await tabletPublished.send('Page.navigate', { url: publishedUrl })
    await waitFor(
      () =>
        tabletPublished.evaluate(
          "document.readyState !== 'loading' && Boolean(document.querySelector('#letter'))",
        ),
      'the original published template to load at tablet size',
    )
    const publishedTablet = await readPublishedLetter(
      tabletPublished,
      'scene-controls-published-tablet.png',
    )
    const editorTablet = await loadTemplateInEditor(
      editor,
      editorHtml,
      'the tablet editor iframe template and control measurements',
    )
    await saveScreenshot(editor, 'scene-controls-editor-tablet.png')
    await openEditorMailByKeyboard(editor)
    await exerciseEditorKeyboard(editor)
    await loadTemplateInEditor(
      editor,
      editorHtml,
      'the tablet editor iframe reset for pointer-click verification',
    )
    await clickEditorMail(editor)
    const tabletPresentation = await previewPresentationMetrics(editor)
    await saveScreenshot(tabletPublished, 'letter-published-tablet.png')
    await saveScreenshot(editor, 'letter-editor-tablet.png')
    context.diagnostic(
      `Tablet original: ${JSON.stringify(publishedTablet)}; editor iframe: ${JSON.stringify(editorTablet)}; fitted presentation: ${JSON.stringify(tabletPresentation)}`,
    )
    assert.ok(
      Math.abs(editorTablet.letter.width - publishedTablet.letter.width) < 1 &&
        Math.abs(editorTablet.letter.height - publishedTablet.letter.height) < 1,
      `Tablet letter dimensions differ: original=${JSON.stringify(publishedTablet)}, editor=${JSON.stringify(editorTablet)}`,
    )
    assertPreviewFits(tabletPresentation, 'tablet')
    assertControlsSafe(publishedTablet.controls, 'published tablet')
    assertControlsSafe(editorTablet.controls, 'editor tablet')

    const mobileMetrics = { width: 390, height: 844, deviceScaleFactor: 1, mobile: false }
    const mobilePublished = await openChromiumPage(context)
    if (!mobilePublished) return

    await mobilePublished.send('Page.enable')
    await mobilePublished.send('Emulation.setDeviceMetricsOverride', mobileMetrics)
    await mobilePublished.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await mobilePublished.send('Page.navigate', { url: publishedUrl })
    await waitFor(
      () =>
        mobilePublished.evaluate(
          "document.readyState !== 'loading' && Boolean(document.querySelector('#letter'))",
        ),
      'the original published template to load at mobile size',
    )
    await editor.send('Emulation.setDeviceMetricsOverride', mobileMetrics)
    await editor.evaluate(`(() => {
      document.querySelectorAll('.editor-preview-toolbar .p-togglebutton')[2]?.click();
    })()`)
    await waitForBrowserState(
      () => editor.evaluate("Boolean(document.querySelector('.project-editor iframe'))"),
      'the mobile editor preview iframe',
    )
    const publishedMobile = await readPublishedLetter(
      mobilePublished,
      'scene-controls-published-mobile.png',
    )
    await waitForPaint(mobilePublished)
    const editorMobile = await loadTemplateInEditor(
      editor,
      editorHtml,
      'the mobile editor iframe template and control measurements',
    )
    await saveScreenshot(editor, 'scene-controls-editor-mobile.png')
    await openEditorMailByKeyboard(editor)
    await exerciseEditorKeyboard(editor)
    await loadTemplateInEditor(
      editor,
      editorHtml,
      'the mobile editor iframe reset for pointer-click verification',
    )
    await clickEditorMail(editor)
    const mobilePresentation = await previewPresentationMetrics(editor)
    await saveScreenshot(mobilePublished, 'letter-published-mobile.png')
    context.diagnostic(
      `Mobile original: ${JSON.stringify(publishedMobile)}; editor iframe: ${JSON.stringify(editorMobile)}`,
    )
    context.diagnostic(`Mobile fitted presentation: ${JSON.stringify(mobilePresentation)}`)
    assertControlsSafe(publishedMobile.controls, 'published mobile')
    assertControlsSafe(editorMobile.controls, 'editor mobile')
    assert.ok(
      Math.abs(editorMobile.letter.height - publishedMobile.letter.height) < 1,
      `Mobile letter dimensions differ: original=${JSON.stringify(publishedMobile)}, editor=${JSON.stringify(editorMobile)}`,
    )
    assert.equal(
      editorMobile.viewport.height,
      publishedMobile.viewport.height,
      'the mobile preview uses the same effective viewport height as the published template',
    )
    assert.ok(
      Math.abs(
        editorMobile.letter.width / editorMobile.viewport.width -
          publishedMobile.letter.width / publishedMobile.viewport.width,
      ) < 0.01,
      `Mobile letter proportions differ: original=${JSON.stringify(publishedMobile)}, editor=${JSON.stringify(editorMobile)}`,
    )
    assertPreviewFits(mobilePresentation, 'mobile')
  },
)
