<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Message from 'primevue/message'
import ProgressSpinner from 'primevue/progressspinner'
import Tag from 'primevue/tag'
import { useLocale } from '../i18n.js'
import { useTheme } from '../theme.js'
import { catalogService } from '../services/catalog.js'
import {
  planBenefitValue,
  planBillingModeLabel,
  planPeriodLabel,
  planPriceState,
  planPriceValue,
  planPricingState,
} from '../services/planPricing.js'

const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const plans = ref([])
const available = ref(null)
const loading = ref(true)
const error = ref(false)
const state = computed(() => planPricingState({ loading: loading.value, error: error.value, available: available.value, plans: plans.value }))
let requestId = 0
let mounted = false

function priceState(plan) {
  return planPriceState(plan)
}

function displayPrice(price) {
  return t(planPriceValue(price, locale.value))
}

function displayPeriod(price) {
  return planPeriodLabel(price, locale.value, t)
}

function billingMode(mode) {
  return planBillingModeLabel(mode, t)
}

function benefitValue(benefit) {
  return planBenefitValue(benefit, locale.value, t)
}

async function load() {
  const current = ++requestId
  loading.value = true
  error.value = false
  available.value = null
  try {
    const availability = await catalogService.planAvailability()
    if (current !== requestId) return
    available.value = availability?.available === true
    if (!available.value) {
      plans.value = []
      return
    }

    const result = await catalogService.plans(locale.value)
    if (current === requestId) plans.value = Array.isArray(result.data) ? result.data : []
  } catch {
    if (current === requestId) {
      plans.value = []
      error.value = true
    }
  } finally {
    if (current === requestId) loading.value = false
  }
}

watch(locale, () => {
  if (mounted) load()
})

onMounted(() => {
  mounted = true
  load()
})
</script>

<template>
  <div class="plan-pricing-page">
    <nav class="pricing-nav pricing-wrap" :aria-label="t('Navigation')">
      <a class="pricing-brand" href="/" aria-label="Manage Template home"><span aria-hidden="true">m.</span> Manage Template</a>
      <div class="pricing-controls">
        <div class="pricing-languages" role="group" :aria-label="t('Language')">
          <button v-for="language in ['es', 'en']" :key="language" type="button" :aria-pressed="locale === language" @click="setLocale(language)">{{ language.toUpperCase() }}</button>
        </div>
        <Button text rounded :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')" :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" @click="toggleTheme" />
        <a class="pricing-back-link" href="/catalog">{{ t('Collection') }}</a>
      </div>
    </nav>

    <main class="pricing-wrap pricing-main" aria-labelledby="pricing-title">
      <header class="pricing-heading">
        <span class="pricing-eyebrow">{{ t('Compare plans') }}</span>
        <h1 id="pricing-title">{{ t('Plans and prices') }}</h1>
        <p>{{ t('Compare public plans and their confirmed prices. No checkout is available yet.') }}</p>
      </header>

      <div v-if="state === 'loading'" class="pricing-state" role="status" aria-live="polite">
        <ProgressSpinner aria-hidden="true" />
        <span>{{ t('Loading plans...') }}</span>
      </div>
      <Message v-else-if="state === 'error'" severity="error" :closable="false" role="alert" class="pricing-message">
        <div class="pricing-message-content"><span>{{ t('The public plan catalog could not be loaded.') }}</span><Button text :label="t('Try again')" @click="load" /></div>
      </Message>
      <Message v-else-if="state === 'unavailable'" severity="info" :closable="false" class="pricing-message">
        {{ t('Plan information is not available yet.') }}
      </Message>
      <Message v-else-if="state === 'empty'" severity="info" :closable="false" class="pricing-message">
        {{ t('No public plans are available yet.') }}
      </Message>

      <section v-else class="pricing-grid" :aria-label="t('Public plans')">
        <Card v-for="plan in plans" :key="plan.key" class="pricing-card">
          <template #content>
            <header class="pricing-card-heading">
              <Tag v-if="plan.badge" :value="plan.badge" severity="contrast" />
              <h2>{{ plan.name }}</h2>
            </header>

            <section class="pricing-price-block" :aria-label="t('Plan price')">
              <strong v-if="priceState(plan) === 'free_reference'" class="pricing-price-status">{{ t('Free reference') }}</strong>
              <strong v-else-if="priceState(plan) === 'pending'" class="pricing-price-status">{{ t('Price pending') }}</strong>
              <div v-else class="pricing-price-list">
              <article v-for="price in plan.prices" :key="price.id" class="pricing-price-entry">
                  <strong>{{ displayPrice(price) }}</strong>
                  <span>{{ billingMode(price.billing_mode) }}</span>
                  <small v-if="displayPeriod(price)">{{ displayPeriod(price) }}</small>
                  <small v-if="price.credits_included !== null">{{ price.credits_included }} {{ t(price.credits_included === 1 ? 'credit' : 'credits') }}</small>
                </article>
              </div>
              <p class="pricing-checkout-note">{{ t('Prices are informational; purchasing is not available yet.') }}</p>
            </section>

            <section class="pricing-benefits" :aria-label="t('Included benefits')">
              <h3>{{ t('Benefits') }}</h3>
              <ul v-if="plan.benefits.length">
                <li v-for="benefit in plan.benefits" :key="benefit.key">
                  <i class="pi pi-check-circle" aria-hidden="true"></i>
                  <span class="pricing-benefit-copy">
                    <strong>{{ benefit.label }}</strong>
                    <small v-if="benefit.description">{{ benefit.description }}</small>
                    <small v-if="benefit.requires_template_capability" class="pricing-template-note">{{ t('Template support may limit this plan maximum.') }}</small>
                  </span>
                  <Tag :value="benefitValue(benefit)" severity="secondary" />
                </li>
              </ul>
              <p v-else class="pricing-no-benefits">{{ t('No public benefits are listed for this plan yet.') }}</p>
            </section>
          </template>
        </Card>
      </section>
      <p v-if="state === 'ready' && plans.some(plan => plan.benefits.some(benefit => benefit.value_scope === 'plan_maximum'))" class="pricing-footnote">
        {{ t('A plan maximum may be lower for a specific template.') }}
      </p>
    </main>

    <footer class="pricing-footer pricing-wrap">
      <a href="/">Manage Template</a>
      <span>{{ t('Prices, billing mode and periods are shown as recorded in the plan catalog.') }}</span>
    </footer>
  </div>
</template>

<style scoped>
.plan-pricing-page{min-height:100vh;background:var(--p-surface-50);color:var(--p-text-color)}
.pricing-wrap{width:min(1160px,calc(100% - 40px));margin-inline:auto}
.pricing-nav{min-height:82px;display:flex;align-items:center;justify-content:space-between;gap:20px;border-bottom:1px solid var(--p-content-border-color)}
.pricing-brand{display:inline-flex;align-items:center;gap:11px;color:var(--p-text-color);font-size:14px;font-weight:700;text-decoration:none}
.pricing-brand>span{font:700 34px Georgia;color:var(--p-primary-color)}
.pricing-controls{display:flex;align-items:center;gap:14px}
.pricing-languages{display:flex;gap:4px}
.pricing-languages button{border:0;border-radius:6px;background:transparent;color:var(--p-text-muted-color);padding:8px 9px;font:inherit;font-size:11px;cursor:pointer}
.pricing-languages button[aria-pressed=true]{color:var(--p-primary-color);font-weight:700;text-decoration:underline;text-underline-offset:4px}
.pricing-languages button:focus-visible,.pricing-back-link:focus-visible,.pricing-brand:focus-visible{outline:3px solid var(--p-primary-color);outline-offset:4px}
.pricing-back-link{color:var(--p-primary-color);font-size:13px;font-weight:650;text-decoration:none}
.pricing-main{padding-block:clamp(44px,7vw,84px) 72px}
.pricing-heading{max-width:680px;margin:0 auto 42px;text-align:center}
.pricing-eyebrow{color:var(--p-primary-color);font-size:11px;font-weight:750;letter-spacing:.12em;text-transform:uppercase}
.pricing-heading h1{margin:14px 0 12px;font-size:clamp(34px,5vw,52px);line-height:1.08;letter-spacing:-.04em}
.pricing-heading p{margin:0;color:var(--p-text-muted-color);font-size:15px;line-height:1.65}
.pricing-state,.pricing-message{max-width:620px;margin:0 auto}
.pricing-state{min-height:220px;display:flex;align-items:center;justify-content:center;gap:14px;color:var(--p-text-muted-color)}
.pricing-state :deep(.p-progressspinner){width:30px;height:30px}
.pricing-message-content{display:flex;align-items:center;justify-content:space-between;gap:18px;flex-wrap:wrap}
.pricing-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));align-items:stretch;gap:20px}
.pricing-card{height:100%;border:1px solid var(--p-content-border-color);border-radius:16px;background:var(--p-content-background);box-shadow:var(--app-surface-shadow)}
.pricing-card :deep(.p-card-body){height:100%;padding:0}
.pricing-card :deep(.p-card-content){height:100%;display:flex;flex-direction:column;padding:26px}
.pricing-card-heading{min-height:62px;display:flex;align-items:center;justify-content:space-between;gap:12px}
.pricing-card-heading h2{margin:0;font-size:22px;letter-spacing:-.02em}
.pricing-price-block{min-height:155px;padding:22px 0 18px;border-block:1px solid var(--p-content-border-color)}
.pricing-price-status{display:block;margin:2px 0 10px;font-size:25px;letter-spacing:-.03em}
.pricing-price-list{display:grid;gap:12px}
.pricing-price-entry{display:grid;grid-template-columns:1fr auto;gap:4px 12px;align-items:baseline}
.pricing-price-entry strong{font-size:23px;letter-spacing:-.03em}
.pricing-price-entry span{color:var(--p-text-muted-color);font-size:11px;text-align:right}
.pricing-price-entry small{color:var(--p-text-muted-color);font-size:11px;grid-column:1/-1}
.pricing-checkout-note{margin:10px 0 0;color:var(--p-text-muted-color);font-size:10px;line-height:1.45}
.pricing-benefits{padding-top:20px;flex:1}
.pricing-benefits h3{margin:0 0 13px;font-size:13px}
.pricing-benefits ul{list-style:none;padding:0;margin:0;display:grid;gap:15px}
.pricing-benefits li{display:grid;grid-template-columns:18px minmax(0,1fr);gap:9px;align-items:start}
.pricing-benefits li>i{margin-top:2px;color:var(--p-primary-color);font-size:14px}
.pricing-benefit-copy{display:grid;gap:4px;min-width:0}
.pricing-benefit-copy strong{font-size:12px;line-height:1.4}
.pricing-benefit-copy small{color:var(--p-text-muted-color);font-size:10px;line-height:1.5}
.pricing-benefit-copy .pricing-template-note{color:var(--p-primary-color)}
.pricing-benefits li :deep(.p-tag){grid-column:2;justify-self:start;max-width:100%;white-space:normal;font-size:10px}
.pricing-no-benefits{margin:0;color:var(--p-text-muted-color);font-size:12px;line-height:1.6}
.pricing-footnote{margin:22px 0 0;text-align:center;color:var(--p-text-muted-color);font-size:12px}
.pricing-footer{display:flex;justify-content:space-between;gap:15px;flex-wrap:wrap;padding-block:22px;border-top:1px solid var(--p-content-border-color);color:var(--p-text-muted-color);font-size:11px}
.pricing-footer a{color:var(--p-primary-color);font-weight:650;text-decoration:none}
@media(max-width:900px){.pricing-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:620px){.pricing-wrap{width:min(100% - 28px,540px)}.pricing-nav{min-height:70px}.pricing-controls{gap:5px}.pricing-back-link{font-size:12px}.pricing-main{padding-block:40px 52px}.pricing-heading{margin-bottom:28px}.pricing-heading p{font-size:13px}.pricing-grid{grid-template-columns:1fr;gap:14px}.pricing-card :deep(.p-card-content){padding:21px}.pricing-price-block{min-height:auto}.pricing-price-entry strong{font-size:21px}.pricing-footer{flex-direction:column}}
@media(prefers-reduced-motion:reduce){.plan-pricing-page *{scroll-behavior:auto!important;animation:none!important;transition:none!important}}
</style>
