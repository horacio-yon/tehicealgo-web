import { ref } from 'vue'
import { defineStore } from 'pinia'

export const commercialCurrencies = ['PEN', 'USD']
const storageKey = 'manage-template.commercial-currency'

export function initialCommercialCurrency(saved, fallback = 'USD') {
  if (commercialCurrencies.includes(saved)) return saved
  return commercialCurrencies.includes(fallback) ? fallback : 'USD'
}

export function commercialPrice(prices, currency) {
  const offers = Array.isArray(prices) ? prices : []
  return {
    selected: offers.find((offer) => offer.currency === currency) || null,
    alternate:
      offers.find(
        (offer) => commercialCurrencies.includes(offer.currency) && offer.currency !== currency,
      )?.currency || null,
  }
}

export const useCommercialCurrencyStore = defineStore('commercialCurrency', () => {
  let saved
  try {
    saved = globalThis.localStorage?.getItem(storageKey)
  } catch {
    // The current session still works when storage is unavailable.
  }
  const currency = ref(
    initialCommercialCurrency(saved, import.meta.env?.VITE_DEFAULT_PRICE_CURRENCY),
  )

  function select(value) {
    if (!commercialCurrencies.includes(value)) return
    currency.value = value
    try {
      globalThis.localStorage?.setItem(storageKey, value)
    } catch {
      // Keep the explicit choice for the current session.
    }
  }

  return { currency, select }
})
