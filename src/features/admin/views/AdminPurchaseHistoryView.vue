<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useLocale } from '@/core/i18n.js'
import { adminService } from '@/features/admin/services/admin.js'
import { formatPrice } from '@/shared/services/catalog.js'

const { t, locale } = useLocale()
const purchases = ref([])
const purchaseTotal = ref(0)
const purchasePage = ref(1)
const purchaseRows = ref(20)
const compactPurchaseTable = ref(false)
const searchInput = ref('')
const searchQuery = ref('')
const productType = ref('')
const accessStatus = ref('')
const loading = ref(false)
const error = ref('')
let requestNumber = 0

const productTypeOptions = computed(() => [
  { label: t('adminPurchases.allTypes'), value: '' },
  { label: t('adminPurchases.type.template'), value: 'template' },
  { label: t('adminPurchases.type.plan'), value: 'plan' },
])

const accessStatusOptions = computed(() => [
  { label: t('adminPurchases.allAccessStatuses'), value: '' },
  { label: t('adminPurchases.status.active'), value: 'active' },
  { label: t('adminPurchases.status.grace'), value: 'grace' },
  { label: t('adminPurchases.status.scheduled'), value: 'scheduled' },
  { label: t('adminPurchases.status.expired'), value: 'expired' },
  { label: t('adminPurchases.status.revoked'), value: 'revoked' },
])
function label(key, fallback) {
  const value = t(key)

  return value === key ? fallback : value
}

function formatPurchaseAmount(purchase) {
  return formatPrice(purchase, locale.value === 'es' ? 'es-PE' : 'en-US')
}

function formatPurchaseDate(value) {
  if (!value) return ''

  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function accessStatusSeverity(status) {
  if (status === 'active') return 'success'
  if (status === 'grace') return 'warn'
  if (status === 'revoked') return 'danger'
  if (status === 'expired') return 'secondary'

  return 'info'
}

function purchaseActionLabel(action) {
  return label('adminPurchases.action.' + (action || 'purchase'), action || 'purchase')
}

function templateRightLabels(purchase) {
  return ['customize', 'publish', 'download']
    .filter((right) => purchase.rights?.[right] === true)
    .map((right) => label('adminPurchases.right.' + right, right))
}

function benefitLabel(benefit) {
  if (typeof benefit === 'string') return benefit
  if (!benefit || typeof benefit !== 'object') return ''

  return locale.value === 'en'
    ? benefit.label_en || benefit.label || benefit.key || ''
    : benefit.label || benefit.key || ''
}

function planRightGroups(purchase) {
  return Object.entries(purchase.rights || {}).flatMap(([context, scopes]) =>
    Object.entries(scopes || {}).flatMap(([scope, actions]) => {
      const grantedActions = Object.entries(actions || {})
        .filter(([, granted]) => granted === true)
        .map(([action]) => label('adminPurchases.right.' + action, action.replaceAll('_', ' ')))

      if (!grantedActions.length) return []

      const contextLabel = label('adminPurchases.context.' + context, context)
      const scopeLabel = label('adminPurchases.scope.' + scope, scope.replaceAll('_', ' '))

      return [
        {
          key: context + ':' + scope,
          label: contextLabel + ' · ' + scopeLabel,
          actions: grantedActions,
        },
      ]
    }),
  )
}

function hasRecordedRights(purchase) {
  if (purchase.purchase_type === 'template') {
    return templateRightLabels(purchase).length > 0 || (purchase.benefits || []).length > 0
  }

  return planRightGroups(purchase).length > 0
}

function paymentAttemptLocation(purchase) {
  return {
    path: '/admin/payments',
    query: {
      attempt_uuid: purchase.payment_attempt.uuid,
      product_type: purchase.payment_attempt.product_type,
    },
  }
}

async function loadPurchases(page = purchasePage.value) {
  const currentRequest = ++requestNumber
  purchasePage.value = page
  loading.value = true
  error.value = ''

  const query = { page, per_page: purchaseRows.value }
  if (searchQuery.value) query.q = searchQuery.value
  if (productType.value) query.product_type = productType.value
  if (accessStatus.value) query.access_status = accessStatus.value

  try {
    const response = await adminService.purchases(query)
    if (currentRequest !== requestNumber) return

    purchases.value = response.data
    purchaseTotal.value = response.meta.total
  } catch (failure) {
    if (currentRequest === requestNumber) error.value = failure.message
  } finally {
    if (currentRequest === requestNumber) loading.value = false
  }
}

function searchPurchases() {
  searchQuery.value = searchInput.value.trim()
  loadPurchases(1)
}

function changeProductType(value) {
  productType.value = value || ''
  loadPurchases(1)
}

function changeAccessStatus(value) {
  accessStatus.value = value || ''
  loadPurchases(1)
}

function clearFilters() {
  searchInput.value = ''
  searchQuery.value = ''
  productType.value = ''
  accessStatus.value = ''
  loadPurchases(1)
}

function paginatePurchases(event) {
  purchaseRows.value = event.rows
  loadPurchases(Math.floor(event.first / event.rows) + 1)
}

function syncPurchaseTableViewport() {
  compactPurchaseTable.value = window.matchMedia('(max-width: 760px)').matches
}

onMounted(() => {
  syncPurchaseTableViewport()
  window.addEventListener('resize', syncPurchaseTableViewport)
  loadPurchases(1)
})

onBeforeUnmount(() => {
  requestNumber++
  window.removeEventListener('resize', syncPurchaseTableViewport)
})
</script>

<template>
  <section class="admin-page admin-purchase-history" aria-labelledby="admin-purchase-history-title">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Purchases') }}</span>
        <h1 id="admin-purchase-history-title">{{ t('adminPurchases.title') }}</h1>
        <p>{{ t('adminPurchases.description') }}</p>
      </div>
      <Tag :value="`${t('adminPurchases.total')}: ${purchaseTotal}`" severity="secondary" />
    </div>

    <div class="admin-surface admin-purchase-history-surface">
      <form class="admin-purchase-history-filters" role="search" @submit.prevent="searchPurchases">
        <span class="search-input admin-purchase-history-search">
          <i class="pi pi-search" aria-hidden="true"></i>
          <InputText
            v-model="searchInput"
            :placeholder="t('adminPurchases.searchPlaceholder')"
            :aria-label="t('adminPurchases.searchPlaceholder')"
            maxlength="100"
          />
        </span>
        <Select
          :model-value="productType"
          :options="productTypeOptions"
          option-label="label"
          option-value="value"
          :placeholder="t('adminPurchases.allTypes')"
          :aria-label="t('adminPurchases.allTypes')"
          class="admin-purchase-history-type-filter"
          @update:model-value="changeProductType"
        />
        <Select
          :model-value="accessStatus"
          :options="accessStatusOptions"
          option-label="label"
          option-value="value"
          :placeholder="t('adminPurchases.allAccessStatuses')"
          :aria-label="t('adminPurchases.allAccessStatuses')"
          class="admin-purchase-history-status-filter"
          @update:model-value="changeAccessStatus"
        />
        <Button
          type="submit"
          icon="pi pi-search"
          :label="t('adminPurchases.search')"
          :loading="loading"
          severity="secondary"
          outlined
        />
        <Button
          type="button"
          icon="pi pi-filter-slash"
          :label="t('adminPurchases.clear')"
          :disabled="loading || (!searchInput && !searchQuery && !productType && !accessStatus)"
          severity="secondary"
          text
          @click="clearFilters"
        />
      </form>

      <Message v-if="error" severity="error" :closable="false" role="alert">
        <div class="admin-purchase-history-error">
          <span>{{ t('adminPurchases.loadError') }}</span>
          <Button
            :label="t('notifications.tryAgain')"
            size="small"
            severity="danger"
            text
            @click="loadPurchases()"
          />
        </div>
      </Message>

      <DataTable
        class="admin-purchase-history-desktop-table"
        :value="purchases"
        data-key="id"
        lazy
        paginator
        :rows="purchaseRows"
        :first="(purchasePage - 1) * purchaseRows"
        :total-records="purchaseTotal"
        :rows-per-page-options="[10, 20, 50]"
        :loading="loading"
        :row-hover="true"
        scrollable
        :table-style="{ minWidth: '900px' }"
        @page="paginatePurchases"
      >
        <template #empty>
          <div class="table-empty">
            <span class="empty-icon"><i class="pi pi-shopping-bag" aria-hidden="true"></i></span>
            <h3>
              {{
                t(
                  searchQuery || productType || accessStatus
                    ? 'adminPurchases.noResultsTitle'
                    : 'adminPurchases.emptyTitle',
                )
              }}
            </h3>
            <p>
              {{
                t(
                  searchQuery || productType || accessStatus
                    ? 'adminPurchases.noResultsDescription'
                    : 'adminPurchases.emptyDescription',
                )
              }}
            </p>
          </div>
        </template>

        <Column :header="t('adminPurchases.user')" :style="{ minWidth: '132px' }">
          <template #body="{ data }">
            <div class="admin-purchase-history-buyer">
              <span class="item-monogram">{{ data.buyer_name?.slice(0, 1).toUpperCase() }}</span>
              <span>
                <strong>{{ data.buyer_name }}</strong>
                <small>{{ data.buyer_email }}</small>
              </span>
            </div>
          </template>
        </Column>
        <Column :header="t('adminPurchases.product')" :style="{ minWidth: '130px' }">
          <template #body="{ data }">
            <div class="admin-purchase-history-product">
              <strong>{{ data.product_name }}</strong>
              <small>{{ t('adminPurchases.type.' + data.purchase_type) }}</small>
              <small v-if="data.purchase_type === 'plan' || data.purchase_action === 'addon'">{{
                purchaseActionLabel(data.purchase_action)
              }}</small>
            </div>
          </template>
        </Column>
        <Column :header="t('adminPurchases.amount')" :style="{ minWidth: '90px' }">
          <template #body="{ data }">{{ formatPurchaseAmount(data) }}</template>
        </Column>
        <Column :header="t('adminPurchases.accessStatus')" :style="{ minWidth: '105px' }">
          <template #body="{ data }">
            <Tag
              :value="label('adminPurchases.status.' + data.access_status, data.access_status)"
              :severity="accessStatusSeverity(data.access_status)"
            />
          </template>
        </Column>
        <Column :header="t('adminPurchases.rights')" :style="{ minWidth: '165px' }">
          <template #body="{ data }">
            <div class="admin-purchase-history-rights">
              <template v-if="data.purchase_type === 'template'">
                <Tag
                  v-for="right in templateRightLabels(data)"
                  :key="right"
                  :value="right"
                  severity="secondary"
                />
                <Tag
                  v-for="benefit in data.benefits.map(benefitLabel).filter(Boolean)"
                  :key="benefit"
                  :value="benefit"
                  severity="info"
                />
              </template>
              <template v-else>
                <div
                  v-for="group in planRightGroups(data)"
                  :key="group.key"
                  class="admin-purchase-history-right-group"
                >
                  <small>{{ group.label }}</small>
                  <div>
                    <Tag
                      v-for="right in group.actions"
                      :key="right"
                      :value="right"
                      severity="secondary"
                    />
                  </div>
                </div>
              </template>
              <small v-if="!hasRecordedRights(data)" class="admin-purchase-history-no-rights">
                {{ t('adminPurchases.noRights') }}
              </small>
            </div>
          </template>
        </Column>
        <Column :header="t('adminPurchases.purchasedAt')" :style="{ minWidth: '115px' }">
          <template #body="{ data }">{{ formatPurchaseDate(data.purchased_at) }}</template>
        </Column>
        <Column :header="t('adminPurchases.payment')" :style="{ minWidth: '112px' }">
          <template #body="{ data }">
            <RouterLink
              v-if="data.payment_attempt"
              :to="paymentAttemptLocation(data)"
              class="p-button p-component p-button-sm p-button-outlined admin-purchase-history-attempt-link"
            >
              <i class="pi pi-eye" aria-hidden="true"></i>
              <span>{{ t('adminPurchases.viewAttempt') }}</span>
            </RouterLink>
            <small v-else class="admin-purchase-history-no-attempt">
              {{ t('adminPurchases.noAttempt') }}
            </small>
          </template>
        </Column>
      </DataTable>

      <div v-if="compactPurchaseTable" class="admin-purchase-history-mobile">
        <div
          v-if="loading && !purchases.length"
          class="admin-purchase-history-mobile-state"
          role="status"
        >
          <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
          {{ t('adminPurchases.loading') }}
        </div>
        <div v-else-if="!purchases.length" class="admin-purchase-history-mobile-state">
          <h3>
            {{
              t(
                searchQuery || productType || accessStatus
                  ? 'adminPurchases.noResultsTitle'
                  : 'adminPurchases.emptyTitle',
              )
            }}
          </h3>
          <p>
            {{
              t(
                searchQuery || productType || accessStatus
                  ? 'adminPurchases.noResultsDescription'
                  : 'adminPurchases.emptyDescription',
              )
            }}
          </p>
        </div>
        <article
          v-for="purchase in purchases"
          :key="purchase.id"
          class="admin-purchase-history-card"
        >
          <header>
            <div class="admin-purchase-history-card-buyer">
              <strong>{{ purchase.buyer_name }}</strong>
              <small>{{ purchase.buyer_email }}</small>
            </div>
            <Tag
              :value="
                label('adminPurchases.status.' + purchase.access_status, purchase.access_status)
              "
              :severity="accessStatusSeverity(purchase.access_status)"
            />
          </header>
          <div class="admin-purchase-history-card-product">
            <strong>{{ purchase.product_name }}</strong>
            <span>{{ t('adminPurchases.type.' + purchase.purchase_type) }}</span>
            <span
              v-if="purchase.purchase_type === 'plan' || purchase.purchase_action === 'addon'"
              >{{ purchaseActionLabel(purchase.purchase_action) }}</span
            >
          </div>
          <dl>
            <div>
              <dt>{{ t('adminPurchases.amount') }}</dt>
              <dd>{{ formatPurchaseAmount(purchase) }}</dd>
            </div>
            <div>
              <dt>{{ t('adminPurchases.purchasedAt') }}</dt>
              <dd>{{ formatPurchaseDate(purchase.purchased_at) }}</dd>
            </div>
          </dl>
          <section
            class="admin-purchase-history-card-rights"
            :aria-label="t('adminPurchases.rights')"
          >
            <strong>{{ t('adminPurchases.rights') }}</strong>
            <template v-if="purchase.purchase_type === 'template'">
              <div class="admin-purchase-history-right-tags">
                <Tag
                  v-for="right in templateRightLabels(purchase)"
                  :key="right"
                  :value="right"
                  severity="secondary"
                />
                <Tag
                  v-for="benefit in purchase.benefits.map(benefitLabel).filter(Boolean)"
                  :key="benefit"
                  :value="benefit"
                  severity="info"
                />
              </div>
            </template>
            <template v-else>
              <div
                v-for="group in planRightGroups(purchase)"
                :key="group.key"
                class="admin-purchase-history-right-group"
              >
                <small>{{ group.label }}</small>
                <div>
                  <Tag
                    v-for="right in group.actions"
                    :key="right"
                    :value="right"
                    severity="secondary"
                  />
                </div>
              </div>
            </template>
            <small v-if="!hasRecordedRights(purchase)" class="admin-purchase-history-no-rights">
              {{ t('adminPurchases.noRights') }}
            </small>
          </section>
          <RouterLink
            v-if="purchase.payment_attempt"
            :to="paymentAttemptLocation(purchase)"
            class="p-button p-component p-button-sm p-button-outlined admin-purchase-history-attempt-link"
          >
            <i class="pi pi-eye" aria-hidden="true"></i>
            <span>{{ t('adminPurchases.viewAttempt') }}</span>
          </RouterLink>
          <span v-else class="admin-purchase-history-no-attempt">
            {{ t('adminPurchases.noAttempt') }}
          </span>
        </article>
        <div v-if="purchases.length" class="admin-purchase-history-mobile-pagination">
          <Button
            icon="pi pi-angle-left"
            text
            severity="secondary"
            :aria-label="t('Previous page')"
            :disabled="loading || purchasePage <= 1"
            @click="loadPurchases(purchasePage - 1)"
          />
          <span
            >{{ purchasePage }} / {{ Math.max(1, Math.ceil(purchaseTotal / purchaseRows)) }}</span
          >
          <Button
            icon="pi pi-angle-right"
            text
            severity="secondary"
            :aria-label="t('Next page')"
            :disabled="loading || purchasePage >= Math.ceil(purchaseTotal / purchaseRows)"
            @click="loadPurchases(purchasePage + 1)"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.admin-purchase-history .page-heading {
  align-items: end;
  gap: 18px;
}

.admin-purchase-history .page-heading p {
  margin: 8px 0 0;
  color: var(--p-text-muted-color);
}

.admin-purchase-history-desktop-table :deep(.p-datatable-thead > tr > th),
.admin-purchase-history-desktop-table :deep(.p-datatable-tbody > tr > td) {
  padding: 0.65rem 0.5rem;
}

.admin-purchase-history-surface {
  padding: clamp(14px, 2vw, 24px);
}

.admin-purchase-history-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}

.admin-purchase-history-search {
  flex: 1 1 280px;
  min-width: min(100%, 220px);
}

.admin-purchase-history-type-filter,
.admin-purchase-history-status-filter {
  flex: 0 1 170px;
  min-width: 160px;
}

.admin-purchase-history-status-filter {
  flex-basis: 205px;
  min-width: 190px;
}

.admin-purchase-history-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.admin-purchase-history-buyer,
.admin-purchase-history-product,
.admin-purchase-history-card-buyer,
.admin-purchase-history-card-product {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.admin-purchase-history-buyer {
  display: flex;
  align-items: center;
  gap: 10px;
}

.admin-purchase-history-buyer > span:last-child {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.admin-purchase-history-buyer strong,
.admin-purchase-history-buyer small,
.admin-purchase-history-product strong,
.admin-purchase-history-product small,
.admin-purchase-history-card-buyer,
.admin-purchase-history-card-product strong {
  overflow-wrap: anywhere;
}

.admin-purchase-history-product small,
.admin-purchase-history-card-product span,
.admin-purchase-history-card dl dt,
.admin-purchase-history-right-group > small {
  color: var(--p-text-muted-color);
  font-size: 12px;
}

.admin-purchase-history-rights,
.admin-purchase-history-right-group,
.admin-purchase-history-right-group > div,
.admin-purchase-history-right-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 5px;
}

.admin-purchase-history-right-group {
  display: grid;
  min-width: 0;
}

.admin-purchase-history-right-group > div {
  display: flex;
}

.admin-purchase-history-attempt-link {
  justify-content: center;
  min-height: 38px;
  gap: 7px;
  text-decoration: none;
}

.admin-purchase-history-no-attempt,
.admin-purchase-history-no-rights {
  color: var(--p-text-muted-color);
  font-size: 12px;
}

.admin-purchase-history-mobile {
  display: none;
}

.admin-purchase-history-card {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 14px;
  background: var(--p-content-background);
  color: var(--p-text-color);
}

.admin-purchase-history-card + .admin-purchase-history-card {
  margin-top: 12px;
}

.admin-purchase-history-card > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.admin-purchase-history-card dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}

.admin-purchase-history-card dl > div {
  min-width: 0;
}

.admin-purchase-history-card dl dd {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
  font-size: 13px;
  font-weight: 600;
}

.admin-purchase-history-card-rights {
  display: grid;
  gap: 7px;
}

.admin-purchase-history-mobile-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 16px;
}

.admin-purchase-history-mobile-pagination span {
  color: var(--p-text-muted-color);
  font-size: 13px;
}

.admin-purchase-history-mobile-state {
  padding: 24px 12px;
  color: var(--p-text-muted-color);
  text-align: center;
}

.admin-purchase-history-mobile-state h3 {
  margin: 0 0 8px;
  color: var(--p-text-color);
}

.admin-purchase-history-mobile-state p {
  margin: 0;
}

@media (max-width: 760px) {
  .admin-purchase-history .page-heading {
    align-items: stretch;
    flex-direction: column;
  }

  .admin-purchase-history-filters {
    align-items: stretch;
  }

  .admin-purchase-history-search,
  .admin-purchase-history-type-filter,
  .admin-purchase-history-status-filter {
    flex-basis: 100%;
    width: 100%;
  }

  .admin-purchase-history-desktop-table {
    display: none;
  }

  .admin-purchase-history-mobile {
    display: block;
  }
}

:global([data-theme='dark'] .admin-purchase-history .admin-purchase-history-surface) {
  border-color: var(--app-surface-border);
}

:global([data-theme='dark'] .admin-purchase-history .p-datatable-thead > tr > th),
:global([data-theme='dark'] .admin-purchase-history .p-datatable-tbody > tr > td),
:global([data-theme='dark'] .admin-purchase-history .p-datatable-paginator-bottom) {
  background: var(--app-surface-card);
  border-color: var(--app-surface-border);
  color: var(--p-text-color);
}

:global([data-theme='dark'] .admin-purchase-history .p-datatable-tbody > tr:hover > td) {
  background: var(--app-surface-chrome);
}

:global([data-theme='dark'] .admin-purchase-history .p-paginator button),
:global([data-theme='dark'] .admin-purchase-history .p-paginator select) {
  color: var(--p-text-color);
}
</style>
