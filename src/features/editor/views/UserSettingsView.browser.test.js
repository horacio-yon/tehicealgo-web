import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveScreenshot(page, filename) {
  const directory = process.env.GOOGLE_LINK_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png', fromSurface: true })
  await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
}

function installApiFixture(page) {
  return page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      localStorage.setItem('manage-template.theme', 'light');
      localStorage.setItem('manage-template.locale', 'en');
      window.__otpOutcome = 'invalid';
      window.__googleLinkCalls = 0;
      window.__requests = [];
      const user = { data: {
        id: 27,
        name: 'Email owner',
        email: 'owner@example.test',
        email_verified: true,
        email_verified_at: new Date().toISOString(),
        avatar_url: null,
        google_linked: false,
        google_link_available: true,
        google_link_requires_verification: false,
        permissions: { manage_templates: false },
        roles: ['Invitado'],
      }};
      window.fetch = async (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        const method = options[0]?.method || request?.method || 'GET';
        window.__requests.push({ path: url.pathname, method });
        if (url.pathname === '/sanctum/csrf-cookie') {
          document.cookie = 'XSRF-TOKEN=google-link-test; path=/; SameSite=Lax';
          return new Response(null, { status: 204 });
        }
        if (url.pathname === '/api/v1/account/me') return Response.json(user);
        if (url.pathname === '/api/v1/account/overview') {
          return Response.json({ data: {
            profile: { plan: 'guest' },
            metrics: { available: 0, customized: 0, purchased: 0, published: 0 },
            capabilities: { checkout: false, customize: true, publish: false, download: false },
          }});
        }
        if (url.pathname === '/api/v1/account/google/link') {
          window.__googleLinkCalls += 1;
          return Response.json(
            window.__googleLinkCalls === 1
              ? { error: 'email_control_required' }
              : { redirect_url: 'https://accounts.google.com/o/oauth2/auth?state=test' },
            { status: window.__googleLinkCalls === 1 ? 428 : 200 },
          );
        }
        if (url.pathname === '/api/v1/account/google/link/email-code') {
          return Response.json({ email_confirmation_required: true, delivery_status: 'sent' }, { status: 202 });
        }
        if (url.pathname === '/api/v1/account/google/link/email-code/verify') {
          if (window.__otpOutcome === 'expired') {
            return Response.json({ error: 'verification_code_expired' }, { status: 422 });
          }
          if (window.__otpOutcome === 'invalid') {
            return Response.json({ error: 'invalid_verification_code' }, { status: 422 });
          }
          return Response.json({ verified: true });
        }
        return Response.json({ data: [] });
      };
    `,
  })
}

test(
  'Google account settings collect OTP, show incorrect/expired errors, and fit desktop and mobile',
  { timeout: 90_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return

    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

    await page.send('Page.enable')
    await installApiFixture(page)
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await page.send('Page.navigate', { url: origin + '/dashboard/settings' })
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.user-settings-page') && !document.querySelector('#app-boot'))",
        ),
      'the authenticated account settings view',
    )

    const desktopAvatar = await page.evaluate(`(() => {
      const avatar = document.querySelector('.settings-avatar');
      const rect = avatar.getBoundingClientRect();
      const style = getComputedStyle(avatar);
      return {
        width: rect.width,
        height: rect.height,
        flexShrink: style.flexShrink,
        borderRadius: style.borderRadius,
      };
    })()`)
    assert.equal(desktopAvatar.width, 56)
    assert.equal(desktopAvatar.height, 56)
    assert.equal(desktopAvatar.width, desktopAvatar.height)
    assert.equal(desktopAvatar.flexShrink, '0')
    assert.equal(desktopAvatar.borderRadius, '50%')

    await page.evaluate(`(() => [...document.querySelectorAll('button')]
      .find(button => button.textContent.includes('Link Google'))?.click())()`)
    await waitFor(
      () => page.evaluate("Boolean(document.querySelector('.google-link-email-code input'))"),
      'the email confirmation code form',
    )
    await page.evaluate(
      "document.querySelector('.google-link-email-confirmation').scrollIntoView({ block: 'center' })",
    )
    await saveScreenshot(page, 'google-link-email-confirmation-desktop.png')

    const desktop = await page.evaluate(`(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      codeInput: document.querySelector('.google-link-email-code input')?.getAttribute('autocomplete'),
    }))()`)
    assert.equal(desktop.scrollWidth, desktop.width)
    assert.equal(desktop.codeInput, 'one-time-code')

    const enterCode = async (outcome) => {
      await page.evaluate(`(() => {
        window.__otpOutcome = ${JSON.stringify(outcome)};
        const input = document.querySelector('.google-link-email-code input');
        input.value = '123456';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      })()`)
      await waitFor(
        () =>
          page.evaluate(
            "![...document.querySelectorAll('button')].find(button => button.textContent.includes('Verify code and continue'))?.disabled",
          ),
        'the code verify button to become available',
      )
      await page.evaluate(`(() => {
        [...document.querySelectorAll('button')]
          .find(button => button.textContent.includes('Verify code and continue'))?.click();
      })()`)
    }

    await enterCode('invalid')
    try {
      await waitFor(
        () => page.evaluate("document.body.innerText.includes('That code is incorrect.')"),
        'an incorrect code message',
      )
    } catch (failure) {
      const state = await page.evaluate(
        'JSON.stringify({ text: document.body.innerText.slice(-600), requests: window.__requests })',
      )
      throw new Error(failure.message + '; browser state: ' + state, { cause: failure })
    }
    await enterCode('expired')
    await waitFor(
      () => page.evaluate("document.body.innerText.includes('That email code expired.')"),
      'an expired code message',
    )

    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await page.evaluate(`(() => {
      window.scrollTo({ left: 0, top: 0 });
      document.querySelector('.google-link-email-confirmation').scrollIntoView({ block: 'center' });
    })()`)
    await saveScreenshot(page, 'google-link-email-confirmation-mobile.png')
    const mobile = await page.evaluate(`(() => ({
      width: document.documentElement.clientWidth,
      avatar: (() => {
        const element = document.querySelector('.settings-avatar');
        const rect = element.getBoundingClientRect();
        const style = getComputedStyle(element);
        return {
          width: rect.width,
          height: rect.height,
          flexShrink: style.flexShrink,
          borderRadius: style.borderRadius,
        };
      })(),
      formVisible: Boolean(document.querySelector('.google-link-email-confirmation')),
      formRight: Math.round(document.querySelector('.google-link-email-confirmation').getBoundingClientRect().right),
      inputRight: Math.round(document.querySelector('.google-link-email-code input').getBoundingClientRect().right),
      actionRight: Math.round(document.querySelector('.google-link-email-actions').getBoundingClientRect().right),
    }))()`)
    assert.equal(mobile.width, 390)
    assert.equal(mobile.avatar.width, 56)
    assert.equal(mobile.avatar.height, 56)
    assert.equal(mobile.avatar.width, mobile.avatar.height)
    assert.equal(mobile.avatar.flexShrink, '0')
    assert.equal(mobile.avatar.borderRadius, '50%')
    assert.equal(mobile.formVisible, true)
    assert.ok(mobile.formRight <= mobile.width)
    assert.ok(mobile.inputRight <= mobile.width)
    assert.ok(mobile.actionRight <= mobile.width)
  },
)
