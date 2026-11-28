<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '@/core/i18n.js'
import { workspaceService } from '@/shared/services/workspace.js'
import { formatPrice } from '@/shared/services/catalog.js'
const props = defineProps({ kind: String })
const { t, locale } = useLocale(),
  router = useRouter(),
  toast = useToast()
const purchases = computed(() => props.kind === 'purchases')
const items = ref([]),
  total = ref(0),
  page = ref(0),
  loading = ref(false),
  busy = ref(false),
  error = ref('')
const date = (value) =>
  new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
async function load() {
  loading.value = true
  error.value = ''
  try {
    const result = await workspaceService.activity(props.kind, page.value + 1)
    items.value = result.data
    total.value = result.meta.total
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
async function download(item) {
  busy.value = true
  try {
    await workspaceService.download(
      item.project_id ? 'projects' : 'templates',
      item.project_id || item.template_id,
    )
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
async function edit(item) {
  busy.value = true
  try {
    const project = (await workspaceService.create({ id: item.template_id, name: item.name })).data
    await router.push('/editor/projects/' + project.id)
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
onMounted(load)
</script>
<template>
  <section class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Your workspace') }}</span>
        <h1>{{ t(purchases ? 'Purchases' : 'Downloads') }}</h1>
        <p>
          {{
            t(
              purchases
                ? 'Verified purchases and the rights included in each one.'
                : 'Your download requests, protected by your current access rights.',
            )
          }}
        </p>
      </div>
    </div>
    <Message v-if="purchases" severity="info" :closable="false">{{
      t('Checkout is not configured. No payment or access grant will be simulated.')
    }}</Message><Message v-if="error" severity="error" :closable="false"
      >{{ t(error) }} <Button text :label="t('Try again')" @click="load"
    /></Message>
    <div class="admin-surface">
      <DataTable
        :value="items"
        data-key="id"
        :loading="loading"
        lazy
        paginator
        :rows="20"
        :first="page * 20"
        :total-records="total"
        scrollable
        :table-style="{ minWidth: '650px' }"
        @page="
          (event) => {
            page = event.page
            load()
          }
        "
        ><template #empty
          ><div class="table-empty">
            <span class="empty-icon"
              ><i :class="purchases ? 'pi pi-shopping-bag' : 'pi pi-download'"></i
            ></span>
            <h3>{{ t(purchases ? 'No verified purchases yet' : 'No downloads yet') }}</h3>
            <p>
              {{
                t(
                  purchases
                    ? 'Confirmed purchases will appear here.'
                    : 'Authorized downloads will appear here.',
                )
              }}
            </p>
            <RouterLink to="/dashboard/explore" class="p-button p-component">{{
              t('Explore')
            }}</RouterLink>
          </div></template
        ><Column field="name" :header="t('Name')"
          ><template #body="{ data }"
            ><strong>{{ data.name || t('Template unavailable') }}</strong></template
          ></Column
        ><Column v-if="purchases" :header="t('Price')"
          ><template #body="{ data }">{{
            t(formatPrice(data, locale === 'es' ? 'es-PE' : 'en-US'))
          }}</template></Column
        ><Column v-if="purchases" :header="t('Status')"
          ><template #body="{ data }"
            ><Tag
              :value="t(data.status)"
              :severity="data.status === 'confirmed' ? 'success' : 'warn'" /></template></Column
        ><Column :header="t('Date')"
          ><template #body="{ data }">{{
            date(purchases ? data.confirmed_at : data.created_at)
          }}</template></Column
        ><Column :header="t('Actions')"
          ><template #body="{ data }"
            ><div class="row-actions">
              <Button
                v-if="purchases && data.access?.customize"
                icon="pi pi-pencil"
                text
                :aria-label="t('Customize')"
                :disabled="busy"
                @click="edit(data)"
              /><Button
                v-if="(purchases ? data.access : data.rights)?.download"
                icon="pi pi-download"
                text
                :aria-label="t('Download')"
                :disabled="busy"
                @click="download(data)"
              /></div></template></Column
      ></DataTable>
    </div>
  </section>
</template>
