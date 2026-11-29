<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'
import ChristmasHeroArtwork from './ChristmasHeroArtwork.vue'
import ChristmasOrnaments from './ChristmasOrnaments.vue'

const { t } = useLocale()
const hero = ref(null)
let media
let disposed = false

onMounted(async () => {
  const root = hero.value
  if (!root) return

  const module = await import('gsap').catch(() => null)
  if (disposed || !root.isConnected || !module?.gsap) return

  const { gsap } = module
  media = gsap.matchMedia()
  media.add(
    {
      motion: '(prefers-reduced-motion: no-preference)',
      finePointer: '(pointer: fine)',
    },
    ({ conditions }) => {
      if (!conditions.motion) return

      const entrance = gsap.timeline({ defaults: { ease: 'power3.out' } })
      entrance
        .fromTo(
          '[data-hero-letter]',
          { y: 28, scale: 0.97, rotation: -7 },
          { y: 0, scale: 1, rotation: -4, duration: 1.05 },
        )
        .fromTo('[data-hero-envelope]', { y: 28 }, { y: 0, duration: 0.8 }, '-=0.62')
        .fromTo(
          '[data-hero-note]',
          { x: 16, y: 14, rotation: 8 },
          { x: 0, y: 0, rotation: 4, duration: 0.85 },
          '-=0.5',
        )
        .fromTo(
          '.christmas-snowflake',
          { scale: 0.74 },
          {
            scale: 1,
            duration: 1.05,
            stagger: { each: 0.08, from: 'random' },
          },
          '-=0.75',
        )

      gsap.to('[data-hero-letter]', {
        y: -5,
        rotation: -4.4,
        duration: 6.4,
        delay: 1.15,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })
      gsap.to('[data-hero-envelope]', {
        y: 3,
        duration: 6.8,
        delay: 1.15,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })
      gsap.to('[data-hero-note]', {
        y: -7,
        rotation: 3.1,
        duration: 5.2,
        delay: 1.15,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })
      gsap.to('.christmas-artwork__aura', {
        scale: 1.035,
        opacity: 0.9,
        duration: 8,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })
      gsap.to('.christmas-snowflake svg', {
        rotation: (index) => (index % 2 === 0 ? 75 : -75),
        duration: (index) => 68 + index * 9,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
      })
      gsap.to('.christmas-snowflake', {
        x: (index) => (index % 2 === 0 ? '+=3' : '-=3'),
        y: (index) => `-=${4 + index}`,
        duration: (index) => 7 + index * 0.6,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
        stagger: 0.35,
      })
      gsap.to('.christmas-crystal__glint', {
        autoAlpha: 0.32,
        scale: 0.72,
        duration: (index) => 2.9 + (index % 4) * 0.55,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
        stagger: { each: 0.32, from: 'random' },
        transformOrigin: '50% 50%',
      })
      gsap.to('.christmas-mote', {
        y: (index) => -10 - (index % 5) * 3,
        x: (index) => (index % 2 === 0 ? 3 : -3),
        autoAlpha: (index) => 0.13 + (index % 4) * 0.05,
        duration: (index) => 4.8 + (index % 6) * 0.9,
        repeat: -1,
        yoyo: true,
        ease: 'sine.inOut',
        stagger: { each: 0.08, from: 'random' },
      })

      const removers = []
      if (conditions.finePointer) {
        const layers = [...root.querySelectorAll('[data-parallax-layer]')].map((element) => {
          const depth = element.dataset.parallaxLayer
          const strength = depth === 'near' ? -10 : depth === 'mid' ? -5 : 3
          return {
            moveX: gsap.quickTo(element, 'x', { duration: 1.1, ease: 'power3.out' }),
            moveY: gsap.quickTo(element, 'y', { duration: 1.1, ease: 'power3.out' }),
            strength,
          }
        })

        const onPointerMove = (event) => {
          const bounds = root.getBoundingClientRect()
          const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2
          const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2
          layers.forEach(({ moveX, moveY, strength }) => {
            moveX(x * strength)
            moveY(y * strength * 0.65)
          })
        }
        const onPointerLeave = () =>
          layers.forEach(({ moveX, moveY }) => {
            moveX(0)
            moveY(0)
          })

        root.addEventListener('pointermove', onPointerMove, { passive: true })
        root.addEventListener('pointerleave', onPointerLeave)
        removers.push(() => {
          root.removeEventListener('pointermove', onPointerMove)
          root.removeEventListener('pointerleave', onPointerLeave)
        })
      }

      return () => removers.forEach((remove) => remove())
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
  <section ref="hero" class="christmas-hero" aria-labelledby="christmas-hero-title">
    <ChristmasOrnaments />
    <div class="christmas-hero__inner public-container">
      <div class="christmas-hero__copy">
        <span class="gift-kicker christmas-hero__kicker">
          <i aria-hidden="true"></i>{{ t('seasonal.christmas.heroEyebrow') }}
        </span>
        <h1 id="christmas-hero-title" class="public-title christmas-hero__title">
          {{ t('seasonal.christmas.heroTitle') }}
          <em>{{ t('seasonal.christmas.heroAccent') }}</em>
        </h1>
        <p>{{ t('seasonal.christmas.heroIntro') }}</p>
        <div class="gift-actions christmas-hero__actions">
          <a class="gift-button christmas-hero__primary" href="/catalog">
            {{ t('gifts.explore') }} <span aria-hidden="true">↗</span>
          </a>
          <a class="gift-text-link christmas-hero__secondary" href="#how">
            {{ t('gifts.how') }} <span aria-hidden="true">↓</span>
          </a>
        </div>
        <small>{{ t('seasonal.christmas.heroNote') }}</small>
      </div>
      <ChristmasHeroArtwork />
    </div>
  </section>
</template>
