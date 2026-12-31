<script setup>
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { computed, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Skeleton from 'primevue/skeleton'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import AdminPaymentProviderSettings from '../components/AdminPaymentProviderSettings.vue'
import { adminService } from '@/features/admin/services/admin.js'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
const { t, locale } = useLocale(),
  auth = useAuthStore()
const loading = ref(true),
  error = ref(''),
  data = ref(null)
const metrics = computed(() => [
  {
    key: 'templates',
    label: 'Total templates',
    icon: 'pi-objects-column',
    note: 'Across your collection',
  },
  {
    key: 'published',
    label: 'Published templates',
    icon: 'pi-globe',
    note: 'Visible in the public catalog',
  },
  {
    key: 'drafts',
    label: 'Draft templates',
    icon: 'pi-file-edit',
    note: 'Ready for your next review',
  },
  {
    key: 'premium',
    label: 'Premium templates',
    icon: 'pi-star',
    note: 'Templates with premium offers',
  },
])
async function load() {
  loading.value = true
  error.value = ''
  try {
    data.value = (await adminService.overview()).data
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}
onMounted(load)
</script>
<template>
  <section class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Your workspace at a glance') }}</span>
        <h1>{{ t('Welcome back') }}, {{ auth.user?.name?.split(' ')[0] }}.</h1>
        <p>{{ t('An overview of your collection and what comes next.') }}</p>
      </div>
      <RouterLink to="/admin/templates" class="p-button p-component"
        ><i class="pi pi-plus"></i><span>{{ t('Manage templates') }}</span></RouterLink
      >
    </div>
    <Message v-if="error" severity="error" :closable="false"
      >{{ t(error) }} <Button :label="t('Try again')" text @click="load"
    /></Message>
    <div class="metric-grid">
      <article v-for="metric in metrics" :key="metric.key" class="metric-card">
        <div class="metric-top">
          <span>{{ t(metric.label) }}</span><span class="metric-icon"
            ><i :class="['pi', metric.icon]"></i
          ></span>
        </div>
        <Skeleton v-if="loading" width="5rem" height="2.5rem" /><strong v-else>{{
          data?.metrics[metric.key] ?? '—'
        }}</strong
        ><small>{{ t(metric.note) }}</small>
      </article>
    </div>
    <AdminPaymentProviderSettings compact />
    <div class="overview-grid">
      <div class="admin-surface">
        <div class="surface-heading">
          <div>
            <h2>{{ t('Recently added') }}</h2>
            <p>{{ t('The latest additions to your collection.') }}</p>
          </div>
          <RouterLink to="/admin/templates" class="text-link"
            >{{ t('View all') }} <i class="pi pi-arrow-right"></i
          ></RouterLink>
        </div>
        <DataTable :value="data?.recent || []" :loading="loading" data-key="id"
          ><template #empty
            ><div class="table-empty">
              <i class="pi pi-inbox"></i>
              <p>{{ t('No templates found.') }}</p>
            </div></template
          ><Column field="name" :header="t('Name')"
            ><template #body="{ data: item }"
              ><div class="table-name">
                <span class="item-monogram">{{ item.name[0] }}</span><span
                  ><strong>{{ item.name }}</strong
                  ><small>{{
                    taxonomyName(item.category, locale) || t('Uncategorized')
                  }}</small></span
                >
              </div></template
            ></Column
          ><Column field="status" :header="t('Status')"
            ><template #body="{ data: item }"
              ><Tag
                :value="t(item.status)"
                :severity="item.status === 'published' ? 'success' : 'secondary'"
                rounded /></template></Column
        ></DataTable>
      </div>
      <div class="admin-surface collection-summary">
        <div class="surface-heading">
          <div>
            <h2>{{ t('Collection structure') }}</h2>
            <p>{{ t('Keep your content easy to discover.') }}</p>
          </div>
        </div>
        <RouterLink to="/admin/categories"
          ><span class="summary-icon"><i class="pi pi-folder"></i></span
          ><span
            >{{ t('Categories') }}<small>{{ t('Organize templates by purpose') }}</small></span
          ><strong>{{ loading ? '—' : data?.metrics.categories }}</strong
          ><i class="pi pi-angle-right"></i></RouterLink
        ><RouterLink to="/admin/tags"
          ><span class="summary-icon"><i class="pi pi-tags"></i></span
          ><span
            >{{ t('Tags') }}<small>{{ t('Add context and improve discovery') }}</small></span
          ><strong>{{ loading ? '—' : data?.metrics.tags }}</strong
          ><i class="pi pi-angle-right"></i
        ></RouterLink>
        <div class="collection-note">
          <i class="pi pi-info-circle"></i>
          <p>
            {{
              t(
                'These figures reflect current database records. Sales and payment metrics will be available when checkout is enabled.',
              )
            }}
          </p>
        </div>
      </div>
    </div>
  </section>
</template>
