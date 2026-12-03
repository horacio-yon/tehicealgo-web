const sdkUrl = 'https://sdk.mercadopago.com/js/v2'
let sdkPromise

export function isMercadoPagoTestPublicKey(value) {
  return typeof value === 'string' && /^TEST-[A-Za-z0-9_-]{8,}$/.test(value)
}

export function normalizeYapePhone(value) {
  return typeof value === 'string' ? value.replace(/\D/g, '') : ''
}

export function normalizeYapeOtp(value) {
  return typeof value === 'string' ? value.replace(/\D/g, '') : ''
}

export function loadMercadoPagoSdk(
  documentRef = globalThis.document,
  windowRef = globalThis.window,
) {
  if (typeof windowRef?.MercadoPago === 'function') return Promise.resolve(windowRef.MercadoPago)
  if (!documentRef?.createElement || !documentRef?.head)
    return Promise.reject(new Error('Mercado Pago Yape SDK is unavailable.'))
  if (sdkPromise) return sdkPromise

  sdkPromise = new Promise((resolve, reject) => {
    const script = documentRef.createElement('script')
    script.src = sdkUrl
    script.async = true
    script.onload = () => {
      if (typeof windowRef?.MercadoPago === 'function') resolve(windowRef.MercadoPago)
      else reject(new Error('Mercado Pago Yape SDK did not load.'))
    }
    script.onerror = () => reject(new Error('Mercado Pago Yape SDK could not be loaded.'))
    documentRef.head.append(script)
  }).catch((error) => {
    sdkPromise = null
    throw error
  })

  return sdkPromise
}

/**
 * Generates a single-use Yape token via MercadoPago.js without retaining or logging phone/OTP data.
 */
export async function createMercadoPagoYapeToken({
  publicKey,
  phoneNumber,
  otp,
  language = 'es',
  isContextCurrent = () => true,
  loadSdk = () => loadMercadoPagoSdk(),
}) {
  if (!isMercadoPagoTestPublicKey(publicKey))
    throw new Error('A local Mercado Pago sandbox public key is required for Yape.')

  const normalizedPhone = normalizeYapePhone(phoneNumber)
  const normalizedOtp = normalizeYapeOtp(otp)
  if (!/^[0-9]{9}$/.test(normalizedPhone))
    throw new Error('Enter a valid 9-digit Yape mobile number.')
  if (!/^[0-9]{6}$/.test(normalizedOtp))
    throw new Error('Enter the 6-digit approval code from your Yape app.')

  const MercadoPagoConstructor = await loadSdk()
  if (!isContextCurrent()) return null

  const mp = new MercadoPagoConstructor(publicKey, {
    locale: language === 'en' ? 'en-US' : 'es-PE',
  })
  const yape = mp.yape({ otp: normalizedOtp, phoneNumber: normalizedPhone })

  let result
  try {
    result = await yape.create()
  } catch {
    throw new Error(
      'Mercado Pago could not validate the Yape code. Check your details and try again.',
    )
  }

  const tokenId = typeof result?.id === 'string' ? result.id : ''
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(tokenId))
    throw new Error('Mercado Pago did not return a valid Yape token.')

  return tokenId
}
