<script setup>
import { onMounted, onUnmounted, ref, useId } from 'vue'
import { useLocale } from '@/core/i18n.js'

defineProps({ christmasActive: { type: Boolean, default: false } })

const { t } = useLocale()
const artwork = ref(null)
const id = useId()
const fragment = (name) => `#${id}-${name}`
const paint = (name) => `url(${fragment(name)})`
let disposed = false
let media

onMounted(async () => {
  const scene = artwork.value
  const modules = await Promise.all([import('gsap'), import('gsap/ScrollTrigger')]).catch(
    () => null,
  )
  if (disposed || !scene?.isConnected || !modules) return

  const { gsap } = modules[0]
  const { ScrollTrigger } = modules[1]
  gsap.registerPlugin(ScrollTrigger)
  media = gsap.matchMedia()
  media.add(
    '(prefers-reduced-motion: no-preference)',
    () => {
      const timeline = gsap.timeline({
        defaults: { ease: 'power3.out' },
        scrollTrigger: { trigger: scene, start: 'top 83%', once: true },
      })
      timeline
        .from('[data-faq-question]', { x: -12, y: 22, opacity: 0, duration: 0.64 }, 0)
        .from('[data-faq-dot]', { y: 4, opacity: 0, stagger: 0.12, duration: 0.28 }, 0.39)
        .from('[data-faq-reply]', { x: 15, y: 26, opacity: 0, duration: 0.7 }, 0.77)
        .from(
          '[data-faq-seal]',
          { y: 10, scale: 0.7, transformOrigin: 'center', opacity: 0, duration: 0.42 },
          1.2,
        )
        .from('[data-faq-heart]', { x: -8, y: 11, opacity: 0, duration: 0.45 }, 1.29)
        .from('[data-faq-spark]', { opacity: 0, stagger: 0.06, duration: 0.35 }, 1.43)

      // The collection and plans above the FAQ can change height after loading.
      let frame
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => timeline.scrollTrigger?.refresh())
      })
      const landing = scene.closest('.gift-store')
      if (landing) observer.observe(landing)
      return () => {
        observer.disconnect()
        cancelAnimationFrame(frame)
      }
    },
    scene,
  )
})

onUnmounted(() => {
  disposed = true
  media?.revert()
})
</script>

<template>
  <svg
    ref="artwork"
    class="home-faq-art"
    viewBox="0 0 480 340"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <path
        :id="id + '-question'"
        d="M18 0H242Q258 0 258 16V113Q258 129 242 129H82L49 153V129H18Q0 129 0 111V18Q0 0 18 0Z"
      />
      <path
        :id="id + '-reply'"
        d="M17 0H241Q258 0 258 17V112Q258 128 241 128H225V151L191 128H17Q0 128 0 111V17Q0 0 17 0Z"
      />
      <linearGradient
        :id="id + '-lilac'"
        x1="10"
        y1="0"
        x2="234"
        y2="162"
        gradientUnits="userSpaceOnUse"
      >
        <stop stop-color="#b899ce" />
        <stop offset=".48" stop-color="#8f68a8" />
        <stop offset="1" stop-color="#513759" />
      </linearGradient>
      <linearGradient
        :id="id + '-cream'"
        x1="4"
        y1="4"
        x2="214"
        y2="162"
        gradientUnits="userSpaceOnUse"
      >
        <stop stop-color="#fff7e6" />
        <stop offset=".55" stop-color="#f0dfd0" />
        <stop offset="1" stop-color="#d6bba8" />
      </linearGradient>
      <linearGradient :id="id + '-foil'" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#fff1c5" />
        <stop offset=".54" stop-color="#e9cc88" />
        <stop offset="1" stop-color="#a57045" />
      </linearGradient>
      <linearGradient :id="id + '-olive'" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#f0f1d2" />
        <stop offset="1" stop-color="#c7cf9b" />
      </linearGradient>
      <radialGradient :id="id + '-aura'">
        <stop stop-color="var(--public-accent)" stop-opacity=".18" />
        <stop offset="1" stop-color="var(--public-accent)" stop-opacity="0" />
      </radialGradient>
      <radialGradient :id="id + '-shadow'">
        <stop stop-color="#261329" stop-opacity=".4" />
        <stop offset="1" stop-color="#261329" stop-opacity="0" />
      </radialGradient>
      <pattern :id="id + '-paper'" width="3" height="3" patternUnits="userSpaceOnUse">
        <path d="M0 3 3 0" stroke="#fff" stroke-opacity=".13" stroke-width=".55" />
      </pattern>
      <filter
        :id="id + '-lift'"
        x="-25%"
        y="-30%"
        width="160%"
        height="170%"
        color-interpolation-filters="sRGB"
      >
        <feDropShadow dx="3" dy="11" stdDeviation="10" flood-color="#211027" flood-opacity=".27" />
      </filter>
      <path :id="id + '-spark'" d="M0-10Q2-2 10 0 2 2 0 10-2 2-10 0-2-2 0-10Z" />
    </defs>

    <ellipse cx="234" cy="165" rx="221" ry="149" :fill="paint('aura')" />
    <ellipse cx="258" cy="305" rx="167" ry="22" :fill="paint('shadow')" opacity=".56" />
    <g class="home-faq-art__orbit" stroke="currentColor">
      <ellipse cx="236" cy="172" rx="189" ry="99" transform="rotate(-23 236 172)" opacity=".28" />
      <path
        d="M64 198C39 169 61 128 97 105M367 230c31-20 52-49 45-77"
        stroke-dasharray="1 5"
        stroke-linecap="round"
        opacity=".45"
      />
      <circle cx="73" cy="213" r="2.8" fill="currentColor" stroke="none" opacity=".6" />
      <circle cx="411" cy="137" r="2" fill="currentColor" stroke="none" opacity=".45" />
    </g>

    <g data-faq-question>
      <g transform="translate(55 61) rotate(-10 129 65)">
        <use :href="fragment('question')" y="6" fill="#53385d" :filter="paint('lift')" />
        <use
          :href="fragment('question')"
          :fill="paint('lilac')"
          stroke="#d7bee4"
          stroke-opacity=".6"
        />
        <use :href="fragment('question')" :fill="paint('paper')" />
        <path
          d="M18 8H241Q250 8 250 17V112Q250 121 241 121H79L57 137V121H18Q8 121 8 111V18Q8 8 18 8Z"
          stroke="#f5ddfb"
          stroke-opacity=".43"
        />
        <path d="M19 9H151M9 18v58" stroke="#fff2ff" stroke-opacity=".43" stroke-linecap="round" />
        <path d="M188 107q21-14 49-12m-33 17q13-8 33-8" stroke="#f0dbfc" stroke-opacity=".32" />
        <text x="25" y="35" class="home-faq-art__imprint" fill="#fff0ff">
          {{ t('brand.name') }}
        </text>
        <text x="24" y="78" class="home-faq-art__inscription" fill="#fff6ff">
          {{ t('gifts.faq.art.question') }}
        </text>
        <circle
          v-for="x in [29, 43, 57]"
          :key="x"
          :cx="x"
          cy="102"
          r="3.1"
          fill="#f3dafa"
          data-faq-dot
        />
      </g>
    </g>

    <g data-faq-reply>
      <g transform="translate(164 150) rotate(9 129 64)">
        <use :href="fragment('reply')" y="6" fill="#aa8b7c" :filter="paint('lift')" />
        <use :href="fragment('reply')" :fill="paint('cream')" stroke="#ead0b4" />
        <use :href="fragment('reply')" :fill="paint('paper')" />
        <path
          d="M17 8H241Q250 8 250 17V112Q250 120 241 120H217V135L194 120H17Q8 120 8 111V17Q8 8 17 8Z"
          stroke="#9e7358"
          stroke-opacity=".44"
        />
        <path d="M20 9H172M9 19v58" stroke="#fffdf4" stroke-opacity=".95" stroke-linecap="round" />
        <path d="M220 24l10 5-10 5-10-5z" stroke="#a87656" stroke-opacity=".62" />
        <text x="25" y="35" class="home-faq-art__imprint" fill="#785745">
          {{ t('brand.name') }}
        </text>
        <text x="24" y="77" class="home-faq-art__inscription" fill="#603d52">
          {{ t('gifts.faq.art.answer') }}
        </text>
        <path
          d="M25 94h103m-103 10h77"
          stroke="#977093"
          stroke-opacity=".49"
          stroke-width="2"
          stroke-linecap="round"
        />
      </g>
    </g>

    <g data-faq-seal>
      <g transform="translate(387 274)">
        <circle cy="3" r="23" fill="#9d724d" :filter="paint('lift')" />
        <circle r="23" :fill="paint('foil')" stroke="#f7e3ac" stroke-opacity=".8" />
        <circle r="18" stroke="#80572d" stroke-opacity=".31" />
        <path
          d="m-8 0 5 5 11-11"
          stroke="#644625"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
    </g>

    <g data-faq-heart>
      <g transform="translate(121 269) rotate(-13)">
        <rect
          x="-38"
          y="-23"
          width="78"
          height="49"
          rx="23"
          fill="#858e63"
          :filter="paint('lift')"
        />
        <rect
          x="-38"
          y="-27"
          width="78"
          height="49"
          rx="23"
          :fill="paint('olive')"
          stroke="#e7eac6"
        />
        <rect
          x="-32"
          y="-21"
          width="66"
          height="37"
          rx="18"
          stroke="#758057"
          stroke-opacity=".31"
        />
        <path d="M1 9C-4 5-15-2-12-8-9-15-2-11 1-7 4-11 11-15 14-8 17-2 6 5 1 9Z" fill="#586644" />
      </g>
    </g>

    <g class="home-faq-art__spark" fill="currentColor">
      <use :href="fragment('spark')" transform="translate(357 57) scale(1.15)" data-faq-spark />
      <use
        :href="fragment('spark')"
        transform="translate(144 32) scale(.52)"
        data-faq-spark
        opacity=".7"
      />
      <use
        :href="fragment('spark')"
        transform="translate(43 237) scale(.63)"
        data-faq-spark
        opacity=".85"
      />
      <use :href="fragment('spark')" transform="translate(425 291) scale(.76)" data-faq-spark />
      <use
        :href="fragment('spark')"
        transform="translate(224 313) scale(.5)"
        data-faq-spark
        opacity=".68"
      />
      <path
        v-if="christmasActive"
        data-faq-spark
        d="M416 85v18m-8-13 16 8m-16 0 16-8m-11-2 3 3 3-3m-6 12 3-3 3 3"
        stroke="currentColor"
        stroke-width="1.1"
        stroke-linecap="round"
        opacity=".74"
      />
    </g>
  </svg>
</template>
