<script setup>
import { ref } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { chapterDuration, useAuthScene } from '@/features/auth/components/useAuthScene.js'
import AuthGiftArtwork from './AuthGiftArtwork.vue'

const { t } = useLocale()
const stage = ref(null)
const progressTrack = ref(null)
const chapters = ['letter', 'gift', 'dedication', 'birthday', 'surprise']
const chapterTime = '0:' + String(chapterDuration).padStart(2, '0')
const { current, playing, finished, motionAvailable, next, togglePlayback } = useAuthScene(
  stage,
  chapters,
  progressTrack,
)
</script>

<template>
  <div class="auth-cinema">
    <div ref="stage" class="auth-art" aria-hidden="true">
      <div class="auth-art-glow" data-depth="10"></div>
      <div class="auth-cinema-orbit" data-depth="6"></div>
      <div
        v-for="(chapter, index) in chapters"
        :key="chapter"
        class="auth-chapter"
        :class="'auth-chapter--' + chapter"
        :data-chapter="chapter"
        :data-current="current === index ? '' : undefined"
      >
        <template v-if="chapter === 'letter'">
          <div class="auth-art-envelope">
            <div class="auth-art-flap" data-open></div>
          </div>
          <div class="auth-art-letter-parallax" data-depth="8">
            <div class="auth-art-letter" data-reveal>
              <div class="auth-art-letter-top">
                <span>{{ t('auth.art.label') }}</span>
              </div>
              <div class="auth-art-letter-rule"></div>
              <div class="auth-art-letter-copy">
                <span>{{ t('auth.art.eyebrow') }}</span>
                <strong>{{ t('auth.art.message') }}</strong>
              </div>
              <div class="auth-art-letter-signature">
                <span class="auth-art-signature-line"></span>
                <span>{{ t('auth.art.signature') }}</span>
              </div>
              <svg class="auth-art-spark" viewBox="0 0 40 40" fill="none">
                <path d="M20 2v36M2 20h36M7.3 7.3l25.4 25.4m0-25.4L7.3 32.7" />
                <circle cx="20" cy="20" r="4.2" />
              </svg>
            </div>
          </div>
          <div class="auth-art-envelope-front"></div>
          <div class="auth-art-sticker" data-glint>
            <svg viewBox="0 0 20 20" fill="none">
              <path d="m10 1 1.8 6.4L18 10l-6.2 2.6L10 19l-1.8-6.4L2 10l6.2-2.6L10 1Z" />
            </svg>
          </div>
        </template>
        <template v-else-if="chapter === 'gift'">
          <div class="auth-gift-stage" data-depth="6">
            <AuthGiftArtwork :message="t('auth.scene.gift.message')" />
          </div>
        </template>
        <template v-else-if="chapter === 'surprise'">
          <div class="auth-digital-print" data-depth="6">
            <div class="auth-digital-print-face" data-open>
              <span>{{ t('auth.art.label') }}</span>
              <strong>{{ t('auth.art.message') }}</strong>
            </div>
          </div>
          <div class="auth-digital-device" data-depth="13">
            <div class="auth-digital-screen" data-reveal>
              <svg class="auth-digital-botanical" viewBox="0 0 126 105" fill="none">
                <path
                  d="M63 103C52 74 45 62 18 43m45 60c-3-31 4-58 21-83M63 103c6-21 22-32 41-40M63 103c-4-30-13-54-23-70"
                  stroke="var(--public-callout-accent)"
                  stroke-width=".8"
                />
                <path
                  d="M56 77C35 71 27 63 31 57c4-7 18 4 25 20Zm11-17c-7-21-2-34 4-32 7 3 4 20-4 32Zm13 19c6-16 17-22 22-18 4 5-9 14-22 18Z"
                  fill="var(--public-callout-accent)"
                  opacity=".68"
                />
                <g stroke="var(--public-art-rose)" stroke-width=".7">
                  <path
                    d="M19 44c-13 1-16-9-9-13-7-8 0-14 7-7 6-9 15-3 11 5 10 0 11 8 3 11-1 8-10 11-12 4Z"
                  />
                  <path d="M40 34c-8-5-8-12-2-12 0-10 9-12 11-3 8-2 11 6 5 10-1 7-8 8-14 5Z" />
                  <path d="M84 22c-11-7-7-15 0-13 3-9 12-9 13 0 10-1 13 8 4 12-3 8-13 10-17 1Z" />
                  <path d="M104 64c-7-7-3-13 4-11 5-6 12-3 11 4 7 4 2 11-4 9-5 5-10 3-11-2Z" />
                </g>
                <path
                  d="M9 70h10m-5-5v10m94-39h9m-4.5-4.5v9M56 12h8m-4-4v8"
                  stroke="var(--public-callout-accent)"
                  stroke-opacity=".65"
                  stroke-width=".7"
                />
              </svg>
              <strong>{{ t('auth.scene.surprise.message') }}</strong>
            </div>
          </div>
        </template>
        <div v-else class="auth-scene-frame">
          <div v-if="chapter === 'dedication'" class="auth-dedication-crease" data-open></div>
          <div v-if="chapter === 'birthday'" class="auth-birthday-flame" data-glint></div>
          <div class="auth-scene-copy" data-reveal>
            <strong>{{ t('auth.scene.' + chapter + '.message') }}</strong>
          </div>
          <div v-if="chapter === 'birthday'" class="auth-birthday-candle"></div>
        </div>
        <span v-if="chapter !== 'letter'" class="auth-scene-glint" data-glint></span>
        <span
          v-if="chapter !== 'letter'"
          class="auth-scene-glint auth-scene-glint--small"
          data-glint
        ></span>
      </div>
    </div>
    <div class="auth-cinema-caption">
      <div class="auth-cinema-meta">
        <span class="auth-cinema-chapter">{{
          t('auth.scene.' + chapters[current] + '.title')
        }}</span>
        <span class="auth-cinema-count" aria-hidden="true"
          >{{ current + 1 }} / {{ chapters.length }}</span
        >
        <span class="auth-cinema-count">
          <span class="auth-visually-hidden">{{ t('auth.scene.duration') }}</span>
          {{ chapterTime }}
        </span>
      </div>
      <div class="auth-cinema-actions">
        <button v-if="motionAvailable" type="button" @click="togglePlayback">
          <i
            :class="playing ? 'pi pi-pause' : finished ? 'pi pi-replay' : 'pi pi-play'"
            aria-hidden="true"
          ></i>
          <span class="auth-visually-hidden">{{
            t(playing ? 'auth.scene.pause' : finished ? 'auth.scene.replay' : 'auth.scene.play')
          }}</span>
        </button>
        <button type="button" @click="next">
          <i class="pi pi-arrow-right" aria-hidden="true"></i>
          <span class="auth-visually-hidden">{{ t('auth.scene.next') }}</span>
        </button>
      </div>
      <div ref="progressTrack" class="auth-cinema-progress" aria-hidden="true">
        <span
          v-for="(chapter, index) in chapters"
          :key="chapter"
          :data-state="index < current ? 'done' : index === current ? 'active' : 'pending'"
        ></span>
      </div>
    </div>
  </div>
</template>

<style src="@/features/auth/components/auth-artwork.css"></style>
