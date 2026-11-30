<script setup>
import { onMounted, onUnmounted, ref, useId, watch } from 'vue'
import { useLocale } from '@/core/i18n.js'

const props = defineProps({ christmasActive: Boolean, visible: Boolean })
const { t } = useLocale()
const root = ref(null)
const art = ref(null)
const id = useId()
const paint = (key) => `url(#${id}-${key})`
let media
let disposed = false
let pointer
let setVisible

onMounted(async () => {
  const library = await import('gsap').catch(() => null)
  if (disposed || !library) return
  const { gsap } = library
  media = gsap.matchMedia()
  media.add(
    {
      motion: '(prefers-reduced-motion: no-preference)',
      pointer: '(hover: hover) and (pointer: fine) and (min-width: 761px)',
    },
    ({ conditions }) => {
      if (!conditions.motion) return
      const objects = [...art.value.querySelectorAll('[data-catalog-object]')]
      const intro = gsap
        .timeline({ paused: true })
        .from('[data-catalog-copy]', { y: 10, opacity: 0.65, duration: 0.64, ease: 'power2.out' })
        .from(
          objects,
          { y: 15, opacity: 0.3, stagger: 0.09, duration: 0.72, ease: 'power2.out' },
          0,
        )
      const drift = objects.map((object, i) =>
        gsap.to(object, {
          y: i % 2 ? -4 : 5,
          duration: 4.4 + i * 0.65,
          repeat: -1,
          yoyo: true,
          ease: 'sine.inOut',
          paused: true,
        }),
      )
      drift.push(
        gsap.to('[data-catalog-spark]', {
          opacity: 0.45,
          repeat: -1,
          yoyo: true,
          duration: 2.6,
          ease: 'sine.inOut',
          paused: true,
        }),
      )
      let inView = false
      function sync() {
        const playing = inView && props.visible && !document.hidden
        if (playing && intro.progress() < 1) intro.play()
        else if (!playing) intro.pause()
        drift.forEach((tween) =>
          tween.paused(!playing || !conditions.pointer || intro.progress() < 1),
        )
        if (!playing) pointer?.()
      }
      setVisible = sync
      intro.eventCallback('onComplete', sync)
      const observer = new IntersectionObserver(([entry]) => {
        inView = entry.isIntersecting
        sync()
      })
      observer.observe(root.value)
      document.addEventListener('visibilitychange', sync)
      if (conditions.pointer) {
        const moveX = gsap.quickTo(art.value, 'x', { duration: 0.75, ease: 'power2.out' })
        const moveY = gsap.quickTo(art.value, 'y', { duration: 0.75, ease: 'power2.out' })
        pointer = (event) => {
          if (!event) {
            moveX(0)
            moveY(0)
            return
          }
          const bounds = root.value.getBoundingClientRect()
          moveX(((event.clientX - bounds.left) / bounds.width - 0.5) * 17)
          moveY(((event.clientY - bounds.top) / bounds.height - 0.5) * 11)
        }
      }
      return () => {
        observer.disconnect()
        document.removeEventListener('visibilitychange', sync)
        pointer = undefined
        setVisible = undefined
      }
    },
    root.value,
  )
})
watch(
  () => props.visible,
  () => setVisible?.(),
)
onUnmounted(() => {
  disposed = true
  media?.revert()
})
</script>

<template>
  <header
    ref="root"
    class="catalog-heading catalog-editorial"
    @pointermove="pointer?.($event)"
    @pointerleave="pointer?.()"
  >
    <div class="catalog-editorial-copy" data-catalog-copy>
      <span class="public-eyebrow">{{ t('catalog.collectionLabel') }}</span>
      <h1 id="catalog-title" class="public-title">
        {{ t('catalog.headline') }} <em>{{ t('catalog.headlineAccent') }}</em>
      </h1>
      <p>{{ t('catalog.description') }}</p>
      <a class="catalog-editorial-cta" href="#catalog-discover"
        >{{ t('catalog.exploreGifts') }} <i class="pi pi-arrow-down" aria-hidden="true"></i
      ></a>
    </div>
    <div ref="art" class="catalog-editorial-art" aria-hidden="true">
      <svg viewBox="45 21 450 270" focusable="false">
        <defs>
          <linearGradient :id="`${id}-paper`" x2=".85" y2="1">
            <stop stop-color="#fff4e0" />
            <stop offset="1" stop-color="#d9abc8" />
          </linearGradient>
          <linearGradient :id="`${id}-velvet`" x2=".92" y2="1">
            <stop stop-color="#a171a9" />
            <stop offset=".55" stop-color="#66416e" />
            <stop offset="1" stop-color="#382340" />
          </linearGradient>
          <linearGradient :id="`${id}-petal`" x2=".75" y2="1">
            <stop stop-color="#f1c0bc" />
            <stop offset="1" stop-color="#b16e92" />
          </linearGradient>
          <linearGradient :id="`${id}-gold`" x2=".8" y2="1">
            <stop stop-color="#fff1be" />
            <stop offset=".5" stop-color="#d6a66c" />
            <stop offset="1" stop-color="#96613c" />
          </linearGradient>
          <pattern :id="`${id}-grain`" patternUnits="userSpaceOnUse" width="6" height="6">
            <path d="M1 2h1m2 3h1" stroke="#fff3df" stroke-width=".45" opacity=".35" />
          </pattern>
          <radialGradient :id="`${id}-shadow`">
            <stop stop-color="#321b38" stop-opacity=".48" />
            <stop offset="1" stop-color="#321b38" stop-opacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="285" cy="268" rx="198" ry="39" :fill="paint('shadow')" />
        <path
          d="M67 222C46 164 137 81 270 53c129-28 223-5 224 42 3 59-101 135-231 161-96 19-172 11-198-17"
          fill="none"
          stroke="#ba926a"
          opacity=".48"
          stroke-dasharray="2 6"
        />
        <path
          d="M111 229C56 164 162 65 293 52S499 82 477 133"
          fill="none"
          stroke="#b486aa"
          opacity=".43"
        />
        <g data-catalog-object>
          <g transform="translate(326 43) rotate(13)">
            <rect x="4" y="6" width="130" height="173" rx="11" fill="#4c294d" opacity=".78" />
            <rect width="130" height="172" rx="11" :fill="paint('petal')" stroke="#f4cad6" />
            <rect width="130" height="172" rx="11" :fill="paint('grain')" />
            <rect
              x="10"
              y="10"
              width="110"
              height="152"
              rx="7"
              fill="none"
              stroke="#ffe5d2"
              opacity=".7"
            />
            <rect x="22" y="27" width="86" height="83" rx="4" fill="#775080" />
            <circle cx="83" cy="52" r="12" :fill="paint('gold')" />
            <path d="M22 100 53 65l18 23 14-11 23 25v8H22z" fill="#c295c6" />
            <path d="M29 128h64m-64 12h44" stroke="#794469" stroke-width="2" opacity=".65" />
          </g>
        </g>
        <g data-catalog-object>
          <g transform="translate(130 53) rotate(-13 91 84)">
            <rect x="4" y="6" width="180" height="169" rx="9" fill="#845f82" />
            <rect width="180" height="169" rx="9" :fill="paint('paper')" stroke="#fff0d8" />
            <rect width="180" height="169" rx="9" :fill="paint('grain')" />
            <rect
              x="10"
              y="10"
              width="160"
              height="149"
              rx="5"
              fill="none"
              stroke="#c2958c"
              opacity=".75"
            />
            <path
              d="M90 90c-12-8-32-22-25-35 6-10 18-8 25 2 7-10 19-12 25-2 7 13-13 27-25 35z"
              fill="#9a506f"
            />
            <path
              d="M54 112c14-5 17 4 33 0s23-4 38 0m-62 13c18-4 31 4 52-1"
              stroke="#926481"
              stroke-width="1.8"
              fill="none"
              stroke-linecap="round"
              opacity=".75"
            />
          </g>
        </g>
        <g data-catalog-object>
          <g transform="translate(128 159) rotate(-6 113 53)">
            <rect x="2" y="5" width="228" height="106" rx="9" fill="#322038" />
            <rect width="228" height="106" rx="9" :fill="paint('velvet')" stroke="#b185ae" />
            <path
              d="M1 97 92 37l43 1 92 60Q226 106 219 106H9Q2 106 1 97Z"
              fill="#ad79a8"
              opacity=".37"
            />
            <path
              d="M4 3 103 64q11 7 22 0L224 3"
              fill="#9b679a"
              stroke="#c497b9"
              stroke-width="1.2"
            />
            <path d="M8 101 82 53m66 0 72 48" stroke="#c497b9" opacity=".48" fill="none" />
            <rect width="228" height="106" rx="9" :fill="paint('grain')" />
            <circle cx="114" cy="65" r="19" fill="#422744" opacity=".47" />
            <circle cx="114" cy="62" r="17" :fill="paint('gold')" stroke="#e9c68b" />
            <path d="M114 70c-6-4-12-9-9-13 3-4 7-2 9 1 2-3 6-5 9-1 3 4-3 9-9 13z" fill="#9b6547" />
          </g>
        </g>
        <g :fill="paint('gold')" data-catalog-spark>
          <path
            d="M102 92q3 11 14 14-11 2-14 13-2-11-13-13 11-3 13-14Zm347 107q2 8 10 10-8 1-10 10-2-9-10-10 8-2 10-10ZM296 31q2 6 8 8-6 2-8 8-2-6-8-8 6-2 8-8Z"
          />
          <circle cx="119" cy="151" r="2.5" />
          <circle cx="409" cy="255" r="2" />
          <circle cx="87" cy="194" r="1.8" />
          <circle cx="476" cy="153" r="2" />
        </g>
        <g v-if="christmasActive" :fill="paint('gold')" stroke="#ffe0a3" stroke-width=".8">
          <path d="m458 54 4 12 13 1-10 8 3 13-10-8-11 8 3-13-10-8 14-1z" />
          <path d="M83 124v-9m-5 4h10m-9-4 8 8m-8 0 8-8" fill="none" />
          <circle cx="433" cy="34" r="2.5" />
          <circle cx="469" cy="109" r="2" />
        </g>
      </svg>
    </div>
  </header>
</template>
