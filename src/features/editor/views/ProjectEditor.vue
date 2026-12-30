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
import SupportSessionBanner from '@/shared/components/SupportSessionBanner.vue'
import ProjectUsageSummary from '@/features/editor/components/ProjectUsageSummary.vue'
import ProjectAddonOffersPanel from '@/features/editor/components/ProjectAddonOffersPanel.vue'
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
  showingVersionPreview = ref(false),
  versionPreviewUrl = ref(''),
  versionPreviewError = ref(''),
  versionPreviewLoading = ref(false),
  applyingVersion = ref(false),
  versionPreviewCanApply = ref(true),
  versionPreviewTemplateVersionId = ref(null),
  versionPreviewRevision = ref(null),
  versionPreviewNumber = ref(null),
  previewLoading = ref(false),
  frameLoading = ref(false),
  iframe = ref(),
  previewScroll = ref(),
  previewViewportHeight = ref(850),
  previewScale = ref(1),
  device = ref('desktop'),
  selected = ref(''),
  propertiesOpen = ref(false),
  mobileViewport = ref(false),
  publicationOpen = ref(false),
  conflict = ref(false)
const paymentConfirmation = ref(null)
const projectAddonsRefreshToken = ref(0)
const form = reactive({ name: '', overrides: {} }),
  baseline = ref('')
const audioState = reactive({})
const pendingAudio = ref(null)
const audioDrafts = computed(() =>
  audioDraftStatus(project.value?.editable_schema, form.overrides, audioState),
)
const invalidAudioDraft = computed(() => audioDrafts.value.invalid)
const dirty = computed(
  () =>
    !!project.value &&
    (JSON.stringify(form) !== baseline.value ||
      audioDrafts.value.dirty ||
      pendingAudio.value !== null),
)
const viewportStyle = computed(() => ({
  width:
    device.value === 'mobile'
      ? '390px'
      : device.value === 'tablet'
        ? '768px'
        : 'min(1100px, max(900px, 95%))',
  maxWidth: '100%',
  minHeight: '0',
  height: `${previewViewportHeight.value}px`,
  transform: `scale(${previewScale.value})`,
  transformOrigin: 'top center',
}))
const previewFitStyle = computed(() => ({
  height: `${previewViewportHeight.value * previewScale.value}px`,
}))
const visiblePreviewUrl = computed(() =>
  showingVersionPreview.value ? versionPreviewUrl.value : previewUrl.value,
)
const versionPreviewLocked = computed(
  () => showingVersionPreview.value || versionPreviewLoading.value,
)
let hydrating = false,
  previewSequence = 0,
  versionPreviewSequence = 0,
  loadSequence = 0,
  debounce,
  refreshTimer,
  previewResizeObserver,
  previewFitFrame = 0,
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
function isIncompatibleProjectOverrides(failure) {
  return (
    failure?.status === 422 &&
    failure.code === 'incompatible_project_overrides' &&
    Array.isArray(failure.data?.incompatible_fields) &&
    failure.data.incompatible_fields.length > 0
  )
}
function requestFailureReason(failure, fallback) {
  const validationMessage = Object.values(failure?.errors || {})
    .flat()
    .find((message) => typeof message === 'string' && message.trim() !== '')

  return validationMessage || failure?.message || fallback
}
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
  pendingAudio.value = null
  Object.keys(audioState).forEach((key) => delete audioState[key])
  const sequence = ++loadSequence,
    id = route.params.id
  loading.value = true
  error.value = ''
  previewError.value = ''
  hasNewerVersion.value = false
  showingVersionPreview.value = false
  versionPreviewUrl.value = ''
  versionPreviewError.value = ''
  versionPreviewSequence++
  versionPreviewLoading.value = false
  versionPreviewCanApply.value = true
  versionPreviewTemplateVersionId.value = null
  versionPreviewRevision.value = null
  versionPreviewNumber.value = null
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
async function previewLatestVersion() {
  if (
    !project.value ||
    !project.value.rights?.customize ||
    !hasNewerVersion.value ||
    versionPreviewLoading.value ||
    applyingVersion.value ||
    busy.value ||
    dirty.value ||
    invalidAudioDraft.value
  )
    return

  const sequence = ++versionPreviewSequence
  const projectId = project.value.id
  versionPreviewLoading.value = true
  versionPreviewError.value = ''
  try {
    const response = await workspaceService.previewLatestProject(projectId, payload())
    if (
      closed ||
      sequence !== versionPreviewSequence ||
      Number(project.value?.id) !== Number(projectId)
    )
      return

    versionPreviewUrl.value = isolatedPreviewUrl(
      response?.data?.url,
      workspace.overview.capabilities.preview_origin,
    )
    versionPreviewTemplateVersionId.value = response.template_version_id
    versionPreviewRevision.value = project.value.last_revision
    versionPreviewNumber.value = response.version_number
    versionPreviewCanApply.value = true
    showingVersionPreview.value = true
    frameLoading.value = true
  } catch (failure) {
    if (closed || sequence !== versionPreviewSequence) return

    if (failure.status === 409) {
      versionPreviewError.value =
        'The project or latest template version changed. Reload the project and preview it again.'
    } else if (isIncompatibleProjectOverrides(failure)) {
      versionPreviewError.value =
        'Some saved customizations cannot be carried over. Your project remains unchanged; cancel this preview to keep using the current version.'
    } else if (failure.status === 422) {
      versionPreviewError.value = requestFailureReason(
        failure,
        'Could not load the latest version preview. Your project has not changed.',
      )
    } else {
      versionPreviewError.value =
        'Could not load the latest version preview. Your project has not changed.'
    }
  } finally {
    if (sequence === versionPreviewSequence) versionPreviewLoading.value = false
  }
}
function cancelVersionPreview() {
  showingVersionPreview.value = false
  versionPreviewUrl.value = ''
  versionPreviewError.value = ''
  versionPreviewCanApply.value = true
  versionPreviewTemplateVersionId.value = null
  versionPreviewRevision.value = null
  versionPreviewNumber.value = null
  frameLoading.value = Boolean(previewUrl.value)
}
async function applyVersionUpgrade() {
  if (
    !project.value ||
    !showingVersionPreview.value ||
    !versionPreviewCanApply.value ||
    !versionPreviewTemplateVersionId.value ||
    versionPreviewRevision.value === null ||
    !project.value.rights?.customize ||
    applyingVersion.value ||
    busy.value ||
    dirty.value ||
    invalidAudioDraft.value
  )
    return

  applyingVersion.value = true
  versionPreviewError.value = ''
  try {
    const response = await workspaceService.upgradeProjectVersion(project.value.id, {
      expected_template_version_id: versionPreviewTemplateVersionId.value,
      expected_revision: versionPreviewRevision.value,
    })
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
    cancelVersionPreview()
    await refreshPreview()
    toast.add({
      severity: 'success',
      summary: t('Project updated to the latest version.'),
      ...(previewError.value
        ? { detail: t('The project was updated, but its preview could not be refreshed.') }
        : {}),
      life: 4000,
    })
  } catch (failure) {
    if (failure.status === 409) {
      versionPreviewCanApply.value = false
      versionPreviewError.value =
        'The project or latest template version changed. Cancel this preview and open it again before applying.'
    } else if (isIncompatibleProjectOverrides(failure)) {
      versionPreviewCanApply.value = false
      versionPreviewError.value =
        'Some saved customizations cannot be carried over. Your project remains unchanged; cancel this preview to keep using the current version.'
    } else if (failure.status === 422) {
      versionPreviewError.value = requestFailureReason(
        failure,
        'The update could not be applied. Your project has not changed.',
      )
    } else {
      versionPreviewError.value = 'The update could not be applied. Your project has not changed.'
    }
    toast.add({
      severity: 'error',
      summary: t(versionPreviewError.value),
      life: 4000,
    })
  } finally {
    applyingVersion.value = false
  }
}
async function refreshPreview() {
  if (!project.value || closed || versionPreviewLocked.value) return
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
    if (hydrating || versionPreviewLocked.value || !project.value?.rights.customize) return
    clearTimeout(debounce)
    debounce = setTimeout(refreshPreview, 1300)
  },
  { deep: true },
)
async function save() {
  if (!project.value || versionPreviewLocked.value || !dirty.value || invalidAudioDraft.value)
    return
  const projectId = project.value.id
  const hasRevisionChanges = JSON.stringify(form) !== baseline.value || audioDrafts.value.dirty
  const audioChange = pendingAudio.value
  busy.value = true
  error.value = ''
  validationErrors.value = {}
  conflict.value = false
  try {
    if (hasRevisionChanges) {
      const response = await workspaceService.save(projectId, payload())
      project.value = { ...project.value, ...response.data }
      baseline.value = JSON.stringify(form)
    }
    if (audioChange?.action === 'replace') {
      audioUploading.value = true
      audioProgress.value = 0
      const result = await workspaceService.uploadAudio(
        projectId,
        audioChange.file,
        audioChange.rightsAccepted,
        (progress) => {
          audioProgress.value = progress ?? 0
        },
      )
      project.value.audio = { ...project.value.audio, track: result.data.audio }
      pendingAudio.value = null
      await refreshAssetUsage(projectId)
    } else if (audioChange?.action === 'remove') {
      await workspaceService.deleteAudio(projectId)
      project.value.audio = { ...project.value.audio, track: null }
      pendingAudio.value = null
      await refreshAssetUsage(projectId)
    }
    toast.add({
      severity: 'success',
      summary: t('Project saved'),
      detail: t(
        hasRevisionChanges
          ? 'A new independent revision was created.'
          : 'Audio changes were saved.',
      ),
      life: 4000,
    })
    if (hasRevisionChanges) workspace.refresh().catch(() => {})
    await refreshPreview()
  } catch (failure) {
    error.value = failure.message
    validationErrors.value = failure.errors || {}
    conflict.value = failure.status === 409
  } finally {
    audioUploading.value = false
    audioProgress.value = 0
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
    versionPreviewLocked.value ||
    !project.value?.editable_schema.some((field) => field.key === key && field.type === 'image')
  )
    return
  busy.value = true
  error.value = ''
  validationErrors.value = {}
  try {
    const result = await workspaceService.uploadImage(project.value.id, file)
    project.value.image_assets = [...project.value.image_assets, result.data.path]
    if (result.data.asset_usage) project.value.asset_usage = result.data.asset_usage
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
async function refreshAssetUsage(projectId) {
  const response = await workspaceService.project(projectId)
  if (Number(project.value?.id) !== Number(projectId)) return
  project.value.asset_usage = response.data.asset_usage
}
function openPublication() {
  if (busy.value || versionPreviewLocked.value || dirty.value || invalidAudioDraft.value) return
  publicationOpen.value = true
}
function stageAudio({ file, rightsAccepted }) {
  if (
    !file ||
    !rightsAccepted ||
    versionPreviewLocked.value ||
    !project.value?.rights?.upload_audio ||
    busy.value
  )
    return

  error.value = ''
  validationErrors.value = {}
  pendingAudio.value = { action: 'replace', file, rightsAccepted }
}
function confirmRemoveAudio() {
  if (!project.value?.rights?.delete_audio || versionPreviewLocked.value || busy.value) return

  confirm.require({
    header: t('Remove dedication music?'),
    message: t(
      'The MP3 will be marked for removal when you save. A published version keeps its audio until it is updated.',
    ),
    acceptLabel: t('Remove MP3'),
    rejectLabel: t('Keep audio'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: stageAudioRemoval,
  })
}
function stageAudioRemoval() {
  if (!project.value?.rights?.delete_audio || versionPreviewLocked.value || busy.value) return

  error.value = ''
  validationErrors.value = {}
  pendingAudio.value = { action: 'remove' }
}
function cancelPendingAudio() {
  pendingAudio.value = null
}
async function published() {
  await load()
  projectAddonsRefreshToken.value++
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
async function projectAddonConfirmed() {
  const projectId = project.value?.id
  if (!projectId) return
  try {
    const response = await workspaceService.project(projectId)
    if (Number(project.value?.id) !== Number(projectId)) return
    project.value = {
      ...project.value,
      asset_usage: response.data.asset_usage,
      publication: response.data.publication,
      rights: response.data.rights,
    }
    toast.add({
      severity: 'success',
      summary: t('Your project add-on payment is confirmed.'),
      life: 4000,
    })
  } catch (failure) {
    toast.add({
      severity: 'warn',
      summary: t('The add-on payment is confirmed.'),
      detail:
        t('Reload the editor to refresh project limits and expiration.') + ' ' + failure.message,
      life: 7000,
    })
  }
}
function updateMobileViewport() {
  mobileViewport.value = window.matchMedia('(max-width: 900px)').matches
  updatePreviewFit()
}
function updatePreviewFit() {
  previewViewportHeight.value = Math.min(window.innerHeight, 850)
  const container = previewScroll.value
  if (!container || previewViewportHeight.value <= 0) return
  const style = window.getComputedStyle(container)
  const verticalPadding =
    Number.parseFloat(style.paddingTop) + Number.parseFloat(style.paddingBottom)
  const availableHeight = Math.max(0, container.clientHeight - verticalPadding)
  if (availableHeight > 0) {
    previewScale.value = Math.min(1, availableHeight / previewViewportHeight.value)
  }
}
function schedulePreviewFit() {
  if (previewFitFrame) return
  previewFitFrame = requestAnimationFrame(() => {
    previewFitFrame = 0
    updatePreviewFit()
  })
}
async function onMessage(event) {
  if (
    event.source !== iframe.value?.contentWindow ||
    event.origin !== 'null' ||
    event.data?.type !== 'template:select' ||
    !project.value?.editable_schema.some((field) => field.key === event.data.key)
  )
    return
  const key = event.data.key
  selected.value = key
  const mobile = window.matchMedia('(max-width: 900px)').matches
  if (mobile) propertiesOpen.value = true
  await nextTick()
  const field = document.getElementById((mobile ? 'mobile-' : 'desktop-') + 'prop-' + key)
  field?.scrollIntoView({ block: 'center' })
  field?.focus({ preventScroll: true })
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
watch(
  previewScroll,
  (element) => {
    previewResizeObserver?.disconnect()
    if (element && typeof ResizeObserver !== 'undefined') {
      previewResizeObserver = new ResizeObserver(schedulePreviewFit)
      previewResizeObserver.observe(element)
      updatePreviewFit()
    }
  },
  { flush: 'post' },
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
  versionPreviewSequence++
  clearTimeout(debounce)
  clearInterval(refreshTimer)
  window.removeEventListener('message', onMessage)
  window.removeEventListener('beforeunload', beforeUnload)
  window.removeEventListener('resize', updateMobileViewport)
  previewResizeObserver?.disconnect()
  if (previewFitFrame) cancelAnimationFrame(previewFitFrame)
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
          :disabled="versionPreviewLocked"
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
          :disabled="busy || versionPreviewLocked || dirty"
          @click="download"
        /><Button
          v-if="project?.rights.customize"
          icon="pi pi-check"
          :label="t('Save')"
          :loading="busy"
          :disabled="versionPreviewLocked || !dirty || invalidAudioDraft"
          @click="save"
        /><Button
          v-if="project?.rights.publish"
          icon="pi pi-globe"
          :label="t('Publish')"
          severity="secondary"
          outlined
          :disabled="busy || versionPreviewLocked || dirty || invalidAudioDraft"
          @click="openPublication"
        />
      </div>
    </header>
    <SupportSessionBanner class="editor-support-banner" />
    <div v-if="project" class="editor-plan-action">
      <Button
        :label="t('Compare plans')"
        icon="pi pi-sparkles"
        text
        severity="secondary"
        :disabled="versionPreviewLocked"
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
        <ProjectUsageSummary
          v-if="project.asset_usage"
          :usage="project.asset_usage"
          :rights="project.rights"
          :access-expires-at="project.access_expires_at"
          :publication="project.publication"
        />
        <ProjectAddonOffersPanel
          v-if="!mobileViewport"
          :project-id="project.id"
          :template-id="project.template_id"
          :usage="project.asset_usage"
          :refresh-token="projectAddonsRefreshToken"
          @confirmed="projectAddonConfirmed"
        />
        <ProjectAudioPanel
          :project-id="project.id"
          :template-id="project.template_id"
          :track="project.audio?.track"
          :max-size-mb="project.audio?.max_size_mb || 0"
          :can-upload="project.rights.upload_audio"
          :can-play="project.rights.play_audio"
          :can-delete="project.rights.delete_audio"
          :disabled="busy || versionPreviewLocked"
          :uploading="audioUploading"
          :progress="audioProgress"
          :pending-action="pendingAudio?.action || ''"
          :show-addon-checkout="!mobileViewport"
          id-prefix="desktop-audio"
          @stage="stageAudio"
          @remove="confirmRemoveAudio"
          @cancel-pending="cancelPendingAudio"
          @music-addon-confirmed="musicAddonConfirmed"
        />
        <EditorProperties
          :name="form.name"
          :overrides="form.overrides"
          :fields="project.editable_schema"
          :assets="project.image_assets"
          :audio-assets="project.audio_assets"
          :max-image-upload-bytes="project.asset_usage?.image_upload?.max_upload_bytes ?? 5242879"
          :audio-state="audioState"
          :disabled="busy || versionPreviewLocked || !project.rights.customize"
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
            :disabled="versionPreviewLocked"
            @click="refreshPreview"
          />
        </div>
        <div
          class="editor-feedback"
          :class="{ 'editor-feedback--version-preview': versionPreviewLocked }"
        >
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
          ><Message v-if="previewError" severity="warn" :closable="false">{{
            t(previewError)
          }}</Message
          ><Message
            v-if="hasNewerVersion && !showingVersionPreview"
            severity="info"
            :closable="false"
          >
            {{
              t(
                project?.rights?.customize
                  ? 'A new version of this template is available. Would you like to try it?'
                  : 'A new version is available, but this project does not allow updates.',
              )
            }}
            <Button
              v-if="project?.rights?.customize"
              :label="t('View new version')"
              icon="pi pi-sparkles"
              :loading="versionPreviewLoading"
              :disabled="
                busy || versionPreviewLoading || applyingVersion || dirty || invalidAudioDraft
              "
              size="small"
              outlined
              @click="previewLatestVersion"
            />
            <p v-if="project?.rights?.customize && (dirty || invalidAudioDraft)" class="muted">
              {{ t('Save the current changes before previewing the new version.') }}
            </p>
          </Message>
          <Message
            v-if="showingVersionPreview"
            class="version-preview-message"
            severity="info"
            :closable="false"
          >
            <span class="version-preview-summary">
              {{
                t('Previewing version {number}; your project has not changed.', {
                  number: versionPreviewNumber,
                })
              }}
            </span>
            <div class="version-preview-actions">
              <Button
                :label="t('Cancel preview')"
                severity="secondary"
                outlined
                size="small"
                :disabled="applyingVersion"
                @click="cancelVersionPreview"
              />
              <Button
                v-if="project?.rights?.customize"
                :label="t('Apply update')"
                icon="pi pi-check"
                size="small"
                :loading="applyingVersion"
                :disabled="
                  busy || applyingVersion || dirty || invalidAudioDraft || !versionPreviewCanApply
                "
                @click="applyVersionUpgrade"
              />
            </div>
          </Message>
          <Message v-if="versionPreviewError" severity="error" :closable="false">
            {{ t(versionPreviewError) }}
          </Message>
          <Message v-else-if="versionPreviewLoading" severity="info" :closable="false">
            {{ t('Loading the latest version preview...') }} </Message><a
            v-if="project.publication?.live"
            :href="project.publication.url"
            target="_blank"
            rel="noopener noreferrer"
            class="editor-publication-link"
            ><i class="pi pi-globe"></i>{{ t('Open published site') }}
            <i class="pi pi-arrow-up-right"></i
          ></a>
        </div>
        <div ref="previewScroll" class="editor-preview-scroll">
          <div class="editor-preview-fit" :style="previewFitStyle">
            <div class="editor-viewport" :style="viewportStyle">
              <Skeleton v-if="frameLoading || previewLoading" width="100%" height="100%" /><iframe
                v-if="visiblePreviewUrl"
                ref="iframe"
                :key="visiblePreviewUrl"
                :src="visiblePreviewUrl"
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
        </div>
        <div class="editor-statusbar">
          <span><i class="pi pi-shield"></i>{{ t('Isolated preview') }}</span
          ><span>{{
            showingVersionPreview
              ? t('Previewing version {number}', { number: versionPreviewNumber })
              : t(dirty ? 'Changes not saved' : 'All changes saved')
          }}</span>
        </div>
      </section>
    </div>
    <Drawer
      v-model:visible="propertiesOpen"
      position="right"
      :header="t('Properties')"
      class="editor-mobile-properties"
      ><ProjectUsageSummary
        v-if="project?.asset_usage"
        :usage="project.asset_usage"
        :rights="project.rights"
        :access-expires-at="project.access_expires_at"
        :publication="project.publication" /><ProjectAudioPanel
        v-if="project"
        :project-id="project.id"
        :template-id="project.template_id"
        :track="project.audio?.track"
        :max-size-mb="project.audio?.max_size_mb || 0"
        :can-upload="project.rights.upload_audio"
        :can-play="project.rights.play_audio"
        :can-delete="project.rights.delete_audio"
        :disabled="busy || versionPreviewLocked"
        :uploading="audioUploading"
        :progress="audioProgress"
        :pending-action="pendingAudio?.action || ''"
        :show-addon-checkout="mobileViewport && propertiesOpen"
        id-prefix="mobile-audio"
        @stage="stageAudio"
        @remove="confirmRemoveAudio"
        @cancel-pending="cancelPendingAudio"
        @music-addon-confirmed="musicAddonConfirmed" /><ProjectAddonOffersPanel
        v-if="mobileViewport && propertiesOpen && project"
        :project-id="project.id"
        :template-id="project.template_id"
        :usage="project.asset_usage"
        :refresh-token="projectAddonsRefreshToken"
        @confirmed="projectAddonConfirmed" /><EditorProperties
        v-if="project"
        :name="form.name"
        :overrides="form.overrides"
        :fields="project.editable_schema"
        :assets="project.image_assets"
        :audio-assets="project.audio_assets"
        :max-image-upload-bytes="project.asset_usage?.image_upload?.max_upload_bytes ?? 5242879"
        :audio-state="audioState"
        :disabled="busy || versionPreviewLocked || !project.rights.customize"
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

<style scoped>
.editor-support-banner {
  margin: 12px 16px 0;
  flex-shrink: 0;
}
.project-editor .editor-viewport {
  flex: 0 0 auto;
}

.editor-preview-fit {
  display: flex;
  flex: 0 0 auto;
  justify-content: center;
  overflow: visible;
  width: 100%;
}

.editor-feedback--version-preview {
  max-height: none;
  overflow: visible;
}

.editor-feedback--version-preview :deep(.version-preview-message) {
  margin-block: 6px;
}

.version-preview-message :deep(.p-message-content) {
  align-items: center;
  display: flex;
  gap: 0.75rem;
  padding-block: 0.5rem;
}

.version-preview-summary {
  flex: 1;
  min-width: 0;
}

.version-preview-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: nowrap;
  gap: 0.5rem;
}

@media (max-width: 640px) {
  .version-preview-message :deep(.p-message-content) {
    align-items: stretch;
    flex-direction: column;
  }

  .version-preview-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .version-preview-actions :deep(.p-button) {
    min-height: 44px;
    justify-content: center;
    white-space: nowrap;
  }
}
</style>
