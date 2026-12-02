<script setup>
import { computed, onBeforeUnmount, watchEffect } from 'vue'
import { useLocale } from '@/core/i18n.js'
import '@/features/landing/views/legal-documents.css'

const { t, locale } = useLocale()
const title = computed(() => t('legal.complaints.title'))
const previousDocumentTitle = document.title
watchEffect(() => {
  document.title = title.value
})
onBeforeUnmount(() => {
  document.title = previousDocumentTitle
})
</script>

<template>
  <main class="complaints-page public-container">
    <nav class="legal-breadcrumb" :aria-label="t('legal.breadcrumb')">
      <RouterLink to="/">{{ t('brand.name') }}</RouterLink>
      <i class="pi pi-angle-right" aria-hidden="true"></i>
      <span aria-current="page">{{ title }}</span>
    </nav>
    <header class="legal-heading">
      <span class="legal-heading-icon" aria-hidden="true"><i class="pi pi-book"></i></span>
      <div>
        <span class="public-eyebrow">{{ t('public.legal') }}</span>
        <h1>{{ title }}</h1>
        <p class="legal-intro">{{ t('legal.complaints.intro') }}</p>
        <p class="legal-updated">
          <span>{{ t('legal.lastUpdated') }}</span>
          <time datetime="2026-12-02">
            {{
              new Intl.DateTimeFormat(locale === 'es' ? 'es-PE' : 'en-US', {
                dateStyle: 'long',
              }).format(new Date('2026-12-02T12:00:00-05:00'))
            }}
          </time>
        </p>
      </div>
    </header>
    <aside class="legal-draft-notice complaints-status" role="status">
      <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
      <div>
        <strong>{{ t('legal.complaints.statusTitle') }}</strong>
        <p>{{ t('legal.complaints.statusBody') }}</p>
      </div>
    </aside>
    <section class="legal-section complaints-details" aria-labelledby="complaints-details-title">
      <h2 id="complaints-details-title">{{ t('legal.complaints.planTitle') }}</h2>
      <p>{{ t('legal.complaints.planBody') }}</p>
    </section>
  </main>
</template>
