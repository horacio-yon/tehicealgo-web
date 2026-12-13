import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

const artwork = (color) =>
  'data:image/svg+xml,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="${color}"/></svg>`,
  )

test(
  'workspace thumbnails prefer generated art, fall back to admin covers and retain generation state in grid and list',
  { timeout: 90_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const templates = [
      {
        id: 1,
        name: 'Generated thumbnail',
        description: 'Generated art is preferred.',
        category: null,
        is_premium: false,
        status: 'published',
        prices: [],
        rights: { preview: true, customize: true, publish: true, download: true },
        access_sources: [],
        thumbnail: { status: 'ready', url: artwork('#167c80') },
        cover: { url: artwork('#df8b3b') },
      },
      {
        id: 2,
        name: 'Failed thumbnail',
        description: 'The admin cover replaces a broken image.',
        category: null,
        is_premium: false,
        status: 'published',
        prices: [],
        rights: { preview: true, customize: true, publish: true, download: true },
        access_sources: [],
        thumbnail: { status: 'ready', url: 'data:image/png;base64,not-an-image' },
        cover: { url: artwork('#a65e92') },
      },
      {
        id: 3,
        name: 'Generating thumbnail',
        description: 'Generation status remains visible.',
        category: null,
        is_premium: false,
        status: 'published',
        prices: [],
        rights: { preview: true, customize: true, publish: true, download: true },
        access_sources: [],
        thumbnail: { status: 'queued', url: null },
        cover: { url: artwork('#4d78b7') },
      },
      {
        id: 4,
        name: 'Unavailable thumbnail',
        description: 'The admin cover is used when rendering is disabled.',
        category: null,
        is_premium: false,
        status: 'published',
        prices: [],
        rights: { preview: true, customize: true, publish: true, download: true },
        access_sources: [],
        thumbnail: { status: 'unavailable', url: null },
        cover: { url: artwork('#768842') },
      },
      {
        id: 5,
        name: 'No artwork',
        description: 'The generic image indicator is used.',
        category: null,
        is_premium: false,
        status: 'published',
        prices: [],
        rights: { preview: true, customize: true, publish: true, download: true },
        access_sources: [],
        thumbnail: { status: 'unavailable', url: null },
        cover: null,
      },
    ]
    const projects = [
      {
        id: 17,
        name: 'Guest private cover',
        description: 'The private cover is fetched with the guest device header.',
        is_premium: false,
        status: 'draft',
        prices: [],
        rights: { preview: true, customize: false, publish: false, download: false },
        access_sources: ['guest'],
        thumbnail: { status: 'missing', url: null },
        cover: {
          url: '/api/v1/guest/projects/17/template-cover/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        },
      },
      {
        id: 18,
        name: 'Both images fail',
        description: 'A missing generated image and cover use the generic indicator.',
        is_premium: false,
        status: 'draft',
        prices: [],
        rights: { preview: true, customize: false, publish: false, download: false },
        access_sources: ['guest'],
        thumbnail: { status: 'ready', url: 'data:image/png;base64,not-an-image' },
        cover: {
          url: '/api/v1/guest/projects/18/template-cover/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
        },
      },
    ]

    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'en');
        localStorage.setItem('manage-template.theme', 'light');
        const templates = ${JSON.stringify(templates)};
        const projects = ${JSON.stringify(projects)};
        window.__guestCoverRequests = [];
        window.__guestCoverBlobUrls = [];
        window.__revokedGuestCoverBlobUrls = [];
        const nativeCreateObjectURL = URL.createObjectURL.bind(URL);
        const nativeRevokeObjectURL = URL.revokeObjectURL.bind(URL);
        URL.createObjectURL = (blob) => {
          const url = nativeCreateObjectURL(blob);
          window.__guestCoverBlobUrls.push(url);
          return url;
        };
        URL.revokeObjectURL = (url) => {
          window.__revokedGuestCoverBlobUrls.push(url);
          nativeRevokeObjectURL(url);
        };
        const nativeFetch = window.fetch.bind(window);
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
          const reply = (body) => Promise.resolve(Response.json(body));
          if (path.startsWith('/api/v1/guest/projects/') && path.includes('/template-cover/')) {
            const device = new Headers(options[0]?.headers || {}).get('X-Guest-Device');
            window.__guestCoverRequests.push({ path, device });
            if (path.startsWith('/api/v1/guest/projects/17/')) {
              return Promise.resolve(new Response(
                '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#397ea3"/></svg>',
                { headers: { 'Content-Type': 'image/svg+xml' } },
              ));
            }
            return Promise.resolve(new Response(JSON.stringify({ message: 'Cover unavailable' }), {
              status: 404,
              headers: { 'Content-Type': 'application/json' },
            }));
          }
          if (path === '/api/v1/auth/me') return reply({ data: { id: 31, name: 'Workspace User', email: 'user@example.test', permissions: {}, roles: ['user'] } });
          if (path === '/api/v1/workspace/overview') return reply({ data: { profile: { plan: 'free' }, metrics: { available: 4, customized: 0, purchased: 0, published: 0 } } });
          if (path === '/api/v1/workspace/templates') return reply({ data: templates, meta: { total: templates.length } });
          if (path === '/api/v1/workspace/projects') return reply({ data: projects, meta: { total: projects.length } });
          if (path.startsWith('/api/v1/')) return reply({ data: [], meta: { total: 0 } });
          return nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/dashboard/explore' })
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelectorAll('.workspace-thumbnail img').length >= 3 && document.querySelector('.workspace-template-grid'))",
        ),
      'workspace grid with fallback artwork',
    )
    await waitFor(
      () => evaluate("document.querySelector('.boot-screen')?.dataset.state === 'ready'"),
      'the workspace boot screen to finish',
    )
    await waitFor(
      () => evaluate("!document.querySelector('.boot-screen')"),
      'the workspace boot screen to fade out',
    )
    await waitFor(
      () =>
        evaluate(
          "[...document.querySelectorAll('.workspace-thumbnail img')].some(image => image.alt === 'Failed thumbnail' && image.src.startsWith('data:image/svg+xml'))",
        ),
      'the cover to replace a failed generated thumbnail',
    )

    const gridState = await evaluate(`(() => {
      const image = (name) => document.querySelector('.workspace-thumbnail img[alt="' + name + '"]');
      return {
        generatedPrefersThumbnail: image('Generated thumbnail')?.src.includes(encodeURIComponent('#167c80')),
        failedUsesCover: image('Failed thumbnail')?.src.includes(encodeURIComponent('#a65e92')),
        queuedUsesCover: image('Generating thumbnail')?.src.includes(encodeURIComponent('#4d78b7')),
        unavailableUsesCover: image('Unavailable thumbnail')?.src.includes(encodeURIComponent('#768842')),
        queuedStatusPreserved: document.querySelector('.workspace-thumbnail[aria-busy="true"] .thumbnail-message')?.textContent.includes('Generating thumbnail'),
        noArtUsesGenericIndicator: Boolean(document.querySelector('.workspace-thumbnail .thumbnail-unavailable')),
      };
    })()`)
    assert.deepEqual(gridState, {
      generatedPrefersThumbnail: true,
      failedUsesCover: true,
      queuedUsesCover: true,
      unavailableUsesCover: true,
      queuedStatusPreserved: true,
      noArtUsesGenericIndicator: true,
    })

    const screenshotDirectory = join(
      process.cwd(),
      '..',
      'review-artifacts',
      'workspace-cover-fallback',
    )
    await mkdir(screenshotDirectory, { recursive: true })
    const desktopScreenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
    })
    await writeFile(
      join(screenshotDirectory, 'workspace-grid-desktop.png'),
      Buffer.from(desktopScreenshot.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await evaluate(
      "document.querySelector('.p-selectbutton [aria-label=\"List view\"]')?.closest('button')?.click()",
    )
    await waitFor(
      () =>
        evaluate("Boolean(document.querySelector('.workspace-list-name .workspace-thumbnail'))"),
      'workspace list with fallback artwork on mobile',
    )
    const listState = await evaluate(`(() => ({
      listView: Boolean(document.querySelector('.workspace-list-table')),
      fallbackImage: Boolean(document.querySelector('.workspace-list-name img[alt="Failed thumbnail"]')),
      generatingStatus: Boolean(document.querySelector('.workspace-list-name .thumbnail-message')),
      genericIndicator: Boolean(document.querySelector('.workspace-list-name .thumbnail-unavailable')),
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      tableScrollable: Boolean(document.querySelector('.workspace-list-table .p-datatable-table-container')),
    }))()`)
    assert.equal(listState.listView, true)
    assert.equal(listState.fallbackImage, true)
    assert.equal(listState.generatingStatus, true)
    assert.equal(listState.genericIndicator, true)
    assert.ok(
      listState.tableScrollable,
      'the mobile list keeps its table inside a scrollable region',
    )

    const mobileScreenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
    })
    await writeFile(
      join(screenshotDirectory, 'workspace-list-mobile.png'),
      Buffer.from(mobileScreenshot.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await evaluate("localStorage.setItem('manage-template.workspace-view', 'grid')")
    await send('Page.navigate', { url: origin + '/dashboard/templates' })
    await waitFor(
      () =>
        evaluate(
          'Boolean(document.querySelector(\'.workspace-template-grid .workspace-thumbnail img[alt="Guest private cover"]\'))',
        ),
      'the private guest project cover in the dashboard',
    )
    await waitFor(
      () =>
        evaluate(
          "(() => { const image = document.querySelector('.workspace-thumbnail img[alt=\"Guest private cover\"]'); return image?.src.startsWith('blob:') && image.naturalWidth > 0; })()",
        ),
      'the guest cover blob to load as an image',
    )
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.workspace-template-grid .thumbnail-unavailable'))",
        ),
      'the generic indicator when both project images fail',
    )
    await waitFor(
      () => evaluate("document.querySelector('.boot-screen')?.dataset.state === 'ready'"),
      'the guest dashboard boot screen to finish',
    )
    await waitFor(
      () => evaluate("!document.querySelector('.boot-screen')"),
      'the guest dashboard boot screen to fade out',
    )
    const guestCoverState = await evaluate(`(() => ({
      guestCoverIsBlob: document.querySelector('.workspace-thumbnail img[alt="Guest private cover"]')?.src.startsWith('blob:'),
      genericIndicatorCount: document.querySelectorAll('.workspace-template-grid .thumbnail-unavailable').length,
      requests: window.__guestCoverRequests,
      blobUrls: window.__guestCoverBlobUrls,
      createdBlobCount: window.__guestCoverBlobUrls.length,
    }))()`)
    assert.equal(guestCoverState.guestCoverIsBlob, true)
    assert.equal(guestCoverState.genericIndicatorCount, 1)
    assert.equal(guestCoverState.createdBlobCount, 1)
    assert.equal(guestCoverState.requests.length, 2)
    assert.ok(guestCoverState.requests.every(({ device }) => /^[A-Za-z0-9-]{20,80}$/.test(device)))
    assert.ok(
      guestCoverState.requests.some(({ path }) => path.startsWith('/api/v1/guest/projects/17/')),
    )
    assert.ok(
      guestCoverState.requests.some(({ path }) => path.startsWith('/api/v1/guest/projects/18/')),
    )

    await evaluate('window.scrollTo({ top: 0, behavior: "instant" })')
    const guestDesktopScreenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    })
    await writeFile(
      join(screenshotDirectory, 'workspace-guest-private-cover-desktop.png'),
      Buffer.from(guestDesktopScreenshot.data, 'base64'),
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const guestMobileScreenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: false,
    })
    await writeFile(
      join(screenshotDirectory, 'workspace-guest-private-cover-mobile.png'),
      Buffer.from(guestMobileScreenshot.data, 'base64'),
    )

    await evaluate('document.querySelector(\'a[href="/dashboard/explore"]\')?.click()')
    await waitFor(
      () =>
        evaluate(
          "location.pathname === '/dashboard/explore' && Boolean(document.querySelector('.workspace-template-grid'))",
        ),
      'leaving the project dashboard',
    )
    assert.deepEqual(
      await evaluate('window.__revokedGuestCoverBlobUrls'),
      guestCoverState.blobUrls,
      'the guest cover object URL is revoked when its thumbnail unmounts',
    )
  },
)
