<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watchEffect } from 'vue'
import { messages, useLocale } from '@/core/i18n.js'
import { legalDocuments } from '../legal/legalDocuments.js'
import CookieInventoryTable from './CookieInventoryTable.vue'
import '@/features/landing/views/legal-documents.css'

const props = defineProps({
  documentType: { type: String, required: true },
})

const { t, locale } = useLocale()
const documentData = computed(() => legalDocuments[props.documentType])
const sections = computed(() => documentData.value?.sections || [])
const activeSection = ref('')
const mobileIndex = ref(null)
const lastUpdated = new Date('2026-12-02T12:00:00-05:00')
const updatedDate = computed(() =>
  new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'long',
    timeZone: 'America/Lima',
  }).format(lastUpdated),
)
const previousDocumentTitle = typeof document === 'undefined' ? null : document.title

function textList(key) {
  if (!key) return []
  const value = messages[locale.value]?.[key] ?? messages.en[key]
  return Array.isArray(value) ? value : value ? [value] : []
}

function updateActiveSection() {
  const marker = window.scrollY + Math.max(150, window.innerHeight * 0.24)
  let current = sections.value[0]?.id || ''

  for (const section of sections.value) {
    const element = document.getElementById(section.id)
    if (element && element.getBoundingClientRect().top + window.scrollY <= marker) {
      current = section.id
    }
  }

  activeSection.value = current
}

function followAnchor() {
  if (mobileIndex.value) mobileIndex.value.open = false
}

watchEffect(() => {
  if (typeof document !== 'undefined' && documentData.value) {
    document.title = t(documentData.value.documentTitleKey)
  }
})

onMounted(() => {
  updateActiveSection()
  window.addEventListener('scroll', updateActiveSection, { passive: true })
})

onBeforeUnmount(() => {
  window.removeEventListener('scroll', updateActiveSection)
  if (previousDocumentTitle !== null) document.title = previousDocumentTitle
})
</script>

<template>
  <article v-if="documentData" class="legal-page public-container">
    <nav class="legal-breadcrumb" :aria-label="t('legal.breadcrumb')">
      <RouterLink to="/">{{ t('brand.name') }}</RouterLink>
      <i class="pi pi-angle-right" aria-hidden="true"></i>
      <span aria-current="page">{{ t(documentData.titleKey) }}</span>
    </nav>

    <header class="legal-heading">
      <span class="legal-heading-icon" aria-hidden="true"><i :class="documentData.icon"></i></span>
      <div>
        <h1>
          {{ t(documentData.headingPrefixKey) }}
          <em>{{ t(documentData.headingEmphasisKey) }}</em>
        </h1>
        <p class="legal-intro">{{ t(documentData.introKey) }}</p>
      </div>
    </header>

    <aside class="legal-draft-notice" role="note">
      <i class="pi pi-info-circle" aria-hidden="true"></i>
      <div>
        <strong>{{ t('legal.draftLabel') }}</strong>
        <p>{{ t('legal.draftNotice') }}</p>
        <template v-if="documentData.pendingItemsKey">
          <strong class="legal-draft-pending-title">{{ t(documentData.pendingTitleKey) }}</strong>
          <ul class="legal-draft-pending-list">
            <li v-for="(item, index) in textList(documentData.pendingItemsKey)" :key="index">
              {{ item }}
            </li>
          </ul>
        </template>
      </div>
    </aside>

    <details ref="mobileIndex" class="legal-toc-mobile">
      <summary>{{ t('legal.contents') }}</summary>
      <nav :aria-label="t('legal.contents')">
        <a
          v-for="section in sections"
          :key="section.id"
          :href="`#${section.id}`"
          :aria-current="activeSection === section.id ? 'location' : undefined"
          @click="followAnchor"
        >
          {{ t(section.titleKey) }}
        </a>
      </nav>
    </details>

    <div class="legal-document-grid">
      <aside class="legal-toc-desktop">
        <nav :aria-label="t('legal.contents')">
          <span>{{ t('legal.contents') }}</span>
          <a
            v-for="section in sections"
            :key="section.id"
            :href="`#${section.id}`"
            :aria-current="activeSection === section.id ? 'location' : undefined"
          >
            {{ t(section.titleKey) }}
          </a>
        </nav>
      </aside>

      <div class="legal-document-body">
        <p class="legal-updated">
          <span>{{ t('legal.lastUpdated') }}</span>
          <time datetime="2026-12-02">{{ updatedDate }}</time>
        </p>
        <section
          v-for="section in sections"
          :id="section.id"
          :key="section.id"
          class="legal-section"
          :aria-labelledby="`${section.id}-title`"
        >
          <h2 :id="`${section.id}-title`">{{ t(section.titleKey) }}</h2>
          <p v-for="(paragraph, index) in textList(section.paragraphsKey)" :key="index">
            {{ paragraph }}
          </p>
          <ul v-if="section.listKey">
            <li v-for="(item, index) in textList(section.listKey)" :key="index">{{ item }}</li>
          </ul>
          <ul v-if="section.secondListKey">
            <li v-for="(item, index) in textList(section.secondListKey)" :key="index">
              {{ item }}
            </li>
          </ul>
          <CookieInventoryTable v-if="section.inventory" />
        </section>

        <nav
          v-if="documentData.related?.length"
          class="legal-related"
          :aria-label="t('legal.related.title')"
        >
          <span>{{ t('legal.related.title') }}</span>
          <RouterLink v-for="link in documentData.related" :key="link.to" :to="link.to">
            {{ t(link.labelKey) }}
          </RouterLink>
        </nav>
      </div>
    </div>
  </article>
</template>
