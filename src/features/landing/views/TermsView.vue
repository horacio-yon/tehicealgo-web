<script setup>
import { onUnmounted, watchEffect } from 'vue'
import { useLocale } from '@/core/i18n.js'

const { t } = useLocale()
const previousDocumentTitle = typeof document === 'undefined' ? null : document.title
watchEffect(() => {
  if (typeof document !== 'undefined') document.title = t('terms.documentTitle')
})
onUnmounted(() => {
  if (previousDocumentTitle !== null) document.title = previousDocumentTitle
})
const providerFields = [
  ['terms.provider.company', 'terms.provider.pending'],
  ['terms.provider.taxId', 'terms.provider.pending'],
  ['terms.provider.address', 'terms.provider.pending'],
  ['terms.provider.contact', 'terms.provider.pending'],
]
const sections = [
  { title: 'terms.service.title', body: 'terms.service.body' },
  { title: 'terms.offers.title', body: 'terms.offers.body' },
  { title: 'terms.account.title', body: 'terms.account.body' },
  { title: 'terms.access.title', body: 'terms.access.body' },
  { title: 'terms.purchase.title', body: 'terms.purchase.body' },
  { title: 'terms.changes.title', body: 'terms.changes.body' },
  { title: 'terms.content.title', body: 'terms.content.body' },
  { title: 'terms.support.title', body: 'terms.support.body' },
  { title: 'terms.privacy.title', body: 'terms.privacy.body' },
  { title: 'terms.acceptance.title', body: 'terms.acceptance.body' },
  { title: 'terms.version.title', body: 'terms.version.body' },
]
const pendingItems = [
  'terms.pending.provider',
  'terms.pending.offer',
  'terms.pending.account',
  'terms.pending.access',
  'terms.pending.payment',
  'terms.pending.refunds',
  'terms.pending.content',
  'terms.pending.complaints',
  'terms.pending.privacy',
  'terms.pending.version',
  'terms.pending.review',
]
</script>

<template>
  <article class="terms-page">
    <header class="terms-heading">
      <span class="public-eyebrow">{{ t('public.legal') }}</span>
      <h1>{{ t('terms.title') }}</h1>
      <p class="terms-intro">{{ t('terms.intro') }}</p>
    </header>

    <aside class="terms-draft-notice" role="note">
      <i class="pi pi-info-circle" aria-hidden="true"></i>
      <div>
        <strong>{{ t('terms.draftLabel') }}</strong>
        <p>{{ t('terms.draftNotice') }}</p>
        <p class="terms-pending-title">{{ t('terms.pendingTitle') }}</p>
        <ul class="terms-pending-list">
          <li v-for="item in pendingItems" :key="item">{{ t(item) }}</li>
        </ul>
      </div>
    </aside>

    <section class="terms-section" aria-labelledby="terms-provider-title">
      <h2 id="terms-provider-title">{{ t('terms.provider.title') }}</h2>
      <p>{{ t('terms.provider.body') }}</p>
      <dl class="terms-provider-fields">
        <div v-for="[label, value] in providerFields" :key="label">
          <dt>{{ t(label) }}</dt>
          <dd>{{ t(value) }}</dd>
        </div>
      </dl>
    </section>

    <section v-for="section in sections" :key="section.title" class="terms-section">
      <h2>{{ t(section.title) }}</h2>
      <p v-for="paragraph in t(section.body).split('\n\n')" :key="paragraph">
        {{ paragraph }}
      </p>
    </section>
  </article>
</template>

<style>
.terms-page {
  width: min(100% - 2 * var(--public-gutter), 880px);
  margin-inline: auto;
  padding-block: clamp(44px, 7vw, 88px) clamp(64px, 8vw, 104px);
  overflow-wrap: anywhere;
}

.terms-heading {
  max-width: 740px;
  margin-bottom: 34px;
}

.terms-heading h1 {
  margin: 20px 0 16px;
  color: var(--public-text);
  font: 500 clamp(42px, 7vw, 70px) / 1.06 var(--public-display-font);
  letter-spacing: -0.035em;
  text-wrap: balance;
}

.terms-intro,
.terms-section p,
.terms-draft-notice p {
  color: var(--public-muted);
  font-size: 16px;
  line-height: 1.75;
}

.terms-draft-notice .terms-pending-title {
  margin-top: 15px;
  color: var(--public-text);
  font-size: 14px;
  font-weight: 650;
}

.terms-pending-list {
  display: grid;
  gap: 7px;
  margin: 7px 0 0;
  padding-inline-start: 20px;
  color: var(--public-muted);
  font-size: 14px;
  line-height: 1.55;
}

.terms-draft-notice {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 14px;
  margin-block: 28px 48px;
  padding: 20px 22px;
  border: 1px solid var(--public-border);
  border-inline-start: 4px solid var(--public-callout-accent);
  border-radius: 12px;
  background: color-mix(in srgb, var(--public-soft) 64%, var(--public-surface));
}

.terms-draft-notice > i {
  margin-top: 3px;
  color: var(--public-accent);
  font-size: 19px;
}

.terms-draft-notice strong {
  color: var(--public-text);
  font-size: 15px;
}

.terms-draft-notice p {
  margin: 6px 0 0;
  font-size: 14px;
}

.terms-section {
  padding-block: 30px;
  border-top: 1px solid var(--public-border);
}

.terms-section h2 {
  margin: 0 0 12px;
  color: var(--public-text);
  font: 500 26px / 1.25 var(--public-display-font);
  text-wrap: balance;
}

.terms-section p {
  margin: 10px 0;
}

.terms-provider-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 20px 0 0;
}

.terms-provider-fields > div {
  min-width: 0;
  padding: 14px 16px;
  border: 1px solid var(--public-border);
  border-radius: 10px;
  background: var(--public-surface);
}

.terms-provider-fields dt {
  color: var(--public-muted);
  font-size: 12px;
  font-weight: 650;
}

.terms-provider-fields dd {
  margin: 6px 0 0;
  color: var(--public-text);
  font-size: 15px;
}

@media (max-width: 560px) {
  .terms-heading h1 {
    font-size: clamp(38px, 11vw, 52px);
  }

  .terms-provider-fields {
    grid-template-columns: minmax(0, 1fr);
  }

  .terms-draft-notice {
    padding: 17px;
  }
}
</style>
