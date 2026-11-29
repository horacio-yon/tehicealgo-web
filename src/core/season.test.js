import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { getNextMidnightInSeasonTimeZone, normalizeSeasonMode, resolveSeason } from './season.js'

test('default is the fallback for missing or invalid season modes', () => {
  assert.equal(normalizeSeasonMode(undefined), 'default')
  assert.equal(normalizeSeasonMode('winter'), 'default')
  assert.equal(normalizeSeasonMode('CHRISTMAS'), 'default')
  assert.equal(resolveSeason('invalid', new Date('2026-12-20T12:00:00Z')), 'default')
})

test('christmas mode forces the seasonal variant at any date', () => {
  assert.equal(resolveSeason('christmas', new Date('2026-07-14T12:00:00Z')), 'christmas')
  assert.equal(resolveSeason('christmas', new Date('2027-01-01T12:00:00Z')), 'christmas')
})

test('auto mode uses inclusive December dates in America/Lima', () => {
  assert.equal(resolveSeason('auto', new Date('2026-12-01T04:59:59Z')), 'default')
  assert.equal(resolveSeason('auto', new Date('2026-12-01T05:00:00Z')), 'christmas')
  assert.equal(resolveSeason('auto', new Date('2026-12-31T04:59:59Z')), 'christmas')
  assert.equal(resolveSeason('auto', new Date('2027-01-01T04:59:59Z')), 'christmas')
  assert.equal(resolveSeason('auto', new Date('2027-01-01T05:00:00Z')), 'default')
})

test('auto mode schedules its next check at Lima midnight', () => {
  assert.equal(
    getNextMidnightInSeasonTimeZone(new Date('2026-11-30T23:59:59-05:00')).toISOString(),
    '2026-12-01T05:00:00.000Z',
  )
})

test('HMR clears the old auto timer and visibility listener on every replacement', async (t) => {
  const source = await readFile(new URL('./season.js', import.meta.url), 'utf8')
  const timers = new Set()
  const document = new EventTarget()
  document.visibilityState = 'visible'
  const window = {
    setTimeout: t.mock.fn(() => {
      const timer = Symbol()
      timers.add(timer)
      return timer
    }),
    clearTimeout: (timer) => timers.delete(timer),
  }
  let dispose
  const hot = {
    data: {},
    dispose: (callback) => {
      dispose = callback
    },
  }
  const harness = Symbol.for('season.test.hmr')
  globalThis[harness] = { window, document, hot }
  t.after(() => delete globalThis[harness])

  // Provide the browser and import.meta values that Vite normally supplies.
  const moduleSource = `
    const { window, document, hot } = globalThis[Symbol.for('season.test.hmr')]
    import.meta.env = { VITE_APP_SEASON: 'auto' }
    import.meta.hot = hot
    ${source.replace("'vue'", JSON.stringify(import.meta.resolve('vue')))}
  `
  const moduleUrl = `data:text/javascript,${encodeURIComponent(moduleSource)}`
  await import(`${moduleUrl}#initial`)
  assert.equal(timers.size, 1)

  // A Vue importer can accept the update without Vite disposing this dependency first.
  await import(`${moduleUrl}#via-importer`)
  assert.equal(timers.size, 1)
  window.setTimeout.mock.resetCalls()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(window.setTimeout.mock.callCount(), 1)

  // Vite can also dispose the old instance before importing its replacement.
  dispose()
  assert.equal(timers.size, 0)
  window.setTimeout.mock.resetCalls()
  document.dispatchEvent(new Event('visibilitychange'))
  assert.equal(window.setTimeout.mock.callCount(), 0)

  await import(`${moduleUrl}#after-dispose`)
  assert.equal(timers.size, 1)
  dispose()
})
