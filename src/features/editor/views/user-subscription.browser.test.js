import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'subscription view hides the account role, shows the plan and stored expiry, and reflects checkout availability',
  { timeout: 45_000 },
  async (context) => {
    const browser = await openChromiumPage(context)
    if (!browser) return
    const { send, evaluate } = browser
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const query = new URL(location.href).searchParams;
        const locale = query.get('locale') || 'es';
        const checkout = query.get('checkout') || 'available';
        const schedule = query.get('schedule') === 'scheduled';
        localStorage.setItem('manage-template.locale', locale);
        localStorage.setItem('manage-template.theme', locale === 'es' ? 'light' : 'dark');
        const nativeFetch = window.fetch.bind(window);
        const response = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status, headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          if (url.pathname === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=subscription-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (url.pathname === '/api/v1/account/me') return response({ data: {
            id: 82, name: 'Subscription User', email: 'subscription@example.test',
            permissions: {}, roles: ['Invitado'],
          }});
          if (url.pathname === '/api/v1/account/overview') return response({ data: {
            profile: {
              name: 'Subscription User', email: 'subscription@example.test',
              roles: ['Invitado'], plan: 'plus', plan_ends_at: '2027-01-13T16:00:00.000Z',
            },
            metrics: { available: 0, customized: 0, purchased: 0, published: 0 },
            capabilities: { checkout: false },
          }});
          if (url.pathname === '/api/v1/account/subscription') return response({ data: {
            status: 'active',
            current: { plan_key: 'plus', status: 'active' },
            future_change: schedule ? {
              plan_key: 'pro', starts_at: '2027-01-13T16:00:00.000Z',
              ends_at: '2027-02-12T16:00:00.000Z', operation: 'plan_change', status: 'scheduled',
            } : null,
          }});
          if (url.pathname === '/api/v1/public/plans/availability') {
            if (checkout === 'error') return Promise.reject(new TypeError('fixture network error'));
            return response({ available: checkout !== 'disabled' });
          }
          if (url.pathname === '/api/v1/public/plans') return response({ data: [{
            key: 'plus', name: 'PLUS', type: 'subscription', price_state: 'confirmed',
            prices: [{ id: 4, currency: 'PEN', amount_minor: 1990,
              checkout_methods: checkout === 'no-methods' ? [] : [{ key: 'card', provider: 'mercadopago' }],
            }],
          }] });
          if (url.pathname.startsWith('/api/v1/')) return response({ data: [] });
          return nativeFetch(request, ...options);
        };
      `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const scenarios = [
      {
        locale: 'es',
        checkout: 'available',
        width: 390,
        height: 1000,
        sidebarRole: 'Usuario',
        plan: 'PLUS',
        date: '13 de enero de 2027 a las 11:00:00 a. m. PET',
        notice: null,
        screenshot: 'subscription-390-es.png',
      },
      {
        locale: 'en',
        checkout: 'available',
        width: 1440,
        height: 900,
        sidebarRole: 'User',
        plan: 'PLUS',
        date: 'January 13, 2027 at 11:00:00 AM GMT-5',
        notice: null,
        schedule: 'scheduled',
        futurePlan: 'PRO',
        futureTitle: 'Scheduled plan change',
        futureNotice:
          'A prepaid scheduled change cannot be canceled automatically. Contact support for help.',
        screenshot: 'subscription-scheduled-1440-en.png',
      },
      {
        locale: 'es',
        checkout: 'available',
        width: 390,
        height: 1000,
        sidebarRole: 'Usuario',
        plan: 'PLUS',
        date: '13 de enero de 2027 a las 11:00:00 a. m. PET',
        notice: null,
        schedule: 'scheduled',
        futurePlan: 'PRO',
        futureTitle: 'Cambio de plan programado',
        futureNotice:
          'Un cambio prepago programado no se puede cancelar automáticamente. Contacta a soporte para recibir ayuda.',
        screenshot: 'subscription-scheduled-390-es.png',
      },
      {
        locale: 'en',
        checkout: 'disabled',
        width: 1440,
        height: 900,
        sidebarRole: 'User',
        plan: 'PLUS',
        date: 'January 13, 2027 at 11:00:00 AM GMT-5',
        notice: 'Plan purchases and renewals are currently unavailable.',
        screenshot: 'subscription-1440-en-disabled.png',
      },
      {
        locale: 'es',
        checkout: 'no-methods',
        width: 390,
        height: 1000,
        sidebarRole: 'Usuario',
        plan: 'PLUS',
        date: '13 de enero de 2027 a las 11:00:00 a. m. PET',
        notice: 'La contratación y renovación de planes no están disponibles en este momento.',
      },
      {
        locale: 'es',
        checkout: 'error',
        width: 390,
        height: 1000,
        sidebarRole: 'Usuario',
        plan: 'PLUS',
        date: '13 de enero de 2027 a las 11:00:00 a. m. PET',
        notice: null,
      },
    ]
    const screenshotDirectory = process.env.USER_SUBSCRIPTION_SCREENSHOT_DIR
      ? resolve(process.env.USER_SUBSCRIPTION_SCREENSHOT_DIR)
      : resolve(process.cwd(), '..', 'review-artifacts', 'subscriptions-stage2')
    await mkdir(screenshotDirectory, { recursive: true })

    for (const scenario of scenarios) {
      await send('Emulation.setDeviceMetricsOverride', {
        width: scenario.width,
        height: scenario.height,
        deviceScaleFactor: 1,
        mobile: scenario.width < 768,
      })
      await send('Page.navigate', {
        url: `${origin}/dashboard/subscription?locale=${scenario.locale}&checkout=${scenario.checkout}${scenario.schedule ? `&schedule=${scenario.schedule}` : ''}`,
      })
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('.user-subscription-page') && document.querySelector('.subscription-surface h2'))",
          ),
        `${scenario.locale} subscription page content`,
      )
      const expectedCheckoutState =
        scenario.checkout === 'available'
          ? 'available'
          : ['disabled', 'no-methods'].includes(scenario.checkout)
            ? 'disabled'
            : 'unknown'
      await waitFor(
        () =>
          evaluate(
            `document.querySelector('.user-subscription-page')?.dataset.checkoutState === '${expectedCheckoutState}'`,
          ),
        `${scenario.checkout} checkout state`,
      )
      await waitFor(
        () => evaluate("!document.querySelector('#app-boot')"),
        `${scenario.locale} app boot overlay dismissal`,
      )
      if (scenario.schedule) {
        await waitFor(
          () => evaluate('Boolean(document.querySelector(".subscription-future-change"))'),
          `${scenario.locale} scheduled plan change`,
        )
      }

      const rendered = await evaluate(`(() => ({
        sidebarRole: document.querySelector('.user-sidebar-profile small')?.innerText.trim() || '',
        headerRole: document.querySelector('.account-name small')?.innerText.trim() || '',
        plan: document.querySelector('.subscription-surface h2')?.innerText.trim() || '',
        date: document.querySelector('p.muted')?.innerText.trim() || '',
        notice: document.querySelector('.subscription-message')?.innerText.trim() || '',
        futureChange: document.querySelector('.subscription-future-change')?.innerText.trim() || '',
        pageText: document.querySelector('.user-subscription-page')?.innerText || '',
        futureTitle: document.querySelector('.subscription-future-change .section-kicker')?.innerText.trim() || '',
        hasRoleRow: Boolean(document.querySelector('.user-subscription-page .settings-row')),
        checkoutState: document.querySelector('.user-subscription-page')?.dataset.checkoutState || '',
        scrollWidth: document.documentElement.scrollWidth,
        viewportWidth: window.innerWidth,
      }))()`)
      assert.equal(rendered.hasRoleRow, false)
      assert.equal(rendered.sidebarRole, scenario.sidebarRole)
      assert.equal(rendered.headerRole, scenario.sidebarRole)
      assert.equal(rendered.plan, scenario.plan)
      assert.equal(rendered.checkoutState, expectedCheckoutState)
      assert.ok(
        rendered.date.includes(scenario.date),
        `${scenario.locale} expiry: ${rendered.date}`,
      )
      if (scenario.notice) assert.ok(rendered.notice.includes(scenario.notice), rendered.notice)
      else assert.equal(rendered.notice, '')
      if (scenario.futurePlan) {
        assert.ok(rendered.futureChange.includes(scenario.futurePlan), rendered.futureChange)
        assert.equal(rendered.futureTitle, scenario.futureTitle.toLocaleUpperCase(scenario.locale))
        assert.ok(rendered.futureChange.includes(scenario.futureNotice), rendered.futureChange)
        assert.ok(
          rendered.futureChange.includes(scenario.locale === 'es' ? 'Empieza el' : 'Starts on'),
          rendered.futureChange,
        )
        assert.ok(
          rendered.futureChange.includes(
            scenario.locale === 'es' ? 'beneficios actuales' : 'benefits continue',
          ),
          rendered.futureChange,
        )
      } else {
        assert.equal(rendered.futureChange, '')
      }
      assert.equal(
        rendered.pageText.includes(scenario.locale === 'es' ? 'Invitado' : 'Guest'),
        false,
      )
      assert.ok(rendered.scrollWidth <= rendered.viewportWidth + 1)

      if (screenshotDirectory && scenario.screenshot) {
        const { data } = await send('Page.captureScreenshot', { format: 'png', fromSurface: true })
        await writeFile(join(screenshotDirectory, scenario.screenshot), Buffer.from(data, 'base64'))
      }
    }
  },
)
