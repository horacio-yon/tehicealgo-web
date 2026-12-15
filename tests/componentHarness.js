import { randomUUID } from 'node:crypto'
import { readFile, unlink, writeFile } from 'node:fs/promises'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createRenderer, h, reactive } from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { i18n } from '@/core/i18n.js'

export async function mountCheckout(props) {
  const sourceUrl = new URL(
    '../src/features/landing/components/HostedCheckout.vue',
    import.meta.url,
  )
  const moduleUrl = new URL(
    `../src/features/landing/components/.hosted-${randomUUID()}.mjs`,
    import.meta.url,
  )
  const source = (await readFile(sourceUrl, 'utf8'))
    .replace(
      "import Button from 'primevue/button'",
      "import { Button } from '../../../../tests/vue-component-stubs.js'",
    )
    .replace(
      "import Message from 'primevue/message'",
      "import { Message } from '../../../../tests/vue-component-stubs.js'",
    )
    .replace(
      "import PurchaseLegalNotice from './PurchaseLegalNotice.vue'",
      "import { PurchaseLegalNotice } from '../../../../tests/vue-component-stubs.js'",
    )
  const { descriptor } = parse(source)
  await writeFile(
    moduleUrl,
    compileScript(descriptor, { id: 'hosted-behavior', inlineTemplate: true }).content,
  )
  try {
    const { default: Component } = await import(moduleUrl.href)
    const renderer = createRenderer({
      createElement: (type) => {
        const node = {
          type,
          props: {},
          children: [],
          text: '',
          addEventListener() {},
          removeEventListener() {},
        }
        if (type === 'select') {
          Object.defineProperty(node, 'options', {
            get() {
              return this.children.filter((child) => child.type === 'option')
            },
          })
        }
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
        if (key === 'value') node.value = value
      },
      insert: (node, parent, anchor) => {
        node.parent = parent
        if (anchor) parent.children.splice(parent.children.indexOf(anchor), 0, node)
        else parent.children.push(node)
      },
      remove: (node) => {
        const i = node.parent?.children.indexOf(node) ?? -1
        if (i >= 0) node.parent.children.splice(i, 1)
        node.parent = null
      },
      parentNode: (node) => node.parent,
      nextSibling: (node) => node.parent?.children[node.parent.children.indexOf(node) + 1] || null,
    })
    const root = { children: [] }
    const state = reactive(props)
    const pinia = createPinia()
    const auth = useAuthStore(pinia)
    auth.user = { id: 1 }
    const app = renderer.createApp({ render: () => h(Component, state) })
    app.use(pinia)
    app.use(i18n)
    app.use(
      createRouter({
        history: createMemoryHistory(),
        routes: [{ path: '/:pathMatch(.*)*', component: { render: () => null } }],
      }),
    )
    app.mount(root)
    return {
      auth,
      props: state,
      nodes() {
        const nodes = []
        const visit = (node) => {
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
