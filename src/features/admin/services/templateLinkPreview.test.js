import assert from 'node:assert/strict'
import test from 'node:test'
import { resolveTemplateLinkPreview } from './templateLinkPreview.js'

test('builds an absolute catalog link from the configured frontend url', () => {
  assert.deepEqual(resolveTemplateLinkPreview('https://tehicealgo.test', 'navidad11'), {
    status: 'valid',
    url: 'https://tehicealgo.test/catalog?template=navidad11',
  })
})

test('normalizes a trailing slash without duplicating the catalog path', () => {
  assert.deepEqual(resolveTemplateLinkPreview('https://tehicealgo.test/', 'navidad11'), {
    status: 'valid',
    url: 'https://tehicealgo.test/catalog?template=navidad11',
  })
})

test('uses the visual example slug when the field is empty', () => {
  assert.deepEqual(resolveTemplateLinkPreview('https://tehicealgo.test/', '  '), {
    status: 'valid',
    url: 'https://tehicealgo.test/catalog?template=navidad-en-familia',
  })
})

test('safely encodes the identifier as one query value', () => {
  assert.deepEqual(resolveTemplateLinkPreview('https://tehicealgo.test', 'navidad&11'), {
    status: 'valid',
    url: 'https://tehicealgo.test/catalog?template=navidad%2611',
  })
})

test('reports missing configuration without substituting another origin', () => {
  for (const frontendUrl of [null, undefined, '', '   ']) {
    assert.deepEqual(resolveTemplateLinkPreview(frontendUrl, 'navidad11'), {
      status: 'missing',
      url: null,
    })
  }
})

test('reports invalid configuration without substituting another origin', () => {
  for (const frontendUrl of [
    'not a url',
    'javascript:alert(1)',
    'https://user:pass@site.test',
    123,
  ]) {
    assert.deepEqual(resolveTemplateLinkPreview(frontendUrl, 'navidad11'), {
      status: 'invalid',
      url: null,
    })
  }
})
