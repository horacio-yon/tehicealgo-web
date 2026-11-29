<script setup>
import { useId } from 'vue'

defineProps({ step: { type: String, required: true } })

const id = useId()
const paint = (name) => `url(#${id}-${name})`
</script>

<template>
  <svg
    class="how-artwork"
    :viewBox="step === 'acquisition' ? '0 -20 300 220' : '0 0 300 200'"
    fill="none"
    aria-hidden="true"
    focusable="false"
  >
    <defs>
      <linearGradient :id="id + '-paper'" x2=".85" y2="1">
        <stop stop-color="#fffaf1" />
        <stop offset=".58" stop-color="#f6e9ec" />
        <stop offset="1" stop-color="#d9bdcf" />
      </linearGradient>
      <linearGradient :id="id + '-plum'" x2=".9" y2="1">
        <stop stop-color="#b396c6" />
        <stop offset=".48" stop-color="#88609e" />
        <stop offset="1" stop-color="#462b5a" />
      </linearGradient>
      <linearGradient :id="id + '-deep'" x2="1" y2=".7">
        <stop stop-color="#78578b" />
        <stop offset="1" stop-color="#3e294e" />
      </linearGradient>
      <linearGradient :id="id + '-satin'" x2="1" y2=".32">
        <stop stop-color="#ac8058" />
        <stop offset=".28" stop-color="#ead19a" />
        <stop offset=".57" stop-color="#fff0be" />
        <stop offset=".8" stop-color="#d5ac71" />
        <stop offset="1" stop-color="#a57253" />
      </linearGradient>
      <linearGradient :id="id + '-rose'" x2="1" y2="1">
        <stop stop-color="#edc9cd" />
        <stop offset="1" stop-color="#a36587" />
      </linearGradient>
      <linearGradient :id="id + '-sage'" x2="1" y2="1">
        <stop stop-color="#e6ebba" />
        <stop offset="1" stop-color="#9da66d" />
      </linearGradient>
      <radialGradient :id="id + '-contact'">
        <stop stop-color="#352039" stop-opacity=".50" />
        <stop offset="1" stop-color="#352039" stop-opacity="0" />
      </radialGradient>
      <pattern :id="id + '-grain'" width="4" height="4" patternUnits="userSpaceOnUse">
        <path d="M-1 4 4-1M2 5l3-3" stroke="#fff7e6" stroke-opacity=".2" stroke-width=".46" />
      </pattern>
      <filter :id="id + '-shadow'" x="-.35" y="-.3" width="1.7" height="1.75">
        <feDropShadow dx="1" dy="5" stdDeviation="4" flood-color="#291733" flood-opacity=".32" />
      </filter>
      <clipPath v-if="step === 'personalize'" :id="id + '-writing'">
        <rect data-how-ink x="136" y="68" width="68" height="23" />
      </clipPath>
    </defs>

    <ellipse cx="150" cy="172" rx="111" ry="15" :fill="paint('contact')" />

    <template v-if="step === 'selection'">
      <g data-how-left>
        <g transform="translate(48 52) rotate(-15 46 52)" :filter="paint('shadow')">
          <rect x="2" y="3" width="89" height="107" rx="8" fill="#a96686" />
          <rect width="89" height="107" rx="8" :fill="paint('paper')" stroke="#fff9e9" />
          <rect x="8" y="10" width="73" height="59" rx="5" :fill="paint('rose')" />
          <path d="M8 65 30 37l15 16 11-11 25 26H8Z" fill="#77465d" opacity=".68" />
          <circle cx="61" cy="27" r="7" :fill="paint('satin')" />
          <path d="M13 82h53m-53 9h37" stroke="#ad809a" stroke-width="2" stroke-linecap="round" />
        </g>
      </g>
      <g data-how-right>
        <g transform="translate(160 49) rotate(15 46 52)" :filter="paint('shadow')">
          <rect x="2" y="3" width="89" height="107" rx="8" fill="#747a4d" />
          <rect width="89" height="107" rx="8" :fill="paint('sage')" stroke="#f4f4d8" />
          <path d="M45 16v51m-19-32 38 14M27 52l36-19" stroke="#f6eabf" opacity=".7" />
          <path
            d="M45 24c4 14 8 18 22 22-14 4-18 8-22 22-4-14-8-18-22-22 14-4 18-8 22-22Z"
            fill="#747b50"
          />
          <path d="M13 82h55m-55 9h40" stroke="#737a50" stroke-width="2" stroke-linecap="round" />
        </g>
      </g>
      <g data-how-center>
        <g transform="translate(103 33) rotate(-3 48 62)" :filter="paint('shadow')">
          <rect x="3" y="5" width="95" height="122" rx="9" fill="#3c244a" />
          <rect width="95" height="122" rx="9" :fill="paint('plum')" stroke="#e4cbea" />
          <rect x="7" y="7" width="81" height="108" rx="6" stroke="#f3dfb6" stroke-opacity=".53" />
          <rect width="95" height="122" rx="9" :fill="paint('grain')" />
          <path d="M47 74C8 53 33 29 47 46c14-17 39 7 0 28Z" :fill="paint('paper')" />
          <ellipse cx="47" cy="56" rx="34" ry="10" transform="rotate(-25 47 56)" stroke="#f5dca5" />
          <path d="M23 92h49m-37 9h25" stroke="#f3ddae" stroke-width="2" stroke-linecap="round" />
        </g>
      </g>
      <g data-how-pick>
        <circle
          cx="194"
          cy="39"
          r="15"
          :fill="paint('satin')"
          stroke="#fff2c5"
          :filter="paint('shadow')"
        />
        <path
          d="m188 39 4 4 8-9"
          stroke="#674336"
          stroke-width="2.4"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
    </template>

    <template v-else-if="step === 'acquisition'">
      <!-- Back and inside are behind the confirmation, so it can emerge from the opening. -->
      <path d="m70 105 84-31 84 30-86 36Z" :fill="paint('deep')" stroke="#a988b7" />
      <path d="m82 106 72-25 71 24-73 30Z" fill="#382543" />
      <path d="m83 105 69 21 72-21" stroke="#be9bce" stroke-opacity=".55" />
      <g data-how-confirm>
        <path
          d="M159 65v-10m-22 19-9-6m53 7 8-5"
          stroke="#eacf97"
          stroke-width="1.6"
          stroke-linecap="round"
        />
        <circle cx="158" cy="92" r="21" fill="#a67b57" :filter="paint('shadow')" />
        <circle cx="156" cy="89" r="20" :fill="paint('satin')" stroke="#fff1bd" />
        <circle cx="156" cy="89" r="15.5" stroke="#87604b" stroke-opacity=".55" />
        <path
          d="m149 89 5 5 9-11"
          stroke="#694939"
          stroke-width="2.6"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </g>
      <g>
        <path d="m70 105 82 34v44l-82-37Z" :fill="paint('plum')" />
        <path d="m152 139 86-35v43l-86 36Z" :fill="paint('deep')" />
        <path d="m70 105 82 34 86-35v43l-86 36-82-37Z" :fill="paint('grain')" />
        <path d="m70 105 82 34 86-35m-86 35v44" stroke="#d4b2e0" stroke-opacity=".76" />
        <path d="m101 118 14 6v42l-14-6Zm94 3 15-6v44l-15 6Z" :fill="paint('satin')" />
        <path d="m104 120 0 40m94-39v42" stroke="#fff1be" stroke-opacity=".8" />
      </g>
      <g data-how-lid>
        <g transform="translate(-24 -65) rotate(-10 153 106)" :filter="paint('shadow')">
          <path d="m64 102 90-34 90 34-92 38Z" :fill="paint('plum')" />
          <path d="m64 102 88 38v12l-88-38Z" fill="#795486" />
          <path d="m152 140 92-38v12l-92 38Z" :fill="paint('deep')" />
          <path d="m64 102 90-34 90 34-92 38Z" :fill="paint('grain')" />
          <path d="m64 102 88 38 92-38" stroke="#e8c8ed" />
          <path d="m96 90 16-6 90 36-16 7Zm1 26 92-35 16 6-92 36Z" :fill="paint('satin')" />
          <path
            d="m145 102-25 7-12 16 12-3 5 7 8-16 16-9Zm9-1 17 2 20 11-3-9 9-3-24-6-19 2Z"
            :fill="paint('satin')"
          />
          <path
            d="M150 101c-15-23-34-26-36-14-1 7 15 15 36 14Zm0 0c9-20 30-29 35-18 3 9-15 20-35 18Z"
            :fill="paint('satin')"
            stroke="#c29563"
          />
          <path
            d="M150 100c-17-13-27-14-32-12 5 7 19 11 32 12Zm2 0c12-13 22-16 29-16-3 8-15 13-29 16Z"
            fill="#94644f"
            opacity=".69"
          />
          <ellipse cx="151" cy="101" rx="6" ry="4" :fill="paint('satin')" />
        </g>
      </g>
    </template>

    <template v-else-if="step === 'personalize'">
      <g :filter="paint('shadow')" transform="rotate(-5 148 99)">
        <path d="m48 43 201 4-2 126-199-7Z" fill="#896384" />
        <rect
          x="44"
          y="37"
          width="201"
          height="129"
          rx="8"
          :fill="paint('paper')"
          stroke="#fcf4e2"
        />
        <rect x="51" y="44" width="187" height="115" rx="5" stroke="#b38a92" stroke-opacity=".53" />
        <rect x="44" y="37" width="201" height="129" rx="8" :fill="paint('grain')" />
        <g data-how-content>
          <rect x="59" y="55" width="65" height="77" rx="4" fill="#fff7e7" stroke="#cfb4b7" />
          <rect x="64" y="60" width="55" height="55" rx="2" :fill="paint('plum')" />
          <path d="m64 108 16-23 13 12 9-8 17 16v10H64Z" fill="#775384" />
          <path d="m64 113 14-10 14 3 13-8 14 6v11H64Z" fill="#e3bac6" />
          <circle cx="106" cy="75" r="6" :fill="paint('satin')" />
          <path
            d="M71 123h30m-20 20h41m14-81h55m-55 38h73m-73 9h60m-60 9h45"
            stroke="#b28fa4"
            stroke-opacity=".76"
            stroke-width="1.7"
            stroke-linecap="round"
          />
        </g>
        <g :clip-path="paint('writing')">
          <!-- The illustration depicts handwriting with strokes, independent of the UI language. -->
          <path
            d="M138 83c4-11 7-12 10-8s-5 10-5 7 8-11 10-7-3 9 1 6 7-8 8-4-2 6 2 4 8-7 9-4-2 5 1 4 6-6 9-5-5 7 1 6 6-7 9-5-2 7 4 3l5-4m-63 12c18-3 39-5 61-5"
            stroke="#794d71"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </g>
      </g>
      <g data-how-pencil>
        <g transform="translate(229 39) rotate(30) scale(.8)" :filter="paint('shadow')">
          <path d="M0 0h11v61l-5.5 14L0 61Z" :fill="paint('satin')" />
          <path d="M0 61h11l-5.5 14Z" fill="#e8c1a6" />
          <path d="m3.5 70 2 5 2-5Z" fill="#593a52" />
          <path d="M0 0h11v10H0Z" :fill="paint('rose')" />
          <path d="M1 10h9v5H1Z" fill="#7b516f" />
          <path d="M3 17v42" stroke="#fff2c9" stroke-opacity=".92" />
        </g>
      </g>
    </template>

    <template v-else>
      <g data-how-phone>
        <g transform="translate(158 22) rotate(9 40 75)" :filter="paint('shadow')">
          <rect x="4" y="2" width="80" height="151" rx="16" fill="#3f2a4a" />
          <rect width="80" height="151" rx="16" :fill="paint('deep')" stroke="#e1c3df" />
          <rect x="5" y="6" width="70" height="139" rx="12" :fill="paint('paper')" />
          <path d="M29 13h22" stroke="#694865" stroke-width="2.7" stroke-linecap="round" />
          <g data-how-dedication>
            <rect x="11" y="24" width="58" height="96" rx="5" :fill="paint('rose')" />
            <rect
              x="15"
              y="28"
              width="50"
              height="88"
              rx="4"
              stroke="#fcdecb"
              stroke-opacity=".85"
            />
            <path d="M40 83C9 66 28 48 40 61c12-13 31 5 0 22Z" :fill="paint('paper')" />
            <path
              d="M24 94h32m-26 7h20"
              stroke="#f7e2d7"
              stroke-width="1.65"
              stroke-linecap="round"
            />
          </g>
          <path d="M27 136h25" stroke="#976e91" stroke-width="2" stroke-linecap="round" />
        </g>
      </g>
      <g data-how-link>
        <g transform="translate(40 92) rotate(-4 68 19)" :filter="paint('shadow')">
          <rect y="3" width="133" height="38" rx="12" fill="#8d745b" />
          <rect width="133" height="38" rx="12" :fill="paint('paper')" stroke="#fff1d4" />
          <circle cx="21" cy="19" r="12" :fill="paint('deep')" />
          <path
            d="m18 20 5-5m-6 2-2 2a3 3 0 0 0 4 4l2-2m0-4 2-2a3 3 0 0 1 4 4l-2 2"
            stroke="#fff1cc"
            stroke-width="1.4"
            stroke-linecap="round"
          />
          <path d="M41 15h77m-77 8h54" stroke="#9d7895" stroke-width="2.6" stroke-linecap="round" />
        </g>
      </g>
      <path
        data-how-flight
        d="M48 155c20 8 46 0 68-18"
        stroke="#c59c72"
        stroke-width="1.6"
        stroke-linecap="round"
        stroke-dasharray="1 5"
      />
      <g data-how-send :filter="paint('shadow')">
        <path
          d="m114 143 31-17-14 28-4-11-13 0Z"
          :fill="paint('satin')"
          stroke="#e9cfa6"
          stroke-linejoin="round"
        />
        <path d="m127 143 18-17-14 19Z" fill="#9b6c55" />
      </g>
      <path
        data-how-sparks
        d="M101 58v12m-6-6h12m21-19v8m-4-4h8m118 60v10m-5-5h10"
        stroke="#dbaf78"
        stroke-width="1.6"
        stroke-linecap="round"
      />
    </template>
  </svg>
</template>
