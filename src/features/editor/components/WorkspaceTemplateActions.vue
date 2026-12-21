<script setup>
import Button from 'primevue/button'
import { useLocale } from '@/core/i18n.js'
const props = defineProps({ item: Object, project: Boolean, busy: Boolean, compact: Boolean })
defineEmits(['edit', 'preview', 'publish', 'download', 'unpublish', 'access'])
const { t } = useLocale()
function accessReason() {
  if (!props.item.rights.content_ready) {
    return t('Template content is not ready.')
  }

  return props.item.rights.purchased
    ? t('Your verified purchase does not include customization.')
    : t('Customization is not included in your current access.')
}
</script>
<template>
  <div class="workspace-card-actions">
    <Button
      v-if="item.rights.customize"
      icon="pi pi-pencil"
      :label="
        compact ? undefined : t(project ? 'Edit' : item.project_id ? 'Open project' : 'Customize')
      "
      :aria-label="t('Edit') + ': ' + item.name"
      :title="t('Edit')"
      size="small"
      :text="compact"
      :rounded="compact"
      :disabled="busy"
      @click="$emit('edit')"
    />
    <Button
      v-else-if="project"
      icon="pi pi-folder-open"
      :label="compact ? undefined : t('Open project')"
      :aria-label="t('Open project')"
      :title="t('Open project')"
      severity="secondary"
      :text="compact"
      :rounded="compact"
      :disabled="busy"
      @click="$emit('edit')"
    />
    <Button
      v-if="item.rights.preview || (!project && item.is_premium)"
      icon="pi pi-eye"
      text
      rounded
      severity="secondary"
      :aria-label="t('Preview') + ': ' + item.name"
      :title="t('Preview')"
      :disabled="busy"
      @click="$emit('preview')"
    />
    <Button
      v-if="item.rights.publish"
      icon="pi pi-globe"
      text
      rounded
      severity="secondary"
      :aria-label="t('Publish') + ': ' + item.name"
      :title="t('Publish')"
      :disabled="busy"
      @click="$emit('publish')"
    />
    <Button
      v-if="item.rights.download"
      icon="pi pi-download"
      text
      rounded
      severity="secondary"
      :aria-label="t('Download') + ': ' + item.name"
      :title="t('Download')"
      :disabled="busy"
      @click="$emit('download')"
    />
    <Button
      v-if="project && item.publication?.active"
      icon="pi pi-pause"
      text
      rounded
      severity="warn"
      :aria-label="t('Unpublish') + ': ' + item.name"
      :title="t('Unpublish')"
      :disabled="busy"
      @click="$emit('unpublish')"
    />
    <Button
      v-if="item.is_premium && !item.rights.customize"
      icon="pi pi-lock"
      text
      rounded
      severity="secondary"
      :aria-label="t('Access options') + ': ' + item.name + '. ' + accessReason()"
      :title="accessReason()"
      :disabled="busy"
      @click="$emit('access')"
    />
    <span v-if="!item.rights.content_ready" class="field-help">
      {{ t('Content pending') }}
    </span>
  </div>
</template>
