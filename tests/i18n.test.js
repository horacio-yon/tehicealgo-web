import { test } from 'node:test'
import assert from 'node:assert/strict'
import { messages, translate, setLocale, useLocale } from '../src/i18n.js'

test('defaults to Spanish and changes language reactively', () => {
  setLocale('es')
  assert.equal(translate('Search'), 'Buscar')
  setLocale('en')
  assert.equal(translate('Search'), 'Search')
  setLocale('unsupported')
  assert.equal(useLocale().locale.value, 'en')
  setLocale('es')
})

test('keeps both dictionaries complete with matching keys', () => {
  assert.deepEqual(Object.keys(messages.es).sort(), Object.keys(messages.en).sort())
  for (const value of Object.values(messages.es)) assert.ok(value.length)
})

test('translates known server validation errors without altering user content', () => {
  assert.equal(translate('The email field is required.', 'es'), 'El campo correo electrónico es obligatorio.')
  assert.equal(translate('The password field must be at least 12 characters.', 'es'), 'El campo contraseña debe tener al menos 12 caracteres.')
  assert.equal(translate('My own template', 'es'), 'My own template')
})
