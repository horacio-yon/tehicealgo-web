<script setup>
import { computed, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import ChristmasSnowflakes from './ChristmasSnowflakes.vue'
import './christmas.css'

const { t } = useLocale()
const { theme } = useTheme()
const lightArtwork = import.meta.env.VITE_CHRISTMAS_LIGHT_HERO_URL?.trim()
const lightArtworkFailed = ref(false)
const activeImage = computed(() =>
  theme.value === 'light' && !lightArtworkFailed.value ? lightArtwork : null,
)
</script>

<template>
  <figure class="christmas-artwork" :aria-label="t('seasonal.christmas.artworkLabel')">
    <div class="christmas-artwork__aura" data-parallax-layer="far" aria-hidden="true"></div>
    <ChristmasSnowflakes />

    <img
      v-if="activeImage"
      class="christmas-artwork__image"
      :src="activeImage"
      alt=""
      fetchpriority="high"
      @error="lightArtworkFailed = true"
    />
    <div v-show="!activeImage" class="christmas-paper-scene" data-parallax-layer="mid">
      <div class="christmas-envelope" data-hero-envelope aria-hidden="true">
        <div class="christmas-envelope__back"></div>
        <svg class="christmas-envelope__body" viewBox="0 0 640 260" preserveAspectRatio="none">
          <defs>
            <linearGradient id="christmas-envelope-base" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#6f3158" />
              <stop offset=".47" stop-color="#51213f" />
              <stop offset="1" stop-color="#32192f" />
            </linearGradient>
            <linearGradient id="christmas-envelope-left" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#a95778" />
              <stop offset="1" stop-color="#713151" />
            </linearGradient>
            <linearGradient id="christmas-envelope-right" x1="1" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#8b4268" />
              <stop offset="1" stop-color="#54263f" />
            </linearGradient>
            <linearGradient id="christmas-envelope-flap" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#a75676" />
              <stop offset="1" stop-color="#632b4b" />
            </linearGradient>
          </defs>
          <path d="M8 18 320 144 632 18v226H8Z" fill="url(#christmas-envelope-base)" />
          <path d="M8 18 320 144 8 244Z" fill="url(#christmas-envelope-left)" />
          <path d="M632 18 320 144l312 100Z" fill="url(#christmas-envelope-right)" />
          <path d="M8 244 320 72l312 172Z" fill="url(#christmas-envelope-flap)" />
          <path
            d="m12 239 308-164 308 164"
            fill="none"
            stroke="#d39a88"
            stroke-opacity=".3"
            stroke-width="1.4"
          />
          <path
            d="M16 21 320 145 624 21"
            fill="none"
            stroke="#f2d69c"
            stroke-opacity=".48"
            stroke-width="1.3"
          />
        </svg>
      </div>

      <article class="christmas-letter" data-hero-letter>
        <div class="christmas-letter__paper-edge" aria-hidden="true"></div>
        <div class="christmas-letter__inner">
          <div
            class="christmas-letter__corner christmas-letter__corner--top-left"
            aria-hidden="true"
          >
            <svg viewBox="0 0 56 56" focusable="false">
              <path
                d="M4 51c14-2 18-16 23-30 3 9 9 13 24 13M4 43c11-1 14-12 18-23m-7 26c7-4 9-13 12-22"
              />
              <path d="M15 29c-7-2-9-8-8-13 7 0 12 4 13 10m7-6c0-8 5-13 12-14 2 7-1 13-8 17" />
            </svg>
          </div>
          <div
            class="christmas-letter__corner christmas-letter__corner--top-right"
            aria-hidden="true"
          >
            <svg viewBox="0 0 56 56" focusable="false">
              <path
                d="M52 51c-14-2-18-16-23-30-3 9-9 13-24 13m45 9c-11-1-14-12-18-23m7 26c-7-4-9-13-12-22"
              />
              <path d="M41 29c7-2 9-8 8-13-7 0-12 4-13 10m-7-6c0-8-5-13-12-14-2 7 1 13 8 17" />
            </svg>
          </div>

          <svg
            class="christmas-letter__bough"
            viewBox="0 0 480 70"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M16 53C110 42 176 28 238 33c67 5 137 3 226-19"
              fill="none"
              stroke="#7a8060"
              stroke-width="1.5"
            />
            <path
              d="M53 48 28 28m47 16L53 18m51 24L84 20m45 19-5-25m47 19-10-22m48 20-1-23m40 28 9-22m33 24 19-20m22 17 24-17m16 15 29-15m-298 51-24 13m62-19-20 16m67-20-14 18m61-17-7 20m57-20 3 20m44-21 11 19m31-22 18 16m22-23 25 13"
              fill="none"
              stroke="#697853"
              stroke-linecap="round"
              stroke-width="2"
            />
            <circle cx="105" cy="27" r="3.5" fill="#a84850" />
            <circle cx="316" cy="29" r="3" fill="#a84850" />
            <circle cx="420" cy="22" r="3.4" fill="#a84850" />
            <path d="m182 44 5-6 5 6-5 6-5-6Zm111 0 4-5 4 5-4 5-4-5Z" fill="#c09a54" />
          </svg>

          <svg
            class="christmas-letter__ornaments"
            viewBox="0 0 480 112"
            aria-hidden="true"
            focusable="false"
          >
            <defs>
              <linearGradient id="christmas-foil" x1="0" y1="0" x2="1" y2="1">
                <stop offset="0" stop-color="#8b6832" />
                <stop offset=".28" stop-color="#e4ca82" />
                <stop offset=".55" stop-color="#ad8845" />
                <stop offset=".78" stop-color="#f5e5b1" />
                <stop offset="1" stop-color="#92703a" />
              </linearGradient>
              <radialGradient id="christmas-ornament" cx=".32" cy=".24" r=".76">
                <stop offset="0" stop-color="#fff6d6" />
                <stop offset=".34" stop-color="#dfc580" />
                <stop offset="1" stop-color="#9f7938" />
              </radialGradient>
            </defs>
            <g fill="none" stroke="url(#christmas-foil)" stroke-width="1.4">
              <path d="M118 0v53m122-53v38m122-38v53" />
              <path d="M109 51h18v7h-18zm122-17h18v7h-18zm122 17h18v7h-18z" fill="#c19b4c" />
            </g>
            <g fill="url(#christmas-ornament)" stroke="#9f7938" stroke-width="1">
              <circle cx="118" cy="75" r="17" />
              <circle cx="240" cy="59" r="13" />
              <circle cx="362" cy="75" r="17" />
            </g>
            <g fill="none" stroke="#fff1c6" stroke-opacity=".8" stroke-width="1.7">
              <path d="M111 70c3-7 10-10 15-8m-7 2v22m-10-11h20m-10-10 10 20m0-20-10 20" />
              <path d="m234 57 6-5 6 5-6 5-6-5Zm-1 0h14m-7-7v19" />
              <path d="M355 70c3-7 10-10 15-8m-8 2v22m-10-11h20m-10-10 10 20m0-20-10 20" />
            </g>
            <g fill="#fff9e9" opacity=".85">
              <circle cx="112" cy="66" r="2" />
              <circle cx="357" cy="66" r="2" />
              <circle cx="237" cy="53" r="1.5" />
            </g>
          </svg>

          <p class="christmas-letter__brand">{{ t('brand.name') }}</p>
          <span class="christmas-letter__star" aria-hidden="true">
            <svg viewBox="0 0 48 48" focusable="false">
              <path
                d="m24 3 5.3 14.7L45 12l-5.7 15.2L47 32l-15.4 1.5L24 46l-6.1-12.5L2 32l8-4.8L4 12l15.1 5.7L24 3Z"
              />
            </svg>
          </span>
          <h2>{{ t('seasonal.christmas.cardTitle') }}</h2>
          <p class="christmas-letter__message">{{ t('seasonal.christmas.cardMessage') }}</p>
          <p class="christmas-letter__signoff">{{ t('seasonal.christmas.cardSignoff') }}</p>
          <div class="christmas-letter__rule" aria-hidden="true">
            <span></span
            ><svg viewBox="0 0 20 20">
              <path d="m10 1 2.5 6.5L19 10l-6.5 2.5L10 19l-2.5-6.5L1 10l6.5-2.5L10 1Z" /></svg
            ><span></span>
          </div>
        </div>
      </article>

      <div class="christmas-envelope__front" data-hero-envelope-front aria-hidden="true">
        <svg viewBox="0 0 640 260" preserveAspectRatio="none" focusable="false">
          <defs>
            <linearGradient id="christmas-envelope-front-flap" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stop-color="#a75676" />
              <stop offset="1" stop-color="#632b4b" />
            </linearGradient>
          </defs>
          <path d="M8 252 320 116l312 136Z" fill="url(#christmas-envelope-front-flap)" />
          <path
            d="m15 247 305-133 305 133"
            fill="none"
            stroke="#e2b18e"
            stroke-opacity=".44"
            stroke-width="1.5"
          />
          <path
            d="M18 247 320 119l302 128"
            fill="none"
            stroke="#451d38"
            stroke-opacity=".45"
            stroke-width="1"
          />
        </svg>
        <span class="christmas-wax-seal">
          <svg viewBox="0 0 36 36" focusable="false">
            <path
              d="m18 3 3.2 9 9.2-3.5-3.5 9.2 9 3.2-9 3.2 3.5 9.2-9.2-3.5-3.2 9-3.2-9-9.2 3.5 3.5-9.2-9-3.2 9-3.2-3.5-9.2 9.2 3.5L18 3Z"
            />
            <circle cx="18" cy="21" r="3.1" />
          </svg>
        </span>
      </div>

      <aside
        class="christmas-note"
        data-parallax-layer="near"
        data-hero-note
        aria-labelledby="christmas-note-label"
      >
        <span class="christmas-note__ornament" aria-hidden="true">
          <svg viewBox="0 0 42 42" focusable="false">
            <path d="M21 4c-9 0-15 6-15 14 0 11 15 20 15 20s15-9 15-20C36 10 30 4 21 4Z" />
            <path d="M11 17c3 0 5 2 5 5m10-5c-3 0-5 2-5 5m-1-13v13m-8 1c4 0 6 2 8 6 2-4 4-6 8-6" />
          </svg>
        </span>
        <span id="christmas-note-label" class="christmas-note__label">{{
          t('seasonal.christmas.noteLabel')
        }}</span>
        <span class="christmas-note__message">{{ t('seasonal.christmas.noteMessage') }}</span>
        <svg class="christmas-note__heart" viewBox="0 0 32 28" aria-hidden="true" focusable="false">
          <path
            d="M16 25 4.5 14.3C-2 8 2.8 1.5 8.6 2.2c3.4.4 5.4 2.5 7.4 5.3 2-2.8 4-4.9 7.4-5.3C29.2 1.5 34 8 27.5 14.3L16 25Z"
          />
        </svg>
      </aside>
    </div>
    <figcaption class="visually-hidden">{{ t('seasonal.christmas.artworkCaption') }}</figcaption>
  </figure>
</template>
