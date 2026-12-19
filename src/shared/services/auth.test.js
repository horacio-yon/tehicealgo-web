import test from 'node:test'
import assert from 'node:assert/strict'
import { authService, safeLocalAuthRedirect } from './auth.js'

test('preserves a local checkout or customization return path and its query', () => {
  assert.equal(
    safeLocalAuthRedirect('/templates/42/checkout?product=pass', 'https://tehicealgo.test'),
    '/templates/42/checkout?product=pass',
  )
})

test('rejects external and malformed return paths', () => {
  for (const value of [
    'https://evil.example/steal',
    '//evil.example/steal',
    '/\\evil.example/steal',
    '/%2f%2fevil.example/steal',
    '/templates/42/checkout\\nLocation:https://evil.example',
  ]) {
    assert.equal(safeLocalAuthRedirect(value, 'https://tehicealgo.test'), null, value)
  }
})

test('builds the Google redirect URL with an encoded local return', () => {
  const returnTo = safeLocalAuthRedirect(
    '/editor/projects/42?mode=customize',
    'https://tehicealgo.test',
  )

  assert.equal(
    authService.googleRedirectUrl(returnTo),
    '/api/v1/auth/google/redirect?redirect=%2Feditor%2Fprojects%2F42%3Fmode%3Dcustomize',
  )
})

test('starts explicit Google linking with the existing CSRF-protected API client', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=link-csrf-token' }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    return new Response(
      JSON.stringify({ redirect_url: 'https://accounts.google.com/o/oauth2/auth?state=test' }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )
  }

  try {
    assert.deepEqual(await authService.googleLink(), {
      redirect_url: 'https://accounts.google.com/o/oauth2/auth?state=test',
    })
    assert.equal(calls[1].url, '/api/v1/account/google/link')
    assert.equal(calls[1].options.method, 'POST')
    assert.equal(calls[1].options.headers['X-XSRF-TOKEN'], 'link-csrf-token')
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})

test('sends and verifies a Google-link email code with CSRF protection', async () => {
  const originalFetch = globalThis.fetch
  const originalDocument = globalThis.document
  const calls = []
  globalThis.document = { cookie: 'XSRF-TOKEN=link-code-csrf' }
  globalThis.fetch = async (url, options = {}) => {
    calls.push({ url, options })
    if (url === '/sanctum/csrf-cookie') return new Response(null, { status: 204 })
    return new Response(JSON.stringify({ verified: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  try {
    await authService.sendGoogleLinkEmailCode()
    await authService.verifyGoogleLinkEmailCode({ code: '135790' })

    const requests = calls.filter((call) => call.url !== '/sanctum/csrf-cookie')
    assert.deepEqual(
      requests.map((call) => [call.url, call.options.method]),
      [
        ['/api/v1/account/google/link/email-code', 'POST'],
        ['/api/v1/account/google/link/email-code/verify', 'POST'],
      ],
    )
    assert.equal(requests[0].options.headers['X-XSRF-TOKEN'], 'link-code-csrf')
    assert.equal(requests[1].options.headers['X-XSRF-TOKEN'], 'link-code-csrf')
    assert.equal(requests[1].options.body, JSON.stringify({ code: '135790' }))
  } finally {
    globalThis.fetch = originalFetch
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
})
