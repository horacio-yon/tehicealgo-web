import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { api, ApiError } from '../src/services/api.js'

const originalFetch = globalThis.fetch
const originalDocument = globalThis.document
afterEach(() => {
  globalThis.fetch = originalFetch
  if (originalDocument === undefined) delete globalThis.document
  else globalThis.document = originalDocument
})

test('obtains CSRF and sends decoded XSRF with credentials without a bearer token', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=abc%3D; other=value' }
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ data: { id: 1 } })
  }

  const response = await api('/api/v1/auth/login', {
    method: 'POST',
    body: { email: 'a@example.com', password: 'secret' },
  })

  assert.equal(response.data.id, 1)
  assert.equal(calls[0].path, '/sanctum/csrf-cookie')
  assert.equal(calls[1].options.credentials, 'include')
  assert.equal(calls[1].options.headers['X-XSRF-TOKEN'], 'abc=')
  assert.equal(calls[1].options.headers.Authorization, undefined)
  assert.equal(JSON.parse(calls[1].options.body).email, 'a@example.com')
})

test('does not send a mutation when the CSRF cookie is unavailable', async () => {
  let calls = 0
  globalThis.document = { cookie: '' }
  globalThis.fetch = async () => {
    calls++
    return new Response(null, { status: 204 })
  }

  await assert.rejects(
    api('/api/v1/auth/logout', { method: 'POST' }),
    (error) => error instanceof ApiError && error.status === 419,
  )
  assert.equal(calls, 1)
})

test('preserves backend validation errors', async () => {
  globalThis.fetch = async () =>
    Response.json(
      { message: 'Invalid input.', errors: { email: ['Invalid email.'] } },
      { status: 422 },
    )

  await assert.rejects(api('/api/v1/auth/me'), (error) => {
    assert.equal(error.status, 422)
    assert.deepEqual(error.errors, { email: ['Invalid email.'] })
    return true
  })
})

test('returns null for a successful empty response', async () => {
  globalThis.fetch = async () => new Response(null, { status: 204 })

  assert.equal(await api('/example'), null)
})

test('uploads multipart files with CSRF while preserving the browser-generated boundary', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=file-token' }
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ data: { number: 1 } })
  }
  const body = new FormData()
  body.append('archive', new Blob(['zip bytes']), 'project.zip')
  await api('/api/v1/admin/templates/1/versions', { method: 'POST', body })
  assert.equal(calls[1].options.body, body)
  assert.equal(calls[1].options.headers['Content-Type'], undefined)
  assert.equal(calls[1].options.headers['X-XSRF-TOKEN'], 'file-token')
  assert.equal(calls[1].options.headers.Authorization, undefined)
})

test('preserves caller headers when adding the CSRF token', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ data: { recovered: true } })
  }

  await api('/api/v1/guest/session/recover', {
    method: 'POST',
    body: { claim_token: 'a'.repeat(64) },
    headers: { 'X-Guest-Device': 'device-12345678-1234-4234-8234-123456789abc' },
  })

  assert.equal(
    calls[1].options.headers['X-Guest-Device'],
    'device-12345678-1234-4234-8234-123456789abc',
  )
  assert.equal(calls[1].options.headers['X-XSRF-TOKEN'], 'csrf-token')
})
