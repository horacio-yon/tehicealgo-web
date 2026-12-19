import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'
import { createBrowserViteServer } from '../../../../tests/vite.js'

test(
  'the public header keeps its mobile rows clear across widths, themes and account states',
  { timeout: 90_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page
    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0, watch: null, hmr: false },
    })
    await vite.listen()
    const origin = 'http://127.0.0.1:' + vite.httpServer.address().port
    const screenshots = process.env.PUBLIC_HEADER_REVIEW_DIR
    if (screenshots) await mkdir(screenshots, { recursive: true })

    await send('Page.enable')
    await send('Runtime.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
        const query = new URLSearchParams(location.search)
        localStorage.setItem('manage-template.locale', query.get('locale') || 'es')
        localStorage.setItem('manage-template.theme', query.get('theme') || 'light')
        localStorage.setItem('manage-template.commercial-currency', query.get('currency') || 'PEN')
        const nativeFetch = window.fetch.bind(window)
        window.fetch = (request, ...options) => {
          const path = new URL(typeof request === 'string' ? request : request.url, location.href).pathname
          if (!path.startsWith('/api/v1/')) return nativeFetch(request, ...options)
          const reply = (body) => Promise.resolve(Response.json(body))
          if (path === '/api/v1/account/me') {
            return reply(query.get('auth') === 'member' ? { data: { id: 7, name: 'Ana', permissions: {} } } : { data: null })
          }
          if (path.endsWith('/plans/availability')) return reply({ available: true })
          return reply({ data: [], meta: { total: 0 } })
        }
      `,
    })

    const cases = [
      [320, 'es', 'PEN', 'light', 'guest'],
      [360, 'en', 'USD', 'dark', 'member'],
      [375, 'es', 'PEN', 'dark', 'guest'],
      [390, 'en', 'USD', 'light', 'member'],
      [414, 'es', 'PEN', 'light', 'guest'],
      [430, 'en', 'USD', 'dark', 'member'],
      [768, 'es', 'PEN', 'dark', 'guest'],
    ]

    for (const [width, locale, currency, theme, auth] of cases) {
      await send('Emulation.setDeviceMetricsOverride', {
        width,
        height: 900,
        deviceScaleFactor: 1,
        mobile: width <= 430,
      })
      const query = new URLSearchParams({ locale, currency, theme, auth })
      await send('Page.navigate', { url: origin + '/catalog?' + query })
      await waitFor(
        () =>
          evaluate(
            "Boolean(document.querySelector('.public-header .brand-logo') && document.querySelector('.public-login'))",
          ),
        'public header at ' + width + ' px',
      )
      assert.equal(
        await evaluate("!document.querySelector('.public-header :focus-visible')"),
        true,
        'header loads without a stale focus outline at ' + width + ' px',
      )

      const header = await evaluate(`(() => {
        const rect = (selector) => {
          const element = document.querySelector(selector)
          const { left, right, top, bottom, width, height } = element.getBoundingClientRect()
          return { left, right, top, bottom, width, height, display: getComputedStyle(element).display }
        }
        const brand = rect('.public-brand')
        const currency = rect('.public-currency-select')
        const themeControl = rect('.public-theme')
        const account = rect('.public-login')
        const nav = rect('.public-header nav')
        const language = rect('.public-language-select')
        const links = [...document.querySelectorAll('.public-header nav a')].map((link) => {
          const { top, bottom } = link.getBoundingClientRect()
          return { top, bottom }
        })
        return {
          viewport: innerWidth,
          documentWidth: document.documentElement.scrollWidth,
          theme: document.documentElement.dataset.theme,
          locale: document.documentElement.lang,
          currencyCode: document.querySelector('.public-currency-select .p-select-label')?.textContent.trim(),
          languageCode: document.querySelector('.public-language-select .p-select-label')?.textContent.trim(),
          logoText: document.querySelector('.public-brand .brand-logo-wordmark')?.textContent.trim(),
          brand,
          currency,
          themeControl,
          account,
          nav,
          language,
          languageButtonsDisplay: getComputedStyle(document.querySelector('.public-languages')).display,
          accountFontSize: getComputedStyle(document.querySelector('.public-login')).fontSize,
          accountIconDisplay: getComputedStyle(document.querySelector('.public-login-icon')).display,
          accountArrowDisplay: getComputedStyle(document.querySelector('.public-login').lastElementChild).display,
          accountLabel: document.querySelector('.public-login').getAttribute('aria-label'),
          accountHref: new URL(document.querySelector('.public-login').href).pathname,
          headerPosition: getComputedStyle(document.querySelector('.public-header-shell')).position,
          logoOverlap: [currency, themeControl, account].some((item) =>
            brand.left < item.right && brand.right > item.left && brand.top < item.bottom && brand.bottom > item.top,
          ),
          firstRowAligned: (() => {
            const centers = [brand, currency, themeControl, account].map((item) => item.top + item.height / 2)
            return Math.max(...centers) - Math.min(...centers) < 3
          })(),
          navLanguageAligned: Math.abs(nav.top - language.top) < 3,
          linksAligned: links.every((item) => Math.abs(item.top - links[0].top) < 3),
          touchTargets: [currency, themeControl, account, language, ...links.map((item) => ({ height: item.bottom - item.top }))]
            .every((item) => item.height >= 40),
        }
      })()`)

      assert.ok(header.documentWidth <= width, 'no horizontal overflow at ' + width)
      assert.equal(header.theme, theme, 'theme at ' + width)
      assert.equal(header.locale, locale, 'locale at ' + width)
      assert.equal(header.currencyCode, currency, 'currency at ' + width)
      assert.ok(
        header.languageCode?.includes(locale.toUpperCase()),
        'selected language at ' + width,
      )
      assert.ok(header.logoText?.includes('Te hice'), 'full wordmark at ' + width)
      assert.equal(header.logoOverlap, false, 'logo does not overlap controls at ' + width)
      assert.equal(
        header.firstRowAligned,
        true,
        'logo and primary controls share the first row at ' + width,
      )
      if (width < 360) {
        assert.ok(
          header.language.top >= header.nav.bottom,
          'language wraps below navigation at ' + width,
        )
      } else {
        assert.equal(
          header.navLanguageAligned,
          true,
          'navigation and language share the second row at ' + width,
        )
      }
      assert.equal(header.linksAligned, true, 'navigation labels stay on one line at ' + width)
      assert.equal(
        header.languageButtonsDisplay,
        'none',
        'desktop language buttons are hidden on mobile at ' + width,
      )
      assert.equal(header.accountFontSize, '0px', 'mobile account action is icon-only at ' + width)
      assert.notEqual(
        header.accountIconDisplay,
        'none',
        'mobile account icon is visible at ' + width,
      )
      assert.equal(header.accountArrowDisplay, 'none', 'mobile account arrow is hidden at ' + width)
      assert.equal(
        header.accountLabel,
        auth === 'member'
          ? locale === 'es'
            ? 'Mi espacio'
            : 'My space'
          : locale === 'es'
            ? 'Iniciar sesión'
            : 'Sign in',
      )
      assert.equal(header.accountHref, auth === 'member' ? '/dashboard' : '/login')
      assert.equal(header.headerPosition, 'sticky')
      assert.equal(
        header.touchTargets,
        true,
        'header controls keep comfortable targets at ' + width,
      )

      if (width <= 768) {
        const point = await evaluate(`(() => {
          const { x, y, width, height } = document.querySelector('.public-language-select').getBoundingClientRect()
          return { x: x + width / 2, y: y + height / 2 }
        })()`)
        if (width === 360) {
          await send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
          await send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: point.x, y: point.y }],
          })
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        } else {
          const resting = await evaluate(`(() => {
            const { x, y, width, height } = document.querySelector('.public-language-select').getBoundingClientRect()
            return { bounds: [x, y, width, height] }
          })()`)
          await send('Input.dispatchMouseEvent', {
            type: 'mouseMoved',
            x: point.x,
            y: point.y,
          })
          const hover = await evaluate(`(() => {
            const control = document.querySelector('.public-language-select')
            const { x, y, width, height } = control.getBoundingClientRect()
            return { matches: control.matches(':hover'), bounds: [x, y, width, height] }
          })()`)
          assert.equal(
            hover.matches,
            true,
            'language selector responds to pointer hover at ' + width + ' px',
          )
          assert.deepEqual(
            hover.bounds,
            resting.bounds,
            'hover does not move or resize the language selector',
          )
          await send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            x: point.x,
            y: point.y,
            button: 'left',
            clickCount: 1,
          })
          const active = await evaluate(`(() => {
            const control = document.querySelector('.public-language-select')
            const { x, y, width, height } = control.getBoundingClientRect()
            return { matches: control.matches(':active'), bounds: [x, y, width, height] }
          })()`)
          assert.equal(
            active.matches,
            true,
            'language selector has a stable pressed state at ' + width + ' px',
          )
          assert.deepEqual(
            active.bounds,
            resting.bounds,
            'active state does not move or resize the language selector',
          )
          await send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: point.x,
            y: point.y,
            button: 'left',
            clickCount: 1,
          })
        }
        await waitFor(
          () =>
            evaluate(
              "document.querySelectorAll('.public-language-overlay [role=option]').length === 2",
            ),
          'language menu opens by pointer at ' + width + ' px',
        )
        await evaluate('new Promise((resolve) => setTimeout(resolve, 220))')
        const menu = await evaluate(`(() => {
          const triggerElement = document.querySelector('.public-language-select')
          const trigger = triggerElement.getBoundingClientRect()
          const overlay = document.querySelector('.public-language-overlay')
          const rect = overlay.getBoundingClientRect()
          const selected = overlay.querySelector('[aria-selected="true"]')
          return {
            left: rect.left,
            right: rect.right,
            width: rect.width,
            top: rect.top,
            bottom: rect.bottom,
            gap: rect.top - trigger.bottom,
            borderRadius: getComputedStyle(overlay).borderRadius,
            shadow: getComputedStyle(overlay).boxShadow,
            isOpen: triggerElement.classList.contains('p-select-open'),
            checkmark: Boolean(selected?.querySelector('.p-select-option-check-icon')),
            selectedBackground: getComputedStyle(selected).backgroundColor,
          }
        })()`)
        assert.ok(
          menu.left >= 0 && menu.right <= width,
          'language menu stays inside viewport at ' + width,
        )
        assert.ok(menu.width >= 90, 'language menu fits its checkmark at ' + width)
        assert.ok(menu.bottom <= 900, 'language menu is not clipped vertically at ' + width)
        assert.ok(
          menu.gap >= 5 && menu.gap <= 10,
          'language menu has a small visual gap at ' + width,
        )
        assert.ok(menu.borderRadius.includes('16'), 'language menu has rounded corners at ' + width)
        assert.notEqual(menu.shadow, 'none', 'language menu has a soft shadow at ' + width)
        assert.equal(menu.isOpen, true, 'language selector exposes its open state at ' + width)
        assert.equal(menu.checkmark, true, 'selected language has a checkmark at ' + width)
        assert.notEqual(
          menu.selectedBackground,
          'rgba(0, 0, 0, 0)',
          'selected language has a tinted background at ' + width,
        )
        if (screenshots && width === 390) {
          const { data } = await send('Page.captureScreenshot', {
            format: 'png',
            clip: { x: 0, y: 0, width: 390, height: 270, scale: 1 },
          })
          await writeFile(
            join(screenshots, 'header-390-language-open-light.png'),
            Buffer.from(data, 'base64'),
          )
        }
        const closePoint = await evaluate(`(() => {
          const { x, y, width, height } = document.querySelector('.public-language-select').getBoundingClientRect()
          return { x: x + width / 2, y: y + height / 2 }
        })()`)
        if (width === 360) {
          await send('Input.dispatchTouchEvent', {
            type: 'touchStart',
            touchPoints: [{ x: closePoint.x, y: closePoint.y }],
          })
          await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        } else {
          await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...closePoint })
          await send('Input.dispatchMouseEvent', {
            type: 'mousePressed',
            ...closePoint,
            button: 'left',
            clickCount: 1,
          })
          await send('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            ...closePoint,
            button: 'left',
            clickCount: 1,
          })
        }
        await waitFor(
          () =>
            evaluate(
              "!document.querySelector('.public-language-select').classList.contains('p-select-open')",
            ),
          'language menu closes when its trigger is clicked again',
        )
        if (width === 390) {
          await evaluate(`(() => {
            document.activeElement?.blur()
            document.body.tabIndex = -1
            document.body.focus()
          })()`)
          let languageFocused = false
          for (let index = 0; index < 16; index += 1) {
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
            languageFocused = await evaluate(
              "document.activeElement === document.querySelector('.public-language-select .p-select-label')",
            )
            if (languageFocused) break
          }
          assert.equal(
            languageFocused,
            true,
            'keyboard can focus the language control in light mode',
          )
          const focus = await evaluate(`(() => {
            const root = document.querySelector('.public-language-select')
            const label = root.querySelector('.p-select-label')
            return {
              visible: label.matches(':focus-visible'),
              labelOutline: getComputedStyle(label).outlineStyle,
              outline: getComputedStyle(root).outline,
              radius: getComputedStyle(root).borderRadius,
            }
          })()`)
          assert.equal(
            focus.visible,
            true,
            'keyboard focus on the language control is visible in light mode',
          )
          assert.equal(focus.labelOutline, 'none', 'light mode has no rectangular inner outline')
          assert.match(
            focus.outline,
            /^3px solid /,
            'light mode focus ring surrounds the rounded control',
          )
          assert.equal(focus.radius, '999px')
          if (screenshots) {
            const { data } = await send('Page.captureScreenshot', {
              format: 'png',
              clip: { x: 0, y: 0, width: 390, height: 145, scale: 1 },
            })
            await writeFile(
              join(screenshots, 'header-390-language-keyboard-focus-light.png'),
              Buffer.from(data, 'base64'),
            )
          }
        }
        await evaluate('document.activeElement?.blur()')
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 880 })
        if (width === 360) {
          await send('Emulation.setTouchEmulationEnabled', { enabled: false })
        }
      }

      if (screenshots) {
        await evaluate('new Promise((resolve) => setTimeout(resolve, 350))')
        const clip = await evaluate(`(() => {
          const { x, y, width, height } = document.querySelector('.public-header-shell').getBoundingClientRect()
          return { x, y, width, height, scale: 1 }
        })()`)
        const { data } = await send('Page.captureScreenshot', { format: 'png', clip })
        await writeFile(
          join(screenshots, 'header-' + width + '-' + theme + '-' + locale + '-' + auth + '.png'),
          Buffer.from(data, 'base64'),
        )
      }
    }

    await send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    })
    await send('Page.navigate', {
      url: origin + '/catalog?locale=en&currency=USD&theme=light&auth=guest',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.public-header .brand-logo'))"),
      'desktop public header',
    )
    const desktopLanguage = await evaluate(`({
      buttons: getComputedStyle(document.querySelector('.public-languages')).display,
      compact: getComputedStyle(document.querySelector('.public-language-select')).display,
      labelFontSize: getComputedStyle(document.querySelector('.public-login')).fontSize,
      theme: document.documentElement.dataset.theme,
    })`)
    assert.notEqual(desktopLanguage.buttons, 'none')
    assert.equal(desktopLanguage.compact, 'none')
    assert.notEqual(desktopLanguage.labelFontSize, '0px')
    if (screenshots) {
      await evaluate('new Promise((resolve) => setTimeout(resolve, 350))')
      const clip = await evaluate(`(() => {
        const { x, y, width, height } = document.querySelector('.public-header-shell').getBoundingClientRect()
        return { x, y, width, height, scale: 1 }
      })()`)
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip })
      await writeFile(
        join(screenshots, 'header-1440-light-en-guest.png'),
        Buffer.from(data, 'base64'),
      )
    }

    await send('Emulation.setDeviceMetricsOverride', {
      width: 390,
      height: 900,
      deviceScaleFactor: 1,
      mobile: true,
    })
    await send('Page.navigate', {
      url: origin + '/catalog?locale=es&currency=PEN&theme=light&auth=guest',
    })
    await waitFor(
      () => evaluate("Boolean(document.querySelector('.public-language-select'))"),
      'mobile language selector',
    )
    const languagePoint = await evaluate(`(() => {
      const { x, y, width, height } = document.querySelector('.public-language-select').getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...languagePoint })
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...languagePoint,
      button: 'left',
      clickCount: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...languagePoint,
      button: 'left',
      clickCount: 1,
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.public-language-overlay [role=option]').length === 2",
        ),
      'mobile language options',
    )
    await evaluate(
      "document.querySelector('.public-language-overlay [role=option]:last-child').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))",
    )
    await waitFor(() => evaluate("document.documentElement.lang === 'en'"), 'language selection')
    const currencyPoint = await evaluate(`(() => {
      const { x, y, width, height } = document.querySelector('.public-currency-select').getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...currencyPoint })
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...currencyPoint,
      button: 'left',
      clickCount: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...currencyPoint,
      button: 'left',
      clickCount: 1,
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.public-currency-overlay [role=option]').length === 2",
        ),
      'mobile currency options',
    )
    await evaluate('new Promise((resolve) => setTimeout(resolve, 220))')
    const currencyMenu = await evaluate(`(() => {
      const trigger = document.querySelector('.public-currency-select').getBoundingClientRect()
      const overlay = document.querySelector('.public-currency-overlay')
      const rect = overlay.getBoundingClientRect()
      const selected = overlay.querySelector('[aria-selected="true"]')
      return {
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        gap: rect.top - trigger.bottom,
        borderRadius: getComputedStyle(overlay).borderRadius,
        checkmark: Boolean(selected?.querySelector('.p-select-option-check-icon')),
      }
    })()`)
    assert.ok(
      currencyMenu.left >= 0 && currencyMenu.right <= 390,
      'currency menu stays inside mobile viewport',
    )
    assert.ok(currencyMenu.bottom <= 900, 'currency menu is not clipped vertically')
    assert.ok(
      currencyMenu.gap >= 5 && currencyMenu.gap <= 10,
      'currency menu has a small visual gap',
    )
    assert.ok(currencyMenu.borderRadius.includes('16'), 'currency menu has rounded corners')
    assert.equal(currencyMenu.checkmark, true, 'selected currency has a checkmark')
    if (screenshots) {
      const { data } = await send('Page.captureScreenshot', {
        format: 'png',
        clip: { x: 0, y: 0, width: 390, height: 270, scale: 1 },
      })
      await writeFile(
        join(screenshots, 'header-390-currency-open-light.png'),
        Buffer.from(data, 'base64'),
      )
    }
    const currencyClose = await evaluate(`(() => {
      const { x, y, width, height } = document.querySelector('.public-currency-select').getBoundingClientRect()
      return { x: x + width / 2, y: y + height / 2 }
    })()`)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...currencyClose })
    await send('Input.dispatchMouseEvent', {
      type: 'mousePressed',
      ...currencyClose,
      button: 'left',
      clickCount: 1,
    })
    await send('Input.dispatchMouseEvent', {
      type: 'mouseReleased',
      ...currencyClose,
      button: 'left',
      clickCount: 1,
    })
    await waitFor(
      () =>
        evaluate(
          "!document.querySelector('.public-currency-select').classList.contains('p-select-open')",
        ),
      'currency menu closes when its trigger is clicked again',
    )
    await evaluate("document.querySelector('.public-theme').click()")
    assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark')

    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 0, y: 880 })
    await evaluate(`(() => {
      document.activeElement?.blur()
      document.body.tabIndex = -1
      document.body.focus()
    })()`)
    const languageBoundsBeforeFocus = await evaluate(`(() => {
      const { x, y, width, height } = document.querySelector('.public-language-select').getBoundingClientRect()
      return [x, y, width, height]
    })()`)
    let languageFocused = false
    for (let index = 0; index < 16; index += 1) {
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
      languageFocused = await evaluate(
        "document.activeElement === document.querySelector('.public-language-select .p-select-label')",
      )
      if (languageFocused) break
    }
    assert.equal(languageFocused, true, 'keyboard can focus the compact language selector')
    const languageFocus = await evaluate(`(() => {
      const root = document.querySelector('.public-language-select')
      const label = root.querySelector('.p-select-label')
      const bounds = root.getBoundingClientRect()
      const outline = getComputedStyle(root).outline
      return {
        focusVisible: label.matches(':focus-visible'),
        labelOutline: getComputedStyle(label).outlineStyle,
        rootOutline: outline,
        rootRadius: getComputedStyle(root).borderRadius,
        bounds: [bounds.x, bounds.y, bounds.width, bounds.height],
      }
    })()`)
    assert.equal(languageFocus.focusVisible, true)
    assert.equal(
      languageFocus.labelOutline,
      'none',
      'inner Select label has no rectangular focus outline',
    )
    assert.match(
      languageFocus.rootOutline,
      /^3px solid /,
      'keyboard focus remains visible on the outer control',
    )
    assert.equal(languageFocus.rootRadius, '999px', 'keyboard focus follows the pill shape')
    assert.deepEqual(
      languageFocus.bounds,
      languageBoundsBeforeFocus,
      'keyboard focus does not move or resize the language control',
    )

    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await waitFor(
      () =>
        evaluate(
          "document.querySelectorAll('.public-language-overlay [role=option]').length === 2",
        ),
      'language menu opens from the keyboard',
    )
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'ArrowUp',
      code: 'ArrowUp',
      windowsVirtualKeyCode: 38,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'ArrowUp',
      code: 'ArrowUp',
      windowsVirtualKeyCode: 38,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyDown',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await send('Input.dispatchKeyEvent', {
      type: 'keyUp',
      key: 'Enter',
      code: 'Enter',
      windowsVirtualKeyCode: 13,
    })
    await waitFor(
      () => evaluate("document.documentElement.lang === 'es'"),
      'keyboard language selection',
    )

    for (const [selector, radius] of [
      ['.public-currency-select', '999px'],
      ['.public-theme', '50%'],
      ['.public-login', '50%'],
    ]) {
      let focus = { active: false, radius: '' }
      for (let index = 0; index < 12 && !focus.active; index += 1) {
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
        focus = await evaluate(`(() => {
          const target = document.querySelector('${selector}')
          const active = target.matches(':focus-visible') || Boolean(target.querySelector(':focus-visible'))
          return { active, radius: getComputedStyle(target).borderRadius }
        })()`)
      }
      assert.equal(focus.active, true, 'keyboard reaches ' + selector)
      assert.equal(focus.radius, radius, 'focus treatment uses the control shape for ' + selector)
    }
    if (screenshots) {
      const clip = await evaluate(`(() => {
        const { x, y, width, height } = document.querySelector('.public-header-shell').getBoundingClientRect()
        return { x, y, width, height, scale: 1 }
      })()`)
      const { data } = await send('Page.captureScreenshot', { format: 'png', clip })
      await writeFile(
        join(screenshots, 'header-390-keyboard-focus-dark-es.png'),
        Buffer.from(data, 'base64'),
      )
    }

    await evaluate(
      "document.querySelector('#public-content').style.minHeight = '1200px'; window.scrollTo(0, 600)",
    )
    assert.equal(
      await evaluate(
        "Math.round(document.querySelector('.public-header-shell').getBoundingClientRect().top)",
      ),
      0,
    )
  },
)
