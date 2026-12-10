import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveScreenshot(browser, filename) {
  const directory = process.env.ADMIN_USERS_REVIEW_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
  })
  await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
}

test(
  'admin can override email verification from the user list on desktop and mobile',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        let emailVerifiedByAdmin = false;
        const user = () => ({
          id: 92,
          name: 'Pending User',
          email: 'pending@example.test',
          roles: [],
          projects_count: 0,
          email_verified: emailVerifiedByAdmin,
          email_verified_by_admin: emailVerifiedByAdmin,
          created_at: '2026-01-01T00:00:00Z',
        });
        const reply = (body) => Promise.resolve(new Response(JSON.stringify(body), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          const method = options[0]?.method || 'GET';
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=browser-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/auth/me') return reply({ data: {
            id: 1, name: 'Admin', email: 'admin@example.test', permissions: { manage_templates: true },
          }});
          if (path === '/api/v1/admin/users' && method === 'GET')
            return reply({ data: [user()], meta: { total: 1, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/users/92/email-verification' && method === 'PUT') {
            const payload = JSON.parse(options[0]?.body || '{}');
            localStorage.setItem('admin-user-verification-payload', JSON.stringify(payload));
            emailVerifiedByAdmin = payload.email_verified_by_admin;
            return reply({ data: user() });
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Page.navigate', { url: origin + '/admin/users' })

    const checkboxSelector = 'input[type="checkbox"]'
    await waitFor(
      () => evaluate(`Boolean(document.querySelector(${JSON.stringify(checkboxSelector)}))`),
      'admin user row',
    )
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'application boot transition',
    )

    for (const [width, theme] of [
      [1280, 'light'],
      [390, 'dark'],
    ]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: false,
      })
      await evaluate(`document.documentElement.dataset.theme = '${theme}'`)
      await evaluate(`document.querySelector(${JSON.stringify(checkboxSelector)}).click()`)
      await waitFor(
        () =>
          evaluate(`document.querySelector(${JSON.stringify(checkboxSelector)})?.checked === true`),
        'admin verification checked after save',
      )
      assert.equal(
        await evaluate("localStorage.getItem('admin-user-verification-payload')"),
        '{"email_verified_by_admin":true}',
      )
      await waitFor(
        () =>
          evaluate(
            "document.querySelector('.email-verification-state')?.textContent.includes('Email verified') || document.querySelector('.email-verification-state')?.textContent.includes('Correo verificado')",
          ),
        'verified email status in the table',
      )
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.p-toast-message'))"),
        'success toast appearance',
      )
      await waitFor(
        () => evaluate("document.querySelector('.p-toast-message') === null"),
        'success toast dismissal',
      )
      if (width === 390) {
        assert.equal(
          await evaluate(`(() => {
            const label = document.querySelector(${JSON.stringify(checkboxSelector)}).parentElement;
            const text = label.querySelector('span');
            return getComputedStyle(text).whiteSpace === 'normal' && text.clientHeight >= 22;
          })()`),
          true,
          'the complete admin verification label should wrap within the mobile table cell',
        )
      }
      await saveScreenshot(browser, `admin-users-email-verified-${theme}-${width}.png`)

      if (width === 1280) {
        await evaluate(`document.querySelector(${JSON.stringify(checkboxSelector)}).click()`)
        await waitFor(
          () =>
            evaluate(
              `document.querySelector(${JSON.stringify(checkboxSelector)})?.checked === false`,
            ),
          'admin verification unchecked after save',
        )
      }
    }
  },
)
