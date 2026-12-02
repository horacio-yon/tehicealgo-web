import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { sessionGuard } from '@/core/navigation.js'

function makeRouter(auth) {
  const component = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component, meta: {} },
      { path: '/login', component, meta: { guestOnly: true } },
      { path: '/dashboard', component, meta: { requiresAuth: true } },
      { path: '/admin', component, meta: { requiresAuth: true, admin: true } },
      { path: '/admin/templates', component, meta: { requiresAuth: true, admin: true } },
      { path: '/editor/projects/:id', component, meta: { requiresAuth: true } },
    ],
  })
  router.beforeEach((to) => sessionGuard(to, auth))
  return router
}

test('restores an admin session once and redirects login to the admin home without hashes', async (context) => {
  let requests = 0
  context.mock.method(globalThis, 'fetch', async () => {
    requests++
    return Response.json({
      data: { id: 1, name: 'Admin', permissions: { manage_templates: true } },
    })
  })
  setActivePinia(createPinia())
  const auth = useAuthStore(),
    router = makeRouter(auth)
  await router.push('/login')
  assert.equal(router.currentRoute.value.fullPath, '/admin')
  await router.push('/admin/templates')
  assert.equal(router.currentRoute.value.path, '/admin/templates')
  assert.equal(requests, 1)
})

test('sends an unauthenticated deep link to login and preserves the requested path', async (context) => {
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ message: 'Unauthenticated.' }, { status: 401 }),
  )
  setActivePinia(createPinia())
  const router = makeRouter(useAuthStore())
  await router.push('/admin/templates')
  assert.equal(router.currentRoute.value.path, '/login')
  assert.equal(router.currentRoute.value.query.redirect, '/admin/templates')
})

test('keeps a customer session out of administrative routes', async (context) => {
  context.mock.method(globalThis, 'fetch', async () =>
    Response.json({ data: { id: 2, permissions: { manage_templates: false } } }),
  )
  setActivePinia(createPinia())
  const router = makeRouter(useAuthStore())
  await router.push('/admin/templates')
  assert.equal(router.currentRoute.value.path, '/dashboard')
  await router.push('/editor/projects/12')
  assert.equal(router.currentRoute.value.path, '/editor/projects/12')
})

test('public routes start session restoration without waiting for it', async () => {
  let bootstrapCalls = 0
  const auth = {
    user: null,
    canManageTemplates: false,
    bootstrap: () => {
      bootstrapCalls++
      return new Promise(() => {})
    },
  }
  const router = makeRouter(auth)

  await router.push('/')
  assert.equal(router.currentRoute.value.path, '/')
  assert.equal(bootstrapCalls, 1)
})
