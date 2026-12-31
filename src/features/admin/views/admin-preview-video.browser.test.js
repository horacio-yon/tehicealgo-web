import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'admin preview-video upload, replacement, removal, and missing-reference recovery',
  { timeout: 90_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    const fixture = resolve(
      process.cwd(),
      '..',
      'manage_template',
      'tests',
      'Fixtures',
      'template-preview.mp4',
    )
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        (() => {
          localStorage.setItem('manage-template.locale', 'es');
          const nativeFetch = window.fetch.bind(window);
          const template = {
            id: 41,
            name: 'Existing animated template',
            slug: 'existing-animated-template',
            description: 'Template used to verify replacement safety.',
            category: null,
            tags: [],
            prices: [],
            is_premium: false,
            allows_mp3_upload: false,
            status: 'draft',
            preview_video_url: '/api/v1/admin/templates/41/preview-video/00000000-0000-4000-8000-000000000041',
            cover: null,
          };
          const legacy = {
            id: 42,
            name: 'Legacy missing preview',
            slug: 'legacy-missing-preview',
            description: 'A reference that has no catalog URL.',
            category: null,
            tags: [],
            prices: [],
            is_premium: false,
            allows_mp3_upload: false,
            status: 'draft',
            preview_video_url: null,
            legacyReference: true,
            cover: null,
          };
          const state = window.__previewVideoTest = {
            templates: [template, legacy], statusRequests: [], uploads: [], jsonWrites: [],
          };
          const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
            status, headers: { 'Content-Type': 'application/json' },
          }));
          window.fetch = (request, options = {}) => {
            const requestedUrl = new URL(typeof request === 'string' ? request : request.url, location.href);
            const path = requestedUrl.pathname;
            const method = options.method || 'GET';
            if (path === '/sanctum/csrf-cookie') {
              document.cookie = 'XSRF-TOKEN=browser-test-token; path=/';
              return Promise.resolve(new Response(null, { status: 204 }));
            }
            if (path === '/api/v1/account/me') return reply({ data: {
              id: 1, name: 'Admin', email: 'admin@example.test',
              permissions: { manage_templates: true }, roles: ['administrator'],
            }});
            if (path === '/api/v1/public/platform-config')
              return reply({ data: { frontend_url: 'https://tehicealgo.test/' } });
            if (path === '/api/v1/admin/templates')
              return reply({ data: state.templates, meta: {
                total: state.templates.length, current_page: 1, last_page: 1,
              }});
            if (path === '/api/v1/admin/categories' || path === '/api/v1/admin/tags')
              return reply({ data: [], meta: { total: 0, current_page: 1, last_page: 1 } });
            if (path === '/api/v1/admin/template-benefits') return reply({ data: {
              features: [], optional_products: [], duration_packages: [
                { id: 33, key: 'page_permanent', name: 'Permanente', name_en: 'Lifetime',
                  tagline: '', tagline_en: '', validity_days: null, is_permanent: true, prices: [] },
              ],
            }});
            if (path === '/api/v1/admin/template-preview-video/config')
              return reply({ data: { max_size_bytes: 10485760 } });
            const statusMatch = path.match(/^\\/api\\/v1\\/admin\\/templates\\/(\\d+)\\/preview-video\\/status$/);
            if (statusMatch) {
              if (requestedUrl.searchParams.get('locale') === 'en') return reply({ data: { status: 'none', exists: false, size_bytes: null, url: null } });
              const id = Number(statusMatch[1]);
              state.statusRequests.push(id);
              if (id === 42 && legacy.legacyReference)
                return reply({ data: { status: 'missing', exists: false, size_bytes: null, url: null } });
              const available = Boolean(state.templates.find((item) => item.id === id)?.preview_video_url);
              return reply({ data: {
                status: available ? 'available' : 'none', exists: available,
                size_bytes: available ? 1450000 : null,
                url: available ? '/api/v1/admin/templates/' + id + '/preview-video/00000000-0000-4000-8000-000000000041' : null,
              }});
            }
            if (path.endsWith('/versions') || path.endsWith('/test-projects'))
              return reply({ data: [] });
            if (path.endsWith('/versions/preview') && method === 'POST') {
              return reply(
                {
                  message: 'The given data was invalid.',
                  errors: {
                    archive: ['The archive contains an unsupported extension: md.'],
                  },
                },
                422,
              );
            }
            const templateMatch = path.match(/^\\/api\\/v1\\/admin\\/templates\\/(\\d+)$/);
            if (templateMatch && method === 'PUT') {
              const id = Number(templateMatch[1]);
              const body = JSON.parse(options.body || '{}');
              state.jsonWrites.push({ templateId: id, body });
              const target = state.templates.find((item) => item.id === id);
              if (body.remove_preview_video) {
                target.preview_video_url = null;
                target.legacyReference = false;
              }
              return reply({ data: { ...target } });
            }
            if (path.startsWith('/api/v1/')) return reply({ data: [] });
            return nativeFetch(request, ...options);
          };
        })();
      `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/admin/templates' })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.page-heading > .p-button'))"),
      'admin template page',
    )
    await waitFor(() => evaluate("document.querySelector('#app-boot') === null"), 'app boot')
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'button[aria-label$="Existing animated template"]\'))',
        ),
      'existing template row',
    )
    await evaluate(
      'document.querySelector(\'button[aria-label$="Existing animated template"]\').click()',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-preview-video-field'))"),
      'animated-preview section',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('#template-preview-video-file') && !document.querySelector('#template-preview-video-file').disabled)",
        ),
      'configured file input',
    )
    await waitFor(
      () => evaluate('window.__previewVideoTest.statusRequests.includes(41)'),
      'status check for saved preview',
    )
    assert.match(
      await evaluate("document.querySelector('.template-preview-video-field').innerText"),
      /10 MiB/,
    )

    await evaluate(`(() => {
      const state = window.__previewVideoTest;
      const listeners = (target) => ({
        addEventListener(type, callback) { (target[type] ||= []).push(callback); },
        emit(type, event) { for (const callback of target[type] || []) callback(event); },
      });
      class PreviewVideoTestXHR {
        constructor() {
          this.eventsByType = {};
          this.uploadByType = {};
          this.events = listeners(this.eventsByType);
          this.upload = listeners(this.uploadByType);
          this.status = 0;
          this.responseText = '';
        }
        open(method, url) { this.method = method; this.url = url; }
        setRequestHeader() {}
        getResponseHeader() { return null; }
        addEventListener(type, callback) { this.events.addEventListener(type, callback); }
        send(body) {
          const file = body.get('preview_video');
          state.uploads.push({
            method: this.method,
            url: this.url,
            fileName: file?.name || null,
            templateData: JSON.parse(body.get('template_data') || '{}'),
          });
          setTimeout(() => {
            this.upload.emit('progress', { loaded: 512, total: 1024, lengthComputable: true });
            setTimeout(() => {
              this.upload.emit('progress', { loaded: 1024, total: 1024, lengthComputable: true });
              state.pendingXhr = this;
            }, 50);
          }, 0);
        }
        complete(status, response) {
          this.status = status;
          this.responseText = JSON.stringify(response);
          if (status >= 200 && status < 300 && response?.data) {
            const target = state.templates.find((item) => item.id === response.data.id);
            if (target) Object.assign(target, response.data);
          }
          this.events.emit('load');
          state.pendingXhr = null;
        }
      }
      window.XMLHttpRequest = PreviewVideoTestXHR;
      state.completeUpload = (status, response) => {
        if (!state.pendingXhr) throw new Error('No upload request is waiting for a response.');
        state.pendingXhr.complete(status, response);
      };
    })()`)

    await send('DOM.enable')
    const setFixture = async () => {
      const { root } = await send('DOM.getDocument')
      const { nodeId } = await send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#template-preview-video-file',
      })
      assert.ok(nodeId > 0, 'file input is present in the DOM')
      await send('DOM.setFileInputFiles', { files: [fixture], nodeId })
    }
    await setFixture()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-controls .field-help')?.textContent.includes('template-preview.mp4')",
        ),
      'selected video name and size',
    )
    await waitFor(
      () =>
        evaluate("document.querySelector('.template-preview-video-frame video')?.readyState >= 2"),
      'video preview to load',
    )
    const playback = await evaluate(`(async () => {
      const video = document.querySelector('.template-preview-video-frame video');
      video.muted = true;
      await video.play();
      const played = !video.paused;
      video.pause();
      return { played, pausedAgain: video.paused };
    })()`)
    assert.equal(playback.played, true)
    assert.equal(playback.pausedAgain, true)

    const screenshotDirectory = resolve(process.cwd(), 'review-artifacts', 'template-preview-video')
    await mkdir(screenshotDirectory, { recursive: true })
    const capture = async (name) => {
      await evaluate(
        "document.querySelector('.template-preview-video-field').scrollIntoView({ block: 'center' })",
      )
      await new Promise((resolve) => setTimeout(resolve, 250))
      const screenshot = await send('Page.captureScreenshot', { format: 'png' })
      await writeFile(resolve(screenshotDirectory, name), Buffer.from(screenshot.data, 'base64'))
    }
    await capture('admin-preview-video-desktop.png')
    const desktopLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.admin-editor-dialog').getBoundingClientRect();
      const section = document.querySelector('.template-preview-video-field').getBoundingClientRect();
      return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        sectionLeft: section.left, sectionRight: section.right,
        dialogLeft: dialog.left, dialogRight: dialog.right };
    })()`)
    assert.equal(desktopLayout.width, 1366)
    assert.ok(desktopLayout.scrollWidth <= desktopLayout.width)
    assert.ok(desktopLayout.sectionLeft >= desktopLayout.dialogLeft)
    assert.ok(desktopLayout.sectionRight <= desktopLayout.dialogRight)

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await waitFor(() => evaluate('window.innerWidth === 390'), '390px mobile viewport')
    await capture('admin-preview-video-mobile.png')
    const mobileLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.admin-editor-dialog').getBoundingClientRect();
      const section = document.querySelector('.template-preview-video-field').getBoundingClientRect();
      return { width: innerWidth, scrollWidth: document.documentElement.scrollWidth,
        dialogLeft: dialog.left, dialogRight: dialog.right,
        sectionLeft: section.left, sectionRight: section.right };
    })()`)
    assert.equal(mobileLayout.width, 390)
    assert.ok(mobileLayout.scrollWidth <= mobileLayout.width)
    assert.ok(mobileLayout.dialogLeft >= 0 && mobileLayout.dialogRight <= mobileLayout.width)
    assert.ok(mobileLayout.sectionLeft >= mobileLayout.dialogLeft)
    assert.ok(mobileLayout.sectionRight <= mobileLayout.dialogRight)

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await waitFor(() => evaluate('window.innerWidth === 1366'), 'restored desktop viewport')
    const submitForm = () =>
      evaluate(
        "document.querySelector('.admin-editor-dialog .p-dialog-footer button[type=submit]').click()",
      )
    await submitForm()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-progress progress')?.value === 100",
        ),
      'upload progress reaching 100 percent before the response',
    )
    assert.match(
      await evaluate("document.querySelector('.template-preview-video-progress').innerText"),
      /waiting for server confirmation|esperando la confirmación del servidor/i,
    )
    assert.equal(await evaluate('window.__previewVideoTest.uploads.length'), 1)
    assert.equal(
      await evaluate('window.__previewVideoTest.uploads[0].templateData.name'),
      'Existing animated template',
    )
    await capture('admin-preview-video-upload-progress.png')

    const validationFailure = {
      message: 'The given data was invalid.',
      errors: { preview_video: ['The preview video is not a valid MP4 file.'] },
    }
    await evaluate(
      `window.__previewVideoTest.completeUpload(422, ${JSON.stringify(validationFailure)})`,
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#template-preview-video-error'))"),
      'translated backend video validation detail',
    )
    const backendVideoError = await evaluate(
      "document.querySelector('#template-preview-video-error').innerText",
    )
    assert.match(backendVideoError, /video/i)
    assert.notEqual(backendVideoError.trim(), validationFailure.errors.preview_video[0])
    assert.equal(
      await evaluate("document.querySelector('#item-name').value"),
      'Existing animated template',
    )
    assert.equal(
      await evaluate('window.__previewVideoTest.templates[0].preview_video_url'),
      '/api/v1/admin/templates/41/preview-video/00000000-0000-4000-8000-000000000041',
      'the previous saved video reference remains unchanged after replacement failure',
    )
    await capture('admin-preview-video-replacement-failed.png')

    await evaluate("document.querySelector('.template-preview-video-controls button').click()")
    await waitFor(
      () => evaluate("!document.querySelector('#template-preview-video-error')"),
      'cancel clears selected file and backend error',
    )
    assert.notEqual(
      await evaluate(
        "document.querySelector('#template-preview-video-file').getAttribute('aria-invalid')",
      ),
      'true',
    )
    assert.equal(await evaluate('window.__previewVideoTest.uploads.length'), 1)
    await capture('admin-preview-video-cancelled.png')

    await setFixture()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-controls .field-help')?.textContent.includes('template-preview.mp4')",
        ),
      'reselected video for retry',
    )
    await submitForm()
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-progress progress')?.value === 100",
        ),
      'retry upload progress',
    )
    const updatedUrl =
      '/api/v1/admin/templates/41/preview-video/00000000-0000-4000-8000-000000000042'
    const successfulReplacement = {
      data: {
        id: 41,
        name: 'Existing animated template',
        slug: 'existing-animated-template',
        description: 'Template used to verify replacement safety.',
        category: null,
        tags: [],
        prices: [],
        is_premium: false,
        allows_mp3_upload: false,
        status: 'draft',
        preview_video_url: updatedUrl,
        cover: null,
      },
    }
    await evaluate(
      `window.__previewVideoTest.completeUpload(200, ${JSON.stringify(successfulReplacement)})`,
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-controls .field-help')?.textContent.includes('Saved preview video') || document.querySelector('.template-preview-video-controls .field-help')?.textContent.includes('Video de vista previa guardado')",
        ),
      'successful replacement confirmed by the server',
    )
    assert.equal(await evaluate('window.__previewVideoTest.uploads.length'), 2)
    assert.equal(
      await evaluate('window.__previewVideoTest.templates[0].preview_video_url'),
      updatedUrl,
    )
    await capture('admin-preview-video-replaced.png')

    await evaluate("document.querySelector('.template-preview-video-controls button').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-field').innerText.toLowerCase().includes('remove the current video') || document.querySelector('.template-preview-video-field').innerText.toLowerCase().includes('quitar el video actual')",
        ),
      'video removal confirmation state',
    )
    await submitForm()
    await waitFor(
      () => evaluate('window.__previewVideoTest.jsonWrites.length === 1'),
      'video removal request',
    )
    assert.equal(
      await evaluate('window.__previewVideoTest.jsonWrites[0].body.remove_preview_video'),
      true,
    )
    await waitFor(
      () => evaluate("document.querySelector('.template-preview-video-controls button') === null"),
      'video removal saved',
    )
    await capture('admin-preview-video-removed.png')

    await evaluate("document.querySelector('.admin-editor-dialog .p-dialog-footer button').click()")
    await waitFor(
      () => evaluate("!document.querySelector('.admin-editor-dialog')"),
      'editor closed before opening legacy template',
    )
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'button[aria-label$="Legacy missing preview"]\'))',
        ),
      'legacy template row',
    )
    await evaluate(
      'document.querySelector(\'button[aria-label$="Legacy missing preview"]\').click()',
    )
    await waitFor(
      () => evaluate('window.__previewVideoTest.statusRequests.includes(42)'),
      'status check when the catalog URL is null',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.template-preview-video-field').innerText.toLowerCase().includes('saved video file is missing') || document.querySelector('.template-preview-video-field').innerText.toLowerCase().includes('falta el archivo de video guardado')",
        ),
      'legacy missing-file warning',
    )
    assert.ok(
      await evaluate(
        "[...document.querySelectorAll('.template-preview-video-controls button')].some((button) => button.innerText.toLowerCase().includes('remove animated preview') || button.innerText.toLowerCase().includes('quitar vista previa animada'))",
      ),
      'a missing stored reference can be removed from the editor',
    )
    await capture('admin-preview-video-missing-reference.png')
    await evaluate("document.querySelector('.template-preview-video-controls button').click()")
    await submitForm()
    await waitFor(
      () => evaluate('window.__previewVideoTest.jsonWrites.length === 2'),
      'removing a dangling preview-video reference',
    )
    assert.equal(await evaluate('window.__previewVideoTest.jsonWrites[1].templateId'), 42)
    assert.equal(
      await evaluate('window.__previewVideoTest.jsonWrites[1].body.remove_preview_video'),
      true,
    )

    const { root } = await send('DOM.getDocument')
    const { nodeId: packageInputId } = await send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: '.p-fileupload input[type="file"]',
    })
    assert.ok(packageInputId > 0, 'the project package input is present in the editor')
    await send('DOM.setFileInputFiles', { files: [fixture], nodeId: packageInputId })
    await waitFor(
      () =>
        evaluate(
          "document.body.innerText.includes('El ZIP contiene una extensión no admitida: md.')",
        ),
      'the translated unsupported archive extension message in the admin UI',
    )
    assert.equal(
      await evaluate(
        "document.body.innerText.includes('The archive contains an unsupported extension: md.')",
      ),
      false,
      'the admin UI shows the Spanish translation instead of the raw API message',
    )
  },
)
