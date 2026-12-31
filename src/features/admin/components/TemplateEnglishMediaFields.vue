<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useConfirm } from 'primevue/useconfirm'
import { useLocale } from '@/core/i18n.js'
import { apiUrl } from '@/core/api.js'
import { adminService } from '../services/admin.js'
import { createTemplateCoverContext } from '../services/templateCoverContext.js'

const props = defineProps({
  templateId: Number,
  cover: Object,
  videoUrl: String,
  videoFile: Object,
  removeVideo: Boolean,
  maxVideoBytes: Number,
  busy: Boolean,
  errors: { type: Array, default: () => [] },
})
const emit = defineEmits([
  'update:videoFile',
  'update:removeVideo',
  'coverChanged',
  'coverBusyChanged',
])
const { t } = useLocale()
const confirm = useConfirm()
const coverUrl = ref('')
const coverFile = ref(null)
const coverBlob = ref('')
const coverBusy = ref(false)
watch(coverBusy, (value) => emit('coverBusyChanged', value), { flush: 'sync' })
const coverError = ref('')
const videoError = ref('')
const videoBlob = ref('')
const status = ref('none')
const statusError = ref('')
const context = createTemplateCoverContext()
let videoRequest = 0
const displayedCover = computed(
  () => coverBlob.value || (coverUrl.value ? apiUrl(coverUrl.value) : ''),
)
const displayedVideo = computed(
  () =>
    videoBlob.value ||
    (!props.removeVideo && status.value === 'available' && props.videoUrl
      ? apiUrl(props.videoUrl)
      : ''),
)

function clearCover() {
  if (coverBlob.value) URL.revokeObjectURL(coverBlob.value)
  coverBlob.value = ''
  coverFile.value = null
}
watch(
  () => props.templateId,
  (id) => {
    context.activate(id)
    clearCover()
    coverBusy.value = false
    coverError.value = ''
    videoError.value = ''
  },
  { immediate: true },
)
watch(
  () => props.cover?.url,
  (url) => {
    coverUrl.value = url || ''
  },
  { immediate: true },
)
watch(
  () => props.videoFile,
  (file) => {
    if (videoBlob.value) URL.revokeObjectURL(videoBlob.value)
    videoBlob.value = file ? URL.createObjectURL(file) : ''
  },
)
async function checkVideo() {
  const request = ++videoRequest
  const id = props.templateId
  statusError.value = ''
  status.value = id ? 'checking' : 'none'
  if (!id) return
  try {
    const response = await adminService.previewVideoStatus(id, 'en')
    if (request !== videoRequest || id !== props.templateId) return
    status.value = response.data.status
  } catch (error) {
    if (request === videoRequest && id === props.templateId) {
      status.value = 'unavailable'
      statusError.value = error.message
    }
  }
}
watch(() => [props.templateId, props.videoUrl], checkVideo, { immediate: true })
function selectCover(event) {
  clearCover()
  coverError.value = ''
  const file = event.target.files?.[0]
  event.target.value = ''
  if (!file) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    coverError.value = 'Choose a JPEG, PNG, or WebP image.'
  } else if (file.size > 5 * 1024 * 1024) {
    coverError.value = 'Cover images must be 5 MiB or smaller.'
  } else {
    coverFile.value = file
    coverBlob.value = URL.createObjectURL(file)
  }
}
async function uploadCover() {
  if (!coverFile.value || coverBusy.value || !props.templateId) return
  const snapshot = context.capture()
  coverBusy.value = true
  coverError.value = ''
  const body = new FormData()
  body.append('cover', coverFile.value)
  await context.run(snapshot, () => adminService.uploadCover(snapshot.templateId, body, 'en'), {
    onSuccess: (response) => {
      coverUrl.value = response.data.cover_en?.url || ''
      clearCover()
      emit('coverChanged', response.data)
    },
    onError: (error) => {
      coverError.value = error.errors?.cover?.[0] || error.message
    },
    onFinally: () => {
      coverBusy.value = false
    },
  })
}
function removeCover() {
  if (coverFile.value) {
    clearCover()
    return
  }
  const snapshot = context.capture()
  confirm.require({
    header: t('Remove cover image?'),
    message: t('English cover image'),
    acceptLabel: t('Remove image'),
    rejectLabel: t('Cancel'),
    accept: async () => {
      if (!context.isCurrent(snapshot)) return
      coverBusy.value = true
      coverError.value = ''
      await context.run(snapshot, () => adminService.removeCover(snapshot.templateId, 'en'), {
        onSuccess: () => {
          coverUrl.value = ''
          emit('coverChanged', { cover_en: null })
        },
        onError: (error) => {
          coverError.value = error.message
        },
        onFinally: () => {
          coverBusy.value = false
        },
      })
    },
  })
}
function selectVideo(event) {
  const file = event.target.files?.[0]
  event.target.value = ''
  videoError.value = ''
  if (!file) return
  if (!/\.mp4$/i.test(file.name)) videoError.value = 'The preview video filename must end in .mp4.'
  else if (!props.maxVideoBytes) videoError.value = 'Could not load the video size limit.'
  else if (file.size > props.maxVideoBytes)
    videoError.value = 'The preview video exceeds the configured size limit.'
  else {
    emit('update:videoFile', file)
    emit('update:removeVideo', false)
  }
}
function cancelVideo() {
  emit('update:videoFile', null)
  emit('update:removeVideo', false)
  videoError.value = ''
}
onBeforeUnmount(() => {
  context.invalidate()
  emit('coverBusyChanged', false)
  videoRequest++
  clearCover()
  if (videoBlob.value) URL.revokeObjectURL(videoBlob.value)
})
</script>

<template>
  <section
    class="template-cover-field"
    :aria-busy="busy || coverBusy || status === 'checking'"
    data-testid="english-presentation-media"
  >
    <h3>{{ t('English cover image') }}</h3>
    <p class="field-help">
      {{
        t(
          'English presentation resources are optional. Each missing resource uses its Spanish counterpart in the catalog.',
        )
      }}
    </p>
    <Message v-if="!templateId" severity="secondary" :closable="false">{{
      t('Save the template details first to upload its cover image.')
    }}</Message>
    <template v-else>
      <p class="field-help">
        {{
          t(
            'JPEG, PNG, or WebP. Maximum 5 MiB, 3000 px per side, and 8 megapixels. A 4:3 image is recommended.',
          )
        }}
      </p>
      <div class="template-cover-workspace" :aria-busy="coverBusy">
        <div class="template-cover-preview">
          <img
            v-if="displayedCover"
            :src="displayedCover"
            :alt="t('English cover image')"
            @error="coverError = 'Cover preview unavailable'"
          />
          <span v-else>{{ t('No English cover image') }}</span>
        </div>
        <div class="template-cover-controls">
          <label for="template-cover-file-en">{{ t('English cover image') }}</label>
          <input
            id="template-cover-file-en"
            type="file"
            accept="image/jpeg,image/png,image/webp"
            :disabled="busy || coverBusy"
            @change="selectCover"
          />
          <Button
            data-testid="upload-cover-en"
            type="button"
            :label="t(coverUrl ? 'Replace cover image' : 'Upload cover image')"
            :disabled="!coverFile || busy || coverBusy"
            :loading="coverBusy"
            @click="uploadCover"
          />
          <Button
            v-if="coverUrl || coverFile"
            data-testid="remove-cover-en"
            type="button"
            severity="danger"
            :label="t(coverFile ? 'Cancel image selection' : 'Remove cover image')"
            :disabled="busy || coverBusy"
            @click="removeCover"
          />
        </div>
      </div>
      <Message v-if="coverError" severity="error" :closable="false">{{ t(coverError) }}</Message>
    </template>
    <h3>{{ t('English walkthrough video') }}</h3>
    <p class="field-help">
      {{ t('Preview video changes are applied when you save the template.') }}
    </p>
    <div class="template-preview-video-workspace">
      <div class="template-preview-video-frame">
        <video
          v-if="displayedVideo"
          :key="displayedVideo"
          :src="displayedVideo"
          controls
          playsinline
          preload="none"
          :aria-label="t('English walkthrough video')"
          @error="videoError = 'Could not play preview video.'"
        />
        <span v-else>{{ t('No English walkthrough video') }}</span>
      </div>
      <div class="template-preview-video-controls">
        <label for="template-preview-video-file-en">{{ t('English walkthrough video') }}</label>
        <input
          id="template-preview-video-file-en"
          type="file"
          accept="video/mp4,.mp4"
          :disabled="busy || !maxVideoBytes"
          @change="selectVideo"
        />
        <small v-if="videoFile">{{ videoFile.name }}</small>
        <Button
          v-if="videoFile || removeVideo"
          type="button"
          :label="t('Cancel')"
          :disabled="busy"
          @click="cancelVideo"
        />
        <Button
          v-else-if="videoUrl || status === 'missing'"
          type="button"
          :label="t('Remove preview video')"
          severity="danger"
          :disabled="busy"
          @click="emit('update:removeVideo', true)"
        />
      </div>
    </div>
    <Message v-if="removeVideo" severity="secondary" :closable="false">{{
      t('Preview video changes are applied when you save the template.')
    }}</Message>
    <Message v-if="statusError" severity="warn" :closable="false">
      {{ t(statusError) }}
      <Button type="button" :label="t('Try again')" :disabled="busy" @click="checkVideo" />
    </Message>
    <Message v-if="status === 'missing'" severity="warn" :closable="false">{{
      t('Saved preview video is missing from storage.')
    }}</Message>
    <Message v-if="videoError || errors.length" severity="error" :closable="false">{{
      t(videoError || errors[0])
    }}</Message>
  </section>
</template>
