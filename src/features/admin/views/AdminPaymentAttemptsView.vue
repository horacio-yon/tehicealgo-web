<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { useLocale } from '@/core/i18n.js'
import { adminService } from '@/features/admin/services/admin.js'
import { formatPrice } from '@/shared/services/catalog.js'

const { t, locale } = useLocale()
const attempts = ref([])
const attemptTotal = ref(0)
const attemptPage = ref(1)
const attemptRows = ref(20)
const compactAttemptsTable = ref(false)
const searchInput = ref('')
const searchQuery = ref('')
const productType = ref('')
const reviewCasesOnly = ref(false)
const loading = ref(false)
const error = ref('')
const triageOpenId = ref(null)
const triageReason = ref('')
const triageError = ref('')
const triageLoading = ref(false)
let requestNumber = 0

const productTypeOptions = computed(() => [
  { label: t('adminPaymentAttempts.allTypes'), value: '' },
  { label: t('adminPaymentReview.type.template'), value: 'template' },
  { label: t('adminPaymentReview.type.pass'), value: 'pass' },
])

function label(key, fallback) {
  const value = t(key)

  return value === key ? fallback : value
}

function attemptProductName(attempt) {
  if (attempt.product_type !== 'pass' || !attempt.product_name) return attempt.product_name

  return attempt.product_name.charAt(0).toUpperCase() + attempt.product_name.slice(1)
}

function formatAttemptAmount(attempt) {
  if (attempt.amount_minor == null || !attempt.currency) return '—'

  return formatPrice(attempt, locale.value === 'es' ? 'es-PE' : 'en-US')
}

function formatAttemptDate(value) {
  if (!value) return ''

  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value))
}

function attemptStatusLabel(status) {
  return label('adminPaymentReview.status.' + status, status)
}

function attemptStatusSeverity(attempt) {
  if (attempt.manual_review_required || attempt.status === 'review') return 'warn'
  if (attempt.status === 'succeeded') return 'success'
  if (attempt.status === 'failed') return 'danger'

  return 'info'
}

function formatReviewAge(seconds) {
  const minutes = Math.max(0, Math.floor(Number(seconds || 0) / 60))
  if (minutes < 60) return t('adminPaymentReview.ageMinutes', { count: minutes })

  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('adminPaymentReview.ageHours', { count: hours })

  return t('adminPaymentReview.ageDays', { count: Math.floor(hours / 24) })
}

function evidenceSummary(attempt) {
  if (attempt.product_type === 'notification') {
    return t('adminPaymentReview.notificationEvidence', {
      type: attempt.evidence?.event_type || 'notification',
      count: attempt.evidence?.attempts || 0,
    })
  }
  if (attempt.evidence?.latest_event) {
    const event = attempt.evidence.latest_event

    return `${event.status} · ${event.disposition}`
  }
  if (attempt.evidence?.latest_notification) {
    const notification = attempt.evidence.latest_notification
    const state = notification.failed
      ? t('adminPaymentReview.evidenceFailed')
      : notification.processed
        ? t('adminPaymentReview.evidenceProcessed')
        : t('adminPaymentReview.evidencePending')

    return `${state} · ${t('adminPaymentReview.evidenceAttempts', { count: notification.attempts })}`
  }
  if (attempt.evidence?.hosted_session) {
    return attempt.evidence.hosted_session.review_required
      ? t('adminPaymentReview.evidenceHostedReview')
      : t('adminPaymentReview.evidenceHostedRecorded')
  }

  return attempt.evidence?.provider_reference_recorded
    ? t('adminPaymentReview.evidenceReferenceRecorded')
    : t('adminPaymentReview.evidenceNoReference')
}

function paymentMethodLabel(method) {
  return label('adminPaymentReview.method.' + method, method)
}

function providerLabel(provider) {
  const providers = {
    culqi: 'Culqi',
    fake: label('adminPaymentReview.method.fake', 'Simulated'),
    mercadopago: 'Mercado Pago',
    paypal: 'PayPal',
  }

  return providers[provider] || provider
}

function attemptDetailLocation(attempt) {
  return {
    path: '/admin/payments',
    query: { attempt_uuid: attempt.uuid, product_type: attempt.product_type },
  }
}

async function loadAttempts(page = attemptPage.value) {
  const currentRequest = ++requestNumber
  attemptPage.value = page
  loading.value = true
  error.value = ''

  const query = { page, per_page: attemptRows.value }
  if (searchQuery.value) query.q = searchQuery.value
  if (productType.value) query.product_type = productType.value

  try {
    const response = reviewCasesOnly.value
      ? await adminService.paymentReviewCases(query)
      : await adminService.paymentAttempts(query)
    if (currentRequest !== requestNumber) return

    attempts.value = response.data
    attemptTotal.value = response.meta.total
  } catch (failure) {
    if (currentRequest === requestNumber) error.value = failure.message
  } finally {
    if (currentRequest === requestNumber) loading.value = false
  }
}

function beginNotificationTriage(attempt) {
  triageOpenId.value = attempt.notification_id
  triageReason.value = ''
  triageError.value = ''
}

function cancelNotificationTriage() {
  triageOpenId.value = null
  triageReason.value = ''
  triageError.value = ''
}

async function submitNotificationTriage(attempt) {
  const reason = triageReason.value.trim()
  if (!reason || triageLoading.value) return

  triageLoading.value = true
  triageError.value = ''
  try {
    await adminService.triagePaymentReviewNotification(attempt.notification_id, { reason })
    cancelNotificationTriage()
    await loadAttempts()
  } catch {
    triageError.value = t('adminPaymentReview.triageError')
  } finally {
    triageLoading.value = false
  }
}

function searchAttempts() {
  searchQuery.value = searchInput.value.trim()
  loadAttempts(1)
}

function changeProductType(value) {
  productType.value = value || ''
  loadAttempts(1)
}

function clearFilters() {
  searchInput.value = ''
  searchQuery.value = ''
  productType.value = ''
  reviewCasesOnly.value = false
  loadAttempts(1)
}

function toggleReviewCases() {
  reviewCasesOnly.value = !reviewCasesOnly.value
  loadAttempts(1)
}

function paginateAttempts(event) {
  attemptRows.value = event.rows
  loadAttempts(Math.floor(event.first / event.rows) + 1)
}

function syncAttemptsTableViewport() {
  compactAttemptsTable.value = window.matchMedia('(max-width: 760px)').matches
}

onMounted(() => {
  syncAttemptsTableViewport()
  window.addEventListener('resize', syncAttemptsTableViewport)
  loadAttempts(1)
})

onBeforeUnmount(() => {
  requestNumber++
  window.removeEventListener('resize', syncAttemptsTableViewport)
})
</script>

<template>
  <section class="admin-page admin-payment-attempts" aria-labelledby="admin-payment-attempts-title">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Payments') }}</span>
        <h1 id="admin-payment-attempts-title">{{ t('adminPaymentAttempts.title') }}</h1>
        <p>
          {{
            t(
              reviewCasesOnly
                ? 'adminPaymentReview.casesDescription'
                : 'adminPaymentAttempts.description',
            )
          }}
        </p>
      </div>
      <Tag
        :value="`${t(reviewCasesOnly ? 'adminPaymentReview.openCases' : 'adminPaymentAttempts.total')}: ${attemptTotal}`"
        :severity="reviewCasesOnly ? 'warn' : 'secondary'"
      />
    </div>

    <div class="admin-surface admin-payment-attempts-surface">
      <form class="admin-payment-attempts-filters" role="search" @submit.prevent="searchAttempts">
        <span class="search-input admin-payment-attempts-search">
          <i class="pi pi-search" aria-hidden="true"></i>
          <InputText
            v-model="searchInput"
            :placeholder="t('adminPaymentAttempts.searchPlaceholder')"
            :aria-label="t('adminPaymentAttempts.searchPlaceholder')"
            maxlength="100"
          />
        </span>
        <Select
          :model-value="productType"
          :options="productTypeOptions"
          option-label="label"
          option-value="value"
          :placeholder="t('adminPaymentAttempts.allTypes')"
          :aria-label="t('adminPaymentAttempts.allTypes')"
          class="admin-payment-attempts-type-filter"
          @update:model-value="changeProductType"
        />
        <Button
          type="button"
          :icon="reviewCasesOnly ? 'pi pi-list' : 'pi pi-exclamation-circle'"
          :label="
            t(reviewCasesOnly ? 'adminPaymentReview.allAttempts' : 'adminPaymentReview.openCases')
          "
          :aria-pressed="reviewCasesOnly"
          severity="warn"
          :outlined="!reviewCasesOnly"
          @click="toggleReviewCases"
        />
        <Button
          type="submit"
          icon="pi pi-search"
          :label="t('adminPaymentAttempts.search')"
          :loading="loading"
          severity="secondary"
          outlined
        />
        <Button
          type="button"
          icon="pi pi-filter-slash"
          :label="t('adminPaymentAttempts.clear')"
          :disabled="loading || (!searchInput && !searchQuery && !productType && !reviewCasesOnly)"
          severity="secondary"
          text
          @click="clearFilters"
        />
      </form>

      <Message v-if="error" severity="error" :closable="false" role="alert">
        <div class="admin-payment-attempts-error">
          <span>{{ t('adminPaymentAttempts.loadError') }}</span>
          <Button
            :label="t('notifications.tryAgain')"
            size="small"
            severity="danger"
            text
            @click="loadAttempts()"
          />
        </div>
      </Message>

      <DataTable
        class="admin-payment-attempts-desktop-table"
        :value="attempts"
        :data-key="reviewCasesOnly ? 'case_id' : 'uuid'"
        lazy
        paginator
        :rows="attemptRows"
        :first="(attemptPage - 1) * attemptRows"
        :total-records="attemptTotal"
        :rows-per-page-options="[10, 20, 50]"
        :loading="loading"
        :row-hover="true"
        scrollable
        :table-style="{ minWidth: reviewCasesOnly ? '1080px' : '920px' }"
        @page="paginateAttempts"
      >
        <template #empty>
          <div class="table-empty">
            <span class="empty-icon"><i class="pi pi-credit-card" aria-hidden="true"></i></span>
            <h3>
              {{
                t(
                  searchQuery || productType
                    ? 'adminPaymentAttempts.noResultsTitle'
                    : 'adminPaymentAttempts.emptyTitle',
                )
              }}
            </h3>
            <p>
              {{
                t(
                  searchQuery || productType
                    ? 'adminPaymentAttempts.noResultsDescription'
                    : 'adminPaymentAttempts.emptyDescription',
                )
              }}
            </p>
          </div>
        </template>

        <Column :header="t('adminPaymentAttempts.user')" :style="{ minWidth: '190px' }">
          <template #body="{ data }">
            <div class="admin-payment-attempts-buyer">
              <span class="item-monogram">{{ data.buyer_name?.slice(0, 1).toUpperCase() }}</span>
              <span>
                <strong>{{ data.buyer_name }}</strong>
                <small>{{ data.buyer_email }}</small>
              </span>
            </div>
          </template>
        </Column>
        <Column :header="t('adminPaymentAttempts.purchase')" :style="{ minWidth: '130px' }">
          <template #body="{ data }">
            <div class="admin-payment-attempts-product">
              <strong>{{ attemptProductName(data) }}</strong>
              <small>{{
                label('adminPaymentReview.type.' + data.product_type, data.product_type)
              }}</small>
            </div>
          </template>
        </Column>
        <Column :header="t('adminPaymentAttempts.status')" :style="{ minWidth: '135px' }">
          <template #body="{ data }">
            <div class="admin-payment-attempts-status">
              <Tag
                :value="attemptStatusLabel(data.status)"
                :severity="attemptStatusSeverity(data)"
              />
              <small v-if="data.manual_review_required">{{
                t('adminPaymentAttempts.reviewRequired')
              }}</small>
              <small v-if="reviewCasesOnly && data.review_reason">
                {{
                  label(
                    'adminPaymentReview.reason.' + data.review_reason,
                    t('adminPaymentReview.reason.provider_discrepancy'),
                  )
                }}
              </small>
              <small v-if="reviewCasesOnly">{{ formatReviewAge(data.age_seconds) }}</small>
            </div>
          </template>
        </Column>
        <Column
          v-if="reviewCasesOnly"
          :header="t('adminPaymentReview.evidence')"
          :style="{ minWidth: '180px' }"
        >
          <template #body="{ data }">
            <span>{{ evidenceSummary(data) }}</span>
          </template>
        </Column>
        <Column :header="t('adminPaymentAttempts.amount')" :style="{ minWidth: '100px' }">
          <template #body="{ data }">{{ formatAttemptAmount(data) }}</template>
        </Column>
        <Column :header="t('adminPaymentAttempts.provider')" :style="{ minWidth: '125px' }">
          <template #body="{ data }">
            <div class="admin-payment-attempts-product">
              <strong>{{ providerLabel(data.provider) }}</strong>
              <small
                >{{ paymentMethodLabel(data.payment_method) }} ·
                {{
                  label('adminPaymentReview.environment.' + data.environment, data.environment)
                }}</small
              >
            </div>
          </template>
        </Column>
        <Column :header="t('adminPaymentAttempts.startedAt')" :style="{ minWidth: '130px' }">
          <template #body="{ data }">{{ formatAttemptDate(data.created_at) }}</template>
        </Column>
        <Column :header="t('adminPaymentAttempts.actions')" :style="{ minWidth: '110px' }">
          <template #body="{ data }">
            <div
              v-if="data.product_type === 'notification'"
              class="admin-payment-notification-triage"
            >
              <Button
                v-if="triageOpenId !== data.notification_id"
                icon="pi pi-check"
                :label="t('adminPaymentReview.triage')"
                size="small"
                severity="secondary"
                outlined
                @click="beginNotificationTriage(data)"
              />
              <div v-else class="admin-payment-notification-triage-form">
                <small>{{ t('adminPaymentReview.triageDispositionNotice') }}</small>
                <Textarea
                  v-model="triageReason"
                  :aria-label="t('adminPaymentReview.triageReason')"
                  :placeholder="t('adminPaymentReview.triageReason')"
                  :disabled="triageLoading"
                  maxlength="500"
                  rows="2"
                />
                <Button
                  :label="t('adminPaymentReview.triageConfirm')"
                  size="small"
                  :loading="triageLoading"
                  :disabled="!triageReason.trim()"
                  @click="submitNotificationTriage(data)"
                />
                <Button
                  :label="t('adminPaymentReview.triageCancel')"
                  size="small"
                  severity="secondary"
                  text
                  :disabled="triageLoading"
                  @click="cancelNotificationTriage"
                />
                <small v-if="triageError" role="alert">{{ triageError }}</small>
              </div>
            </div>
            <RouterLink
              v-else
              :to="attemptDetailLocation(data)"
              class="p-button p-component p-button-sm p-button-outlined"
            >
              <i class="pi pi-eye" aria-hidden="true"></i>
              <span>{{ t('adminPaymentAttempts.view') }}</span>
            </RouterLink>
          </template>
        </Column>
      </DataTable>

      <div v-if="compactAttemptsTable" class="admin-payment-attempts-mobile">
        <div
          v-if="loading && !attempts.length"
          class="admin-payment-attempts-mobile-state"
          role="status"
        >
          <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
          {{ t('adminPaymentAttempts.loading') }}
        </div>
        <div v-else-if="!attempts.length" class="admin-payment-attempts-mobile-state">
          <h3>
            {{
              t(
                searchQuery || productType || reviewCasesOnly
                  ? 'adminPaymentAttempts.noResultsTitle'
                  : 'adminPaymentAttempts.emptyTitle',
              )
            }}
          </h3>
          <p>
            {{
              t(
                searchQuery || productType
                  ? 'adminPaymentAttempts.noResultsDescription'
                  : 'adminPaymentAttempts.emptyDescription',
              )
            }}
          </p>
        </div>
        <article
          v-for="attempt in attempts"
          :key="attempt.case_id || attempt.uuid"
          class="admin-payment-attempt-card"
        >
          <header>
            <div class="admin-payment-attempt-card-user">
              <strong>{{ attempt.buyer_name }}</strong>
              <small>{{ attempt.buyer_email }}</small>
            </div>
            <Tag
              :value="attemptStatusLabel(attempt.status)"
              :severity="attemptStatusSeverity(attempt)"
            />
          </header>
          <small class="admin-payment-attempt-card-review" v-if="attempt.manual_review_required">
            {{
              reviewCasesOnly
                ? label(
                    'adminPaymentReview.reason.' + attempt.review_reason,
                    t('adminPaymentReview.reason.provider_discrepancy'),
                  )
                : t('adminPaymentAttempts.reviewRequired')
            }}
          </small>
          <small v-if="reviewCasesOnly" class="admin-payment-attempt-card-review">
            {{ formatReviewAge(attempt.age_seconds) }} · {{ evidenceSummary(attempt) }}
          </small>
          <div class="admin-payment-attempt-card-product">
            <strong>{{ attemptProductName(attempt) }}</strong>
            <span>{{
              label('adminPaymentReview.type.' + attempt.product_type, attempt.product_type)
            }}</span>
          </div>
          <dl>
            <div>
              <dt>{{ t('adminPaymentAttempts.amount') }}</dt>
              <dd>{{ formatAttemptAmount(attempt) }}</dd>
            </div>
            <div>
              <dt>{{ t('adminPaymentAttempts.provider') }}</dt>
              <dd>{{ providerLabel(attempt.provider) }}</dd>
            </div>
            <div>
              <dt>{{ t('adminPaymentAttempts.method') }}</dt>
              <dd>{{ paymentMethodLabel(attempt.payment_method) }}</dd>
            </div>
            <div>
              <dt>{{ t('adminPaymentAttempts.environment') }}</dt>
              <dd>
                {{
                  label(
                    'adminPaymentReview.environment.' + attempt.environment,
                    attempt.environment,
                  )
                }}
              </dd>
            </div>
            <div class="admin-payment-attempt-card-date">
              <dt>{{ t('adminPaymentAttempts.startedAt') }}</dt>
              <dd>{{ formatAttemptDate(attempt.created_at) }}</dd>
            </div>
          </dl>
          <div
            v-if="attempt.product_type === 'notification'"
            class="admin-payment-notification-triage"
          >
            <Button
              v-if="triageOpenId !== attempt.notification_id"
              icon="pi pi-check"
              :label="t('adminPaymentReview.triage')"
              severity="secondary"
              outlined
              @click="beginNotificationTriage(attempt)"
            />
            <div v-else class="admin-payment-notification-triage-form">
              <Textarea
                v-model="triageReason"
                :aria-label="t('adminPaymentReview.triageReason')"
                :placeholder="t('adminPaymentReview.triageReason')"
                :disabled="triageLoading"
                maxlength="500"
                rows="2"
              />
              <Button
                :label="t('adminPaymentReview.triageConfirm')"
                :loading="triageLoading"
                :disabled="!triageReason.trim()"
                @click="submitNotificationTriage(attempt)"
              />
              <Button
                :label="t('adminPaymentReview.triageCancel')"
                severity="secondary"
                text
                :disabled="triageLoading"
                @click="cancelNotificationTriage"
              />
              <small v-if="triageError" role="alert">{{ triageError }}</small>
            </div>
          </div>
          <RouterLink
            v-else
            :to="attemptDetailLocation(attempt)"
            class="p-button p-component p-button-outlined"
          >
            <i class="pi pi-eye" aria-hidden="true"></i>
            <span>{{ t('adminPaymentAttempts.view') }}</span>
          </RouterLink>
        </article>
        <div v-if="attempts.length" class="admin-payment-attempts-mobile-pagination">
          <Button
            icon="pi pi-angle-left"
            :label="t('notifications.previous')"
            severity="secondary"
            outlined
            :disabled="loading || attemptPage <= 1"
            @click="loadAttempts(attemptPage - 1)"
          />
          <span>{{ attemptPage }} / {{ Math.max(1, Math.ceil(attemptTotal / attemptRows)) }}</span>
          <Button
            :label="t('notifications.next')"
            icon="pi pi-angle-right"
            icon-pos="right"
            severity="secondary"
            outlined
            :disabled="loading || attemptPage >= Math.ceil(attemptTotal / attemptRows)"
            @click="loadAttempts(attemptPage + 1)"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.admin-payment-notification-triage-form {
  display: grid;
  gap: 8px;
  min-width: 220px;
}

.admin-payment-notification-triage-form small {
  color: var(--p-red-600);
}

.admin-payment-attempts .page-heading {
  align-items: end;
  gap: 18px;
}

.admin-payment-attempts .page-heading p {
  margin: 8px 0 0;
  color: var(--p-text-muted-color);
}

.admin-payment-attempts-surface {
  padding: clamp(14px, 2vw, 24px);
}

.admin-payment-attempts-filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  margin-bottom: 18px;
}

.admin-payment-attempts-search {
  flex: 1 1 300px;
  min-width: min(100%, 220px);
}

.admin-payment-attempts-type-filter {
  flex: 0 1 190px;
  min-width: 170px;
}

.admin-payment-attempts-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.admin-payment-attempts-buyer,
.admin-payment-attempts-product,
.admin-payment-attempts-status,
.admin-payment-attempt-card-user,
.admin-payment-attempt-card-product {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.admin-payment-attempts-buyer {
  display: flex;
  align-items: center;
  gap: 10px;
}

.admin-payment-attempts-buyer > span:last-child {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.admin-payment-attempts-buyer strong,
.admin-payment-attempts-buyer small,
.admin-payment-attempts-product strong,
.admin-payment-attempts-product small,
.admin-payment-attempt-card-user strong,
.admin-payment-attempt-card-user small {
  overflow-wrap: anywhere;
}

.admin-payment-attempts-product small,
.admin-payment-attempts-status small {
  color: var(--p-text-muted-color);
  font-size: 12px;
}

.admin-payment-attempts-mobile {
  display: none;
}

.admin-payment-attempt-card {
  display: grid;
  gap: 14px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 14px;
  background: var(--p-content-background);
  color: var(--p-text-color);
}

.admin-payment-attempt-card + .admin-payment-attempt-card {
  margin-top: 12px;
}

.admin-payment-attempt-card > header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.admin-payment-attempt-card-user {
  overflow-wrap: anywhere;
}

.admin-payment-attempt-card-review {
  color: var(--p-orange-600, #a85400);
}

.admin-payment-attempt-card-product span,
.admin-payment-attempt-card dl dt {
  color: var(--p-text-muted-color);
  font-size: 12px;
}

.admin-payment-attempt-card dl {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin: 0;
}

.admin-payment-attempt-card dl > div {
  min-width: 0;
}

.admin-payment-attempt-card dl dd {
  margin: 4px 0 0;
  overflow-wrap: anywhere;
  font-size: 13px;
  font-weight: 600;
}

.admin-payment-attempt-card-date {
  grid-column: 1 / -1;
}

.admin-payment-attempt-card > a {
  justify-content: center;
  min-height: 42px;
  gap: 8px;
  text-decoration: none;
}

.admin-payment-attempts-mobile-state {
  padding: 24px 12px;
  color: var(--p-text-muted-color);
  text-align: center;
}

.admin-payment-attempts-mobile-state h3 {
  margin: 0 0 8px;
  color: var(--p-text-color);
}

.admin-payment-attempts-mobile-state p {
  margin: 0;
}

.admin-payment-attempts-mobile-pagination {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 16px;
}

.admin-payment-attempts-mobile-pagination span {
  color: var(--p-text-muted-color);
  font-size: 13px;
}

@media (max-width: 760px) {
  .admin-payment-attempts .page-heading {
    align-items: stretch;
    flex-direction: column;
  }

  .admin-payment-attempts-filters {
    align-items: stretch;
  }

  .admin-payment-attempts-search,
  .admin-payment-attempts-type-filter {
    flex-basis: 100%;
    width: 100%;
  }

  .admin-payment-attempts-desktop-table {
    display: none;
  }

  .admin-payment-attempts-mobile {
    display: block;
  }
}
</style>
