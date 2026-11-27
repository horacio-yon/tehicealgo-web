import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createServer } from 'vite'

async function waitFor(check, description) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const result = await check()
    if (result) return result
    await delay(40)
  }
  throw new Error('Timed out waiting for ' + description)
}

async function findChromium() {
  if (process.env.CHROMIUM_PATH) {
    await access(process.env.CHROMIUM_PATH)
    return process.env.CHROMIUM_PATH
  }
  const paths = [
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    join(process.env.ProgramFiles || 'C:/Program Files', 'Google/Chrome/Application/chrome.exe'),
  ]
  for (const path of paths) {
    if (
      await access(path).then(
        () => true,
        () => false,
      )
    )
      return path
  }
  return undefined
}

async function connect(port) {
  const page = await waitFor(async () => {
    const response = await fetch('http://127.0.0.1:' + port + '/json/list').catch(() => null)
    return response?.ok && (await response.json()).find(({ type }) => type === 'page')
  }, 'Chromium page')
  const socket = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true })
    socket.addEventListener('error', reject, { once: true })
  })
  let id = 0
  const pending = new Map()
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    const request = pending.get(message.id)
    if (!request) return
    pending.delete(message.id)
    if (message.error) request.reject(new Error(message.error.message))
    else request.resolve(message.result)
  })
  socket.addEventListener('close', () => {
    for (const request of pending.values()) request.reject(new Error('Chromium closed'))
    pending.clear()
  })
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      pending.set(++id, { resolve, reject })
      socket.send(JSON.stringify({ id, method, params }))
    })
  const evaluate = async (expression) => {
    const result = await send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    })
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description)
    return result.result.value
  }
  return { send, evaluate, close: () => socket.close() }
}

test(
  'auth scene conceals the note until the gift opens and respects playback preferences',
  { timeout: 45_000 },
  async (context) => {
    const chromium = await findChromium()
    if (!chromium)
      return context.skip('Set CHROMIUM_PATH or install Chromium to run the auth scene test.')

    const vite = await createServer({
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0 },
    })
    context.after(() => vite.close())
    await vite.listen()

    const profile = await mkdtemp(join(tmpdir(), 'te-hice-auth-chromium-'))
    const browser = spawn(
      chromium,
      [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--remote-debugging-port=0',
        '--user-data-dir=' + profile,
        'about:blank',
      ],
      { stdio: 'ignore', windowsHide: true },
    )
    const stopped = new Promise((resolve) => {
      browser.once('exit', resolve)
      browser.once('error', resolve)
    })
    context.after(async () => {
      browser.kill()
      await stopped
      await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
    })
    const port = await waitFor(
      async () =>
        (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split(
          '\n',
        )[0],
      'Chromium remote debugging port',
    )
    const { send, evaluate, close } = await connect(port)
    context.after(close)
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (request, ...options) => new URL(request, location.href).pathname.endsWith('/auth/me')
        ? Promise.resolve(Response.json({ data: null }))
        : nativeFetch(request, ...options);
    `,
    })
    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/login',
    })
    const readScene = `(() => {
    const cinema = document.querySelector('.auth-cinema');
    if (!cinema) return null;
    const gift = cinema.querySelector('[data-chapter=gift]');
    return {
      chapter: cinema.querySelector('[data-current]').dataset.chapter,
      progress: Number(cinema.querySelector('.auth-cinema-progress').style.getPropertyValue('--chapter-progress')),
      noteOpacity: Number(getComputedStyle(gift.querySelector('[data-reveal]')).opacity),
      lidPose: gift.querySelector('[data-open]').getAttribute('transform'),
    };
  })()`
    async function giftAtProgress(min, max) {
      return waitFor(
        async () => {
          const state = await evaluate(readScene)
          return state?.chapter === 'gift' && state.progress >= min && state.progress < max && state
        },
        'gift progress between ' + min + ' and ' + max,
      )
    }

    await waitFor(
      () => evaluate("Boolean(document.querySelector('.auth-cinema-actions .pi-pause'))"),
      'playback',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button:last-child').click()")
    const during = await giftAtProgress(0.16, 0.23)
    const after = await giftAtProgress(0.49, 0.75)
    assert.equal(during.noteOpacity, 0, 'note must remain hidden while the lid moves')
    assert.notEqual(
      during.lidPose,
      after.lidPose,
      'lid should still be moving at the first observation',
    )
    assert.equal(after.noteOpacity, 1, 'note is revealed after the lid opens')

    await evaluate("document.querySelector('.auth-cinema-actions button:first-child').click()")
    const paused = await evaluate(readScene)
    await delay(280)
    assert.deepEqual(
      await evaluate(readScene),
      paused,
      'pausing freezes the scene and its progress',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button:first-child').click()")
    await waitFor(
      async () => (await evaluate(readScene)).progress > paused.progress,
      'progress to resume',
    )

    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await waitFor(
      () => evaluate("document.querySelectorAll('.auth-cinema-actions button').length === 1"),
      'reduced motion controls',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button').click()")
    assert.equal((await evaluate(readScene)).chapter, 'dedication')
    assert.equal((await evaluate(readScene)).progress, 1)
    assert.deepEqual(
      await evaluate(`[...document.querySelectorAll('[data-chapter]')]
    .filter((scene) => getComputedStyle(scene).visibility === 'visible')
    .map((scene) => scene.dataset.chapter)`),
      ['dedication'],
    )
    assert.equal(await evaluate("document.querySelector('#auth-password')?.disabled"), false)
  },
)
