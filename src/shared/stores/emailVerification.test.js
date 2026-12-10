import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { useEmailVerificationStore } from './emailVerification.js'

test('enables resend when the server cooldown ends even if delivery is still pending', () => {
  setActivePinia(createPinia())

  const verification = useEmailVerificationStore()
  verification.applyStatus({ delivery_status: 'pending', retry_after_seconds: 60 })
  assert.equal(verification.canResend, false)

  verification.applyStatus({ delivery_status: 'pending', retry_after_seconds: 0 })
  assert.equal(verification.canResend, true)
})
