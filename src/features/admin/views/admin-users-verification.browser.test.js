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
        let emailVerified = false;
        let emailVerifiedByAdmin = false;
        const user = () => ({
          id: 92,
          name: 'Pending User',
          email: 'pending@example.test',
          roles: [],
          projects_count: 0,
          email_verified: emailVerified,
          email_verified_by_admin: emailVerifiedByAdmin,
          created_at: '2026-01-01T00:00:00Z',
        });
        const verifiedUser = {
          id: 93,
          name: 'Verified User',
          email: 'verified@example.test',
          roles: [],
          projects_count: 0,
          email_verified: true,
          email_verified_by_admin: false,
          created_at: '2026-01-02T00:00:00Z',
        };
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
          if (path === '/api/v1/account/me') return reply({ data: {
            id: 1, name: 'Admin', email: 'admin@example.test', permissions: { manage_templates: true },
          }});
          if (path === '/api/v1/admin/users' && method === 'GET')
            return reply({ data: [user(), verifiedUser], meta: { total: 2, current_page: 1, last_page: 1 } });
          if (path === '/api/v1/admin/users/92/email-verification' && method === 'PUT') {
            const payload = JSON.parse(options[0]?.body || '{}');
            localStorage.setItem('admin-user-verification-payload', JSON.stringify(payload));
            if (payload.email_verified_by_admin) emailVerified = true;
            else if (emailVerifiedByAdmin) emailVerified = false;
            emailVerifiedByAdmin = payload.email_verified_by_admin;
            return reply({ data: user() });
          }
          return path.startsWith('/api/v1/') ? reply({ data: [] }) : nativeFetch(request, ...options);
        };
      `,
    })
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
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
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.email-verification-state')?.textContent.includes('Email not verified') || document.querySelector('.email-verification-state')?.textContent.includes('Correo sin verificar')",
        ),
      'unverified email status in the table',
    )
    assert.deepEqual(
      await evaluate(`[...document.querySelectorAll('.email-verification-state')].map((status) => ({
        email: status.closest('.table-name').querySelector('small').textContent.trim(),
        verified: status.classList.contains('is-verified'),
        adminOverride: status.parentElement.querySelector('input[type="checkbox"]').checked,
      }))`),
      [
        { email: 'pending@example.test', verified: false, adminOverride: false },
        { email: 'verified@example.test', verified: true, adminOverride: false },
      ],
      'email status comes from verification state, independently of the admin override',
    )
    await waitFor(
      () => evaluate("document.querySelector('.p-datatable-mask') === null"),
      'the user table finishes loading',
    )
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    await evaluate(
      'document.fonts.ready.then(() => new Promise((resolve) => setTimeout(resolve, 350)))',
    )
    await evaluate("window.scrollTo({ left: 0, top: 0, behavior: 'instant' })")
    await saveScreenshot(browser, 'admin-users-email-pending-dark-390.png')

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
            "document.querySelector('.email-verification-state.is-verified')?.textContent.includes('Email verified') || document.querySelector('.email-verification-state.is-verified')?.textContent.includes('Correo verificado')",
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
            const status = document.querySelector('.email-verification-state.is-verified');
            const rect = status.getBoundingClientRect();
            return rect.width > 0 && rect.height >= 20 && rect.right <= innerWidth;
          })()`),
          true,
          'the email verification status should remain visible on mobile',
        )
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
        await waitFor(
          () => evaluate("document.querySelector('.email-verification-state.is-pending') !== null"),
          'the unverified status returns when the admin override is removed',
        )
      }
    }
  },
)
