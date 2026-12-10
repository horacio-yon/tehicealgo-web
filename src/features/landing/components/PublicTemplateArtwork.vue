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
const artworkRoot = ref(null)
const viewerImage = ref(null)
const failedSources = ref(new Set())
const availableSources = computed(() => {
  const sources = []
  if (typeof props.template.cover?.url === 'string' && props.template.cover.url) {
    sources.push({ kind: 'cover', url: apiUrl(props.template.cover.url) })
  }
  const thumbnail = props.template.thumbnail
  if (thumbnail?.status === 'ready' && typeof thumbnail.url === 'string' && thumbnail.url) {
    sources.push({ kind: 'thumbnail', url: apiUrl(thumbnail.url) })
  }
  return sources.filter(
    (source, index) => sources.findIndex(({ url }) => url === source.url) === index,
  )
})
const imageSources = computed(() =>
  availableSources.value.filter(({ url }) => !failedSources.value.has(url)),
)
const activeSource = computed(() => imageSources.value[sourceIndex.value] || null)
const generating = computed(() =>
  ['queued', 'rendering'].includes(props.template.thumbnail?.status),
)
const busy = computed(() => Boolean(generating.value && !activeSource.value))

watch(availableSources, () => {
  failedSources.value = new Set()
  sourceIndex.value = 0
  viewerVisible.value = false
})

watch(
  viewerImage,
  async (element, _, onCleanup) => {
    if (!element || !globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches)
      return
    let disposed = false
    let motion
    onCleanup(() => {
      disposed = true
      motion?.revert()
    })
    const { gsap } = await import('gsap').catch(() => ({}))
    if (disposed || !gsap || !element.isConnected) return
    motion = gsap.matchMedia()
    motion.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(element, {
        scale: 0.98,
        opacity: 0.8,
        duration: 0.32,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      })
    })
  },
  { flush: 'post' },
)

function handleImageError(event) {
  const url = event.target.getAttribute('src')
  if (!url || failedSources.value.has(url)) return
  const activeUrl = activeSource.value?.url
  failedSources.value = new Set([...failedSources.value, url])
  const activeIndex = imageSources.value.findIndex((source) => source.url === activeUrl)
  sourceIndex.value =
    activeIndex < 0
      ? Math.min(sourceIndex.value, Math.max(0, imageSources.value.length - 1))
      : activeIndex
  if (!activeSource.value) viewerVisible.value = false
}

function openViewer() {
  if (!activeSource.value) return
  viewerVisible.value = true
}

async function restoreFocus() {
  await nextTick()
  ;(openButton.value || artworkRoot.value)?.focus?.({ preventScroll: true })
}
</script>

<template>
  <div
    ref="artworkRoot"
    :class="['public-template-artwork', `public-template-artwork--${variant}`]"
    :tabindex="variant === 'detail' ? -1 : undefined"
    :aria-busy="busy"
  >
    <button
      v-if="variant === 'detail' && activeSource"
      ref="openButton"
      class="public-template-artwork-trigger"
      type="button"
      :aria-label="t('Enlarge template image')"
      aria-haspopup="dialog"
      @click="openViewer"
    >
      <img
        :src="activeSource.url"
        :alt="template.name"
        :loading="variant === 'detail' ? 'eager' : 'lazy'"
        decoding="async"
        @error="handleImageError"
      />
      <span v-if="variant === 'detail'" class="public-template-artwork-zoom" aria-hidden="true">
        <i class="pi pi-search-plus"></i>
        {{ t('gift.detail.enlarge') }}
      </span>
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
    <slot name="badge" />
  </div>

  <div
    v-if="variant === 'detail' && imageSources.length > 1"
    class="public-template-artwork-gallery"
    role="group"
    :aria-label="t('gift.detail.gallery')"
  >
    <button
      v-for="(source, index) in imageSources"
      :key="source.url"
      type="button"
      :aria-label="t('gift.detail.gallery.' + source.kind)"
      :aria-pressed="index === sourceIndex"
      @click="sourceIndex = index"
    >
      <img :src="source.url" alt="" loading="lazy" decoding="async" @error="handleImageError" />
    </button>
  </div>

  <Dialog
    v-model:visible="viewerVisible"
    modal
    block-scroll
    :close-on-escape="true"
    :close-button-props="{ 'aria-label': t('Close') }"
    :header="t('Template image')"
    class="public-template-artwork-viewer"
    @after-hide="restoreFocus"
  >
    <img
      v-if="activeSource"
      ref="viewerImage"
      class="public-template-artwork-viewer-image"
      :src="activeSource.url"
      :alt="template.name"
      decoding="async"
      @error="handleImageError"
    />
  </Dialog>
</template>

<style src="./public-template-artwork.css"></style>
