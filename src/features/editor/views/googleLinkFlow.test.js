import assert from 'node:assert/strict'
import test from 'node:test'
import { startGoogleLinkFlow, verifyGoogleLinkEmailCode } from './googleLinkFlow.js'

test('requests a session-bound email code when Google linking needs fresh email proof', async () => {
  const calls = []
  const requiresProof = new Error('Email proof required')
  requiresProof.data = { error: 'email_control_required' }
  const service = {
    googleLink: async () => {
      calls.push('link')
      throw requiresProof
    },
    sendGoogleLinkEmailCode: async () => {
      calls.push('send-code')
      return { delivery_status: 'sent' }
    },
  }

  assert.deepEqual(await startGoogleLinkFlow(service), {
    status: 'email_confirmation_required',
    delivery: { delivery_status: 'sent' },
  })
  assert.deepEqual(calls, ['link', 'send-code'])
})

test('valid OTP completes confirmation and starts the Google OAuth link', async () => {
  const calls = []
  const service = {
    verifyGoogleLinkEmailCode: async (body) => {
      calls.push(['verify', body.code])
      return { verified: true }
    },
    googleLink: async () => {
      calls.push(['link'])
      return { redirect_url: 'https://accounts.google.com/o/oauth2/auth?state=test' }
    },
  }

  assert.deepEqual(await verifyGoogleLinkEmailCode('135790', service), {
    status: 'authorized',
    redirectUrl: 'https://accounts.google.com/o/oauth2/auth?state=test',
  })
  assert.deepEqual(calls, [['verify', '135790'], ['link']])
})

test('keeps an incorrect OTP error and does not start OAuth', async () => {
  let linkStarted = false
  const failure = new Error('Incorrect code')
  failure.data = { error: 'invalid_verification_code' }
  const service = {
    verifyGoogleLinkEmailCode: async () => {
      throw failure
    },
    googleLink: async () => {
      linkStarted = true
    },
  }

  await assert.rejects(verifyGoogleLinkEmailCode('000000', service), (error) => error === failure)
  assert.equal(linkStarted, false)
})

test('keeps an expired OTP error and does not start OAuth', async () => {
  let linkStarted = false
  const failure = new Error('Expired code')
  failure.data = { error: 'verification_code_expired' }
  const service = {
    verifyGoogleLinkEmailCode: async () => {
      throw failure
    },
    googleLink: async () => {
      linkStarted = true
    },
  }

  await assert.rejects(verifyGoogleLinkEmailCode('000000', service), (error) => error === failure)
  assert.equal(linkStarted, false)
})
