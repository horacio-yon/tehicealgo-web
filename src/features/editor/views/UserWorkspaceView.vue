<script setup>
import { templatePresentationMedia } from '@/shared/services/templatePresentationMedia.js'
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import Select from 'primevue/select'
import SelectButton from 'primevue/selectbutton'
import Paginator from 'primevue/paginator'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Dialog from 'primevue/dialog'
import Tag from 'primevue/tag'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import { useConfirm } from 'primevue/useconfirm'
import { useLocale, readPreference } from '@/core/i18n.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import {
  workspaceService,
  isolatedPreviewUrl,
  workspaceTemplatePreviewMode,
} from '@/shared/services/workspace.js'
import { apiUrl } from '@/core/api.js'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import TemplateThumbnail from '@/features/editor/components/TemplateThumbnail.vue'
import WorkspaceTemplateActions from '@/features/editor/components/WorkspaceTemplateActions.vue'
import PublicationDialog from '@/features/editor/components/PublicationDialog.vue'
import PageContainer from '@/features/editor/components/PageContainer.vue'
const props = defineProps({ mode: { type: String, default: 'home' } })
const { t, locale } = useLocale(),
  workspace = useWorkspaceStore(),
  auth = useAuthStore(),
  router = useRouter(),
  route = useRoute(),
  toast = useToast(),
  confirm = useConfirm()
const projects = computed(() => ['projects', 'publications'].includes(props.mode))
const showPublicationQuota = computed(() => props.mode !== 'publications')
const activePublicationCount = computed(() => workspace.overview?.metrics?.published)
const activePublicationLimit = computed(
  () => workspace.overview?.capabilities?.max_active_publications,
)
const quotaExemptActivePublicationCount = computed(
  () => workspace.overview?.capabilities?.quota_exempt_active_publications,
)
const hasQuotaExemptActivePublications = computed(
  () =>
    Number.isInteger(quotaExemptActivePublicationCount.value) &&
    quotaExemptActivePublicationCount.value > 0,
)
const hasPublicationQuota = computed(
  () =>
    Number.isInteger(activePublicationCount.value) &&
    Number.isInteger(activePublicationLimit.value),
)
const overLimitPublicationCount = computed(() =>
  hasPublicationQuota.value
    ? Math.max(0, activePublicationCount.value - activePublicationLimit.value)
    : 0,
)
const publicationQuotaOverLimit = computed(() => overLimitPublicationCount.value > 0)
const publicationQuotaFull = computed(
  () => hasPublicationQuota.value && activePublicationCount.value === activePublicationLimit.value,
)
const items = ref([]),
  categories = ref([]),
  loading = ref(false),
  error = ref(''),
  busy = ref(false),
  page = ref(0),
  rows = ref(12),
  total = ref(0)
const search = ref(typeof route.query.q === 'string' ? route.query.q : ''),
  category = ref(null),
  tier = ref(null),
  status = ref(null)
const view = ref(
  readPreference('manage-template.workspace-view', 'grid') === 'list' ? 'list' : 'grid',
)
const previewOpen = ref(false),
  previewUrl = ref(''),
  previewItem = ref(null),
  previewError = ref(''),
  previewLoading = ref(false),
  frameLoading = ref(false)
const restrictedPreviewMode = computed(() =>
  workspaceTemplatePreviewMode(previewItem.value, projects.value, locale.value),
)
const restrictedPreviewVideoUrl = computed(() =>
  restrictedPreviewMode.value === 'video'
    ? apiUrl(templatePresentationMedia(previewItem.value, locale.value).preview_video_url)
    : '',
)
const restrictedPreviewCoverOnly = computed(() => restrictedPreviewMode.value === 'cover')
const restrictedPreviewNeedsPurchase = computed(
  () =>
    !projects.value && previewItem.value?.is_premium && previewItem.value?.rights?.preview !== true,
)
const publicationOpen = ref(false),
  publicationProject = ref(null),
  accessItem = ref(null)
let listRequest = 0,
  previewRequest = 0,
  poll
const heading = computed(() =>
  t(
    {
      home: 'Your next project starts here.',
      projects: 'My templates',
      explore: 'Explore templates',
      publications: 'My publications',
    }[props.mode],
  ),
)
const statusOptions = computed(() =>
  ['draft', 'customized', 'published'].map((value) => ({ value, label: t(value) })),
)
const tiers = computed(() =>
  ['free', 'premium'].map((value) => ({ value, label: t(value === 'free' ? 'Free' : 'Premium') })),
)
const metrics = [
  ['available', 'Available templates', 'pi-compass'],
  ['customized', 'My projects', 'pi-pencil'],
  ['purchased', 'Purchased templates', 'pi-shopping-bag'],
  ['published', 'Published projects', 'pi-globe'],
]
const emptyTitle = computed(() =>
  t(
    props.mode === 'publications'
      ? 'No publications yet'
      : projects.value
        ? 'No projects yet'
        : 'No templates found.',
  ),
)
const emptyDescription = computed(() =>
  t(
    props.mode === 'publications'
      ? 'Projects you publish will appear here.'
      : projects.value
        ? 'Choose an authorized template to create your first project.'
        : 'Try another search or clear the filters.',
  ),
)
const statusSeverity = (value) =>
  ({ published: 'success', customized: 'info', draft: 'secondary', suspended: 'warn' })[value] ||
  'secondary'
function changeView(value) {
  view.value = value
  try {
    localStorage.setItem('manage-template.workspace-view', value)
  } catch {
    /* Storage is optional. */
  }
}
function message(failure) {
  toast.add({
    severity: 'error',
    summary: t('The request could not be completed.'),
    detail: t(failure.message),
    life: 6000,
  })
}
async function load(reset = false, silent = false) {
  if (reset) page.value = 0
  const current = ++listRequest
  if (!silent) loading.value = true
  error.value = ''
  try {
    const filters = {
      page: page.value + 1,
      per_page: rows.value,
      q: search.value,
      category: category.value,
      tier: tier.value,
      ...(projects.value
        ? { status: props.mode === 'publications' ? 'published' : status.value }
        : {}),
    }
    const result = await (projects.value
      ? workspaceService.projects(filters)
      : workspaceService.templates(filters))
    if (current === listRequest) {
      items.value = result.data
      total.value = result.meta.total
    }
  } catch (failure) {
    if (current === listRequest) error.value = failure.message
  } finally {
    if (current === listRequest) loading.value = false
  }
}
function clear() {
  search.value = ''
  category.value = null
  tier.value = null
  status.value = null
  load(true)
}
async function edit(item) {
  busy.value = true
  try {
    const id = projects.value
      ? item.id
      : item.project_id || (await workspaceService.create(item)).data.id
    workspace.refresh().catch(() => {})
    await router.push('/editor/projects/' + id)
  } catch (failure) {
    message(failure)
  } finally {
    busy.value = false
  }
}
async function openPreview(item) {
  const current = ++previewRequest
  previewItem.value = item
  previewOpen.value = true
  previewLoading.value = true
  previewError.value = ''
  frameLoading.value = true
  if (workspaceTemplatePreviewMode(item, projects.value) !== 'interactive') {
    if (current === previewRequest) {
      previewUrl.value = ''
      previewLoading.value = false
      frameLoading.value = false
    }
    return
  }
  try {
    await workspace.ensure()
    const response = projects.value
      ? await workspaceService.project(item.id)
      : await workspaceService.previewTemplate(item.id)
    const preview = projects.value ? response.preview : response.data
    if (!preview) throw new Error('Preview is not available.')
    const url = isolatedPreviewUrl(preview.url, workspace.overview.capabilities.preview_origin)
    if (current === previewRequest) {
      frameLoading.value = true
      previewUrl.value = url
    }
  } catch (failure) {
    if (current === previewRequest) {
      previewError.value = failure.message
      previewUrl.value = ''
      frameLoading.value = false
    }
  } finally {
    if (current === previewRequest) previewLoading.value = false
  }
}
function closePreview() {
  previewRequest++
  previewUrl.value = ''
  previewItem.value = null
  previewLoading.value = false
}
async function publish(item) {
  busy.value = true
  try {
    publicationProject.value = projects.value
      ? item
      : item.project_id
        ? (await workspaceService.project(item.project_id)).data
        : (await workspaceService.create(item)).data
    publicationOpen.value = true
  } catch (failure) {
    message(failure)
  } finally {
    busy.value = false
  }
}
function afterPublished() {
  load()
  workspace.refresh().catch(() => {})
}
function unpublish(item) {
  confirm.require({
    header: t('Unpublish project'),
    message: t('The public subdomain will stop serving this project.'),
    acceptLabel: t('Unpublish'),
    rejectLabel: t('Cancel'),
    acceptProps: { severity: 'warn' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: async () => {
      busy.value = true
      try {
        await workspaceService.unpublish(item.id)
        await load()
        workspace.refresh().catch(() => {})
        toast.add({ severity: 'success', summary: t('Project unpublished'), life: 3500 })
      } catch (failure) {
        message(failure)
      } finally {
        busy.value = false
      }
    },
  })
}
async function download(item) {
  busy.value = true
  try {
    await workspaceService.download(projects.value ? 'projects' : 'templates', item.id)
  } catch (failure) {
    message(failure)
  } finally {
    busy.value = false
  }
}
function paginate(event) {
  page.value = event.page
  rows.value = event.rows
  load()
}
onMounted(() => {
  load()
  catalogService
    .categories()
    .then((result) => {
      categories.value = result.data
    })
    .catch(() => {})
  poll = setInterval(() => {
    if (
      document.visibilityState === 'visible' &&
      !loading.value &&
      items.value.some((item) => ['queued', 'rendering'].includes(item.thumbnail?.status))
    )
      load(false, true)
  }, 8000)
})
onUnmounted(() => {
  listRequest++
  previewRequest++
  clearInterval(poll)
})
</script>
<template>
  <PageContainer variant="wide">
    <section class="admin-page user-workspace-page">
      <div class="page-heading" :class="{ 'workspace-welcome': props.mode === 'home' }">
        <div>
          <span class="section-kicker">
            {{
              props.mode === 'home'
                ? t('Hello,') + ' ' + auth.user?.name?.split(' ')[0]
                : t('Your workspace')
            }}
          </span>
          <h1>{{ heading }}</h1>
          <p>
            {{
              t(
                projects
                  ? 'Your projects, independent versions and publications in one place.'
                  : 'Find a template, make it your own and build your next website.',
              )
            }}
          </p>
        </div>
        <RouterLink
          v-if="props.mode !== 'explore'"
          to="/dashboard/explore"
          class="p-button p-component"
        >
          <i class="pi pi-compass" aria-hidden="true"></i>
          {{ t('Explore') }}
        </RouterLink>
      </div>

      <div v-if="props.mode === 'home'" class="metric-grid">
        <article
          v-for="[key, label, icon] in metrics"
          :key="key"
          class="metric-card"
          :class="`metric-card--${key}`"
        >
          <div class="metric-top">
            <span class="metric-icon"><i :class="['pi', icon]" aria-hidden="true"></i></span>
            <span class="metric-indicator" aria-hidden="true"></span>
          </div>
          <span class="metric-label">{{ t(label) }}</span>
          <Skeleton v-if="!workspace.overview" width="5rem" height="2.5rem" />
          <strong v-else>{{ workspace.overview.metrics[key] }}</strong>
        </article>
      </div>
      <p v-if="props.mode === 'home'" class="metric-note">
        {{ t('Based on your current access') }}
      </p>

      <section
        v-if="showPublicationQuota"
        class="publication-quota-panel"
        aria-labelledby="publication-quota-title"
      >
        <div class="publication-quota-copy">
          <span class="section-kicker">{{ t('Plan capacity') }}</span>
          <h2 id="publication-quota-title">{{ t('Active publications') }}</h2>
          <p v-if="hasPublicationQuota" class="publication-quota-count" aria-live="polite">
            <template v-if="publicationQuotaOverLimit">
              {{
                t('activePublicationCountOverLimit', {
                  used: activePublicationCount,
                  limit: activePublicationLimit,
                })
              }}
            </template>
            <template v-else>
              {{
                t('activePublicationCount', {
                  used: activePublicationCount,
                  limit: activePublicationLimit,
                })
              }}
            </template>
          </p>
          <p
            v-if="hasPublicationQuota && hasQuotaExemptActivePublications"
            class="publication-quota-note"
          >
            {{
              t(
                quotaExemptActivePublicationCount === 1
                  ? 'One active publication has a quota exemption.'
                  : 'Multiple active publications have quota exemptions.',
                { count: quotaExemptActivePublicationCount },
              )
            }}
          </p>
          <Skeleton
            v-if="!hasPublicationQuota && (!workspace.overview || workspace.loading)"
            width="14rem"
            height="1.5rem"
          />
          <p v-else-if="!hasPublicationQuota" class="publication-quota-unavailable">
            {{ t('Publication limit unavailable') }}
          </p>
          <Message
            v-if="publicationQuotaOverLimit"
            severity="warn"
            :closable="false"
            data-publication-quota-over-limit
          >
            {{
              t(
                hasQuotaExemptActivePublications
                  ? overLimitPublicationCount === 1
                    ? 'One active publication that uses plan quota is above the limit.'
                    : 'Multiple active publications that use plan quota are above the limit.'
                  : overLimitPublicationCount === 1
                    ? 'One active publication is above the limit.'
                    : 'Multiple active publications are above the limit.',
                { count: overLimitPublicationCount },
              )
            }}
          </Message>
          <Message
            v-if="publicationQuotaFull"
            severity="warn"
            :closable="false"
            data-publication-quota-full
          >
            {{
              t(
                hasQuotaExemptActivePublications
                  ? 'Your plan publication quota is full. Unpublish a publication that uses plan quota to make room.'
                  : 'Your plan already uses all available publications. Unpublish one to free up a slot.',
              )
            }}
          </Message>
        </div>
        <RouterLink
          to="/dashboard/publications"
          class="p-button p-component publication-quota-link"
        >
          <i class="pi pi-list" aria-hidden="true"></i>
          {{ t('My publications') }}
        </RouterLink>
      </section>

      <Message v-if="error" severity="error" :closable="false">
        <div class="error-retry">
          <span>{{ t(error) }}</span>
          <Button :label="t('Try again')" text @click="load()" />
        </div>
      </Message>

      <div v-if="props.mode === 'home'" class="workspace-collection-heading">
        <div>
          <span class="section-kicker">{{ t('Your workspace') }}</span>
          <h2>{{ t('Explore the collection') }}</h2>
        </div>
        <span class="workspace-collection-count">{{ t('templateCount', total) }}</span>
      </div>

      <div class="workspace-collection-toolbar">
        <form class="workspace-filters" @submit.prevent="load(true)">
          <span class="search-input">
            <i class="pi pi-search" aria-hidden="true"></i>
            <InputText
              v-model="search"
              :placeholder="t('Search templates')"
              :aria-label="t('Search')"
              maxlength="100"
            />
          </span>
          <Select
            v-model="category"
            :options="categories"
            :option-label="(item) => taxonomyName(item, locale)"
            option-value="slug"
            :placeholder="t('All categories')"
            show-clear
            filter
            :aria-label="t('Category')"
            @change="load(true)"
          />
          <Select
            v-model="tier"
            :options="tiers"
            option-label="label"
            option-value="value"
            :placeholder="t('All templates')"
            show-clear
            :aria-label="t('Collection')"
            @change="load(true)"
          />
          <Select
            v-if="props.mode === 'projects'"
            v-model="status"
            :options="statusOptions"
            option-label="label"
            option-value="value"
            :placeholder="t('All statuses')"
            show-clear
            :aria-label="t('Status')"
            @change="load(true)"
          />
          <Button
            type="submit"
            icon="pi pi-search"
            :aria-label="t('Search')"
            :title="t('Search')"
            :loading="loading"
            outlined
            severity="secondary"
          />
          <Button
            type="button"
            icon="pi pi-filter-slash"
            :aria-label="t('Clear filters')"
            :title="t('Clear filters')"
            text
            severity="secondary"
            :disabled="loading"
            @click="clear"
          />
        </form>
        <SelectButton
          :model-value="view"
          :options="['grid', 'list']"
          :allow-empty="false"
          :aria-label="t('View mode')"
          @update:model-value="changeView"
        >
          <template #option="{ option }">
            <i
              :class="option === 'grid' ? 'pi pi-th-large' : 'pi pi-list'"
              :aria-label="t(option === 'grid' ? 'Grid view' : 'List view')"
            ></i>
          </template>
        </SelectButton>
      </div>

      <div class="workspace-results" :aria-busy="loading">
        <div class="workspace-result-count">
          <span>{{ t(projects ? 'projectCount' : 'templateCount', total) }}</span>
          <span v-if="loading" role="status">{{ t('Loading your collection') }}</span>
        </div>
        <div v-if="loading && !items.length" class="workspace-template-grid">
          <div v-for="index in 6" :key="index" class="workspace-template-card">
            <Skeleton width="100%" height="200px" />
            <div class="workspace-card-body">
              <Skeleton width="70%" height="1.3rem" />
              <Skeleton width="100%" height="3rem" />
            </div>
          </div>
        </div>
        <div v-else-if="!items.length && !error" class="admin-surface table-empty workspace-empty">
          <span class="empty-icon"><i class="pi pi-inbox" aria-hidden="true"></i></span>
          <h3>{{ emptyTitle }}</h3>
          <p>{{ emptyDescription }}</p>
          <RouterLink v-if="projects" to="/dashboard/explore" class="p-button p-component">
            {{ t('Explore') }}
          </RouterLink>
          <Button v-else :label="t('Clear filters')" text @click="clear" />
        </div>
        <div v-else-if="view === 'grid'" class="workspace-template-grid">
          <article v-for="item in items" :key="item.id" class="workspace-template-card">
            <TemplateThumbnail
              :thumbnail="item.thumbnail"
              :cover="projects ? item.cover : templatePresentationMedia(item, locale).cover"
              :name="item.name"
            />
            <div class="workspace-card-body">
              <div class="workspace-card-meta">
                <Tag
                  class="workspace-category-tag"
                  :value="taxonomyName(item.category, locale) || t('Uncategorized')"
                  severity="secondary"
                />
                <Tag
                  :value="t(item.is_premium ? 'Premium' : 'Free')"
                  :severity="item.is_premium ? 'warn' : 'secondary'"
                />
                <Tag
                  v-if="item.access_sources?.includes('admin_grant')"
                  :value="t('Administrative grant')"
                  severity="info"
                />
              </div>
              <h2>{{ item.name }}</h2>
              <p class="workspace-card-description">{{ item.description }}</p>
              <div class="workspace-card-status">
                <Tag :value="t(item.status)" :severity="statusSeverity(item.status)" rounded />
                <span v-if="projects" class="muted">
                  {{ t('Revision') }} {{ item.last_revision }}
                </span>
                <span v-else-if="item.is_premium" class="muted">
                  {{ t(formatPrice(item.prices?.[0], locale === 'es' ? 'es-PE' : 'en-US')) }}
                </span>
              </div>
              <WorkspaceTemplateActions
                :item="item"
                :project="projects"
                :busy="busy"
                @edit="edit(item)"
                @preview="openPreview(item)"
                @publish="publish(item)"
                @download="download(item)"
                @unpublish="unpublish(item)"
                @access="accessItem = item"
              />
              <a
                v-if="item.publication?.live"
                :href="item.publication.url"
                target="_blank"
                rel="noopener noreferrer"
                class="publication-link"
              >
                {{
                  item.publication.is_custom_subdomain
                    ? item.publication.subdomain
                    : t('Generated share link')
                }}
                <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
              </a>
            </div>
          </article>
        </div>
        <div v-else class="admin-surface">
          <DataTable
            class="workspace-list-table"
            :value="items"
            data-key="id"
            :loading="loading"
            scrollable
            :table-style="{ minWidth: '750px' }"
          >
            <Column :header="t('Name')">
              <template #body="{ data }">
                <div class="workspace-list-name">
                  <TemplateThumbnail
                    :thumbnail="data.thumbnail"
                    :cover="projects ? data.cover : templatePresentationMedia(data, locale).cover"
                    :name="data.name"
                  />
                  <div>
                    <strong>{{ data.name }}</strong>
                    <Tag
                      class="workspace-category-tag"
                      :value="taxonomyName(data.category, locale) || t('Uncategorized')"
                      severity="secondary"
                    />
                    <Tag
                      v-if="data.access_sources?.includes('admin_grant')"
                      :value="t('Administrative grant')"
                      severity="info"
                    />
                  </div>
                </div>
              </template>
            </Column>
            <Column :header="t('Status')">
              <template #body="{ data }">
                <Tag :value="t(data.status)" :severity="statusSeverity(data.status)" rounded />
              </template>
            </Column>
            <Column :header="t('Collection')">
              <template #body="{ data }">
                <Tag
                  :value="t(data.is_premium ? 'Premium' : 'Free')"
                  :severity="data.is_premium ? 'warn' : 'secondary'"
                />
              </template>
            </Column>
            <Column :header="t('Actions')">
              <template #body="{ data }">
                <WorkspaceTemplateActions
                  :item="data"
                  :project="projects"
                  :busy="busy"
                  compact
                  @edit="edit(data)"
                  @preview="openPreview(data)"
                  @publish="publish(data)"
                  @download="download(data)"
                  @unpublish="unpublish(data)"
                  @access="accessItem = data"
                />
              </template>
            </Column>
          </DataTable>
        </div>
      </div>
      <Paginator
        v-if="total > rows"
        :first="page * rows"
        :rows="rows"
        :total-records="total"
        :rows-per-page-options="[12, 24, 48]"
        @page="paginate"
      />

      <Dialog
        v-model:visible="previewOpen"
        modal
        :header="previewItem?.name || t('Preview')"
        class="workspace-preview-dialog"
        :style="{ width: '1100px' }"
        :breakpoints="{ '1150px': '95vw' }"
        @hide="closePreview"
      >
        <Message v-if="previewError" severity="error" :closable="false">
          {{ t(previewError) }}
          <Button :label="t('Try again')" text @click="openPreview(previewItem)" />
        </Message>
        <div class="workspace-preview-pane">
          <Skeleton v-if="previewLoading || frameLoading" width="100%" height="100%" />
          <video
            v-if="restrictedPreviewVideoUrl"
            class="workspace-preview-video"
            :key="locale + restrictedPreviewVideoUrl"
            :src="restrictedPreviewVideoUrl"
            :poster="
              templatePresentationMedia(previewItem, locale).cover?.url
                ? apiUrl(templatePresentationMedia(previewItem, locale).cover.url)
                : undefined
            "
            controls
            playsinline
            preload="metadata"
            :aria-label="t('Premium template preview video')"
          ></video>
          <div v-else-if="restrictedPreviewCoverOnly" class="workspace-preview-cover">
            <TemplateThumbnail
              :thumbnail="{ status: 'missing' }"
              :cover="templatePresentationMedia(previewItem, locale).cover"
              :name="previewItem?.name"
            />
          </div>
          <iframe
            v-if="previewUrl"
            :key="previewUrl"
            :src="previewUrl"
            sandbox="allow-scripts"
            referrerpolicy="no-referrer"
            :title="t('Isolated template preview')"
            @load="frameLoading = false"
          ></iframe>
        </div>
        <template #footer>
          <Button
            v-if="!restrictedPreviewNeedsPurchase"
            icon="pi pi-refresh"
            :label="t('Refresh preview')"
            text
            severity="secondary"
            :disabled="previewLoading"
            @click="openPreview(previewItem)"
          />
          <RouterLink
            v-if="restrictedPreviewNeedsPurchase"
            :to="{ path: '/catalog', query: { template: previewItem.slug } }"
            class="p-button p-component"
          >
            {{ t('View purchase options') }}
          </RouterLink>
          <Button :label="t('Close')" severity="secondary" @click="previewOpen = false" />
        </template>
      </Dialog>

      <PublicationDialog
        v-model="publicationOpen"
        :project="publicationProject"
        @published="afterPublished"
      />
      <Dialog
        :visible="!!accessItem"
        modal
        :header="t('Access options')"
        :style="{ width: '500px' }"
        :breakpoints="{ '600px': '95vw' }"
        @update:visible="
          (value) => {
            if (!value) accessItem = null
          }
        "
      >
        <p>
          {{
            t('Template access depends on your active plan and the rights in a verified purchase.')
          }}
        </p>
        <Message severity="info" :closable="false">
          {{ t('Checkout is not configured. No payment or access grant will be simulated.') }}
        </Message>
        <template #footer>
          <RouterLink to="/dashboard/subscription" class="p-button p-component">
            {{ t('View my subscription') }}
          </RouterLink>
          <Button :label="t('Close')" severity="secondary" text @click="accessItem = null" />
        </template>
      </Dialog>
    </section>
  </PageContainer>
</template>
