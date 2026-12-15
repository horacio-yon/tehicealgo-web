import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function openAudioEditor(context, { readonly = false, guest = false } = {}) {
  const page = await openChromiumPage(context)
  if (!page) return null
  const { send, evaluate } = page
  const vite = await createBrowserViteServer(context, {
    logLevel: 'error',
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
      const isGuestEditor = location.pathname.startsWith('/guest/');
      const response = (body) => Promise.resolve(Response.json(body));
      const project = {
        id: 123,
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
          upload_audio: false,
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
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        if (path === '/api/v1/auth/me') return response({ data: isGuestEditor ? null : {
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
        if (path === '/api/v1/workspace/overview') return response({ data: {
          profile: { name: 'Audio Editor', plan: 'plus', plan_ends_at: null },
          capabilities: {
            preview_origin: 'https://preview.example.test',
            publication_domain: 'sites.example.test',
            custom_publication_subdomain: false,
          },
        }});
        if (path === '/api/v1/workspace/projects/123') return response({
          data: project,
          preview: {
            url: 'https://preview.example.test/preview/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/index.html',
            expires_at: new Date(Date.now() + 300000).toISOString(),
          },
        });
        if (path === '/api/v1/workspace/projects/123/preview') return response({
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
      (readonly ? '?readonly=1' : ''),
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
