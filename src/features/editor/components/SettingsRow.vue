<script setup>
import { useLocale } from '@/core/i18n.js'

defineProps({
  title: { type: String, required: true },
  description: { type: String, default: '' },
})

const { t } = useLocale()
</script>

<template>
  <div class="settings-row">
    <div class="settings-row-copy">
      <strong>{{ t(title) }}</strong>
      <p v-if="description">{{ t(description) }}</p>
    </div>
    <div class="settings-row-control">
      <slot />
    </div>
  </div>
</template>
