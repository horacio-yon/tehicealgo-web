import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import test from 'node:test'
import { createBrowserViteServer } from '../../../../tests/vite.js'
import { openChromiumPage, waitFor } from '../../../../tests/chromium.js'

test(
  'auth scene conceals the note until the gift opens and respects playback preferences',
  { timeout: 45_000 },
  async (context) => {
    const page = await openChromiumPage(context)
    if (!page) return
    const { send, evaluate } = page

    const vite = await createBrowserViteServer(context, {
      logLevel: 'error',
      server: { host: '127.0.0.1', port: 0 },
    })
    await vite.listen()

    await send('Page.enable')
    await send('Page.addScriptToEvaluateOnNewDocument', {
      source: `
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (request, ...options) => new URL(request, location.href).pathname.endsWith('/auth/me')
        ? Promise.resolve(Response.json({ data: null }))
        : nativeFetch(request, ...options);
    `,
    })
    await send('Page.navigate', {
      url: 'http://127.0.0.1:' + vite.httpServer.address().port + '/login',
    })
    const readScene = `(() => {
    const cinema = document.querySelector('.auth-cinema');
    if (!cinema) return null;
    const gift = cinema.querySelector('[data-chapter=gift]');
    return {
      chapter: cinema.querySelector('[data-current]').dataset.chapter,
      progress: Number(cinema.querySelector('.auth-cinema-progress').style.getPropertyValue('--chapter-progress')),
      noteOpacity: Number(getComputedStyle(gift.querySelector('[data-reveal]')).opacity),
      lidPose: gift.querySelector('[data-open]').getAttribute('transform'),
    };
  })()`
    async function giftAtProgress(min, max) {
      return waitFor(
        async () => {
          const state = await evaluate(readScene)
          return state?.chapter === 'gift' && state.progress >= min && state.progress < max && state
        },
        'gift progress between ' + min + ' and ' + max,
      )
    }

    await waitFor(
      () => evaluate("Boolean(document.querySelector('.auth-cinema-actions .pi-pause'))"),
      'playback',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button:last-child').click()")
    const during = await giftAtProgress(0.16, 0.23)
    const after = await giftAtProgress(0.49, 0.75)
    assert.equal(during.noteOpacity, 0, 'note must remain hidden while the lid moves')
    assert.notEqual(
      during.lidPose,
      after.lidPose,
      'lid should still be moving at the first observation',
    )
    assert.equal(after.noteOpacity, 1, 'note is revealed after the lid opens')

    await evaluate("document.querySelector('.auth-cinema-actions button:first-child').click()")
    const paused = await evaluate(readScene)
    await delay(280)
    assert.deepEqual(
      await evaluate(readScene),
      paused,
      'pausing freezes the scene and its progress',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button:first-child').click()")
    await waitFor(
      async () => (await evaluate(readScene)).progress > paused.progress,
      'progress to resume',
    )

    await send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
    })
    await waitFor(
      () => evaluate("document.querySelectorAll('.auth-cinema-actions button').length === 1"),
      'reduced motion controls',
    )
    await evaluate("document.querySelector('.auth-cinema-actions button').click()")
    assert.equal((await evaluate(readScene)).chapter, 'dedication')
    assert.equal((await evaluate(readScene)).progress, 1)
    assert.deepEqual(
      await evaluate(`[...document.querySelectorAll('[data-chapter]')]
    .filter((scene) => getComputedStyle(scene).visibility === 'visible')
    .map((scene) => scene.dataset.chapter)`),
      ['dedication'],
    )
    assert.equal(await evaluate("document.querySelector('#auth-password')?.disabled"), false)
  },
)
