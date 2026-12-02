<script setup>
import { useLocale } from '@/core/i18n.js'

defineProps({
  size: {
    type: String,
    default: 'medium',
    validator: (value) => ['small', 'medium', 'large', 'icon'].includes(value),
  },
})

const { t } = useLocale()
const marks = import.meta.env.BASE_URL + 'brand-marks.svg'
</script>

<template>
  <span class="brand-logo" :class="'brand-logo--' + size" role="img" :aria-label="t('brand.name')">
    <span v-if="size !== 'icon'" class="brand-logo-wordmark" aria-hidden="true">
      Te hice
      <em>
        algo
        <svg viewBox="0 0 100 12" preserveAspectRatio="none" focusable="false">
          <use :href="marks + '#smile'" />
        </svg>
      </em>
    </span>
    <span class="brand-logo-gift brand-glass" aria-hidden="true">
      <svg viewBox="0 0 28 28" focusable="false"><use :href="marks + '#gift'" /></svg>
    </span>
  </span>
</template>
