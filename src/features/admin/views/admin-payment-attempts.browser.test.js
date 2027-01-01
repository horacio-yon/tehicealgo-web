import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

const reviewDirectory = new URL(
  '../../../../review-artifacts/admin-payment-attempts/',
  import.meta.url,
)

async function captureScreenshot(browser, name) {
  const { data } = await browser.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: false,
  })
  await mkdir(reviewDirectory, { recursive: true })
  await writeFile(new URL(name, reviewDirectory), Buffer.from(data, 'base64'))
}

test(
  'admin reviews purchase attempts on desktop and mobile and opens an attempt detail',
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
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const nativeFetch = window.fetch.bind(window);
        const attempts = [
          {
            uuid: 'bd973d73-6113-4ee7-b53c-9bfae65134c2', product_type: 'template',
            buyer_name: 'Marta Buyer', buyer_email: 'marta@example.test',
            product_name: 'Holiday Gift', provider: 'mercadopago', environment: 'live',
            payment_method: 'card', status: 'pending', amount_minor: 2000, currency: 'PEN',
            created_at: '2026-12-13T08:13:45.000Z', manual_review_required: true,
          },
          {
            uuid: '2b26df3c-72d5-4791-81c9-b4f709ab9f18', product_type: 'pass',
            buyer_name: 'Alex Buyer', buyer_email: 'alex@example.test',
            product_name: 'plus', provider: 'culqi', environment: 'test',
            payment_method: 'card', status: 'succeeded', amount_minor: 4200, currency: 'PEN',
            created_at: '2026-12-12T12:00:00.000Z', manual_review_required: false,
          },
        ];
        const orphanNotification = {
          case_id: 'notification:78', notification_id: 78, product_type: 'notification',
          buyer_name: 'Provider notification', buyer_email: '', product_name: 'Failed provider notification',
          provider: 'mercadopago', environment: 'test', payment_method: 'webhook', status: 'failed',
          created_at: '2026-12-13T08:13:45.000Z', manual_review_required: true,
          review_reason: 'failed_notification_without_session', age_seconds: 840,
          evidence: { event_type: 'order', attempts: 4, event_hash: 'hash-event', resource_hash: 'hash-resource' },
        };
        window.adminPaymentNotificationTriaged = false;
        window.adminPaymentTriageRequests = [];
        window.adminPaymentAttemptRequests = [];
        window.adminPaymentReviewRequests = [];
        window.adminPaymentReviewActionRequests = [];
        const reply = (body, status = 200) => Promise.resolve(new Response(JSON.stringify(body), {
          status, headers: { 'Content-Type': 'application/json' },
        }));
        window.fetch = (request, ...options) => {
          const url = new URL(typeof request === 'string' ? request : request.url, location.href);
          const path = url.pathname;
          if (path === '/sanctum/csrf-cookie') {
            document.cookie = 'XSRF-TOKEN=browser-test; path=/';
            return Promise.resolve(new Response(null, { status: 204 }));
          }
          if (path === '/api/v1/account/me') return reply({ data: {
            id: 92, name: 'Administrator', email: 'admin@example.test',
            permissions: { manage_templates: true }, roles: ['Admin'],
          }});
          if (path === '/api/v1/admin/payment-notifications')
            return reply({ data: [], unread_count: 0 });
          if (path === '/api/v1/admin/payment-attempts') {
            window.adminPaymentAttemptRequests.push(url.search);
            const query = url.searchParams;
            const search = (query.get('q') || '').toLowerCase();
            const productType = query.get('product_type');
            const filtered = attempts.filter((attempt) => {
              const matchesSearch = !search || [attempt.buyer_name, attempt.buyer_email,
                attempt.product_name, attempt.uuid].some((value) => value.toLowerCase().includes(search));
              return matchesSearch && (!productType || attempt.product_type === productType);
            });
            const perPage = Number(query.get('per_page') || 20);
            const page = Number(query.get('page') || 1);
            return reply({ data: filtered.slice((page - 1) * perPage, page * perPage), meta: {
              current_page: page, last_page: Math.max(1, Math.ceil(filtered.length / perPage)),
              per_page: perPage, total: filtered.length,
            }});
          }
          if (path === '/api/v1/admin/payment-review-cases') {
            window.adminPaymentReviewRequests.push(url.search);
            const cases = attempts.filter((attempt) => attempt.manual_review_required).map((attempt) => ({
              ...attempt,
              review_reason: attempt.product_type === 'template' ? 'provider_resource_mismatch' : 'subscription_timeline_conflict',
              age_seconds: 840,
              evidence: {
                provider_reference_recorded: true,
                capture_reference_recorded: false,
                hosted_session: { review_required: true },
              },
            }));
            if (!window.adminPaymentNotificationTriaged) cases.unshift(orphanNotification);
            const perPage = Number(url.searchParams.get('per_page') || 20);
            const page = Number(url.searchParams.get('page') || 1);
            return reply({ data: cases.slice((page - 1) * perPage, page * perPage), meta: {
              current_page: page, last_page: Math.max(1, Math.ceil(cases.length / perPage)),
              per_page: perPage, total: cases.length,
            }});
          }
          if (path === '/api/v1/admin/payment-review-notifications/78/triage') {
            window.adminPaymentTriageRequests.push({ method: options[0]?.method || request.method });
            window.adminPaymentNotificationTriaged = true;
            return reply({ data: {
              outcome: 'orphan_notification_triaged', notification_id: 78,
              disposition: 'reviewed_no_matching_session', notification_processed: false,
              payment_changed: false, access_changed: false,
            } });
          }
          if (path.includes('/api/v1/admin/payment-review-cases/')) {
            const action = path.split('/').at(-1);
            const method = options[0]?.method || request.method || 'GET';
            if (method === 'POST') window.adminPaymentReviewActionRequests.push(action);
            return reply({ data: { outcome: action === 'recheck' ? 'canonical_result_matched' : 'case_remains_open' } });
          }
          if (path.startsWith('/api/v1/admin/payment-attempts/')) {
            const attempt = attempts.find((item) => item.uuid === path.split('/').at(-1));
            return reply({ data: {
              uuid: attempt.uuid, product_type: attempt.product_type, product_name: attempt.product_name,
              provider: attempt.provider, environment: attempt.environment,
              payment_method: attempt.payment_method, status: attempt.status,
              amount_minor: attempt.amount_minor, currency: attempt.currency,
              manual_review_required: attempt.manual_review_required,
              review_reason: attempt.manual_review_required ? 'hosted_payment_mismatch' : null,
              created_at: attempt.created_at,
              evidence: {
                provider_reference_recorded: true,
                capture_reference_recorded: false,
                hosted_session: { review_required: true },
              },
              latest_action: {
                action: 'recheck', outcome: 'canonical_result_matched', operator_user_id: 92,
                canonical_status: 'succeeded', canonical_terms_match: true,
                canonical_amount_minor: 2000, canonical_currency: 'PEN',
                canonical_reference_hash: 'reference-hash-safe', canonical_event_hash: 'event-hash-safe',
              },
            }});
          }
          return path.startsWith('/api/v1/') ? reply({ data: [], meta: { total: 0 } }) : nativeFetch(request, ...options);
        };
      `,
    })

    await send('Page.navigate', { url: origin + '/admin/payments' })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'application boot screen dismissal',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempts-desktop-table tbody')?.innerText.includes('marta@example.test')",
        ),
      'desktop purchase attempt rows',
    )

    const desktopLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      tableDisplay: getComputedStyle(document.querySelector('.admin-payment-attempts-desktop-table')).display,
      rows: document.querySelectorAll('.admin-payment-attempts-desktop-table tbody tr').length,
    }))()`)
    assert.equal(desktopLayout.viewport, 1366)
    assert.ok(desktopLayout.document <= desktopLayout.viewport)
    assert.equal(desktopLayout.tableDisplay, 'block')
    assert.equal(desktopLayout.rows, 2)
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-payment-attempts-type-filter .p-select-label')?.textContent.trim()",
      ),
      'the product type filter displays its initial option',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.admin-payment-attempts-desktop-table tbody tr:nth-child(2)')?.innerText.includes('Plus')",
      ),
      'plan names use the same capitalization in the list and detail view',
    )
    await captureScreenshot(browser, 'desktop.png')

    await evaluate(
      "document.querySelector('.admin-payment-attempts-filters button[aria-pressed]')?.click()",
    )
    await waitFor(
      () => evaluate('window.adminPaymentReviewRequests.length > 0'),
      'review case list request',
    )
    await waitFor(
      () =>
        evaluate(
          "/provider|proveedor/i.test(document.querySelector('.admin-payment-attempts-desktop-table tbody')?.innerText || '')",
        ),
      'review reason and evidence in desktop list',
    )
    const reviewListText = await evaluate(
      "document.querySelector('.admin-payment-attempts-desktop-table tbody')?.innerText || ''",
    )
    assert.match(reviewListText, /14 min|14 minutos/i, 'the case age is shown in readable units')
    assert.match(reviewListText, /hosted|alojada/i, 'the summarized provider evidence is visible')
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-payment-attempts-desktop-table .p-datatable-mask')",
        ),
      'review case table loading overlay dismissal',
    )
    await captureScreenshot(browser, 'desktop-review-cases.png')
    await evaluate(`(() => {
      const notificationRow = [...document.querySelectorAll('.admin-payment-attempts-desktop-table tbody tr')]
        .find((row) => row.innerText.includes('Provider notification'));
      notificationRow?.querySelector('button')?.click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.admin-payment-notification-triage-form textarea'))",
        ),
      'orphan notification triage form',
    )
    assert.match(
      await evaluate(
        "document.querySelector('.admin-payment-notification-triage-form')?.innerText || ''",
      ),
      /(notification stays failed and unprocessed; payment and access stay unchanged|notificación seguirá fallida y sin procesar; no se modificarán pagos ni accesos)/i,
    )
    await evaluate(`(() => {
      const reason = document.querySelector('.admin-payment-notification-triage-form textarea');
      reason.value = 'No matching payment session was found';
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-payment-notification-triage-form button')?.disabled",
        ),
      'notification triage reason enables saving',
    )
    await evaluate(`(() => {
      const buttons = document.querySelectorAll('.admin-payment-notification-triage-form button');
      buttons[0]?.click();
    })()`)
    await waitFor(
      () => evaluate('window.adminPaymentTriageRequests.length === 1'),
      'orphan notification triage recorded',
    )

    await evaluate(`(() => {
      const input = document.querySelector('.admin-payment-attempts-search input');
      input.value = 'marta';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      document.querySelector('.admin-payment-attempts-filters button[type="submit"]').click();
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.admin-payment-attempts-desktop-table tbody tr').length === 1",
        ),
      'filtered attempt row',
    )
    assert.ok(
      await evaluate(
        "[...window.adminPaymentAttemptRequests, ...window.adminPaymentReviewRequests].some((query) => query.includes('q=marta'))",
      ),
      'the search field sends the buyer query to the API',
    )
    await evaluate(
      "document.querySelector('.admin-payment-attempts-desktop-table tbody a')?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-review-status h2')?.textContent === 'Holiday Gift'",
        ),
      'attempt detail view',
    )
    const canonicalEvidenceText = await evaluate(
      "document.querySelector('.admin-payment-review-evidence')?.innerText || ''",
    )
    assert.match(
      canonicalEvidenceText,
      /Canonical provider status|Estado canónico del proveedor/i,
      'administrative details show canonical status and terms without raw provider references',
    )
    await evaluate(`(() => {
      const reason = document.querySelector('.admin-payment-review-actions textarea');
      reason.value = 'Review the provider record';
      reason.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-payment-review-action-buttons button')?.disabled",
        ),
      'review reason enables the action',
    )
    await evaluate("document.querySelector('.admin-payment-review-action-buttons button')?.click()")
    await waitFor(
      () => evaluate("window.adminPaymentReviewActionRequests.includes('recheck')"),
      'canonical recheck feedback',
    )
    await waitFor(
      () =>
        evaluate("Boolean(document.querySelector('.admin-payment-review-actions [role=status]'))"),
      'canonical recheck result',
    )
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-payment-review-action-buttons button:last-child')?.disabled",
        ),
      'resolution action becomes available',
    )
    await evaluate(
      "document.querySelector('.admin-payment-review-action-buttons button:last-child')?.click()",
    )
    await waitFor(
      () => evaluate("window.adminPaymentReviewActionRequests.includes('resolve')"),
      'audited resolution action',
    )

    await send('Page.navigate', { url: origin + '/admin/payments' })
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'mobile application boot screen dismissal',
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await waitFor(
      () =>
        evaluate(
          "Boolean(document.querySelector('.admin-body') && getComputedStyle(document.querySelector('.admin-body')).marginLeft === '0px')",
        ),
      'responsive admin shell transition',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempts-mobile') && getComputedStyle(document.querySelector('.admin-payment-attempts-mobile')).display !== 'none'",
        ),
      'mobile purchase attempt cards',
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempt-card')?.innerText.includes('marta@example.test')",
        ),
      'mobile buyer details',
    )

    const mobileLayout = await evaluate(`(() => ({
      viewport: window.innerWidth,
      document: document.documentElement.scrollWidth,
      desktopTableDisplay: getComputedStyle(document.querySelector('.admin-payment-attempts-desktop-table')).display,
      cardCount: document.querySelectorAll('.admin-payment-attempt-card').length,
      contentRight: document.querySelector('.admin-payment-attempts').getBoundingClientRect().right,
      contentWidth: document.querySelector('.admin-payment-attempts').clientWidth,
      contentScrollWidth: document.querySelector('.admin-payment-attempts').scrollWidth,
    }))()`)
    assert.equal(mobileLayout.viewport, 390)
    assert.ok(mobileLayout.contentWidth >= 320)
    assert.ok(
      mobileLayout.contentRight <= mobileLayout.viewport,
      `Payment content extends past the viewport: ${JSON.stringify(mobileLayout)}`,
    )
    assert.ok(mobileLayout.contentScrollWidth <= mobileLayout.contentWidth + 1)
    assert.equal(mobileLayout.desktopTableDisplay, 'none')
    assert.equal(mobileLayout.cardCount, 2)
    await captureScreenshot(browser, 'mobile.png')
    await evaluate(
      "document.querySelector('.admin-payment-attempts-filters button[aria-pressed]')?.click()",
    )
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.admin-payment-attempt-card-review')?.innerText.length > 0",
        ),
      'mobile review case cause and age',
    )
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.admin-payment-attempts-desktop-table .p-datatable-mask')",
        ),
      'mobile review case table loading overlay dismissal',
    )
    await captureScreenshot(browser, 'mobile-review-cases.png')
  },
)
