<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import { useLocale } from '@/core/i18n.js'
import { adminService } from '@/features/admin/services/admin.js'
import { formatPrice } from '@/shared/services/catalog.js'

const props = defineProps({
  attemptUuid: { type: String, required: true },
  productType: { type: String, default: null },
})
const { t, locale } = useLocale()
const attempt = ref(null)
const loading = ref(true)
const error = ref('')
const actionReason = ref('')
const actionLoading = ref('')
const actionFeedback = ref('')
const actionError = ref('')
let requestNumber = 0

const amount = computed(() =>
  attempt.value ? formatPrice(attempt.value, locale.value === 'es' ? 'es-PE' : 'en-US') : '',
)
const createdAt = computed(() => {
  if (!attempt.value?.created_at) return ''

  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(attempt.value.created_at))
})
const statusSeverity = computed(() => {
  if (attempt.value?.manual_review_required) return 'warn'
  if (attempt.value?.status === 'succeeded') return 'success'
  if (attempt.value?.status === 'failed') return 'danger'

  return 'info'
})

function label(key, fallback) {
  const value = t(key)

  return value === key ? fallback : value
}

async function loadAttempt() {
  const request = ++requestNumber
  loading.value = true
  error.value = ''

  try {
    const response = await adminService.paymentAttempt(props.attemptUuid, props.productType)
    if (request !== requestNumber) return

    attempt.value = response.data
  } catch (failure) {
    if (request === requestNumber) error.value = failure.message
  } finally {
    if (request === requestNumber) loading.value = false
  }
}

function outcomeLabel(outcome) {
  return label('adminPaymentReview.outcome.' + outcome, outcome)
}

function canonicalAmount(action) {
  if (action?.canonical_amount_minor == null || !action?.canonical_currency) return ''

  return new Intl.NumberFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    style: 'currency',
    currency: action.canonical_currency,
  }).format(Number(action.canonical_amount_minor) / 100)
}

async function submitReviewAction(action) {
  const reason = actionReason.value.trim()
  if (!reason || actionLoading.value) return

  actionLoading.value = action
  actionFeedback.value = ''
  actionError.value = ''

  try {
    const body = { product_type: attempt.value.product_type, reason }
    const response =
      action === 'recheck'
        ? await adminService.recheckPaymentReview(props.attemptUuid, body)
        : await adminService.resolvePaymentReview(props.attemptUuid, body)
    actionFeedback.value = outcomeLabel(response.data.outcome)
    await loadAttempt()
  } catch {
    actionError.value = t('adminPaymentReview.actionError')
  } finally {
    actionLoading.value = ''
  }
}

watch(() => [props.attemptUuid, props.productType], loadAttempt, { immediate: true })
onBeforeUnmount(() => {
  requestNumber++
})
</script>

<template>
  <section class="admin-page admin-payment-review" aria-labelledby="admin-payment-review-title">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Payments') }}</span>
        <h1 id="admin-payment-review-title">{{ t('adminPaymentReview.title') }}</h1>
        <p class="admin-payment-review-id">
          {{ t('adminPaymentReview.attempt') }}:
          <code>{{ attemptUuid }}</code>
        </p>
      </div>
      <RouterLink
        to="/admin/payments"
        class="p-button p-component p-button-secondary p-button-outlined admin-payment-review-back"
      >
        <i class="pi pi-arrow-left" aria-hidden="true"></i>
        {{ t('adminPaymentReview.back') }}
      </RouterLink>
    </div>

    <Message v-if="error" severity="error" :closable="false" role="alert">
      <div>
        <p>{{ t('adminPaymentReview.loadError') }}</p>
        <Button text severity="danger" :label="t('notifications.tryAgain')" @click="loadAttempt" />
      </div>
    </Message>

    <section v-else class="admin-surface admin-payment-review-card" :aria-busy="loading">
      <div v-if="loading" class="admin-payment-review-state" role="status">
        <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
        {{ t('notifications.loading') }}
      </div>
      <div v-else-if="attempt" class="admin-payment-review-content">
        <header class="admin-payment-review-status">
          <div>
            <span class="section-kicker">{{ t('adminPaymentReview.statusLabel') }}</span>
            <h2>{{ attempt.product_name }}</h2>
          </div>
          <Tag
            :value="label('adminPaymentReview.status.' + attempt.status, attempt.status)"
            :severity="statusSeverity"
          />
        </header>

        <Message
          v-if="attempt.manual_review_required"
          severity="warn"
          :closable="false"
          class="admin-payment-review-reason"
        >
          <strong>{{ t('adminPaymentReview.reviewRequired') }}</strong>
          <span>
            {{ label('adminPaymentReview.reason.' + attempt.review_reason, attempt.review_reason) }}
          </span>
        </Message>

        <section
          v-if="attempt.manual_review_required"
          class="admin-payment-review-actions"
          aria-labelledby="admin-payment-review-actions-title"
        >
          <h3 id="admin-payment-review-actions-title">
            {{ t('adminPaymentReview.actionsTitle') }}
          </h3>
          <p>{{ t('adminPaymentReview.actionsDescription') }}</p>
          <Textarea
            v-model="actionReason"
            :aria-label="t('adminPaymentReview.reasonInput')"
            :placeholder="t('adminPaymentReview.reasonPlaceholder')"
            :disabled="Boolean(actionLoading)"
            maxlength="500"
            rows="3"
            auto-resize
          />
          <div class="admin-payment-review-action-buttons">
            <Button
              icon="pi pi-search"
              :label="t('adminPaymentReview.recheck')"
              severity="secondary"
              outlined
              :loading="actionLoading === 'recheck'"
              :disabled="!actionReason.trim() || Boolean(actionLoading)"
              @click="submitReviewAction('recheck')"
            />
            <Button
              icon="pi pi-shield"
              :label="t('adminPaymentReview.resolve')"
              severity="warn"
              :loading="actionLoading === 'resolve'"
              :disabled="!actionReason.trim() || Boolean(actionLoading)"
              @click="submitReviewAction('resolve')"
            />
          </div>
          <Message v-if="actionFeedback" severity="info" :closable="false" role="status">
            {{ actionFeedback }}
          </Message>
          <Message v-if="actionError" severity="error" :closable="false" role="alert">
            {{ actionError }}
          </Message>
        </section>

        <section
          v-if="attempt.evidence"
          class="admin-payment-review-evidence"
          aria-labelledby="admin-payment-review-evidence-title"
        >
          <h3 id="admin-payment-review-evidence-title">{{ t('adminPaymentReview.evidence') }}</h3>
          <dl class="admin-payment-review-fields">
            <div>
              <dt>{{ t('adminPaymentReview.referenceRecorded') }}</dt>
              <dd>
                {{
                  t(
                    attempt.evidence.provider_reference_recorded
                      ? 'adminPaymentReview.yes'
                      : 'adminPaymentReview.no',
                  )
                }}
              </dd>
            </div>
            <div>
              <dt>{{ t('adminPaymentReview.captureRecorded') }}</dt>
              <dd>
                {{
                  t(
                    attempt.evidence.capture_reference_recorded
                      ? 'adminPaymentReview.yes'
                      : 'adminPaymentReview.no',
                  )
                }}
              </dd>
            </div>
            <div v-if="attempt.evidence.latest_event">
              <dt>{{ t('adminPaymentReview.latestEvent') }}</dt>
              <dd>
                {{ attempt.evidence.latest_event.status }} ·
                {{ attempt.evidence.latest_event.disposition }}
                <small v-if="attempt.evidence.latest_event.rejection_reason">{{
                  attempt.evidence.latest_event.rejection_reason
                }}</small>
              </dd>
            </div>
            <div v-if="attempt.evidence.latest_notification">
              <dt>{{ t('adminPaymentReview.latestNotification') }}</dt>
              <dd>
                {{
                  attempt.evidence.latest_notification.failed
                    ? t('adminPaymentReview.evidenceFailed')
                    : attempt.evidence.latest_notification.processed
                      ? t('adminPaymentReview.evidenceProcessed')
                      : t('adminPaymentReview.evidencePending')
                }}
                ·
                {{
                  t('adminPaymentReview.evidenceAttempts', {
                    count: attempt.evidence.latest_notification.attempts,
                  })
                }}
              </dd>
            </div>
            <div v-if="attempt.latest_action.action">
              <dt>{{ t('adminPaymentReview.lastAction') }}</dt>
              <dd>
                {{ outcomeLabel(attempt.latest_action.outcome) }}
                · {{ t('adminPaymentReview.operator') }} #{{
                  attempt.latest_action.operator_user_id
                }}
              </dd>
            </div>
            <template v-if="attempt.latest_action.canonical_status">
              <div>
                <dt>{{ t('adminPaymentReview.canonicalStatus') }}</dt>
                <dd>
                  {{
                    label(
                      'adminPaymentReview.status.' + attempt.latest_action.canonical_status,
                      attempt.latest_action.canonical_status,
                    )
                  }}
                </dd>
              </div>
              <div>
                <dt>{{ t('adminPaymentReview.canonicalTerms') }}</dt>
                <dd>
                  {{
                    t(
                      attempt.latest_action.canonical_terms_match
                        ? 'adminPaymentReview.yes'
                        : 'adminPaymentReview.no',
                    )
                  }}
                </dd>
              </div>
              <div>
                <dt>{{ t('adminPaymentReview.canonicalAmount') }}</dt>
                <dd>{{ canonicalAmount(attempt.latest_action) }}</dd>
              </div>
              <div v-if="attempt.latest_action.canonical_reference_hash">
                <dt>{{ t('adminPaymentReview.canonicalReferenceHash') }}</dt>
                <dd>
                  <code>{{ attempt.latest_action.canonical_reference_hash.slice(0, 12) }}</code>
                </dd>
              </div>
              <div v-if="attempt.latest_action.canonical_event_hash">
                <dt>{{ t('adminPaymentReview.canonicalEventHash') }}</dt>
                <dd>
                  <code>{{ attempt.latest_action.canonical_event_hash.slice(0, 12) }}</code>
                </dd>
              </div>
            </template>
          </dl>
        </section>

        <dl class="admin-payment-review-fields">
          <div>
            <dt>{{ t('adminPaymentReview.productType') }}</dt>
            <dd>
              {{ label('adminPaymentReview.type.' + attempt.product_type, attempt.product_type) }}
            </dd>
          </div>
          <div>
            <dt>{{ t('adminPaymentReview.amount') }}</dt>
            <dd>{{ amount }}</dd>
          </div>
          <div>
            <dt>{{ t('adminPaymentReview.provider') }}</dt>
            <dd>{{ attempt.provider }}</dd>
          </div>
          <div>
            <dt>{{ t('adminPaymentReview.method') }}</dt>
            <dd>
              {{
                label('adminPaymentReview.method.' + attempt.payment_method, attempt.payment_method)
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t('adminPaymentReview.environment') }}</dt>
            <dd>
              {{
                label('adminPaymentReview.environment.' + attempt.environment, attempt.environment)
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t('adminPaymentReview.createdAt') }}</dt>
            <dd>{{ createdAt }}</dd>
          </div>
        </dl>
      </div>
    </section>
  </section>
</template>

<style scoped>
.admin-payment-review .page-heading {
  align-items: end;
  gap: 18px;
}

.admin-payment-review .page-heading p {
  margin: 8px 0 0;
}

.admin-payment-review-id code {
  overflow-wrap: anywhere;
}

.admin-payment-review-back {
  min-height: 44px;
  gap: 8px;
  text-decoration: none;
}

.admin-payment-review-card {
  min-height: 220px;
  padding: clamp(18px, 3vw, 30px);
}

.admin-payment-review-state {
  display: flex;
  min-height: 180px;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--app-text-muted);
}

.admin-payment-review-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding-bottom: 20px;
  border-bottom: 1px solid var(--app-surface-border);
}

.admin-payment-review-status h2 {
  margin: 8px 0 0;
  overflow-wrap: anywhere;
}

.admin-payment-review-reason {
  margin-top: 20px;
}

.admin-payment-review-reason :deep(.p-message-text) {
  display: grid;
  gap: 4px;
}

.admin-payment-review-actions,
.admin-payment-review-evidence {
  display: grid;
  gap: 12px;
  margin-top: 24px;
  padding-top: 20px;
  border-top: 1px solid var(--app-surface-border);
}

.admin-payment-review-actions h3,
.admin-payment-review-evidence h3,
.admin-payment-review-actions p {
  margin: 0;
}

.admin-payment-review-actions p {
  color: var(--app-text-muted);
}

.admin-payment-review-action-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}

.admin-payment-review-evidence small {
  display: block;
  margin-top: 4px;
  color: var(--app-text-muted);
}

.admin-payment-review-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 20px 28px;
  margin: 24px 0 0;
}

.admin-payment-review-fields > div {
  min-width: 0;
}

.admin-payment-review-fields dt {
  color: var(--app-text-muted);
  font-size: 12px;
}

.admin-payment-review-fields dd {
  margin: 5px 0 0;
  overflow-wrap: anywhere;
  font-size: 14px;
  font-weight: 600;
}

@media (max-width: 600px) {
  .admin-payment-review .page-heading {
    align-items: stretch;
    flex-direction: column;
  }

  .admin-payment-review-fields {
    grid-template-columns: minmax(0, 1fr);
    gap: 16px;
  }
}
</style>
