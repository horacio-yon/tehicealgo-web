<script setup>
import { computed, useId } from 'vue'

const props = defineProps({ slug: { type: String, required: true } })
const id = useId()
const kind = computed(() => {
  if (!props.slug) return 'stack'
  if (props.slug === 'business' || props.slug === 'negocios') return 'case'
  if (['landing-pages', 'portfolios', 'portfolio'].includes(props.slug)) return 'folio'
  return 'letter'
})
const metal = `url(#${id}-metal)`
const paper = `url(#${id}-paper)`
</script>

<template>
  <svg viewBox="0 0 154 100" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient :id="`${id}-paper`" x2=".8" y2="1">
        <stop stop-color="#ead1de" />
        <stop offset=".6" stop-color="#b68fb8" />
        <stop offset="1" stop-color="#805985" />
      </linearGradient>
      <linearGradient :id="`${id}-metal`" x2=".8" y2="1">
        <stop stop-color="#fff0c1" />
        <stop offset="1" stop-color="#c18f57" />
      </linearGradient>
      <radialGradient :id="`${id}-shadow`">
        <stop stop-color="#412044" stop-opacity=".5" />
        <stop offset="1" stop-color="#412044" stop-opacity="0" />
      </radialGradient>
    </defs>
    <ellipse cx="76" cy="84" rx="55" ry="10" :fill="`url(#${id}-shadow)`" />
    <path d="M125 22q2 7 9 9-7 2-9 9-1-7-8-9 7-2 8-9Z" :fill="metal" />
    <g v-if="kind === 'case'" transform="translate(35 22) rotate(-5 42 30)">
      <rect
        x="28"
        y="0"
        width="28"
        height="21"
        rx="6"
        fill="none"
        :stroke="metal"
        stroke-width="4"
      />
      <rect y="15" width="84" height="49" rx="7" fill="#67466e" />
      <rect y="11" width="84" height="49" rx="7" :fill="paper" stroke="#ecd4e9" />
      <path d="M1 29q41 21 82 0" fill="none" stroke="#e8c7df" stroke-width="1.4" />
      <rect x="35" y="34" width="14" height="11" rx="2" :fill="metal" stroke="#ead1a2" />
    </g>
    <g
      v-else-if="kind === 'folio'"
      :transform="
        slug === 'landing-pages'
          ? 'translate(35 23) rotate(-10 42 28)'
          : 'translate(45 17) rotate(9 33 34)'
      "
    >
      <rect
        x="2"
        y="4"
        :width="slug === 'landing-pages' ? 85 : 66"
        height="59"
        rx="6"
        fill="#6d4878"
      />
      <rect
        :width="slug === 'landing-pages' ? 85 : 66"
        height="59"
        rx="6"
        :fill="paper"
        stroke="#efd7e4"
      />
      <path d="M0 13h65" stroke="#82628b" opacity=".7" />
      <path d="M7 7h2m4 0h2m4 0h2" stroke="#684975" stroke-width="2" stroke-linecap="round" />
      <rect x="8" y="20" width="30" height="28" rx="3" fill="#7c5489" />
      <circle cx="29" cy="28" r="4" :fill="metal" />
      <path d="m8 43 10-10 6 7 6-4 8 8v4H8Z" fill="#c29bcd" />
      <path d="M45 23h14m-14 8h10" stroke="#744f7a" stroke-linecap="round" stroke-width="2" />
      <rect x="45" y="39" width="14" height="7" rx="2" :fill="metal" />
      <path
        v-if="slug === 'landing-pages'"
        d="M67 23h10m-10 8h10m-10 10h10"
        stroke="#865e90"
        stroke-linecap="round"
      />
    </g>
    <g v-else transform="translate(46 17)">
      <g v-if="kind === 'stack'">
        <rect
          x="-8"
          y="3"
          width="53"
          height="61"
          rx="7"
          transform="rotate(-15 18 34)"
          fill="#d7a7ae"
          stroke="#efd3dd"
        />
        <rect
          x="14"
          y="3"
          width="53"
          height="61"
          rx="7"
          transform="rotate(15 40 34)"
          fill="#aa8b93"
          stroke="#e8c9ba"
        />
      </g>
      <g transform="rotate(-5 28 31)">
        <rect x="2" y="4" width="57" height="63" rx="6" fill="#654370" />
        <rect width="57" height="63" rx="6" :fill="paper" stroke="#f3d8e9" />
        <rect
          x="5"
          y="5"
          width="47"
          height="53"
          rx="4"
          fill="none"
          stroke="#f5dcf1"
          opacity=".63"
        />
        <path
          d="M28 35c-6-4-16-11-12-17 3-5 9-4 12 1 4-5 10-6 13-1 4 6-6 13-13 17Z"
          :fill="metal"
        />
        <path d="M19 45h19m-15 6h11" stroke="#fce9f6" stroke-linecap="round" />
      </g>
    </g>
  </svg>
</template>
