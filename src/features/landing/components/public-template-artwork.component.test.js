import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createRenderer, h, nextTick, reactive } from 'vue'
import { setTimeout as delay } from 'node:timers/promises'
import { i18n } from '@/core/i18n.js'

function renderedText(node) {
  if (!node) return ''
  return [node.text || '', ...(node.children || []).map(renderedText)].join('')
}

async function mountArtwork(template, variant = 'catalog', options = {}) {
  const originalMatchMedia = globalThis.matchMedia
  const originalIntersectionObserver = globalThis.IntersectionObserver
  const originalDocument = globalThis.document
  const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const originalSetTimeout = globalThis.setTimeout
  const originalClearTimeout = globalThis.clearTimeout
  const intersectionObservers = []
  const reducedMotionListeners = new Set()
  const visibilityListeners = new Set()
  const connectionListeners = new Set()
  const fakeTimers = new Map()
  const appRoot = { inert: false }
  let nextFakeTimerId = 0
  const fakeConnection = options.connection
    ? {
        ...options.connection,
        addEventListener(_name, listener) {
          connectionListeners.add(listener)
        },
        removeEventListener(_name, listener) {
          connectionListeners.delete(listener)
        },
      }
    : null

  if (fakeConnection) {
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { connection: fakeConnection },
    })
  }
  if (options.fakeFrameTimer) {
    globalThis.setTimeout = (callback, milliseconds, ...args) => {
      if (milliseconds === 8000) {
        const id = ++nextFakeTimerId
        fakeTimers.set(id, () => callback(...args))
        return id
      }
      return originalSetTimeout(callback, milliseconds, ...args)
    }
    globalThis.clearTimeout = (id) => {
      if (!fakeTimers.delete(id)) return originalClearTimeout(id)
    }
  }
  globalThis.matchMedia = (query) => ({
    matches: query.includes('hover: hover')
      ? options.hover !== false
      : query.includes('prefers-reduced-motion: reduce')
        ? Boolean(options.reducedMotion)
        : false,
    addEventListener(_name, listener) {
      if (query.includes('prefers-reduced-motion: reduce')) reducedMotionListeners.add(listener)
    },
    removeEventListener(_name, listener) {
      reducedMotionListeners.delete(listener)
    },
  })
  globalThis.IntersectionObserver = class {
    constructor(callback) {
      this.callback = callback
      this.disconnected = false
      intersectionObservers.push(this)
    }
    observe(target) {
      this.target = target
      this.callback([{ isIntersecting: true, target }])
    }
    disconnect() {
      this.disconnected = true
    }
  }
  globalThis.document = {
    hidden: false,
    getElementById(id) {
      return id === 'app' ? appRoot : null
    },
    addEventListener(_name, listener) {
      visibilityListeners.add(listener)
    },
    removeEventListener(_name, listener) {
      visibilityListeners.delete(listener)
    },
  }
  const sourceUrl = new URL('./PublicTemplateArtwork.vue', import.meta.url)
  const moduleUrl = new URL(`./.artwork-${randomUUID()}.mjs`, import.meta.url)
  let source = (await readFile(sourceUrl, 'utf8')).replace(
    "import Dialog from 'primevue/dialog'",
    "import { TestDialog as Dialog } from '../../../../tests/vue-component-stubs.js'",
  )
  if (options.apiOrigin) {
    source = source.replace(
      "import { apiUrl } from '@/core/api.js'",
      `const apiUrl = (path) => new URL(path, ${JSON.stringify(options.apiOrigin)}).href`,
    )
  }
  const { descriptor } = parse(source)
  await writeFile(
    moduleUrl,
    compileScript(descriptor, { id: 'public-template-artwork', inlineTemplate: true }).content,
  )

  try {
    const { default: Component } = await import(moduleUrl.href)
    const renderer = createRenderer({
      createElement(type) {
        const node = {
          type,
          props: {},
          children: [],
          text: '',
          ...(type === 'video'
            ? {
                readyState: 0,
                currentTime: 0,
                paused: true,
                playCount: 0,
                pauseCount: 0,
                loadCount: 0,
                play() {
                  this.playCount++
                  this.paused = false
                  return Promise.resolve()
                },
                pause() {
                  this.pauseCount++
                  this.paused = true
                },
                load() {
                  this.loadCount++
                },
              }
            : {}),
        }
        if (type === 'button') node.focus = () => (node.focused = true)
        return node
      },
      createText: (text) => ({ type: '#text', text, children: [] }),
      createComment: (text) => ({ type: '#comment', text, children: [] }),
      setText: (node, text) => {
        node.text = text
      },
      setElementText: (node, text) => {
        node.text = text
        node.children = []
      },
      patchProp: (node, key, _previous, value) => {
        node.props[key] = value
      },
      insert: (node, parent, anchor) => {
        const previousIndex = node.parent?.children.indexOf(node) ?? -1
        if (previousIndex >= 0) node.parent.children.splice(previousIndex, 1)
        node.parent = parent
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
      },
      remove: (node) => {
        const index = node.parent?.children.indexOf(node) ?? -1
        if (index >= 0) node.parent.children.splice(index, 1)
        node.parent = null
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    })
    const root = { children: [] }
    const state = reactive({ template, variant })
    const app = renderer.createApp({ render: () => h(Component, state) })
    app.use(i18n)
    app.mount(root)
    let closed = false

    return {
      nodes() {
        const nodes = []
        const visit = (node) => {
          if (!node) return
          nodes.push(node)
          for (const child of node.children || []) visit(child)
        }
        visit(root)
        return nodes
      },
      intersect(isIntersecting) {
        const observer = intersectionObservers.at(-1)
        observer?.callback([{ isIntersecting, target: observer.target || root.children[0] }])
      },
      hideDocument() {
        this.setDocumentHidden(true)
      },
      setDocumentHidden(hidden, notify = true) {
        globalThis.document.hidden = hidden
        if (notify) {
          for (const listener of visibilityListeners) listener()
        }
      },
      setReducedMotion(matches) {
        options.reducedMotion = matches
        for (const listener of reducedMotionListeners) listener({ matches })
      },
      setConnection(changes) {
        if (!fakeConnection) return
        Object.assign(fakeConnection, changes)
        for (const listener of connectionListeners) listener()
      },
      fireFrameTimeout() {
        const latest = [...fakeTimers.entries()].at(-1)
        if (!latest) return false
        fakeTimers.delete(latest[0])
        latest[1]()
        return true
      },
      appRoot,
      updatePreviewUrl(url) {
        state.template.preview_video_url = url
      },
      observerState() {
        return {
          count: intersectionObservers.length,
          latestDisconnected: intersectionObservers.at(-1)?.disconnected ?? null,
          reducedMotionListenerCount: reducedMotionListeners.size,
        }
      },
      async close() {
        if (closed) return
        closed = true
        app.unmount()
        await unlink(moduleUrl)
        globalThis.matchMedia = originalMatchMedia
        globalThis.IntersectionObserver = originalIntersectionObserver
        globalThis.document = originalDocument
        globalThis.setTimeout = originalSetTimeout
        globalThis.clearTimeout = originalClearTimeout
        if (originalNavigator) {
          Object.defineProperty(globalThis, 'navigator', originalNavigator)
        } else {
          delete globalThis.navigator
        }
      },
    }
  } catch (error) {
    await unlink(moduleUrl)
    globalThis.matchMedia = originalMatchMedia
    globalThis.IntersectionObserver = originalIntersectionObserver
    globalThis.document = originalDocument
    globalThis.setTimeout = originalSetTimeout
    globalThis.clearTimeout = originalClearTimeout
    if (originalNavigator) {
      Object.defineProperty(globalThis, 'navigator', originalNavigator)
    } else {
      delete globalThis.navigator
    }
    throw error
  }
}

test('template art prioritizes the manual cover, then the generated thumbnail, then fallback', async (context) => {
  const view = await mountArtwork({
    name: 'Studio',
    cover: { url: '/api/v1/public/templates/studio/cover/cover-token' },
    thumbnail: { status: 'ready', url: '/api/v1/public/templates/studio/thumbnail/4?v=5' },
  })
  context.after(() => view.close())

  const image = () => view.nodes().find((node) => node.type === 'img' && !node.props.class)
  assert.match(image().props.src, /\/cover\//)

  image().props.onError({ target: { getAttribute: () => image().props.src } })
  await nextTick()
  assert.match(image().props.src, /\/thumbnail\//)

  image().props.onError({ target: { getAttribute: () => image().props.src } })
  await nextTick()
  assert.equal(image(), undefined)
  assert.ok(view.nodes().some((node) => node.props?.class === 'public-template-artwork-fallback'))
})

test('template art stays compatible with consumers without cover or thumbnail fields', async (context) => {
  const view = await mountArtwork({ name: 'Legacy template' })
  context.after(() => view.close())

  assert.equal(
    view.nodes().some((node) => node.type === 'img'),
    false,
  )
  assert.ok(view.nodes().some((node) => node.props?.class === 'public-template-artwork-fallback'))
})

test('detail image opens a modal viewer and returns focus to its opener after closing', async (context) => {
  const view = await mountArtwork(
    {
      name: 'Studio',
      cover: { url: '/api/v1/public/templates/studio/cover/cover-token' },
    },
    'detail',
  )
  context.after(() => view.close())

  const trigger = view.nodes().find((node) => node.type === 'button')
  trigger.props.onClick()
  await nextTick()

  const dialog = view.nodes().find((node) => node.props?.role === 'dialog')
  assert.ok(dialog)
  assert.equal(dialog.props['aria-modal'], 'true')
  assert.ok(['Template image', 'Imagen de la plantilla'].includes(dialog.props['data-header']))
  assert.equal(view.nodes().filter((node) => node.type === 'img').length, 2)
  await dialog.props.onAfterHide()
  assert.equal(trigger.focused, true)
})

test('a failed last image closes the viewer and exposes the artwork fallback', async (context) => {
  const view = await mountArtwork(
    { name: 'Studio', cover: { url: '/missing-cover.png' } },
    'detail',
  )
  context.after(() => view.close())
  view
    .nodes()
    .find((node) => node.type === 'button')
    .props.onClick()
  await nextTick()
  assert.ok(view.nodes().some((node) => node.props?.role === 'dialog'))

  const image = view
    .nodes()
    .find((node) => node.props?.class === 'public-template-artwork-viewer-image')
  image.props.onError({ target: { getAttribute: () => image.props.src } })
  await nextTick()

  assert.equal(
    view.nodes().some((node) => node.props?.role === 'dialog'),
    false,
  )
  assert.ok(view.nodes().some((node) => node.props?.class === 'public-template-artwork-fallback'))
})

test('catalog preview waits for hover intent before assigning the video source', async (context) => {
  const view = await mountArtwork({
    name: 'Preview gift',
    preview_video_url: '/media/preview-gift.mp4',
    cover: { url: '/media/preview-gift-cover.jpg' },
  })
  context.after(() => view.close())

  const artwork = view
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  const video = view.nodes().find((node) => node.type === 'video')
  assert.equal(video.props.src, undefined)
  assert.equal(video.props.preload, 'none')
  for (const attribute of ['muted', 'playsinline', 'loop']) {
    assert.ok(Object.hasOwn(video.props, attribute), `video has ${attribute}`)
  }

  artwork.props.onPointerenter({ pointerType: 'mouse' })
  await delay(100)
  assert.equal(video.props.src, undefined)

  await delay(230)
  await nextTick()
  assert.equal(video.props.src, '/media/preview-gift.mp4')
  assert.equal(video.props.poster, '/media/preview-gift-cover.jpg')
  assert.equal(video.playCount, 1)
})

test('leaving before the hover delay cancels playback and rapid card changes keep one active video', async (context) => {
  const first = await mountArtwork({ name: 'First', preview_video_url: '/media/first.mp4' })
  const second = await mountArtwork({ name: 'Second', preview_video_url: '/media/second.mp4' })
  context.after(async () => {
    await second.close()
    await first.close()
  })

  const firstRoot = first
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  const secondRoot = second
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  const firstVideo = first.nodes().find((node) => node.type === 'video')
  const secondVideo = second.nodes().find((node) => node.type === 'video')
  firstRoot.props.onPointerenter({ pointerType: 'mouse' })
  await delay(100)
  firstRoot.props.onPointerleave({ pointerType: 'mouse' })
  secondRoot.props.onPointerenter({ pointerType: 'mouse' })
  await delay(330)
  await nextTick()

  assert.equal(firstVideo.playCount, 0)
  assert.equal(firstVideo.props.src, undefined)
  assert.equal(secondVideo.playCount, 1)
  assert.equal(secondVideo.paused, false)

  second.intersect(false)
  await nextTick()
  assert.equal(secondVideo.paused, true)
})

test('touch and reduced-motion users can start playback manually and stop it with the same button', async (context) => {
  const view = await mountArtwork(
    { name: 'Manual preview', preview_video_url: '/media/manual.mp4' },
    'catalog',
    { hover: false, reducedMotion: true },
  )
  context.after(() => view.close())

  const artwork = view
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  const button = view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-preview-toggle'),
    )
  const video = view.nodes().find((node) => node.type === 'video')
  assert.ok(button)
  assert.equal(button.props['aria-pressed'], false)

  artwork.props.onPointerenter({ pointerType: 'touch' })
  await delay(330)
  assert.equal(video.playCount, 0)

  button.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await nextTick()
  assert.equal(video.playCount, 1)
  assert.equal(button.props['aria-pressed'], true)

  button.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await nextTick()
  assert.equal(video.paused, true)
  assert.equal(video.currentTime, 0)
  assert.equal(button.props['aria-pressed'], false)
})

test('video errors restore the cover and hidden tabs release active media', async (context) => {
  const view = await mountArtwork({
    name: 'Fallback preview',
    preview_video_url: '/media/broken.mp4',
    cover: { url: '/media/fallback.jpg' },
  })
  context.after(() => view.close())

  let button = view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-preview-toggle'),
    )
  const failedVideo = view.nodes().find((node) => node.type === 'video')
  button.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await nextTick()
  failedVideo.props.onError()
  await nextTick()
  button = view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-preview-toggle'),
    )
  assert.equal(button, undefined)
  assert.ok(
    view.nodes().some((node) => node.type === 'img' && node.props.src === '/media/fallback.jpg'),
  )

  // A separate active preview is stopped when the page becomes hidden.
  const visible = await mountArtwork({
    name: 'Visible preview',
    preview_video_url: '/media/visible.mp4',
  })
  context.after(() => visible.close())
  const visibleButton = visible
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-preview-toggle'),
    )
  const visibleVideo = visible.nodes().find((node) => node.type === 'video')
  visibleButton.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await nextTick()
  visible.hideDocument()
  await nextTick()
  assert.equal(visibleVideo.paused, true)
})

test('hiding the document cancels hover delay and prevents playback before and after the render tick', async (context) => {
  const view = await mountArtwork({
    name: 'Hidden preview',
    preview_video_url: '/media/hidden.mp4',
  })
  context.after(() => view.close())

  const root = view.nodes().find((node) => node.props?.class?.includes('public-template-artwork'))
  const button = view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-preview-toggle'),
    )
  const video = view.nodes().find((node) => node.type === 'video')

  root.props.onPointerenter({ pointerType: 'mouse' })
  await delay(80)
  view.hideDocument()
  await delay(330)
  assert.equal(video.playCount, 0)
  assert.equal(video.props.src, undefined)

  button.props.onClick({ preventDefault() {}, stopPropagation() {} })
  await nextTick()
  assert.equal(video.playCount, 0)
  assert.equal(video.props.src, undefined)

  view.setDocumentHidden(false, false)
  button.props.onClick({ preventDefault() {}, stopPropagation() {} })
  view.setDocumentHidden(true, false)
  await nextTick()
  await nextTick()
  assert.equal(video.playCount, 0)
  assert.equal(video.props.src, undefined)
})

test('preview observers and reduced-motion listeners follow a URL added after mount', async (context) => {
  const view = await mountArtwork({ name: 'Dynamic preview', preview_video_url: null }, 'catalog', {
    reducedMotion: false,
  })
  context.after(() => view.close())

  assert.deepEqual(view.observerState(), {
    count: 0,
    latestDisconnected: null,
    reducedMotionListenerCount: 0,
  })
  view.updatePreviewUrl('/media/dynamic.mp4')
  await nextTick()
  assert.equal(view.observerState().count, 1)
  assert.equal(view.observerState().reducedMotionListenerCount, 1)

  const root = view.nodes().find((node) => node.props?.class?.includes('public-template-artwork'))
  const video = view.nodes().find((node) => node.type === 'video')
  view.setReducedMotion(true)
  root.props.onPointerenter({ pointerType: 'mouse' })
  await delay(330)
  assert.equal(video.playCount, 0)

  view.setReducedMotion(false)
  root.props.onPointerenter({ pointerType: 'mouse' })
  await delay(330)
  await nextTick()
  assert.equal(video.playCount, 1)
  view.intersect(false)
  await nextTick()
  assert.equal(video.paused, true)
  assert.equal(video.props.src, undefined)

  view.updatePreviewUrl(null)
  await nextTick()
  assert.deepEqual(view.observerState(), {
    count: 1,
    latestDisconnected: true,
    reducedMotionListenerCount: 0,
  })
  assert.equal(
    view.nodes().some((node) => node.type === 'video'),
    false,
  )
})

test('unmounting cancels a pending hover and a missing preview URL changes nothing', async (context) => {
  const view = await mountArtwork({ name: 'No preview', cover: { url: '/media/static.jpg' } })
  context.after(() => view.close())

  assert.equal(
    view.nodes().some((node) => node.type === 'video'),
    false,
  )
  assert.equal(
    view.nodes().some((node) => node.type === 'button'),
    false,
  )

  const pending = await mountArtwork({ name: 'Pending', preview_video_url: '/media/pending.mp4' })
  const root = pending
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  const video = pending.nodes().find((node) => node.type === 'video')
  root.props.onPointerenter({ pointerType: 'mouse' })
  await pending.close()
  await delay(330)
  assert.equal(video.playCount, 0)
  assert.equal(video.props.src, undefined)
})

test('detail preview autoplays only when visible and exposes video enlargement after its first frame', async (context) => {
  const view = await mountArtwork(
    {
      name: 'Gift detail',
      cover: { url: '/media/gift-cover.jpg' },
      preview_video_url: '/media/gift-preview.mp4',
    },
    'detail',
  )
  context.after(() => view.close())
  await nextTick()
  await delay(0)

  let video = view.nodes().find((node) => node.type === 'video')
  assert.equal(video.props.src, '/media/gift-preview.mp4')
  assert.equal(video.props.preload, 'auto')
  assert.ok(Object.hasOwn(video.props, 'muted'))
  assert.ok(Object.hasOwn(video.props, 'playsinline'))
  assert.ok(Object.hasOwn(video.props, 'loop'))
  assert.equal(video.playCount, 1)

  const toggle = () =>
    view
      .nodes()
      .find((node) =>
        String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
      )
  const enlarge = () =>
    view
      .nodes()
      .find((node) =>
        String(node.props?.class || '').includes('public-template-artwork-detail-enlarge'),
      )
  assert.ok(['Pause video', 'Pausar video'].includes(toggle().props['aria-label']))
  assert.match(renderedText(enlarge()), /Enlarge image|Ampliar imagen/)
  assert.equal(
    view.nodes().some((node) => String(node.props?.class || '').includes('fullscreen')),
    false,
  )

  video.readyState = 2
  video.props.onLoadeddata()
  await nextTick()
  video = view.nodes().find((node) => node.type === 'video')
  assert.match(JSON.stringify(video.props.class), /is-visible/)
  assert.match(renderedText(enlarge()), /Enlarge video|Ampliar video/)
  assert.equal(toggle().props['aria-pressed'], true)
})

test('catalog and detail video previews resolve relative URLs against the API origin', async (context) => {
  const apiOrigin = 'https://api.example.test'
  const relativeVideoUrl = '/api/v1/public/templates/42/preview-video'
  const detail = await mountArtwork(
    { name: 'Gift detail', preview_video_url: relativeVideoUrl },
    'detail',
    { apiOrigin },
  )
  const catalog = await mountArtwork(
    { name: 'Gift catalog', preview_video_url: relativeVideoUrl },
    'catalog',
    { apiOrigin },
  )
  context.after(async () => {
    await catalog.close()
    await detail.close()
  })

  await nextTick()
  const detailVideo = detail.nodes().find((node) => node.type === 'video')
  assert.equal(detailVideo.props.src, `${apiOrigin}${relativeVideoUrl}`)

  const artwork = catalog
    .nodes()
    .find((node) => node.props?.class?.includes('public-template-artwork'))
  artwork.props.onPointerenter({ pointerType: 'mouse' })
  await delay(330)
  await nextTick()
  const catalogVideo = catalog.nodes().find((node) => node.type === 'video')
  assert.equal(catalogVideo.props.src, `${apiOrigin}${relativeVideoUrl}`)
})

test('detail preview keeps its fixed frame when the video source changes', async (context) => {
  const view = await mountArtwork(
    {
      name: 'Changing detail video',
      preview_video_url: '/media/first-preview.mp4',
    },
    'detail',
  )
  context.after(() => view.close())
  await nextTick()

  const artwork = () =>
    view
      .nodes()
      .find((node) => String(node.props?.class || '').includes('public-template-artwork--detail'))
  let video = view.nodes().find((node) => node.type === 'video')
  assert.equal(artwork().props.style, undefined)
  assert.equal(video.props.poster, undefined)
  assert.equal(video.props.onLoadedmetadata, undefined)

  view.updatePreviewUrl('/media/second-preview.mp4')
  await nextTick()
  assert.equal(video.props.src, '/media/second-preview.mp4')
  assert.equal(artwork().props.style, undefined)

  video = view.nodes().find((node) => node.type === 'video')
  assert.equal(video.props.onLoadedmetadata, undefined)
  await nextTick()
  assert.equal(artwork().props.style, undefined)
})

test('detail video CSS reserves a fixed 16:9 frame with a black letterbox background', async () => {
  const styles = await readFile(new URL('./public-template-artwork.css', import.meta.url), 'utf8')
  const frame = styles.match(/\.public-template-artwork--detail\s*\{([^}]+)\}/)?.[1] || ''
  const video = styles.match(/\.public-template-artwork-detail-video\s*\{([^}]+)\}/)?.[1] || ''

  assert.match(frame, /aspect-ratio:\s*16\s*\/\s*9/)
  assert.doesNotMatch(frame, /height\s*:/)
  assert.match(video, /background(?:-color)?\s*:\s*(?:#000(?:000)?|black)\b/i)
})

test('reduced motion and data saver retain the cover until a manual play request', async (context) => {
  const reduced = await mountArtwork(
    {
      name: 'Reduced',
      cover: { url: '/media/reduced.jpg' },
      preview_video_url: '/media/reduced.mp4',
    },
    'detail',
    { reducedMotion: true },
  )
  context.after(() => reduced.close())
  await nextTick()
  await delay(0)
  let video = reduced.nodes().find((node) => node.type === 'video')
  assert.equal(video.playCount, 0)
  assert.equal(video.props.preload, 'auto')
  const play = () =>
    reduced
      .nodes()
      .find((node) =>
        String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
      )
  play().props.onClick({ stopPropagation() {}, preventDefault() {} })
  await nextTick()
  assert.equal(video.playCount, 1)
  assert.equal(video.muted, true)
  await reduced.close()

  const saved = await mountArtwork(
    { name: 'Saver', cover: { url: '/media/saver.jpg' }, preview_video_url: '/media/saver.mp4' },
    'detail',
    { connection: { saveData: true, effectiveType: '4g' } },
  )
  context.after(() => saved.close())
  await nextTick()
  await delay(0)
  video = saved.nodes().find((node) => node.type === 'video')
  assert.equal(video.playCount, 0)
  assert.equal(video.props.preload, 'none')
  saved
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
    )
    .props.onClick({ stopPropagation() {}, preventDefault() {} })
  await nextTick()
  assert.equal(video.playCount, 1)
  assert.equal(video.muted, true)
})

test('an explicit pause survives visibility changes and only the play button resumes it', async (context) => {
  const view = await mountArtwork(
    { name: 'Pause', cover: { url: '/media/pause.jpg' }, preview_video_url: '/media/pause.mp4' },
    'detail',
  )
  context.after(() => view.close())
  await nextTick()
  await delay(0)
  const video = view.nodes().find((node) => node.type === 'video')
  const toggle = () =>
    view
      .nodes()
      .find((node) =>
        String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
      )

  toggle().props.onClick({ stopPropagation() {}, preventDefault() {} })
  await nextTick()
  assert.equal(video.paused, true)
  assert.equal(toggle().props['aria-pressed'], false)
  view.hideDocument()
  view.setDocumentHidden(false)
  await nextTick()
  assert.equal(video.playCount, 1)
  assert.equal(video.paused, true)

  toggle().props.onClick({ stopPropagation() {}, preventDefault() {} })
  await nextTick()
  assert.equal(video.playCount, 2)
  assert.equal(video.paused, false)
})

test('the video modal transfers position, exposes native controls, and resumes only prior playback', async (context) => {
  const view = await mountArtwork(
    {
      name: 'Modal gift',
      cover: { url: '/media/modal-cover.jpg' },
      preview_video_url: '/media/modal.mp4',
    },
    'detail',
  )
  context.after(() => view.close())
  await nextTick()
  await delay(0)
  const inlineVideo = view.nodes().find((node) => node.type === 'video')
  inlineVideo.readyState = 2
  inlineVideo.currentTime = 4.25
  inlineVideo.props.onLoadeddata()
  await nextTick()

  const enlarge = view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-detail-enlarge'),
    )
  enlarge.props.onClick({ currentTarget: enlarge })
  await nextTick()
  await nextTick()
  const dialog = view.nodes().find((node) => node.props?.role === 'dialog')
  const videoElements = view.nodes().filter((node) => node.type === 'video')
  const modalVideo = videoElements[0]
  assert.ok(dialog)
  assert.equal(videoElements.length, 1)
  assert.equal(modalVideo, inlineVideo)
  assert.equal(dialog.props['aria-modal'], 'true')
  assert.ok(['Video preview', 'Vista previa del video'].includes(dialog.props['aria-label']))
  assert.ok(['Video preview', 'Vista previa del video'].includes(dialog.props['data-header']))
  assert.equal(modalVideo.props.src, '/media/modal.mp4')
  assert.ok(Object.hasOwn(modalVideo.props, 'controls'))
  assert.equal(modalVideo.props.loop, false)
  assert.equal(modalVideo.props.muted, false)
  assert.equal(modalVideo.currentTime, 4.25)
  assert.equal(inlineVideo.paused, false)
  assert.equal(view.appRoot.inert, true)

  modalVideo.currentTime = 8.5
  dialog.children
    .find((node) => node.props?.['data-test-dialog-close'] !== undefined)
    .props.onClick()
  await nextTick()
  assert.equal(inlineVideo.currentTime, 8.5)
  assert.equal(inlineVideo.muted, true)
  assert.equal(inlineVideo.loop, true)
  assert.equal(inlineVideo.playCount, 2)
  await dialog.props.onAfterHide()
  await nextTick()
  assert.equal(inlineVideo.playCount, 3)
  assert.equal(view.appRoot.inert, false)
  assert.equal(enlarge.focused, true)
})

test('the detail frame timeout blocks automatic retries after visibility changes but allows manual retry', async (context) => {
  const view = await mountArtwork(
    { name: 'Slow video', cover: { url: '/media/slow.jpg' }, preview_video_url: '/media/slow.mp4' },
    'detail',
    { fakeFrameTimer: true },
  )
  context.after(() => view.close())
  await nextTick()
  await delay(0)
  const video = view.nodes().find((node) => node.type === 'video')
  const automaticPlayCount = video.playCount
  assert.equal(view.fireFrameTimeout(), true)
  await nextTick()
  assert.equal(video.paused, true)
  assert.match(
    renderedText(
      view
        .nodes()
        .find((node) =>
          String(node.props?.class || '').includes('public-template-artwork-detail-enlarge'),
        ),
    ),
    /Enlarge image|Ampliar imagen/,
  )

  view.intersect(false)
  view.intersect(true)
  await nextTick()
  await delay(0)
  assert.equal(video.playCount, automaticPlayCount)

  view.setDocumentHidden(true)
  view.setDocumentHidden(false)
  await nextTick()
  await delay(0)
  assert.equal(video.playCount, automaticPlayCount)
  assert.equal(video.paused, true)

  video.readyState = 2
  view
    .nodes()
    .find((node) =>
      String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
    )
    .props.onClick({ stopPropagation() {}, preventDefault() {} })
  await nextTick()
  assert.equal(video.paused, false)
  assert.match(
    renderedText(
      view
        .nodes()
        .find((node) =>
          String(node.props?.class || '').includes('public-template-artwork-detail-enlarge'),
        ),
    ),
    /Enlarge video|Ampliar video/,
  )
})

test('a definitive detail video error returns to the static cover without media controls', async (context) => {
  const view = await mountArtwork(
    {
      name: 'Broken video',
      cover: { url: '/media/static.jpg' },
      preview_video_url: '/media/broken.mp4',
    },
    'detail',
  )
  context.after(() => view.close())
  await nextTick()
  await delay(0)
  const artwork = () =>
    view
      .nodes()
      .find((node) => String(node.props?.class || '').includes('public-template-artwork--detail'))
  const video = view.nodes().find((node) => node.type === 'video')
  assert.equal(artwork().props.style, undefined)

  video.props.onError()
  await nextTick()

  assert.equal(artwork().props.style, undefined)
  assert.equal(
    view.nodes().some((node) => node.type === 'video'),
    false,
  )
  assert.equal(
    view
      .nodes()
      .some((node) =>
        String(node.props?.class || '').includes('public-template-artwork-detail-toggle'),
      ),
    false,
  )
  assert.ok(
    view.nodes().some((node) => node.type === 'img' && node.props.src === '/media/static.jpg'),
  )
  assert.match(
    renderedText(
      view
        .nodes()
        .find((node) =>
          String(node.props?.class || '').includes('public-template-artwork-detail-enlarge'),
        ),
    ),
    /Enlarge image|Ampliar imagen/,
  )
})
