import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('the bilingual terms draft is served at /terms inside the shared public layout', async () => {
  const router = await source('../src/router.js')
  const app = await source('../src/App.vue')
  const layout = await source('../src/layouts/PublicLayout.vue')
  const view = await source('../src/components/TermsView.vue')

  assert.match(router, /path: '\/terms'.*screen: 'terms'/)
  assert.match(app, /\['home', 'catalog', 'pricing', 'terms'\]/)
  assert.match(app, /<TermsView v-else-if="screen === 'terms'" \/>/)
  assert.match(layout, /<PublicHeader/)
  assert.match(layout, /<PublicFooter/)
  assert.match(view, /terms\.draftNotice/)
  assert.match(view, /terms\.pendingTitle/)
  assert.match(view, /document\.title = t\('terms\.documentTitle'\)/)
  assert.match(view, /onUnmounted\(\(\) =>/)
  assert.doesNotMatch(router, /path: '\/terms'.*meta: \{[^}]*title:/)
})

test('every terms translation key exists in both Spanish and English', async () => {
  const es = JSON.parse(await source('../src/locales/es.json'))
  const en = JSON.parse(await source('../src/locales/en.json'))
  const view = await source('../src/components/TermsView.vue')
  const keys = [...view.matchAll(/['"](terms\.[^'"]+)['"]/g)].map((match) => match[1])

  assert.ok(keys.length > 0)
  for (const key of new Set(keys)) {
    assert.ok(es[key], `Spanish translation missing: ${key}`)
    assert.ok(en[key], `English translation missing: ${key}`)
  }
  assert.equal(es['terms.provider.pending'], '[[COMPLETAR]]')
  assert.equal(en['terms.provider.pending'], '[[TO BE COMPLETED]]')
  assert.match(es['terms.offers.body'], /precio total/)
  assert.match(en['terms.offers.body'], /total price/)
  assert.match(es['terms.purchase.body'], /checkout aún no están disponibles/)
  assert.match(en['terms.purchase.body'], /checkout are not yet available/)
})

test('the draft keeps legal review, privacy, acceptance, and complaints work explicit', async () => {
  const es = JSON.parse(await source('../src/locales/es.json'))
  const en = JSON.parse(await source('../src/locales/en.json'))
  const footer = await source('../src/components/PublicFooter.vue')

  assert.match(es['terms.draftNotice'], /asesoría legal peruana/)
  assert.match(en['terms.draftNotice'], /Peruvian legal counsel/)
  assert.match(es['terms.documentTitle'], /^Términos y condiciones/)
  assert.match(en['terms.documentTitle'], /^Terms and conditions/)
  assert.match(es['terms.acceptance.body'], /no constituye aceptación/)
  assert.match(en['terms.acceptance.body'], /does not constitute acceptance/)
  assert.match(es['terms.privacy.body'], /documento separado/)
  assert.match(en['terms.privacy.body'], /separate document/)
  assert.match(es['terms.support.body'], /Canal de atención.*\[\[COMPLETAR\]\]/)
  assert.match(en['terms.support.body'], /Support channel.*\[\[TO BE COMPLETED\]\]/)
  assert.doesNotMatch(es['terms.support.body'], /frontend|Libro de Reclamaciones/i)
  assert.doesNotMatch(en['terms.support.body'], /frontend|Complaints Book/i)
  assert.match(footer, /RouterLink to="\/terms"/)
  assert.doesNotMatch(footer, /to="\/(privacy|complaints|reclamaciones)/i)
  assert.doesNotMatch(footer, /href="[^"]*(privacy|complaints|reclamaciones)/i)
})

test('the shared footer preserves real destinations, session state, and responsive controls', async () => {
  const footer = await source('../src/components/PublicFooter.vue')
  const header = await source('../src/components/PublicHeader.vue')
  const preferences = await source('../src/components/PublicPreferences.vue')
  const styles = await source('../src/public.css')

  assert.match(footer, /RouterLink to="\/catalog"/)
  assert.match(footer, /href="\/#how"/)
  assert.match(footer, /v-if="plansAvailable" to="\/pricing"/)
  assert.match(footer, /auth\.user \? '\/dashboard' : '\/login'/)
  assert.match(header, /auth\.user \? '\/dashboard' : '\/login'/)
  assert.match(footer, /new Date\(\)\.getFullYear\(\)/)
  assert.match(footer, /<PublicPreferences \/>/)
  assert.match(preferences, /useLocale\(\)/)
  assert.match(preferences, /useTheme\(\)/)
  assert.match(styles, /\.public-footer-main\s*\{[^}]*repeat\(12, minmax\(0, 1fr\)\)/s)
  assert.match(styles, /\.public-footer-links a\s*\{[^}]*min-height: 44px/s)
  assert.match(styles, /\.public-footer-links a\s*\{[^}]*font-size: 15px/s)
  assert.match(styles, /\.public-footer\s*\{[^}]*position: static/s)
  assert.doesNotMatch(styles, /^\s*footer\s*\{/m)
})
