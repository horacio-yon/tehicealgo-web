<script setup>
import { onMounted, onUnmounted, ref, useId } from 'vue'
import { useLocale } from '@/core/i18n.js'

defineProps({ christmasActive: { type: Boolean, default: false } })

const { t } = useLocale()
const id = useId()
const artwork = ref(null)
const paint = (name) => `url(#${id}-${name})`
const cards = [
  {
    key: 'space',
    x: 215,
    y: 117,
    angle: -14,
    colors: ['#82618f', '#4d335f', '#291c3a'],
    edge: '#362346',
    ink: '#f9eafa',
    foil: '#e4c4ef',
    mark: 'M0-19Q4-4 18 0 4 4 0 19-4 4-18 0-4-4 0-19Z',
  },
  {
    key: 'details',
    x: 358,
    y: 221,
    angle: 13,
    colors: ['#fff0c6', '#e4c28a', '#a1764e'],
    edge: '#956a46',
    ink: '#402b25',
    foil: '#6e492e',
    mark: 'M0-16 17-2 0 14-17-2Z M-8-2 0-9 8-2 0 6Z',
  },
  {
    key: 'emotions',
    x: 231,
    y: 337,
    angle: -8,
    colors: ['#d1b5e5', '#8f6aab', '#5b3d71'],
    edge: '#493358',
    ink: '#fff7ff',
    foil: '#f1d8fb',
    mark: 'M0 14C-12 7-22-3-17-10-13-17-4-15 0-9 4-15 13-17 17-10 22-3 12 7 0 14Z',
  },
]

function fromStack({ x, y, angle }) {
  return {
    x: 278 - x,
    y: 222 - y,
    rotation: -angle + (angle < 0 ? -3 : 3),
  }
}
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
      const shapes = scene.querySelectorAll('[data-plan-card]')
      const offsets = cards.map(fromStack)
      const timeline = gsap.timeline({
        scrollTrigger: {
          trigger: scene,
          start: 'top 83%',
          once: true,
        },
      })
      timeline
        .from(shapes, {
          x: (index) => offsets[index].x,
          y: (index) => offsets[index].y,
          rotation: (index) => offsets[index].rotation,
          svgOrigin: '0 0',
          scale: 0.87,
          duration: 1.1,
          stagger: 0.13,
          ease: 'power3.out',
        })
        .from('[data-plan-sheen]', { opacity: 0, duration: 0.72, stagger: 0.13 }, 0.47)
        .from('[data-plan-spark]', { opacity: 0, duration: 0.68 }, 0.7)

      // Async sections above the artwork can shift it before the entrance plays.
      let frame
      const layout = scene.closest('.gift-store')
      const observer = new ResizeObserver(() => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => timeline.scrollTrigger?.refresh())
      })
      if (layout) observer.observe(layout)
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
    class="home-plans-art"
    viewBox="0 0 560 468"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <linearGradient
        v-for="card in cards"
        :id="`${id}-${card.key}`"
        :key="card.key"
        x1="0"
        y1="0"
        x2="1"
        y2=".95"
      >
        <stop :stop-color="card.colors[0]" />
        <stop offset=".54" :stop-color="card.colors[1]" />
        <stop offset="1" :stop-color="card.colors[2]" />
      </linearGradient>
      <linearGradient :id="id + '-foil'" x1=".08" y1="0" x2=".83" y2="1">
        <stop stop-color="#fff6dc" stop-opacity=".8" />
        <stop offset=".42" stop-color="#fff9ed" stop-opacity=".14" />
        <stop offset=".72" stop-color="#fff9ed" stop-opacity=".44" />
        <stop offset="1" stop-color="#ffe5bc" stop-opacity=".14" />
      </linearGradient>
      <linearGradient :id="id + '-sheen'" x1="0" y1="0" x2="1" y2="1">
        <stop stop-color="#fff" stop-opacity="0" />
        <stop offset=".38" stop-color="#fff5fa" stop-opacity=".04" />
        <stop offset=".52" stop-color="#fff5fa" stop-opacity=".34" />
        <stop offset=".7" stop-color="#fff" stop-opacity="0" />
      </linearGradient>
      <radialGradient :id="id + '-shadow'">
        <stop stop-color="#291634" stop-opacity=".64" />
        <stop offset="1" stop-color="#291634" stop-opacity="0" />
      </radialGradient>
      <pattern :id="id + '-grain'" width="5" height="5" patternUnits="userSpaceOnUse">
        <path
          d="M-1 1 1-1M0 5 5 0M4 6 6 4"
          stroke="white"
          stroke-opacity=".16"
          stroke-width=".46"
        />
      </pattern>
      <clipPath :id="id + '-face'">
        <rect x="-148" y="-73" width="296" height="146" rx="16" />
      </clipPath>
      <path :id="id + '-spark'" d="M0-10Q2.1-2.1 10 0 2.1 2.1 0 10-2.1 2.1-10 0-2.1-2.1 0-10Z" />
    </defs>

    <g class="home-plans-art__orbit">
      <path
        d="M53 282C8 223 120 112 247 70 394 23 526 61 533 139c7 87-118 225-278 267C143 436 67 411 52 364"
      />
      <path d="M97 364c37 29 141 29 251-17 98-41 179-120 176-177" stroke-dasharray="1 7" />
      <circle cx="248" cy="70" r="3" />
      <circle cx="505" cy="97" r="2" />
      <circle cx="90" cy="366" r="2" />
    </g>
    <ellipse cx="281" cy="405" rx="176" ry="31" :fill="paint('shadow')" opacity=".44" />

    <g v-for="card in cards" :key="card.key" :transform="`translate(${card.x} ${card.y})`">
      <g data-plan-card>
        <g :transform="`rotate(${card.angle})`">
          <ellipse cy="72" rx="162" ry="29" :fill="paint('shadow')" />
          <rect x="-148" y="-67" width="296" height="147" rx="16" :fill="card.edge" />
          <path d="M-128 78H126Q143 78 146 65" :stroke="card.foil" stroke-opacity=".32" />
          <rect x="-148" y="-73" width="296" height="146" rx="16" :fill="paint(card.key)" />
          <g :clip-path="paint('face')">
            <rect x="-148" y="-73" width="296" height="146" :fill="paint('grain')" />
            <rect
              data-plan-sheen
              x="-148"
              y="-73"
              width="296"
              height="146"
              :fill="paint('sheen')"
              opacity=".5"
            />
            <g fill="none" :stroke="card.foil" opacity=".25">
              <path
                d="M69 81Q70 25 155 20M80 81Q81 34 155 31M92 81Q93 44 155 42M103 81Q104 55 155 53"
              />
              <path d="M108-79Q157-58 159-8" />
            </g>
          </g>
          <rect x="-147.5" y="-72.5" width="295" height="145" rx="15.5" :stroke="paint('foil')" />
          <rect
            x="-138"
            y="-63"
            width="276"
            height="125"
            rx="10"
            :stroke="card.foil"
            stroke-opacity=".43"
          />
          <path
            d="M-127-49h10m-10 0v10m254 85h-10m10 0v-10"
            :stroke="card.foil"
            stroke-opacity=".65"
          />
          <text x="-113" y="-29" class="home-plans-art__imprint" :fill="card.ink">
            {{ t('brand.name') }}
          </text>
          <text
            x="-114"
            :y="card.key === 'space' ? 8 : 17"
            class="home-plans-art__inscription"
            :fill="card.ink"
          >
            {{ t('gifts.plansPromo.' + card.key) }}
          </text>
          <path
            d="M-113 42h76m6 0h11"
            :stroke="card.foil"
            stroke-opacity=".7"
            stroke-linecap="round"
          />
          <path
            :d="card.mark"
            transform="translate(103 -26)"
            :fill="card.foil"
            fill-rule="evenodd"
          />
        </g>
      </g>
    </g>

    <g class="home-plans-art__spark" data-plan-spark>
      <use :href="`#${id}-spark`" transform="translate(483 65) scale(1.15)" />
      <use :href="`#${id}-spark`" transform="translate(44 194) scale(.71)" />
      <use :href="`#${id}-spark`" transform="translate(515 312) scale(.84)" />
      <use :href="`#${id}-spark`" transform="translate(414 404) scale(.52)" />
      <circle cx="57" cy="100" r="1.8" />
      <circle cx="486" cy="374" r="2" />
    </g>
    <g v-if="christmasActive" class="home-plans-art__snow" data-plan-spark>
      <path
        d="M0-14V14M-12-7 12 7M-12 7 12-7M-4-10 0-6 4-10M-4 10 0 6 4 10"
        transform="translate(510 207)"
      />
      <path d="M0-9V9M-8-4.5 8 4.5M-8 4.5 8-4.5" transform="translate(68 377)" />
    </g>
  </svg>
</template>
