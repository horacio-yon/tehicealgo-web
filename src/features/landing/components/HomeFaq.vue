<script setup>
import Accordion from 'primevue/accordion'
import AccordionContent from 'primevue/accordioncontent'
import AccordionHeader from 'primevue/accordionheader'
import AccordionPanel from 'primevue/accordionpanel'
import { useLocale } from '@/core/i18n.js'
import HomeFaqArtwork from './HomeFaqArtwork.vue'

defineProps({ christmasActive: { type: Boolean, default: false } })

const { t } = useLocale()
const copy = (key) => t('gifts.faq.' + key)
const topics = ['gift', 'plan', 'personalize', 'share', 'download', 'payment']
const contentParts = {
  root: { class: 'home-faq__content' },
  contentWrapper: { class: 'home-faq__collapse' },
}
</script>

<template>
  <section
    class="home-faq public-container"
    :class="{ 'home-faq--christmas': christmasActive }"
    aria-labelledby="home-faq-title"
  >
    <div class="home-faq__intro">
      <span class="gift-kicker">{{ copy('label') }}</span>
      <h2 id="home-faq-title">
        {{ copy('title') }} <em>{{ copy('accent') }}</em>
      </h2>
      <p>{{ copy('intro') }}</p>
    </div>

    <div class="home-faq__questions">
      <Accordion class="home-faq__accordion" :value="topics[0]" unstyled>
        <AccordionPanel v-for="topic in topics" :key="topic" :value="topic" class="home-faq__panel">
          <h3 class="home-faq__heading">
            <AccordionHeader class="home-faq__question">
              {{ copy(topic + '.question') }}
              <template #toggleicon>
                <span class="home-faq__toggle" aria-hidden="true">
                  <svg viewBox="0 0 16 16" fill="none" focusable="false">
                    <path d="M4 8h8" />
                    <path class="home-faq__toggle-stem" d="M8 4v8" />
                  </svg>
                </span>
              </template>
            </AccordionHeader>
          </h3>
          <AccordionContent :pt="contentParts">
            <p class="home-faq__answer">{{ copy(topic + '.answer') }}</p>
          </AccordionContent>
        </AccordionPanel>
      </Accordion>
      <p class="home-faq__note">
        <i class="pi pi-info-circle" aria-hidden="true"></i>
        {{ copy('note') }}
      </p>
    </div>

    <HomeFaqArtwork :christmas-active="christmasActive" />
  </section>
</template>

<style src="./home-faq.css"></style>
