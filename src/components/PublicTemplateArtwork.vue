<script setup>
import { computed, ref, watch } from 'vue'
import { apiUrl } from '../services/api.js'
import { useLocale } from '../i18n.js'

const props = defineProps({
  template: { type: Object, required: true },
  variant: { type: String, default: 'catalog' },
})
const { t } = useLocale()
const failed = ref(false)
const generating = computed(() =>
  ['queued', 'rendering'].includes(props.template.thumbnail?.status),
)
const thumbnailUrl = computed(() => {
  const thumbnail = props.template.thumbnail
  if (thumbnail?.status !== 'ready' || typeof thumbnail.url !== 'string' || !thumbnail.url) {
    return ''
  }
  return apiUrl(thumbnail.url)
})

watch(thumbnailUrl, () => {
  failed.value = false
})
</script>

<template>
  <div
    :class="['public-template-artwork', `public-template-artwork--${variant}`]"
    :aria-busy="
      Boolean(template.thumbnail && ['queued', 'rendering'].includes(template.thumbnail.status))
    "
  >
    <img
      v-if="thumbnailUrl && !failed"
      :src="thumbnailUrl"
      :alt="template.name"
      loading="lazy"
      @error="failed = true"
    />
    <div v-else-if="generating" class="public-template-artwork-state" role="status">
      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
      <span>{{ t('Generating thumbnail') }}</span>
    </div>
    <div
      v-else
      class="public-template-artwork-fallback"
      role="img"
      :aria-label="t('gifts.fallback')"
    >
      <div class="public-template-artwork-meta">
        <span>{{ template.category?.public_name || t('gifts.gift') }}</span>
        <i class="pi pi-image" aria-hidden="true"></i>
      </div>
      <div class="public-template-artwork-copy">
        <small>{{ t('gifts.fallback') }}</small>
        <strong>{{ template.name }}</strong>
      </div>
    </div>
  </div>
</template>

<style src="./public-template-artwork.css"></style>
