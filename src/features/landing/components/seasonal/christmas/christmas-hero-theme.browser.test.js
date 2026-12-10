import assert from 'node:assert/strict'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../../../tests/vite.js'

test('Christmas uses separate artwork only in light mode and falls back when it fails to load', async (context) => {
  const page = await openChromiumPage(context)
  if (!page) return

  const artworkPath = '/brand-marks.svg?hero-test'
  const vite = await createBrowserViteServer(context, {
    define: {
      'import.meta.env.VITE_APP_SEASON': JSON.stringify('christmas'),
      'import.meta.env.VITE_CHRISTMAS_LIGHT_HERO_URL': JSON.stringify(artworkPath),
    },
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null },
  })
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
  const { send, evaluate } = page
  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const realFetch = window.fetch.bind(window)
      localStorage.setItem('manage-template.theme', 'dark')
      window.fetch = (input, options) => {
        const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname
        if (path.startsWith('/api/')) return Promise.resolve(Response.json({ data: [] }))
        return realFetch(input, options)
      }
    `,
  })
  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  const navigate = () => send('Page.navigate', { url: origin })
  const toggle = () => evaluate("document.querySelector('.public-header .public-theme').click()")
  const darkSceneVisible = () =>
    evaluate(`(() => {
      const scene = document.querySelector('.christmas-paper-scene')
      return scene && getComputedStyle(scene).display !== 'none'
    })()`)
  const lightImageVisible = () =>
    evaluate(`Boolean(document.querySelector('.christmas-artwork__image')?.naturalWidth)`)

  await navigate()
  await waitFor(darkSceneVisible, 'existing artwork in dark mode')
  assert.equal(await evaluate("!!document.querySelector('.christmas-artwork__image')"), false)
  await toggle()
  await waitFor(lightImageVisible, 'light artwork')
  assert.equal(await darkSceneVisible(), false)
  await toggle()
  await waitFor(darkSceneVisible, 'dark artwork again')
  assert.equal(await evaluate("!!document.querySelector('.christmas-artwork__image')"), false)

  await send('Network.enable')
  await send('Network.setBlockedURLs', { urls: ['*brand-marks.svg?hero-test*'] })
  await navigate()
  await waitFor(darkSceneVisible, 'existing artwork after reload')
  await toggle()
  await waitFor(
    () =>
      evaluate(
        "document.documentElement.dataset.theme === 'light' && !document.querySelector('.christmas-artwork__image')",
      ),
    'fallback after the light artwork fails',
  )
  assert.equal(await darkSceneVisible(), true)
})
