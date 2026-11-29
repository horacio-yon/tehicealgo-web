<script setup>
import { useId } from 'vue'

const crystalId = useId()
const angles = [0, 60, 120, 180, 240, 300]

const crystals = {
  fern: {
    facets: 'M0-45 2-39 0-33-2-39ZM0-21 4-17 0-12-4-17Z',
    ribs: 'M0-8V-45M0-23l-12-7v-8m12 15 12-7v-8M0-31l-7-5v-5m7 10 7-5v-5M0-15l-9-5-4-8m13 13 9-5 4-8',
    veins: 'M-12-30l-6-1m6-2-3-5m27 8 6-1m-6-2 3-5M-9-20l-6-1m24 1 6-1',
  },
  prism: {
    facets: 'M0-46 4-40 0-33-4-40ZM0-30 9-25 11-17 4-20 0-15-4-20-11-17-9-25Z',
    ribs: 'M0-8V-46M0-19l-14-9-3-8m17 17 14-9 3-8M0-32l-7-5-1-5m8 10 7-5 1-5',
    veins: 'M-14-28l-5 1m33-1 5 1M-9-24l9 3 9-3M-4-40h8',
  },
  star: {
    facets: 'M0-44 3-38 0-32-3-38ZM0-28 7-22 5-14 0-10-5-14-7-22Z',
    ribs: 'M0-8V-44M0-26l-11-8-1-6m12 14 11-8 1-6M0-16l-13-6-4-6m17 12 13-6 4-6',
    veins: 'M-13-22l-5 1m31-1 5 1M-11-34l-5-1m27 1 5-1M-5-14l5-5 5 5',
  },
}

const layers = [
  {
    depth: 'far',
    flakes: [
      { id: 'north', x: 48, y: 1, size: 34, tone: 'lavender', shape: 'star', angle: 14 },
      { id: 'south', x: 76, y: 97, size: 43, tone: 'ivory', shape: 'fern', angle: 25 },
    ],
  },
  {
    depth: 'mid',
    flakes: [
      { id: 'west', x: 1, y: 57, size: 47, tone: 'ivory', shape: 'prism', angle: 13 },
      { id: 'northeast', x: 92, y: 8, size: 57, tone: 'champagne', shape: 'star', angle: 25 },
    ],
  },
  {
    depth: 'near',
    flakes: [
      { id: 'northwest', x: 6, y: 20, size: 80, tone: 'lavender', shape: 'fern', angle: 19 },
      { id: 'southeast', x: 99, y: 61, size: 77, tone: 'ivory', shape: 'prism', angle: 8 },
    ],
  },
]

const motes = Array.from({ length: 18 }, (_, index) => ({
  id: index,
  x: (index * 37 + 13) % 100,
  y: (index * 61 + 7) % 100,
  size: index % 7 === 0 ? 2.5 : 1.5,
  opacity: 0.18 + ((index * 17) % 24) / 100,
}))
</script>

<template>
  <div class="christmas-snowfield" aria-hidden="true">
    <div
      v-for="layer in layers"
      :key="layer.depth"
      class="christmas-snowfield__layer"
      :data-parallax-layer="layer.depth"
    >
      <template v-if="layer.depth === 'far'">
        <span
          v-for="mote in motes"
          :key="mote.id"
          class="christmas-mote"
          :style="{
            left: mote.x + '%',
            top: mote.y + '%',
            width: mote.size + 'px',
            height: mote.size + 'px',
            opacity: mote.opacity,
          }"
        ></span>
      </template>
      <span
        v-for="flake in layer.flakes"
        :key="flake.id"
        class="christmas-snowflake"
        :class="['christmas-snowflake--' + layer.depth, 'christmas-snowflake--' + flake.tone]"
        :style="{
          left: flake.x + '%',
          top: flake.y + '%',
          '--flake-size': flake.size + 'px',
        }"
      >
        <svg viewBox="-52 -52 104 104" focusable="false">
          <defs>
            <linearGradient
              :id="crystalId + '-' + flake.id"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="-46"
              x2="0"
              y2="-8"
            >
              <stop offset="0" stop-color="#fff9eb" />
              <stop offset=".38" stop-color="#fff9f4" />
              <stop offset="1" class="christmas-crystal__tint" />
            </linearGradient>
          </defs>
          <g class="christmas-crystal" :transform="'rotate(' + flake.angle + ')'">
            <g
              v-for="angle in angles"
              :key="angle"
              :transform="'rotate(' + angle + ')'"
              :stroke="'url(#' + crystalId + '-' + flake.id + ')'"
            >
              <path :d="crystals[flake.shape].facets" class="christmas-crystal__facet" />
              <path :d="crystals[flake.shape].ribs" class="christmas-crystal__rib" />
              <path :d="crystals[flake.shape].veins" class="christmas-crystal__vein" />
              <path
                v-if="angle === 0 || angle === 120"
                class="christmas-crystal__glint"
                d="M0-51 1.1-47.1 4-46 1.1-44.9 0-41-1.1-44.9-4-46-1.1-47.1Z"
              />
            </g>
            <path d="M0-11 9.5-5.5v11L0 11l-9.5-5.5v-11Z" class="christmas-crystal__core" />
            <path
              d="M0-11v22M-9.5-5.5l19 11m0-11-19 11M0-5l4 2.5v5L0 5l-4-2.5v-5Z"
              class="christmas-crystal__cut"
            />
          </g>
        </svg>
      </span>
    </div>
  </div>
</template>
