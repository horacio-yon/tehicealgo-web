<script setup>
import { defineAsyncComponent, onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import PublicTemplateArtwork from '@/features/landing/components/PublicTemplateArtwork.vue'
import HowItWorksSection from '@/features/landing/components/HowItWorksSection.vue'
import HomePlansPromo from '@/features/landing/components/HomePlansPromo.vue'
import HomeFaq from '@/features/landing/components/HomeFaq.vue'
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
const collectionGrid = ref(null)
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
  collectionGrid,
  async (grid, _, onCleanup) => {
    if (!grid || !globalThis.IntersectionObserver) return
    let disposed = false
    let motion
    onCleanup(() => {
      disposed = true
      motion?.revert()
    })

    const { gsap } = await import('gsap').catch(() => ({}))
    if (disposed || !gsap || !grid.isConnected) return

    motion = gsap.matchMedia()
    motion.add('(prefers-reduced-motion: no-preference)', (context) => {
      let observing = true
      const observer = new IntersectionObserver(
        (entries) => {
          if (!observing) return
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .map(({ target }) => target)
          visible.forEach((card) => observer.unobserve(card))
          const cards = visible.filter((card) => !card.contains(document.activeElement))
          if (!cards.length) return
          context.add(() => {
            gsap.from(cards, {
              opacity: 0.35,
              y: 16,
              duration: 0.52,
              stagger: 0.085,
              ease: 'power2.out',
              clearProps: 'opacity,transform',
            })
          })
        },
        { threshold: 0.12 },
      )
      for (const card of grid.children) observer.observe(card)
      return () => {
        observing = false
        observer.disconnect()
      }
    })
  },
  { flush: 'post' },
)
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
    <section
      id="collection"
      class="gift-section gift-collection public-container"
      aria-labelledby="collection-title"
    >
      <ChristmasOrnaments v-if="christmasActive" placement="collection" />
      <div class="gift-section-heading">
        <div>
          <span class="gift-kicker">{{ g('collectionLabel') }}</span>
          <h2 id="collection-title">{{ g('collectionTitle') }}</h2>
          <p>{{ g('collectionIntro') }}</p>
        </div>
        <a class="gift-collection-all" href="/catalog">
          {{ g('all') }} <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
        </a>
      </div>
      <p v-if="loading" class="gift-state" role="status">{{ g('loading') }}</p>
      <div v-else-if="error" class="gift-state" role="alert">
        <p>{{ t(error) }}</p>
        <button class="gift-button" @click="load">{{ t('Try again') }} ↻</button>
      </div>
      <ul v-else-if="templates.length" ref="collectionGrid" class="gift-products" role="list">
        <li v-for="item in templates" :key="item.id">
          <RouterLink
            class="gift-product"
            :to="{ path: '/catalog', query: { template: item.slug } }"
            :aria-labelledby="`collection-detail-${item.id} collection-name-${item.id}`"
            :aria-describedby="`collection-description-${item.id} collection-price-${item.id}`"
          >
            <PublicTemplateArtwork :template="item" variant="home" />
            <div class="gift-product-info">
              <span v-if="item.category?.public_name" class="gift-product-category">
                {{ item.category.public_name }}
              </span>
              <h3 :id="`collection-name-${item.id}`">{{ item.name }}</h3>
              <p :id="`collection-description-${item.id}`" class="gift-description">
                {{ giftCardDescription(item) }}
              </p>
              <div class="gift-product-footer">
                <span :id="`collection-price-${item.id}`" class="gift-product-price">{{
                  item.is_premium
                    ? item.prices?.[0]
                      ? t(formatPrice(item.prices[0], locale === 'es' ? 'es-PE' : 'en-US'))
                      : t('Pricing unavailable')
                    : t('Free')
                }}</span>
                <span :id="`collection-detail-${item.id}`" class="gift-discover">
                  {{ g('details') }}
                  <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
                </span>
              </div>
            </div>
          </RouterLink>
        </li>
      </ul>
      <p v-else class="gift-state">{{ t('No templates found.') }}</p>
    </section>
    <section id="how" ref="howSection" class="how-anchor" tabindex="-1">
      <HowItWorksSection :christmas-active="christmasActive" />
    </section>
    <section
      v-if="plansAvailable"
      id="plans"
      class="home-plans-anchor public-container"
      aria-labelledby="home-plans-title"
    >
      <HomePlansPromo :christmas-active="christmasActive" />
    </section>
    <HomeFaq :christmas-active="christmasActive" />
    <section class="gift-final">
      <ChristmasOrnaments v-if="christmasActive" placement="final" />
      <span aria-hidden="true">✳</span>
      <h2>{{ g('final') }}</h2>
      <a class="gift-button" href="/catalog">{{ g('explore') }} ↗</a>
    </section>
  </div>
</template>

<style src="./gift-landing.css"></style>
<style src="./gift-collection.css"></style>
