import assert from 'node:assert/strict'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'home FAQ opens and closes accessible answers with the keyboard',
  { timeout: 40_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window)
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname
        switch (path) {
          case '/api/v1/account/me': return Promise.resolve(Response.json({ data: null }))
          case '/api/v1/public/templates': return Promise.resolve(Response.json({ data: [] }))
          case '/api/v1/public/plans/availability': return Promise.resolve(Response.json({ available: false }))
          default: return nativeFetch(request, ...options)
        }
      }
    `,
    })
    await send('Page.navigate', { url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/' })
    const headers = "Array.from(document.querySelectorAll('.home-faq button[aria-expanded]'))"
    await waitFor(() => evaluate(headers + '.length > 1'), 'FAQ buttons')

    const firstTwoStates = () =>
      evaluate(
        headers +
          `.slice(0, 2).map(button => {
    const answer = document.getElementById(button.getAttribute('aria-controls'));
    return {
      expanded: button.getAttribute('aria-expanded'),
      visible: Boolean(answer?.getClientRects().length),
      linked: answer?.getAttribute('role') === 'region' && answer.getAttribute('aria-labelledby') === button.id,
    };
  })`,
      )
    const open = { expanded: 'true', visible: true, linked: true }
    const closed = { expanded: 'false', visible: false, linked: true }
    assert.deepEqual(await firstTwoStates(), [open, closed])

    async function key(code, windowsVirtualKeyCode, key = code) {
      const event = { code, key, windowsVirtualKeyCode }
      await send('Input.dispatchKeyEvent', { ...event, type: 'rawKeyDown' })
      await send('Input.dispatchKeyEvent', { ...event, type: 'keyUp' })
    }
    await evaluate(headers + '[0].focus()')
    await key('Tab', 9)
    assert.equal(await evaluate(headers + '.indexOf(document.activeElement)'), 1)
    await key('ArrowUp', 38)
    assert.equal(await evaluate(headers + '.indexOf(document.activeElement)'), 0)
    await key('ArrowDown', 40)
    assert.equal(await evaluate(headers + '.indexOf(document.activeElement)'), 1)
    await key('Enter', 13)
    await waitFor(async () => {
      const [first, second] = await firstTwoStates()
      return !first.visible && second.visible
    }, 'the first answer to close and the second to open')
    assert.deepEqual(await firstTwoStates(), [closed, open])
    await key('Space', 32, ' ')
    await waitFor(async () => !(await firstTwoStates())[1].visible, 'second answer to close')
    assert.deepEqual(await firstTwoStates(), [closed, closed])
  },
)
