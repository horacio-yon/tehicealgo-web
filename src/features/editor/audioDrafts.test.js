import assert from 'node:assert/strict'
import test from 'node:test'
import { audioDraftStatus, isValidExternalAudioUrl } from './audioDrafts.js'

test('external audio URLs require a safe HTTPS URL', () => {
  assert.equal(isValidExternalAudioUrl('https://cdn.example.test/music.m4a'), true)
  assert.equal(isValidExternalAudioUrl('http://cdn.example.test/music.m4a'), false)
  assert.equal(isValidExternalAudioUrl('https://user:pass@cdn.example.test/music.m4a'), false)
  assert.equal(isValidExternalAudioUrl('https://cdn.example.test/music.m4a\n'), false)
})

test('an invalid visible audio draft is pending and invalid until restored', () => {
  const fields = [{ key: 'music', type: 'audio', default: 'https://cdn.example.test/saved.m4a' }]
  const overrides = { music: 'https://cdn.example.test/saved.m4a' }
  const state = { music: { mode: 'external', draft: 'http://invalid.example.test/music.m4a' } }

  assert.deepEqual(audioDraftStatus(fields, overrides, state), { dirty: true, invalid: true })
  assert.deepEqual(audioDraftStatus(fields, overrides, {}), { dirty: false, invalid: false })
  assert.deepEqual(
    audioDraftStatus(fields, overrides, {
      music: { mode: 'external', draft: 'https://cdn.example.test/saved.m4a' },
    }),
    { dirty: false, invalid: false },
  )
})
