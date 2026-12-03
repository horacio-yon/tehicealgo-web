import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createMercadoPagoYapeToken,
  isMercadoPagoTestPublicKey,
  normalizeYapeOtp,
  normalizeYapePhone,
} from './mercadoPagoYape.js'

test('validates Mercado Pago sandbox public keys and normalizes Yape phone/OTP', () => {
  assert.equal(isMercadoPagoTestPublicKey(''), false)
  assert.equal(isMercadoPagoTestPublicKey('APP_USR-live-key'), false)
  assert.equal(isMercadoPagoTestPublicKey('TEST-12345678-abcd'), true)
  assert.equal(normalizeYapePhone('999-888-777'), '999888777')
  assert.equal(normalizeYapeOtp('12 34 56'), '123456')
})

test('generates a single-use Yape token via MercadoPago.js without leaking raw SDK errors', async () => {
  let receivedOptions = null
  let receivedLocale = null
  const token = await createMercadoPagoYapeToken({
    publicKey: 'TEST-12345678-abcd',
    phoneNumber: '111111111',
    otp: '123456',
    language: 'es',
    loadSdk: async () =>
      class FakeMercadoPago {
        constructor(key, options) {
          assert.equal(key, 'TEST-12345678-abcd')
          receivedLocale = options.locale
        }
        yape(options) {
          receivedOptions = options
          return {
            async create() {
              return { id: 'ff8080814c11e237014c1ff593b57b4d' }
            },
          }
        }
      },
  })

  assert.equal(receivedLocale, 'es-PE')
  assert.deepEqual(receivedOptions, { otp: '123456', phoneNumber: '111111111' })
  assert.equal(token, 'ff8080814c11e237014c1ff593b57b4d')

  await assert.rejects(
    () =>
      createMercadoPagoYapeToken({
        publicKey: 'TEST-12345678-abcd',
        phoneNumber: '111111111',
        otp: '123456',
        loadSdk: async () =>
          class FailingMercadoPago {
            yape() {
              return {
                async create() {
                  throw new Error('sensitive_otp_123456_debug_payload')
                },
              }
            }
          },
      }),
    (error) => {
      assert.doesNotMatch(error.message, /123456|sensitive/)
      return true
    },
  )
})
