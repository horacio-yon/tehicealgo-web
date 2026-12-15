import test from 'node:test'
import assert from 'node:assert/strict'
import { accountRoleLabel } from './accountRoleLabel.js'

const translations = {
  es: { 'Standard user': 'Usuario', Admin: 'Administrador' },
  en: { 'Standard user': 'User', Admin: 'Administrator' },
}

test('maps the internal guest RBAC role to a regular account label without changing other roles', () => {
  for (const language of ['es', 'en']) {
    const translate = (key) => translations[language][key] || key
    assert.equal(accountRoleLabel('Invitado', translate), translations[language]['Standard user'])
    assert.equal(accountRoleLabel('Admin', translate), translations[language].Admin)
    assert.equal(accountRoleLabel('', translate), '')
  }
})
