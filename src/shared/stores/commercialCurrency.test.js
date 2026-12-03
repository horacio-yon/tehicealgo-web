import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPinia } from 'pinia'
import {
  commercialPrice,
  initialCommercialCurrency,
  useCommercialCurrencyStore,
} from './commercialCurrency.js'

test('remembers a commercial currency independently of language', () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  const storage = new Map([['language', 'es']])
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => storage.get(key), setItem: (key, value) => storage.set(key, value) },
  })
  try {
    const store = useCommercialCurrencyStore(createPinia())
    assert.equal(store.currency, 'USD')
    store.select('PEN')
    assert.equal(storage.get('language'), 'es')
    storage.set('language', 'en')
    assert.equal(useCommercialCurrencyStore(createPinia()).currency, 'PEN')
    assert.equal(initialCommercialCurrency('invalid', 'PEN'), 'PEN')
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  }
})

test('keeps a missing price distinct from a zero-price offer', () => {
  const listed = [{ currency: 'PEN', amount_minor: 990 }]
  assert.deepEqual(commercialPrice(listed, 'USD'), { selected: null, alternate: 'PEN' })
  const free = { currency: 'USD', amount_minor: 0 }
  assert.equal(commercialPrice([...listed, free], 'USD').selected, free)
})
