import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createRenderer, h, nextTick, reactive } from 'vue'
import { i18n } from '@/core/i18n.js'

async function mountArtwork(template, variant = 'catalog') {
  const sourceUrl = new URL('./PublicTemplateArtwork.vue', import.meta.url)
  const moduleUrl = new URL(`./.artwork-${randomUUID()}.mjs`, import.meta.url)
  const source = (await readFile(sourceUrl, 'utf8')).replace(
    "import Dialog from 'primevue/dialog'",
    "import { Dialog } from '../../../../tests/vue-component-stubs.js'",
  )
  const { descriptor } = parse(source)
  await writeFile(
    moduleUrl,
    compileScript(descriptor, { id: 'public-template-artwork', inlineTemplate: true }).content,
  )

  try {
    const { default: Component } = await import(moduleUrl.href)
    const renderer = createRenderer({
      createElement(type) {
        const node = { type, props: {}, children: [], text: '' }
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
      async close() {
        app.unmount()
        await unlink(moduleUrl)
      },
    }
  } catch (error) {
    await unlink(moduleUrl)
    throw error
  }
}

test('template art prioritizes the manual cover, then the generated thumbnail, then fallback', async (context) => {
  const view = await mountArtwork({
    name: 'Studio',
    cover: { url: '/api/v1/templates/studio/cover/cover-token' },
    thumbnail: { status: 'ready', url: '/api/v1/templates/studio/thumbnail/4?v=5' },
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
      cover: { url: '/api/v1/templates/studio/cover/cover-token' },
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
