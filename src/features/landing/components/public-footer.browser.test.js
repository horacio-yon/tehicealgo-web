import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { access, mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import test from 'node:test'

const projectRoot = fileURLToPath(new URL('../../../../', import.meta.url))

class BiDiClient {
  constructor(url) {
    this.socket = new WebSocket(url)
    this.nextId = 0
    this.pending = new Map()
    this.ready = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Firefox BiDi connection timed out')), 3000)
      const finish = (callback, value) => {
        clearTimeout(timeout)
        callback(value)
      }
      this.socket.addEventListener('open', () => finish(resolve), { once: true })
      this.socket.addEventListener(
        'error',
        () => finish(reject, new Error('Could not connect to Firefox BiDi')),
        { once: true },
      )
      this.socket.addEventListener(
        'close',
        () => finish(reject, new Error('Firefox BiDi closed before connecting')),
        { once: true },
      )
    })
    this.socket.addEventListener('message', ({ data }) => {
      const message = JSON.parse(data)
      if (message.id === undefined) return

      const pending = this.pending.get(message.id)
      if (!pending) return
      this.pending.delete(message.id)
      pending.resolve(message)
    })
  }

  async send(method, params = {}) {
    await this.ready
    const id = ++this.nextId
    const result = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Firefox BiDi command timed out: ${method}`))
      }, 15_000)
      this.pending.set(id, {
        resolve: (message) => {
          clearTimeout(timeout)
          if (message.type === 'error') {
            reject(new Error(`${method}: ${message.error}: ${message.message}`))
          } else {
            resolve(message.result)
          }
        },
      })
    })

    this.socket.send(JSON.stringify({ id, method, params }))
    return result
  }

  async evaluate(context, expression) {
    const response = await this.send('script.evaluate', {
      expression,
      target: { context },
      awaitPromise: true,
    })
    if (response.type === 'exception') {
      throw new Error(response.exceptionDetails?.text || 'Browser evaluation failed')
    }
    return response.result.value
  }

  close() {
    this.socket.close()
  }
}

async function findFirefox() {
  const candidates = [
    process.env.FIREFOX_PATH,
    process.env.BROWSER_EXECUTABLE,
    process.env.ProgramFiles && join(process.env.ProgramFiles, 'Mozilla Firefox', 'firefox.exe'),
    process.env['ProgramFiles(x86)'] &&
      join(process.env['ProgramFiles(x86)'], 'Mozilla Firefox', 'firefox.exe'),
  ].filter(Boolean)

  for (const candidate of candidates) {
    try {
      await access(candidate)
      return candidate
    } catch {
      // Try the next configured Firefox location.
    }
  }

  return null
}

async function availablePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const { port } = server.address()
  await new Promise((resolve, reject) =>
    server.close((error) => (error ? reject(error) : resolve())),
  )
  return port
}

async function connectFirefox(port, browser, getStderr) {
  const deadline = Date.now() + 20_000
  let lastError

  while (Date.now() < deadline) {
    if (browser.exitCode !== null) {
      throw new Error(`Firefox exited before opening BiDi: ${getStderr()}`)
    }

    const client = new BiDiClient(`ws://127.0.0.1:${port}/session`)
    try {
      await client.ready
      return client
    } catch (error) {
      lastError = error
      client.close()
      await delay(200)
    }
  }

  throw new Error(`Firefox did not expose WebDriver BiDi: ${lastError?.message}\n${getStderr()}`)
}

function measurementExpression(theme) {
  return `(() => {
    document.documentElement.dataset.theme = ${JSON.stringify(theme)};
    const footer = document.querySelector('.public-footer');
    const credit = footer?.querySelector('.public-footer-credit');
    const controls = footer?.querySelector('.public-footer-controls');
    const socials = footer?.querySelector('.public-footer-socials');
    if (!footer || !credit || !controls || !socials) return JSON.stringify({ ready: false });
    const rect = (element) => {
      const { left, right, top, bottom, width, height } = element.getBoundingClientRect();
      return { left, right, top, bottom, width, height };
    };
    const creditRect = rect(credit);
    const controlsRect = rect(controls);
    return JSON.stringify({
      ready: true,
      theme: ${JSON.stringify(theme)},
      viewportWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      overlap: creditRect.left < controlsRect.right &&
        controlsRect.left < creditRect.right &&
        creditRect.top < controlsRect.bottom &&
        controlsRect.top < creditRect.bottom,
      buttons: [...footer.querySelectorAll('.public-footer-controls button')].map((button) => ({
        ...rect(button),
        padding: getComputedStyle(button).padding,
      })),
      socials: {
        cursor: getComputedStyle(socials).cursor,
        textDecoration: getComputedStyle(socials).textDecorationLine,
        hasInteractiveDescendant: Boolean(socials.querySelector('a, button, [tabindex]')),
      },
    });
  })()`
}

test(
  'public footer stays separated and usable at tablet widths in both themes',
  {
    timeout: 120_000,
  },
  async (context) => {
    const firefoxPath = await findFirefox()
    if (!firefoxPath) {
      context.skip('Set FIREFOX_PATH or install Firefox to run the browser test.')
      return
    }

    const vite = await createBrowserViteServer(context, {
      configFile: join(projectRoot, 'vite.config.js'),
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, strictPort: false },
    })
    await vite.listen()
    const { port: vitePort } = vite.httpServer.address()
    const appUrl = `http://127.0.0.1:${vitePort}/`
    const bidiPort = await availablePort()
    const profilePath = await mkdtemp(join(tmpdir(), 'manage-template-footer-firefox-'))
    const browser = spawn(
      firefoxPath,
      [
        '--headless',
        '--no-remote',
        '--profile',
        profilePath,
        `--remote-debugging-port=${bidiPort}`,
        appUrl,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    )
    let stderr = ''
    browser.stderr.on('data', (chunk) => {
      stderr += chunk.toString()
    })
    let client
    let sessionCreated = false

    try {
      client = await connectFirefox(bidiPort, browser, () => stderr)
      await client.send('session.new', { capabilities: {} })
      sessionCreated = true
      const { contexts } = await client.send('browsingContext.getTree')
      const browserContext = contexts[0]?.context
      if (!browserContext) {
        const windows = await client.send('browser.getClientWindows')
        throw new Error(
          `Firefox has no top-level context. Windows: ${JSON.stringify(windows)}. ${stderr}`,
        )
      }
      await client.send('browsingContext.navigate', {
        context: browserContext,
        url: appUrl,
        wait: 'complete',
      })

      const readyDeadline = Date.now() + 15_000
      let ready = false
      while (Date.now() < readyDeadline) {
        const result = await client.evaluate(
          browserContext,
          `JSON.stringify(Boolean(document.querySelector('.public-footer-credit')))`,
        )
        ready = JSON.parse(result)
        if (ready) break
        await delay(100)
      }
      assert.ok(ready, 'public footer should render in Firefox')

      for (const width of [601, 660, 768]) {
        await client.send('browsingContext.setViewport', {
          context: browserContext,
          viewport: { width, height: 900 },
          devicePixelRatio: 1,
        })

        for (const theme of ['light', 'dark']) {
          await context.test(`${width}px ${theme}`, async () => {
            const response = await client.evaluate(browserContext, measurementExpression(theme))
            const result = JSON.parse(response)
            assert.equal(result.ready, true, `${width}px ${theme}: footer should render`)
            assert.equal(result.theme, theme)
            assert.equal(result.viewportWidth, width, `${width}px ${theme}: viewport should match`)
            assert.equal(
              result.overlap,
              false,
              `${width}px ${theme}: credit and preferences must not overlap`,
            )
            assert.ok(
              result.buttons.length >= 3,
              `${width}px ${theme}: preference buttons should render`,
            )
            for (const button of result.buttons) {
              assert.ok(
                button.width >= 44,
                `${width}px ${theme}: preference button width must be at least 44px`,
              )
              assert.ok(
                button.height >= 44,
                `${width}px ${theme}: preference button height must be at least 44px`,
              )
              assert.equal(
                button.padding,
                '0px',
                `${width}px ${theme}: footer button padding must override global padding`,
              )
            }
            assert.ok(
              result.socials.cursor === 'auto',
              `${width}px ${theme}: social icons should not look clickable`,
            )
            assert.equal(
              result.socials.textDecoration,
              'none',
              `${width}px ${theme}: social icons should not have link decoration`,
            )
            assert.equal(result.socials.hasInteractiveDescendant, false)
            assert.ok(
              result.scrollWidth <= width,
              `${width}px ${theme}: footer should not overflow horizontally`,
            )
          })
        }
      }
    } finally {
      if (client && sessionCreated) {
        await client.send('session.end').catch(() => {})
      }
      client?.close()
      if (browser.exitCode === null) {
        browser.kill()
        await Promise.race([once(browser, 'exit'), delay(3_000)])
      }
      await rm(profilePath, { recursive: true, force: true })
    }
  },
)
