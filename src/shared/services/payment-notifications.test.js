import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { i18n } from '@/core/i18n.js'
import { paymentNotificationService } from './payment-notifications.js'

const originalFetch = globalThis.fetch
const originalDocument = globalThis.document
const originalLocale = i18n.global.locale.value

afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
  i18n.global.locale.value = originalLocale
})

test('loads a paginated user notification feed without caching', async () => {
  i18n.global.locale.value = 'en'
  let request
  globalThis.fetch = async (path, options) => {
    request = { path, options }
    return Response.json({ data: [], unread_count: 2, meta: { current_page: 2 } })
  }

  const result = await paymentNotificationService.list({ page: 2, perPage: 5 })

  assert.equal(request.path, '/api/v1/account/notifications?page=2&per_page=5')
  assert.equal(request.options.cache, 'no-store')
  assert.equal(request.options.headers['Accept-Language'], 'en')
  assert.equal(result.unread_count, 2)
})

test('marks admin notices with the permission-scoped endpoint', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=notification-csrf' }
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ unread_count: 1 })
  }

  const result = await paymentNotificationService.markRead(
    '3f7eddf9-7003-4ae5-9c92-9a1baedc37ef',
    true,
  )

  assert.equal(calls[0].path, '/sanctum/csrf-cookie')
  assert.equal(
    calls[1].path,
    '/api/v1/admin/payment-notifications/3f7eddf9-7003-4ae5-9c92-9a1baedc37ef/read',
  )
  assert.equal(calls[1].options.method, 'PATCH')
  assert.equal(calls[1].options.headers['X-XSRF-TOKEN'], 'notification-csrf')
  assert.equal(result.unread_count, 1)
})
