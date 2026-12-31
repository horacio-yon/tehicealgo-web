<script setup>
import TemplateEnglishMediaFields from '../components/TemplateEnglishMediaFields.vue'
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import MultiSelect from 'primevue/multiselect'
import Dialog from 'primevue/dialog'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import Checkbox from 'primevue/checkbox'
import InputNumber from 'primevue/inputnumber'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import FileUpload from 'primevue/fileupload'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { useRouter } from 'vue-router'
import { apiUrl } from '@/core/api.js'
import { useLocale } from '@/core/i18n.js'
import { resolveTemplateLinkPreview } from '@/features/admin/services/templateLinkPreview.js'
import {
  createTemplateCoverContext,
  templateCoverDisplayUrl,
} from '@/features/admin/services/templateCoverContext.js'
import PriceSuggestion from '../components/PriceSuggestion.vue'
import {
  decimalSeparatorForLocale,
  formatMinorAmountForInput,
  parseMajorAmountToMinor,
} from '../services/adminRuleCatalog.js'
import { commercialCurrencies } from '@/shared/stores/commercialCurrency.js'
import { adminService } from '@/features/admin/services/admin.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { formatPrice } from '@/shared/services/catalog.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { workspaceService, isolatedPreviewUrl } from '@/shared/services/workspace.js'
import { publicPlatformConfigService } from '@/shared/services/publicPlatformConfig.js'
const props = defineProps({ mode: { type: String, default: 'templates' } })
const { t, locale } = useLocale(),
  confirm = useConfirm(),
  toast = useToast(),
  auth = useAuthStore(),
  router = useRouter()
const isTemplates = computed(() => props.mode === 'templates')
const items = ref([]),
  categories = ref([]),
  tags = ref([]),
  total = ref(0),
  page = ref(1),
  rows = ref(20)
const query = ref(''),
  status = ref(null),
  tier = ref(null),
  sortField = ref('id'),
  sortOrder = ref(-1)
const loading = ref(false),
  busy = ref(false),
  error = ref(''),
  errors = ref({}),
  editing = ref(null),
  visible = ref(false),
  formError = ref('')
const defaults = () => ({
  name: '',
  slug: '',
  description: '',
  name_en: null,
  description_en: null,
  category_id: null,
  tag_ids: [],
  is_premium: false,
  allows_mp3_upload: false,
  status: 'draft',
})
const form = reactive(defaults())
const commercialFeatures = ref([])
const availableCommercialFeatures = ref([])
const optionalBenefitProducts = ref([])
const musicMode = ref('none')
const musicLimits = reactive({ maxFiles: 1, maxSizeMb: 20 })
const musicAddonPrices = reactive({ PEN: '', USD: '' })
const availableDurationPackages = ref([])
const durationPackageKeys = ref(['page_permanent'])
const showAdditionalDurationPackages = ref(false)
const commercialFeaturesLoading = ref(false)
const originalTemplateSlug = ref('')
const editingPublishedTemplate = ref(false)
const frontendConfigState = ref('loading')
const frontendUrl = ref(null)
const templateLinkPreview = computed(() => {
  if (frontendConfigState.value !== 'ready') {
    return { status: frontendConfigState.value, url: null }
  }

  return resolveTemplateLinkPreview(frontendUrl.value, form.slug)
})
const templateLinkPreviewMessage = computed(() => {
  switch (templateLinkPreview.value.status) {
    case 'loading':
      return 'Loading frontend URL configuration.'
    case 'unavailable':
      return 'The frontend URL configuration could not be loaded.'
    case 'missing':
      return 'FRONTEND_URL is not configured in Laravel.'
    case 'invalid':
      return 'FRONTEND_URL is missing or invalid in Laravel.'
    default:
      return ''
  }
})
const showPublishedSlugWarning = computed(
  () =>
    isTemplates.value &&
    editing.value !== null &&
    editingPublishedTemplate.value &&
    form.slug !== originalTemplateSlug.value,
)
const versions = ref([]),
  archive = ref(null),
  entrypoint = ref('index.html'),
  editableSchema = ref('[]'),
  uploadError = ref(''),
  uploadKey = ref(0),
  projectPreview = ref(''),
  previewVisible = ref(false),
  previewHasExternalResources = ref(false),
  embeddedSchemaLoaded = ref(false)
const versionLoading = ref(false)
const coverFile = ref(null)
const coverUrl = ref('')
const coverPreview = ref('')
const coverError = ref('')
const coverBusy = ref(false)
const coverImageFailed = ref(false)
let coverObjectUrl = ''
const coverContext = createTemplateCoverContext()
const coverDisplayUrl = computed(() =>
  templateCoverDisplayUrl(coverPreview.value || coverUrl.value),
)
const englishCoverBusy = ref(false)
const englishMedia = ref({})
function englishCoverChanged(data) {
  englishMedia.value = { ...englishMedia.value, cover_en: data.cover_en ?? null }
  void load()
}
const previewVideoFileEn = ref(null)
const removePreviewVideoEn = ref(false)
const previewVideoFile = ref(null)
const previewVideoUrl = ref('')
const previewVideoSizeBytes = ref(null)
const previewVideoStatus = ref('none')
const previewVideoStatusLoading = ref(false)
const previewVideoHasReference = ref(false)
const previewVideoPendingRemove = ref(false)
const previewVideoPlaybackFailed = ref(false)
const previewVideoError = ref('')
const previewVideoStorageError = ref('')
const previewVideoConfigError = ref('')
const previewVideoMaxBytes = ref(null)
const previewVideoTransferProgress = ref(null)
let previewVideoObjectUrl = ''
let previewVideoRequest = 0
let previewVideoConfigRequest = 0
const previewVideoDisplayUrl = computed(() => {
  if (previewVideoFile.value) return previewVideoObjectUrl
  if (previewVideoPendingRemove.value || previewVideoStatus.value !== 'available') return ''
  if (!previewVideoUrl.value || previewVideoPlaybackFailed.value) return ''

  return apiUrl(previewVideoUrl.value)
})
const testProjects = ref([]),
  testProjectsLoading = ref(false)
const originalSchema = ref('[]')
const workspace = useWorkspaceStore()
let request = 0
let isViewMounted = false
let frontendConfigRequest = 0
const heading = computed(() =>
  t(isTemplates.value ? 'Manage templates' : props.mode === 'categories' ? 'Categories' : 'Tags'),
)
const statusOptions = computed(() =>
  ['draft', 'published', 'archived'].map((value) => ({ value, label: t(value) })),
)
const tierOptions = computed(() => [
  { value: 'free', label: t('Free') },
  { value: 'premium', label: t('Premium') },
])
const decimalSeparator = computed(() => decimalSeparatorForLocale(locale.value))
const musicFeatureKeys = ['music_enabled', 'max_music_files', 'max_music_size_mb']
const musicFeatureIds = computed(() =>
  Object.fromEntries(
    availableCommercialFeatures.value
      .filter((feature) => musicFeatureKeys.includes(feature.key))
      .map((feature) => [feature.key, feature.id]),
  ),
)
const nonMusicCommercialFeatures = computed(() =>
  availableCommercialFeatures.value.filter((feature) => !musicFeatureKeys.includes(feature.key)),
)
const musicAddonProduct = computed(
  () => optionalBenefitProducts.value.find((product) => product.key === 'music_addon') || null,
)
const musicModeOptions = computed(() => [
  { value: 'none', label: t('Do not offer own MP3 uploads') },
  { value: 'included', label: t('Include customizable music in the template price') },
  { value: 'addon', label: t('Offer customizable music as a paid add-on') },
])
const musicAddonErrorPrefix = computed(
  () => `commercial_features.${commercialFeatures.value.length}.addon_prices.`,
)
const offerRights = ['can_customize', 'can_publish', 'can_download']
const commercialPrices = reactive({})

function loadCommercialPrices(item) {
  for (const currency of commercialCurrencies) {
    const offer = item?.prices?.find((entry) => entry.currency === currency && entry.is_active)
    const terms = {
      amount_minor: offer?.amount_minor ?? null,
      can_customize: offer?.rights?.customize ?? true,
      can_publish: offer?.rights?.publish ?? false,
      can_download: offer?.rights?.download ?? false,
    }
    commercialPrices[currency] = {
      active: Boolean(offer),
      original: offer ? terms : null,
      amount: offer ? formatMinorAmountForInput(offer.amount_minor, currency, '.') : '',
      ...Object.fromEntries(offerRights.map((right) => [right, terms[right]])),
    }
  }
}

function commercialPricePayload() {
  const prices = {}
  if (!form.is_premium) return prices
  for (const currency of commercialCurrencies) {
    const entry = commercialPrices[currency]
    if (!entry.active) {
      if (entry.original) prices[currency] = null
      continue
    }
    const parsed = parseMajorAmountToMinor(entry.amount, currency, decimalSeparator.value)
    if (!parsed.valid || parsed.amountMinor < 1 || parsed.amountMinor > 999999999) {
      errors.value['commercial_prices.' + currency + '.amount_minor'] = [t('pricing.invalidAmount')]
      return null
    }
    const terms = {
      amount_minor: parsed.amountMinor,
      ...Object.fromEntries(offerRights.map((right) => [right, entry[right]])),
    }
    if (
      !entry.original ||
      Object.keys(terms).some((field) => terms[field] !== entry.original[field])
    ) {
      prices[currency] = terms
    }
  }
  return prices
}

const additionalDurationPackages = computed(() =>
  availableDurationPackages.value.filter((product) => product.is_permanent !== true),
)

function durationPackageName(product) {
  return locale.value === 'en' ? product?.name_en || product?.name : product?.name
}

function durationPackageDetails(product) {
  const tagline = locale.value === 'en' ? product?.tagline_en || product?.tagline : product?.tagline
  return tagline || ''
}

function toggleDurationPackage(key, selected) {
  const next = new Set(durationPackageKeys.value)
  if (selected) next.add(key)
  else next.delete(key)
  next.add('page_permanent')
  durationPackageKeys.value = [...next]
}

function durationPackagePayload() {
  return [...new Set([...durationPackageKeys.value, 'page_permanent'])]
}

function templateBenefitValue(feature) {
  if (feature.value_type === 'boolean') return true
  if (feature.value_type === 'number') return 0
  if (feature.value_type === 'duration') return 24

  return ''
}

function benefitAssignment(feature) {
  return commercialFeatures.value.find((entry) => entry.feature_id === feature.id)
}

function toggleCommercialFeature(feature, selected) {
  const existingIndex = commercialFeatures.value.findIndex(
    (entry) => entry.feature_id === feature.id,
  )
  if (!selected) {
    if (existingIndex >= 0) commercialFeatures.value.splice(existingIndex, 1)
    return
  }
  if (existingIndex >= 0) return

  commercialFeatures.value.push({
    feature_id: feature.id,
    assignment_type: 'included',
    optional_product_id: null,
    value: templateBenefitValue(feature),
  })
}

function optionalProductsFor(featureId) {
  return optionalBenefitProducts.value
    .filter((product) => product.feature_id === featureId)
    .map((product) => ({
      value: product.id,
      label: locale.value === 'en' ? product.name_en || product.name : product.name,
    }))
}

function benefitAssignmentTypes(feature) {
  const options = [{ value: 'included', label: t('Included in the offer') }]
  if (optionalProductsFor(feature.id).length) {
    options.push({ value: 'optional', label: t('Available as an add-on') })
  }
  return options
}

function featureLabel(feature) {
  return locale.value === 'en' ? feature.label_en || feature.label : feature.label
}

function commercialFeaturePayload() {
  const musicIds = new Set(Object.values(musicFeatureIds.value))
  const payload = commercialFeatures.value
    .filter((assignment) => !musicIds.has(assignment.feature_id))
    .map((assignment) => {
      const feature = availableCommercialFeatures.value.find(
        (entry) => entry.id === assignment.feature_id,
      )
      const value =
        feature?.value_type === 'boolean'
          ? true
          : feature?.value_type === 'number' || feature?.value_type === 'duration'
            ? Number(assignment.value)
            : assignment.value

      return {
        feature_id: assignment.feature_id,
        assignment_type: assignment.assignment_type,
        optional_product_id:
          assignment.assignment_type === 'optional' ? assignment.optional_product_id : null,
        value,
      }
    })

  if (form.is_premium && form.allows_mp3_upload && musicMode.value === 'included') {
    const limits = [
      ['music_enabled', true],
      ['max_music_files', Number(musicLimits.maxFiles)],
      ['max_music_size_mb', Number(musicLimits.maxSizeMb)],
    ]
    if (
      limits.some(
        ([key, value]) => !musicFeatureIds.value[key] || (key !== 'music_enabled' && value < 1),
      )
    ) {
      formError.value = t('Set positive music file and size limits before saving.')
      return null
    }
    payload.push(
      ...limits.map(([key, value]) => ({
        feature_id: musicFeatureIds.value[key],
        assignment_type: 'included',
        optional_product_id: null,
        value,
      })),
    )
  }

  if (form.is_premium && form.allows_mp3_upload && musicMode.value === 'addon') {
    if (!musicFeatureIds.value.music_enabled || !musicAddonProduct.value) {
      formError.value = t('The music add-on is not available in the benefit catalog.')
      return null
    }
    const addonPrices = {}
    for (const currency of commercialCurrencies) {
      if (!commercialPrices[currency]?.active) continue
      const parsed = parseMajorAmountToMinor(
        musicAddonPrices[currency],
        currency,
        decimalSeparator.value,
      )
      if (!parsed.valid || parsed.amountMinor < 1 || parsed.amountMinor > 999999999) {
        errors.value[musicAddonErrorPrefix.value + currency] = [
          t('Enter a valid music add-on price for each active currency.'),
        ]
        return null
      }
      addonPrices[currency] = parsed.amountMinor
    }
    if (!Object.keys(addonPrices).length) {
      formError.value = t('Activate a template price before configuring the music add-on.')
      return null
    }
    payload.push({
      feature_id: musicFeatureIds.value.music_enabled,
      assignment_type: 'optional',
      optional_product_id: musicAddonProduct.value.id,
      value: true,
      addon_prices: addonPrices,
    })
  }

  return payload
}

function loadMusicSettings(item) {
  musicMode.value = 'none'
  musicLimits.maxFiles = 1
  musicLimits.maxSizeMb = 20
  for (const currency of commercialCurrencies) musicAddonPrices[currency] = ''
  const offers = (item?.prices || []).filter((price) => price.is_active)
  const assignments = offers.flatMap((price) =>
    (price.benefits || []).map((benefit) => ({ ...benefit, currency: price.currency })),
  )
  const enabled = assignments.find((benefit) => benefit.key === 'music_enabled')
  if (enabled?.assignment_type === 'included') {
    musicMode.value = 'included'
    musicLimits.maxFiles =
      assignments.find((benefit) => benefit.key === 'max_music_files')?.value ?? 1
    musicLimits.maxSizeMb =
      assignments.find((benefit) => benefit.key === 'max_music_size_mb')?.value ?? 20
  } else if (
    enabled?.assignment_type === 'optional' &&
    optionalBenefitProducts.value.some(
      (product) => product.id === enabled.optional_product_id && product.key === 'music_addon',
    )
  ) {
    musicMode.value = 'addon'
    for (const currency of commercialCurrencies) {
      const price = offers.find((offer) => offer.currency === currency)
      const addon = price?.benefits?.find(
        (benefit) => benefit.key === 'music_enabled' && benefit.assignment_type === 'optional',
      )
      if (addon?.addon_amount_minor) {
        musicAddonPrices[currency] = formatMinorAmountForInput(
          addon.addon_amount_minor,
          currency,
          decimalSeparator.value,
        )
      }
    }
  }
}

async function loadCommercialBenefitOptions() {
  if (commercialFeaturesLoading.value || availableCommercialFeatures.value.length) return
  commercialFeaturesLoading.value = true
  try {
    const result = await adminService.templateBenefitOptions()
    availableCommercialFeatures.value = result.data.features
    optionalBenefitProducts.value = result.data.optional_products
    availableDurationPackages.value = result.data.duration_packages || []
  } catch (failure) {
    formError.value = failure.message
  } finally {
    commercialFeaturesLoading.value = false
  }
}

const schemaSyntaxError = computed(() => {
  try {
    return Array.isArray(JSON.parse(editableSchema.value))
      ? ''
      : 'The editable schema must be a JSON array.'
  } catch {
    return 'The editable schema contains invalid JSON.'
  }
})
const schemaDirty = computed(() => editableSchema.value !== originalSchema.value)
const standaloneHtmlSelected = computed(() => /\.html?$/i.test(archive.value?.name || ''))
const currentPackageLabel = computed(() =>
  versions.value[0]
    ? `${t('Saved package version')} ${versions.value[0].number}`
    : t('No file chosen'),
)
const statusSeverity = (value) =>
  ({ draft: 'secondary', published: 'success', archived: 'warn' })[value] || 'secondary'
function notify(summary) {
  toast.add({ severity: 'success', summary: t(summary), life: 3500 })
}
async function load(reset = false) {
  if (!auth.canManageTemplates) return
  if (reset) page.value = 1
  const current = ++request
  loading.value = true
  error.value = ''
  try {
    const result = await adminService.list(props.mode, {
      page: page.value,
      per_page: rows.value,
      q: query.value,
      sort: sortField.value,
      direction: sortOrder.value === 1 ? 'asc' : 'desc',
      ...(isTemplates.value ? { status: status.value || '', tier: tier.value || '' } : {}),
    })
    if (current !== request) return
    items.value = result.data
    total.value = result.meta.total
  } catch (failure) {
    if (current === request) error.value = failure.message
  } finally {
    if (current === request) loading.value = false
  }
}
async function lookup(kind, search = '') {
  try {
    const result = await adminService.list(kind, {
      per_page: 50,
      q: search,
      sort: 'name',
      direction: 'asc',
    })
    if (kind === 'categories') categories.value = result.data
    else tags.value = result.data
  } catch (failure) {
    formError.value = failure.message
  }
}
async function edit(item = null) {
  if (isTemplates.value) {
    await loadCommercialBenefitOptions()
    loadPreviewVideoConfig()
  }
  coverContext.activate(item?.id ?? null)
  editing.value = item?.id || null
  originalTemplateSlug.value = isTemplates.value ? item?.slug || '' : ''
  editingPublishedTemplate.value = isTemplates.value && item?.status === 'published'
  clearCoverSelection()
  resetPreviewVideo(item)
  englishMedia.value = item || {}
  previewVideoFileEn.value = null
  removePreviewVideoEn.value = false
  coverUrl.value = item?.cover?.url || ''
  coverError.value = ''
  coverBusy.value = false
  coverImageFailed.value = false
  archive.value = null
  versions.value = []
  testProjects.value = []
  testProjectsLoading.value = false
  entrypoint.value = 'index.html'
  editableSchema.value = '[]'
  originalSchema.value = '[]'
  uploadError.value = ''
  uploadKey.value++
  projectPreview.value = ''
  previewVisible.value = false
  previewHasExternalResources.value = false
  embeddedSchemaLoaded.value = false
  versionLoading.value = false
  Object.assign(form, defaults())
  commercialFeatures.value = []
  musicMode.value = 'none'
  musicLimits.maxFiles = 1
  musicLimits.maxSizeMb = 20
  for (const currency of commercialCurrencies) musicAddonPrices[currency] = ''
  durationPackageKeys.value = ['page_permanent']
  showAdditionalDurationPackages.value = false
  loadCommercialPrices(item)
  if (item) {
    Object.assign(form, { name: item.name, name_en: item.name_en ?? null, slug: item.slug })
    if (isTemplates.value) {
      Object.assign(form, {
        description: item.description,
        name_en: item.name_en ?? null,
        description_en: item.description_en ?? null,
        category_id: item.category?.id || null,
        tag_ids: item.tags.map((tag) => tag.id),
        is_premium: item.is_premium,
        allows_mp3_upload: Boolean(item.allows_mp3_upload),
        status: item.status,
      })
      const currentOffer = item.prices?.find((price) => price.is_active)
      const configuredDurationKeys = (item.prices || [])
        .filter((price) => price.is_active)
        .flatMap((price) => (price.duration_packages || []).map((product) => product.key))
      durationPackageKeys.value = [...new Set(['page_permanent', ...configuredDurationKeys])]
      showAdditionalDurationPackages.value = durationPackageKeys.value.some(
        (key) => key !== 'page_permanent',
      )
      commercialFeatures.value = (currentOffer?.benefits || []).map((benefit) => ({
        feature_id: benefit.feature_id,
        assignment_type: benefit.assignment_type,
        optional_product_id: benefit.optional_product_id,
        value: benefit.value,
      }))
      loadMusicSettings(item)
      if (item.category && !categories.value.some((category) => category.id === item.category.id))
        categories.value.push(item.category)
      for (const tag of item.tags)
        if (!tags.value.some((value) => value.id === tag.id)) tags.value.push(tag)
    }
  }
  errors.value = {}
  formError.value = ''
  visible.value = true
  if (isTemplates.value && item) {
    const tasks = [loadVersions(item.id), loadTestProjects(item.id)]
    tasks.push(loadPreviewVideoStatus(item.id))
    await Promise.all(tasks)
  }
}
async function loadPreviewVideoConfig() {
  const current = ++previewVideoConfigRequest
  previewVideoConfigError.value = ''
  try {
    const response = await adminService.previewVideoConfig()
    const maxBytes = Number(response?.data?.max_size_bytes)
    if (!isViewMounted || current !== previewVideoConfigRequest) return
    if (!Number.isFinite(maxBytes) || maxBytes < 1) throw new Error('Invalid video size limit.')
    previewVideoMaxBytes.value = maxBytes
  } catch (failure) {
    if (!isViewMounted || current !== previewVideoConfigRequest) return
    previewVideoMaxBytes.value = null
    previewVideoConfigError.value = t(failure.message || 'Could not load the video size limit.')
  }
}
async function loadPreviewVideoStatus(templateId) {
  const current = ++previewVideoRequest
  previewVideoStatusLoading.value = true
  previewVideoStorageError.value = ''
  previewVideoStatus.value = 'checking'
  try {
    const response = await adminService.previewVideoStatus(templateId)
    if (!isViewMounted || current !== previewVideoRequest || editing.value !== templateId) return
    const status = response?.data?.status || 'missing'
    previewVideoStatus.value = status
    previewVideoHasReference.value = status !== 'none'
    previewVideoUrl.value = response?.data?.url || ''
    previewVideoSizeBytes.value = response?.data?.size_bytes ?? null
    previewVideoPlaybackFailed.value = false
  } catch (failure) {
    if (!isViewMounted || current !== previewVideoRequest || editing.value !== templateId) return
    previewVideoStatus.value = 'unavailable'
    previewVideoStorageError.value = t(
      failure.message || 'Could not check the saved preview video right now.',
    )
  } finally {
    if (isViewMounted && current === previewVideoRequest && editing.value === templateId) {
      previewVideoStatusLoading.value = false
    }
  }
}
function resetPreviewVideo(item = null) {
  clearPreviewVideoSelection()
  previewVideoRequest++
  previewVideoUrl.value = ''
  previewVideoSizeBytes.value = null
  previewVideoStatus.value = item ? 'checking' : 'none'
  previewVideoStatusLoading.value = false
  previewVideoHasReference.value = Boolean(item?.preview_video_url)
  previewVideoPendingRemove.value = false
  previewVideoPlaybackFailed.value = false
  previewVideoError.value = ''
  previewVideoStorageError.value = ''
  previewVideoTransferProgress.value = null
}
function clearPreviewVideoSelection() {
  if (previewVideoObjectUrl) URL.revokeObjectURL(previewVideoObjectUrl)
  previewVideoObjectUrl = ''
  previewVideoFile.value = null
}
function clearPreviewVideoError() {
  previewVideoError.value = ''
  if (!errors.value.preview_video) return

  const nextErrors = { ...errors.value }
  delete nextErrors.preview_video
  errors.value = nextErrors
}
function selectPreviewVideo(event) {
  const selected = event.target.files?.[0] || null
  event.target.value = ''
  clearPreviewVideoError()
  previewVideoPlaybackFailed.value = false
  clearPreviewVideoSelection()
  previewVideoPendingRemove.value = false

  if (!selected) return
  if (!/\.mp4$/i.test(selected.name)) {
    previewVideoError.value = t('The preview video filename must end in .mp4.')
    return
  }
  if (previewVideoMaxBytes.value === null) {
    previewVideoError.value = t('Could not load the video size limit.')
    return
  }
  if (selected.size > previewVideoMaxBytes.value) {
    previewVideoError.value = t('The preview video exceeds the configured size limit.')
    return
  }

  previewVideoFile.value = selected
  previewVideoObjectUrl = URL.createObjectURL(selected)
}
function cancelPreviewVideoSelection() {
  clearPreviewVideoSelection()
  previewVideoPendingRemove.value = false
  clearPreviewVideoError()
  previewVideoPlaybackFailed.value = false
}
function togglePreviewVideoRemoval() {
  if (previewVideoFile.value) {
    cancelPreviewVideoSelection()
    return
  }
  if (!previewVideoHasReference.value) return
  previewVideoPendingRemove.value = !previewVideoPendingRemove.value
  clearPreviewVideoError()
  previewVideoPlaybackFailed.value = false
}
function formatFileSize(bytes) {
  const value = Number(bytes)
  if (!Number.isFinite(value) || value < 0) return ''
  if (value >= 1024 * 1024) {
    return `${(value / (1024 * 1024)).toLocaleString(locale.value, { maximumFractionDigits: 1 })} MiB`
  }

  return `${Math.ceil(value / 1024).toLocaleString(locale.value)} KiB`
}
function retryPreviewVideoStatus() {
  if (editing.value) loadPreviewVideoStatus(editing.value)
}
function previewVideoLoadFailed() {
  previewVideoPlaybackFailed.value = true
}
async function loadVersions(templateId = editing.value) {
  if (!templateId) {
    versions.value = []
    entrypoint.value = 'index.html'
    editableSchema.value = '[]'
    originalSchema.value = '[]'
    return
  }

  versionLoading.value = true
  try {
    const response = await adminService.versions(templateId)
    if (editing.value !== templateId) return

    versions.value = response.data
    const latestVersion = versions.value[0]
    entrypoint.value = latestVersion?.entrypoint || 'index.html'
    editableSchema.value = JSON.stringify(latestVersion?.editable_schema ?? [], null, 2)
    originalSchema.value = editableSchema.value
  } catch (failure) {
    if (editing.value === templateId) {
      uploadError.value = failure.message
      toast.add({
        severity: 'error',
        summary: t('Could not load template versions'),
        detail: uploadFailureMessage(failure),
        life: 7000,
      })
    }
  } finally {
    if (editing.value === templateId) versionLoading.value = false
  }
}
async function loadTestProjects(templateId = editing.value) {
  if (!templateId || !auth.canManageTemplates) {
    testProjects.value = []
    return
  }

  testProjectsLoading.value = true
  try {
    const response = await adminService.testProjects(templateId)
    if (editing.value === templateId) testProjects.value = response.data
  } catch (failure) {
    if (editing.value === templateId) {
      toast.add({
        severity: 'error',
        summary: t('Could not load test projects'),
        detail: uploadFailureMessage(failure),
        life: 7000,
      })
    }
  } finally {
    if (editing.value === templateId) testProjectsLoading.value = false
  }
}
function selectUpload(event) {
  archive.value = event.files?.[0] || event.originalEvent?.target?.files?.[0] || null
  uploadError.value = ''
  projectPreview.value = ''
  previewVisible.value = false
  previewHasExternalResources.value = false
  embeddedSchemaLoaded.value = false
  editableSchema.value = '[]'
  originalSchema.value = '[]'

  if (!archive.value) return

  entrypoint.value = standaloneHtmlSelected.value ? archive.value.name : ''
  previewUploadedVersion(true)
}
function clearCoverSelection() {
  if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl)
  coverObjectUrl = ''
  coverFile.value = null
  coverPreview.value = ''
  coverImageFailed.value = false
}
function invalidateCoverContext() {
  coverContext.invalidate()
  coverBusy.value = false
}
watch(
  visible,
  (isVisible) => {
    if (!isVisible) {
      invalidateCoverContext()
      previewVideoRequest++
      previewVideoStatusLoading.value = false
      clearPreviewVideoSelection()
      previewVideoPendingRemove.value = false
      previewVideoFileEn.value = null
      removePreviewVideoEn.value = false
    }
  },
  { flush: 'sync' },
)
function selectCover(event) {
  const selected = event.target.files?.[0] || null
  event.target.value = ''
  coverError.value = ''
  coverImageFailed.value = false
  clearCoverSelection()

  if (!selected) return
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
    coverError.value = t('Choose a JPEG, PNG, or WebP image.')
    return
  }
  if (selected.size > 5 * 1024 * 1024) {
    coverError.value = t('Cover images must be 5 MiB or smaller.')
    return
  }

  coverFile.value = selected
  coverObjectUrl = URL.createObjectURL(selected)
  coverPreview.value = coverObjectUrl
}
async function uploadCover() {
  const context = coverContext.capture()
  if (!context || context.templateId !== editing.value || !coverFile.value || coverBusy.value)
    return
  coverBusy.value = true
  coverError.value = ''
  const body = new FormData()
  body.append('cover', coverFile.value)

  const operation = await coverContext.run(
    context,
    () => adminService.uploadCover(context.templateId, body),
    {
      onSuccess: (result) => {
        coverUrl.value = result.data.cover?.url || ''
        clearCoverSelection()
        notify('Cover image saved')
      },
      onError: (failure) => {
        coverError.value = uploadFailureMessage(failure) || t('Could not upload cover image.')
        clearCoverSelection()
      },
      onFinally: () => {
        coverBusy.value = false
      },
    },
  )

  if (!operation.stale && operation.succeeded && coverContext.isCurrent(context)) await load()
}
function removeCover() {
  if (coverFile.value) {
    clearCoverSelection()
    coverError.value = ''
    return
  }
  const context = coverContext.capture()
  if (!context || context.templateId !== editing.value || !coverUrl.value || coverBusy.value) return

  confirm.require({
    header: t('Remove cover image?'),
    message: t('This removes the cover image from this template.'),
    rejectLabel: t('Cancel'),
    acceptLabel: t('Remove image'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: async () => {
      if (!coverContext.isCurrent(context)) return
      coverBusy.value = true
      coverError.value = ''
      const operation = await coverContext.run(
        context,
        () => adminService.removeCover(context.templateId),
        {
          onSuccess: () => {
            coverUrl.value = ''
            coverImageFailed.value = false
            notify('Cover image removed')
          },
          onError: (failure) => {
            coverError.value = uploadFailureMessage(failure) || t('Could not remove cover image.')
          },
          onFinally: () => {
            coverBusy.value = false
          },
        },
      )

      if (!operation.stale && operation.succeeded && coverContext.isCurrent(context)) await load()
    },
  })
}
function parseEditableSchema() {
  if (schemaSyntaxError.value) throw new Error(schemaSyntaxError.value)
  return JSON.parse(editableSchema.value)
}
function uploadFormData(schema) {
  const body = new FormData()
  body.append('archive', archive.value)
  body.append('entrypoint', entrypoint.value)
  body.append('editable_schema', JSON.stringify(schema))

  return body
}
function uploadFailureMessage(failure) {
  const messages = Object.values(failure.errors || {}).flat()
  return messages.length ? messages.map((message) => t(message)).join(' ') : failure.message
}
function showUploadFailure(failure) {
  uploadError.value = uploadFailureMessage(failure)
  toast.add({
    severity: 'error',
    summary: t('Upload failed'),
    detail: uploadError.value,
    life: 7000,
  })
}
async function previewUploadedVersion(loadEmbeddedSchema = false) {
  if (!archive.value) return

  busy.value = true
  uploadError.value = ''

  try {
    const schema = loadEmbeddedSchema ? [] : parseEditableSchema()
    const response = await adminService.previewVersion(editing.value, uploadFormData(schema))

    if (loadEmbeddedSchema && response.data.embedded_schema) {
      editableSchema.value = JSON.stringify(response.data.editable_schema, null, 2)
      originalSchema.value = editableSchema.value
      embeddedSchemaLoaded.value = true
    } else if (!loadEmbeddedSchema) {
      editableSchema.value = JSON.stringify(response.data.editable_schema, null, 2)
    }

    entrypoint.value = response.data.entrypoint
    await workspace.ensure()
    projectPreview.value = isolatedPreviewUrl(
      response.data.url,
      workspace.overview.capabilities.preview_origin,
    )
    previewHasExternalResources.value = response.data.has_external_resources
    previewVisible.value = true
  } catch (failure) {
    showUploadFailure(failure)
  } finally {
    busy.value = false
  }
}
async function uploadVersion() {
  if (!archive.value) return
  busy.value = true
  uploadError.value = ''
  try {
    await adminService.uploadVersion(editing.value, uploadFormData(parseEditableSchema()))
    archive.value = null
    uploadKey.value++
    previewVisible.value = false
    projectPreview.value = ''
    previewHasExternalResources.value = false
    embeddedSchemaLoaded.value = false
    await loadVersions()
    notify('Project version uploaded')
  } catch (failure) {
    showUploadFailure(failure)
  } finally {
    busy.value = false
  }
}
async function persistSchema(showSuccess = true) {
  if (!versions.value[0] || schemaSyntaxError.value) {
    uploadError.value =
      schemaSyntaxError.value || 'Save a version before editing its configuration.'
    return false
  }

  busy.value = true
  uploadError.value = ''
  try {
    await adminService.updateVersionSchema(
      editing.value,
      versions.value[0].id,
      parseEditableSchema(),
    )
    await loadVersions()
    if (showSuccess) notify('Editable configuration saved')
    return true
  } catch (failure) {
    uploadError.value = uploadFailureMessage(failure)
    return false
  } finally {
    busy.value = false
  }
}
async function restoreSchema() {
  confirm.require({
    header: t('Restore original configuration'),
    message: t('Restore the configuration captured at upload?'),
    rejectLabel: t('Cancel'),
    acceptLabel: t('Restore'),
    accept: async () => {
      busy.value = true
      uploadError.value = ''
      try {
        await adminService.restoreVersionSchema(editing.value, versions.value[0].id)
        await loadVersions()
        notify('Original configuration restored')
      } catch (failure) {
        uploadError.value = uploadFailureMessage(failure)
      } finally {
        busy.value = false
      }
    },
  })
}
async function previewContent() {
  busy.value = true
  uploadError.value = ''
  try {
    if (schemaDirty.value && !(await persistSchema(false))) return
    await workspace.ensure()
    const result = await workspaceService.previewTemplate(editing.value)
    projectPreview.value = isolatedPreviewUrl(
      result.data.url,
      workspace.overview.capabilities.preview_origin,
    )
    previewVisible.value = true
  } catch (failure) {
    uploadError.value = failure.message
  } finally {
    busy.value = false
  }
}
async function tryVisualEditor() {
  if (!editing.value || !versions.value.length) return

  busy.value = true
  uploadError.value = ''

  try {
    if (schemaSyntaxError.value) throw new Error(schemaSyntaxError.value)
    const schema = parseEditableSchema()
    if (!schema.length) throw new Error('This version has no configurable properties.')
    if (schemaDirty.value) {
      if (!(await persistSchema(false))) return
      busy.value = true
    }

    const result = await adminService.createTestProject(editing.value, {
      name: t('Prueba de edición'),
    })
    testProjects.value = [result.data, ...testProjects.value]
    await router.push(`/editor/projects/${result.data.id}`)
  } catch (failure) {
    const detail = uploadFailureMessage(failure)
    uploadError.value = detail
    toast.add({
      severity: 'error',
      summary: t('Could not open visual editor'),
      detail,
      life: 7000,
    })
  } finally {
    busy.value = false
  }
}
async function createTestProjectFromRow(item) {
  if (!auth.canManageTemplates) return

  busy.value = true
  try {
    const versionResponse = await adminService.versions(item.id)
    const latestVersion = versionResponse.data[0]
    if (!latestVersion) throw new Error('Save a version before editing its configuration.')
    if (!latestVersion.editable_schema?.length) {
      throw new Error('This version has no configurable properties.')
    }

    const result = await adminService.createTestProject(item.id, {
      name: t('Prueba de edición'),
    })
    await router.push(`/editor/projects/${result.data.id}`)
  } catch (failure) {
    const detail = uploadFailureMessage(failure)
    toast.add({
      severity: 'error',
      summary: t('Could not open visual editor'),
      detail,
      life: 7000,
    })
  } finally {
    busy.value = false
  }
}
async function openExistingTestProject(item) {
  if (!auth.canManageTemplates) return

  busy.value = true
  try {
    const response = await adminService.testProjects(item.id)
    const testProject = response.data[0]
    if (!testProject) {
      toast.add({
        severity: 'info',
        summary: t('No test projects yet'),
        detail: t('Create a test project first.'),
        life: 5000,
      })
      return
    }

    await router.push(`/editor/projects/${testProject.id}`)
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('Could not open visual editor'),
      detail: uploadFailureMessage(failure),
      life: 7000,
    })
  } finally {
    busy.value = false
  }
}
async function previewTemplateItem(item) {
  if (!auth.canManageTemplates) return

  busy.value = true
  try {
    await workspace.ensure()
    const result = await workspaceService.previewTemplate(item.id)
    projectPreview.value = isolatedPreviewUrl(
      result.data.url,
      workspace.overview.capabilities.preview_origin,
    )
    previewHasExternalResources.value = false
    previewVisible.value = true
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('Preview is not available.'),
      detail: uploadFailureMessage(failure),
      life: 7000,
    })
  } finally {
    busy.value = false
  }
}
async function previewTestProject(testProject) {
  busy.value = true
  uploadError.value = ''

  try {
    await workspace.ensure()
    const response = await workspaceService.project(testProject.id)
    if (!response.preview) throw new Error('Preview is not available.')
    projectPreview.value = isolatedPreviewUrl(
      response.preview.url,
      workspace.overview.capabilities.preview_origin,
    )
    previewHasExternalResources.value = false
    previewVisible.value = true
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('Could not preview test project'),
      detail: uploadFailureMessage(failure),
      life: 7000,
    })
  } finally {
    busy.value = false
  }
}
function removeTestProject(testProject) {
  confirm.require({
    header: t('Confirm deletion'),
    message: t('Delete test project?') + ' ' + testProject.name,
    icon: 'pi pi-exclamation-triangle',
    rejectLabel: t('Cancel'),
    acceptLabel: t('Delete'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: async () => {
      busy.value = true
      try {
        await adminService.deleteTestProject(editing.value, testProject.id)
        testProjects.value = testProjects.value.filter((project) => project.id !== testProject.id)
        notify('Test project deleted')
      } catch (failure) {
        toast.add({
          severity: 'error',
          summary: t('The request could not be completed.'),
          detail: uploadFailureMessage(failure),
          life: 7000,
        })
      } finally {
        busy.value = false
      }
    },
  })
}
async function save() {
  if (busy.value || coverBusy.value || englishCoverBusy.value) return
  busy.value = true
  formError.value = ''
  errors.value = {}
  previewVideoError.value = ''
  previewVideoTransferProgress.value = null
  try {
    const prices = isTemplates.value ? commercialPricePayload() : null
    if (isTemplates.value && prices === null) return
    const features = isTemplates.value ? commercialFeaturePayload() : null
    if (isTemplates.value && features === null) return
    const videoFile = isTemplates.value ? previewVideoFile.value : null
    const removeVideo = isTemplates.value && previewVideoPendingRemove.value
    const result = await adminService.save(
      props.mode,
      editing.value,
      isTemplates.value
        ? {
            ...form,
            commercial_prices: prices,
            commercial_features: features,
            ...(form.is_premium ? { duration_package_keys: durationPackagePayload() } : {}),
          }
        : { name: form.name, name_en: form.name_en, slug: form.slug },
      {
        previewVideoFile: videoFile,
        previewVideoFileEn: isTemplates.value ? previewVideoFileEn.value : null,
        removePreviewVideoEn: isTemplates.value && removePreviewVideoEn.value,
        removePreviewVideo: removeVideo,
        onUploadProgress: (progress) => {
          previewVideoTransferProgress.value = progress
        },
      },
    )
    if (isTemplates.value) {
      englishMedia.value = result.data
      previewVideoFileEn.value = null
      removePreviewVideoEn.value = false
      const isNewTemplate = !editing.value
      editing.value = result.data.id
      loadCommercialPrices(result.data)
      if (isNewTemplate) coverContext.activate(result.data.id)
      if (videoFile || removeVideo) {
        previewVideoUrl.value = result.data.preview_video_url || ''
        previewVideoStatus.value = previewVideoUrl.value ? 'available' : 'none'
        previewVideoHasReference.value = Boolean(previewVideoUrl.value)
        previewVideoSizeBytes.value = videoFile?.size ?? null
        previewVideoPendingRemove.value = false
        previewVideoPlaybackFailed.value = false
        clearPreviewVideoSelection()
      }
      await loadVersions(result.data.id)
    } else {
      visible.value = false
    }
    notify('Changes saved')
    await load()
  } catch (failure) {
    formError.value = failure.message
    errors.value = failure.errors || {}
    if (isTemplates.value && previewVideoFile.value) {
      const backendPreviewError = failure.errors?.preview_video?.[0]
      previewVideoError.value = t(
        backendPreviewError || failure.message || 'Could not save preview video.',
      )
    }
  } finally {
    busy.value = false
  }
}
function remove(item) {
  confirm.require({
    header: t('Confirm deletion'),
    message:
      t(isTemplates.value ? 'Delete this template?' : 'Delete this category or tag?') +
      ' ' +
      item.name,
    icon: 'pi pi-exclamation-triangle',
    rejectLabel: t('Cancel'),
    acceptLabel: t('Delete'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: async () => {
      busy.value = true
      try {
        await adminService.remove(props.mode, item.id)
        if (items.value.length === 1 && page.value > 1) page.value--
        notify('Item deleted')
        await load()
      } catch (failure) {
        toast.add({
          severity: 'error',
          summary: t('The request could not be completed.'),
          detail: t(failure.message),
          life: 6000,
        })
      } finally {
        busy.value = false
      }
    },
  })
}
async function duplicate(item) {
  busy.value = true
  try {
    await adminService.duplicate(item.id)
    notify('Draft duplicated')
    await load(true)
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('The request could not be completed.'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    busy.value = false
  }
}
function clear() {
  query.value = ''
  status.value = null
  tier.value = null
  load(true)
}
function paginate(event) {
  page.value = event.page + 1
  rows.value = event.rows
  load()
}
function sort(event) {
  sortField.value = event.sortField || 'id'
  sortOrder.value = event.sortOrder || -1
  load(true)
}
async function loadFrontendUrl() {
  const configRequest = ++frontendConfigRequest
  try {
    const response = await publicPlatformConfigService.get()
    if (!isViewMounted || !isTemplates.value || configRequest !== frontendConfigRequest) return

    frontendUrl.value = response?.data?.frontend_url
    frontendConfigState.value = 'ready'
  } catch (failure) {
    if (!isViewMounted || !isTemplates.value || configRequest !== frontendConfigRequest) return

    frontendConfigState.value = failure?.status === 503 ? 'invalid' : 'unavailable'
  }
}
watch(isTemplates, (templatesMode) => {
  if (!templatesMode) {
    frontendConfigRequest++
    return
  }

  if (!isViewMounted) return

  frontendConfigState.value = 'loading'
  frontendUrl.value = null
  loadFrontendUrl()
})
onMounted(() => {
  isViewMounted = true
  load()
  if (isTemplates.value) {
    loadFrontendUrl()
    loadCommercialBenefitOptions()
    lookup('categories')
    lookup('tags')
  }
})
onUnmounted(() => {
  isViewMounted = false
  frontendConfigRequest++
  previewVideoConfigRequest++
  previewVideoRequest++
  request++
  invalidateCoverContext()
  if (coverObjectUrl) URL.revokeObjectURL(coverObjectUrl)
  if (previewVideoObjectUrl) URL.revokeObjectURL(previewVideoObjectUrl)
})
</script>

<template>
  <section class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Content management') }}</span>
        <h1>{{ heading }}</h1>
        <p>
          {{
            t(
              isTemplates
                ? 'Manage your collection, publishing status and offers.'
                : 'Organize your collection with a consistent taxonomy.',
            )
          }}
        </p>
      </div>
      <Button
        icon="pi pi-plus"
        :label="t(isTemplates ? 'Create template' : 'Create item')"
        :disabled="busy || !auth.canManageTemplates"
        @click="edit()"
      />
    </div>
    <Message v-if="error" severity="error" :closable="false"
      ><div class="error-retry">
        <span>{{ t(error) }}</span><Button
          :label="t('Try again')"
          size="small"
          severity="danger"
          text
          @click="load()"
        /></div
    ></Message>
    <div class="admin-surface">
      <form class="table-toolbar" @submit.prevent="load(true)">
        <span class="search-input"
          ><i class="pi pi-search"></i
          ><InputText
            v-model="query"
            :placeholder="t('Search by name or slug')"
            :aria-label="t('Search')"
            maxlength="100" /></span
        ><Select
          v-if="isTemplates"
          v-model="status"
          :options="statusOptions"
          option-label="label"
          option-value="value"
          :placeholder="t('All statuses')"
          show-clear
          :aria-label="t('Status')"
          @change="load(true)"
        /><Select
          v-if="isTemplates"
          v-model="tier"
          :options="tierOptions"
          option-label="label"
          option-value="value"
          :placeholder="t('All templates')"
          show-clear
          :aria-label="t('Collection')"
          @change="load(true)"
        /><Button
          type="submit"
          icon="pi pi-search"
          :label="t('Search')"
          :loading="loading"
          severity="secondary"
          outlined
        /><Button
          type="button"
          icon="pi pi-filter-slash"
          :label="t('Clear filters')"
          :disabled="loading"
          severity="secondary"
          text
          @click="clear"
        />
      </form>
      <DataTable
        :value="items"
        data-key="id"
        lazy
        paginator
        :rows="rows"
        :first="(page - 1) * rows"
        :total-records="total"
        :rows-per-page-options="[10, 20, 50]"
        :loading="loading"
        :sort-field="sortField"
        :sort-order="sortOrder"
        :row-hover="true"
        scrollable
        :table-style="{ minWidth: isTemplates ? '980px' : '500px' }"
        @page="paginate"
        @sort="sort"
      >
        <template #empty
          ><div class="table-empty">
            <span class="empty-icon"><i class="pi pi-inbox"></i></span>
            <h3>{{ t('No results yet') }}</h3>
            <p>{{ t('Create your first item or adjust the filters.') }}</p>
            <Button :label="t('Clear filters')" text @click="clear" /></div
        ></template>
        <Column field="name" :header="t(isTemplates ? 'Name' : 'Name (ES)')" sortable
          ><template #body="{ data }"
            ><div class="table-name">
              <span class="item-monogram">{{ data.name.slice(0, 1).toUpperCase() }}</span><span
                ><strong>{{ data.name }}</strong
                ><small>/{{ data.slug }}</small></span
              >
            </div></template
          ></Column
        >
        <Column v-if="!isTemplates" field="name_en" :header="t('Name (EN)')">
          <template #body="{ data }">
            <span v-if="data.name_en?.trim()">{{ data.name_en }}</span>
            <span v-else class="muted">{{ t('No English translation') }}</span>
          </template>
        </Column>
        <Column v-if="isTemplates" :header="t('Category')"
          ><template #body="{ data }"
            ><span class="muted">{{
              taxonomyName(data.category, locale) || t('Uncategorized')
            }}</span></template
          ></Column
        >
        <Column v-if="isTemplates" field="status" :header="t('Status')" sortable
          ><template #body="{ data }"
            ><Tag
              :value="t(data.status)"
              :severity="statusSeverity(data.status)"
              rounded /></template
        ></Column>
        <Column v-if="isTemplates" :header="t('Price')"
          ><template #body="{ data }"
            ><span>{{
              data.is_premium
                ? t(
                    formatPrice(
                      data.prices.find((price) => price.is_active),
                      locale === 'es' ? 'es-PE' : 'en-US',
                    ),
                  )
                : t('Free')
            }}</span></template
          ></Column
        >
        <Column v-if="isTemplates && auth.canManageTemplates" :header="t('Test project')">
          <template #body="{ data }">
            <div class="template-project-actions">
              <Button
                icon="pi pi-plus"
                :label="t('Create test project')"
                size="small"
                severity="secondary"
                outlined
                :disabled="busy"
                @click="createTestProjectFromRow(data)"
              />
              <Button
                icon="pi pi-pencil"
                :label="t('Edit test project')"
                size="small"
                severity="secondary"
                text
                :disabled="busy"
                @click="openExistingTestProject(data)"
              />
              <Button
                icon="pi pi-eye"
                :label="t('Preview')"
                size="small"
                severity="secondary"
                text
                :disabled="busy"
                @click="previewTemplateItem(data)"
              />
            </div>
          </template>
        </Column>
        <Column :header="t('Actions')" align-frozen="right" frozen
          ><template #body="{ data }"
            ><div class="row-actions">
              <Button
                icon="pi pi-pencil"
                text
                rounded
                severity="secondary"
                :aria-label="
                  t('Edit') + ': ' + (isTemplates ? data.name : taxonomyName(data, locale))
                "
                :disabled="busy"
                @click="edit(data)"
              /><Button
                v-if="isTemplates"
                icon="pi pi-copy"
                text
                rounded
                severity="secondary"
                :aria-label="t('Duplicate') + ': ' + data.name"
                :disabled="busy"
                @click="duplicate(data)"
              /><Button
                icon="pi pi-trash"
                text
                rounded
                severity="danger"
                :aria-label="
                  t('Delete') + ': ' + (isTemplates ? data.name : taxonomyName(data, locale))
                "
                :disabled="busy"
                @click="remove(data)"
              /></div></template
        ></Column>
      </DataTable>
    </div>
    <Dialog
      v-model:visible="visible"
      modal
      :header="t(editing ? 'Edit item' : isTemplates ? 'Create template' : 'Create item')"
      class="admin-editor-dialog"
      :style="{ width: '760px' }"
      :breakpoints="{ '800px': '95vw' }"
      :closable="!busy"
      :close-on-escape="!busy"
    >
      <form id="admin-item-form" class="admin-editor-form" @submit.prevent="save">
        <Message v-if="formError" severity="error" :closable="false">{{ t(formError) }}</Message>
        <div class="editor-section-heading">
          <span class="step-number">01</span>
          <div>
            <h3>{{ t('Basic information') }}</h3>
            <p>{{ t('A clear identity for your collection.') }}</p>
          </div>
        </div>
        <div v-if="isTemplates" class="field-grid">
          <div class="form-field">
            <label for="template-name-en">{{ t('Template name (EN)') }}</label>
            <InputText
              id="template-name-en"
              v-model="form.name_en"
              maxlength="160"
              :placeholder="t('No English translation')"
              :invalid="!!errors.name_en"
            />
            <small v-for="message in errors.name_en" :key="message" class="field-error">{{
              t(message)
            }}</small>
          </div>
          <div class="form-field">
            <label for="template-description-en">{{ t('Template description (EN)') }}</label>
            <Textarea
              id="template-description-en"
              v-model="form.description_en"
              maxlength="10000"
              :placeholder="t('No English translation')"
              :invalid="!!errors.description_en"
              rows="4"
            />
            <small v-for="message in errors.description_en" :key="message" class="field-error">{{
              t(message)
            }}</small>
          </div>
        </div>
        <div v-if="!isTemplates" class="form-field">
          <label for="taxonomy-name-en">{{ t('Name (EN)') }}</label>
          <InputText
            id="taxonomy-name-en"
            v-model="form.name_en"
            maxlength="160"
            :placeholder="t('No English translation')"
            :invalid="!!errors.name_en"
          />
          <small v-if="!form.name_en?.trim()" class="field-help">{{
            t('No English translation')
          }}</small>
          <small v-for="message in errors.name_en" :key="message" class="field-error">{{
            t(message)
          }}</small>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="item-name"
              >{{ t(isTemplates ? 'Template name (ES)' : 'Name (ES)') }} <span>*</span></label
            ><InputText
              id="item-name"
              v-model="form.name"
              required
              maxlength="160"
              :invalid="!!errors.name"
              :aria-describedby="errors.name ? 'name-error' : undefined"
            /><small
              id="name-error"
              v-for="message in errors.name"
              :key="message"
              class="field-error"
              >{{ t(message) }}</small
            >
          </div>
          <div class="form-field">
            <label for="item-slug"
              >{{ t(isTemplates ? 'Template link identifier' : 'Slug') }} <span>*</span></label
            ><InputText
              id="item-slug"
              v-model="form.slug"
              required
              maxlength="160"
              pattern="[a-z0-9]+(-[a-z0-9]+)*"
              :invalid="!!errors.slug"
              :aria-describedby="
                isTemplates
                  ? 'item-slug-help item-slug-pattern item-slug-preview'
                  : 'item-slug-pattern'
              "
            /><small v-if="isTemplates" id="item-slug-help" class="field-help template-slug-help">{{
              t('This value identifies the template in the catalog and is part of its link.')
            }}</small
            ><small id="item-slug-pattern" class="field-help">{{
              t('Lowercase letters, numbers and hyphens.')
            }}</small>
            <div
              v-if="isTemplates"
              id="item-slug-preview"
              class="field-help template-slug-help template-link-preview"
              aria-live="polite"
            >
              <span>{{ t('Template link preview') }}</span>
              <code v-if="templateLinkPreview.status === 'valid'">{{
                templateLinkPreview.url
              }}</code>
              <small v-else>{{ t(templateLinkPreviewMessage) }}</small>
            </div>
            <Message
              v-if="showPublishedSlugWarning"
              id="item-slug-change-warning"
              severity="warn"
              :closable="false"
              class="template-slug-warning"
              >{{ t('Changing this identifier may break links already shared.') }}</Message><small
              v-for="message in errors.slug"
              :key="message"
              class="field-error"
              >{{ t(message) }}</small
            >
          </div>
        </div>
        <template v-if="isTemplates"
          ><div class="form-field">
            <label for="item-description">{{ t('Template description (ES)') }} <span>*</span></label
            ><Textarea
              id="item-description"
              v-model="form.description"
              rows="4"
              required
              maxlength="10000"
              :invalid="!!errors.description"
              auto-resize
            /><small v-for="message in errors.description" :key="message" class="field-error">{{
              t(message)
            }}</small>
          </div>
          <div class="field-grid">
            <div class="form-field">
              <label for="item-category">{{ t('Category') }}</label><Select
                v-model="form.category_id"
                input-id="item-category"
                :options="categories"
                :option-label="(item) => taxonomyName(item, locale)"
                option-value="id"
                show-clear
                filter
                :placeholder="t('Uncategorized')"
                @filter="lookup('categories', $event.value)"
              />
            </div>
            <div class="form-field">
              <label for="item-tags">{{ t('Tags') }}</label><MultiSelect
                v-model="form.tag_ids"
                input-id="item-tags"
                :options="tags"
                :option-label="(item) => taxonomyName(item, locale)"
                option-value="id"
                filter
                :max-selected-labels="2"
                :selection-limit="20"
                @filter="lookup('tags', $event.value)"
              />
            </div>
          </div>
          <div class="editor-section-heading">
            <span class="step-number">02</span>
            <div>
              <h3>{{ t('Publishing and pricing') }}</h3>
              <p>{{ t('Control visibility and the rights included in each offer.') }}</p>
            </div>
          </div>
          <div class="field-grid">
            <div class="form-field">
              <label for="item-status">{{ t('Status') }}</label><Select
                v-model="form.status"
                input-id="item-status"
                :options="statusOptions"
                option-label="label"
                option-value="value"
              />
            </div>
            <div class="switch-field">
              <div>
                <strong>{{ t('Premium template') }}</strong><small>{{
                  t('Set a price and configure offer rights.')
                }}</small>
              </div>
              <ToggleSwitch v-model="form.is_premium" :aria-label="t('Premium template')" />
            </div>
          </div>
          <div class="template-duration-choice template-audio-upload-choice">
            <Checkbox
              v-model="form.allows_mp3_upload"
              input-id="template-allows-mp3-upload"
              binary
              :disabled="busy"
              @update:model-value="
                (enabled) => {
                  if (!enabled) musicMode = 'none'
                }
              "
            />
            <label for="template-allows-mp3-upload">
              <strong>{{ t('Allow own MP3 uploads') }}</strong>
              <small>{{
                t(
                  'Let users upload a custom MP3 when their plan or purchase includes music. Bundled M4A and external audio URLs remain available when this is off.',
                )
              }}</small>
            </label>
          </div>
          <div v-if="form.is_premium" class="pricing-fields field-grid">
            <fieldset v-for="currency in commercialCurrencies" :key="currency">
              <legend>{{ currency }}</legend>
              <div class="offer-right">
                <label :for="'offer-active-' + currency">{{ t('pricing.priceActive') }}</label>
                <ToggleSwitch
                  v-model="commercialPrices[currency].active"
                  :input-id="'offer-active-' + currency"
                />
              </div>
              <small v-if="!commercialPrices[currency].active">
                {{ t('pricing.noActivePrice', { currency }) }}
              </small>
              <template v-else>
                <div class="form-field">
                  <label :for="'offer-amount-' + currency">{{ t('Price') }} {{ currency }}</label>
                  <InputText
                    :id="'offer-amount-' + currency"
                    v-model="commercialPrices[currency].amount"
                    inputmode="decimal"
                    :invalid="Boolean(errors['commercial_prices.' + currency + '.amount_minor'])"
                    :aria-describedby="'offer-amount-help-' + currency"
                  />
                  <small :id="'offer-amount-help-' + currency" class="field-help">
                    {{ t('pricing.amountExample') }}
                  </small>
                  <small
                    v-if="errors['commercial_prices.' + currency + '.amount_minor']"
                    role="alert"
                  >
                    {{ errors['commercial_prices.' + currency + '.amount_minor'][0] }}
                  </small>
                </div>
                <PriceSuggestion
                  :currency="currency"
                  :separator="decimalSeparator"
                  :max="999999999"
                  :source-amount="commercialPrices[currency === 'PEN' ? 'USD' : 'PEN'].amount"
                  @apply="commercialPrices[currency].amount = $event"
                />
                <div v-for="right in offerRights" :key="right" class="offer-right">
                  <label :for="right + '-' + currency">{{ t(right) }}</label>
                  <ToggleSwitch
                    v-model="commercialPrices[currency][right]"
                    :input-id="right + '-' + currency"
                  />
                </div>
              </template>
            </fieldset>
          </div>
          <p v-if="form.is_premium" class="field-help template-currency-help">
            {{
              t(
                'PEN and USD can be active together. Permanent is selected by default; 30-day and 365-day periods are optional. Duration packages set publication validity and do not add a charge.',
              )
            }}
          </p>
          <section v-if="form.is_premium" class="template-duration-settings">
            <div class="editor-section-heading">
              <span class="step-number">03</span>
              <div>
                <h3>{{ t('Template duration options') }}</h3>
                <p>
                  {{
                    t(
                      'Choose which publication periods customers can select. A duration package sets the publication validity; the total uses the template price and any priced add-ons.',
                    )
                  }}
                </p>
              </div>
            </div>
            <div class="template-duration-choice template-duration-choice--default">
              <Checkbox
                input-id="template-duration-permanent"
                :model-value="true"
                binary
                disabled
              />
              <label for="template-duration-permanent">
                <strong>{{ t('Single purchase (permanent)') }}</strong>
                <small>
                  {{
                    durationPackageDetails(
                      availableDurationPackages.find((product) => product.key === 'page_permanent'),
                    ) || t('No scheduled expiry')
                  }}
                </small>
              </label>
            </div>
            <Button
              v-if="additionalDurationPackages.length"
              type="button"
              :label="t(showAdditionalDurationPackages ? 'Hide periods' : 'Add periods')"
              :aria-expanded="showAdditionalDurationPackages"
              aria-controls="template-additional-duration-packages"
              severity="secondary"
              text
              :disabled="busy"
              @click="showAdditionalDurationPackages = !showAdditionalDurationPackages"
            />
            <div
              v-if="showAdditionalDurationPackages && additionalDurationPackages.length"
              id="template-additional-duration-packages"
              class="template-duration-options"
            >
              <div
                v-for="product in additionalDurationPackages"
                :key="product.key"
                class="template-duration-choice"
              >
                <Checkbox
                  :input-id="'template-duration-' + product.key"
                  :model-value="durationPackageKeys.includes(product.key)"
                  binary
                  :disabled="busy"
                  @update:model-value="toggleDurationPackage(product.key, $event)"
                />
                <label :for="'template-duration-' + product.key">
                  <strong>{{ durationPackageName(product) }}</strong>
                  <small>{{ durationPackageDetails(product) }}</small>
                </label>
              </div>
            </div>
          </section>
          <section v-if="form.is_premium" class="template-benefit-settings">
            <div class="editor-section-heading">
              <span class="step-number">03</span>
              <div>
                <h3>{{ t('Template offer benefits') }}</h3>
                <p>
                  {{
                    t(
                      'Choose reusable benefits for this template. Changes here apply to every active currency offer.',
                    )
                  }}
                </p>
              </div>
            </div>
            <Message v-if="commercialFeaturesLoading" severity="secondary" :closable="false">
              {{ t('Loading available benefits') }}
            </Message>
            <Message
              v-else-if="!availableCommercialFeatures.length"
              severity="secondary"
              :closable="false"
            >
              {{ t('No implemented benefits are currently available for template offers.') }}
            </Message>
            <div v-else class="template-benefit-list">
              <article class="template-benefit-row template-music-benefit-settings">
                <div class="template-benefit-choice">
                  <div>
                    <strong>{{ t('Own MP3 upload benefit') }}</strong>
                    <small>{{
                      form.allows_mp3_upload
                        ? t(
                            'Choose whether buyers get music with the template or can purchase it separately.',
                          )
                        : t('Own MP3 uploads are disabled by this template’s technical setting.')
                    }}</small>
                  </div>
                </div>
                <div class="template-benefit-controls">
                  <Select
                    v-model="musicMode"
                    :options="musicModeOptions"
                    option-label="label"
                    option-value="value"
                    :disabled="busy || !form.allows_mp3_upload"
                    :aria-label="t('Own MP3 upload benefit')"
                  />
                </div>
                <div
                  v-if="musicMode === 'included' && form.allows_mp3_upload"
                  class="music-benefit-limits"
                >
                  <label>
                    <span>{{ t('MP3 files per project') }}</span>
                    <InputNumber
                      v-model="musicLimits.maxFiles"
                      :min="1"
                      :max="1"
                      :use-grouping="false"
                      :disabled="busy"
                    />
                  </label>
                  <label>
                    <span>{{ t('Maximum MP3 size (MiB)') }}</span>
                    <InputNumber
                      v-model="musicLimits.maxSizeMb"
                      :min="1"
                      :max="20"
                      :use-grouping="false"
                      :disabled="busy"
                    />
                  </label>
                  <small>{{
                    t('The current editor accepts one MP3 file per project, up to 20 MiB.')
                  }}</small>
                </div>
                <div
                  v-if="musicMode === 'addon' && form.allows_mp3_upload"
                  class="music-benefit-limits"
                >
                  <template
                    v-for="currency in commercialCurrencies"
                    :key="'music-addon-' + currency"
                  >
                    <label v-if="commercialPrices[currency]?.active">
                      <span>{{ t('Music add-on price') }} · {{ currency }}</span>
                      <InputText
                        v-model="musicAddonPrices[currency]"
                        inputmode="decimal"
                        :invalid="Boolean(errors[musicAddonErrorPrefix + currency])"
                        :aria-label="t('Music add-on price') + ' ' + currency"
                      />
                      <small v-if="errors[musicAddonErrorPrefix + currency]" role="alert">
                        {{ errors[musicAddonErrorPrefix + currency][0] }}
                      </small>
                    </label>
                  </template>
                  <small>{{
                    t('Set a separate add-on price for every active template currency.')
                  }}</small>
                </div>
              </article>
              <article
                v-for="feature in nonMusicCommercialFeatures"
                :key="feature.id"
                class="template-benefit-row"
              >
                <div class="template-benefit-choice">
                  <Checkbox
                    :input-id="'template-benefit-' + feature.id"
                    :model-value="Boolean(benefitAssignment(feature))"
                    binary
                    @update:model-value="toggleCommercialFeature(feature, $event)"
                  />
                  <label :for="'template-benefit-' + feature.id">
                    <strong>{{ featureLabel(feature) }}</strong>
                    <small>{{
                      locale === 'en'
                        ? feature.description_en || feature.description
                        : feature.description
                    }}</small>
                  </label>
                </div>
                <div v-if="benefitAssignment(feature)" class="template-benefit-controls">
                  <Select
                    v-model="benefitAssignment(feature).assignment_type"
                    :options="benefitAssignmentTypes(feature)"
                    option-label="label"
                    option-value="value"
                    :aria-label="featureLabel(feature) + ': ' + t('Benefit assignment')"
                  />
                  <Select
                    v-if="benefitAssignment(feature).assignment_type === 'optional'"
                    v-model="benefitAssignment(feature).optional_product_id"
                    :options="optionalProductsFor(feature.id)"
                    option-label="label"
                    option-value="value"
                    :placeholder="t('Choose an add-on')"
                    :aria-label="featureLabel(feature) + ': ' + t('Choose an add-on')"
                  />
                  <InputNumber
                    v-if="feature.value_type === 'number' || feature.value_type === 'duration'"
                    v-model="benefitAssignment(feature).value"
                    :min="feature.value_type === 'duration' ? 1 : 0"
                    :max-fraction-digits="0"
                    :use-grouping="false"
                    :aria-label="featureLabel(feature) + ': ' + t('Benefit value')"
                  />
                  <InputText
                    v-else-if="feature.value_type === 'enum'"
                    v-model="benefitAssignment(feature).value"
                    :aria-label="featureLabel(feature) + ': ' + t('Benefit value')"
                  />
                </div>
              </article>
            </div>
          </section>
          <TemplateEnglishMediaFields
            v-if="visible"
            v-model:video-file="previewVideoFileEn"
            v-model:remove-video="removePreviewVideoEn"
            :template-id="editing || undefined"
            :cover="englishMedia.cover_en"
            :video-url="englishMedia.preview_video_en_url || ''"
            :max-video-bytes="previewVideoMaxBytes || undefined"
            :errors="errors.preview_video_en || []"
            :busy="busy"
            @cover-changed="englishCoverChanged"
            @cover-busy-changed="englishCoverBusy = $event"
          />
          <div class="editor-section-heading">
            <span class="step-number">04</span>
            <div>
              <h3>{{ t('Spanish cover image') }}</h3>
              <p>{{ t('Choose one static cover image for this template.') }}</p>
            </div>
          </div>
          <Message v-if="!editing" severity="secondary" :closable="false">
            {{ t('Save the template details first to upload its cover image.') }}
          </Message>
          <section v-else class="template-cover-field" :aria-busy="coverBusy">
            <p id="template-cover-help" class="field-help">
              {{
                t(
                  'JPEG, PNG, or WebP. Maximum 5 MiB, 3000 px per side, and 8 megapixels. A 4:3 image is recommended.',
                )
              }}
            </p>
            <div class="template-cover-workspace">
              <div class="template-cover-preview">
                <img
                  v-if="coverDisplayUrl && !coverImageFailed"
                  :src="coverDisplayUrl"
                  :alt="t('Cover image preview')"
                  @error="coverImageFailed = true"
                />
                <span v-else>{{
                  t(coverUrl ? 'Cover preview unavailable' : 'No cover image selected')
                }}</span>
              </div>
              <div class="template-cover-controls">
                <label for="template-cover-file" class="template-cover-file-label">
                  {{ t('Choose cover image') }}
                </label>
                <input
                  id="template-cover-file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-describedby="template-cover-help template-cover-error"
                  :aria-invalid="Boolean(coverError)"
                  :disabled="coverBusy"
                  @change="selectCover"
                />
                <Button
                  v-if="coverFile"
                  :label="t(coverUrl ? 'Replace cover image' : 'Upload cover image')"
                  icon="pi pi-upload"
                  :loading="coverBusy"
                  :disabled="coverBusy"
                  @click="uploadCover"
                />
                <Button
                  v-if="coverFile"
                  :label="t('Cancel image selection')"
                  severity="secondary"
                  outlined
                  :disabled="coverBusy"
                  @click="removeCover"
                />
                <Button
                  v-else-if="coverUrl"
                  :label="t('Remove cover image')"
                  icon="pi pi-trash"
                  severity="secondary"
                  outlined
                  :loading="coverBusy"
                  :disabled="coverBusy"
                  @click="removeCover"
                />
              </div>
            </div>
            <Message
              v-if="coverError"
              id="template-cover-error"
              severity="error"
              :closable="false"
              role="alert"
            >
              {{ coverError }}
            </Message>
          </section>
          <section
            v-if="isTemplates"
            class="template-preview-video-field"
            :aria-busy="previewVideoStatusLoading || (busy && Boolean(previewVideoFile))"
          >
            <div class="editor-section-heading">
              <span class="step-number">05</span>
              <div>
                <h3>{{ t('Spanish walkthrough video') }}</h3>
                <p>{{ t('Add an optional MP4 preview for this template.') }}</p>
              </div>
            </div>
            <p id="template-preview-video-help" class="field-help">
              {{
                t(
                  'This video will play when hovering over the cover on computers or pressing the play button on touch devices.',
                )
              }}
            </p>
            <p class="field-help">
              {{
                t(
                  'MP4 format; H.264 recommended; 8 to 15 seconds; 24 or 30 FPS; target size 500 KB to 1.5 MB; use the same aspect ratio as the cover.',
                )
              }}
              <span v-if="previewVideoMaxBytes !== null">
                {{
                  t('Maximum file size: {size}.', { size: formatFileSize(previewVideoMaxBytes) })
                }}
              </span>
              <span v-else>{{ t('Loading the video size limit.') }}</span>
            </p>
            <div class="template-preview-video-workspace">
              <div class="template-preview-video-frame">
                <video
                  v-if="previewVideoDisplayUrl"
                  :key="previewVideoDisplayUrl"
                  :src="previewVideoDisplayUrl"
                  controls
                  playsinline
                  preload="metadata"
                  :aria-label="t('Animated preview video')"
                  @error="previewVideoLoadFailed"
                />
                <span v-else-if="previewVideoPlaybackFailed">{{
                  t('The video preview could not be played.')
                }}</span>
                <span v-else-if="previewVideoPendingRemove">{{
                  t('This video will be removed when you save the template.')
                }}</span>
                <span v-else-if="previewVideoStatus === 'checking'">{{
                  t('Checking the saved video…')
                }}</span>
                <span v-else-if="previewVideoStatus === 'missing'">{{
                  t('The saved video file is missing.')
                }}</span>
                <span v-else>{{ t('No animated preview selected') }}</span>
              </div>
              <div class="template-preview-video-controls">
                <label for="template-preview-video-file" class="template-cover-file-label">
                  {{ t('Choose MP4 video') }}
                </label>
                <input
                  id="template-preview-video-file"
                  type="file"
                  accept="video/mp4,.mp4"
                  aria-describedby="template-preview-video-help template-preview-video-error"
                  :aria-invalid="Boolean(previewVideoError || errors.preview_video)"
                  :disabled="busy || previewVideoMaxBytes === null"
                  @change="selectPreviewVideo"
                />
                <small v-if="previewVideoFile" class="field-help">
                  {{ previewVideoFile.name }} · {{ formatFileSize(previewVideoFile.size) }}
                </small>
                <small
                  v-else-if="previewVideoStatus === 'available' && previewVideoSizeBytes !== null"
                  class="field-help"
                >
                  {{ t('Saved preview video') }} · {{ formatFileSize(previewVideoSizeBytes) }}
                </small>
                <Button
                  v-if="previewVideoFile || previewVideoPendingRemove"
                  type="button"
                  :label="t('Cancel video change')"
                  severity="secondary"
                  outlined
                  :disabled="busy"
                  @click="cancelPreviewVideoSelection"
                />
                <Button
                  v-else-if="previewVideoHasReference"
                  type="button"
                  :label="t('Remove animated preview')"
                  icon="pi pi-trash"
                  severity="secondary"
                  outlined
                  :disabled="busy"
                  @click="togglePreviewVideoRemoval"
                />
              </div>
            </div>
            <div
              v-if="busy && previewVideoFile"
              class="template-preview-video-progress"
              role="status"
            >
              <progress
                max="100"
                :value="
                  previewVideoTransferProgress === null ? undefined : previewVideoTransferProgress
                "
                :aria-label="t('Uploading animated preview')"
              ></progress>
              <small aria-live="polite">
                {{
                  previewVideoTransferProgress === 100
                    ? t('Upload complete; waiting for server confirmation.')
                    : previewVideoTransferProgress === null
                      ? t('Uploading preview video…')
                      : t('Uploading preview video: {progress}%.', {
                          progress: previewVideoTransferProgress,
                        })
                }}
              </small>
            </div>
            <Message v-if="previewVideoConfigError" severity="error" :closable="false" role="alert">
              {{ previewVideoConfigError }}
            </Message>
            <Message v-if="previewVideoStorageError" severity="warn" :closable="false" role="alert">
              <div class="template-preview-video-warning">
                <span>{{ previewVideoStorageError }}</span>
                <Button
                  type="button"
                  :label="t('Retry check')"
                  size="small"
                  severity="warn"
                  text
                  :disabled="previewVideoStatusLoading"
                  @click="retryPreviewVideoStatus"
                />
              </div>
            </Message>
            <Message v-else-if="previewVideoStatus === 'missing'" severity="warn" :closable="false">
              {{ t('The saved video file is missing. Replace it or remove its reference.') }}
            </Message>
            <Message v-if="previewVideoPendingRemove" severity="secondary" :closable="false">
              {{
                t(
                  'Save the template to remove the current video. You can cancel this change first.',
                )
              }}
            </Message>
            <Message
              v-if="previewVideoError"
              id="template-preview-video-error"
              severity="error"
              :closable="false"
              role="alert"
            >
              {{ previewVideoError }}
            </Message>
          </section>
          <Message v-if="!editing" severity="secondary" :closable="false">{{
            t('Save the template details first to upload its project files.')
          }}</Message></template
        >
        <div
          v-if="
            Object.keys(errors).some(
              (key) => !['name', 'slug', 'description', 'preview_video'].includes(key),
            )
          "
          class="field-error"
          role="alert"
        >
          <p v-for="(messages, key) in errors" :key="key">
            {{ messages.map((message) => t(message)).join(' ') }}
          </p>
        </div>
      </form>
      <section
        v-if="isTemplates && editing && auth.canManageTemplates"
        class="admin-editor-form template-version-form"
      >
        <div class="editor-section-heading">
          <span class="step-number">04</span>
          <div>
            <h3>{{ t('Project files and versions') }}</h3>
            <p>
              {{
                t(
                  'Each upload creates an immutable version. Existing projects keep their original version.',
                )
              }}
            </p>
          </div>
        </div>
        <Message v-if="uploadError" severity="error" :closable="false">{{
          t(uploadError)
        }}</Message>
        <div class="form-field">
          <label>{{ t('Project package') }}</label>
          <FileUpload
            :key="uploadKey"
            mode="basic"
            accept=".zip,.html,.htm"
            :max-file-size="20971520"
            custom-upload
            :auto="false"
            :choose-label="t('Choose ZIP or HTML')"
            :disabled="busy || versionLoading"
            @select="selectUpload"
          >
            <template #filelabel="{ class: fileLabelClass }">
              <span :class="fileLabelClass">{{ archive?.name || currentPackageLabel }}</span>
            </template>
          </FileUpload>
          <small class="field-help">{{ t('Upload size and asset limits') }}</small>
          <small v-if="!archive && versions.length" class="field-help">
            {{ t('Current HTML entrypoint') }}: {{ versions[0].entrypoint }}.
            {{ t('Upload a new package only to replace the base code.') }}
          </small>
        </div>
        <div v-if="!standaloneHtmlSelected" class="form-field">
          <label for="version-entrypoint">{{ t('HTML entrypoint') }}</label>
          <InputText
            id="version-entrypoint"
            v-model="entrypoint"
            maxlength="200"
            placeholder="index.html"
            :disabled="busy || versionLoading"
          />
        </div>
        <div class="form-field">
          <label for="editable-schema">{{ t('Editable properties JSON') }}</label>
          <Textarea
            id="editable-schema"
            v-model="editableSchema"
            rows="10"
            :disabled="busy || versionLoading"
            :invalid="!!schemaSyntaxError"
            class="schema-input"
            spellcheck="false"
            @input="uploadError = ''"
          />
          <small v-if="schemaSyntaxError" class="field-error" role="alert">{{
            t(schemaSyntaxError)
          }}</small>
          <small v-if="embeddedSchemaLoaded" class="field-help">{{
            t('Editable schema loaded from the ZIP.')
          }}</small>
          <small class="field-help">{{ t('HTML binding guide') }}</small>
          <small v-if="versions.length" class="field-help">{{
            t('Original package files stay unchanged.')
          }}</small>
        </div>
        <div class="version-actions">
          <Button
            v-if="versions.length"
            type="button"
            icon="pi pi-external-link"
            :label="t('Probar edición visual')"
            severity="secondary"
            outlined
            :disabled="busy || versionLoading"
            :loading="busy"
            @click="tryVisualEditor"
          />
          <Button
            type="button"
            icon="pi pi-upload"
            :label="t('Upload new version')"
            :disabled="!archive || !!schemaSyntaxError"
            :loading="busy"
            @click="uploadVersion"
          />
          <Button
            v-if="archive"
            type="button"
            icon="pi pi-eye"
            :label="t('Preview package')"
            severity="secondary"
            outlined
            :disabled="busy || !!schemaSyntaxError"
            :loading="busy"
            @click="previewUploadedVersion()"
          />
          <Button
            v-if="versions.length"
            type="button"
            icon="pi pi-save"
            :label="t('Save JSON configuration')"
            severity="secondary"
            outlined
            :disabled="busy || !!archive || !schemaDirty || !!schemaSyntaxError"
            :loading="busy"
            @click="persistSchema()"
          />
          <Button
            v-if="versions.length"
            type="button"
            icon="pi pi-replay"
            :label="t('Restore original configuration')"
            severity="secondary"
            text
            :disabled="busy || !!archive"
            @click="restoreSchema"
          />
          <Button
            v-if="versions.length"
            type="button"
            icon="pi pi-eye"
            :label="t('Save and preview')"
            severity="secondary"
            outlined
            :disabled="busy || !!archive || !!schemaSyntaxError"
            @click="previewContent"
          />
        </div>
        <div v-if="versions.length" class="test-projects-section">
          <div class="editor-section-heading">
            <span class="step-number">04</span>
            <div>
              <h3>{{ t('Test projects') }}</h3>
              <p>{{ t('Create projects to test without a customer plan') }}</p>
            </div>
          </div>
          <Message v-if="testProjectsLoading" severity="secondary" :closable="false">
            {{ t('Loading test projects') }}
          </Message>
          <Message v-else-if="!testProjects.length" severity="secondary" :closable="false">
            {{ t('No test projects yet') }}
          </Message>
          <div v-else class="template-version-list admin-test-projects">
            <div v-for="testProject in testProjects" :key="testProject.id">
              <span>
                <strong>{{ testProject.name }}</strong>
                <small>{{ t('Revision') }} {{ testProject.last_revision }}</small>
              </span>
              <div class="row-actions">
                <Button
                  icon="pi pi-pencil"
                  text
                  rounded
                  severity="secondary"
                  :aria-label="t('Edit test project') + ': ' + testProject.name"
                  :disabled="busy"
                  @click="router.push(`/editor/projects/${testProject.id}`)"
                />
                <Button
                  icon="pi pi-eye"
                  text
                  rounded
                  severity="secondary"
                  :aria-label="t('Preview') + ': ' + testProject.name"
                  :disabled="busy"
                  @click="previewTestProject(testProject)"
                />
                <Button
                  icon="pi pi-trash"
                  text
                  rounded
                  severity="danger"
                  :aria-label="t('Delete') + ': ' + testProject.name"
                  :disabled="busy"
                  @click="removeTestProject(testProject)"
                />
              </div>
            </div>
          </div>
        </div>
        <div v-if="versions.length" class="template-version-list">
          <div v-for="version in versions.slice(0, 5)" :key="version.id">
            <span>{{ t('Version') }} {{ version.number }} / {{ version.entrypoint }}</span>
            <Tag
              :value="t('thumbnail.' + version.thumbnail_status)"
              :severity="version.thumbnail_status === 'ready' ? 'success' : 'secondary'"
            />
          </div>
        </div>
      </section>
      <template #footer
        ><Button
          :label="t('Cancel')"
          severity="secondary"
          outlined
          :disabled="busy"
          @click="visible = false" /><Button
          type="submit"
          form="admin-item-form"
          :disabled="coverBusy || englishCoverBusy"
          icon="pi pi-check"
          :label="t('Save changes')"
          :loading="busy"
      /></template>
    </Dialog>
    <Dialog
      v-model:visible="previewVisible"
      modal
      :header="t('Preview')"
      :style="{ width: '1100px' }"
      :breakpoints="{ '1150px': '95vw' }"
      @hide="projectPreview = ''"
    >
      <Message v-if="previewHasExternalResources" severity="warn" :closable="false">
        {{
          t(
            'External resources found. This preview needs an internet connection; the package will not work offline until those resources are included locally.',
          )
        }}
      </Message>
      <div class="workspace-preview-pane">
        <iframe
          v-if="projectPreview"
          :src="projectPreview"
          sandbox="allow-scripts"
          referrerpolicy="no-referrer"
          :title="t('Isolated template preview')"
        ></iframe>
      </div>
    </Dialog>
  </section>
</template>
