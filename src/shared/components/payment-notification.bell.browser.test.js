import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../tests/chromium.js'

const notices = [
  {
    id: '1deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
    data: {
      event: 'payment_review_required',
      product_type: 'template',
      product_name: 'Árbol de Navidad de la Esperanza',
      amount_minor: 1990,
      currency: 'PEN',
      attempt_uuid: '2deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
      url: '/admin/payments?attempt_uuid=2deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
    },
    read_at: null,
    created_at: '2026-12-04T12:00:00.000Z',
  },
  {
    id: '3deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
    data: {
      event: 'payment_review_required',
      product_type: 'pass',
      product_name: 'PLUS',
      amount_minor: 4200,
      currency: 'PEN',
      attempt_uuid: '4deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
      url: '/admin/payments?attempt_uuid=4deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
    },
    read_at: null,
    created_at: '2026-12-04T11:45:00.000Z',
  },
]

async function captureScreenshot(page, filename) {
  const directory = process.env.PAYMENT_NOTIFICATION_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
  await writeFile(resolve(directory, filename), Buffer.from(data, 'base64'))
}

test(
  'payment notifications stay unread and admin review details fit desktop and mobile',
  { timeout: 60_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        localStorage.setItem('manage-template.locale', 'es');
        localStorage.setItem('manage-template.theme', 'dark');
        window.__notificationCalls = [];
        window.__notificationUnread = 2;
        const noticeRows = ${JSON.stringify(notices)};
        const nativeFetch = window.fetch.bind(window);
        window.fetch = async (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const method = options[0]?.method || (typeof request === 'object' ? request.method : 'GET') || 'GET';
          window.__notificationCalls.push({ path: url.pathname, method });
          if (url.pathname === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=notification-csrf; Path=/';
            return new Response(null, { status: 204 });
          }
          if (url.pathname === '/api/v1/account/me') {
            return Response.json({ data: {
              id: 1,
              name: 'Demo Administrator',
              email: 'admin@example.test',
              permissions: { manage_templates: true },
            } });
          }
          if (url.pathname === '/api/v1/admin/payment-notifications/read-all' && method === 'POST') {
            window.__notificationUnread = 0;
            return Response.json({ unread_count: 0 });
          }
          if (url.pathname === '/api/v1/admin/payment-notifications') {
            return Response.json({
              data: noticeRows.map(row => ({ ...row, read_at: window.__notificationUnread ? row.read_at : new Date().toISOString() })),
              unread_count: window.__notificationUnread,
              meta: { current_page: 1, last_page: 1, per_page: Number(url.searchParams.get('per_page') || 20), total: 2 },
            });
          }
          if (url.pathname === '/api/v1/admin/payment-attempts/2deedc9f-31f5-4fd5-8a7e-a49e6baec6e8') {
            return Response.json({ data: {
              uuid: '2deedc9f-31f5-4fd5-8a7e-a49e6baec6e8',
              product_type: 'template',
              product_name: 'Árbol de Navidad de la Esperanza',
              provider: 'mercadopago',
              environment: 'test',
              payment_method: 'card',
              status: 'pending',
              amount_minor: 1990,
              currency: 'PEN',
              manual_review_required: true,
              review_reason: 'hosted_payment_mismatch',
              created_at: '2026-12-04T12:00:00.000Z',
            } });
          }
          if (url.pathname === '/api/v1/public/plans/availability') return Response.json({ available: true });
          if (url.pathname.startsWith('/api/v1/')) return Response.json({ data: [] });
          return nativeFetch(request, ...options);
        };
      `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    await send('Page.navigate', { url: origin + '/admin/notifications' })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.payment-notification-history'))"),
      'the admin notification history page',
    ).catch(async () => {
      throw new Error(
        await evaluate(
          'JSON.stringify({ href: location.href, text: document.body.innerText, calls: window.__notificationCalls })',
        ),
      )
    })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'the application startup screen to finish before capturing the notification UI',
    )

    await evaluate("document.querySelector('.payment-notification-trigger').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.payment-notification-trigger')?.getAttribute('aria-expanded') === 'true'",
        ),
      'the notification popover to open',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.payment-notification-popover .payment-notification-item').length === 2",
        ),
      'two review notices in the bell',
    ).catch(async () => {
      throw new Error(
        await evaluate(
          'JSON.stringify({ text: document.body.innerText, calls: window.__notificationCalls })',
        ),
      )
    })
    await evaluate('new Promise(resolve => setTimeout(resolve, 250))')
    const desktop = await evaluate(`(() => {
      const trigger = document.querySelector('.payment-notification-trigger');
      const popover = document.querySelector('.payment-notification-popover');
      const rect = popover.getBoundingClientRect();
      return {
        unread: trigger.querySelector('.payment-notification-count')?.textContent?.trim(),
        expanded: trigger.getAttribute('aria-expanded'),
        theme: document.documentElement.dataset.theme,
        width: rect.width,
        right: rect.right,
        viewport: innerWidth,
        readRequests: window.__notificationCalls.filter(call => call.path.endsWith('/read-all')).length,
      };
    })()`)
    assert.deepEqual(desktop, {
      unread: '2',
      expanded: 'true',
      theme: 'dark',
      width: desktop.width,
      right: desktop.right,
      viewport: 1440,
      readRequests: 0,
    })
    const desktopList = await evaluate(`(() => {
      const panel = document.querySelector('.payment-notification-popover');
      const list = panel.querySelector('.payment-notification-list');
      const lastItem = list.querySelectorAll('.payment-notification-item').item(1);
      const footer = panel.querySelector('.payment-notification-footer');
      return {
        listWidth: list.clientWidth,
        listScrollWidth: list.scrollWidth,
        footerPosition: getComputedStyle(footer).position,
        footerTop: footer.getBoundingClientRect().top,
        lastItemBottom: lastItem.getBoundingClientRect().bottom,
      };
    })()`)
    assert.ok(desktopList.listScrollWidth <= desktopList.listWidth + 1)
    assert.equal(desktopList.footerPosition, 'static')
    assert.ok(desktopList.footerTop >= desktopList.lastItemBottom)
    assert.ok(desktop.width <= 400 && desktop.right <= desktop.viewport)
    await captureScreenshot(page, 'payment-notifications-desktop-dark.png')

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await evaluate(`(() => {
      document.documentElement.dataset.theme = 'light';
      localStorage.setItem('manage-template.theme', 'light');
    })()`)
    await send('Page.reload')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.payment-notification-history'))"),
      'the notification history after switching to a mobile viewport',
    )
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'the application startup screen to finish on mobile',
    )
    await evaluate(`(() => {
      localStorage.setItem('manage-template.theme', 'light');
      document.documentElement.dataset.theme = 'light';
    })()`)
    await evaluate("document.querySelector('.payment-notification-trigger').click()")
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.payment-notification-trigger')?.getAttribute('aria-expanded') === 'true'",
        ),
      'the mobile notification popover to open',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.payment-notification-popover .payment-notification-item').length === 2",
        ),
      'the mobile notification entries to load',
    )
    await evaluate('new Promise(resolve => setTimeout(resolve, 250))')
    const mobilePopoverOpen = await evaluate(
      "document.querySelector('.payment-notification-trigger')?.getAttribute('aria-expanded') === 'true'",
    )
    if (!mobilePopoverOpen) {
      await evaluate("document.querySelector('.payment-notification-trigger').click()")
    }
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.payment-notification-trigger')?.getAttribute('aria-expanded') === 'true'",
        ),
      'the notification popover to open at mobile width',
    )
    await evaluate('new Promise(resolve => setTimeout(resolve, 250))')
    const mobile = await evaluate(`(() => {
      const popover = document.querySelector('.payment-notification-popover');
      const rect = popover.getBoundingClientRect();
      const panel = document.querySelector('.payment-notification-popover');
      const list = panel.querySelector('.payment-notification-list');
      const lastItem = list.querySelectorAll('.payment-notification-item').item(1);
      const footer = panel.querySelector('.payment-notification-footer');
      const pagination = document.querySelector('.payment-notification-pagination');
      return {
        width: rect.width, left: rect.left, right: rect.right, viewport: innerWidth, theme: document.documentElement.dataset.theme,
        scrollWidth: document.documentElement.scrollWidth,
        listWidth: list.clientWidth,
        listScrollWidth: list.scrollWidth,
        footerPosition: getComputedStyle(footer).position,
        footerTop: footer.getBoundingClientRect().top,
        lastItemBottom: lastItem.getBoundingClientRect().bottom,
        paginationPosition: getComputedStyle(pagination).position,
      };
    })()`)
    assert.equal(mobile.theme, 'light')
    assert.ok(mobile.width <= 370 && mobile.left >= 0 && mobile.right <= mobile.viewport)
    assert.ok(mobile.listScrollWidth <= mobile.listWidth + 1)
    assert.equal(mobile.footerPosition, 'static')
    assert.ok(mobile.footerTop >= mobile.lastItemBottom)
    assert.equal(mobile.paginationPosition, 'static')
    assert.ok(mobile.scrollWidth <= mobile.viewport)
    await captureScreenshot(page, 'payment-notifications-mobile-light.png')

    await evaluate("document.querySelector('.payment-notification-mark-all').click()")
    await waitFor(
      () => evaluate("!document.querySelector('.payment-notification-count')"),
      'all notification count to clear after the explicit action',
    )
    assert.equal(
      await evaluate(
        "window.__notificationCalls.filter(call => call.path.endsWith('/read-all')).length",
      ),
      1,
    )

    await send('Page.navigate', {
      url:
        origin +
        '/admin/payments?attempt_uuid=2deedc9f-31f5-4fd5-8a7e-a49e6baec6e8&product_type=template',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.admin-payment-review'))"),
      'the protected payment attempt review view',
      15_000,
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-review')?.innerText.includes('Árbol de Navidad de la Esperanza')",
        ),
      'the canonical payment attempt data',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-review-reason')?.innerText.includes('La sesión de pago alojado requiere una revisión adicional.')",
        ),
      'the localized hosted payment review reason',
    )
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'the application startup screen to finish on the payment review view',
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await evaluate(`(() => {
      localStorage.setItem('manage-template.theme', 'dark');
      document.documentElement.dataset.theme = 'dark';
    })()`)
    await waitFor(
      () =>
        evaluate(
          "parseFloat(getComputedStyle(document.querySelector('.admin-body')).marginLeft) >= 200",
        ),
      'the desktop admin sidebar transition to finish',
    )
    const desktopReview = await evaluate(`(() => ({
      theme: document.documentElement.dataset.theme,
      scrollWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      columns: getComputedStyle(document.querySelector('.admin-payment-review-fields')).gridTemplateColumns,
      headingLeft: document.querySelector('.admin-payment-review .page-heading').getBoundingClientRect().left,
      bodyLeft: document.querySelector('.admin-body').getBoundingClientRect().left,
      footerPosition: getComputedStyle(document.querySelector('.admin-bottom')).position,
    }))()`)
    assert.equal(desktopReview.theme, 'dark')
    assert.ok(desktopReview.scrollWidth <= desktopReview.viewport)
    assert.equal(desktopReview.columns.split(' ').length, 2)
    assert.ok(desktopReview.bodyLeft >= 200, JSON.stringify(desktopReview))
    assert.ok(desktopReview.headingLeft >= desktopReview.bodyLeft)
    assert.equal(desktopReview.footerPosition, 'static')
    await captureScreenshot(page, 'payment-review-desktop-dark.png')

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await evaluate(`(() => {
      localStorage.setItem('manage-template.theme', 'light');
      document.documentElement.dataset.theme = 'light';
    })()`)
    await waitFor(
      () =>
        evaluate(
          "parseFloat(getComputedStyle(document.querySelector('.admin-body')).marginLeft) <= 1",
        ),
      'the mobile admin layout transition to finish',
    )
    const mobileReview = await evaluate(`(() => ({
      theme: document.documentElement.dataset.theme,
      scrollWidth: document.documentElement.scrollWidth,
      viewport: innerWidth,
      columns: getComputedStyle(document.querySelector('.admin-payment-review-fields')).gridTemplateColumns,
      cardWidth: document.querySelector('.admin-payment-review-card').getBoundingClientRect().width,
      bodyLeft: document.querySelector('.admin-body').getBoundingClientRect().left,
      footerPosition: getComputedStyle(document.querySelector('.admin-bottom')).position,
    }))()`)
    assert.equal(mobileReview.theme, 'light')
    assert.ok(mobileReview.scrollWidth <= mobileReview.viewport)
    assert.equal(mobileReview.columns.split(' ').length, 1)
    assert.ok(mobileReview.cardWidth >= 320)
    assert.ok(mobileReview.bodyLeft <= 1)
    assert.equal(mobileReview.footerPosition, 'static')
    await captureScreenshot(page, 'payment-review-mobile-light.png')
  },
)
