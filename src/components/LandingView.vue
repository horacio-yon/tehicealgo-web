<script setup>
import { onMounted, ref } from 'vue'
import { useLocale } from '../i18n.js'
import { useTheme } from '../theme.js'
import { catalogService, formatPrice } from '../services/catalog.js'
const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const templates = ref([])
const plansAvailable = ref(false)
const loading = ref(true)
const error = ref('')
const g = (key) => t('gifts.' + key)
async function load() {
  loading.value = true
  error.value = ''
  try {
    templates.value = (await catalogService.list({ per_page: 6 })).data
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
async function loadPlanAvailability() {
  try {
    plansAvailable.value = (await catalogService.planAvailability()).available === true
  } catch {
    plansAvailable.value = false
  }
}
onMounted(() => {
  load()
  loadPlanAvailability()
})
</script>

<template>
  <div class="gift-store">
    <a class="gift-skip" href="#collection">{{ g('all') }}</a>
    <nav class="gift-nav" :aria-label="t('Navigation')">
      <a class="gift-brand" href="/" aria-label="Manage Template"
        ><span class="gift-logo">m<span>✳</span></span
        ><span>manage<br /><b>template</b></span></a
      >
      <div class="gift-links">
        <a href="/catalog">{{ t('Collection') }}</a><a href="#how">{{ g('how') }}</a
        ><a v-if="plansAvailable" href="/pricing">{{ t('Plans') }}</a>
      </div>
      <div class="gift-controls">
        <div class="gift-languages" :aria-label="t('Language')">
          <button
            v-for="language in ['es', 'en']"
            :key="language"
            :aria-pressed="locale === language"
            @click="setLocale(language)"
          >
            {{ language.toUpperCase() }}
          </button>
        </div>
        <button
          class="gift-theme"
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          @click="toggleTheme"
        >
          <i
            :class="['pi', theme === 'dark' ? 'pi-sun' : 'pi-moon']"
            aria-hidden="true"
          ></i></button
        ><a class="gift-login" href="/login">{{ t('Sign in') }} ↗</a>
      </div>
    </nav>
    <header class="gift-hero">
      <div class="gift-hero-copy">
        <span class="gift-kicker"><i></i>{{ g('eyebrow') }}</span>
        <h1>
          {{ g('headline') }} <em>{{ g('headlineAccent') }}</em>
        </h1>
        <p>{{ g('intro') }}</p>
        <div class="gift-actions">
          <a class="gift-button" href="/catalog">{{ g('explore') }} <span>↗</span></a
          ><a class="gift-text-link" href="#how">{{ g('how') }} <span>↓</span></a>
        </div>
        <small>{{ g('heroNote') }}</small>
      </div>
      <div class="gift-scene" role="img" :aria-label="g('illustration')">
        <span class="scene-orbit" aria-hidden="true"></span
        ><span class="scene-spark" aria-hidden="true">✳</span>
        <div class="scene-sticker">{{ g('giftLabel') }} <span>♡</span></div>
        <div class="scene-letter">
          <span class="letter-top">MANAGE TEMPLATE <span>♡</span></span>
          <div class="letter-heart" aria-hidden="true">♥</div>
          <strong>{{ g('letter') }}</strong>
          <p>{{ g('letterBody') }}</p>
          <span class="letter-sign" aria-hidden="true">with love, always</span>
        </div>
        <div class="scene-envelope" aria-hidden="true"><span>m.</span></div>
        <span class="scene-caption">{{ g('illustration') }} ↗</span>
      </div>
    </header>
    <div class="gift-ribbon">
      <span aria-hidden="true">✳</span>{{ g('ribbon') }}<span aria-hidden="true">✳</span>
    </div>
    <section id="collection" class="gift-section">
      <div class="gift-section-heading">
        <div>
          <span class="gift-kicker">{{ g('collectionLabel') }}</span>
          <h2>{{ g('collectionTitle') }}</h2>
          <p>{{ g('collectionIntro') }}</p>
        </div>
        <a class="gift-text-link" href="/catalog">{{ g('all') }} ↗</a>
      </div>
      <p v-if="loading" class="gift-state" role="status">{{ g('loading') }}</p>
      <div v-else-if="error" class="gift-state" role="alert">
        <p>{{ t(error) }}</p>
        <button class="gift-button" @click="load">{{ t('Try again') }} ↻</button>
      </div>
      <div v-else-if="templates.length" class="gift-products">
        <a
          v-for="(item, index) in templates"
          :key="item.id"
          class="gift-product"
          :href="`/catalog?q=${encodeURIComponent(item.name)}`"
          ><div class="gift-product-art" :class="'gift-palette-' + (index % 3)">
            <span class="gift-category">{{ item.category?.name || g('gift') }}</span><span
              class="product-flower"
              aria-hidden="true"
              >{{ ['✳', '♡', '✦'][index % 3] }}</span
            ><strong>{{ item.name }}</strong
            ><small>{{ g('fallback') }}</small
            ><span class="product-arrow" aria-hidden="true">↗</span>
          </div>
          <div class="gift-product-info">
            <h3>{{ item.name }}</h3>
            <span>{{
              item.is_premium
                ? item.prices?.[0]
                  ? t(formatPrice(item.prices[0], locale === 'es' ? 'es-PE' : 'en-US'))
                  : t('Pricing unavailable')
                : t('Free')
            }}</span>
          </div>
          <p v-if="item.description" class="gift-description">{{ item.description }}</p>
          <span class="gift-discover">{{ g('details') }} ↗</span></a
        >
      </div>
      <p v-else class="gift-state">{{ t('No templates found.') }}</p>
    </section>
    <section id="how" class="gift-process gift-section">
      <div class="gift-process-intro">
        <span class="gift-kicker">{{ g('processLabel') }}</span>
        <h2>{{ g('processTitle') }}</h2>
        <span class="process-doodle" aria-hidden="true">♡ ↗</span>
      </div>
      <div>
        <article v-for="step in [1, 2, 3]" :key="step" class="gift-step">
          <span>0{{ step }}</span>
          <div>
            <h3>{{ g('step' + step) }}</h3>
            <p>{{ g('body' + step) }}</p>
          </div>
        </article>
        <p class="gift-availability">
          <i class="pi pi-info-circle" aria-hidden="true"></i>{{ g('availability') }}
        </p>
      </div>
    </section>
    <section v-if="plansAvailable" id="plans" class="gift-section gift-plans">
      <div>
        <span class="gift-kicker">{{ g('plansLabel') }}</span>
        <h2>{{ g('plansTitle') }}</h2>
        <p>{{ g('plansBody') }}</p>
      </div>
      <div class="gift-plan-list">
        <a class="gift-pricing-card" href="/pricing"
          ><span>{{ g('plansLabel') }}</span
          ><strong>{{ g('viewPlans') }}</strong
          ><small>{{ g('pricingNote') }}</small
          ><i aria-hidden="true">↗</i></a
        >
      </div>
    </section>
    <section class="gift-section gift-faq">
      <h2>{{ g('faqTitle') }}</h2>
      <div>
        <details v-for="n in [1, 2, 3]" :key="n">
          <summary>{{ g('q' + n) }}<span aria-hidden="true">+</span></summary>
          <p>{{ g('a' + n) }}</p>
        </details>
      </div>
    </section>
    <section class="gift-final">
      <span aria-hidden="true">✳</span>
      <h2>{{ g('final') }}</h2>
      <a class="gift-button" href="/catalog">{{ g('explore') }} ↗</a>
    </section>
    <footer class="gift-footer">
      <div>
        <a class="gift-brand" href="/">m. / Manage Template</a>
        <p>{{ g('footer') }}</p>
      </div>
      <nav :aria-label="t('Navigation')">
        <a href="/catalog">{{ t('Collection') }}</a><a v-if="plansAvailable" href="/pricing">{{
          t('Plans')
        }}</a
        ><a href="/login">{{ t('Sign in') }}</a>
      </nav>
      <small>© {{ new Date().getFullYear() }} Manage Template</small>
    </footer>
  </div>
</template>

<style src="./gift-landing.css"></style>
<style scoped>
.gift-pricing-card {
  position: relative;
  display: grid;
  gap: 14px;
  min-height: 150px;
  align-content: center;
  padding: 28px 60px 28px 25px;
  border: 1px solid var(--gift-line);
  border-radius: 12px;
  color: var(--gift-ink);
  background: var(--gift-soft);
}
.gift-pricing-card:hover {
  transform: translateY(-3px);
}
.gift-pricing-card:focus-visible {
  outline: 3px solid var(--gift-accent);
  outline-offset: 5px;
}
.gift-pricing-card > span {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.5px;
  color: var(--gift-muted);
}
.gift-pricing-card > strong {
  font: 26px Georgia;
}
.gift-pricing-card > small {
  font-size: 11px;
  line-height: 1.6;
  color: var(--gift-muted);
}
.gift-pricing-card > i {
  position: absolute;
  right: 24px;
  top: calc(50% - 10px);
  font-style: normal;
  font-size: 24px;
  color: var(--gift-accent);
}
</style>
