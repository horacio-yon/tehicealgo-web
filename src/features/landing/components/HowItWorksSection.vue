<script setup>
import { defineAsyncComponent, onMounted, onUnmounted, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'
import HowStepArtwork from './HowStepArtwork.vue'
import { animateHowItWorks } from './howItWorksMotion.js'

defineProps({ christmasActive: { type: Boolean, default: false } })

const ChristmasOrnaments = defineAsyncComponent(
  () => import('./seasonal/christmas/ChristmasOrnaments.vue'),
)
const { t } = useLocale()
const section = ref(null)
const steps = ['selection', 'acquisition', 'personalize', 'share']
let media
let disposed = false
onMounted(async () => {
  const root = section.value
  const modules = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).catch(
    () => null,
  )
  if (!root?.isConnected || disposed || !modules) return

  const { gsap } = modules[0]
  const { ScrollTrigger } = modules[1]
  gsap.registerPlugin(ScrollTrigger)
  media = gsap.matchMedia()
  media.add(
    '(prefers-reduced-motion: no-preference)',
    () => {
      animateHowItWorks(gsap, root)

      // The hero and collection above can finish loading after the first trigger measurement.
      const layout = root.closest('.gift-store')
      if (!layout) return
      let frame
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => ScrollTrigger.refresh())
      })
      observer.observe(layout)
      return () => {
        observer.disconnect()
        cancelAnimationFrame(frame)
      }
    },
    root,
  )
})

onUnmounted(() => {
  disposed = true
  media?.revert()
})
</script>

<template>
  <section
    ref="section"
    class="how-it-works"
    :class="{ 'how-it-works--christmas': christmasActive }"
  >
    <ChristmasOrnaments v-if="christmasActive" placement="process" :animated="false" />
    <div class="how-it-works__inner public-container">
      <header data-how-header class="how-it-works__heading">
        <span class="gift-kicker">{{ t('gifts.processLabel') }}</span>
        <h2>{{ t('gifts.processTitle') }}</h2>
        <p>{{ t('gifts.processIntro') }}</p>
      </header>
      <div class="how-it-works__journey">
        <span data-how-track class="how-it-works__track" aria-hidden="true"></span>
        <article v-for="(step, index) in steps" :key="step" data-how-card class="how-step">
          <div class="how-step__marker">
            <span data-how-number>{{ String(index + 1).padStart(2, '0') }}</span>
          </div>
          <div :data-how-scene="step" :class="['how-scene', 'how-scene--' + step]">
            <HowStepArtwork :step="step" />
          </div>
          <h3>{{ t('gifts.how.' + step + '.title') }}</h3>
          <p>{{ t('gifts.how.' + step + '.body') }}</p>
        </article>
      </div>
      <a data-how-cta class="gift-button how-it-works__cta" href="/catalog">
        {{ t('gifts.explore') }} <span aria-hidden="true">↗</span>
      </a>
    </div>
  </section>
</template>

<style src="../views/how-it-works.css"></style>
