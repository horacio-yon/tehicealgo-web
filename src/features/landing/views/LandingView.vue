<script setup>
import { defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import PublicTemplateArtwork from '@/features/landing/components/PublicTemplateArtwork.vue'
const ChristmasHero = defineAsyncComponent(
  () => import('@/features/landing/components/seasonal/christmas/ChristmasHero.vue'),
)
const ChristmasOrnaments = defineAsyncComponent(
  () => import('@/features/landing/components/seasonal/christmas/ChristmasOrnaments.vue'),
)
defineProps({
  plansAvailable: { type: Boolean, required: true },
  christmasActive: { type: Boolean, default: false },
})
const { t, locale } = useLocale()
const route = useRoute()
const templates = ref([])
const howSection = ref(null)
const loading = ref(true)
const error = ref('')
const g = (key) => t('gifts.' + key)
let positionedHow = false
function giftCardDescription(template) {
  const description = template?.description?.trim()
  const identity = [template?.name, template?.slug]
    .filter(Boolean)
    .map((value) => value.trim().toLocaleLowerCase())
  return description && !identity.includes(description.toLocaleLowerCase())
    ? description
    : g('productDescription')
}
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
onMounted(load)
watch(
  [howSection, () => route.hash, loading],
  ([section, hash, collectionLoading], _, onCleanup) => {
    if (hash !== '#how') {
      positionedHow = false
      return
    }
    if (!section || collectionLoading || positionedHow) return
    // The collection above this section changes height once its initial results arrive.
    const frame = requestAnimationFrame(() => {
      if (route.hash !== '#how' || !section.isConnected) return
      section.focus({ preventScroll: true })
      section.scrollIntoView()
      positionedHow = true
    })
    onCleanup(() => cancelAnimationFrame(frame))
  },
  { flush: 'post' },
)
</script>

<template>
  <div class="gift-store" :class="{ 'gift-store--christmas': christmasActive }">
    <header v-if="!christmasActive" class="gift-hero public-container">
      <div class="gift-hero-copy">
        <span class="gift-kicker"><i></i>{{ g('eyebrow') }}</span>
        <h1 class="public-title">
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
          <span class="letter-top">{{ t('brand.name') }} <span>♡</span></span>
          <div class="letter-heart" aria-hidden="true">♥</div>
          <strong>{{ g('letter') }}</strong>
          <p>{{ g('letterBody') }}</p>
          <span class="letter-sign" aria-hidden="true">with love, always</span>
        </div>
        <div class="scene-envelope" aria-hidden="true"></div>
        <span class="scene-caption">{{ g('illustration') }} ↗</span>
      </div>
    </header>
    <ChristmasHero v-else />
    <div class="gift-ribbon">
      <span aria-hidden="true">✳</span>{{ g('ribbon') }}<span aria-hidden="true">✳</span>
    </div>
    <section id="collection" class="gift-section public-container">
      <ChristmasOrnaments v-if="christmasActive" placement="collection" />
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
        <RouterLink
          v-for="item in templates"
          :key="item.id"
          class="gift-product"
          :to="{ path: '/catalog', query: { template: item.slug } }"
          :aria-label="`${g('details')}: ${item.name}`"
          ><PublicTemplateArtwork :template="item" variant="home" />
          <div class="gift-product-info">
            <div>
              <span v-if="item.category?.public_name" class="gift-product-category">{{
                item.category.public_name
              }}</span>
              <h3>{{ item.name }}</h3>
            </div>
            <span>{{
              item.is_premium
                ? item.prices?.[0]
                  ? t(formatPrice(item.prices[0], locale === 'es' ? 'es-PE' : 'en-US'))
                  : t('Pricing unavailable')
                : t('Free')
            }}</span>
          </div>
          <p class="gift-description">{{ giftCardDescription(item) }}</p>
          <span class="gift-discover"
            >{{ g('details') }} <span aria-hidden="true">↗</span></span
          ></RouterLink
        >
      </div>
      <p v-else class="gift-state">{{ t('No templates found.') }}</p>
    </section>
    <section
      id="how"
      ref="howSection"
      class="gift-process gift-section public-container"
      tabindex="-1"
    >
      <div class="gift-process-intro">
        <span class="gift-kicker">{{ g('processLabel') }}</span>
        <h2>{{ g('processTitle') }}</h2>
        <div v-if="christmasActive" class="gift-process-ornaments">
          <ChristmasOrnaments placement="process" />
        </div>
        <span v-else class="process-doodle" aria-hidden="true">♡ ↗</span>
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
    <section v-if="plansAvailable" id="plans" class="gift-section gift-plans public-container">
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
    <section class="gift-section gift-faq public-container">
      <h2>{{ g('faqTitle') }}</h2>
      <div>
        <details v-for="n in [1, 2, 3]" :key="n">
          <summary>{{ g('q' + n) }}<span aria-hidden="true">+</span></summary>
          <p>{{ g('a' + n) }}</p>
        </details>
      </div>
    </section>
    <section class="gift-final">
      <ChristmasOrnaments v-if="christmasActive" placement="final" />
      <span aria-hidden="true">✳</span>
      <h2>{{ g('final') }}</h2>
      <a class="gift-button" href="/catalog">{{ g('explore') }} ↗</a>
    </section>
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
  border: 1px solid var(--public-border);
  border-radius: 12px;
  color: var(--public-text);
  background: var(--public-soft);
}
.gift-pricing-card:hover {
  transform: translateY(-3px);
}
.gift-pricing-card:focus-visible {
  outline: 3px solid var(--public-accent);
  outline-offset: 5px;
}
.gift-pricing-card > span {
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 1.5px;
  color: var(--public-muted);
}
.gift-pricing-card > strong {
  font: 26px var(--public-display-font);
}
.gift-pricing-card > small {
  font-size: 11px;
  line-height: 1.6;
  color: var(--public-muted);
}
.gift-pricing-card > i {
  position: absolute;
  right: 24px;
  top: calc(50% - 10px);
  font-style: normal;
  font-size: 24px;
  color: var(--public-accent);
}
</style>
