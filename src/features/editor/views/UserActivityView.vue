<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import DataTable from 'primevue/datatable'
import Column from 'primevue/column'
import Button from 'primevue/button'
import Tag from 'primevue/tag'
import Message from 'primevue/message'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '@/core/i18n.js'
import { workspaceService } from '@/shared/services/workspace.js'
import { formatPrice } from '@/shared/services/catalog.js'
import { useAuthStore } from '@/shared/stores/auth.js'
const props = defineProps({ kind: String })
const { t, locale } = useLocale(),
  router = useRouter(),
  route = useRoute(),
  toast = useToast(),
  auth = useAuthStore()
const purchases = computed(() => props.kind === 'purchases')
const templateId = computed(() => {
  const value = route.query.template_id
  return typeof value === 'string' && /^[1-9]\d*$/.test(value) ? value : null
})
const items = ref([]),
  paymentAttempts = ref([]),
  total = ref(0),
  page = ref(0),
  loading = ref(false),
  paymentAttemptsLoading = ref(false),
  busy = ref(false),
  error = ref(''),
  paymentAttemptsError = ref('')
let loadGeneration = 0
const date = (value) =>
  new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
const paymentAttemptName = (attempt) => {
  if (attempt.product === 'template') return attempt.name || t('Template unavailable')
  const key = 'plan.' + String(attempt.plan_key || '').toLowerCase()
  const translated = t(key)
  return translated === key ? attempt.plan_key || t('Plan') : translated
}
const paymentAttemptStatus = (attempt) =>
  t(
    attempt.application_status === 'review_required'
      ? 'paymentAttempts.status.applicationReview'
      : attempt.status === 'review'
        ? 'paymentAttempts.status.review'
        : 'paymentAttempts.status.pending',
  )
const paymentAttemptDescription = (attempt) =>
  t(
    attempt.application_status === 'review_required'
      ? 'payment.applicationReviewConfirmed'
      : attempt.status === 'review'
        ? "We couldn't confirm the result. Please don't pay again while we review it."
        : 'paymentAttempts.pendingDescription',
  )
const paymentAttemptRoute = (attempt) => ({
  path: '/dashboard/payment-return',
  query: { product: attempt.product, attempt: attempt.uuid, inspect: '1' },
})
async function load() {
  const generation = ++loadGeneration
  const userId = auth.user?.id
  loading.value = true
  paymentAttemptsLoading.value = purchases.value
  error.value = ''
  paymentAttemptsError.value = ''
  const [activityResult, attemptsResult] = await Promise.allSettled([
    workspaceService.activity(
      props.kind,
      page.value + 1,
      purchases.value ? templateId.value : null,
    ),
    purchases.value ? workspaceService.paymentAttempts() : Promise.resolve({ data: [] }),
  ])
  if (generation !== loadGeneration || auth.user?.id !== userId) return
  if (activityResult.status === 'fulfilled') {
    items.value = activityResult.value.data
    total.value = activityResult.value.meta.total
  } else {
    error.value = activityResult.reason.message
  }
  if (purchases.value) {
    if (attemptsResult.status === 'fulfilled') {
      paymentAttempts.value = attemptsResult.value.data
    } else {
      paymentAttemptsError.value = attemptsResult.reason.message
    }
  } else {
    paymentAttempts.value = []
  }
  loading.value = false
  paymentAttemptsLoading.value = false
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
watch([templateId, () => auth.user?.id], () => {
  page.value = 0
  load()
})
onBeforeUnmount(() => {
  loadGeneration++
})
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
    <Message v-if="error" severity="error" :closable="false"
      >{{ t(error) }} <Button text :label="t('Try again')" @click="load"
    /></Message>
    <section
      v-if="purchases"
      class="pending-payment-section"
      aria-labelledby="pending-payments-title"
    >
      <div class="pending-payment-heading">
        <div>
          <h2 id="pending-payments-title">{{ t('paymentAttempts.title') }}</h2>
          <p>{{ t('paymentAttempts.description') }}</p>
        </div>
        <Button
          text
          icon="pi pi-refresh"
          :label="t('Refresh')"
          :loading="paymentAttemptsLoading"
          @click="load"
        />
      </div>
      <Message v-if="paymentAttemptsError" severity="error" :closable="false">
        {{ t(paymentAttemptsError) }}
        <Button text :label="t('Try again')" @click="load" />
      </Message>
      <div v-else-if="paymentAttemptsLoading" class="pending-payment-empty" role="status">
        {{ t('paymentAttempts.loading') }}
      </div>
      <div v-else-if="paymentAttempts.length === 0" class="pending-payment-empty">
        {{ t('paymentAttempts.empty') }}
      </div>
      <div v-else class="pending-payment-list">
        <article
          v-for="attempt in paymentAttempts"
          :key="attempt.product + ':' + attempt.uuid"
          class="pending-payment-row"
          :class="'pending-payment-row--' + attempt.status"
        >
          <div class="pending-payment-product">
            <span class="pending-payment-icon" aria-hidden="true">
              <i
                :class="attempt.status === 'review' ? 'pi pi-exclamation-circle' : 'pi pi-clock'"
              ></i>
            </span>
            <div>
              <span class="pending-payment-type">{{
                t(attempt.product === 'template' ? 'Template' : 'Plan')
              }}</span>
              <h3>{{ paymentAttemptName(attempt) }}</h3>
              <time :datetime="attempt.created_at">{{ date(attempt.created_at) }}</time>
            </div>
          </div>
          <strong class="pending-payment-amount">{{
            t(formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US'))
          }}</strong>
          <div class="pending-payment-state">
            <Tag
              :value="paymentAttemptStatus(attempt)"
              :severity="attempt.status === 'review' ? 'warn' : 'info'"
            />
            <p>
              {{ paymentAttemptDescription(attempt) }}
            </p>
          </div>
          <RouterLink
            class="p-button p-component p-button-outlined"
            :to="paymentAttemptRoute(attempt)"
          >
            {{ t('paymentAttempts.viewStatus') }}
          </RouterLink>
        </article>
      </div>
    </section>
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

<style scoped>
.pending-payment-section {
  display: grid;
  gap: 1rem;
  margin-block: 1.5rem;
}

.pending-payment-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
}

.pending-payment-heading h2,
.pending-payment-product h3 {
  margin: 0;
  color: var(--text-color);
}

.pending-payment-heading h2 {
  font-size: 1.25rem;
}

.pending-payment-heading p,
.pending-payment-product time,
.pending-payment-state p {
  margin: 0.35rem 0 0;
  color: var(--text-color-secondary);
}

.pending-payment-list {
  display: grid;
  gap: 0.75rem;
}

.pending-payment-row {
  display: grid;
  grid-template-columns: minmax(12rem, 1.4fr) auto minmax(15rem, 1.5fr) auto;
  align-items: center;
  gap: 1.25rem;
  padding: 1rem 1.125rem;
  border: 1px solid var(--surface-border);
  border-radius: 1rem;
  background: var(--surface-card);
  box-shadow: 0 0.35rem 1.25rem color-mix(in srgb, var(--primary-color) 7%, transparent);
}

.pending-payment-product {
  display: flex;
  align-items: center;
  min-width: 0;
  gap: 0.875rem;
}

.pending-payment-icon {
  display: grid;
  flex: 0 0 2.625rem;
  width: 2.625rem;
  height: 2.625rem;
  place-items: center;
  border-radius: 50%;
  color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 12%, var(--surface-card));
}

.pending-payment-type {
  color: var(--text-color-secondary);
  font-size: 0.75rem;
}

.pending-payment-product h3 {
  overflow-wrap: anywhere;
  font-size: 1rem;
}

.pending-payment-product time {
  display: block;
  font-size: 0.8125rem;
}

.pending-payment-amount {
  white-space: nowrap;
  color: var(--text-color);
}

.pending-payment-state p {
  max-width: 31rem;
  font-size: 0.875rem;
  line-height: 1.45;
}

.pending-payment-empty {
  padding: 1rem 1.125rem;
  border: 1px solid var(--surface-border);
  border-radius: 0.875rem;
  color: var(--text-color-secondary);
  background: color-mix(in srgb, var(--primary-color) 4%, var(--surface-card));
}

.pending-payment-row > .p-button {
  white-space: nowrap;
}

@media (max-width: 1024px) {
  .pending-payment-row {
    grid-template-columns: minmax(0, 1.3fr) auto minmax(0, 1fr);
  }

  .pending-payment-row > .p-button {
    grid-column: 3;
    justify-self: start;
  }
}

@media (max-width: 640px) {
  .pending-payment-heading {
    align-items: flex-start;
  }

  .pending-payment-row {
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 0.875rem;
    padding: 1rem;
  }

  .pending-payment-product {
    grid-column: 1 / -1;
  }

  .pending-payment-amount {
    align-self: center;
  }

  .pending-payment-state {
    grid-column: 1 / -1;
  }

  .pending-payment-row > .p-button {
    grid-column: 1 / -1;
    justify-self: stretch;
    justify-content: center;
  }
}
</style>
