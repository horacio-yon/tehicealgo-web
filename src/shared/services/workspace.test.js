import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia, setActivePinia } from 'pinia'
import {
  isolatedPreviewUrl,
  workspaceService,
  workspaceTemplatePreviewMode,
} from '@/shared/services/workspace.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { useAuthStore } from '@/shared/stores/auth.js'

const token = 'a'.repeat(64)
test('workspace previews preserve free and owned project previews while restricting premium templates', () => {
  assert.equal(
    workspaceTemplatePreviewMode({ is_premium: false, rights: { preview: true } }),
    'interactive',
  )
  assert.equal(
    workspaceTemplatePreviewMode({ is_premium: true, rights: { preview: true } }),
    'interactive',
  )
  assert.equal(
    workspaceTemplatePreviewMode({
      is_premium: true,
      rights: { preview: false },
      preview_video_url: '/api/v1/public/templates/premium/preview-video/video-token',
    }),
    'video',
  )
  assert.equal(
    workspaceTemplatePreviewMode({ is_premium: true, rights: { preview: false } }),
    'cover',
  )
  assert.equal(workspaceTemplatePreviewMode({ is_premium: true }, true), 'interactive')
})

test('purchase activity accepts a target template filter', async (context) => {
  let requestPath
  context.mock.method(globalThis, 'fetch', async (path) => {
    requestPath = path
    return Response.json({ data: [] })
  })

  await workspaceService.activity('purchases', 1, '27')

  assert.equal(requestPath, '/api/v1/account/purchases?page=1&template_id=27')
})

test('loads persistent payment attempts through a read-only workspace request', async (context) => {
  let requestPath
  let requestOptions
  context.mock.method(globalThis, 'fetch', async (path, options) => {
    requestPath = path
    requestOptions = options
    return Response.json({ data: [] })
  })

  await workspaceService.paymentAttempts()

  assert.equal(requestPath, '/api/v1/account/payment-attempts')
  assert.equal(requestOptions.method, 'GET')
  assert.equal(requestOptions.body, undefined)
})

test('accepts only capability URLs on the configured isolated preview origin', () => {
  const url = 'http://127.0.0.1:8001/preview/' + token + '/index.html'
  assert.equal(isolatedPreviewUrl(url, 'http://127.0.0.1:8001', 'http://localhost:5173'), url)
  for (const unsafe of [
    'javascript:alert(1)',
    'https://attacker.example/preview/' + token + '/index.html',
    'http://user:password@127.0.0.1:8001/preview/' + token + '/index.html',
    'http://127.0.0.1:8001/api/v1/account/me',
  ])
    assert.throws(() =>
      isolatedPreviewUrl(unsafe, 'http://127.0.0.1:8001', 'http://localhost:5173'),
    )
  assert.throws(() =>
    isolatedPreviewUrl(
      'http://localhost:8001/preview/' + token + '/index.html',
      'http://localhost:8001',
      'http://localhost:5173',
    ),
  )
})

test('discards an old overview response after the session has been cleared', async (context) => {
  setActivePinia(createPinia())
  let resolve
  context.mock.method(
    workspaceService,
    'overview',
    () =>
      new Promise((done) => {
        resolve = done
      }),
  )
  const store = useWorkspaceStore(),
    auth = useAuthStore()
  auth.user = { id: 1 }
  const pending = store.refresh()
  auth.expire()
  resolve({ data: { profile: { name: 'Previous user' } } })
  await pending
  assert.equal(store.overview, null)
  assert.equal(auth.user, null)
  assert.equal(store.loading, false)
})
