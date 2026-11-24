<script setup>
import { computed, ref, watch } from 'vue'
import Skeleton from 'primevue/skeleton'
import { apiUrl } from '../services/api.js'
import { useLocale } from '../i18n.js'
const props = defineProps({ thumbnail: Object, name: String })
const { t } = useLocale(),
  failed = ref(false)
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
  () => props.thumbnail?.url,
  () => {
    failed.value = false
  },
)
</script>
<template>
  <div class="workspace-thumbnail" :aria-busy="['queued', 'rendering'].includes(thumbnail?.status)">
    <img
      v-if="thumbnail?.status === 'ready' && thumbnail.url && !failed"
      :src="apiUrl(thumbnail.url)"
      :alt="name"
      loading="lazy"
      @error="failed = true"
    />
    <template v-else-if="['queued', 'rendering'].includes(thumbnail?.status)">
      <Skeleton width="100%" height="100%" border-radius="0" />
      <span class="thumbnail-message" role="status">{{ t('Generating thumbnail') }}</span>
    </template>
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
  </div>
</template>
