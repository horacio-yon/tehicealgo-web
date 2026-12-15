<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router'
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import Drawer from 'primevue/drawer'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import Skeleton from 'primevue/skeleton'
import Toast from 'primevue/toast'
import ConfirmDialog from 'primevue/confirmdialog'
import { useToast } from 'primevue/usetoast'
import { useConfirm } from 'primevue/useconfirm'
import ProjectAudioPanel from '@/features/editor/components/ProjectAudioPanel.vue'
import EditorProperties from '@/features/editor/components/EditorProperties.vue'
import PublicationDialog from '@/features/editor/components/PublicationDialog.vue'
import { audioDraftStatus } from '@/features/editor/audioDrafts.js'
import { useLocale } from '@/core/i18n.js'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import { useTheme } from '@/core/theme.js'
import { consumeCheckoutConfirmation, pricingPath } from '@/shared/services/checkout.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { workspaceService, isolatedPreviewUrl } from '@/shared/services/workspace.js'
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme(),
  route = useRoute(),
  router = useRouter(),
  workspace = useWorkspaceStore(),
  toast = useToast(),
  confirm = useConfirm()
const project = ref(null),
  loading = ref(true),
  busy = ref(false),
  audioUploading = ref(false),
  audioProgress = ref(0),
  error = ref(''),
  validationErrors = ref({}),
  previewError = ref(''),
  previewUrl = ref(''),
  hasNewerVersion = ref(false),
  upgradingVersion = ref(false),
  previewLoading = ref(false),
  frameLoading = ref(false),
  iframe = ref(),
  device = ref('desktop'),
  selected = ref(''),
  propertiesOpen = ref(false),
  mobileViewport = ref(false),
  publicationOpen = ref(false),
  conflict = ref(false)
const paymentConfirmation = ref(null)
const form = reactive({ name: '', overrides: {} }),
  baseline = ref('')
const audioState = reactive({})
const audioDrafts = computed(() =>
  audioDraftStatus(project.value?.editable_schema, form.overrides, audioState),
)
const invalidAudioDraft = computed(() => audioDrafts.value.invalid)
const dirty = computed(
  () => !!project.value && (JSON.stringify(form) !== baseline.value || audioDrafts.value.dirty),
)
const viewportStyle = computed(() => ({
  width: device.value === 'mobile' ? '390px' : device.value === 'tablet' ? '768px' : '100%',
  maxWidth: '100%',
}))
let hydrating = false,
  previewSequence = 0,
  loadSequence = 0,
  debounce,
  refreshTimer,
  closed = false
const payload = () => ({
  name: form.name,
  overrides: Object.fromEntries(
    Object.entries(form.overrides).filter(([key]) =>
      project.value.editable_schema.some((field) => field.key === key),
    ),
  ),
  expected_revision: project.value.last_revision,
})
async function hydrate(record) {
  hydrating = true
  const fallbackSchema = Array.isArray(project.value?.editable_schema)
    ? project.value.editable_schema
    : []
  project.value = {
    ...record,
    editable_schema: Array.isArray(record.editable_schema)
      ? record.editable_schema
      : fallbackSchema,
  }
  form.name = record.name
  form.overrides = { ...(record.overrides ?? project.value.overrides ?? {}) }
  baseline.value = JSON.stringify(form)
  await nextTick()
  hydrating = false
}
function applyPreview(preview) {
  if (!preview) throw new Error('Preview is not available.')
  frameLoading.value = true
  previewUrl.value = isolatedPreviewUrl(preview.url, workspace.overview.capabilities.preview_origin)
}
async function load() {
  Object.keys(audioState).forEach((key) => delete audioState[key])
  const sequence = ++loadSequence,
    id = route.params.id
  loading.value = true
  error.value = ''
  previewError.value = ''
  hasNewerVersion.value = false
  conflict.value = false
  validationErrors.value = {}
  try {
    await workspace.ensure()
    const response = await workspaceService.project(id)
    console.log('[ProjectEditor] editable_schema:', response.data?.editable_schema)
    if (closed || sequence !== loadSequence) return
    hasNewerVersion.value = Boolean(response.has_newer_version)
    await hydrate(response.data)
    try {
      applyPreview(response.preview)
    } catch (failure) {
      previewError.value = response.preview_error || failure.message
    }
  } catch (failure) {
    if (sequence === loadSequence) error.value = failure.message
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}
async function upgradeVersion() {
  if (!project.value || !project.value.rights?.customize || upgradingVersion.value || busy.value)
    return
  upgradingVersion.value = true
  error.value = ''
  previewError.value = ''
  try {
    const response = await workspaceService.upgradeProjectVersion(project.value.id)
    let upgradedProject = response?.data || response?.project || response
    if (
      !Array.isArray(upgradedProject?.editable_schema) ||
      upgradedProject.editable_schema.length === 0
    ) {
      const fullProject = await workspaceService.project(project.value.id)
      upgradedProject = fullProject?.data || upgradedProject
    }
    await hydrate(upgradedProject)
    hasNewerVersion.value = false
    toast.add({
      severity: 'success',
      summary: t('Project updated to the latest version.'),
      life: 3000,
    })
    await refreshPreview()
  } catch (failure) {
    error.value = failure.message
    toast.add({
      severity: 'error',
      summary: t(failure.message),
      life: 4000,
    })
  } finally {
    upgradingVersion.value = false
  }
}
async function refreshPreview() {
  if (!project.value || closed) return
  const sequence = ++previewSequence
  previewLoading.value = true
  previewError.value = ''
  try {
    const result = project.value.rights.customize
      ? await workspaceService.previewProject(project.value.id, payload())
      : await workspaceService.project(project.value.id)
    if (sequence !== previewSequence || closed) return
    applyPreview(project.value.rights.customize ? result.data : result.preview)
  } catch (failure) {
    if (sequence === previewSequence)
      previewError.value =
        Object.values(failure.errors || {})
          .flat()
          .map((message) => t(message))
          .join(' ') || failure.message
  } finally {
    if (sequence === previewSequence) previewLoading.value = false
  }
}
watch(
  () => form.overrides,
  () => {
    if (hydrating || !project.value?.rights.customize) return
    clearTimeout(debounce)
    debounce = setTimeout(refreshPreview, 650)
  },
  { deep: true },
)
async function save() {
  if (!project.value || !dirty.value || invalidAudioDraft.value) return
  busy.value = true
  error.value = ''
  validationErrors.value = {}
  conflict.value = false
  try {
    const response = await workspaceService.save(project.value.id, payload())
    project.value = { ...project.value, ...response.data }
    baseline.value = JSON.stringify(form)
    toast.add({
      severity: 'success',
      summary: t('Project saved'),
      detail: t('A new independent revision was created.'),
      life: 4000,
    })
    workspace.refresh().catch(() => {})
    await refreshPreview()
  } catch (failure) {
    error.value = failure.message
    validationErrors.value = failure.errors || {}
    conflict.value = failure.status === 409
  } finally {
    busy.value = false
  }
}
function confirmDiscard() {
  if (!dirty.value) return Promise.resolve(true)
  return new Promise((resolve) =>
    confirm.require({
      header: t('Unsaved changes'),
      message: t('Leave without saving your changes?'),
      acceptLabel: t('Discard changes'),
      rejectLabel: t('Keep editing'),
      acceptProps: { severity: 'danger' },
      rejectProps: { severity: 'secondary', outlined: true },
      accept: () => resolve(true),
      reject: () => resolve(false),
      onHide: () => resolve(false),
    }),
  )
}
async function reload() {
  if (await confirmDiscard()) await load()
}
async function download() {
  busy.value = true
  try {
    await workspaceService.download('projects', project.value.id)
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}
function comparePlans() {
  router.push(pricingPath(`/editor/projects/${route.params.id}`))
}
async function uploadImage(key, file) {
  if (
    !file ||
    !project.value?.editable_schema.some((field) => field.key === key && field.type === 'image')
  )
    return
  busy.value = true
  error.value = ''
  validationErrors.value = {}
  try {
    const result = await workspaceService.uploadImage(project.value.id, file)
    project.value.image_assets = [...project.value.image_assets, result.data.path]
    form.overrides[key] = result.data.path
    toast.add({ severity: 'success', summary: t('Project image uploaded'), life: 3500 })
  } catch (failure) {
    error.value = failure.message
    validationErrors.value = failure.errors || {}
  } finally {
    busy.value = false
  }
}
function updateAudioState(key, state) {
  audioState[key] = state
}
function openPublication() {
  if (busy.value || dirty.value || invalidAudioDraft.value) return
  publicationOpen.value = true
}
async function uploadAudio({ file, rightsAccepted }) {
  if (!file || !rightsAccepted || !project.value?.rights?.upload_audio || busy.value) return

  busy.value = true
  audioUploading.value = true
  audioProgress.value = 0
  error.value = ''
  validationErrors.value = {}
  try {
    const result = await workspaceService.uploadAudio(
      project.value.id,
      file,
      rightsAccepted,
      (progress) => {
        audioProgress.value = progress ?? 0
      },
    )
    project.value.audio = {
      ...project.value.audio,
      track: result.data.audio,
    }
    toast.add({ severity: 'success', summary: t('Dedication music uploaded.'), life: 3500 })
    await refreshPreview()
  } catch (failure) {
    error.value = failure.message
    validationErrors.value = failure.errors || {}
  } finally {
    audioUploading.value = false
    busy.value = false
    audioProgress.value = 0
  }
}
function confirmRemoveAudio() {
  if (!project.value?.rights?.delete_audio || busy.value) return

  confirm.require({
    header: t('Remove dedication music?'),
    message: t(
      'The MP3 will be removed from the draft. A published version keeps its audio until it is updated.',
    ),
    acceptLabel: t('Remove MP3'),
    rejectLabel: t('Keep audio'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: removeAudio,
  })
}
async function removeAudio() {
  if (!project.value?.rights?.delete_audio || busy.value) return

  busy.value = true
  error.value = ''
  validationErrors.value = {}
  try {
    await workspaceService.deleteAudio(project.value.id)
    project.value.audio = { ...project.value.audio, track: null }
    toast.add({ severity: 'success', summary: t('Dedication music removed.'), life: 3500 })
    await refreshPreview()
  } catch (failure) {
    error.value = failure.message
    validationErrors.value = failure.errors || {}
  } finally {
    busy.value = false
  }
}
async function published() {
  await load()
}
async function musicAddonConfirmed() {
  const projectId = project.value?.id
  if (!projectId) return
  try {
    const response = await workspaceService.project(projectId)
    if (Number(project.value?.id) !== Number(projectId)) return
    project.value = { ...project.value, ...response.data }
    await refreshPreview()
    toast.add({ severity: 'success', summary: t('Music upload is now available.'), life: 4000 })
  } catch (failure) {
    toast.add({
      severity: 'warn',
      summary: t('The add-on payment is confirmed.'),
      detail:
        t('Reload the editor to refresh the music upload permission.') + ' ' + failure.message,
      life: 7000,
    })
  }
}
function updateMobileViewport() {
  mobileViewport.value = window.matchMedia('(max-width: 900px)').matches
}
async function onMessage(event) {
  if (
    event.source !== iframe.value?.contentWindow ||
    event.origin !== 'null' ||
    event.data?.type !== 'template:select' ||
    !project.value?.editable_schema.some((field) => field.key === event.data.key)
  )
    return
  selected.value = event.data.key
  const mobile = window.matchMedia('(max-width: 900px)').matches
  if (mobile) propertiesOpen.value = true
  await nextTick()
  document.getElementById((mobile ? 'mobile-' : 'desktop-') + 'prop-' + selected.value)?.focus()
}
function beforeUnload(event) {
  if (dirty.value) {
    event.preventDefault()
    event.returnValue = ''
  }
}
onBeforeRouteLeave(async () => (busy.value ? false : await confirmDiscard()))
onBeforeRouteUpdate(async (to, from) =>
  to.params.id === from.params.id ? true : busy.value ? false : await confirmDiscard(),
)
watch(
  () => route.params.id,
  () => {
    previewSequence++
    clearTimeout(debounce)
    previewUrl.value = ''
    project.value = null
    load()
  },
)
onMounted(() => {
  updateMobileViewport()
  paymentConfirmation.value = consumeCheckoutConfirmation(route.path)
  load()
  window.addEventListener('resize', updateMobileViewport)
  window.addEventListener('message', onMessage)
  window.addEventListener('beforeunload', beforeUnload)
  refreshTimer = setInterval(() => {
    if (document.visibilityState === 'visible') refreshPreview()
  }, 240000)
})
onUnmounted(() => {
  closed = true
  previewSequence++
  clearTimeout(debounce)
  clearInterval(refreshTimer)
  window.removeEventListener('message', onMessage)
  window.removeEventListener('beforeunload', beforeUnload)
  window.removeEventListener('resize', updateMobileViewport)
})
</script>
<template>
  <div class="project-editor">
    <Toast /><ConfirmDialog />
    <header class="editor-topbar">
      <div class="editor-topbar-start">
        <Button
          icon="pi pi-arrow-left"
          text
          severity="secondary"
          :aria-label="t('Back to my templates')"
          :disabled="busy"
          @click="router.push('/dashboard/templates')"
        /><BrandLogo class="editor-brand-logo" size="small" />
        <div class="editor-title">
          <strong>{{ project?.name || t('Visual editor') }}</strong><small
            >{{ t('Visual editor') }}
            <span v-if="project">/ {{ t('Revision') }} {{ project.last_revision }}</span></small
          >
        </div>
        <Tag v-if="dirty" :value="t('Unsaved changes')" severity="warn" />
      </div>
      <div class="editor-topbar-actions">
        <Button
          class="mobile-properties-button"
          icon="pi pi-sliders-h"
          text
          :aria-label="t('Properties')"
          @click="propertiesOpen = true"
        /><Button
          :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
          text
          severity="secondary"
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          @click="toggleTheme"
        /><SelectButton
          :model-value="locale"
          :options="['es', 'en']"
          :allow-empty="false"
          :aria-label="t('Language')"
          @update:model-value="setLocale"
          ><template #option="{ option }">{{ option.toUpperCase() }}</template></SelectButton
        ><Button
          v-if="project?.rights.download"
          icon="pi pi-download"
          text
          severity="secondary"
          :aria-label="t('Download saved revision')"
          :title="t('Download saved revision')"
          :disabled="busy || dirty"
          @click="download"
        /><Button
          v-if="project?.rights.customize"
          icon="pi pi-check"
          :label="t('Save')"
          :loading="busy"
          :disabled="!dirty || invalidAudioDraft"
          @click="save"
        /><Button
          v-if="project?.rights.publish"
          icon="pi pi-globe"
          :label="t('Publish')"
          severity="secondary"
          outlined
          :disabled="busy || dirty || invalidAudioDraft"
          @click="openPublication"
        />
      </div>
    </header>
    <div v-if="project" class="editor-plan-action">
      <Button
        :label="t('Compare plans')"
        icon="pi pi-sparkles"
        text
        severity="secondary"
        @click="comparePlans"
      />
    </div>
    <Message v-if="paymentConfirmation" severity="success" :closable="false" role="status">{{
      t('Your payment is confirmed and your access period is active.')
    }}</Message>
    <div v-if="loading" class="editor-loading"><Skeleton width="100%" height="100%" /></div>
    <div v-else-if="!project" class="editor-fatal-error">
      <Message severity="error" :closable="false">{{ t(error) }}</Message><Button
        :label="t('Try again')"
        @click="load"
      />
    </div>
    <div v-else class="editor-body">
      <aside class="editor-properties">
        <ProjectAudioPanel
          :project-id="project.id"
          :template-id="project.template_id"
          :track="project.audio?.track"
          :max-size-mb="project.audio?.max_size_mb || 0"
          :can-upload="project.rights.upload_audio"
          :can-play="project.rights.play_audio"
          :can-delete="project.rights.delete_audio"
          :disabled="busy"
          :uploading="audioUploading"
          :progress="audioProgress"
          :show-addon-checkout="!mobileViewport"
          id-prefix="desktop-audio"
          @upload="uploadAudio"
          @remove="confirmRemoveAudio"
          @music-addon-confirmed="musicAddonConfirmed"
        />
        <EditorProperties
          :name="form.name"
          :overrides="form.overrides"
          :fields="project.editable_schema"
          :assets="project.image_assets"
          :audio-assets="project.audio_assets"
          :audio-state="audioState"
          :disabled="busy || !project.rights.customize"
          :selected="selected"
          prefix="desktop-"
          :version="project.version_number"
          :revision="project.last_revision"
          @name="form.name = $event"
          @property="
            (key, value) => {
              form.overrides[key] = value
            }
          "
          @audio-state="updateAudioState"
          @upload="uploadImage"
        />
      </aside>
      <section class="editor-canvas">
        <div class="editor-preview-toolbar">
          <span><i class="pi pi-eye"></i>{{ t('Live preview') }}</span
          ><SelectButton
            v-model="device"
            :options="['desktop', 'tablet', 'mobile']"
            :allow-empty="false"
            :aria-label="t('Preview device')"
            ><template #option="{ option }"
              ><i
                :class="
                  'pi pi-' +
                  (option === 'desktop' ? 'desktop' : option === 'tablet' ? 'tablet' : 'mobile')
                "
                :aria-label="t(option)"
              ></i></template></SelectButton
          ><Button
            icon="pi pi-refresh"
            text
            severity="secondary"
            :aria-label="t('Refresh preview')"
            :loading="previewLoading"
            @click="refreshPreview"
          />
        </div>
        <div class="editor-feedback">
          <Message v-if="!project.rights.customize" severity="warn" :closable="false">{{
            t('This project is read-only under your current access rights.')
          }}</Message><Message v-if="error" severity="error" :closable="false"
            >{{ t(error)
            }}<Button
              v-if="conflict"
              text
              :label="t('Reload saved version')"
              @click="reload" /></Message
          ><Message v-if="Object.keys(validationErrors).length" severity="error" :closable="false"
            ><p v-for="(messages, key) in validationErrors" :key="key">
              {{ messages.map((message) => t(message)).join(' ') }}
            </p></Message
          ><Message
            v-if="previewError || (hasNewerVersion && !previewUrl)"
            severity="warn"
            :closable="false"
            >{{ t(previewError || 'Preview is not available.') }}
            <Button
              v-if="hasNewerVersion && project?.rights?.customize"
              :label="t('Actualizar a la última versión')"
              :loading="upgradingVersion"
              :disabled="busy || upgradingVersion"
              size="small"
              text
              @click="upgradeVersion" /></Message
          ><a
            v-if="project.publication?.live"
            :href="project.publication.url"
            target="_blank"
            rel="noopener noreferrer"
            class="editor-publication-link"
            ><i class="pi pi-globe"></i>{{ t('Open published site') }}
            <i class="pi pi-arrow-up-right"></i
          ></a>
        </div>
        <div class="editor-preview-scroll">
          <div class="editor-viewport" :style="viewportStyle">
            <Skeleton v-if="frameLoading || previewLoading" width="100%" height="100%" /><iframe
              v-if="previewUrl"
              ref="iframe"
              :key="previewUrl"
              :src="previewUrl"
              sandbox="allow-scripts"
              referrerpolicy="no-referrer"
              :title="t('Isolated template preview')"
              @load="frameLoading = false"
            ></iframe>
            <div v-else-if="!previewLoading" class="table-empty">
              <i class="pi pi-eye-slash"></i>
              <p>{{ t('Preview is not available.') }}</p>
              <Button :label="t('Refresh preview')" text @click="refreshPreview" />
            </div>
          </div>
        </div>
        <div class="editor-statusbar">
          <span><i class="pi pi-shield"></i>{{ t('Isolated preview') }}</span
          ><span>{{ t(dirty ? 'Changes not saved' : 'All changes saved') }}</span>
        </div>
      </section>
    </div>
    <Drawer
      v-model:visible="propertiesOpen"
      position="right"
      :header="t('Properties')"
      class="editor-mobile-properties"
      ><ProjectAudioPanel
        v-if="project"
        :project-id="project.id"
        :template-id="project.template_id"
        :track="project.audio?.track"
        :max-size-mb="project.audio?.max_size_mb || 0"
        :can-upload="project.rights.upload_audio"
        :can-play="project.rights.play_audio"
        :can-delete="project.rights.delete_audio"
        :disabled="busy"
        :uploading="audioUploading"
        :progress="audioProgress"
        :show-addon-checkout="mobileViewport && propertiesOpen"
        id-prefix="mobile-audio"
        @upload="uploadAudio"
        @remove="confirmRemoveAudio"
        @music-addon-confirmed="musicAddonConfirmed" /><EditorProperties
        v-if="project"
        :name="form.name"
        :overrides="form.overrides"
        :fields="project.editable_schema"
        :assets="project.image_assets"
        :audio-assets="project.audio_assets"
        :audio-state="audioState"
        :disabled="busy || !project.rights.customize"
        :selected="selected"
        prefix="mobile-"
        :version="project.version_number"
        :revision="project.last_revision"
        @name="form.name = $event"
        @property="
          (key, value) => {
            form.overrides[key] = value
          }
        "
        @audio-state="updateAudioState"
        @upload="uploadImage" /></Drawer
    ><PublicationDialog v-model="publicationOpen" :project="project" @published="published" />
  </div>
</template>
