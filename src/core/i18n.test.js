import { test } from 'node:test'
import assert from 'node:assert/strict'
import { messages, translate, setLocale, useLocale } from '@/core/i18n.js'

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

test('pluralizes project and template totals for zero, one and many in both locales', () => {
  assert.equal(translate('templateCount', 'es', 0), '0 plantillas')
  assert.equal(translate('templateCount', 'es', 1), '1 plantilla')
  assert.equal(translate('templateCount', 'es', 2), '2 plantillas')
  assert.equal(translate('projectCount', 'es', 0), '0 proyectos')
  assert.equal(translate('projectCount', 'es', 1), '1 proyecto')
  assert.equal(translate('projectCount', 'es', 2), '2 proyectos')
  assert.equal(translate('templateCount', 'en', 0), '0 templates')
  assert.equal(translate('templateCount', 'en', 1), '1 template')
  assert.equal(translate('templateCount', 'en', 2), '2 templates')
  assert.equal(translate('projectCount', 'en', 0), '0 projects')
  assert.equal(translate('projectCount', 'en', 1), '1 project')
  assert.equal(translate('projectCount', 'en', 2), '2 projects')
})

test('translates known server validation errors without altering user content', () => {
  assert.equal(
    translate('The email field is required.', 'es'),
    'El campo correo electrónico es obligatorio.',
  )
  assert.equal(
    translate('The password field must be at least 12 characters.', 'es'),
    'El campo contraseña debe tener al menos 12 caracteres.',
  )
  assert.equal(translate('My own template', 'es'), 'My own template')
})

test('translates safe unsupported archive extensions for the admin upload message', () => {
  const message = 'The archive contains an unsupported extension: md.'

  assert.equal(translate(message, 'en'), message)
  assert.equal(translate(message, 'es'), 'El ZIP contiene una extensión no admitida: md.')
  assert.equal(
    translate('The archive contains an unsupported extension: other.', 'es'),
    'El ZIP contiene una extensión no admitida: other.',
  )
})
