<script setup>
import { defineAsyncComponent, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { catalogService } from '@/shared/services/catalog.js'
import HomeCollectionCoverflow from '@/features/landing/components/HomeCollectionCoverflow.vue'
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
const { t } = useLocale()
const route = useRoute()
const templates = ref([])
const howSection = ref(null)
const loading = ref(true)
const error = ref('')
const g = (key) => t('gifts.' + key)
let positionedHow = false
let requestSequence = 0
let disposed = false
async function load() {
  const request = ++requestSequence
  const filters = { per_page: 6 }
  const cached = catalogService.peekList(filters)
  if (cached) {
    templates.value = cached.data
    loading.value = false
  } else {
    loading.value = true
  }
  error.value = ''
  let revalidated = false
  try {
    const result = await catalogService.list(filters, {
      onRevalidated: (fresh) => {
        if (disposed || request !== requestSequence) return
        revalidated = true
        templates.value = fresh.data
      },
    })
    if (!disposed && request === requestSequence && !revalidated) templates.value = result.data
  } catch (failure) {
    if (!disposed && request === requestSequence && !cached) error.value = failure.message
  } finally {
    if (!disposed && request === requestSequence) loading.value = false
  }
}
onMounted(load)
onUnmounted(() => {
  disposed = true
  requestSequence++
})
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
      <HomeCollectionCoverflow v-else-if="templates.length" :templates="templates" />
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
