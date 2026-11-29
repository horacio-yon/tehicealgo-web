<script setup>
import { computed, onMounted, onUnmounted, ref, useId } from 'vue'

const props = defineProps({
  placement: { type: String, default: 'hero' },
  animated: { type: Boolean, default: true },
})

const id = useId()
const ornaments = ref(null)
let media

const materials = {
  lattice: { colors: ['#ba94b9', '#674669', '#2b1a35'], swing: -4, duration: 4.8 },
  frost: { colors: ['#d5c4e8', '#85729e', '#342a48'], swing: 3, duration: 5.7 },
  star: { swing: -5, duration: 4.1 },
  satin: { colors: ['#ca8fa4', '#86415e', '#3d1d35'], swing: 3, duration: 6.3 },
  spark: { lift: -3, duration: 3.8 },
}
const heroGroups = [
  {
    side: 'left',
    depth: 'far',
    details: ['lattice', 'frost'],
  },
  {
    side: 'right',
    depth: 'mid',
    details: ['star', 'satin'],
  },
]
const placements = {
  hero: heroGroups,
  collection: [{ side: 'right', details: ['frost', 'spark'] }],
  process: [{ side: 'left', details: ['star', 'spark'] }],
  final: [
    { side: 'left', details: ['lattice', 'spark'] },
    { side: 'right', details: ['star', 'satin'] },
  ],
  catalog: [{ side: 'right', details: ['frost', 'star'] }],
  pricing: [{ side: 'right', details: ['star'] }],
  login: [{ side: 'right', details: ['lattice', 'star'] }],
}
const groups = computed(() =>
  placements[props.placement].map((group) => ({
    ...group,
    details: group.details.map((name) => ({ name, ...materials[name] })),
  })),
)
const snowCrystal = 'M0-9V9M-7.8-4.5 7.8 4.5M-7.8 4.5 7.8-4.5M-2.4-6 0-3.5 2.4-6M-2.4 6 0 3.5 2.4 6'
const frostMarks = [
  'translate(34 49) rotate(14) scale(.85)',
  'translate(62 65) rotate(27) scale(1.22)',
  'translate(42 81) rotate(-17) scale(.62)',
  'translate(70 38) rotate(6) scale(.55)',
  'translate(19 67) rotate(26) scale(.48)',
]
const paint = (name) => `url(#${id}-${name})`

onMounted(async () => {
  if (!props.animated) return

  const root = ornaments.value
  const module = await import('gsap').catch(() => null)
  if (!root?.isConnected || root !== ornaments.value || !module?.gsap) return

  const { gsap } = module
  media = gsap.matchMedia()
  media.add(
    '(prefers-reduced-motion: no-preference)',
    () => {
      const animations = new Map()
      const observer = new IntersectionObserver((entries) => {
        for (const { target, isIntersecting } of entries) {
          animations.get(target).paused(!isIntersecting)
        }
      })
      root.querySelectorAll('.christmas-ornaments__piece').forEach((piece, index) => {
        const swing = Number(piece.dataset.swing)
        const lift = Number(piece.dataset.lift)
        const animation = gsap.timeline({ paused: true })
        animation
          .from(piece, { opacity: 0, duration: 1.2, ease: 'power2.out' }, index * 0.16)
          .fromTo(
            piece,
            swing ? { rotation: -swing } : { y: 0 },
            {
              ...(swing ? { rotation: swing } : { y: lift }),
              duration: Number(piece.dataset.duration),
              repeat: -1,
              yoyo: true,
              ease: 'sine.inOut',
            },
            index * 0.42,
          )
          .to(
            piece.querySelector('.christmas-ornaments__glint'),
            {
              opacity: 0.12,
              duration: 2.8 + index * 0.55,
              repeat: -1,
              yoyo: true,
              ease: 'sine.inOut',
            },
            0.8 + index * 0.65,
          )
        animations.set(piece, animation)
        observer.observe(piece)
      })
      return () => observer.disconnect()
    },
    root,
  )
})

onUnmounted(() => media?.revert())
</script>

<template>
  <div
    ref="ornaments"
    class="christmas-ornaments"
    :class="'christmas-ornaments--' + placement"
    :data-ornament-placement="placement"
    aria-hidden="true"
  >
    <div
      v-for="group in groups"
      :key="group.side"
      :class="['christmas-ornaments__group', 'christmas-ornaments__group--' + group.side]"
      :data-parallax-layer="group.depth"
    >
      <span
        v-for="piece in group.details"
        :key="piece.name"
        :class="['christmas-ornaments__piece', 'christmas-ornaments__piece--' + piece.name]"
        :data-swing="piece.swing"
        :data-lift="piece.lift"
        :data-duration="piece.duration"
      >
        <svg viewBox="0 0 100 106" focusable="false">
          <defs>
            <linearGradient :id="`${id}-metal-${piece.name}`">
              <stop stop-color="#74502f" />
              <stop offset=".26" stop-color="#d7b77c" />
              <stop offset=".44" stop-color="#fff1c9" />
              <stop offset=".61" stop-color="#b58a55" />
              <stop offset=".83" stop-color="#e7cb90" />
              <stop offset="1" stop-color="#86603c" />
            </linearGradient>
            <template v-if="piece.colors">
              <radialGradient :id="`${id}-body-${piece.name}`" cx="32%" cy="25%" r="76%">
                <stop :stop-color="piece.colors[0]" />
                <stop offset=".5" :stop-color="piece.colors[1]" />
                <stop offset="1" :stop-color="piece.colors[2]" />
              </radialGradient>
              <radialGradient :id="`${id}-light-${piece.name}`" cx="28%" cy="15%" r="65%">
                <stop stop-color="#fff4e2" stop-opacity=".46" />
                <stop offset="1" stop-color="#ffe8eb" stop-opacity="0" />
              </radialGradient>
              <linearGradient :id="`${id}-rim-${piece.name}`" x2="1" y2="1">
                <stop stop-color="#f9e9ff" stop-opacity=".42" />
                <stop offset=".48" stop-color="#e3beed" stop-opacity=".06" />
                <stop offset="1" stop-color="#bd8bb3" stop-opacity=".5" />
              </linearGradient>
              <clipPath :id="`${id}-glass-${piece.name}`">
                <circle cx="50" cy="58" r="42" />
              </clipPath>
              <pattern
                :id="`${id}-grain-${piece.name}`"
                width="5"
                height="7"
                patternUnits="userSpaceOnUse"
              >
                <path
                  d="M1 1h.35m2.6 3h.3m-2 2h.3"
                  stroke="#fff6e5"
                  stroke-opacity=".22"
                  stroke-width=".45"
                />
                <path
                  d="M.4 3h.3m3.4 3h.35"
                  stroke="#211429"
                  stroke-opacity=".3"
                  stroke-width=".5"
                />
              </pattern>
            </template>
          </defs>
          <g v-if="piece.colors">
            <path d="M44 12V7a6 6 0 0 1 12 0v5" fill="none" stroke="#c7a56e" stroke-width="2" />
            <path d="M38 12Q50 7 62 12l-2 12H40Z" :fill="paint('metal-' + piece.name)" />
            <path
              d="M42 13l1 7m4-8 .5 8m5-8v8m5-7-.5 7"
              fill="none"
              stroke="#6b482e"
              stroke-opacity=".63"
            />
            <circle cx="50" cy="58" r="42" :fill="paint('body-' + piece.name)" />
            <g :clip-path="paint('glass-' + piece.name)">
              <path
                v-if="piece.name === 'lattice'"
                d="M47 11C31 24 13 42 6 67M64 14C46 27 22 49 13 83M79 23C63 39 39 59 25 97M91 34C76 53 53 69 42 104M98 49C92 66 73 84 60 102M43 10C66 24 88 43 95 69M28 17C49 32 74 54 86 88M15 27C32 44 58 66 73 99M6 42C15 60 39 85 55 106M3 58C8 75 22 92 39 105"
                fill="none"
                stroke="#f0cfa3"
                stroke-opacity=".57"
                stroke-width="1.3"
              />
              <g
                v-if="piece.name === 'frost'"
                fill="none"
                stroke="#f5e9f8"
                stroke-opacity=".61"
                stroke-width="1.15"
                stroke-linecap="round"
              >
                <path v-for="mark in frostMarks" :key="mark" :d="snowCrystal" :transform="mark" />
              </g>
              <circle cx="50" cy="58" r="42" :fill="paint('grain-' + piece.name)" />
              <path
                d="M11 57C12 31 32 13 59 17 52 25 39 31 31 39S17 53 11 57Z"
                :fill="paint('light-' + piece.name)"
              />
              <circle
                cx="50"
                cy="58"
                r="41.4"
                fill="none"
                :stroke="paint('rim-' + piece.name)"
                stroke-width="1.2"
              />
            </g>
            <path
              d="M62 94a39 39 0 0 0 22-20"
              fill="none"
              stroke="#f3c7be"
              stroke-opacity=".2"
              stroke-linecap="round"
            />
          </g>
          <g v-else-if="piece.name === 'star'">
            <path d="M46 22V10a4 4 0 0 1 8 0v12" fill="none" stroke="#c7a56e" stroke-width="2.4" />
            <path
              d="M50 15 62 41 92 45 70 65 76 95 50 80 24 95 30 65 8 45 38 41Z M50 35 43 50 26 53 39 64 36 81 50 72 64 81 61 64 74 53 57 50Z"
              :fill="paint('metal-' + piece.name)"
              fill-rule="evenodd"
              stroke="#e9c589"
              stroke-width="1.1"
              stroke-linejoin="round"
            />
            <path
              d="M50 15v20l-7 15-5-9ZM8 45l18 8 13 11-9 1ZM24 95l12-14 14-9v8ZM76 95 64 81l-3-17 9 1ZM92 45l-18 8-17-3 5-9Z"
              fill="#fff3cc"
              opacity=".36"
            />
          </g>
          <path
            v-else
            d="M50 10C53 39 61 47 90 50 61 53 53 61 50 90 47 61 39 53 10 50 39 47 47 39 50 10Z"
            :fill="paint('metal-' + piece.name)"
            stroke="#c6a265"
            stroke-width="2"
          />
          <path
            class="christmas-ornaments__glint"
            :d="
              piece.name === 'star'
                ? 'M63 40q1 7 7 8-6 1-7 8-1-7-7-8 6-1 7-8Z'
                : piece.name === 'spark'
                  ? 'M50 34 55 45 66 50 55 55 50 66 45 55 34 50 45 45Z'
                  : 'M26 31q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7Z'
            "
            fill="#fff0cb"
          />
        </svg>
      </span>
    </div>
  </div>
</template>

<style scoped>
.christmas-ornaments {
  position: absolute;
  z-index: 0;
  inset: 0;
  pointer-events: none;
}

.christmas-ornaments__group {
  position: absolute;
  inset: -5px 0 0;
}

.christmas-ornaments__piece {
  position: absolute;
  top: 0;
  display: block;
  width: var(--size);
  padding-top: var(--thread);
  transform-origin: 50% 0;
}

.christmas-ornaments__piece::before {
  position: absolute;
  top: 0;
  left: 50%;
  width: 1px;
  height: calc(var(--thread) + 3px);
  content: '';
  background: linear-gradient(#ae8058, #e3c694 55%, #9d744e);
  opacity: 0.69;
}

.christmas-ornaments__piece svg {
  position: relative;
  display: block;
  width: 100%;
  height: auto;
  filter: drop-shadow(1px 5px 6px rgb(12 5 16 / 40%));
}

.christmas-ornaments__glint {
  opacity: 0.75;
}

.christmas-ornaments__piece--lattice {
  --size: clamp(54px, 5.7vw, 86px);
  --thread: 40px;
  left: max(27px, calc((100% - 1180px) / 2 + 33px));
}

.christmas-ornaments__piece--frost {
  --size: clamp(47px, 4.6vw, 69px);
  --thread: 18px;
  left: max(102px, calc((100% - 1180px) / 2 + 135px));
  opacity: 0.9;
}

.christmas-ornaments__piece--star {
  --size: 36px;
  --thread: 35px;
  right: 32px;
}

.christmas-ornaments__piece--satin {
  --size: clamp(58px, 5.2vw, 78px);
  --thread: 112px;
  right: -9px;
  opacity: 0.76;
}

@media (max-width: 1279px) {
  .christmas-ornaments--hero .christmas-ornaments__piece--satin {
    display: none;
  }
}

@media (max-width: 950px) {
  .christmas-ornaments--hero .christmas-ornaments__group--left {
    display: none;
  }

  .christmas-ornaments--hero .christmas-ornaments__piece--star {
    --size: 31px;
    --thread: 22px;
    right: 23px;
  }
}

@media (max-width: 600px) {
  .christmas-ornaments--hero .christmas-ornaments__piece--star {
    --size: 22px;
    --thread: 11px;
    right: 13px;
    opacity: 0.83;
  }
}

.christmas-ornaments__piece--spark::before,
.christmas-ornaments--process .christmas-ornaments__piece--star::before {
  content: none;
}

.christmas-ornaments--collection .christmas-ornaments__group {
  top: 0;
}

.christmas-ornaments--collection .christmas-ornaments__piece--frost {
  --size: 34px;
  --thread: 14px;
  inset-inline: auto var(--public-gutter);
  opacity: 0.8;
}

.christmas-ornaments--collection .christmas-ornaments__piece--spark {
  --size: 16px;
  --thread: 0px;
  top: 33px;
  right: calc(var(--public-gutter) + 37px);
}

.christmas-ornaments--process .christmas-ornaments__piece--star {
  --size: 43px;
  --thread: 0px;
  top: 27px;
  inset-inline: 3px auto;
}

.christmas-ornaments--process .christmas-ornaments__piece--spark {
  --size: 19px;
  --thread: 0px;
  top: 19px;
  left: 53px;
}

.christmas-ornaments--final {
  overflow: hidden;
}

.christmas-ornaments--final .christmas-ornaments__piece--lattice {
  --size: clamp(48px, 5.3vw, 82px);
  --thread: 27px;
  left: max(15px, calc(50% - 570px));
}

.christmas-ornaments--final .christmas-ornaments__piece--spark {
  --size: 19px;
  --thread: 0px;
  top: 85px;
  left: max(82px, calc(50% - 472px));
  opacity: 0.8;
}

.christmas-ornaments--final .christmas-ornaments__piece--satin {
  --size: clamp(46px, 5vw, 76px);
  --thread: 17px;
  right: max(18px, calc(50% - 570px));
  opacity: 0.95;
}

.christmas-ornaments--final .christmas-ornaments__piece--star {
  --size: 38px;
  --thread: 61px;
  right: max(68px, calc(50% - 482px));
}

.christmas-ornaments:is(
    .christmas-ornaments--catalog,
    .christmas-ornaments--pricing,
    .christmas-ornaments--login
  )
  .christmas-ornaments__group {
  top: 0;
}

.christmas-ornaments--catalog .christmas-ornaments__piece--frost {
  --size: 52px;
  --thread: 13px;
  left: auto;
  right: 62px;
}

.christmas-ornaments--catalog .christmas-ornaments__piece--star {
  --size: 30px;
  --thread: 5px;
  right: 20px;
}

.christmas-ornaments--pricing .christmas-ornaments__piece--star {
  --size: 32px;
  --thread: 14px;
  right: 12px;
}

.christmas-ornaments--login .christmas-ornaments__piece--lattice {
  --size: 54px;
  --thread: 24px;
  left: auto;
  right: 28px;
}

.christmas-ornaments--login .christmas-ornaments__piece--star {
  --size: 28px;
  --thread: 11px;
  right: 98px;
}

@media (max-width: 1199px) {
  .christmas-ornaments--catalog .christmas-ornaments__piece--frost,
  .christmas-ornaments--login {
    display: none;
  }

  .christmas-ornaments--catalog .christmas-ornaments__piece--star {
    --size: 25px;
    right: 3px;
  }
}

@media (max-width: 599px) {
  .christmas-ornaments--catalog {
    display: none;
  }

  .christmas-ornaments--pricing .christmas-ornaments__piece--star {
    --size: 21px;
    --thread: 2px;
    right: 2px;
  }
}

@media (max-width: 359px) {
  .christmas-ornaments--pricing {
    display: none;
  }
}

@media (max-width: 950px) {
  .christmas-ornaments--final .christmas-ornaments__piece--lattice {
    --size: 38px;
    --thread: 11px;
    left: var(--public-gutter);
  }

  .christmas-ornaments--final .christmas-ornaments__piece--star {
    --size: 29px;
    --thread: 21px;
    right: var(--public-gutter);
  }

  .christmas-ornaments--final
    :is(.christmas-ornaments__piece--satin, .christmas-ornaments__piece--spark) {
    display: none;
  }
}

@media (max-width: 720px) {
  .christmas-ornaments--collection .christmas-ornaments__piece--frost {
    display: none;
  }

  .christmas-ornaments--collection .christmas-ornaments__piece--spark {
    top: 21px;
    right: var(--public-gutter);
  }

  .christmas-ornaments--process .christmas-ornaments__piece--star {
    display: none;
  }

  .christmas-ornaments--process .christmas-ornaments__piece--spark {
    --size: 16px;
    top: 21px;
    inset-inline: auto var(--public-gutter);
  }
}
</style>
