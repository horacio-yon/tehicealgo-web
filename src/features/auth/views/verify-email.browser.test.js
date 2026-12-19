import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveScreenshot(page, filename) {
  const directory = process.env.EMAIL_VERIFICATION_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const clip = await page.evaluate(`(() => ({
    x: 0,
    y: 0,
    width: document.documentElement.clientWidth,
    height: document.documentElement.scrollHeight,
    scale: 1,
  }))()`)
  const { data } = await page.send('Page.captureScreenshot', {
    format: 'png',
    fromSurface: true,
    captureBeyondViewport: true,
    clip,
  })
  await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
}

function installApiFixture(page) {
  return page.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      localStorage.setItem('manage-template.theme', 'light');
      localStorage.setItem('manage-template.locale', 'es');
      window.__verified = false;
      window.__rateLimitTest = false;
      window.__retryAfter = 42;
      window.__requests = [];
      const currentUser = () => ({ data: {
        id: 42,
        name: 'Cuenta pendiente',
        email: 'pending@example.test',
        email_verified: window.__verified,
        email_verified_at: window.__verified ? new Date().toISOString() : null,
        permissions: { manage_templates: false },
        roles: ['Invitado'],
      }});
      window.fetch = async (request, ...options) => {
        const url = new URL(typeof request === 'string' ? request : request.url, location.href);
        const method = options[0]?.method || request?.method || 'GET';
        window.__requests.push({ path: url.pathname, method });
        if (url.pathname === '/sanctum/csrf-cookie') {
          document.cookie = 'XSRF-TOKEN=fixture; path=/; SameSite=Lax';
          return new Response(null, { status: 204 });
        }
        if (url.pathname === '/api/v1/account/me') return Response.json(currentUser());
        if (url.pathname === '/api/v1/account/overview') {
          return Response.json({ data: {
            profile: { plan: 'guest' },
            metrics: { available: 0, customized: 0, purchased: 0, published: 0 },
            capabilities: { checkout: false, customize: true, publish: false, download: false },
          }});
        }
        if (url.pathname === '/api/v1/account/email/verification/status') {
          return Response.json({ data: {
            email_verified: window.__verified,
            delivery_status: window.__verified ? null : 'sent',
            can_verify: !window.__verified,
            retry_after_seconds: window.__retryAfter,
            expires_at: window.__verified ? null : new Date(Date.now() + 600000).toISOString(),
          }});
        }
        if (url.pathname === '/api/v1/account/email/verification/verify') {
          if (window.__googleSignupProofRequired) {
            return Response.json({
              message: 'Google sign-up must be verified with a code from this session.',
              code: 'google_signup_session_proof_required',
            }, { status: 409 });
          }
          const payload = JSON.parse(options[0]?.body || '{}');
          if (payload.code !== '135790') {
            return Response.json({ message: 'Invalid code', code: 'invalid_verification_code', remaining_attempts: 4 }, { status: 422 });
          }
          window.__verified = true;
          return Response.json(currentUser());
        }
        if (url.pathname === '/api/v1/account/email/verification/send' && window.__rateLimitTest) {
          return Response.json({ message: 'Too many requests', code: 'too_many_requests', retry_after_seconds: 42 }, {
            status: 429,
            headers: { 'Retry-After': '42' },
          });
        }
        if (url.pathname === '/api/v1/account/checkout/attempts') {
          return Response.json({ message: 'Verify your email', code: 'email_not_verified' }, { status: 403 });
        }
        return Response.json({ data: [] });
      };
    `,
  })
}

test(
  'deferred verification supports OTP input, responsive themes, interception and explicit purchase reconfirmation',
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
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__pageReady = false;',
    })
    await installApiFixture(page)
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await page.send('Page.navigate', { url: origin + '/dashboard' })
    try {
      await waitFor(
        () =>
          page.evaluate(
            "Boolean(document.querySelector('.admin-content') && document.querySelector('.admin-topbar') && !document.querySelector('#app-boot'))",
          ),
        'the authenticated dashboard for an unverified account',
      )
    } catch (failure) {
      const state = await page.evaluate(`JSON.stringify({
      text: document.body.innerText.slice(0, 500),
      requests: window.__requests,
      errors: window.__clientErrors || [],
    })`)
      throw new Error(failure.message + '; browser state: ' + state, { cause: failure })
    }

    const intercepted = await page.evaluate(`(async () => {
    const { api } = await import('/src/core/api.js');
    try {
      await api('/api/v1/account/checkout/attempts', { method: 'POST', body: { product: 'pass' } });
      return false;
    } catch (failure) {
      return failure.code === 'email_not_verified';
    }
  })()`)
    assert.equal(intercepted, true)
    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.email-verification-page input[data-otp-index]'))",
        ),
      'the OTP screen after the 403 interceptor stores the pending purchase',
    )
    await waitFor(
      () => page.evaluate("document.querySelectorAll('.otp-input input').length === 6"),
      'all six code inputs',
    )
    await saveScreenshot(page, 'email-verification-desktop-light-es.png')

    const desktop = await page.evaluate(`(() => ({
    width: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
    codeInputs: [...document.querySelectorAll('.otp-input input')].map(input => ({
      minHeight: getComputedStyle(input).minHeight,
      autocomplete: input.autocomplete,
      inputmode: input.inputMode,
    })),
    primaryContrast: (() => {
      const button = document.querySelector('.email-verification-primary');
      const rgb = value => value.match(/[\\d.]+/g).slice(0, 3).map(Number).map(channel => {
        channel /= 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      const [foreground, background] = [getComputedStyle(button).color, getComputedStyle(button).backgroundColor].map(rgb);
      const luminance = channels => channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
      const [first, second] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
      return (first + 0.05) / (second + 0.05);
    })(),
    buttons: [...document.querySelectorAll('.email-verification-page button')].map(button => {
      const rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
  }))()`)
    assert.equal(desktop.scrollWidth, desktop.width)
    assert.equal(desktop.codeInputs.length, 6)
    assert.equal(desktop.codeInputs[0].autocomplete, 'one-time-code')
    assert.equal(desktop.codeInputs[0].inputmode, 'numeric')
    assert.ok(desktop.codeInputs.every(({ minHeight }) => Number.parseFloat(minHeight) >= 44))
    assert.ok(desktop.primaryContrast >= 4.5)
    assert.ok(desktop.buttons.every(({ width, height }) => width >= 44 && height >= 44))
    const resendState = await page.evaluate(`(() => {
    const button = document.querySelector('.email-verification-resend');
    return { disabled: button.disabled, label: button.textContent.trim() };
  })()`)
    assert.equal(resendState.disabled, true)
    assert.match(resendState.label, /42/)

    await page.evaluate("document.querySelector('.email-verification-icon-button').click()")
    await waitFor(
      () => page.evaluate("document.documentElement.dataset.theme === 'dark'"),
      'dark mode',
    )
    const darkPrimaryContrast = await page.evaluate(`(() => {
      const button = document.querySelector('.email-verification-primary');
      const toLinear = value => value.match(/[\\d.]+/g).slice(0, 3).map(Number).map(channel => {
        channel /= 255;
        return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
      });
      const luminance = color => {
        const [red, green, blue] = toLinear(color);
        return red * 0.2126 + green * 0.7152 + blue * 0.0722;
      };
      const styles = getComputedStyle(button);
      const [foreground, background] = [styles.color, styles.backgroundColor].map(luminance).sort((a, b) => b - a);
      return {
        ratio: (foreground + 0.05) / (background + 0.05),
        color: styles.color,
        background: styles.backgroundColor,
        opacity: styles.opacity,
      };
    })()`)
    assert.ok(darkPrimaryContrast.ratio >= 4.5, JSON.stringify(darkPrimaryContrast))
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await saveScreenshot(page, 'email-verification-mobile-dark-es.png')
    const mobile = await page.evaluate(`(() => ({
      width: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
      otpTargetHeights: [...document.querySelectorAll('.otp-input input')].map(input => input.getBoundingClientRect().height),
    }))()`)
    assert.equal(mobile.scrollWidth, mobile.width)
    assert.ok(mobile.otpTargetHeights.every((height) => height >= 44))
    await page.evaluate(
      "document.querySelector('.email-verification-language button:nth-child(2)').click()",
    )
    await waitFor(
      () => page.evaluate("document.documentElement.lang === 'en'"),
      'English verification copy',
    )
    const englishCopy = await page.evaluate(
      "document.querySelector('.email-verification-description').textContent",
    )
    assert.match(englishCopy, /Check your spam or promotions folder too/)
    await page.evaluate(
      "document.querySelector('.email-verification-language button:nth-child(1)').click()",
    )
    await waitFor(
      () => page.evaluate("document.documentElement.lang === 'es'"),
      'Spanish verification copy',
    )

    const inputBehavior = await page.evaluate(`(async () => {
    const fields = [...document.querySelectorAll('.otp-input input')];
    fields[0].focus();
    fields[0].value = '7';
    fields[0].dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: '7' }));
    const advanced = document.activeElement?.dataset.otpIndex === '1';
    fields[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }));
    const backspaced = document.activeElement?.dataset.otpIndex === '0';
    await new Promise(requestAnimationFrame);
    const backspaceCleared = fields[0].value === '';
    const paste = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '135790' } });
    fields[0].dispatchEvent(paste);
    return { advanced, backspaced, backspaceCleared, pastePrevented: paste.defaultPrevented };
  })()`)
    assert.deepEqual(inputBehavior, {
      advanced: true,
      backspaced: true,
      backspaceCleared: true,
      pastePrevented: true,
    })

    await waitFor(
      () =>
        page.evaluate(
          "Boolean(document.querySelector('.email-verification-primary')?.textContent.includes('Revisar oferta'))",
        ),
      'the purchase confirmation view after successful verification',
    )
    const afterVerify = await page.evaluate(`(() => ({
    verified: window.__verified,
    protectedCheckoutRequests: window.__requests.filter(request => request.path === '/api/v1/account/checkout/attempts').length,
    verificationRequests: window.__requests.filter(request => request.path === '/api/v1/account/email/verification/verify').length,
    userRefreshes: window.__requests.filter(request => request.path === '/api/v1/account/me').length,
  }))()`)
    assert.equal(afterVerify.verified, true)
    assert.equal(afterVerify.protectedCheckoutRequests, 1)
    assert.equal(afterVerify.verificationRequests, 1)
    assert.ok(afterVerify.userRefreshes >= 2)

    const rateLimit = await page.evaluate(`(async () => {
    window.__rateLimitTest = true;
    const { api } = await import('/src/core/api.js');
    try {
      await api('/api/v1/account/email/verification/send', { method: 'POST' });
      return null;
    } catch (failure) {
      return { status: failure.status, code: failure.code, retryAfterSeconds: failure.retryAfterSeconds };
    }
  })()`)
    assert.deepEqual(rateLimit, { status: 429, code: 'too_many_requests', retryAfterSeconds: 42 })
  },
)

test(
  'expires a stale Google signup session and explains that verification must restart',
  { timeout: 60_000 },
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
      width: 1280,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await page.send('Page.navigate', {
      url: origin + '/verify-email?returnTo=%2Ftemplates%2F42%2Fcheckout',
    })
    await waitFor(
      () =>
        page.evaluate(
          "document.querySelectorAll('.email-verification-page .otp-input input').length === 6",
        ),
      'the OTP inputs for a pending Google signup',
    )

    await page.evaluate('window.__googleSignupProofRequired = true')
    await page.evaluate(`(() => {
      const input = document.querySelector('.email-verification-page .otp-input input');
      input.focus();
      const paste = new Event('paste', { bubbles: true, cancelable: true });
      Object.defineProperty(paste, 'clipboardData', { value: { getData: () => '135790' } });
      input.dispatchEvent(paste);
    })()`)

    await waitFor(
      () =>
        page.evaluate(
          "location.pathname === '/login' && location.search.includes('google_error=signup_session_proof_required')",
        ),
      'the login route after the backend expires the stale session',
    )
    const spanish = await page.evaluate(`(() => ({
      message: document.querySelector('.auth-feedback--error')?.textContent.trim(),
      otpVisible: Boolean(document.querySelector('.email-verification-page')),
      path: location.pathname,
      googleError: new URLSearchParams(location.search).get('google_error'),
      redirect: new URLSearchParams(location.search).get('redirect'),
    }))()`)
    assert.match(spanish.message, /debe reiniciarse/)
    assert.equal(spanish.otpVisible, false)
    assert.equal(spanish.path, '/login')
    assert.equal(spanish.googleError, 'signup_session_proof_required')
    assert.equal(spanish.redirect, '/templates/42/checkout')

    await page.evaluate("document.querySelector('.auth-language button:nth-child(2)').click()")
    await waitFor(
      () => page.evaluate("document.documentElement.lang === 'en'"),
      'English login copy',
    )
    const english = await page.evaluate(
      "document.querySelector('.auth-feedback--error')?.textContent.trim()",
    )
    assert.match(english, /email verification must be restarted/i)
  },
)
