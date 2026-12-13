import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const source = (path) => readFile(new URL(path, import.meta.url), 'utf8')

test('legal pages use public routes and one shared bilingual document layout', async () => {
  const router = await source('../../../router.js')
  const app = await source('../../../App.vue')
  const layout = await source('../../../layouts/PublicLayout.vue')
  const documents = await source('../legal/legalDocuments.js')
  const views = await Promise.all([
    source('./TermsView.vue'),
    source('./PrivacyView.vue'),
    source('./RefundsView.vue'),
  ])

  for (const path of ['terms', 'privacy', 'refunds', 'complaints']) {
    assert.match(router, new RegExp(`path: '/${path}'.*screen: '${path}'`))
  }
  assert.match(app, /\['home', 'catalog', 'pricing', 'terms', 'privacy', 'refunds', 'complaints'\]/)
  assert.match(layout, /<PublicFooter/)
  assert.match(documents, /privacy:[\s\S]*refunds:/)
  for (const view of views) {
    assert.match(view, /<LegalDocumentPage document-type=/)
  }
  for (const path of ['terms', 'privacy', 'refunds', 'complaints']) {
    assert.doesNotMatch(router, new RegExp(`path: '/${path}'.*requiresAuth`))
  }
})

test('legal copy has Spanish and English content for every referenced key', async () => {
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))
  const files = [
    '../legal/legalDocuments.js',
    '../legal/cookieInventory.js',
    '../components/LegalDocumentPage.vue',
    '../components/CookieInventoryTable.vue',
    '../components/CookiePreferencesPanel.vue',
    '../components/PurchaseLegalNotice.vue',
    '../components/PublicFooter.vue',
    './ComplaintsView.vue',
  ]
  const code = (await Promise.all(files.map((file) => source(file)))).join('\n')
  const keys = new Set(
    [...code.matchAll(/['"]((?:legal|publicFooter)\.[^'"]+)['"]/g)].map((match) => match[1]),
  )

  assert.ok(keys.size > 60)
  for (const key of keys) {
    assert.ok(Object.hasOwn(es, key), `Spanish translation missing: ${key}`)
    assert.ok(Object.hasOwn(en, key), `English translation missing: ${key}`)
    if (Array.isArray(es[key])) assert.equal(es[key].length, en[key].length, `${key} array length`)
  }
  assert.match(es['legal.terms.license.paragraphs'][0], /no exclusiva y no transferible/)
  assert.match(en['legal.terms.license.paragraphs'][0], /non-exclusive and non-transferable/)
  assert.match(es['legal.terms.license.prohibited'].join(' '), /comercializar/)
  assert.match(en['legal.terms.license.prohibited'].join(' '), /commercialize/)
  assert.match(es['legal.privacy.cookies.paragraphs'].join(' '), /120 minutos/)
  assert.match(en['legal.privacy.cookies.paragraphs'].join(' '), /120-minute lifetime/)
})

test('complaints route is candid about the missing operational form', async () => {
  const page = await source('./ComplaintsView.vue')
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))

  assert.doesNotMatch(page, /<form\b|@submit|type="submit"/i)
  assert.match(es['legal.complaints.statusBody'], /no recibe ni registra/)
  assert.match(en['legal.complaints.statusBody'], /does not receive or record/)
  assert.match(es['legal.complaints.statusBody'], /antes de habilitar ventas comerciales/)
  assert.match(en['legal.complaints.statusBody'], /before commercial sales are enabled/)
  assert.match(es['legal.terms.support.paragraphs'][1], /se mantiene oculto por ahora/)
  assert.match(en['legal.terms.support.paragraphs'][1], /link is hidden for now/)
  assert.match(es['legal.complaints.planBody'], /mantener visible su acceso/)
  assert.match(en['legal.complaints.planBody'], /keep access visible/)
})

test('privacy inventory and preferences panel do not collect consent for absent optional tools', async () => {
  const footer = await source('../components/PublicFooter.vue')
  const panel = await source('../components/CookiePreferencesPanel.vue')
  const inventory = await source('../legal/cookieInventory.js')
  const es = JSON.parse(await source('../../../core/locales/es.json'))
  const en = JSON.parse(await source('../../../core/locales/en.json'))

  assert.match(footer, /cookiePanelVisible = ref\(false\)/)
  assert.match(footer, /@click="cookiePanelVisible = true"/)
  assert.match(panel, /CookieInventoryTable/)
  assert.ok(panel.includes('to="/privacy#cookies"'))
  assert.doesNotMatch(panel, /consent|analytics|advertising/i)
  assert.match(inventory, /XSRF-TOKEN/)
  assert.match(inventory, /anonymous_guest_session/)
  assert.match(inventory, /manage-template\.guest-claim-token/)
  assert.match(inventory, /js\.culqi\.com\/checkout-js/)
  assert.match(es['legal.cookies.noOptional'], /No se detectaron cookies opcionales/)
  assert.match(en['legal.cookies.noOptional'], /No optional analytics or advertising cookies/)
})

test('purchase disclosures stay in checkout and do not repeat on the gift detail card', async () => {
  const notice = await source('../components/PurchaseLegalNotice.vue')
  const template = await source('../components/TemplateExperienceDetail.vue')
  const checkout = await source('../components/HostedCheckout.vue')
  const yapeCheckout = await source('../components/MercadoPagoYapeCheckout.vue')
  const pricing = await source('./PlanPricingView.vue')

  assert.doesNotMatch(template, /PurchaseLegalNotice|experience-legal/)
  assert.match(checkout, /showPurchaseLegalNotice: \{ type: Boolean, default: true \}/)
  assert.match(
    checkout,
    /PurchaseLegalNotice\s+v-if="product === 'pass' && showPurchaseLegalNotice"\s+kind="plan"/,
  )
  assert.match(
    yapeCheckout,
    /PurchaseLegalNotice :kind="product === 'pass' \? 'plan' : 'template'"/,
  )
  assert.match(pricing, /PurchaseLegalNotice v-if="selectedPurchase" kind="plan"/)
  assert.match(pricing, /:show-purchase-legal-notice="false"/)
  assert.match(notice, /RouterLink to="\/terms"/)
  assert.match(notice, /RouterLink to="\/refunds"/)
  assert.doesNotMatch(notice, /type="checkbox"/)
})
