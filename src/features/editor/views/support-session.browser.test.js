import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

for (const [width, language, theme] of [
  [1440, 'es', 'light'],
  [390, 'en', 'dark'],
]) {
  test(`editor shows temporary support expiry and closes the session at ${width}px`, async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null },
    })
    await vite.listen()
    await page.send('Page.enable')
    await page.send('Emulation.setDeviceMetricsOverride', {
      width,
      height: 900,
      deviceScaleFactor: 1,
      mobile: width < 500,
    })
    await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      localStorage.setItem('manage-template.locale', '${language}');
      const nativeFetch = window.fetch.bind(window);
      window.__logoutCount = 0;
      window.__logoutFails = true;
      const user = { id: 4, name: 'Support target', email: 'target@example.test', email_verified: true,
        permissions: {}, support_session: { active: true, expires_at: '2030-01-06T18:30:00Z' } };
      window.fetch = async (input, options = {}) => {
        const path = new URL(typeof input === 'string' ? input : input.url, location.origin).pathname;
        if (path === '/api/v1/account/me') return Response.json({ data: user });
        if (path === '/api/v1/auth/logout') {
          window.__logoutCount++;
          if (window.__logoutFails) return Response.json({message:'The request could not be completed.'}, {status:503});
          return new Response(null, { status: 204 });
        }
        if (path === '/sanctum/csrf-cookie') { document.cookie='XSRF-TOKEN=test; path=/'; return new Response(null, {status:204}); }
        if (path === '/api/v1/account/projects/4') return Response.json({data: {
          id:4, name:'Support project', rights:{customize:true, publish:false}, overrides:{}, editable_schema:[], last_revision:1,
        }});
        if (path.startsWith('/api/')) return Response.json({data:[], metrics:{}, rules:{}, message:'Preview unavailable'}, {status: path.includes('preview') ? 503 : 200});
        return nativeFetch(input, options);
      };
    `,
    })
    await page.send('Page.navigate', {
      url: `http://127.0.0.1:${vite.httpServer.address().port}/editor/projects/4`,
    })
    await waitFor(
      () => page.evaluate('Boolean(document.querySelector(".support-session-banner"))'),
      'editor support banner',
    )
    await page.evaluate(`(async () => {
      const {setLocale} = await import('/src/core/i18n.js'); setLocale('${language}');
      const {useTheme} = await import('/src/core/theme.js'); const state = useTheme(); if(state.theme.value !== '${theme}') state.toggleTheme();
    })()`)
    const copy = await page.evaluate('document.querySelector(".support-session-banner").innerText')
    assert.match(copy, language === 'es' ? /temporal/ : /Temporary/)
    assert.match(copy, language === 'es' ? /Vence:/ : /Expires:/)
    assert.match(copy, /2030/)
    assert.equal(await page.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    await waitFor(
      () => page.evaluate('!document.querySelector("#app-boot")'),
      'boot screen to finish',
    )
    if (process.env.SUPPORT_SCREENSHOT_DIR) {
      await mkdir(process.env.SUPPORT_SCREENSHOT_DIR, { recursive: true })
      const { data } = await page.send('Page.captureScreenshot', { format: 'png' })
      await writeFile(
        resolve(process.env.SUPPORT_SCREENSHOT_DIR, `editor-support-${width}.png`),
        Buffer.from(data, 'base64'),
      )
    }
    await page.evaluate(`(async () => {
      const { useAuthStore } = await import('/src/shared/stores/auth.js');
      useAuthStore().user.support_session.active = false;
    })()`)
    await waitFor(
      () => page.evaluate('!document.querySelector(".support-session-banner")'),
      'normal session hides banner',
    )
    await page.evaluate(`(async () => {
      const { useAuthStore } = await import('/src/shared/stores/auth.js');
      useAuthStore().user.support_session.active = true;
    })()`)
    await waitFor(
      () => page.evaluate('Boolean(document.querySelector(".support-session-banner button"))'),
      'support banner returns',
    )
    await page.evaluate('document.querySelector(".support-session-banner button").click()')
    await waitFor(
      () =>
        page.evaluate(
          'window.__logoutCount === 1 && !document.querySelector(".support-session-banner button").disabled',
        ),
      'failed logout recovery',
    )
    assert.equal(await page.evaluate('location.pathname'), '/editor/projects/4')
    await page.evaluate(
      'window.__logoutFails = false; document.querySelector(".support-session-banner button").click()',
    )
    await waitFor(() => page.evaluate('location.pathname === "/login"'), 'support logout redirect')
    assert.equal(await page.evaluate('window.__logoutCount'), 2)
    assert.equal(
      await page.evaluate('Boolean(document.querySelector(".support-session-banner"))'),
      false,
    )
  })
}
