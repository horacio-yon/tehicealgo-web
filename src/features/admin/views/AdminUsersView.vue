<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Dialog from 'primevue/dialog'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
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
const query = ref('')
const loadingUsers = ref(false)
const userError = ref('')
const projectsVisible = ref(false)
const selectedUser = ref(null)
const projects = ref([])
const projectTotal = ref(0)
const projectPage = ref(1)
const projectRows = ref(10)
const loadingProjects = ref(false)
const projectError = ref('')
const deletingProjectId = ref(null)
let usersRequest = 0
let projectsRequest = 0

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

async function loadProjects(page = projectPage.value) {
  if (!selectedUser.value) return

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

    projects.value = response.data
    projectTotal.value = response.meta.total
  } catch (failure) {
    if (currentRequest === projectsRequest) projectError.value = failure.message
  } finally {
    if (currentRequest === projectsRequest) loadingProjects.value = false
  }
}

function showProjects(user) {
  selectedUser.value = user
  projects.value = []
  projectTotal.value = 0
  projectPage.value = 1
  projectError.value = ''
  projectsVisible.value = true
  loadProjects(1)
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

onMounted(() => loadUsers())
onUnmounted(() => {
  usersRequest++
  projectsRequest++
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

        <Column :header="t('User')">
          <template #body="{ data }">
            <div class="table-name">
              <span class="item-monogram">{{ data.name.slice(0, 1).toUpperCase() }}</span>
              <span
                ><strong>{{ data.name }}</strong
                ><small>{{ data.email }}</small></span
              >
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
        <Column :header="t('Actions')" align-frozen="right" frozen>
          <template #body="{ data }">
            <Button
              icon="pi pi-folder-open"
              :label="t('View projects')"
              size="small"
              severity="secondary"
              outlined
              :disabled="!auth.canManageTemplates"
              @click="showProjects(data)"
            />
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
            @click="loadProjects()"
          />
        </div>
      </Message>

      <DataTable
        :value="projects"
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
            <div class="user-role-list">
              <Tag v-if="data.is_admin_test" :value="t('Test project')" severity="info" />
              <Tag
                :value="data.publication?.active ? t('Published') : t('Not published')"
                :severity="data.publication?.active ? 'success' : 'secondary'"
              />
            </div>
          </template>
        </Column>
        <Column :header="t('Actions')" align-frozen="right" frozen>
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
  </section>
</template>
