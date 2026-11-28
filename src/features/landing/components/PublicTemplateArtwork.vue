<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import { apiUrl } from '@/core/api.js'
import { useLocale } from '@/core/i18n.js'

const props = defineProps({
  template: { type: Object, required: true },
  variant: { type: String, default: 'catalog' },
})
const { t } = useLocale()
const sourceIndex = ref(0)
const viewerVisible = ref(false)
const openButton = ref(null)
const imageSources = computed(() => {
  const sources = []
  if (typeof props.template.cover?.url === 'string' && props.template.cover.url) {
    sources.push({ kind: 'cover', url: apiUrl(props.template.cover.url) })
  }
  const thumbnail = props.template.thumbnail
  if (thumbnail?.status === 'ready' && typeof thumbnail.url === 'string' && thumbnail.url) {
    sources.push({ kind: 'thumbnail', url: apiUrl(thumbnail.url) })
  }
  return sources
})
const activeSource = computed(() => imageSources.value[sourceIndex.value] || null)
const generating = computed(() =>
  ['queued', 'rendering'].includes(props.template.thumbnail?.status),
)
const busy = computed(() => Boolean(generating.value && !activeSource.value))

watch(imageSources, () => {
  sourceIndex.value = 0
  viewerVisible.value = false
})

function handleImageError(event) {
  if (event.target.getAttribute('src') !== activeSource.value?.url) return
  sourceIndex.value += 1
}

function openViewer() {
  if (!activeSource.value) return
  viewerVisible.value = true
}

async function restoreFocus() {
  await nextTick()
  openButton.value?.focus?.()
}
</script>

<template>
  <div
    :class="['public-template-artwork', `public-template-artwork--${variant}`]"
    :aria-busy="busy"
  >
    <button
      v-if="variant === 'detail' && activeSource"
      ref="openButton"
      class="public-template-artwork-trigger"
      type="button"
      :aria-label="t('Enlarge template image')"
      @click="openViewer"
    >
      <img
        :src="activeSource.url"
        :alt="template.name"
        :loading="variant === 'detail' ? 'eager' : 'lazy'"
        decoding="async"
        @error="handleImageError"
      />
    </button>
    <img
      v-else-if="activeSource"
      :src="activeSource.url"
      :alt="template.name"
      loading="lazy"
      decoding="async"
      @error="handleImageError"
    />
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

  <Dialog
    v-model:visible="viewerVisible"
    modal
    :close-on-escape="true"
    :header="t('Template image')"
    class="public-template-artwork-viewer"
    :style="{ width: 'min(760px, 94vw)' }"
    :breakpoints="{ '600px': '94vw' }"
    @after-hide="restoreFocus"
  >
    <img
      v-if="activeSource"
      class="public-template-artwork-viewer-image"
      :src="activeSource.url"
      :alt="template.name"
      decoding="async"
      @error="handleImageError"
    />
  </Dialog>
</template>

<style src="./public-template-artwork.css"></style>
