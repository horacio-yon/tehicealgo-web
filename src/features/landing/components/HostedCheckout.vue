<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { useRouter } from 'vue-router'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'
import PurchaseLegalNotice from './PurchaseLegalNotice.vue'
import {
  createCheckoutIdempotencyKey,
  formatPlanDisplayName,
  formatSubscriptionPaidUntil,
  uniquePlanSubscriptions,
} from '@/shared/services/checkout.js'
import { formatPrice } from '@/shared/services/catalog.js'
import {
  hostedAttempt,
  hostedAttemptByIdempotencyKey,
  hostedOption,
  hostedStorageKey,
  findTemplateAddonRecovery,
  safeHostedUrl,
  startHostedAttempt,
  clearConfirmedHostedAttempt,
} from '@/shared/services/hostedCheckout.js'
import {
  planCheckoutAttemptMatches,
  planCheckoutRecordMatches,
  readPlanCheckoutRecovery,
} from '@/shared/services/planCheckoutRecovery.js'

const props = defineProps({
  price: { type: Object, required: true },
  product: { type: String, required: true },
  templateId: { type: Number, default: null },
  projectId: { type: Number, default: null },
  purchaseKind: { type: String, default: 'template' },
  planKey: { type: String, default: null },
  planName: { type: String, default: null },
  planPriceIds: { type: Array, default: () => [] },
  action: { type: String, default: 'purchase' },
  provider: { type: String, default: null },
  subscriptions: { type: Array, default: () => [] },
  allowed: { type: Boolean, default: true },
  showPurchaseLegalNotice: { type: Boolean, default: true },
  showRenewalSummary: { type: Boolean, default: true },
  beforeStart: { type: Function, default: null },
  onOfferConflict: { type: Function, default: null },
})
const emit = defineEmits(['starting', 'lock-change', 'confirmed', 'recovery-resolved'])
const auth = useAuthStore()
const router = useRouter()
const { t, locale } = useLocale()
const busy = ref(false)
const error = ref('')
const manualReviewBlocked = ref(false)
const recoveryConflict = ref(false)
const attempt = ref(null)
const conflictingAttempt = ref(null)
const savedRecord = ref(null)
const activeStorageKey = ref(null)
const subscriptionLink = ref(null)
const matchingSubscriptions = computed(() =>
  uniquePlanSubscriptions(props.subscriptions, props.planKey),
)
const selectedSubscriptionLink = computed(() =>
  matchingSubscriptions.value.length === 1
    ? matchingSubscriptions.value[0].logical_subscription_id
    : subscriptionLink.value,
)
const selectedRenewalSubscription = computed(
  () =>
    matchingSubscriptions.value.find(
      (entry) => entry.logical_subscription_id === selectedSubscriptionLink.value,
    ) || null,
)
const renewalSummary = computed(() =>
  props.action !== 'purchase' && selectedRenewalSubscription.value
    ? renewalSubscriptionLabel(selectedRenewalSubscription.value)
    : '',
)
function renewalSubscriptionLabel(subscription) {
  const date = formatSubscriptionPaidUntil(subscription?.paid_until, locale.value)
  return date
    ? `${t('Your current plan')} · ${t('Expires {date}', { date })}`
    : t('Your current plan')
}
const option = computed(
  () => hostedOption(props.price, props.provider) || savedRecord.value?.option || null,
)
const paymentMethod = computed(() => hostedOption(props.price, props.provider)?.key || null)
const templatePurchase = computed(
  () =>
    props.product === 'template' &&
    props.action === 'purchase' &&
    props.purchaseKind === 'template',
)
const templateAddonPurchase = computed(
  () => props.product === 'template' && props.purchaseKind === 'addon',
)
const approvalUrl = computed(() =>
  safeHostedUrl(attempt.value?.approval_url, attempt.value?.provider, attempt.value?.environment),
)
const label = computed(() =>
  (attempt.value?.provider || savedRecord.value?.option?.provider || option.value?.provider) ===
  'mercadopago'
    ? 'Continue with Mercado Pago'
    : 'Continue with PayPal',
)
const buttonLabel = computed(() => {
  if (props.product === 'pass') {
    const planName = formatPlanDisplayName(props.planName || props.planKey, locale.value)
    return t(props.action === 'renew' ? 'Renew {plan}' : 'Get {plan}', { plan: planName })
  }

  return t(label.value)
})
const priceId = computed(() => Number(props.price.id || props.price.template_price_id))
const storageProvider = computed(
  () => props.provider || hostedOption(props.price)?.provider || 'default',
)
const context = computed(
  () =>
    `${auth.user?.id}:${props.product}:${props.templateId}:${props.projectId}:${props.purchaseKind}:${props.planKey || ''}:${priceId.value}:${props.action}:${storageProvider.value}:${paymentMethod.value || ''}`,
)
const storageKey = computed(() =>
  hostedStorageKey(
    auth.user?.id,
    props.product,
    props.templateId,
    props.planKey,
    priceId.value,
    props.action,
    storageProvider.value,
    props.purchaseKind,
    props.projectId,
    paymentMethod.value,
  ),
)
const legacyStorageKey = computed(() =>
  hostedStorageKey(auth.user?.id, props.product, props.templateId),
)
const storageScopePrefix = computed(() =>
  props.product === 'pass' && props.planKey
    ? `manage-template.hosted.${auth.user?.id}.pass.${props.planKey.toLowerCase()}.`
    : null,
)
let generation = 0
let disposed = false
const recoveryPending = computed(
  () => savedRecord.value?.postMayHaveStarted === true && !attempt.value?.uuid,
)
const locked = computed(
  () =>
    busy.value ||
    Boolean(attempt.value?.uuid && attempt.value?.terminal_confirmed !== true) ||
    recoveryPending.value ||
    manualReviewBlocked.value ||
    recoveryConflict.value ||
    savedRecord.value?.postMayHaveStarted === true,
)

watch(locked, (value) => emit('lock-change', value), { immediate: true })

function recoveredRecord(record, value) {
  const provider = value.provider || record.option?.provider
  const method = value.payment_method || record.method
  return {
    ...record,
    uuid: value.uuid,
    key: value.idempotency_key || record.key,
    priceId: value.price_id || value.template_price_id || record.priceId,
    planKey: value.plan_key || record.planKey || props.planKey || undefined,
    action: value.action || record.action || props.action,
    purchaseKind: value.purchase_kind || record.purchaseKind || props.purchaseKind,
    projectId: value.project_id ?? record.projectId ?? props.projectId,
    templateId: value.template_id ?? record.templateId ?? props.templateId,
    method,
    option: { provider, key: method },
    postMayHaveStarted: false,
  }
}

function recordMatchesCard(record) {
  if (templateAddonPurchase.value) {
    const hasUncertainAttempt = Boolean(record.uuid || record.postMayHaveStarted)

    return (
      record.purchaseKind === 'addon' &&
      Number(record.projectId) === Number(props.projectId) &&
      (record.templateId == null || Number(record.templateId) === Number(props.templateId)) &&
      (!record.option?.provider || record.option.provider === storageProvider.value) &&
      (hasUncertainAttempt || Number(record.priceId) === priceId.value) &&
      JSON.stringify(record.selectedAddonProductIds || []) ===
        JSON.stringify(props.price.selected_addon_product_ids || [])
    )
  }
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutRecordMatches(record, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: props.action,
      provider: storageProvider.value,
      paymentMethod: paymentMethod.value,
    })
  )
}

function attemptMatchesCard(value) {
  if (templateAddonPurchase.value) {
    return (
      value?.purchase_kind === 'addon' &&
      Number(value.project_id) === Number(props.projectId) &&
      Number(value.template_id) === Number(props.templateId) &&
      value.provider === storageProvider.value &&
      JSON.stringify(value.selected_addon_product_ids || []) ===
        JSON.stringify(props.price.selected_addon_product_ids || [])
    )
  }
  return (
    props.product !== 'pass' ||
    !props.planKey ||
    planCheckoutAttemptMatches(value, {
      planKey: props.planKey,
      priceId: priceId.value,
      action: props.action,
      provider: storageProvider.value,
      paymentMethod: paymentMethod.value,
    })
  )
}

function clearResolvedRecovery(value, keyName) {
  if (value?.terminal_confirmed !== true || value?.requires_reconciliation === true) return false

  if (keyName) sessionStorage.removeItem(keyName)
  savedRecord.value = null
  conflictingAttempt.value = null
  activeStorageKey.value = null
  recoveryConflict.value = false
  if (props.product === 'pass') emit('recovery-resolved', value)
  return true
}

function markRecoveryConflict(value, record, keyName) {
  recoveryConflict.value = true
  attempt.value = null
  conflictingAttempt.value = value?.uuid ? value : record?.uuid ? { uuid: record.uuid } : null
  if (record) savedRecord.value = record
  activeStorageKey.value = keyName
  clearResolvedRecovery(value, keyName)
  return false
}

function acceptAttempt(value, record, keyName) {
  if (!attemptMatchesCard(value)) {
    return markRecoveryConflict(value, record, keyName)
  }
  recoveryConflict.value = false
  conflictingAttempt.value = null
  const recovered = recoveredRecord(record, value)
  sessionStorage.setItem(keyName, JSON.stringify(recovered))
  savedRecord.value = recovered
  attempt.value = value
  clearConfirmedHostedAttempt(auth.user.id, props.product, value, keyName)
  if (templateAddonPurchase.value && confirmed(value)) emit('confirmed', value)
  return true
}

function confirmed(value) {
  return (
    value?.status === 'succeeded' &&
    (props.product === 'pass'
      ? value.terminal_confirmed === true
      : value.purchase_confirmed === true)
  )
}

const templatePurchaseState = computed(() => {
  if (confirmed(attempt.value)) return 'confirmed'
  if (attempt.value?.uuid) return 'attempt'
  if (manualReviewBlocked.value) return 'review'
  if (recoveryPending.value && !busy.value) return 'recovery'
  return 'ready'
})

async function check() {
  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  const record = savedRecord.value
  const uuid = attempt.value?.uuid || conflictingAttempt.value?.uuid
  if (busy.value) return
  if (!uuid && !record?.postMayHaveStarted) return
  busy.value = true
  try {
    if (!uuid) {
      const result = await hostedAttemptByIdempotencyKey(
        props.product,
        props.templateId,
        record.key,
        { purchaseKind: props.purchaseKind, projectId: props.projectId },
      )
      if (disposed || generation !== current || originalContext !== context.value) return
      if (result?.found === true && result.attempt?.uuid) {
        acceptAttempt(result.attempt, record, keyName)
      } else if (result?.found === false) {
        if (recoveryConflict.value) {
          sessionStorage.removeItem(keyName)
          savedRecord.value = null
          conflictingAttempt.value = null
          recoveryConflict.value = false
          if (props.product === 'pass') emit('recovery-resolved', null)
          return
        }
        const safeToStart = { ...record, postMayHaveStarted: false }
        sessionStorage.setItem(keyName, JSON.stringify(safeToStart))
        savedRecord.value = safeToStart
      } else {
        throw new Error('The checkout status could not be verified.')
      }
    } else {
      const value = await hostedAttempt(props.product, uuid)
      if (!disposed && generation === current && originalContext === context.value) {
        acceptAttempt(value, record, keyName)
      }
    }
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value)
      error.value = recoveryConflict.value ? '' : failure.message
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

async function recoverByKey(record, keyName, current, originalContext) {
  const result = await hostedAttemptByIdempotencyKey(props.product, props.templateId, record.key, {
    purchaseKind: props.purchaseKind,
    projectId: props.projectId,
  })
  if (disposed || generation !== current || originalContext !== context.value) return null
  if (result?.found === true && result.attempt?.uuid) {
    if (!acceptAttempt(result.attempt, record, keyName)) {
      throw new Error('pricing.paymentRecoveryMismatch')
    }
    return result
  }
  if (result?.found === false) {
    const safeToStart = { ...record, postMayHaveStarted: false }
    sessionStorage.setItem(keyName, JSON.stringify(safeToStart))
    savedRecord.value = safeToStart
    return result
  }
  throw new Error('The checkout status could not be verified.')
}

async function sendHostedStart(record, keyName, current, originalContext) {
  const sending = { ...record, postMayHaveStarted: true }
  try {
    sessionStorage.setItem(keyName, JSON.stringify(sending))
    savedRecord.value = sending
    if (attempt.value?.uuid) {
      attempt.value = { ...attempt.value, preference_retry_available: false }
    }
    const value = await startHostedAttempt({
      product: props.product,
      templateId: props.templateId,
      priceId: record.priceId,
      key: record.key,
      method: record.method,
      offerVersion: record.offerVersion,
      selectedAddonProductIds: record.selectedAddonProductIds || [],
      retryExisting: Boolean(record.uuid),
      action: record.action,
      subscriptionLink: record.subscriptionLink,
      purchaseKind: props.purchaseKind,
      projectId: props.projectId,
    })
    if (disposed || generation !== current || originalContext !== context.value) return
    if (
      typeof value?.uuid !== 'string' ||
      (attempt.value?.uuid && value.uuid !== attempt.value.uuid)
    ) {
      throw new Error('The server returned a different checkout attempt.')
    }
    if (!attemptMatchesCard(value)) {
      recoveryConflict.value = true
      throw new Error('pricing.paymentRecoveryMismatch')
    }
    const saved = recoveredRecord(record, value)
    sessionStorage.setItem(keyName, JSON.stringify(saved))
    savedRecord.value = saved
    attempt.value = value
    clearConfirmedHostedAttempt(auth.user.id, props.product, value, keyName)
    if (templateAddonPurchase.value && confirmed(value)) emit('confirmed', value)
  } catch (failure) {
    if (disposed || generation !== current || originalContext !== context.value) return
    if (failure.status === 409 && failure.data?.manual_review_required === true) {
      manualReviewBlocked.value = true
      error.value = ''
      return
    }
    if (failure.status === 409 && !record.uuid) {
      sessionStorage.removeItem(keyName)
      savedRecord.value = null
      if (props.onOfferConflict) await props.onOfferConflict()
      else
        error.value =
          props.product === 'template' ? 'gift.detail.offerChanged' : 'pricing.planOfferChanged'
      return
    }
    try {
      await recoverByKey(sending, keyName, current, originalContext)
    } catch {
      // Keep the uncertain marker so neither this screen nor a reload can send again.
    }
    if (!disposed && generation === current && originalContext === context.value)
      error.value = recoveryConflict.value ? '' : failure.message
  }
}

async function start() {
  if (!auth.user)
    return router.push({ path: '/login', query: { redirect: router.currentRoute.value.fullPath } })
  if (
    !option.value ||
    busy.value ||
    manualReviewBlocked.value ||
    recoveryConflict.value ||
    !props.allowed ||
    (props.action !== 'purchase' && !selectedSubscriptionLink.value && !savedRecord.value)
  )
    return
  if (attempt.value?.uuid) return check()
  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  emit('starting')
  busy.value = true
  error.value = ''
  try {
    const saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
    if (saved && !recordMatchesCard(saved)) {
      recoveryConflict.value = true
      return
    }
    let record = saved || {
      priceId: priceId.value,
      templateId: props.templateId,
      planKey: props.planKey || undefined,
      method: option.value.key,
      key: createCheckoutIdempotencyKey(),
      action: props.action,
      subscriptionLink: selectedSubscriptionLink.value,
      option: option.value,
      offerVersion: props.price.offer_version,
      selectedAddonProductIds: props.price.selected_addon_product_ids || [],
      purchaseKind: props.purchaseKind,
      projectId: props.projectId,
    }
    if (record.uuid) {
      const value = await hostedAttempt(props.product, record.uuid)
      if (disposed || generation !== current || originalContext !== context.value) return
      acceptAttempt(value, record, keyName)
      return
    }
    if (record.postMayHaveStarted) {
      const result = await recoverByKey(record, keyName, current, originalContext)
      if (result?.found !== false) return
    }
    if (props.product === 'template') {
      const offer =
        templateAddonPurchase.value && !props.beforeStart
          ? props.price
          : await props.beforeStart?.(props.price)
      if (!offer || disposed || generation !== current || originalContext !== context.value) return
      const method = hostedOption(offer, props.provider)
      if (!method) return
      const sameQuote =
        record.priceId === priceId.value &&
        record.offerVersion === offer.offer_version &&
        record.method === method.key &&
        JSON.stringify(record.selectedAddonProductIds || []) ===
          JSON.stringify(offer.selected_addon_product_ids || []) &&
        record.purchaseKind === props.purchaseKind &&
        Number(record.projectId) === Number(props.projectId)
      record = {
        ...record,
        priceId: priceId.value,
        planKey: props.planKey || undefined,
        method: method.key,
        option: method,
        key: sameQuote || !saved ? record.key : createCheckoutIdempotencyKey(),
        offerVersion: offer.offer_version,
        selectedAddonProductIds: offer.selected_addon_product_ids || [],
        purchaseKind: props.purchaseKind,
        projectId: props.projectId,
      }
    } else if (saved && !record.postMayHaveStarted) {
      const sameQuote =
        record.priceId === priceId.value &&
        record.offerVersion === props.price.offer_version &&
        record.method === option.value.key &&
        record.action === props.action &&
        record.subscriptionLink === selectedSubscriptionLink.value &&
        JSON.stringify(record.selectedAddonProductIds || []) ===
          JSON.stringify(props.price.selected_addon_product_ids || [])
      if (!sameQuote) {
        record = {
          priceId: priceId.value,
          planKey: props.planKey || undefined,
          offerVersion: props.price.offer_version,
          method: option.value.key,
          option: option.value,
          key: createCheckoutIdempotencyKey(),
          action: props.action,
          subscriptionLink: selectedSubscriptionLink.value,
          selectedAddonProductIds: props.price.selected_addon_product_ids || [],
        }
      }
    }
    await sendHostedStart(record, keyName, current, originalContext)
  } catch (failure) {
    if (!disposed && generation === current && originalContext === context.value)
      error.value = failure.message
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

async function retryHostedStart() {
  if (!attempt.value?.uuid || attempt.value.preference_retry_available !== true || busy.value)
    return
  const record = savedRecord.value
  if (!record?.key || record.uuid !== attempt.value.uuid) return
  const current = generation
  const originalContext = context.value
  const keyName = activeStorageKey.value || storageKey.value
  busy.value = true
  error.value = ''
  try {
    await sendHostedStart(record, keyName, current, originalContext)
  } finally {
    if (!disposed && generation === current && originalContext === context.value) busy.value = false
  }
}

watch(
  context,
  () => {
    generation++
    attempt.value = null
    savedRecord.value = null
    activeStorageKey.value = null
    error.value = ''
    manualReviewBlocked.value = false
    recoveryConflict.value = false
    conflictingAttempt.value = null
    busy.value = false
    subscriptionLink.value =
      matchingSubscriptions.value.length === 1
        ? matchingSubscriptions.value[0].logical_subscription_id
        : null
    if (!auth.user) return
    try {
      let saved
      let keyName = storageKey.value
      if (props.product === 'pass' && props.planKey) {
        const recovery = readPlanCheckoutRecovery({
          storage: sessionStorage,
          scopedKey: storageKey.value,
          legacyKey: legacyStorageKey.value,
          scopePrefix: storageScopePrefix.value,
          scopePrefixes: props.planKey
            ? [`manage-template.yape.${auth.user?.id}.pass.${props.planKey.toLowerCase()}.`]
            : [],
          planKey: props.planKey,
          planPriceIds: props.planPriceIds,
          priceId: priceId.value,
          action: props.action,
          provider: storageProvider.value,
          paymentMethod: paymentMethod.value,
        })
        if (recovery.blocked) {
          keyName = recovery.storageKey || recovery.conflictKey || storageKey.value
          saved = recovery.record
          activeStorageKey.value = keyName
          markRecoveryConflict(null, saved, keyName)
          if (saved?.uuid || saved?.postMayHaveStarted) void check()
          return
        }
        keyName = recovery.storageKey || storageKey.value
        saved = recovery.record
      } else {
        if (templateAddonPurchase.value) {
          const recovery = findTemplateAddonRecovery({
            storage: sessionStorage,
            namespace: 'hosted',
            userId: auth.user.id,
            templateId: props.templateId,
            projectId: props.projectId,
            currentKey: keyName,
            provider: storageProvider.value,
            selectedAddonProductIds: props.price.selected_addon_product_ids || [],
          })
          if (recovery) {
            keyName = recovery.key
            saved = recovery.record
          }
        } else {
          saved = JSON.parse(sessionStorage.getItem(keyName) || 'null')
        }
      }
      activeStorageKey.value = keyName
      if (saved && !recordMatchesCard(saved)) {
        markRecoveryConflict(null, saved, keyName)
        if (saved.uuid || saved.postMayHaveStarted) void check()
        return
      }
      if (saved) savedRecord.value = saved
      if (saved?.uuid) {
        attempt.value = { uuid: saved.uuid }
        void check()
      }
    } catch {
      /* The start action reports unavailable storage before sending anything. */
    }
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  disposed = true
  generation++
})
</script>

<template>
  <div
    v-if="option"
    class="hosted-checkout"
    :class="{ 'hosted-checkout--template-purchase': templatePurchase }"
    :aria-busy="busy"
  >
    <strong v-if="attempt?.amount_minor && !templatePurchase">{{
      formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US')
    }}</strong>
    <label v-if="action !== 'purchase' && matchingSubscriptions.length > 1">
      {{ t('Choose a subscription to renew.') }}
      <select v-model="subscriptionLink" :disabled="busy || Boolean(attempt)">
        <option :value="null" disabled>{{ t('Choose a subscription to renew.') }}</option>
        <option
          v-for="link in matchingSubscriptions"
          :key="link.logical_subscription_id"
          :value="link.logical_subscription_id"
        >
          {{ renewalSubscriptionLabel(link) }}
        </option>
      </select>
    </label>
    <p v-if="showRenewalSummary && renewalSummary" class="renewal-current-plan">
      <i class="pi pi-calendar" aria-hidden="true"></i>
      <span>{{ renewalSummary }}</span>
    </p>
    <Message v-if="error" severity="error" :closable="false">{{ t(error) }}</Message>
    <div
      :key="templatePurchase ? templatePurchaseState : 'shared-checkout-state'"
      :class="
        templatePurchase
          ? [
              'hosted-checkout__template-action',
              `hosted-checkout__template-action--${templatePurchaseState}`,
            ]
          : 'hosted-checkout__state-content'
      "
    >
      <Message v-if="confirmed(attempt)" severity="success" :closable="false" role="status">
        {{
          t(
            templateAddonPurchase
              ? 'Your custom music add-on is active.'
              : 'Your payment is confirmed and your access period is active.',
          )
        }}
        <strong
          v-if="templatePurchase && attempt?.amount_minor"
          class="hosted-checkout__template-amount"
        >
          {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
        </strong>
      </Message>
      <RouterLink
        v-if="confirmed(attempt)"
        :to="
          templateAddonPurchase
            ? `/editor/projects/${projectId}`
            : product === 'template'
              ? '/dashboard/purchases'
              : '/dashboard/subscription'
        "
        :class="templatePurchase ? 'hosted-checkout__template-link' : undefined"
        >{{
          t(
            templateAddonPurchase
              ? 'Return to the editor'
              : product === 'template'
                ? 'Go to My purchases'
                : 'View subscription',
          )
        }}</RouterLink
      >
      <template v-else-if="attempt?.uuid">
        <p v-if="approvalUrl" class="hosted-checkout__next-step" role="status">
          {{ t('Your checkout is ready. Complete your payment on the next page.') }}
          <strong
            v-if="templatePurchase && attempt?.amount_minor"
            class="hosted-checkout__template-amount"
          >
            {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
          </strong>
        </p>
        <Message v-else severity="info" :closable="false" role="status">
          {{
            t(
              attempt.manual_review_required || attempt.status === 'review'
                ? 'This payment needs manual review before access can be granted.'
                : attempt.preference_retry_available === true
                  ? 'The payment page was not created. You can safely retry the same attempt.'
                  : 'Payment is pending confirmation from the provider.',
            )
          }}
          <strong
            v-if="templatePurchase && attempt?.amount_minor"
            class="hosted-checkout__template-amount"
          >
            {{ formatPrice(attempt, locale === 'es' ? 'es-PE' : 'en-US') }}
          </strong>
        </Message>
        <div
          :class="
            templatePurchase ? 'hosted-checkout__template-actions' : 'hosted-checkout__action-group'
          "
        >
          <Button
            v-if="approvalUrl"
            as="a"
            :href="approvalUrl"
            :label="buttonLabel"
            icon="pi pi-arrow-up-right"
            icon-pos="right"
            :class="
              templatePurchase ? 'hosted-checkout__template-continue' : 'hosted-checkout__continue'
            "
          />
          <Button
            :label="t('Check payment status')"
            :text="!!approvalUrl"
            :loading="busy"
            @click="check"
          />
          <Button
            v-if="attempt.preference_retry_available === true"
            :label="t('Retry the same attempt')"
            :loading="busy"
            :disabled="busy"
            @click="retryHostedStart"
          />
        </div>
      </template>
      <Message v-else-if="manualReviewBlocked" severity="warn" :closable="false" role="status">
        {{ t('This payment needs manual review before access can be granted.') }}
      </Message>
      <Message v-else-if="recoveryConflict" severity="warn" :closable="false" role="status">
        {{ t('pricing.paymentRecoveryMismatch') }}
      </Message>
      <Button
        v-if="recoveryConflict && (conflictingAttempt?.uuid || savedRecord?.postMayHaveStarted)"
        :label="t('Check payment status')"
        :loading="busy"
        :disabled="busy"
        @click="check"
      />
      <template v-else-if="recoveryPending && !busy">
        <Message severity="info" :closable="false" role="status">
          {{
            t('The payment request may still be processing. Check its status before trying again.')
          }}
        </Message>
        <div
          :class="
            templatePurchase ? 'hosted-checkout__template-actions' : 'hosted-checkout__action-group'
          "
        >
          <Button :label="t('Check payment status')" :loading="busy" @click="check" />
        </div>
      </template>
      <Button
        v-else-if="allowed && (product !== 'template' || beforeStart || templateAddonPurchase)"
        :label="buttonLabel"
        :loading="busy"
        :disabled="
          busy || !allowed || (action !== 'purchase' && !selectedSubscriptionLink && !savedRecord)
        "
        @click="start"
      />
    </div>
    <PurchaseLegalNotice v-if="product === 'pass' && showPurchaseLegalNotice" kind="plan" />
  </div>
</template>

<style scoped>
.hosted-checkout {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.75rem;
  max-width: 100%;
}
.hosted-checkout--template-purchase {
  width: 100%;
  --hosted-checkout-state-duration: 160ms;
}
.hosted-checkout__state-content,
.hosted-checkout__action-group {
  display: contents;
}
.renewal-current-plan {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  color: var(--public-muted, inherit);
  font-size: 11px;
  line-height: 1.35;
}
.renewal-current-plan i {
  flex: 0 0 auto;
  color: var(--public-accent, currentColor);
  font-size: 12px;
}
.hosted-checkout__template-action {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  align-content: center;
  gap: 8px 12px;
  width: 100%;
  animation: hosted-checkout-state-in var(--hosted-checkout-state-duration, 160ms) ease both;
}
.hosted-checkout__template-action > .p-message,
.hosted-checkout__template-action > .hosted-checkout__next-step {
  flex: 1 1 12rem;
  max-width: none;
  margin: 0;
}
.hosted-checkout__template-action--ready > .p-button {
  width: 100%;
  min-height: 50px;
}
.hosted-checkout__template-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  max-width: 100%;
}
.hosted-checkout__template-continue {
  min-height: 44px;
  white-space: normal;
}
.hosted-checkout__template-link {
  color: var(--public-accent);
  font-weight: 600;
  text-underline-offset: 3px;
}
@keyframes hosted-checkout-state-in {
  from {
    opacity: 0;
    transform: translateY(4px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}
.hosted-checkout label {
  display: grid;
  gap: 0.5rem;
  max-width: 100%;
}
.hosted-checkout select {
  max-width: 100%;
}
.hosted-checkout__next-step {
  margin: 0;
}
.hosted-checkout__continue {
  width: 100%;
  min-height: 44px;
  text-align: center;
}
@media (prefers-reduced-motion: reduce) {
  .hosted-checkout--template-purchase {
    --hosted-checkout-state-duration: 0ms;
  }

  .hosted-checkout__template-action {
    animation: none;
  }
}
</style>
