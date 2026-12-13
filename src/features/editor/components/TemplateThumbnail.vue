<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { apiUrl } from '@/core/api.js'
import { useLocale } from '@/core/i18n.js'
import { guestService } from '@/shared/services/guest.js'
const props = defineProps({ thumbnail: Object, cover: Object, name: String })
const { t } = useLocale(),
  thumbnailFailed = ref(false),
  coverFailed = ref(false),
  guestCoverObjectUrl = ref('')
let coverRequest = 0
let coverController = null
const guestCoverPath = /^\/api\/v1\/guest\/projects\//
const thumbnailSource = computed(() =>
  props.thumbnail?.status === 'ready' && props.thumbnail.url && !thumbnailFailed.value
    ? apiUrl(props.thumbnail.url)
    : null,
)
const coverSource = computed(() =>
  props.cover?.url && !coverFailed.value
    ? guestCoverPath.test(props.cover.url)
      ? guestCoverObjectUrl.value || null
      : apiUrl(props.cover.url)
    : null,
)
const imageSource = computed(() => thumbnailSource.value || coverSource.value)
const generating = computed(() => ['queued', 'rendering'].includes(props.thumbnail?.status))
const unavailableMessage = computed(() =>
  t(
    props.thumbnail?.status === 'missing'
      ? 'Project content is not available yet.'
      : props.thumbnail?.status === 'unavailable'
        ? 'Thumbnail renderer is unavailable.'
        : 'Thumbnail is not available.',
  ),
)
watch(
  () => [props.thumbnail?.status, props.thumbnail?.url],
  () => (thumbnailFailed.value = false),
)
function releaseGuestCover() {
  if (!guestCoverObjectUrl.value) return
  URL.revokeObjectURL(guestCoverObjectUrl.value)
  guestCoverObjectUrl.value = ''
}

watch(
  () => [props.cover?.url, thumbnailSource.value],
  async ([url]) => {
    const request = ++coverRequest
    coverController?.abort()
    coverController = null
    releaseGuestCover()
    coverFailed.value = false
    if (!url || thumbnailSource.value || !guestCoverPath.test(url)) return

    const controller = new AbortController()
    coverController = controller
    try {
      const image = await guestService.templateCover(url, { signal: controller.signal })
      if (request !== coverRequest || controller.signal.aborted) return
      guestCoverObjectUrl.value = URL.createObjectURL(image)
    } catch {
      if (request === coverRequest && !controller.signal.aborted) coverFailed.value = true
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  coverController?.abort()
  releaseGuestCover()
})
function imageFailed() {
  if (thumbnailSource.value) thumbnailFailed.value = true
  else {
    coverFailed.value = true
    releaseGuestCover()
  }
}
</script>
<template>
  <div class="workspace-thumbnail" :aria-busy="generating">
    <img v-if="imageSource" :src="imageSource" :alt="name" loading="lazy" @error="imageFailed" />
    <div
      v-else
      class="thumbnail-unavailable"
      role="img"
      tabindex="0"
      :aria-label="unavailableMessage"
      :title="unavailableMessage"
    >
      <i class="pi pi-image" aria-hidden="true"></i>
    </div>
    <span v-if="generating" class="thumbnail-message" role="status">{{
      t('Generating thumbnail')
    }}</span>
  </div>
</template>
