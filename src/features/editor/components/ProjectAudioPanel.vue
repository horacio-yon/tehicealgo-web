<script setup>
import { computed, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useLocale } from '@/core/i18n.js'
import { workspaceService } from '@/shared/services/workspace.js'
import ProjectMusicAddonCheckout from './ProjectMusicAddonCheckout.vue'

const props = defineProps({
  projectId: { type: [Number, String], required: true },
  templateId: { type: [Number, String], default: null },
  track: { type: Object, default: null },
  maxSizeMb: { type: Number, default: 0 },
  canUpload: { type: Boolean, default: false },
  canPlay: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false },
  disabled: { type: Boolean, default: false },
  uploading: { type: Boolean, default: false },
  progress: { type: Number, default: 0 },
  idPrefix: { type: String, default: 'audio' },
  showAddonCheckout: { type: Boolean, default: false },
})
const emit = defineEmits(['upload', 'remove', 'music-addon-confirmed'])
const { t } = useLocale()
const fileInput = ref(null)
const selectedFile = ref(null)
const rightsAccepted = ref(false)
const addonState = ref({ loading: true, eligible: false, error: false })
const uploadDisabled = computed(
  () =>
    props.disabled ||
    props.uploading ||
    !props.canUpload ||
    !selectedFile.value ||
    !rightsAccepted.value,
)

function selectFile(event) {
  selectedFile.value = event.target.files?.[0] || null
  rightsAccepted.value = false
}

function upload() {
  if (uploadDisabled.value) return
  emit('upload', { file: selectedFile.value, rightsAccepted: rightsAccepted.value })
}

watch(
  () => props.track?.id,
  () => {
    selectedFile.value = null
    rightsAccepted.value = false
    if (fileInput.value) fileInput.value.value = ''
  },
)
</script>

<template>
  <section class="project-audio-panel" :aria-labelledby="idPrefix + '-heading'">
    <div class="project-audio-heading">
      <div>
        <h3 :id="idPrefix + '-heading'">{{ t('Dedication music') }}</h3>
        <p v-if="maxSizeMb > 0">
          {{ t('One MP3 per dedication, up to {size} MiB.', { size: maxSizeMb }) }}
        </p>
      </div>
      <i class="pi pi-volume-up" aria-hidden="true"></i>
    </div>

    <Message
      v-if="
        !canUpload &&
        !track &&
        (!showAddonCheckout || (!addonState.loading && !addonState.eligible && !addonState.error))
      "
      severity="secondary"
      :closable="false"
    >
      {{ t('Music upload is not available for this project.') }}
    </Message>

    <ProjectMusicAddonCheckout
      v-if="showAddonCheckout && !canUpload && !track && templateId"
      :project-id="Number(projectId)"
      :template-id="Number(templateId)"
      @availability="addonState = $event"
      @confirmed="emit('music-addon-confirmed', $event)"
    />

    <div v-if="track" class="project-audio-track">
      <span class="project-audio-name">{{ track.name }}</span>
      <audio
        v-if="canPlay"
        controls
        preload="none"
        :src="workspaceService.projectAudioUrl(projectId)"
        :aria-label="t('Listen to the uploaded dedication audio')"
      ></audio>
      <Button
        v-if="canDelete"
        :label="t('Remove MP3')"
        icon="pi pi-trash"
        severity="danger"
        text
        size="small"
        :disabled="disabled || uploading"
        @click="emit('remove')"
      />
    </div>

    <div v-if="canUpload" class="project-audio-upload">
      <label :for="idPrefix + '-file'">{{ t(track ? 'Replace MP3' : 'Choose an MP3') }}</label>
      <input
        :id="idPrefix + '-file'"
        ref="fileInput"
        type="file"
        accept=".mp3,audio/mpeg"
        :disabled="disabled || uploading"
        @change="selectFile"
      />
      <span v-if="selectedFile" class="project-audio-name">{{ selectedFile.name }}</span>
      <label class="project-audio-rights">
        <input v-model="rightsAccepted" type="checkbox" :disabled="disabled || uploading" />
        <span>{{ t('I have the rights to upload and share this audio.') }}</span>
      </label>
      <progress
        v-if="uploading"
        class="project-audio-progress"
        :value="progress"
        max="100"
        :aria-label="t('MP3 upload progress')"
      ></progress>
      <Button
        :label="t('Upload MP3')"
        icon="pi pi-upload"
        :loading="uploading"
        :disabled="uploadDisabled"
        @click="upload"
      />
    </div>
  </section>
</template>
