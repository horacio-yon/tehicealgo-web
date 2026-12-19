import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

async function saveReviewScreenshot({ send }, filename) {
  const directory = process.env.PUBLIC_REVIEW_SCREENSHOT_DIR
  if (!directory) return
  await mkdir(directory, { recursive: true })
  const { data } = await send('Page.captureScreenshot', {
    format: 'png',
  })
  await writeFile(join(directory, filename), Buffer.from(data, 'base64'))
}

async function revealFooter(evaluate) {
  await evaluate(`(async () => {
    window.scrollTo({ top: document.scrollingElement.scrollHeight, behavior: 'instant' });
    const footer = document.querySelector('.public-footer');
    await Promise.allSettled(footer.getAnimations({ subtree: true }).map(animation => animation.finished));
    await new Promise(requestAnimationFrame);
  })()`)
  await waitFor(
    () => evaluate("document.querySelector('.public-footer-credit-logo').naturalWidth > 0"),
    'the original developer avatar loaded',
  )
}

const destinationVariables = [
  'VITE_BRAND_CONTACT_EMAIL',
  'VITE_BRAND_CONTACT_PHONE',
  'VITE_BRAND_INSTAGRAM_URL',
  'VITE_BRAND_FACEBOOK_URL',
  'VITE_BRAND_YOUTUBE_URL',
  'VITE_BRAND_TIKTOK_URL',
  'VITE_DEVELOPER_CHANNEL_URL',
]

async function openFooter(context, destinations = {}) {
  const browser = await openChromiumPage(context)
  if (!browser) return
  const { send, evaluate } = browser
  const vite = await createBrowserViteServer(context, {
    define: Object.fromEntries(
      destinationVariables.map((name) => [
        `import.meta.env.${name}`,
        JSON.stringify(destinations[name] ?? ''),
      ]),
    ),
    logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
  })
  await vite.listen()
  const origin = 'http://127.0.0.1:' + vite.httpServer.address().port

  await send('Page.enable')
  await send('Page.addScriptToEvaluateOnNewDocument', {
    source: `
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (request, ...options) => {
        const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname;
        if (path === '/api/v1/account/me')
          return Promise.resolve(Response.json({ message: 'Unauthenticated.' }, { status: 401 }));
        if (path === '/api/v1/public/plans/availability')
          return Promise.resolve(Response.json({ available: true }));
        if (path.startsWith('/api/v1/'))
          return Promise.resolve(Response.json({ data: [] }));
        return nativeFetch(request, ...options);
      };
    `,
  })
  await send('Page.navigate', { url: origin + '/privacy' })
  await waitFor(
    () =>
      evaluate(
        "Boolean(document.querySelector('.public-footer-credit') && document.querySelector('.legal-document-body') && !document.querySelector('#app-boot'))",
      ),
    'public footer and legal page after the initial transition',
  )
  await evaluate('document.fonts.ready.then(() => true)')
  return browser
}

async function setAppearance(evaluate, theme, locale) {
  await evaluate(`(() => {
    const preferences = document.querySelector('.public-header .public-preferences');
    if (document.documentElement.dataset.theme !== '${theme}')
      preferences.querySelector('.public-theme').click();
    if (document.documentElement.lang !== '${locale}')
      preferences.querySelector('.public-languages button:nth-child(${locale === 'es' ? 1 : 2})').click();
  })()`)
  await waitFor(
    () =>
      evaluate(
        `document.documentElement.dataset.theme === '${theme}' && document.documentElement.lang === '${locale}'`,
      ),
    `${theme} theme in ${locale}`,
  )
}

test(
  'public footer and legal page stay responsive and usable in both themes',
  { timeout: 60_000 },
  async (context) => {
    const browser = await openFooter(context)
    if (!browser) return
    const { send, evaluate } = browser
    for (const width of [320, 375, 390, 430, 586, 768, 1024, 1440]) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 1280,
        deviceScaleFactor: 1,
        mobile: false,
      })

      for (const [theme, locale] of [
        ['light', 'es'],
        ['dark', 'en'],
        ['light', 'en'],
        ['dark', 'es'],
      ]) {
        await setAppearance(evaluate, theme, locale)
        await waitFor(
          () =>
            evaluate(`[...document.querySelectorAll('.public-header .public-preferences')].every(control => {
              const themeGlyph = control.querySelector('.pi-${theme === 'dark' ? 'sun' : 'moon'}');
              return control.querySelector('[aria-pressed="true"]').textContent.trim() === '${locale.toUpperCase()}' &&
                getComputedStyle(themeGlyph).opacity === '1';
            })`),
          'header preferences reflect the same language and theme',
        )
        if (process.env.PUBLIC_REVIEW_SCREENSHOT_DIR && locale === 'es') {
          await revealFooter(evaluate)
          await saveReviewScreenshot(browser, `footer-${theme}-${width}-${locale}.png`)
        }
        const result = await evaluate(`(() => {
          const footer = document.querySelector('.public-footer');
          const credit = footer.querySelector('.public-footer-credit').getBoundingClientRect();
          const main = footer.querySelector('.public-footer-main');
          return {
            width: innerWidth,
            scrollWidth: document.documentElement.scrollWidth,
            footerFits: [footer, ...footer.querySelectorAll('*')].every(node => {
              const rect = node.getBoundingClientRect();
              return rect.left >= -1 && rect.right <= innerWidth + 1;
            }),
            complaintsLink: footer.querySelector('.public-footer-links a[href="/complaints"]')?.getAttribute('href') ?? null,
            accountLink: Boolean(footer.querySelector('a[href="/login"], a[href="/dashboard"]')),
            contactRows: footer.querySelector('.public-footer-contact-list').childElementCount,
            socialGroupFits: (() => {
              const contact = footer.querySelector('.public-footer-contact').getBoundingClientRect();
              const lastSocial = footer.querySelector('.public-footer-social:last-child').getBoundingClientRect();
              return lastSocial.right <= contact.right + 1;
            })(),
            headings: [...main.querySelectorAll('h2')].map(heading => [heading.textContent, heading.getBoundingClientRect().top]),
            giftWidth: footer.querySelector('.brand-logo-gift svg').getBoundingClientRect().width,
            creditIsLink: credit.width > 0 && Boolean(footer.querySelector('a.public-footer-credit, .public-footer-credit > .pi-external-link')),
            phoneText: footer.querySelector('.public-footer-whatsapp span')?.textContent.trim() ?? null,
            phoneHref: footer.querySelector('a[href^="tel:"]')?.getAttribute('href') ?? null,
            whatsApp: (() => {
              const link = footer.querySelector('.public-footer-whatsapp');
              const { width, height } = link.getBoundingClientRect();
              return { href: link.href, icon: Boolean(link.querySelector('.pi-whatsapp')), width, height };
            })(),
            creditAvatar: (() => {
              const avatar = footer.querySelector('.public-footer-credit-logo');
              const { width, height } = avatar.getBoundingClientRect();
              return { width, height, fit: getComputedStyle(avatar).objectFit };
            })(),
            overflowNodes: [...document.body.querySelectorAll('*')]
              .map(node => ({ node, rect: node.getBoundingClientRect() }))
              .filter(({ rect }) => rect.right > innerWidth + 1 || rect.left < -1)
              .slice(0, 8)
              .map(({ node, rect }) => ({
                tag: node.tagName,
                className: typeof node.className === 'string' ? node.className : '',
                left: Math.round(rect.left),
                right: Math.round(rect.right),
                width: Math.round(rect.width),
              })),
            footerPreferences: footer.querySelectorAll('.public-preferences').length,
            headerControlsVisible: ['.public-theme', '.public-currency-select', '.public-languages, .public-language-select'].every(selector => [...document.querySelectorAll('.public-header ' + selector.split(', ').join(', .public-header '))].some(control => control.getBoundingClientRect().height > 0)),
            contactBelowLinks: footer.querySelector('.public-footer-contact').getBoundingClientRect().top >= Math.max(...[...main.querySelectorAll('nav')].map(nav => nav.getBoundingClientRect().bottom)),
            columns: getComputedStyle(main).gridTemplateColumns.split(' ').length,
            social: [...footer.querySelectorAll('.public-footer-social')].map(item => {
              const rect = item.getBoundingClientRect();
              return {
                width: rect.width,
                height: rect.height,
                tag: item.tagName,
                href: item.getAttribute('href'),
                label: item.getAttribute('aria-label'),
                tabIndex: item.tabIndex,
                opacity: getComputedStyle(item).opacity,
                iconSize: parseFloat(getComputedStyle(item.querySelector('.pi')).fontSize),
              };
            }),
            desktopToc: getComputedStyle(document.querySelector('.legal-toc-desktop')).display,
            mobileToc: getComputedStyle(document.querySelector('.legal-toc-mobile')).display,
            consentDialogOpen: Boolean(document.querySelector('.cookie-preferences-dialog')),
          };
        })()`)

        assert.equal(result.width, width, `${width}px ${theme}: viewport should match`)
        assert.equal(
          result.complaintsLink,
          null,
          `${width}px ${theme}: complaints access stays hidden`,
        )
        assert.equal(result.phoneText, '+51 934 717 356')
        assert.equal(result.phoneHref, null)
        assert.equal(result.whatsApp.href, 'https://wa.me/51934717356')
        assert.equal(result.whatsApp.icon, true)
        assert.ok(result.whatsApp.width >= 44 && result.whatsApp.height >= 44)
        assert.ok(result.creditAvatar.width > 0)
        assert.equal(result.creditAvatar.width, result.creditAvatar.height)
        assert.equal(result.creditAvatar.fit, 'cover')
        assert.equal(result.accountLink, false)
        assert.equal(result.contactRows, 1)
        if (width <= 360) {
          assert.equal(
            result.socialGroupFits,
            true,
            `${width}px ${theme}: social controls stay within the footer content`,
          )
        }
        assert.equal(result.creditIsLink, false)
        assert.ok(result.giftWidth >= 30)
        assert.deepEqual(
          result.headings.map(([label]) => label),
          locale === 'es'
            ? ['Explorar', 'Legal', 'Contáctanos']
            : ['Explore', 'Legal', 'Contact us'],
        )
        assert.ok(result.footerFits, `${width}px ${theme}: footer should not overflow`)
        // The privacy cookie table has its own overflow at 1024px.
        if (width !== 1024)
          assert.ok(
            result.scrollWidth <= width,
            `${width}px ${theme}: page should not overflow: ${JSON.stringify(result.overflowNodes)}`,
          )
        assert.equal(result.footerPreferences, 0)
        assert.equal(result.headerControlsVisible, true)
        assert.equal(result.social.length, 4)
        assert.equal(result.columns, width > 1100 ? 4 : 2)
        assert.equal(result.contactBelowLinks, width <= 1100)
        for (const social of result.social) {
          assert.ok(social.width >= 44 && social.width <= 46)
          assert.ok(social.height >= 44 && social.height <= 46)
          assert.ok(social.iconSize >= 20 && social.iconSize <= 22)
          assert.ok(social.label)
          assert.equal(social.tag, 'SPAN')
          assert.equal(social.href, null)
          assert.equal(social.tabIndex, -1)
          assert.equal(social.opacity, '1')
        }
        if (width <= 600) {
          assert.equal(result.columns, 2)
          assert.equal(result.desktopToc, 'none')
          assert.notEqual(result.mobileToc, 'none')
        }
        if (width > 1100) assert.equal(new Set(result.headings.map(([, top]) => top)).size, 1)
        if (width > 1100) {
          assert.notEqual(result.desktopToc, 'none')
          assert.equal(result.mobileToc, 'none')
        }
      }
    }

    await setAppearance(evaluate, 'light', 'es')
    await evaluate("document.querySelector('.public-footer-cookie-link').click()")
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.cookie-preferences-dialog'))"),
      'cookie inventory dialog opened from the footer',
    )
    assert.match(
      await evaluate("document.querySelector('.cookie-preferences-dialog').innerText"),
      /No se detectaron cookies opcionales|no hay cookies opcionales/i,
    )
  },
)

test('configured footer links respond to mouse and keyboard without reflow', async (context) => {
  const browser = await openFooter(context, {
    VITE_BRAND_CONTACT_EMAIL: 'contact@example.test',
    VITE_BRAND_INSTAGRAM_URL: 'https://example.test/instagram',
    VITE_DEVELOPER_CHANNEL_URL: 'https://example.test/channel',
  })
  if (!browser) return
  const { send, evaluate } = browser
  await send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  })
  await revealFooter(evaluate)

  const social = 'a.public-footer-social'
  const pending = 'span.public-footer-social'
  const explore = '.public-footer-group--explore a[href="/catalog"]'
  const legal = '.public-footer-links a[href="/terms"]'
  const credit = 'a.public-footer-credit'
  const evaluateElement = (selector, code) =>
    evaluate(`((element) => (${code}))(document.querySelector(${JSON.stringify(selector)}))`)
  const transform = (selector) => evaluateElement(selector, 'getComputedStyle(element).transform')
  const layout = (selector) =>
    evaluateElement(
      selector,
      '[element.offsetLeft, element.offsetTop, element.offsetWidth, element.offsetHeight]',
    )
  const pointFor = (selector) =>
    evaluateElement(
      selector,
      '(() => { element.scrollIntoView({ block: "center", behavior: "instant" }); const { x, y, width, height } = element.getBoundingClientRect(); return { x: x + width / 2, y: y + height / 2 }; })()',
    )
  const away = { x: 1, y: 1 }
  const move = (position) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...position })
  const waitStyle = (getValue, expected) =>
    waitFor(async () => (await getValue()) === expected, `style to become ${expected}`)

  assert.equal(await evaluateElement(social, 'element.href'), 'https://example.test/instagram')
  assert.equal(await evaluateElement(social, 'element.rel'), 'noopener noreferrer')
  assert.equal(await evaluateElement(social, 'element.target'), '_blank')
  assert.equal(await evaluateElement(credit, 'element.href'), 'https://example.test/channel')
  assert.equal(
    await evaluateElement('a[href^="mailto:"]', 'element.getAttribute("href")'),
    'mailto:contact@example.test',
  )

  for (const [theme, locale] of [
    ['light', 'es'],
    ['dark', 'en'],
  ]) {
    await setAppearance(evaluate, theme, locale)
    await revealFooter(evaluate)
    await move(await pointFor(pending))
    assert.equal(await transform(pending), 'none')
    assert.equal(await evaluateElement(pending, 'element.tabIndex'), -1)
    await move(away)
    const socialLayout = await layout(social)
    await move(await pointFor(social))
    await waitStyle(() => transform(social), 'matrix(1, 0, 0, 1, 0, -3)')
    assert.deepEqual(await layout(social), socialLayout)
    for (const selector of [explore, legal]) {
      const before = await layout(selector)
      await move(await pointFor(selector))
      await waitStyle(
        () => evaluateElement(selector, 'getComputedStyle(element).textDecorationLine'),
        'underline',
      )
      assert.deepEqual(await layout(selector), before)
    }

    await move(away)
    await evaluate("document.querySelector('.public-footer-whatsapp').focus()")
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Tab',
      code: 'Tab',
      windowsVirtualKeyCode: 9,
    })
    assert.equal(await evaluateElement(social, "element.matches(':focus-visible')"), true)
    assert.equal(await evaluateElement(social, 'getComputedStyle(element).outlineWidth'), '2px')
    await saveReviewScreenshot(browser, `footer-${theme}-social-focus.png`)
    await evaluateElement(social, 'element.blur()')
  }

  await send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  })
  await move(await pointFor(social))
  assert.equal(await transform(social), 'none')
  assert.match(
    await evaluateElement(social, 'getComputedStyle(element).transitionDuration'),
    /^0s(?:, 0s)*$/,
  )
})
