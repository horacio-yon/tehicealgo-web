import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('the public footer keeps its destinations and adds the bilingual Codea credit', async () => {
  const footer = await source('./PublicFooter.vue')
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))

  assert.match(footer, /RouterLink to="\/catalog"/)
  assert.match(footer, /href="\/#how"/)
  assert.match(footer, /v-if="plansAvailable" to="\/pricing"/)
  assert.match(footer, /RouterLink :to="accountPath"/)
  assert.match(footer, /RouterLink to="\/terms"/)
  assert.match(footer, /new Date\(\)\.getFullYear\(\)/)
  assert.match(footer, /t\('publicFooter\.developedBy'\)/)
  assert.match(footer, /t\('publicFooter\.codeaName'\)/)
  assert.equal(es['publicFooter.developedBy'], 'Desarrollado por')
  assert.equal(en['publicFooter.developedBy'], 'Developed by')
  assert.equal(es['publicFooter.codeaName'], 'Codea con Horacio')
  assert.equal(en['publicFooter.codeaName'], 'Codea con Horacio')
  assert.ok(
    (await stat(new URL('../../../../public/codea-con-horacio.jpg', import.meta.url))).size > 0,
  )
})

test('the Codea image is not repeated to assistive technology and social icons are decorative', async () => {
  const footer = await source('./PublicFooter.vue')
  const creditStart = footer.indexOf('<div class="public-footer-credit">')
  const creditEnd = footer.indexOf('<div class="public-footer-controls">', creditStart)
  const credit = footer.slice(creditStart, creditEnd)
  const socials = footer.match(
    /<div class="public-footer-socials" aria-hidden="true">([\s\S]*?)<\/div>/,
  )

  assert.match(footer, /src="\/codea-con-horacio\.jpg"\s+alt=""/)
  assert.match(footer, /t\('publicFooter\.codeaName'\)/)
  assert.ok(credit.includes('public-footer-credit-copy'))
  assert.ok(socials, 'social icon group should be hidden from assistive technology')
  assert.match(credit, /public-footer-socials/)
  assert.match(socials[1], /pi-instagram/)
  assert.match(socials[1], /pi-tiktok/)
  assert.match(socials[1], /pi-youtube/)
  assert.match(socials[1], /pi-facebook/)
  assert.doesNotMatch(credit, /<a\b|<button\b|href=|tabindex=/i)
  assert.doesNotMatch(footer, /public-footer-brand-socials/)
  assert.doesNotMatch(footer, /public-footer-star/)
})

test('footer layout stays compact, token-based, and responsive without shrinking link targets', async () => {
  const styles = await source('../../../layouts/public.css')

  assert.match(styles, /\.public-footer-main\s*\{[^}]*grid-template-columns: repeat\(12/s)
  assert.match(styles, /\.public-footer-main\s*\{[^}]*padding-block: 42px 34px/s)
  assert.match(styles, /\.public-footer-bottom\s*\{[^}]*padding-block: 12px/s)
  assert.match(styles, /\.public-footer-links a\s*\{[^}]*min-height: 44px/s)
  assert.match(styles, /\.public-footer-credit-logo\s*\{[^}]*width: 32px/s)
  assert.match(styles, /\.public-footer-credit-logo\s*\{[^}]*height: 32px/s)
  assert.match(styles, /\.public-footer-credit-logo\s*\{[^}]*object-fit: cover/s)
  assert.match(styles, /\.public-footer-credit-logo\s*\{[^}]*object-position: center/s)
  assert.match(styles, /\.public-footer-credit-logo\s*\{[^}]*border-radius: 50%/s)
  assert.match(
    styles,
    /\.public-footer-bottom \.public-footer-credit-copy > small\s*\{[^}]*font-size: 11px/s,
  )
  assert.match(styles, /\.public-footer-socials\s*\{[^}]*color: var\(--public-muted\)/s)
  assert.match(styles, /\.public-footer-bottom\s*\{[^}]*min-height: 72px/s)
  assert.match(
    styles,
    /\.public-footer-controls \.public-languages button,\s*\.public-footer-controls \.public-theme\s*\{[^}]*min-width: 44px/s,
  )
  assert.match(
    styles,
    /\.public-footer-controls \.public-languages button,\s*\.public-footer-controls \.public-theme\s*\{[^}]*min-height: 44px/s,
  )
  assert.match(
    styles,
    /\.public-footer-controls \.public-languages button,\s*\.public-footer-controls \.public-theme\s*\{[^}]*padding: 0/s,
  )
  assert.match(
    styles,
    /\.public-footer-controls \.public-languages button,\s*\.public-footer-controls \.public-theme\s*\{[^}]*width: auto/s,
  )
  assert.match(
    styles,
    /\.public-footer-bottom\s*\{[^}]*grid-template-columns: minmax\(0, 1fr\) auto minmax\(0, 1fr\)/s,
  )
  assert.match(styles, /\.public-footer-controls\s*\{[^}]*justify-self: end/s)
  assert.match(
    styles,
    /@media \(max-width: 600px\)[\s\S]*'copyright'[\s\S]*'credit'[\s\S]*'controls'/,
  )
  assert.match(
    styles,
    /@media \(max-width: 800px\)[\s\S]*grid-template-areas:\s*'copyright controls'\s*'credit credit'/,
  )
  assert.match(styles, /@media \(max-width: 1100px\)/)
  assert.match(styles, /@media \(max-width: 600px\)/)
  assert.doesNotMatch(styles, /^\s*footer\s*\{/m)
})
