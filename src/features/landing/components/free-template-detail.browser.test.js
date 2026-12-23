import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'free detail stays concise and creates only authenticated projects without checkout',
  { timeout: 90000 },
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
    const directory = 'review-artifacts/free-template-detail'
    await mkdir(directory, { recursive: true })
    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
 window.__templatePreviewFixture = { id: 71, slug: 'free-gift', name: 'Un regalo especial', is_premium: false, cover: { url: '/gift-detail/gift-box.webp' }, capabilities: {}, prices: [] };
 if (new URL(location.href).searchParams.has('purchased')) window.__templatePreviewFixture.access_sources = ['purchase', 'free'];
 window.__freeDetailUser = new URL(location.href).searchParams.has('authenticated') ? { id: 4 } : null;
 window.__detailInitialPath = new URL(location.href).searchParams.has('resume') ? '/?create=1' : '/';
 window.__requests = [];
 document.cookie = 'XSRF-TOKEN=fixture; path=/';
 window.fetch = async (input, options = {}) => {
  const path = new URL(typeof input === 'string' ? input : input.url, location.href).pathname;
  window.__requests.push({ path, method: options.method || 'GET' });
  const reply = (data, status=200) => new Response(JSON.stringify(data), {status, headers: {'Content-Type':'application/json'}});
  if(path === '/sanctum/csrf-cookie') return new Response(null, {status:204});
  if(path.endsWith('/experience')) return reply({data:{template:window.__templatePreviewFixture, template_features:[], plans:[]}});
  if(path.endsWith('/projects')) return new URL(location.href).searchParams.has('full') ? reply({message:'The project allowance has been reached.'},422) : reply({data:{id:88}},201);
  return reply({message:'Unexpected request'},404);
 };
 `,
    })
    for (const authenticated of [false, true]) {
      await send('Page.navigate', {
        url:
          origin +
          '/tests/fixtures/template-detail-preview.html' +
          (authenticated ? '?authenticated=1&full=1' : ''),
      })
      await waitFor(
        () => evaluate(`Boolean(document.querySelector('.experience-free-action'))`),
        'free card',
      )
      assert.equal(
        await evaluate(`Boolean(document.querySelector('.experience-free-benefits'))`),
        false,
      )
      assert.match(
        await evaluate(`document.querySelector('.experience-free-card').textContent`),
        /Gratis/,
      )
      assert.doesNotMatch(
        await evaluate(`document.querySelector('.experience-free-card').textContent`),
        /Plan FREE|48 horas|7 d[i?]as|borradores/,
      )
      assert.equal(await evaluate(`document.querySelectorAll('.experience-steps li').length`), 3)
      for (const [width, height] of [
        [1366, 680],
        [390, 844],
      ]) {
        await send('Emulation.setDeviceMetricsOverride', {
          width,
          height,
          deviceScaleFactor: 1,
          mobile: width < 500,
        })
        for (const theme of ['light', 'dark']) {
          await evaluate(`document.documentElement.dataset.theme='${theme}'`)
          assert.equal(await evaluate(`document.documentElement.scrollWidth <= innerWidth`), true)
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            captureBeyondViewport: true,
          })
          await writeFile(
            `${directory}/${authenticated ? 'authenticated' : 'anonymous'}-${width}-${theme}.png`,
            Buffer.from(data, 'base64'),
          )
        }
      }
      await evaluate(`document.querySelector('.experience-free-action').click()`)
      if (authenticated) {
        await waitFor(
          () =>
            evaluate(
              `document.querySelector('.experience-free-card [role="alert"]')?.textContent.includes('límite de proyectos') || document.querySelector('.experience-free-card [role="alert"]')?.textContent.includes('allowance')`,
            ),
          'quota message',
        )
      } else {
        await waitFor(
          () => evaluate(`window.__detailRouter?.currentRoute.value.path === '/login'`),
          'login redirect',
        )
        assert.match(
          await evaluate(`window.__detailRouter.currentRoute.value.query.redirect`),
          /create=1/,
        )
      }
      const requests = await evaluate('window.__requests')
      assert.equal(
        requests.some(({ path }) => /purchase-offers|individual-products|checkout/.test(path)),
        false,
      )
      assert.equal(
        requests.filter(({ path }) => path.endsWith('/projects')).length,
        authenticated ? 1 : 0,
      )
    }
    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?authenticated=1',
    })
    await waitFor(
      () => evaluate(`Boolean(document.querySelector('.experience-free-action'))`),
      'authenticated free card',
    )
    await evaluate(`document.querySelector('.experience-free-action').click()`)
    await waitFor(
      () => evaluate(`window.__detailRouter?.currentRoute.value.path === '/editor/projects/88'`),
      'created project editor',
    )
    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?authenticated=1&resume=1',
    })
    await waitFor(
      () => evaluate(`window.__detailRouter?.currentRoute.value.path === '/editor/projects/88'`),
      'creation resumed after authentication',
    )
    assert.equal(
      (await evaluate('window.__requests')).filter(({ path }) => path.endsWith('/projects')).length,
      1,
    )
    await send('Page.navigate', {
      url: origin + '/tests/fixtures/template-detail-preview.html?authenticated=1&purchased=1',
    })
    await waitFor(
      () => evaluate(`Boolean(document.querySelector('.experience-purchased-card'))`),
      'previously purchased free template',
    )
    assert.equal(await evaluate(`Boolean(document.querySelector('.experience-free-card'))`), false)
    assert.match(
      await evaluate(`document.querySelector('.experience-purchased-card').textContent`),
      /Comprado/,
    )
    assert.equal(
      (await evaluate('window.__requests')).some(({ path }) =>
        /purchase-offers|individual-products|checkout/.test(path),
      ),
      false,
    )
    const purchasedScreenshot = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
    })
    await writeFile(
      `${directory}/previously-purchased.png`,
      Buffer.from(purchasedScreenshot.data, 'base64'),
    )
  },
)
