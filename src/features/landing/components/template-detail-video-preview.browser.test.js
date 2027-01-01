import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const previewFile = fileURLToPath(
  new URL('../../../../tests/fixtures/catalog-preview.mp4', import.meta.url),
)
const previewTemplate = {
  id: 71,
  slug: 'christmas-pop-up-theater',
  name: 'Teatro Navideño Pop-Up',
  description: 'Un regalo **digital** para sorprender a alguien especial.',
  is_premium: true,
  catalog_access: 'none',
  category: { name: 'Regalo digital' },
  tags: [],
  cover: { url: '/gift-detail/gift-box.webp' },
  thumbnail: { status: 'absent', url: null },
  prices: [
    {
      id: 701,
      currency: 'PEN',
      amount_minor: 1000,
      rights: { customize: true, publish: true },
      benefits: [],
      duration_packages: [{ id: 901, key: 'duration-30-days' }],
    },
  ],
  capabilities: { product_details: true, anonymous_guest_create: false },
}
const previewOffer = {
  template_price_id: 701,
  currency: 'PEN',
  base_amount_minor: 1000,
  amount_minor: 1000,
  selected_addon_product_ids: [901],
  selected_addon_snapshot: [
    {
      assignment_type: 'optional',
      optional_product_id: 901,
      optional_product: { product_type: 'page_package', key: 'duration-30-days', name: '30 días' },
    },
  ],
  duration_packages: [
    { id: 901, key: 'duration-30-days', product_type: 'page_package', name: '30 días' },
  ],
  payment_methods: [{ key: 'card', provider: 'culqi' }],
  offer_version: 'a'.repeat(64),
}

function previewMediaPlugin(mediaRequests) {
  return {
    name: 'gift-detail-video-preview-fixture',
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        const url = new URL(request.url || '/', 'http://127.0.0.1')
        if (!['/media/gift-preview.mp4', '/media/r2-preview.mp4'].includes(url.pathname)) {
          return next()
        }
        mediaRequests.push({
          path: url.pathname,
          range: request.headers.range || null,
          method: request.method,
        })
        if (url.pathname === '/media/gift-preview.mp4') {
          response.writeHead(302, {
            'Cache-Control': 'no-store',
            Location: '/media/r2-preview.mp4?token=fixture',
          })
          response.end()
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 180))
        const content = await readFile(previewFile)
        const range = request.headers.range?.match(/^bytes=(\d+)-(\d*)$/)
        const start = range ? Number(range[1]) : 0
        const requestedEnd = range?.[2] ? Number(range[2]) : content.length - 1
        const end = Math.min(requestedEnd, content.length - 1)
        if (start >= content.length || end < start) {
          response.writeHead(416, { 'Content-Range': `bytes */${content.length}` })
          response.end()
          return
        }
        const body = content.subarray(start, end + 1)
        response.writeHead(range ? 206 : 200, {
          'Accept-Ranges': 'bytes',
          'Cache-Control': 'no-store',
          'Content-Length': body.length,
          'Content-Type': 'video/mp4',
          ...(range ? { 'Content-Range': `bytes ${start}-${end}/${content.length}` } : {}),
        })
        response.end(request.method === 'HEAD' ? undefined : body)
      })
    },
  }
}

test(
  'gift detail video preview covers playback, modal access, themes, responsive layout and fallback in Chromium',
  { timeout: 120_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate, onEvent } = browser
    const browserErrors = []
    const removeConsoleListener = onEvent('Runtime.consoleAPICalled', ({ type, args }) => {
      if (type === 'error') browserErrors.push(args?.map((argument) => argument.value).join(' '))
    })
    onEvent('Runtime.exceptionThrown', ({ exceptionDetails }) => {
      browserErrors.push(
        exceptionDetails?.exception?.description ||
          exceptionDetails?.text ||
          'Uncaught browser exception',
      )
    })
    onEvent('Log.entryAdded', ({ entry }) => {
      if (entry.level === 'error') browserErrors.push(entry.text)
    })
    context.after(removeConsoleListener)
    const mediaRequests = []
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      plugins: [previewMediaPlugin(mediaRequests)],
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = `http://127.0.0.1:${vite.httpServer.address().port}`
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Network.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `(() => {
        try {
          localStorage.setItem('manage-template.locale', 'es');
          localStorage.setItem('manage-template.theme', 'light');
          localStorage.setItem('manage-template.commercial-currency', 'PEN');
        } catch {}
        const template = ${JSON.stringify(previewTemplate)};
        const query = new URLSearchParams(location.search);
        template.preview_video_url = query.has('broken')
          ? '/media/missing-preview.mp4'
          : '/media/gift-preview.mp4' + (query.has('save-data') ? '?save-data' : '');
        window.__templatePreviewFixture = template;
        if (query.has('save-data')) {
          Object.defineProperty(navigator, 'connection', {
            configurable: true,
            value: {
              saveData: true,
              effectiveType: '2g',
              addEventListener() {},
              removeEventListener() {},
            },
          });
        }
        window.__fixtureFetches = [];
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          window.__fixtureFetches.push(path);
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }));
          if (path === '/sanctum/csrf-cookie') return Promise.resolve(new Response(null, { status: 204 }));
          if (path === '/api/v1/public/individual-products') return reply({ data: [{
            id: 901,
            key: 'duration-30-days',
            product_type: 'page_package',
            name: '30 días',
            is_recommended: true,
            commercially_available: true,
            price_state: 'confirmed',
            prices: [],
          }] });
          if (path === '/api/v1/public/templates/christmas-pop-up-theater/experience') return reply({ data: {
            template: { id: 71, slug: template.slug, name: template.name, description: template.description },
            template_features: [],
            plans: [],
          } });
          if (path === '/api/v1/public/templates/christmas-pop-up-theater/purchase-offers') return reply({ data: {
            purchase_offers: [${JSON.stringify(previewOffer)}],
          } });
          return reply({ message: 'Fixture route not found.' }, 404);
        };
      })()`,
    })

    const viewport = async (width, height, mobile = false) =>
      send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: mobile ? 2 : 1,
        mobile,
      })
    const capture = async (filename) => {
      const metrics = await send('Page.getLayoutMetrics')
      const width = await evaluate('document.documentElement.clientWidth')
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: true,
        clip: {
          x: 0,
          y: 0,
          width,
          height: Math.min(metrics.cssContentSize.height, 3600),
          scale: 1,
        },
      })
      const evidenceDirectory =
        process.env.GIFT_DETAIL_VIDEO_EVIDENCE_DIR ||
        join(process.cwd(), 'review-artifacts', 'gift-detail-video-preview')
      await mkdir(evidenceDirectory, { recursive: true })
      await writeFile(join(evidenceDirectory, filename), Buffer.from(data, 'base64'))
    }
    const waitForStableCoverLayout = async (stage) => {
      const layout = await evaluate(`new Promise(resolve => {
        const art = document.querySelector('.experience-art');
        const frame = art.querySelector('.public-template-artwork--detail');
        const video = art.querySelector('.public-template-artwork-detail-video');
        let previous = null;
        let stableFrames = 0;
        let frameCount = 0;
        const measure = () => {
          const box = art.getBoundingClientRect();
          const frameBox = frame.getBoundingClientRect();
          return {
            width: box.width,
            height: box.height,
            frameWidth: frameBox.width,
            frameHeight: frameBox.height,
            frameAspectRatio: frameBox.width / frameBox.height,
            videoAspectRatio: video.videoWidth / video.videoHeight,
            videoBackground: getComputedStyle(video).backgroundColor,
            videoPoster: video.getAttribute('poster'),
            heroWidth: document.querySelector('.experience-hero').getBoundingClientRect().width,
            clientWidth: document.documentElement.clientWidth,
            videoFrameVisible: document
              .querySelector('.public-template-artwork-detail-video')
              ?.classList.contains('is-visible') ?? false,
          };
        };
        const sample = () => requestAnimationFrame(() => {
          const current = measure();
          const isStable = previous &&
            Math.abs(previous.width - current.width) <= 0.1 &&
            Math.abs(previous.height - current.height) <= 0.1 &&
            Math.abs(previous.frameWidth - current.frameWidth) <= 0.1 &&
            Math.abs(previous.frameHeight - current.frameHeight) <= 0.1 &&
            Math.abs(previous.heroWidth - current.heroWidth) <= 0.1 &&
            previous.clientWidth === current.clientWidth;
          stableFrames = isStable ? stableFrames + 1 : 0;
          previous = current;
          frameCount += 1;
          if (stableFrames >= 2 || frameCount >= 45) {
            resolve({ ...current, stable: stableFrames >= 2, frameCount });
            return;
          }
          sample();
        });
        sample();
      })`)
      assert.equal(layout.stable, true, `${stage}: ${JSON.stringify(layout)}`)
      assert.ok(
        Math.abs(layout.frameAspectRatio - 16 / 9) < 0.01,
        `${stage}: detail artwork frame should remain 16:9: ${JSON.stringify(layout)}`,
      )
      assert.equal(layout.videoBackground, 'rgb(0, 0, 0)', `${stage}: letterbox bars are black`)
      assert.equal(
        layout.videoPoster,
        null,
        `${stage}: video does not display the cover as a poster`,
      )
      return layout
    }
    const captureViewport = async (filename) => {
      const { data } = await send('Page.captureScreenshot', { format: 'png' })
      const evidenceDirectory =
        process.env.GIFT_DETAIL_VIDEO_EVIDENCE_DIR ||
        join(process.cwd(), 'review-artifacts', 'gift-detail-video-preview')
      await mkdir(evidenceDirectory, { recursive: true })
      await writeFile(join(evidenceDirectory, filename), Buffer.from(data, 'base64'))
    }
    const clickSelector = async (selector, { touch = false } = {}) => {
      let previous
      let stableSamples = 0
      const point = await waitFor(async () => {
        const current = await evaluate(`(() => {
          const element = document.querySelector(${JSON.stringify(selector)});
          if (!element) return null;
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2;
          const y = box.top + box.height / 2;
          return { x, y, hittable: box.width > 0 && box.height > 0 && element.contains(document.elementFromPoint(x, y)) };
        })()`)
        const stable =
          current?.hittable &&
          previous &&
          Math.abs(current.x - previous.x) < 0.1 &&
          Math.abs(current.y - previous.y) < 0.1
        stableSamples = stable ? stableSamples + 1 : 0
        previous = current
        return stableSamples >= 2 ? { x: current.x, y: current.y } : false
      }, `stable clickable element: ${selector}`)
      if (touch) {
        await send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ ...point, radiusX: 8, radiusY: 8, force: 1, id: 1 }],
        })
        await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      } else {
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
      }
    }
    const pressKey = async (key, code, keyCode) => {
      await send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      })
      await send('Input.dispatchKeyEvent', {
        type: 'keyUp',
        key,
        code,
        windowsVirtualKeyCode: keyCode,
        nativeVirtualKeyCode: keyCode,
      })
    }

    await viewport(1440, 1000)
    await send('Page.navigate', { url: origin + '/tests/fixtures/template-detail-preview.html' })
    try {
      await waitFor(
        () =>
          evaluate(
            "window.__templateDetailPreviewReady && Boolean(document.querySelector('.experience-art .public-template-artwork--detail'))",
          ),
        'gift detail page fixture',
      )
    } catch (failure) {
      const pageState = await evaluate(`JSON.stringify({
        url: location.href,
        title: document.title,
        ready: window.__templateDetailPreviewReady || false,
        body: document.body?.innerText?.slice(0, 500),
      })`)
      throw new Error(
        `${failure.message}; page=${pageState}; errors=${browserErrors.join(' | ')}`,
        { cause: failure },
      )
    }
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#experience-title')?.textContent.trim() === 'Teatro Navideño Pop-Up'",
        ),
      'resolved template title before layout measurement',
    )
    await evaluate('document.fonts.ready.then(() => true)')
    await waitFor(
      () =>
        evaluate(`(() => {
          const title = document.querySelector('#experience-title');
          const divider = document.querySelector('.experience-title-divider');
          const range = document.createRange();
          range.selectNodeContents(title);
          const lineWidth = Math.ceil(Math.max(0, ...Array.from(range.getClientRects(), rect => rect.width)));
          const expectedWidth = Math.min(title.clientWidth, Math.max(140, lineWidth));
          return Math.abs(divider.getBoundingClientRect().width - expectedWidth) <= 1;
        })()`),
      'title decoration and responsive layout',
    )
    await evaluate(`Promise.all(Array.from(
      document.querySelectorAll('.experience-art img'),
      image => image.decode?.().catch(() => {}),
    ))`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.public-template-artwork-detail-video')?.readyState >= 1",
        ),
      'video metadata before layout comparison',
    )
    const coverLayoutAtMetadata = await waitForStableCoverLayout('layout at video metadata')
    await waitFor(
      () =>
        evaluate(
          "(() => { const video = document.querySelector('.public-template-artwork-detail-video'); return video && video.readyState >= 2 && !video.paused; })()",
        ),
      'visible muted inline preview playback',
    )
    await waitFor(
      () =>
        evaluate(
          "getComputedStyle(document.querySelector('.public-template-artwork-detail-video')).opacity === '1'",
        ),
      'soft transition to the first video frame',
    )
    const coverLayoutAfterFrame = await waitForStableCoverLayout('layout after first frame')
    assert.equal(
      coverLayoutAtMetadata.clientWidth,
      coverLayoutAfterFrame.clientWidth,
      JSON.stringify({ coverLayoutAtMetadata, coverLayoutAfterFrame }),
    )
    if (!coverLayoutAtMetadata.videoFrameVisible) {
      assert.ok(
        Math.abs(coverLayoutAtMetadata.width - coverLayoutAfterFrame.width) <= 0.5,
        JSON.stringify({ coverLayoutAtMetadata, coverLayoutAfterFrame }),
      )
      assert.ok(
        Math.abs(coverLayoutAtMetadata.height - coverLayoutAfterFrame.height) <= 0.5,
        JSON.stringify({ coverLayoutAtMetadata, coverLayoutAfterFrame }),
      )
    }
    const initialVideoState = await evaluate(`(() => {
      const video = document.querySelector('.public-template-artwork-detail-video');
      const artwork = document.querySelector('.public-template-artwork--detail');
      const box = artwork.getBoundingClientRect();
      const button = document.querySelector('.public-template-artwork-detail-toggle');
      const icon = button.querySelector('i').getBoundingClientRect();
      const buttonBox = button.getBoundingClientRect();
      const title = document.querySelector('#experience-title');
      const titleStyle = getComputedStyle(title);
      const divider = document.querySelector('.experience-title-divider');
      return {
        title: title.textContent.trim(),
        accessibleTitle: title.getAttribute('aria-label'),
        titleFontSize: Number.parseFloat(titleStyle.fontSize),
        rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        viewportWidth: innerWidth,
        titleLines: Math.round(
          title.getBoundingClientRect().height / Number.parseFloat(titleStyle.lineHeight),
        ),
        titleFits: title.scrollWidth <= title.clientWidth + 1,
        titleDivider: Boolean(divider),
        titleDividerBelow: divider.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1,
        muted: video.muted,
        loop: video.loop,
        playsInline: video.playsInline,
        preload: video.preload,
        controls: video.controls,
        videoVisible: getComputedStyle(video).opacity === '1',
        videoObjectFit: getComputedStyle(video).objectFit,
        videoAspectRatio: video.videoWidth / video.videoHeight,
        videoBackground: getComputedStyle(video).backgroundColor,
        videoPoster: video.getAttribute('poster'),
        aspectRatio: Math.round((box.width / box.height) * 100) / 100,
        playLabel: button.getAttribute('aria-label'),
        playTarget: Math.min(button.getBoundingClientRect().width, button.getBoundingClientRect().height),
        iconCenterOffsetX: icon.left + icon.width / 2 - (buttonBox.left + buttonBox.width / 2),
        iconCenterOffsetY: icon.top + icon.height / 2 - (buttonBox.top + buttonBox.height / 2),
        noHdLabel: !/\\bHD\\b/.test(document.body.innerText),
        priceVisible: Boolean(document.querySelector('.experience-purchase-total')),
        columns: getComputedStyle(document.querySelector('.experience-hero')).gridTemplateColumns,
      };
    })()`)
    assert.equal(initialVideoState.title, 'Teatro Navideño Pop-Up')
    assert.equal(initialVideoState.accessibleTitle, 'Teatro Navideño Pop-Up')
    assert.ok(initialVideoState.titleLines >= 1 && initialVideoState.titleLines <= 3)
    const descriptionState = await evaluate(`(() => {
      const description = document.querySelector('.experience-lede')
      return {
        text: description.textContent.trim(),
        bold: description.querySelector('strong')?.textContent || null,
        rawAsterisks: description.textContent.includes('**'),
      }
    })()`)
    assert.deepEqual(descriptionState, {
      text: 'Un regalo digital para sorprender a alguien especial.',
      bold: 'digital',
      rawAsterisks: false,
    })
    assert.equal(initialVideoState.titleFits, true)
    assert.equal(initialVideoState.titleDivider, true)
    assert.equal(initialVideoState.titleDividerBelow, true)
    assert.equal(initialVideoState.videoObjectFit, 'contain')
    assert.equal(initialVideoState.videoBackground, 'rgb(0, 0, 0)')
    assert.equal(initialVideoState.videoPoster, null)
    assert.ok(Math.abs(initialVideoState.aspectRatio - 16 / 9) < 0.01)
    const expectedTheaterTitleSize = Math.min(
      1.9125 * initialVideoState.rootFontSize,
      Math.max(
        1.33875 * initialVideoState.rootFontSize,
        initialVideoState.viewportWidth * 0.020655,
      ),
    )
    assert.ok(Math.abs(initialVideoState.titleFontSize - expectedTheaterTitleSize) < 0.1)
    assert.equal(initialVideoState.muted, true)
    assert.equal(initialVideoState.loop, true)
    assert.equal(initialVideoState.playsInline, true)
    assert.equal(initialVideoState.preload, 'auto')
    assert.equal(initialVideoState.controls, false)
    assert.equal(initialVideoState.videoVisible, true)
    assert.equal(initialVideoState.videoObjectFit, 'contain')
    assert.ok(Math.abs(initialVideoState.videoAspectRatio - 4 / 3) < 0.01)
    assert.ok(initialVideoState.playTarget >= 44)
    assert.ok(
      Math.abs(initialVideoState.iconCenterOffsetX) <= 0.5,
      JSON.stringify(initialVideoState),
    )
    assert.ok(
      Math.abs(initialVideoState.iconCenterOffsetY) <= 0.5,
      JSON.stringify(initialVideoState),
    )
    assert.equal(initialVideoState.noHdLabel, true)
    assert.equal(initialVideoState.priceVisible, true)
    assert.equal(initialVideoState.columns.split(' ').length, 3)
    assert.match(initialVideoState.playLabel, /Pausar video/)
    assert.ok(mediaRequests.some(({ method }) => method === 'GET'))
    assert.ok(
      await evaluate(
        "document.querySelector('.public-template-artwork-detail-enlarge').innerText.includes('Ampliar video')",
      ),
    )

    await evaluate("document.querySelector('#experience-title').blur()")
    await clickSelector('#experience-title')
    const pointerTitleFocus = await evaluate(`(() => {
      const title = document.querySelector('#experience-title');
      const style = getComputedStyle(title);
      return {
        visible: title.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    })()`)
    assert.equal(pointerTitleFocus.visible, false)
    assert.equal(pointerTitleFocus.outlineStyle, 'none')
    await capture('gift-detail-desktop-light.png')
    await pressKey('Tab', 'Tab', 9)
    await evaluate("document.querySelector('#experience-title').focus({ preventScroll: true })")
    const keyboardTitleFocus = await evaluate(`(() => {
      const title = document.querySelector('#experience-title');
      const style = getComputedStyle(title);
      return {
        visible: title.matches(':focus-visible'),
        outlineStyle: style.outlineStyle,
        outlineWidth: style.outlineWidth,
      };
    })()`)
    assert.equal(keyboardTitleFocus.visible, true)
    assert.equal(keyboardTitleFocus.outlineStyle, 'solid')
    assert.equal(keyboardTitleFocus.outlineWidth, '2px')
    await capture('gift-detail-keyboard-focus.png')
    await evaluate("document.querySelector('#experience-title').blur()")
    const validateTitleVariants = async (device) => {
      const originalTitle = await evaluate(`(() => {
        const title = document.querySelector('#experience-title');
        const copy = title.closest('.experience-copy');
        return {
          text: title.textContent.trim(),
          ariaLabel: title.getAttribute('aria-label'),
          theaterClass: copy.classList.contains('experience-copy--christmas-theater'),
        };
      })()`)
      const variants = [
        { key: 'short', text: 'Sol' },
        {
          key: 'long',
          text: 'Un regalo navideño muy especial para compartir con quienes más quieres',
        },
      ]
      const dividerWidths = {}

      for (const variant of variants) {
        await evaluate(`(() => {
          const title = document.querySelector('#experience-title');
          title.textContent = ${JSON.stringify(variant.text)};
          title.setAttribute('aria-label', title.textContent.trim());
          title.closest('.experience-copy').classList.remove('experience-copy--christmas-theater');
        })()`)
        await waitFor(
          () =>
            evaluate(`(() => {
              const title = document.querySelector('#experience-title');
              const divider = document.querySelector('.experience-title-divider');
              const range = document.createRange();
              range.selectNodeContents(title);
              const titleWidth = Math.ceil(Math.max(0, ...Array.from(range.getClientRects(), (rect) => rect.width)));
              const expectedWidth = Math.min(title.clientWidth, Math.max(140, titleWidth));
              return Math.abs(divider.getBoundingClientRect().width - expectedWidth) <= 1;
            })()`),
          `${variant.key} title decoration at ${device}`,
        )
        const layout = await evaluate(`(() => {
          const title = document.querySelector('#experience-title');
          const copy = title.closest('.experience-copy');
          const group = title.closest('.experience-title-group');
          const divider = group.querySelector('.experience-title-divider');
          const titleStyle = getComputedStyle(title);
          const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
          const range = document.createRange();
          range.selectNodeContents(title);
          const textLineWidth = Math.ceil(Math.max(0, ...Array.from(range.getClientRects(), (rect) => rect.width)));
          const expectedDividerWidth = Math.min(title.clientWidth, Math.max(140, textLineWidth));
          const titleBox = title.getBoundingClientRect();
          const groupBox = group.getBoundingClientRect();
          const dividerBox = divider.getBoundingClientRect();
          return {
            text: title.textContent.trim(),
            accessibleTitle: title.getAttribute('aria-label'),
            titleLines: Math.round(titleBox.height / Number.parseFloat(titleStyle.lineHeight)),
            titleFits: title.scrollWidth <= title.clientWidth + 1,
            groupFits: group.scrollWidth <= group.clientWidth + 1,
            pageFits: document.documentElement.scrollWidth <= innerWidth,
            dividerBelow: dividerBox.top >= titleBox.bottom - 1,
            dividerCentered: Math.abs(
              dividerBox.left + dividerBox.width / 2 - (groupBox.left + groupBox.width / 2)
            ) <= 1,
            dividerMatchesTitleWidth: Math.abs(dividerBox.width - expectedDividerWidth) <= 1,
            dividerWidth: dividerBox.width,
            textLineWidth,
            titleWidth: title.clientWidth,
            viewportWidth: innerWidth,
            titleFontSize: Number.parseFloat(titleStyle.fontSize),
            expectedTitleFontSize: Math.min(
              2.18025 * rootFontSize,
              Math.max(1.4535 * rootFontSize, innerWidth * 0.02295),
            ),
          };
        })()`)
        assert.equal(layout.text, variant.text)
        assert.equal(layout.accessibleTitle, variant.text)
        assert.ok(layout.titleLines >= 1)
        if (variant.key === 'long') {
          assert.ok(layout.titleLines > 1, JSON.stringify({ device, variant, layout }))
        }
        assert.equal(layout.titleFits, true, JSON.stringify({ device, variant, layout }))
        assert.equal(layout.groupFits, true, JSON.stringify({ device, variant, layout }))
        assert.equal(layout.pageFits, true, JSON.stringify({ device, variant, layout }))
        assert.equal(layout.dividerBelow, true, JSON.stringify({ device, variant, layout }))
        assert.equal(layout.dividerCentered, true, JSON.stringify({ device, variant, layout }))
        assert.equal(
          layout.dividerMatchesTitleWidth,
          true,
          JSON.stringify({ device, variant, layout }),
        )
        assert.ok(
          layout.dividerWidth >= Math.min(130, layout.titleWidth) - 1,
          JSON.stringify({ device, variant, layout }),
        )
        assert.ok(Math.abs(layout.titleFontSize - layout.expectedTitleFontSize) < 0.1)
        dividerWidths[variant.key] = layout.dividerWidth
        await capture(`gift-detail-title-${variant.key}-${device}.png`)
      }

      assert.ok(dividerWidths.long > dividerWidths.short + 20, JSON.stringify(dividerWidths))
      await evaluate(`(() => {
        const title = document.querySelector('#experience-title');
        const copy = title.closest('.experience-copy');
        title.textContent = ${JSON.stringify(originalTitle.text)};
        if (${JSON.stringify(originalTitle.ariaLabel)} === null) title.removeAttribute('aria-label');
        else title.setAttribute('aria-label', ${JSON.stringify(originalTitle.ariaLabel)});
        copy.classList.toggle('experience-copy--christmas-theater', ${originalTitle.theaterClass});
      })()`)
      await waitFor(
        () =>
          evaluate(`(() => {
            const title = document.querySelector('#experience-title');
            const divider = document.querySelector('.experience-title-divider');
            const range = document.createRange();
            range.selectNodeContents(title);
            const titleWidth = Math.ceil(Math.max(0, ...Array.from(range.getClientRects(), (rect) => rect.width)));
            const expectedWidth = Math.min(title.clientWidth, Math.max(140, titleWidth));
            return Math.abs(divider.getBoundingClientRect().width - expectedWidth) <= 1;
          })()`),
        `restored title decoration at ${device}`,
      )
    }
    await validateTitleVariants('desktop')
    const enlargeHoverPoint = await evaluate(`(() => {
      const box = document.querySelector('.public-template-artwork-detail-enlarge').getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top + box.height / 2 };
    })()`)
    const enlargeNormalStyle = await evaluate(`(() => {
      const button = document.querySelector('.public-template-artwork-detail-enlarge');
      const style = getComputedStyle(button);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
        boxShadow: style.boxShadow,
      };
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...enlargeHoverPoint })
    await new Promise((resolve) => setTimeout(resolve, 220))
    const enlargeLightHoverStyle = await evaluate(`(() => {
      const button = document.querySelector('.public-template-artwork-detail-enlarge');
      const style = getComputedStyle(button);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
        boxShadow: style.boxShadow,
      };
    })()`)
    assert.equal(enlargeLightHoverStyle.background, enlargeNormalStyle.background)
    assert.equal(enlargeLightHoverStyle.color, enlargeNormalStyle.color)
    assert.notEqual(enlargeLightHoverStyle.border, enlargeNormalStyle.border)
    assert.notEqual(enlargeLightHoverStyle.boxShadow, enlargeNormalStyle.boxShadow)
    await capture('gift-detail-desktop-light-enlarge-hover.png')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 })
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 260))
    const darkEnlargeButton = await evaluate(`(() => {
      const button = document.querySelector('.public-template-artwork-detail-enlarge');
      const styles = getComputedStyle(button);
      return {
        background: styles.backgroundColor,
        color: styles.color,
        border: styles.borderTopColor,
        surface: getComputedStyle(document.documentElement).getPropertyValue('--public-surface').trim(),
      };
    })()`)
    assert.equal(darkEnlargeButton.background, 'rgb(38, 29, 46)')
    await capture('gift-detail-desktop-dark.png')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...enlargeHoverPoint })
    await new Promise((resolve) => setTimeout(resolve, 220))
    const enlargeDarkHoverStyle = await evaluate(`(() => {
      const button = document.querySelector('.public-template-artwork-detail-enlarge');
      const style = getComputedStyle(button);
      return {
        background: style.backgroundColor,
        color: style.color,
        border: style.borderTopColor,
        boxShadow: style.boxShadow,
      };
    })()`)
    assert.equal(enlargeDarkHoverStyle.background, darkEnlargeButton.background)
    assert.equal(enlargeDarkHoverStyle.color, darkEnlargeButton.color)
    assert.notEqual(enlargeDarkHoverStyle.border, darkEnlargeButton.border)
    assert.notEqual(enlargeDarkHoverStyle.boxShadow, 'none')
    await capture('gift-detail-desktop-dark-enlarge-hover.png')
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 4, y: 4 })
    await viewport(390, 844, true)
    await evaluate("document.documentElement.dataset.theme = 'light'; scrollTo(0, 0)")
    await new Promise((resolve) => setTimeout(resolve, 260))
    assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    const mobileArtworkAspectRatios = await evaluate(`(() => {
      const video = document.querySelector('.public-template-artwork-detail-video');
      const box = document.querySelector('.public-template-artwork--detail').getBoundingClientRect();
      return {
        frame: box.width / box.height,
        frameWidth: box.width,
        frameHeight: box.height,
        video: video.videoWidth / video.videoHeight,
      };
    })()`)
    assert.ok(Math.abs(mobileArtworkAspectRatios.frame - 16 / 9) < 0.01)
    const mobileTitleFontSize = await evaluate(
      "Number.parseFloat(getComputedStyle(document.querySelector('#experience-title')).fontSize)",
    )
    const mobileTitleLines = await evaluate(`(() => {
      const title = document.querySelector('#experience-title');
      const divider = document.querySelector('.experience-title-divider');
      const lineHeight = Number.parseFloat(getComputedStyle(title).lineHeight);
      return {
        count: Math.round(title.getBoundingClientRect().height / lineHeight),
        fits: title.scrollWidth <= title.clientWidth + 1,
        accessibleTitle: title.getAttribute('aria-label'),
        rootFontSize: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
        viewportWidth: innerWidth,
        dividerBelow: divider.getBoundingClientRect().top >= title.getBoundingClientRect().bottom - 1,
      };
    })()`)
    const expectedMobileTitleSize = Math.min(
      1.9125 * mobileTitleLines.rootFontSize,
      Math.max(1.33875 * mobileTitleLines.rootFontSize, mobileTitleLines.viewportWidth * 0.020655),
    )
    assert.ok(Math.abs(mobileTitleFontSize - expectedMobileTitleSize) < 0.1)
    assert.ok(mobileTitleLines.count >= 1 && mobileTitleLines.count <= 3)
    assert.equal(mobileTitleLines.fits, true)
    assert.equal(mobileTitleLines.accessibleTitle, 'Teatro Navideño Pop-Up')
    assert.equal(mobileTitleLines.dividerBelow, true)
    await validateTitleVariants('mobile')
    const mobileToggleInsets = await evaluate(`(() => {
      const artwork = document.querySelector('.public-template-artwork--detail').getBoundingClientRect();
      const button = document.querySelector('.public-template-artwork-detail-toggle').getBoundingClientRect();
      return { left: button.left - artwork.left, bottom: artwork.bottom - button.bottom };
    })()`)
    assert.ok(Math.abs(mobileToggleInsets.left - 12) < 0.5)
    assert.ok(Math.abs(mobileToggleInsets.bottom - 12) < 0.5)
    await capture('gift-detail-mobile-light.png')
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 260))
    await capture('gift-detail-mobile-dark.png')
    await evaluate("document.documentElement.dataset.theme = 'light'")
    await new Promise((resolve) => setTimeout(resolve, 260))
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    await evaluate("document.querySelector('.public-template-artwork-detail-video').play()")
    await waitFor(
      () => evaluate("!document.querySelector('.public-template-artwork-detail-video').paused"),
      'playing inline preview before mobile tap',
    )
    await clickSelector('.public-template-artwork-detail-toggle', { touch: true })
    await waitFor(
      () => evaluate("document.querySelector('.public-template-artwork-detail-video').paused"),
      'mobile tap pausing inline preview',
    )
    const pausedFrameSize = await evaluate(`(() => {
      const box = document.querySelector('.public-template-artwork--detail').getBoundingClientRect();
      return { width: box.width, height: box.height, ratio: box.width / box.height };
    })()`)
    assert.ok(Math.abs(pausedFrameSize.ratio - 16 / 9) < 0.01)
    assert.ok(Math.abs(pausedFrameSize.width - mobileArtworkAspectRatios.frameWidth) < 0.5)
    assert.ok(Math.abs(pausedFrameSize.height - mobileArtworkAspectRatios.frameHeight) < 0.5)
    const mobilePlayIconCenter = await evaluate(`(() => {
      const button = document.querySelector('.public-template-artwork-detail-toggle').getBoundingClientRect();
      const icon = document.querySelector('.public-template-artwork-detail-toggle i').getBoundingClientRect();
      return {
        state: document.querySelector('.public-template-artwork-detail-toggle').getAttribute('aria-label'),
        x: icon.left + icon.width / 2 - (button.left + button.width / 2),
        y: icon.top + icon.height / 2 - (button.top + button.height / 2),
      };
    })()`)
    assert.match(mobilePlayIconCenter.state, /Reproducir video/)
    assert.ok(Math.abs(mobilePlayIconCenter.x) <= 0.5, JSON.stringify(mobilePlayIconCenter))
    assert.ok(Math.abs(mobilePlayIconCenter.y) <= 0.5, JSON.stringify(mobilePlayIconCenter))
    await capture('gift-detail-mobile-light-play.png')
    await clickSelector('.public-template-artwork-detail-toggle', { touch: true })
    await waitFor(
      () => evaluate("!document.querySelector('.public-template-artwork-detail-video').paused"),
      'mobile tap resuming inline preview',
    )
    await send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await viewport(1440, 1000)
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await new Promise((resolve) => setTimeout(resolve, 260))

    // The synthetic fixture is very short; slow it so the unmuted modal remains observable.
    await evaluate(
      "document.querySelector('.public-template-artwork-detail-video').playbackRate = 0.1",
    )
    const inlineBeforeModal = await evaluate(`(() => {
      const video = document.querySelector('.public-template-artwork-detail-video');
      const target = Math.max(0.05, Math.min(video.duration * 0.35, 0.6));
      video.currentTime = target;
      return target;
    })()`)
    await waitFor(
      () =>
        evaluate(
          `Math.abs(document.querySelector('.public-template-artwork-detail-video').currentTime - ${inlineBeforeModal}) < 0.35`,
        ),
      'inline seek position before opening preview',
    )
    const mainWidthBeforeModal = await evaluate(
      "document.querySelector('.public-container').getBoundingClientRect().width",
    )
    const mediaRequestsBeforeModal = mediaRequests.filter(({ method }) => method === 'GET').length
    await clickSelector('.public-template-artwork-detail-enlarge')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-dialog[role=dialog] video[controls]'))"),
      'video enlargement dialog',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.p-dialog[role=dialog]')?.contains(document.activeElement)",
        ),
      'moving focus into the video dialog',
    )
    const modalPositionAtOpen = await evaluate(
      "document.querySelector('.p-dialog[role=dialog] video').currentTime",
    )
    const modalAutoplayStarted = await evaluate(
      "!document.querySelector('.p-dialog[role=dialog] video').paused",
    )
    if (!modalAutoplayStarted) await clickSelector('.p-dialog[role=dialog] video')
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog] video').paused"),
      'modal playback with sound, automatically or through native controls',
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    const modalState = await evaluate(`(() => {
      const dialog = document.querySelector('.p-dialog[role="dialog"]');
      const video = dialog.querySelector('video');
      window.__lastPreviewModalVideo = video;
      return {
        ariaModal: dialog.getAttribute('aria-modal'),
        label: dialog.getAttribute('aria-label'),
        controls: video.controls,
        loop: video.loop,
        muted: video.muted,
        paused: video.paused,
        ariaHiddenByAncestor: Boolean(video.closest('[aria-hidden="true"]')),
        sameVideoElement: video === document.querySelector('.public-template-artwork-detail-video'),
        detailVideoCount: document.querySelectorAll('.public-template-artwork-detail-video').length,
        inert: document.getElementById('app').inert,
        focusedInDialog: dialog.contains(document.activeElement),
        mainWidth: document.querySelector('.public-container').getBoundingClientRect().width,
        modalPosition: video.currentTime,
        dialogHasVideo: Boolean(video.currentSrc || video.src),
      };
    })()`)
    assert.equal(modalState.ariaModal, 'true')
    assert.equal(modalState.label, 'Vista previa del video')
    assert.equal(modalState.controls, true)
    assert.equal(modalState.loop, false)
    assert.equal(modalState.muted, false)
    assert.equal(modalState.paused, false)
    assert.equal(modalState.ariaHiddenByAncestor, false)
    assert.equal(modalState.sameVideoElement, true)
    assert.equal(modalState.detailVideoCount, 1)
    assert.equal(modalState.inert, true)
    assert.equal(
      modalState.focusedInDialog,
      true,
      await evaluate(
        "JSON.stringify({ active: document.activeElement?.outerHTML?.slice(0, 300), dialog: document.querySelector('.p-dialog[role=dialog]')?.outerHTML?.slice(0, 500) })",
      ),
    )
    assert.ok(Math.abs(modalState.mainWidth - mainWidthBeforeModal) <= 1)
    assert.ok(Math.abs(modalPositionAtOpen - inlineBeforeModal) < 0.5)
    assert.ok(mediaRequests.some(({ path }) => path === '/media/gift-preview.mp4'))
    assert.ok(mediaRequests.some(({ path }) => path === '/media/r2-preview.mp4'))
    assert.equal(
      mediaRequests.filter(({ method }) => method === 'GET').length,
      mediaRequestsBeforeModal,
      'opening the modal should reuse media already fetched by the inline player even with no-store responses',
    )
    const desktopControlsPoint = await evaluate(`(() => {
      const box = document.querySelector('.p-dialog[role=dialog] video').getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.bottom - 12 };
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...desktopControlsPoint })
    await new Promise((resolve) => setTimeout(resolve, 180))
    await captureViewport('gift-detail-modal-desktop-dark.png')
    await pressKey('Tab', 'Tab', 9)
    assert.equal(
      await evaluate(
        "Boolean(document.querySelector('.p-dialog[role=dialog]').contains(document.activeElement))",
      ),
      true,
    )
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Shift',
      code: 'ShiftLeft',
      modifiers: 8,
      windowsVirtualKeyCode: 16,
      nativeVirtualKeyCode: 16,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      modifiers: 8,
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      modifiers: 8,
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Shift',
      code: 'ShiftLeft',
      windowsVirtualKeyCode: 16,
      nativeVirtualKeyCode: 16,
    })
    assert.equal(
      await evaluate(
        "Boolean(document.querySelector('.p-dialog[role=dialog]').contains(document.activeElement))",
      ),
      true,
      'Shift+Tab should stay within the modal focus trap',
    )
    await pressKey('Escape', 'Escape', 27)
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog]')"),
      'Escape closing the preview dialog',
    )
    await waitFor(
      () => evaluate("!document.getElementById('app').inert"),
      'restoring the page after closing the dialog',
    )
    await waitFor(
      () =>
        evaluate(
          "document.activeElement === document.querySelector('.public-template-artwork-detail-enlarge')",
        ),
      'focus returning to the enlarge button',
    )
    const afterEscapeState = await evaluate(`(() => ({
      modalPaused: window.__lastPreviewModalVideo.paused,
      modalMuted: window.__lastPreviewModalVideo.muted,
      inlineCurrentTime: document.querySelector('.public-template-artwork-detail-video').currentTime,
      inlinePaused: document.querySelector('.public-template-artwork-detail-video').paused,
    }))()`)
    assert.equal(afterEscapeState.modalPaused, false)
    assert.equal(afterEscapeState.modalMuted, true)
    assert.ok(Math.abs(afterEscapeState.inlineCurrentTime - modalState.modalPosition) < 0.7)
    assert.equal(afterEscapeState.inlinePaused, false)
    await evaluate("document.documentElement.dataset.theme = 'light'")
    await evaluate(
      "document.querySelector('.public-template-artwork-detail-video').playbackRate = 1",
    )

    await viewport(390, 844, true)
    await evaluate('scrollTo(0, 0)')
    await new Promise((resolve) => setTimeout(resolve, 260))
    await evaluate(
      "document.querySelector('.public-template-artwork-detail-video').playbackRate = 0.1",
    )
    await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    await clickSelector('.public-template-artwork-detail-enlarge', { touch: true })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-dialog[role=dialog] video[controls]'))"),
      'mobile video enlargement dialog',
    )
    const mobileModalAutoplayStarted = await evaluate(
      "!document.querySelector('.p-dialog[role=dialog] video').paused",
    )
    if (!mobileModalAutoplayStarted) {
      await clickSelector('.p-dialog[role=dialog] video', { touch: true })
    }
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog] video').paused"),
      'mobile modal playback with sound or native control fallback',
    )
    const mobileModalState = await evaluate(`(() => {
      const dialog = document.querySelector('.p-dialog[role=dialog]');
      const box = dialog.getBoundingClientRect();
      const close = dialog.querySelector('.p-dialog-close-button').getBoundingClientRect();
      const video = dialog.querySelector('video');
      return {
        width: box.width,
        viewportWidth: innerWidth,
        closeVisible: close.width > 0 && close.height > 0 && close.left >= 0 && close.right <= innerWidth,
        videoVisible: video.getBoundingClientRect().width > 0,
        controls: video.controls,
        muted: video.muted,
        paused: video.paused,
        detailVideoCount: document.querySelectorAll('.public-template-artwork-detail-video').length,
      };
    })()`)
    assert.ok(mobileModalState.width <= mobileModalState.viewportWidth)
    assert.equal(mobileModalState.closeVisible, true)
    assert.equal(mobileModalState.videoVisible, true)
    assert.equal(mobileModalState.controls, true)
    assert.equal(mobileModalState.muted, false)
    assert.equal(mobileModalState.paused, false)
    assert.equal(mobileModalState.detailVideoCount, 1)
    const mobileControlsPoint = await evaluate(`(() => {
      const box = document.querySelector('.p-dialog[role=dialog] video').getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.bottom - 16 };
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...mobileControlsPoint })
    await new Promise((resolve) => setTimeout(resolve, 180))
    await captureViewport('gift-detail-modal-mobile-light.png')
    await clickSelector('.p-dialog-close-button', { touch: true })
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog]')"),
      'mobile close button dismissing the preview',
    )
    await waitFor(
      () => evaluate("!document.getElementById('app').inert"),
      'restoring the mobile page after closing the dialog',
    )
    await evaluate(
      "document.querySelector('.public-template-artwork-detail-video').playbackRate = 1",
    )
    await send('Emulation.setTouchEmulationEnabled', { enabled: false })
    await viewport(1440, 1000)
    await evaluate('scrollTo(0, 0)')

    await clickSelector('.public-template-artwork-detail-toggle')
    await waitFor(
      () => evaluate("document.querySelector('.public-template-artwork-detail-video').paused"),
      'explicitly pausing the inline video',
    )
    await clickSelector('.public-template-artwork-detail-enlarge')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-dialog[role=dialog] video[controls]'))"),
      'opening the preview after an explicit pause',
    )
    await clickSelector('.p-dialog-close-button')
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog]')"),
      'close button dismissing the preview',
    )
    assert.equal(
      await evaluate("document.querySelector('.public-template-artwork-detail-video').paused"),
      true,
    )

    await clickSelector('.public-template-artwork-detail-toggle')
    await waitFor(
      () => evaluate("!document.querySelector('.public-template-artwork-detail-video').paused"),
      'manual restart after explicit pause',
    )
    await clickSelector('.public-template-artwork-detail-enlarge')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-dialog[role=dialog] video[controls]'))"),
      'reopening the preview before mask dismissal',
    )
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 6, y: 6 })
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      x: 6,
      y: 6,
      button: 'left',
      clickCount: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      x: 6,
      y: 6,
      button: 'left',
      clickCount: 1,
    })
    await waitFor(
      () => evaluate("!document.querySelector('.p-dialog[role=dialog]')"),
      'outside click dismissing the preview',
    )

    const requestsBeforeSaveData = mediaRequests.length
    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?save-data=1',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.public-template-artwork-detail-video'))"),
      'save-data detail preview page',
    )
    await new Promise((resolve) => setTimeout(resolve, 350))
    assert.equal(
      await evaluate("document.querySelector('.public-template-artwork-detail-video').preload"),
      'none',
    )
    assert.equal(
      await evaluate("document.querySelector('.public-template-artwork-detail-video').paused"),
      true,
    )
    assert.equal(
      mediaRequests.length,
      requestsBeforeSaveData,
      'Save-Data should not request media before a manual play',
    )
    await clickSelector('.public-template-artwork-detail-toggle')
    await waitFor(
      () => evaluate("!document.querySelector('.public-template-artwork-detail-video').paused"),
      'manual playback with Save-Data enabled',
    )
    assert.ok(mediaRequests.length > requestsBeforeSaveData)

    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?reduced-motion=1',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.public-template-artwork-detail-video'))"),
      'reduced-motion detail preview page',
    )
    await new Promise((resolve) => setTimeout(resolve, 500))
    assert.equal(
      await evaluate("document.querySelector('.public-template-artwork-detail-video').paused"),
      true,
      'reduced motion should leave autoplay off',
    )
    await clickSelector('.public-template-artwork-detail-toggle')
    await waitFor(
      () => evaluate("!document.querySelector('.public-template-artwork-detail-video').paused"),
      'manual play with reduced motion enabled',
    )
    await send('Emulation.setEmulatedMedia', { features: [] })

    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?broken=1',
    })
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.public-template-artwork-detail-video') && document.querySelector('.public-template-artwork-detail-enlarge')?.innerText.includes('Ampliar imagen')",
        ),
      'static image fallback after a video load error',
    )
    assert.equal(
      await evaluate("Boolean(document.querySelector('.public-template-artwork-detail-toggle'))"),
      false,
    )
    assert.equal(
      await evaluate(
        'Boolean(document.querySelector(".experience-art img[src*=\'gift-box.webp\']"))',
      ),
      true,
    )

    const unexpectedErrors = browserErrors.filter(
      (message) => !message.includes('missing-preview.mp4') && !message.includes('favicon.ico'),
    )
    assert.deepEqual(unexpectedErrors, [])
  },
)
