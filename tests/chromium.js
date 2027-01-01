import { spawn } from 'node:child_process'
import { access, mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

export async function waitFor(check, description, timeoutMs = 6_000) {
  const attempts = Math.ceil(timeoutMs / 40)
  for (let attempt = 0; attempt < attempts; attempt++) {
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
  const eventHandlers = new Map()
  socket.addEventListener('message', ({ data }) => {
    const message = JSON.parse(data)
    if (message.method) {
      for (const handler of eventHandlers.get(message.method) || []) handler(message.params)
    }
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
  const onEvent = (method, handler) => {
    const handlers = eventHandlers.get(method) || new Set()
    handlers.add(handler)
    eventHandlers.set(method, handlers)
    return () => {
      handlers.delete(handler)
      if (!handlers.size) eventHandlers.delete(method)
    }
  }
  return { send, evaluate, onEvent, close: () => socket.close() }
}

export async function openChromiumPage(context) {
  const chromium = await findChromium()
  if (!chromium) {
    context.skip('Set CHROMIUM_PATH or install Chromium for this browser check.')
    return null
  }

  const temporaryRoot = resolve(tmpdir())
  const profile = await mkdtemp(join(temporaryRoot, 'te-hice-chromium-'))
  const browser = spawn(
    chromium,
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      '--no-first-run',
      '--disable-background-networking',
      '--no-proxy-server',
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
    if (dirname(profile) !== temporaryRoot) throw new Error('Unexpected Chromium profile location')
    await rm(profile, { recursive: true, force: true, maxRetries: 6, retryDelay: 100 })
  })
  const port = await waitFor(
    async () =>
      (await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '')).split('\n')[0],
    'Chromium remote debugging port',
  )
  const { send, evaluate, onEvent, close } = await connect(port)
  context.after(close)
  return { send, evaluate, onEvent }
}
