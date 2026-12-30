<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '@/core/i18n.js'
import { adminService } from '@/features/admin/services/admin.js'
import { useAuthStore } from '@/shared/stores/auth.js'

const { t, locale } = useLocale()
const confirm = useConfirm()
const toast = useToast()
const auth = useAuthStore()
const users = ref([])
const userTotal = ref(0)
const userPage = ref(1)
const userRows = ref(20)
const compactUsersTable = ref(false)
const query = ref('')
const loadingUsers = ref(false)
const userError = ref('')
const emailVerificationUpdates = ref({})
const projectsVisible = ref(false)
const selectedUser = ref(null)
const projects = ref([])
const projectTotal = ref(0)
const projectPage = ref(1)
const projectRows = ref(10)
const loadingProjects = ref(false)
const projectError = ref('')
const deletingProjectId = ref(null)
const grantsVisible = ref(false)
const grantUser = ref(null)
const grants = ref([])
const grantTemplates = ref([])
const grantTemplateId = ref(null)
const grantPriceId = ref(null)
const grantTemplateError = ref('')
const grantsError = ref('')
const grantsLoading = ref(false)
const grantTemplatesLoading = ref(false)
const grantSaving = ref(false)
const grantRevokingId = ref(null)
const selectedGrantTemplate = computed(
  () => grantTemplates.value.find((template) => template.id === grantTemplateId.value) || null,
)
const grantPriceOptions = computed(() =>
  (selectedGrantTemplate.value?.prices || [])
    .filter((price) => price.is_active)
    .map((price) => ({
      ...price,
      label: `${price.currency} ${formatPrice(price)} · ${grantRightsLabel(price.rights)}`,
    })),
)
const canSubmitGrant = computed(
  () =>
    Boolean(grantUser.value && selectedGrantTemplate.value) &&
    (!selectedGrantTemplate.value.is_premium || Boolean(grantPriceId.value)),
)
let usersRequest = 0
let projectsRequest = 0
const publicationClock = ref(performance.now())
let projectsReceivedAt = performance.now()
let publicationTimer
const expiryRefreshAttempts = ref(new Map())
const expiryRefreshExhausted = computed(() =>
  projects.value.some(
    (project) =>
      publicationStatus(project.publication) === 'verifying' &&
      (expiryRefreshAttempts.value.get(`${project.id}:${project.publication.effective_expires_at}`)
        ?.count || 0) >= 3,
  ),
)

function stopPublicationClock() {
  clearInterval(publicationTimer)
  publicationTimer = undefined
}

function remainingSeconds(publication) {
  if (!publication?.effective_expires_at) return null
  const elapsed = publicationClock.value - projectsReceivedAt
  const now = Date.parse(publication.server_now) + elapsed
  return Math.max(0, Math.ceil((Date.parse(publication.effective_expires_at) - now) / 1000))
}

function remainingTime(publication) {
  const seconds = remainingSeconds(publication)
  if (seconds === null) return ''
  return t('Publication countdown', {
    days: Math.floor(seconds / 86400),
    hours: Math.floor((seconds % 86400) / 3600),
    minutes: Math.floor((seconds % 3600) / 60),
    seconds: seconds % 60,
  })
}

function publicationStatus(publication) {
  if (publication?.status === 'live' && remainingSeconds(publication) === 0) return 'verifying'
  return publication?.status || 'never'
}

function publicationDate(publication) {
  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: publication.timezone,
  }).format(new Date(publication.effective_expires_at))
}

function tickPublications() {
  publicationClock.value = performance.now()
  if (loadingProjects.value) return
  let refresh = false
  for (const project of projects.value) {
    const publication = project.publication
    const key = `${project.id}:${publication?.effective_expires_at}`
    const attempt = expiryRefreshAttempts.value.get(key) || { count: 0, nextAt: 0 }
    if (
      publication?.status === 'live' &&
      remainingSeconds(publication) === 0 &&
      attempt.count < 3 &&
      publicationClock.value >= attempt.nextAt
    ) {
      expiryRefreshAttempts.value.set(key, {
        count: attempt.count + 1,
        nextAt: publicationClock.value + 5000 * 2 ** attempt.count,
      })
      refresh = true
    }
  }
  if (refresh && !loadingProjects.value) loadProjects()
}

async function copyPublication(url) {
  try {
    await navigator.clipboard.writeText(url)
    toast.add({ severity: 'success', summary: t('Link copied'), life: 3000 })
  } catch {
    toast.add({ severity: 'error', summary: t('Could not copy link'), life: 4000 })
  }
}

watch(
  projectsVisible,
  (visible) => {
    if (!visible) {
      stopPublicationClock()
      projectsRequest++
    }
  },
  { flush: 'sync' },
)
let grantsRequest = 0
let grantTemplatesRequest = 0

function formatPrice(price) {
  return new Intl.NumberFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    style: 'currency',
    currency: price.currency,
  }).format(price.amount_minor / 100)
}

function grantRightsLabel(rights = {}) {
  const values = [
    rights.customize ? t('Customize') : null,
    rights.publish ? t('Publish') : null,
    rights.download ? t('Download') : null,
  ].filter(Boolean)

  return values.length ? values.join(', ') : t('No additional actions')
}

async function loadUsers(resetPage = false) {
  if (!auth.canManageTemplates) return
  if (resetPage) userPage.value = 1

  const currentRequest = ++usersRequest
  loadingUsers.value = true
  userError.value = ''

  try {
    const response = await adminService.users({
      page: userPage.value,
      per_page: userRows.value,
      q: query.value,
    })

    if (currentRequest !== usersRequest) return

    users.value = response.data
    userTotal.value = response.meta.total
  } catch (failure) {
    if (currentRequest === usersRequest) userError.value = failure.message
  } finally {
    if (currentRequest === usersRequest) loadingUsers.value = false
  }
}

async function updateEmailVerification(user, event) {
  const checkbox = event.currentTarget
  const verifiedByAdmin = checkbox.checked
  emailVerificationUpdates.value = { ...emailVerificationUpdates.value, [user.id]: true }

  try {
    const response = await adminService.updateUserEmailVerification(user.id, {
      email_verified_by_admin: verifiedByAdmin,
    })
    Object.assign(user, response.data)
    toast.add({ severity: 'success', summary: t('Email verification updated'), life: 3500 })
  } catch (failure) {
    checkbox.checked = Boolean(user.email_verified_by_admin)
    toast.add({
      severity: 'error',
      summary: t('Could not update email verification'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    emailVerificationUpdates.value = { ...emailVerificationUpdates.value, [user.id]: false }
  }
}

function syncUsersTableViewport() {
  compactUsersTable.value = window.matchMedia('(max-width: 600px)').matches
}

async function loadProjects(page = projectPage.value) {
  if (!selectedUser.value || !projectsVisible.value) return

  const userId = selectedUser.value.id
  const currentRequest = ++projectsRequest
  projectPage.value = page
  loadingProjects.value = true
  projectError.value = ''

  try {
    const response = await adminService.userProjects(userId, {
      page,
      per_page: projectRows.value,
    })

    if (currentRequest !== projectsRequest || selectedUser.value?.id !== userId) return

    projectsReceivedAt = performance.now()
    publicationClock.value = projectsReceivedAt
    projects.value = response.data
    projectTotal.value = response.meta.total
    stopPublicationClock()
    if (projectsVisible.value) publicationTimer = setInterval(tickPublications, 1000)
  } catch (failure) {
    if (currentRequest === projectsRequest) projectError.value = failure.message
  } finally {
    if (currentRequest === projectsRequest) loadingProjects.value = false
  }
}

function showProjects(user) {
  stopPublicationClock()
  expiryRefreshAttempts.value.clear()
  selectedUser.value = user
  projects.value = []
  projectTotal.value = 0
  projectPage.value = 1
  projectError.value = ''
  projectsVisible.value = true
  loadProjects(1)
}

async function loadUserTemplateGrants() {
  if (!grantUser.value) return
  const currentRequest = ++grantsRequest
  grantsLoading.value = true
  grantsError.value = ''

  try {
    const response = await adminService.userTemplateGrants(grantUser.value.id, {
      page: 1,
      per_page: 50,
    })
    if (currentRequest === grantsRequest) grants.value = response.data
  } catch (failure) {
    if (currentRequest === grantsRequest) grantsError.value = failure.message
  } finally {
    if (currentRequest === grantsRequest) grantsLoading.value = false
  }
}

async function loadGrantTemplates(query = '') {
  const currentRequest = ++grantTemplatesRequest
  grantTemplatesLoading.value = true
  grantTemplateError.value = ''

  try {
    const response = await adminService.list('templates', {
      q: query,
      grantable: 1,
      page: 1,
      per_page: 50,
    })
    if (currentRequest === grantTemplatesRequest) grantTemplates.value = response.data
  } catch (failure) {
    if (currentRequest === grantTemplatesRequest) grantTemplateError.value = failure.message
  } finally {
    if (currentRequest === grantTemplatesRequest) grantTemplatesLoading.value = false
  }
}

function showTemplateGrants(user) {
  grantUser.value = user
  grantTemplateId.value = null
  grantPriceId.value = null
  grantTemplates.value = []
  grants.value = []
  grantsVisible.value = true
  loadUserTemplateGrants()
  loadGrantTemplates()
}

function selectGrantTemplate() {
  grantPriceId.value = null
}

function filterGrantTemplates(event) {
  loadGrantTemplates(event.value)
}

async function submitTemplateGrant() {
  if (!canSubmitGrant.value || grantSaving.value) return
  grantSaving.value = true

  try {
    const body = {
      template_id: grantTemplateId.value,
      idempotency_key: crypto.randomUUID(),
    }
    if (selectedGrantTemplate.value.is_premium) body.template_price_id = grantPriceId.value
    const response = await adminService.grantUserTemplate(grantUser.value.id, body)
    toast.add({
      severity: response.created ? 'success' : 'info',
      summary: t(
        response.created ? 'Template access granted' : 'An active template grant already exists',
      ),
      life: 4500,
    })
    await loadUserTemplateGrants()
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('Could not grant template access'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    grantSaving.value = false
  }
}

function confirmRevokeGrant(grant) {
  if (!grantUser.value || grant.status !== 'active') return
  confirm.require({
    header: t('Revoke template access'),
    message: `${t('Revoke template access for')} ${grant.template?.name || t('Template')}?`,
    icon: 'pi pi-exclamation-triangle',
    rejectLabel: t('Cancel'),
    acceptLabel: t('Revoke access'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: () => revokeGrant(grant),
  })
}

async function revokeGrant(grant) {
  grantRevokingId.value = grant.id
  try {
    await adminService.revokeUserTemplateGrant(grantUser.value.id, grant.id)
    toast.add({ severity: 'success', summary: t('Template access revoked'), life: 3500 })
    await loadUserTemplateGrants()
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('Could not revoke template access'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    grantRevokingId.value = null
  }
}

function formatGrantDate(date) {
  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(date))
}

async function copyUserId(id) {
  try {
    await navigator.clipboard.writeText(String(id))
    toast.add({
      severity: 'success',
      summary: t('User ID copied'),
      detail: `#${id}`,
      life: 2500,
    })
  } catch {
    toast.add({
      severity: 'error',
      summary: t('Could not copy user ID'),
      life: 3500,
    })
  }
}

function paginateUsers(event) {
  userPage.value = event.page + 1
  userRows.value = event.rows
  loadUsers()
}

function clearUserFilters() {
  query.value = ''
  loadUsers(true)
}

function paginateProjects(event) {
  projectRows.value = event.rows
  loadProjects(event.page + 1)
}

function formatBytes(bytes) {
  if (!bytes) return '0 B'

  const units = ['B', 'KB', 'MB', 'GB']
  const unitIndex = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1)
  const amount = bytes / 1024 ** unitIndex
  const formatted = new Intl.NumberFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    maximumFractionDigits: 1,
  }).format(amount)

  return `${formatted} ${units[unitIndex]}`
}

function confirmDelete(project) {
  const owner = selectedUser.value
  if (!owner) return

  confirm.require({
    header: t('Confirm deletion'),
    message: `${t('Delete project')} “${project.name}” (${owner.email})? ${t('Project deletion details')}`,
    icon: 'pi pi-exclamation-triangle',
    rejectLabel: t('Cancel'),
    acceptLabel: t('Delete project'),
    acceptProps: { severity: 'danger' },
    rejectProps: { severity: 'secondary', outlined: true },
    accept: () => deleteProject(owner, project),
  })
}

async function deleteProject(owner, project) {
  deletingProjectId.value = project.id

  try {
    await adminService.deleteUserProject(owner.id, project.id)
    toast.add({ severity: 'success', summary: t('Project deleted'), life: 3500 })

    const nextPage =
      projects.value.length === 1 && projectPage.value > 1
        ? projectPage.value - 1
        : projectPage.value

    await Promise.all([loadUsers(), loadProjects(nextPage)])
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('The request could not be completed.'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    deletingProjectId.value = null
  }
}

onMounted(() => {
  syncUsersTableViewport()
  window.addEventListener('resize', syncUsersTableViewport, { passive: true })
  loadUsers()
})
onUnmounted(() => {
  stopPublicationClock()
  window.removeEventListener('resize', syncUsersTableViewport)
  usersRequest++
  projectsRequest++
  grantsRequest++
  grantTemplatesRequest++
})
</script>

<template>
  <section class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Administration') }}</span>
        <h1>{{ t('Users') }}</h1>
        <p>{{ t('Review users, their linked projects and project storage.') }}</p>
      </div>
    </div>

    <Message v-if="userError" severity="error" :closable="false">
      <div class="error-retry">
        <span>{{ t(userError) }}</span>
        <Button :label="t('Try again')" size="small" severity="danger" text @click="loadUsers()" />
      </div>
    </Message>

    <div class="admin-surface">
      <form class="table-toolbar" @submit.prevent="loadUsers(true)">
        <span class="search-input">
          <i class="pi pi-search" aria-hidden="true"></i>
          <InputText
            v-model="query"
            :placeholder="t('Search users by name or email')"
            :aria-label="t('Search')"
            maxlength="100"
          />
        </span>
        <Button
          type="submit"
          icon="pi pi-search"
          :label="t('Search')"
          :loading="loadingUsers"
          severity="secondary"
          outlined
        />
        <Button
          type="button"
          icon="pi pi-filter-slash"
          :label="t('Clear filters')"
          :disabled="loadingUsers"
          severity="secondary"
          text
          @click="clearUserFilters"
        />
      </form>

      <DataTable
        :value="users"
        data-key="id"
        lazy
        paginator
        :rows="userRows"
        :first="(userPage - 1) * userRows"
        :total-records="userTotal"
        :rows-per-page-options="[10, 20, 50]"
        :loading="loadingUsers"
        :row-hover="true"
        scrollable
        :table-style="{ minWidth: '760px' }"
        @page="paginateUsers"
      >
        <template #empty>
          <div class="table-empty">
            <span class="empty-icon"><i class="pi pi-users" aria-hidden="true"></i></span>
            <h3>{{ t('No users found') }}</h3>
            <p>{{ t('Try another search or clear the filters.') }}</p>
          </div>
        </template>

        <Column field="id" :header="t('ID')" :style="{ width: '124px', minWidth: '112px' }">
          <template #body="{ data }">
            <div class="admin-user-id-cell">
              <span class="admin-user-id-value" data-testid="admin-user-id">#{{ data.id }}</span>
              <Button
                type="button"
                icon="pi pi-copy"
                text
                rounded
                size="small"
                severity="secondary"
                :aria-label="t('Copy user ID {id}', { id: data.id })"
                :title="t('Copy user ID {id}', { id: data.id })"
                @click="copyUserId(data.id)"
              />
            </div>
          </template>
        </Column>
        <Column :header="t('User')" :style="{ minWidth: '280px' }">
          <template #body="{ data }">
            <div class="table-name">
              <span class="item-monogram">{{ data.name.slice(0, 1).toUpperCase() }}</span>
              <span
                ><strong>{{ data.name }}</strong>
                <small>{{ data.email }}</small>
                <small
                  class="email-verification-state"
                  :class="data.email_verified ? 'is-verified' : 'is-pending'"
                  role="status"
                >
                  <i
                    :class="data.email_verified ? 'pi pi-check-circle' : 'pi pi-exclamation-circle'"
                    aria-hidden="true"
                  ></i>
                  {{ data.email_verified ? t('Email verified') : t('Email not verified') }}
                </small>
                <label class="admin-email-verification">
                  <input
                    type="checkbox"
                    :checked="data.email_verified_by_admin"
                    :disabled="emailVerificationUpdates[data.id] || !auth.canManageTemplates"
                    :aria-label="`${t('Email verified by admin')}: ${data.email}`"
                    @change="updateEmailVerification(data, $event)"
                  />
                  <span>{{ t('Email verified by admin') }}</span>
                </label>
              </span>
            </div>
          </template>
        </Column>
        <Column :header="t('Roles')">
          <template #body="{ data }">
            <div class="user-role-list">
              <Tag v-for="role in data.roles" :key="role" :value="t(role)" severity="secondary" />
              <span v-if="!data.roles.length" class="muted">—</span>
            </div>
          </template>
        </Column>
        <Column field="projects_count" :header="t('Projects')">
          <template #body="{ data }">{{ data.projects_count }}</template>
        </Column>
        <Column :header="t('Actions')" align-frozen="right" :frozen="!compactUsersTable">
          <template #body="{ data }">
            <div class="user-actions">
              <Button
                v-if="!data.is_anonymous_guest"
                icon="pi pi-gift"
                :label="t('Grant template')"
                size="small"
                severity="primary"
                outlined
                :disabled="!auth.canManageTemplates"
                @click="showTemplateGrants(data)"
              />
              <Button
                icon="pi pi-folder-open"
                :label="t('View projects')"
                size="small"
                severity="secondary"
                outlined
                :disabled="!auth.canManageTemplates"
                @click="showProjects(data)"
              />
            </div>
          </template>
        </Column>
      </DataTable>
    </div>

    <Dialog
      v-model:visible="projectsVisible"
      modal
      :header="t('Linked projects')"
      class="admin-editor-dialog"
      :style="{ width: '1050px' }"
      :breakpoints="{ '900px': '96vw' }"
      :dismissable-mask="!deletingProjectId"
      :closable="!deletingProjectId"
    >
      <div v-if="selectedUser" class="linked-projects-heading">
        <div>
          <strong>{{ selectedUser.name }}</strong>
          <span>{{ selectedUser.email }}</span>
        </div>
        <Tag :value="`${projectTotal} ${t('projects')}`" severity="secondary" />
      </div>

      <Message severity="warn" :closable="false">
        {{ t('Project deletion details') }}
        {{ t('The shared template and user account will remain.') }}
      </Message>

      <Message v-if="projectError" severity="error" :closable="false">
        <div class="error-retry">
          <span>{{ t(projectError) }}</span>
          <Button
            :label="t('Try again')"
            size="small"
            severity="danger"
            text
            :disabled="loadingProjects"
            @click="loadProjects()"
          />
        </div>
      </Message>

      <Message v-if="expiryRefreshExhausted" severity="warn" :closable="false">
        <div class="error-retry">
          <span>{{
            t('Automatic status checks are exhausted. Confirm the publication status manually.')
          }}</span>
          <Button
            :label="t('Check publication status')"
            size="small"
            outlined
            :loading="loadingProjects"
            :disabled="loadingProjects"
            @click="loadProjects()"
          />
        </div>
      </Message>

      <DataTable
        :value="projects"
        class="admin-projects-table"
        data-key="id"
        lazy
        paginator
        :rows="projectRows"
        :first="(projectPage - 1) * projectRows"
        :total-records="projectTotal"
        :rows-per-page-options="[10, 20, 50]"
        :loading="loadingProjects"
        :row-hover="true"
        scrollable
        :table-style="{ minWidth: '820px' }"
        @page="paginateProjects"
      >
        <template #empty>
          <div class="table-empty">
            <span class="empty-icon"><i class="pi pi-folder-open" aria-hidden="true"></i></span>
            <h3>{{ t('No linked projects') }}</h3>
            <p>{{ t('This user has no project instances to remove.') }}</p>
          </div>
        </template>

        <Column field="name" :header="t('Project')">
          <template #body="{ data }"
            ><strong>{{ data.name }}</strong></template
          >
        </Column>
        <Column :header="t('Linked template')">
          <template #body="{ data }">
            <div class="linked-template-cell">
              <strong>{{ data.template_name || t('Template unavailable') }}</strong>
              <small
                >{{ t('Version') }} {{ data.version_number }} · {{ t('Revision') }}
                {{ data.last_revision }}</small
              >
            </div>
          </template>
        </Column>
        <Column :header="t('Project files')">
          <template #body="{ data }">{{ formatBytes(data.uploaded_assets_bytes) }}</template>
        </Column>
        <Column :header="t('Status')">
          <template #body="{ data }">
            <div class="admin-publication-details">
              <Tag v-if="data.is_admin_test" :value="t('Test project')" severity="info" />
              <Tag
                :value="t('adminPublication.' + publicationStatus(data.publication))"
                :severity="
                  { live: 'success', expired: 'warn', blocked: 'danger' }[
                    publicationStatus(data.publication)
                  ] || 'secondary'
                "
              />
              <template v-if="data.publication">
                <span class="publication-quota">
                  {{
                    t(data.publication.quota_exempt ? 'Exempt from plan quota' : 'Uses plan quota')
                  }}
                  <small
                    v-if="!data.publication.quota_exempt && !data.publication.consumes_plan_quota"
                  >
                    — {{ t('Not occupying a slot currently') }}
                  </small>
                </span>
                <a
                  :href="data.publication.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="publication-url"
                  >{{ data.publication.url }}</a
                >
                <div class="user-actions">
                  <Button
                    as="a"
                    :href="data.publication.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    :label="t('Open')"
                    icon="pi pi-external-link"
                    size="small"
                    outlined
                  />
                  <Button
                    :label="t('Copy')"
                    icon="pi pi-copy"
                    size="small"
                    outlined
                    @click="copyPublication(data.publication.url)"
                  />
                </div>
                <strong v-if="data.publication.permanent">{{ t('Permanent publication') }}</strong>
                <span v-if="data.publication.effective_expires_at">
                  <span v-if="publicationStatus(data.publication) === 'live'"
                    >{{ t('Time remaining') }}: {{ remainingTime(data.publication) }}<br
                  /></span>
                  {{ t('Expires') }}: {{ publicationDate(data.publication) }} ({{
                    data.publication.timezone
                  }})
                </span>
              </template>
            </div>
          </template>
        </Column>
        <Column :header="t('Actions')" align-frozen="right" :frozen="!compactUsersTable">
          <template #body="{ data }">
            <Button
              icon="pi pi-trash"
              :label="t('Delete project')"
              size="small"
              severity="danger"
              text
              :loading="deletingProjectId === data.id"
              :disabled="!!deletingProjectId"
              @click="confirmDelete(data)"
            />
          </template>
        </Column>
      </DataTable>
    </Dialog>

    <Dialog
      v-model:visible="grantsVisible"
      modal
      :header="t('Template access grants')"
      class="admin-editor-dialog template-grants-dialog"
      :style="{ width: '920px' }"
      :breakpoints="{ '900px': '96vw' }"
      :dismissable-mask="!grantSaving && !grantRevokingId"
      :closable="!grantSaving && !grantRevokingId"
    >
      <div v-if="grantUser" class="linked-projects-heading grant-user-heading">
        <div>
          <strong>{{ t('Grant for') }} {{ grantUser.name }}</strong>
          <span>{{ grantUser.email }}</span>
        </div>
      </div>

      <form class="template-grant-form" @submit.prevent="submitTemplateGrant">
        <Message severity="secondary" :closable="false">
          {{ t('Only published templates with an available version can be granted.') }}
        </Message>
        <label class="grant-field">
          <span>{{ t('Template') }}</span>
          <Select
            v-model="grantTemplateId"
            :options="grantTemplates"
            option-label="name"
            option-value="id"
            :placeholder="t('Select a template')"
            :loading="grantTemplatesLoading"
            :disabled="grantSaving"
            filter
            class="grant-select"
            @filter="filterGrantTemplates"
            @update:model-value="selectGrantTemplate"
          >
            <template #option="{ option }">
              <span>{{ option.name }}</span>
              <small class="grant-template-tier">{{
                t(option.is_premium ? 'Premium' : 'Free')
              }}</small>
            </template>
          </Select>
        </label>

        <label v-if="selectedGrantTemplate?.is_premium" class="grant-field">
          <span>{{ t('Active offer') }}</span>
          <Select
            v-model="grantPriceId"
            :options="grantPriceOptions"
            option-label="label"
            option-value="id"
            :placeholder="t('Choose the offer rights to grant')"
            :disabled="grantSaving || grantPriceOptions.length === 0"
            class="grant-select"
          >
            <template #option="{ option }">
              <div class="grant-offer-option">
                <strong>{{ option.currency }} · {{ formatPrice(option) }}</strong>
                <small>{{ grantRightsLabel(option.rights) }}</small>
              </div>
            </template>
          </Select>
        </label>

        <Message v-else-if="selectedGrantTemplate" severity="info" :closable="false">
          {{
            t(
              'Free template rights are resolved by the current access rules and saved as a snapshot.',
            )
          }}
        </Message>
        <Message
          v-if="selectedGrantTemplate?.is_premium && grantPriceOptions.length"
          severity="info"
          :closable="false"
        >
          {{
            t(
              'The selected offer rights will be saved for 15 days. Later offer changes will not alter this grant.',
            )
          }}
        </Message>
        <Message v-if="grantTemplateError" severity="error" :closable="false">{{
          t(grantTemplateError)
        }}</Message>
        <Button
          type="submit"
          icon="pi pi-gift"
          :label="t('Grant access for 15 days')"
          :loading="grantSaving"
          :disabled="!canSubmitGrant"
        />
      </form>

      <Message v-if="grantsError" severity="error" :closable="false">{{ t(grantsError) }}</Message>
      <div
        v-if="grants.length"
        class="grant-mobile-list"
        role="list"
        :aria-label="t('Template access grants')"
      >
        <article v-for="grant in grants" :key="grant.id" class="grant-mobile-card" role="listitem">
          <div class="grant-mobile-card-heading">
            <strong>{{ grant.template?.name || t('Template unavailable') }}</strong>
            <Tag
              :value="t('templateGrant.status.' + grant.status)"
              :severity="grant.status === 'active' ? 'success' : 'secondary'"
            />
          </div>
          <small v-if="grant.source_offer">
            {{ grant.source_offer.currency }} · {{ formatPrice(grant.source_offer) }}
          </small>
          <small v-else>{{ t('Free access rights') }}</small>
          <p>{{ grantRightsLabel(grant.rights) }}</p>
          <small>{{ t('Expires') }} {{ formatGrantDate(grant.expires_at) }} UTC</small>
          <Button
            v-if="grant.status === 'active'"
            icon="pi pi-ban"
            :label="t('Revoke access')"
            severity="danger"
            text
            :loading="grantRevokingId === grant.id"
            :disabled="!!grantRevokingId"
            @click="confirmRevokeGrant(grant)"
          />
        </article>
      </div>
      <div v-else-if="!grantsLoading" class="grant-mobile-empty">
        {{ t('No template grants for this user.') }}
      </div>
      <DataTable
        class="grant-desktop-table"
        :value="grants"
        data-key="id"
        :loading="grantsLoading"
        scrollable
        :table-style="{ minWidth: '760px' }"
      >
        <template #empty>
          <div class="table-empty">
            <p>{{ t('No template grants for this user.') }}</p>
          </div>
        </template>
        <Column :header="t('Template')">
          <template #body="{ data }">
            <div class="grant-template-cell">
              <strong>{{ data.template?.name || t('Template unavailable') }}</strong>
              <small v-if="data.source_offer">
                {{ data.source_offer.currency }} · {{ formatPrice(data.source_offer) }}
              </small>
              <small v-else>{{ t('Free access rights') }}</small>
            </div>
          </template>
        </Column>
        <Column :header="t('Granted rights')">
          <template #body="{ data }">{{ grantRightsLabel(data.rights) }}</template>
        </Column>
        <Column :header="t('Status')">
          <template #body="{ data }">
            <div class="grant-status-cell">
              <Tag
                :value="t('templateGrant.status.' + data.status)"
                :severity="data.status === 'active' ? 'success' : 'secondary'"
              />
              <small>{{ t('Expires') }} {{ formatGrantDate(data.expires_at) }} UTC</small>
            </div>
          </template>
        </Column>
        <Column :header="t('Actions')">
          <template #body="{ data }">
            <Button
              v-if="data.status === 'active'"
              icon="pi pi-ban"
              :label="t('Revoke access')"
              severity="danger"
              text
              :loading="grantRevokingId === data.id"
              :disabled="!!grantRevokingId"
              @click="confirmRevokeGrant(data)"
            />
          </template>
        </Column>
      </DataTable>
    </Dialog>
  </section>
</template>

<style scoped>
.admin-publication-details {
  display: grid;
  gap: 0.6rem;
  min-width: 240px;
  max-width: 380px;
  white-space: normal;
}

.admin-publication-details > .p-tag {
  justify-self: start;
}

.publication-url {
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .admin-projects-table :deep(table) {
    min-width: 0 !important;
  }
  .admin-projects-table :deep(thead) {
    display: none;
  }
  .admin-projects-table :deep(tr) {
    display: grid;
    padding: 0.75rem 0;
    border-bottom: 1px solid var(--p-content-border-color);
  }
  .admin-projects-table :deep(td) {
    display: block;
    border: 0;
    padding: 0.5rem;
  }
  .admin-publication-details {
    min-width: 0;
    max-width: 100%;
  }
}

.admin-email-verification {
  display: flex;
  align-items: flex-start;
  gap: 0.5rem;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  color: var(--p-text-color, #27213b);
  cursor: pointer;
}

.table-name > span:last-child {
  min-width: 0;
}

.admin-email-verification input {
  flex: 0 0 20px;
  width: 20px;
  height: 20px;
  accent-color: var(--primary-color, #7c3aed);
}

.admin-email-verification > span {
  flex: 1 1 120px;
  min-width: 0;
  overflow-wrap: anywhere;
  white-space: normal;
}

.admin-email-verification input:disabled {
  cursor: not-allowed;
}

.email-verification-state {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  width: fit-content;
  max-width: 100%;
  margin-top: 0.3rem;
  padding: 0.2rem 0.5rem;
  border: 1px solid transparent;
  border-radius: 999px;
  font-size: 11px !important;
  font-weight: 600;
  line-height: 1.3;
  overflow-wrap: anywhere;
  white-space: normal;
}

.email-verification-state.is-verified {
  border-color: color-mix(in srgb, var(--p-green-500, #22c55e) 35%, transparent);
  background: color-mix(
    in srgb,
    var(--p-green-500, #22c55e) 12%,
    var(--p-content-background, #fff)
  );
  color: var(--p-green-700, #15803d);
}

.email-verification-state.is-pending {
  border-color: color-mix(in srgb, var(--p-orange-500, #f97316) 35%, transparent);
  background: color-mix(
    in srgb,
    var(--p-orange-500, #f97316) 12%,
    var(--p-content-background, #fff)
  );
  color: var(--p-orange-700, #c2410c);
}

:global([data-theme='dark']) .email-verification-state.is-verified {
  color: var(--p-green-300, #86efac);
}

:global([data-theme='dark']) .email-verification-state.is-pending {
  color: var(--p-orange-300, #fdba74);
}

.user-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.admin-user-id-cell {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
}

.admin-user-id-value {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.875rem;
  font-weight: 600;
}

.template-grant-form {
  display: grid;
  gap: 1rem;
  padding: 0.25rem 0 1.25rem;
}

.grant-field {
  display: grid;
  gap: 0.4rem;
  color: var(--p-text-color, #27213b);
  font-weight: 600;
}

.grant-select {
  width: 100%;
  min-height: 44px;
}

.grant-template-tier {
  float: right;
  margin-left: 0.75rem;
  color: var(--p-text-muted-color, #625b70);
}

.grant-offer-option,
.grant-template-cell,
.grant-status-cell {
  display: grid;
  gap: 0.2rem;
}

.grant-offer-option small,
.grant-template-cell small,
.grant-status-cell small {
  color: var(--p-text-muted-color, #625b70);
  font-weight: 400;
}

.grant-user-heading {
  margin: 0 0 1rem;
}

.grant-mobile-list,
.grant-mobile-empty {
  display: none;
}

.grant-mobile-card {
  display: grid;
  gap: 0.45rem;
  padding: 0.85rem;
  border: 1px solid var(--p-content-border-color);
  border-radius: 0.75rem;
  background: var(--p-content-background);
  color: var(--p-text-color);
}

.grant-mobile-card > small {
  color: var(--p-text-muted-color);
}

.grant-mobile-card p {
  margin: 0;
}

.grant-mobile-card-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.5rem;
}

.grant-mobile-card-heading strong {
  min-width: 0;
  overflow-wrap: anywhere;
}

@media (max-width: 600px) {
  .grant-desktop-table {
    display: none;
  }

  .grant-mobile-list {
    display: grid;
    gap: 0.6rem;
  }

  .grant-mobile-empty {
    display: block;
    padding: 1rem 0;
    color: var(--p-text-muted-color);
    text-align: center;
  }

  .table-name > .item-monogram {
    display: none;
  }

  .admin-email-verification > span {
    flex-basis: 100px;
    max-width: 140px;
  }
}
</style>
