import { afterEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { ApiError } from '@/core/api.js'
import {
  getGuestDeviceId,
  guestService,
  secondsUntil,
  storeGuestClaimToken,
} from '@/shared/services/guest.js'

const originalFetch = globalThis.fetch
const originalDocument = globalThis.document
const originalLocalStorage = globalThis.localStorage
const originalSessionStorage = globalThis.sessionStorage
const originalCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto')
function fakeStorage() {
  const values = new Map()
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  }
}

afterEach(() => {
  globalThis.fetch = originalFetch
  for (const [key, value] of [
    ['document', originalDocument],
    ['localStorage', originalLocalStorage],
    ['sessionStorage', originalSessionStorage],
  ]) {
    if (value === undefined) delete globalThis[key]
    else globalThis[key] = value
  }
  if (originalCrypto) Object.defineProperty(globalThis, 'crypto', originalCrypto)
  else delete globalThis.crypto
})

test('guest device id fallback remains valid when Web Crypto is unavailable', async () => {
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined })
  globalThis.localStorage = fakeStorage()
  const { getGuestDeviceId: getFallbackDeviceId } =
    await import('@/shared/services/guest.js?without-web-crypto')

  const id = getFallbackDeviceId()

  assert.match(id, /^[A-Za-z0-9-]{20,80}$/)
  assert.notEqual(id, 'device-')
  assert.equal(globalThis.localStorage.getItem('manage-template.guest-device-id'), id)
})

test('guest countdown reaches zero exactly at the server expiry instant', () => {
  const expiresAt = '2026-11-18T12:00:00.000Z'
  const expiry = Date.parse(expiresAt)

  assert.equal(secondsUntil(expiresAt, expiry - 1001), 2)
  assert.equal(secondsUntil(expiresAt, expiry - 1000), 1)
  assert.equal(secondsUntil(expiresAt, expiry - 1), 1)
  assert.equal(secondsUntil(expiresAt, expiry), 0)
  assert.equal(secondsUntil(expiresAt, expiry + 1), 0)
  assert.equal(secondsUntil(expiresAt, expiry - 1, -999), 1)
  assert.equal(secondsUntil('not-a-date', expiry), null)
})

test('guest creation sends its device id and stores the recovery token returned by the server', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.localStorage = fakeStorage()
  globalThis.sessionStorage = fakeStorage()
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ data: { id: 44 }, claim_token: 'b'.repeat(64) }, { status: 201 })
  }

  const response = await guestService.create(7, 'A gift')

  assert.equal(calls[1].path, '/api/v1/guest/templates/7/projects')
  assert.match(calls[1].options.headers['X-Guest-Device'], /^[\w-]{36}$/)
  assert.equal(response.data.id, 44)
  assert.equal(globalThis.localStorage.getItem('manage-template.guest-claim-token'), 'b'.repeat(64))
  assert.equal(globalThis.sessionStorage.getItem('manage-template.guest-recovery-notice'), '1')
})

test('claim posts only the selected project id with the protected token', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.localStorage = fakeStorage()
  globalThis.sessionStorage = fakeStorage()
  storeGuestClaimToken('c'.repeat(64))
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    return calls.length === 1
      ? new Response(null, { status: 204 })
      : Response.json({ data: { claimed: true } })
  }

  await guestService.claim(44)

  assert.equal(calls[1].path, '/api/v1/guest/claim')
  assert.deepEqual(JSON.parse(calls[1].options.body), {
    project_id: 44,
    claim_token: 'c'.repeat(64),
  })
})

test('all guest project requests carry the session device header', async () => {
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=csrf-token' }
  globalThis.localStorage = fakeStorage()
  globalThis.sessionStorage = fakeStorage()
  storeGuestClaimToken('d'.repeat(64))
  globalThis.fetch = async (path, options) => {
    calls.push({ path, options })
    if (path === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    if (options.method === 'DELETE') return new Response(null, { status: 204 })
    if (path.endsWith('/session/recover'))
      return Response.json({ data: { recovered: true }, claim_token: 'e'.repeat(64) })
    return Response.json({ data: { id: 9, path: 'uploads/photo.webp' } })
  }

  await guestService.project(9)
  await guestService.recover()
  await guestService.save(9, { expected_revision: 1 })
  await guestService.uploadImage(9, new Blob(['image bytes'], { type: 'image/webp' }))
  await guestService.publish(9, { expected_revision: 1, subdomain: 'gift' })
  await guestService.unpublish(9)

  const sessionRequests = calls.filter((call) => call.path !== '/sanctum/csrf-cookie')
  assert.deepEqual(
    sessionRequests.map(({ path, options }) => [options.method || 'GET', path]),
    [
      ['GET', '/api/v1/guest/projects/9'],
      ['POST', '/api/v1/guest/session/recover'],
      ['PUT', '/api/v1/guest/projects/9'],
      ['POST', '/api/v1/guest/projects/9/images'],
      ['PUT', '/api/v1/guest/projects/9/publication'],
      ['DELETE', '/api/v1/guest/projects/9/publication'],
    ],
  )
  for (const { options } of sessionRequests) {
    assert.equal(options.headers['X-Guest-Device'], getGuestDeviceId())
  }
})

test('private guest template covers are fetched as image blobs with the guest device header', async () => {
  const requests = []
  globalThis.localStorage = fakeStorage()
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options })
    return new Response(new Blob(['cover'], { type: 'image/webp' }), {
      headers: { 'Content-Type': 'image/webp' },
    })
  }

  const path = '/api/v1/guest/projects/9/template-cover/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  const cover = await guestService.templateCover(path)

  assert.equal(cover.type, 'image/webp')
  assert.equal(requests[0].url, path)
  assert.equal(requests[0].options.credentials, 'include')
  assert.equal(requests[0].options.headers.Accept, 'image/*')
  assert.equal(requests[0].options.headers['X-Guest-Device'], getGuestDeviceId())
})

test('guest template cover requests reject unrelated paths before sending a request', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return new Response(null, { status: 200 })
  }

  await assert.rejects(
    guestService.templateCover('/api/v1/public/templates/example/cover/token'),
    (error) => error instanceof ApiError && error.status === 422,
  )
  assert.equal(calls, 0)
})

test('recovery rejects an invalid token before sending a request', async () => {
  let calls = 0
  globalThis.fetch = async () => {
    calls++
    return Response.json({})
  }

  await assert.rejects(
    guestService.recover('short'),
    (error) => error instanceof ApiError && error.status === 422,
  )
  assert.equal(calls, 0)
})

test('guest editor has a narrow-screen layout and respects reduced motion', () => {
  const css = readFileSync(new URL('../styles/workspace.css', import.meta.url), 'utf8')

  assert.match(css, /@media\s*\(\s*max-width:\s*650px\s*\)/)
  assert.match(
    css,
    /\.guest-editor-actions\s*\{\s*width:\s*100%;\s*display:\s*grid;\s*grid-template-columns:\s*1fr 1fr;\s*\}/,
  )
  assert.match(css, /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\).*?\.guest-editor/s)
})
