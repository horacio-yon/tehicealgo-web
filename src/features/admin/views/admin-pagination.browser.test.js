import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'admin templates and guest publication retain their editor contracts',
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

    await send('Page.enable')
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const click = async (selector) => {
      const point = await evaluate(`(() => {
        const element = document.querySelector(${JSON.stringify(selector)});
        const rect = element.getBoundingClientRect();
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      })()`)
      await send('Input.dispatchMouseEvent', {
        type: 'mousePressed',
        x: point.x,
        y: point.y,
        button: 'left',
        clickCount: 1,
      })
      await send('Input.dispatchMouseEvent', {
        type: 'mouseReleased',
        x: point.x,
        y: point.y,
        button: 'left',
        clickCount: 1,
      })
    }
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window);
      window.paginationFixtureRequests = [];
      window.guestPublicationBodies = [];
      window.platformConfigRequests = 0;
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        window.paginationFixtureRequests.push(path);
        const regularUser = location.pathname.startsWith('/dashboard');
        const previewConfig = new URL(location.href).searchParams.get('previewConfig');
        const data = {
          id: 901,
          name: 'Pagination fixture',
          slug: 'pagination-fixture',
          description: '',
          status: 'published',
          is_premium: false,
          allows_mp3_upload: true,
          prices: [],
          tags: [],
          category: null,
          thumbnail: null,
          projects_count: 0,
          rights: { customize: true, preview: false, publish: false, download: false, content_ready: true },
        };
        const response = (body, status = 200) => Promise.resolve(Response.json(body, { status }));
        if (path === '/api/v1/public/platform-config') {
          window.platformConfigRequests++;
          if (previewConfig === 'missing' || previewConfig === 'invalid') {
            return response({ message: 'The public frontend URL is unavailable.' }, 503);
          }

          const frontendUrl = 'https://tehicealgo.test/';
          return response({ data: { frontend_url: frontendUrl } });
        }
        if (path === '/sanctum/csrf-cookie') {
          document.cookie = 'XSRF-TOKEN=guest-test-token; path=/';
          return Promise.resolve(new Response(null, { status: 204 }));
        }
        if (path === '/api/v1/guest/projects/123/publication' && options[0]?.method === 'PUT') {
          const body = typeof options[0].body === 'string' ? JSON.parse(options[0].body) : options[0].body;
          window.guestPublicationBodies.push(body);
          return response({ data: { id: 123, publication: { active: true } } });
        }
        if (path === '/api/v1/account/me') return response({ data: location.pathname.startsWith('/guest/') ? null : {
          id: 91,
          name: regularUser ? 'Workspace User' : 'Administrator',
          email: regularUser ? 'workspace@example.test' : 'admin@example.test',
          permissions: { manage_templates: !regularUser },
          roles: regularUser ? ['user'] : ['administrator'],
        }});
        if (
          path.startsWith('/api/v1/admin/templates') ||
          path.startsWith('/api/v1/account/templates') ||
          path.startsWith('/api/v1/account/projects')
        )
          return response({ data: [data], meta: { total: 41 } });
        if (path === '/api/v1/account/overview')
          return response({ data: { profile: { plan: 'free' } } });
        if (path.startsWith('/api/v1/guest/projects/'))
          return response({
            data: {
              id: 123,
              name: 'Guest fixture',
              overrides: {},
              publication: {
                active: true,
                live: true,
                is_custom_subdomain: true,
                subdomain: 'legacy-guest-gift',
                url: 'https://legacy-guest-gift.sites.example.test',
                lifetime_mode: 'hours',
                expires_at: new Date(Date.now() + 3600000).toISOString(),
              },
              editable_schema: [],
              image_assets: [],
              last_revision: 1,
            },
            server_now: new Date().toISOString(),
          });
        if (path.startsWith('/api/v1/admin/categories'))
          return response({ data: [{ id: 4, name: 'Landing pages' }], meta: { total: 1 } });
        if (path.startsWith('/api/v1/admin/tags'))
          return response({ data: [{ id: 8, name: 'Seasonal' }], meta: { total: 1 } });
        if (path === '/api/v1/admin/template-benefits')
          return response({ data: {
            features: [],
            optional_products: [],
            duration_packages: [
              { id: 31, key: 'page_basic', name: 'Básica', name_en: 'Basic', tagline: '30 días', tagline_en: '30 days', validity_days: 30, is_permanent: false, prices: [{ currency: 'PEN', amount_minor: 590 }] },
              { id: 32, key: 'page_annual', name: 'Anual', name_en: 'Annual', tagline: '1 año', tagline_en: '1 year', validity_days: 365, is_permanent: false, prices: [{ currency: 'PEN', amount_minor: 1290 }] },
              { id: 33, key: 'page_permanent', name: 'Permanente', name_en: 'Lifetime', tagline: 'Sin vencimiento programado', tagline_en: 'No scheduled expiry', validity_days: null, is_permanent: true, prices: [{ currency: 'PEN', amount_minor: 1990 }] },
            ],
          }});
        return nativeFetch(request, ...options);
      };
    `,
    })

    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    for (const route of ['/admin/templates', '/dashboard/templates']) {
      await send('Page.navigate', { url: origin + route })
      try {
        await waitFor(
          () => evaluate("Boolean(document.querySelector('.p-paginator .p-paginator-page'))"),
          route + ' paginator',
        )
      } catch (failure) {
        const diagnostic = await evaluate(`({
          path: location.pathname,
          body: document.body.innerText.slice(0, 1200),
          fixtures: window.paginationFixtureRequests,
          paginators: [...document.querySelectorAll('.p-paginator')].map(element => element.className),
          root: document.querySelector('#app')?.innerHTML.slice(0, 1200),
        })`)
        throw new Error(failure.message + '\n' + JSON.stringify(diagnostic), { cause: failure })
      }
      const geometry = await waitFor(
        () =>
          evaluate(`(() => {
      const paginator = document.querySelector('.p-paginator');
      if (!paginator) return null;
      const buttons = [...paginator.querySelectorAll('.p-paginator-first, .p-paginator-prev, .p-paginator-page, .p-paginator-next, .p-paginator-last')];
      if (!buttons.length) return null;
      const bounds = buttons.map(button => button.getBoundingClientRect());
      return {
        path: location.pathname,
        width: buttons.map(button => getComputedStyle(button).width),
        horizontal: Math.max(...bounds.map(rect => rect.bottom)) - Math.min(...bounds.map(rect => rect.top)) < 40,
        count: buttons.length,
      };
    })()`),
        route + ' paginator geometry',
      )

      assert.ok(
        geometry.width.every((width) => Number.parseFloat(width) < 100),
        route + ' button width',
      )
      assert.equal(geometry.horizontal, true, route + ' controls share a row')
      assert.ok(geometry.count >= 5, route + ' shows page navigation')
    }

    await send('Page.navigate', { url: origin + '/admin/templates' })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.page-heading > .p-button'))"),
      'admin create button',
    )
    const createButtonWidth = await evaluate(
      "document.querySelector('.page-heading > .p-button').getBoundingClientRect().width",
    )
    assert.ok(createButtonWidth < 400, 'admin create button keeps its content width')
    await evaluate("document.querySelector('.page-heading > .p-button').click()")
    await waitFor(() => evaluate("Boolean(document.querySelector('#item-name'))"), 'template form')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#item-slug-preview code'))"),
      'configured template link preview',
    )
    await waitFor(
      () => evaluate("document.querySelector('#app-boot') === null"),
      'the initial splash to finish before reviewing the template form',
    )
    assert.equal(
      await evaluate("document.querySelector('#template-allows-mp3-upload')?.checked"),
      false,
      'new templates do not allow custom MP3 uploads by default',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('label[for=template-allows-mp3-upload]')?.textContent.includes('MP3')",
      ),
      'the form explains the template MP3 upload permission',
    )
    await evaluate("document.querySelector('#template-allows-mp3-upload').click()")
    await waitFor(
      () => evaluate("document.querySelector('#template-allows-mp3-upload')?.checked === true"),
      'enable custom MP3 upload permission',
    )
    const audioPermissionDirectory = resolve(
      process.cwd(),
      'review-artifacts',
      'template-audio-upload',
    )
    await mkdir(audioPermissionDirectory, { recursive: true })
    await evaluate(
      "document.querySelector('.template-audio-upload-choice').scrollIntoView({ block: 'center' })",
    )
    const desktopAudioPermissionScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(audioPermissionDirectory, 'desktop.png'),
      Buffer.from(desktopAudioPermissionScreenshot.data, 'base64'),
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const mobileAudioPermissionLayout = await evaluate(`(() => {
      const viewport = document.querySelector('.admin-editor-dialog').getBoundingClientRect();
      const choice = document.querySelector('.template-audio-upload-choice').getBoundingClientRect();
      return {
        viewportWidth: window.innerWidth,
        visualViewportWidth: window.visualViewport?.width,
        dialogWidth: viewport.width,
        choiceWidth: choice.width,
      };
    })()`)
    assert.equal(mobileAudioPermissionLayout.viewportWidth, 390)
    assert.equal(mobileAudioPermissionLayout.visualViewportWidth, 390)
    assert.ok(mobileAudioPermissionLayout.dialogWidth <= mobileAudioPermissionLayout.viewportWidth)
    assert.ok(mobileAudioPermissionLayout.choiceWidth <= mobileAudioPermissionLayout.dialogWidth)
    await evaluate(
      "document.querySelector('.template-audio-upload-choice').scrollIntoView({ block: 'center' })",
    )
    const mobileAudioPermissionScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(audioPermissionDirectory, 'mobile.png'),
      Buffer.from(mobileAudioPermissionScreenshot.data, 'base64'),
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await evaluate("document.documentElement.dataset.theme = 'dark'")
    assert.deepEqual(
      await evaluate(`['.p-datatable-paginator-bottom', '.p-datatable-paginator-bottom .p-paginator'].map(selector => {
        const style = getComputedStyle(document.querySelector(selector));
        return [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth];
      })`),
      [
        ['0px', '0px', '0px', '0px'],
        ['0px', '0px', '0px', '0px'],
      ],
    )
    const formLayout = await evaluate(`(() => {
      const form = document.querySelector('form.admin-editor-form');
      const label = form.querySelector('label[for="item-name"]');
      const required = label.querySelector('span');
      return {
        display: getComputedStyle(form).display,
        marginTop: getComputedStyle(form).marginTop,
        labelDisplay: getComputedStyle(label).display,
        requiredOnLabelLine: Math.abs(label.getBoundingClientRect().top - required.getBoundingClientRect().top) < 2,
      };
    })()`)
    assert.equal(formLayout.display, 'block')
    assert.equal(formLayout.marginTop, '0px')
    assert.equal(formLayout.labelDisplay, 'flex')
    assert.equal(formLayout.requiredOnLabelLine, true)
    const fields = await evaluate(`(() => {
      const controls = ['#item-name', '#item-slug', '#item-description'].map(selector => document.querySelector(selector));
      controls.push(document.querySelector('.p-multiselect'));
      controls.push(document.querySelector('.switch-field .p-toggleswitch-slider'));
      return controls.map(element => {
        const styles = getComputedStyle(element);
        const rect = element.getBoundingClientRect();
        return { visible: styles.visibility === 'visible', background: styles.backgroundColor, width: rect.width, height: rect.height };
      });
    })()`)
    assert.ok(fields.every((field) => field.visible && field.background !== 'rgba(0, 0, 0, 0)'))
    assert.ok(fields.every((field) => field.width > 30 && field.height > 10))

    assert.equal(
      await evaluate("document.querySelector('#item-slug-preview code')?.textContent"),
      'https://tehicealgo.test/catalog?template=navidad-en-familia',
    )
    assert.equal(
      await evaluate(
        'document.querySelector(\'label[for="item-slug"]\')?.firstChild.textContent.trim()',
      ),
      'Identificador del enlace de la plantilla',
    )
    await evaluate(`(() => {
      const input = document.querySelector('#item-slug');
      input.value = 'navidad11';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#item-slug-preview code')?.textContent === 'https://tehicealgo.test/catalog?template=navidad11'",
        ),
      'template slug preview update',
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    })
    const mobileSlugLayout = await evaluate(`(() => {
      const dialog = document.querySelector('.admin-editor-dialog');
      const preview = document.querySelector('#item-slug-preview');
      return {
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        dialogWidth: dialog.getBoundingClientRect().width,
        previewWidth: preview.getBoundingClientRect().width,
      };
    })()`)
    assert.ok(mobileSlugLayout.documentWidth <= mobileSlugLayout.viewportWidth)
    assert.ok(mobileSlugLayout.dialogWidth <= mobileSlugLayout.viewportWidth)
    assert.ok(mobileSlugLayout.previewWidth <= mobileSlugLayout.dialogWidth)
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await evaluate(
      "document.querySelector('.p-multiselect-dropdown').scrollIntoView({ block: 'center' })",
    )
    await click('.p-multiselect-dropdown')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.p-multiselect-option'))"),
      'tag option',
    )
    await click('.p-multiselect-option')
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(
      await evaluate("document.querySelector('.p-multiselect-label')?.innerText"),
      'Seasonal',
    )
    await click('.p-multiselect-dropdown')
    await evaluate(
      "document.querySelector('.switch-field .p-toggleswitch-input').scrollIntoView({ block: 'center' })",
    )

    const switchBefore = await evaluate(
      "document.querySelector('.switch-field .p-toggleswitch').classList.contains('p-toggleswitch-checked')",
    )
    await click('.switch-field .p-toggleswitch-input')
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('.switch-field .p-toggleswitch').classList.contains('p-toggleswitch-checked') !== " +
            JSON.stringify(switchBefore),
        ),
      'premium toggle change',
    )
    assert.equal(await evaluate("Boolean(document.querySelector('.pricing-fields'))"), true)
    await evaluate(`(() => {
      for (const currency of ['PEN', 'USD']) {
        const input = document.querySelector('#offer-active-' + currency);
        if (!input.checked) input.click();
      }
    })()`)
    await waitFor(
      () =>
        evaluate(
          "document.querySelector('#offer-active-PEN')?.checked === true && document.querySelector('#offer-active-USD')?.checked === true",
        ),
      'both template currencies can be active together',
    )
    assert.ok(
      await evaluate(
        "document.querySelector('.template-currency-help')?.textContent.includes('USD')",
      ),
      'the form explains that PEN and USD can both be active',
    )
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.template-duration-settings'))"),
      'default permanent duration option',
    )
    assert.equal(
      await evaluate("document.querySelector('#template-duration-permanent')?.checked"),
      true,
    )
    assert.equal(
      await evaluate("document.querySelector('#template-duration-permanent')?.disabled"),
      true,
    )
    assert.equal(
      await evaluate(
        "document.querySelector('label[for=template-duration-permanent] strong')?.textContent.trim()",
      ),
      'Compra única (permanente)',
    )
    await evaluate(
      "document.querySelector('.template-duration-settings').scrollIntoView({ block: 'center' })",
    )
    await click('button[aria-controls="template-additional-duration-packages"]')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#template-duration-page_basic'))"),
      'additional duration options',
    )
    assert.equal(
      await evaluate("document.querySelector('#template-duration-page_basic')?.checked"),
      false,
    )
    await click('#template-duration-page_basic')
    assert.equal(
      await evaluate("document.querySelector('#template-duration-page_basic')?.checked"),
      true,
    )

    const screenshotDirectory = resolve(
      process.cwd(),
      'review-artifacts',
      'template-duration-options',
    )
    await mkdir(screenshotDirectory, { recursive: true })
    await evaluate(
      "document.querySelector('.template-duration-settings').scrollIntoView({ block: 'center' })",
    )
    const desktopScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(screenshotDirectory, 'duration-options-desktop.png'),
      Buffer.from(desktopScreenshot.data, 'base64'),
    )

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const mobileDurationLayout = await evaluate(`(() => {
      const section = document.querySelector('.template-duration-settings');
      const bounds = section.getBoundingClientRect();
      return {
        viewportWidth: window.innerWidth,
        documentWidth: document.documentElement.scrollWidth,
        sectionWidth: bounds.width,
        dialogWidth: document.querySelector('.admin-editor-dialog').getBoundingClientRect().width,
      };
    })()`)
    assert.equal(mobileDurationLayout.viewportWidth, 390)
    assert.ok(mobileDurationLayout.dialogWidth <= mobileDurationLayout.viewportWidth)
    assert.ok(mobileDurationLayout.sectionWidth <= mobileDurationLayout.dialogWidth)
    await evaluate(
      "document.querySelector('.template-duration-settings').scrollIntoView({ block: 'center' })",
    )
    const mobileScreenshot = await send('Page.captureScreenshot', { format: 'png' })
    await writeFile(
      resolve(screenshotDirectory, 'duration-options-mobile.png'),
      Buffer.from(mobileScreenshot.data, 'base64'),
    )
    await send('Emulation.setDeviceMetricsOverride', {
      width: 1366,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })

    await send('Page.navigate', { url: origin + '/admin/templates' })
    await waitFor(
      () =>
        evaluate('Boolean(document.querySelector(\'[aria-label="Editar: Pagination fixture"]\'))'),
      'published template edit action',
    )
    const initialConfigRequests = await evaluate('window.platformConfigRequests')
    await evaluate('document.querySelector(\'a[href="/admin/categories"]\')?.click()')
    await waitFor(
      () =>
        evaluate("document.querySelector('.page-heading h1')?.textContent.includes('Categorías')"),
      'navigate to admin categories without reloading the app',
    )
    await evaluate('document.querySelector(\'a[href="/admin/templates"]\')?.click()')
    await waitFor(
      () =>
        evaluate("document.querySelector('.page-heading h1')?.textContent.includes('plantillas')"),
      'navigate back to admin templates',
    )
    await waitFor(
      () => evaluate('window.platformConfigRequests === ' + (initialConfigRequests + 1)),
      'reload public frontend config after entering template mode',
    )
    await click('.page-heading > .p-button')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#item-slug-preview code'))"),
      'template preview after categories navigation',
    )
    assert.equal(
      await evaluate("document.querySelector('#item-slug-preview code')?.textContent"),
      'https://tehicealgo.test/catalog?template=navidad-en-familia',
    )

    await send('Page.navigate', { url: origin + '/admin/templates' })
    await waitFor(
      () =>
        evaluate('Boolean(document.querySelector(\'[aria-label="Editar: Pagination fixture"]\'))'),
      'published template edit action after preview navigation',
    )
    await evaluate('document.querySelector(\'[aria-label="Editar: Pagination fixture"]\').click()')
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#item-slug-preview code'))"),
      'edit template form',
    )
    assert.equal(
      await evaluate("document.querySelector('#item-slug-preview code')?.textContent"),
      'https://tehicealgo.test/catalog?template=pagination-fixture',
    )
    assert.equal(
      await evaluate("document.querySelector('#template-allows-mp3-upload')?.checked"),
      true,
      'editing a template loads its saved MP3 upload permission',
    )
    await evaluate(`(() => {
      const input = document.querySelector('#item-slug');
      input.value = 'new-template-link';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    })()`)
    await waitFor(
      () => evaluate("Boolean(document.querySelector('#item-slug-change-warning'))"),
      'published slug change warning',
    )

    for (const configuration of ['missing', 'invalid']) {
      await send('Page.navigate', {
        url: origin + '/admin/templates?previewConfig=' + configuration,
      })
      await waitFor(
        () => evaluate("Boolean(document.querySelector('.page-heading > .p-button'))"),
        configuration + ' config template list',
      )
      await click('.page-heading > .p-button')
      await waitFor(
        () => evaluate("Boolean(document.querySelector('#item-slug-preview small'))"),
        configuration + ' frontend url warning',
      )
      assert.equal(
        await evaluate("document.querySelector('#item-slug-preview small')?.textContent.trim()"),
        'La vista previa no está disponible porque FRONTEND_URL falta o no es válido en Laravel.',
      )
      assert.equal(
        await evaluate("Boolean(document.querySelector('#item-slug-preview code'))"),
        false,
      )
    }

    await send('Page.navigate', { url: origin + '/guest/projects/123' })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.guest-gift-summary'))"),
      'guest editor content',
    )
    assert.equal(await evaluate("Boolean(document.querySelector('.p-paginator'))"), false)
    await evaluate("document.querySelector('.guest-editor-actions button:last-child')?.click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.publication-form'))"),
      'legacy guest publication dialog',
    )
    assert.equal(
      await evaluate("Boolean(document.querySelector('[data-use-generated-link]'))"),
      false,
    )
    assert.equal(await evaluate("Boolean(document.querySelector('#project-subdomain'))"), false)
    await evaluate("document.querySelector('button[form=workspace-publish-form]')?.click()")
    await waitFor(
      () => evaluate('window.guestPublicationBodies.length === 1'),
      'guest republish request without a subdomain field',
    )
    assert.deepEqual(await evaluate('window.guestPublicationBodies[0]'), { expected_revision: 1 })
  },
)
