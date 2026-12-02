import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('the footer preserves existing destinations and adds all four requested groups', async () => {
  const footer = await source('./PublicFooter.vue')
  const logo = await source('../../../shared/components/BrandLogo.vue')
  const router = await source('../../../router.js')
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))

  assert.match(footer, /RouterLink to="\/catalog"/)
  assert.match(footer, /href="\/#how"/)
  assert.match(footer, /v-if="plansAvailable" to="\/pricing"/)
  assert.doesNotMatch(footer, /accountPath|public-footer-group--account/)
  for (const path of ['terms', 'privacy', 'refunds']) {
    assert.ok(footer.includes(`to="/${path}"`))
    assert.match(router, new RegExp(`path: '/${path}'.*screen: '${path}'`))
  }
  assert.match(footer, /<!-- Temporarily hidden[\s\S]*to="\/complaints"[\s\S]*-->/)
  assert.match(router, /path: '\/complaints'.*screen: 'complaints'/)
  assert.match(footer, /new Date\(\)\.getFullYear\(\)/)
  assert.match(footer, /CookiePreferencesPanel v-model:visible/)
  assert.match(footer, /<PublicPreferences \/>/)
  assert.match(footer, /<BrandLogo id="footer-brand-name" size="large" \/>/)
  assert.match(logo, /Te hice/)
  assert.match(logo, /<em>\s*algo\s*<svg/)
  assert.match(logo, /brand-logo-gift brand-glass" aria-hidden="true">\s*<svg/)
  assert.doesNotMatch(logo, /pi-star-fill/)
  assert.equal(es['publicFooter.manifesto'], 'UN DETALLE DIGITAL. UNA EMOCIÓN REAL.')
  assert.equal(en['publicFooter.manifesto'], 'A DIGITAL DETAIL. A REAL EMOTION.')
  assert.equal(es['publicFooter.belief'], 'Porque hay emociones que merecen algo diferente.')
  assert.equal(en['publicFooter.belief'], 'Because some feelings deserve something different.')
  assert.equal(es['publicFooter.developedBy'], 'Desarrollado por')
  assert.equal(en['publicFooter.developedBy'], 'Developed by')
  assert.equal(es['publicFooter.codeaName'], 'Codea con Horacio')
  assert.equal(en['publicFooter.codeaName'], 'Codea con Horacio')
  assert.ok(
    (await stat(new URL('../../../../public/codea-con-horacio.jpg', import.meta.url))).size > 0,
  )
})

test('contact destinations are centralized, validated and left pending when not configured', async () => {
  const footer = await source('./PublicFooter.vue')
  const config = await source('../config/publicFooter.js')

  assert.match(config, /VITE_BRAND_CONTACT_EMAIL/)
  assert.match(config, /VITE_BRAND_CONTACT_PHONE/)
  assert.match(config, /\|\| '\+51 934 717 356'/)
  assert.match(config, /VITE_BRAND_INSTAGRAM_URL/)
  assert.match(config, /VITE_BRAND_TIKTOK_URL/)
  assert.match(config, /VITE_BRAND_YOUTUBE_URL/)
  assert.match(config, /VITE_BRAND_FACEBOOK_URL/)
  assert.match(config, /VITE_DEVELOPER_CHANNEL_URL/)
  assert.match(config, /url\.protocol === 'https:'/)
  assert.match(footer, /mailto:\$\{publicFooterConfig\.email\}/)
  assert.match(footer, /tel:\$\{publicFooterConfig\.phone\.replace/)
  assert.match(footer, /\.filter\(\(channel\) => channel\.href\)/)
  assert.match(footer, /:is="channel\.href \? 'a' : 'span'"/)
  assert.match(footer, /:rel="channel\.href \? 'noopener noreferrer' : undefined"/)
  assert.doesNotMatch(footer, /public-footer-socials" aria-hidden/)
  assert.doesNotMatch(footer, /codea-con-horacio.*instagram|public-footer-socials.*pi-instagram/s)
})

test('social buttons use the product palette with accessible hover, focus and pressed states', async () => {
  const footer = await source('./PublicFooter.vue')
  const styles = await source('../../../layouts/public.css')

  for (const icon of ['pi-instagram', 'pi-tiktok', 'pi-youtube', 'pi-facebook']) {
    assert.match(footer, new RegExp(icon))
  }
  assert.match(footer, /class="public-footer-social brand-glass"/)
  assert.match(styles, /\.public-footer-social:hover::after\s*\{[^}]*translateX\(475%\)/)
  assert.match(styles, /\.public-footer-links a > span::after[^}]*scaleX\(0\)/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
  assert.match(styles, /@media \(max-width: 1100px\)/)
  assert.match(styles, /@media \(max-width: 800px\)/)
  assert.match(styles, /@media \(max-width: 600px\)/)
})

test('the bottom bar has cookie settings, developer credit and 44px language/theme controls', async () => {
  const footer = await source('./PublicFooter.vue')
  const preferences = await source('./PublicPreferences.vue')
  const styles = await source('../../../layouts/public.css')
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))

  assert.match(footer, /publicFooter\.cookiePreferences/)
  assert.match(footer, /public-footer-credit-logo/)
  assert.match(footer, /publicFooter\.developedBy/)
  assert.match(footer, /publicFooter\.codeaName/)
  assert.match(footer, /pi-external-link/)
  assert.doesNotMatch(footer, /public-footer-socials[\s\S]{0,200}publicFooter\.codeaName/)
  assert.match(preferences, /useLocale\(\)/)
  assert.match(preferences, /useTheme\(\)/)
  assert.match(styles, /grid-template-areas: 'meta credit controls'/)
  assert.match(styles, /min-width: 44px/)
  assert.match(styles, /min-height: 44px/)
  assert.match(styles, /\.public-footer-bottom \{[^}]*min-height: 74px/s)
  assert.equal(es['publicFooter.cookiePreferences'], 'Información de cookies')
  assert.equal(en['publicFooter.cookiePreferences'], 'Cookie information')
  assert.equal(es['legal.cookies.panelTitle'], 'Cookies y almacenamiento')
  assert.equal(en['legal.cookies.panelTitle'], 'Cookies and storage')
})
