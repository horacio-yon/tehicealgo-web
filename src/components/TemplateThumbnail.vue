<script setup>
import { ref, watch } from 'vue'
import Skeleton from 'primevue/skeleton'
import { apiUrl } from '../services/api.js'
import { useLocale } from '../i18n.js'
const props = defineProps({ thumbnail: Object, name: String })
const { t } = useLocale(), failed = ref(false)
watch(() => props.thumbnail?.url, () => { failed.value = false })
</script>
<template><div class="workspace-thumbnail" :aria-busy="['queued','rendering'].includes(thumbnail?.status)"><img v-if="thumbnail?.status === 'ready' && thumbnail.url && !failed" :src="apiUrl(thumbnail.url)" :alt="name" loading="lazy" @error="failed = true"><template v-else-if="['queued','rendering'].includes(thumbnail?.status)"><Skeleton width="100%" height="100%" border-radius="0" /><span class="thumbnail-message" role="status">{{ t('Generating thumbnail') }}</span></template><div v-else class="thumbnail-unavailable"><i class="pi pi-image" aria-hidden="true"></i><span>{{ t(thumbnail?.status === 'missing' ? 'Project content is not available yet.' : thumbnail?.status === 'unavailable' ? 'Thumbnail renderer is unavailable.' : 'Thumbnail is not available.') }}</span></div></div></template>
