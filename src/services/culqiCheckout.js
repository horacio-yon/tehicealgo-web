const checkoutScriptUrl = 'https://js.culqi.com/checkout-js'
let checkoutScriptPromise

export function isCulqiTestPublicKey(value) {
  return typeof value === 'string' && /^pk_test_[A-Za-z0-9_-]+$/.test(value)
}

export function loadCulqiCheckout(
  documentRef = globalThis.document,
  windowRef = globalThis.window,
) {
  if (typeof windowRef?.CulqiCheckout === 'function')
    return Promise.resolve(windowRef.CulqiCheckout)
  if (!documentRef?.createElement || !documentRef?.head)
    return Promise.reject(new Error('Culqi Checkout is unavailable.'))
  if (checkoutScriptPromise) return checkoutScriptPromise

  checkoutScriptPromise = new Promise((resolve, reject) => {
    const script = documentRef.createElement('script')
    script.src = checkoutScriptUrl
    script.async = true
    script.onload = () => {
      if (typeof windowRef?.CulqiCheckout === 'function') resolve(windowRef.CulqiCheckout)
      else reject(new Error('Culqi Checkout did not load.'))
    }
    script.onerror = () => reject(new Error('Culqi Checkout could not be loaded.'))
    documentRef.head.append(script)
  }).catch((error) => {
    checkoutScriptPromise = null
    throw error
  })

  return checkoutScriptPromise
}

/** Opens Culqi's hosted card form; the Laravel endpoint remains authoritative for the charge amount. */
export async function openCulqiCardCheckout({
  publicKey,
  price,
  language,
  onToken,
  onError,
  isContextCurrent = () => true,
}) {
  if (!isCulqiTestPublicKey(publicKey))
    throw new Error('A local Culqi test public key is required.')
  if (
    !Number.isSafeInteger(price?.amount_minor) ||
    price.amount_minor < 1 ||
    price.currency !== 'PEN'
  ) {
    throw new Error('This card checkout price is not supported.')
  }

  const CulqiCheckout = await loadCulqiCheckout()
  const checkout = new CulqiCheckout(publicKey, {
    settings: {
      title: 'Manage Template',
      currency: price.currency,
      amount: price.amount_minor,
    },
    options: {
      lang: language === 'en' ? 'en' : 'es',
      installments: false,
      modal: true,
      paymentMethods: {
        tarjeta: true,
        yape: false,
        billetera: false,
        bancaMovil: false,
        agente: false,
        cuotealo: false,
      },
      paymentMethodsSort: ['tarjeta'],
    },
  })

  checkout.culqi = () => {
    const tokenId = checkout.token?.id
    checkout.close?.()

    if (typeof tokenId === 'string' && /^tkn_test_[A-Za-z0-9_-]+$/.test(tokenId)) {
      onToken(tokenId)
      return
    }

    // Never forward the provider's full error payload to the UI or application logs.
    onError?.('Culqi did not return a valid card token.')
  }

  if (!isContextCurrent()) return null
  checkout.open()
  return checkout
}

/** Opens the backend-created Culqi order in the hosted wallet/QR flow. */
export async function openCulqiOrderCheckout({
  publicKey,
  orderId,
  price,
  language,
  onStatusCheck,
  isContextCurrent = () => true,
}) {
  if (!isCulqiTestPublicKey(publicKey))
    throw new Error('A local Culqi test public key is required.')
  if (
    typeof orderId !== 'string' ||
    !/^ord_test_[A-Za-z0-9_-]{1,64}$/.test(orderId) ||
    !Number.isSafeInteger(price?.amount_minor) ||
    price.amount_minor < 1 ||
    price.currency !== 'PEN'
  ) {
    throw new Error('This QR checkout order is not supported.')
  }

  const CulqiCheckout = await loadCulqiCheckout()
  const checkout = new CulqiCheckout(publicKey, {
    settings: {
      title: 'Manage Template',
      currency: price.currency,
      amount: price.amount_minor,
      order: orderId,
    },
    options: {
      lang: language === 'en' ? 'en' : 'es',
      installments: false,
      modal: true,
      paymentMethods: {
        tarjeta: false,
        yape: false,
        billetera: true,
        bancaMovil: false,
        agente: false,
        cuotealo: false,
      },
      paymentMethodsSort: ['billetera'],
    },
  })

  checkout.culqi = () => {
    checkout.close?.()
    // This only nudges the UI to make an authenticated canonical GET. The webhook
    // and backend order lookup remain the authority for granting access.
    onStatusCheck?.()
  }

  if (!isContextCurrent()) return null
  checkout.open()
  return checkout
}
