<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import HostedCheckout from '@/features/landing/components/HostedCheckout.vue'
import MercadoPagoYapeCheckout from '@/features/landing/components/MercadoPagoYapeCheckout.vue'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import { hostedOption } from '@/shared/services/hostedCheckout.js'
import { yapeOption } from '@/shared/services/yapeCheckout.js'
import { useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import { workspaceService } from '@/shared/services/workspace.js'

const props = defineProps({
  projectId: { type: Number, required: true },
  templateId: { type: Number, required: true },
  usage: { type: Object, default: () => ({}) },
  refreshToken: { type: Number, default: 0 },
})
const emit = defineEmits(['confirmed'])
const { t, locale } = useLocale()
const currency = useCommercialCurrencyStore()
const loading = ref(false)
const error = ref('')
const offers = ref([])
const pendingExtensions = ref(0)
const pendingCheckoutKeys = ref(new Set())
const selectedMethods = ref({})
let requestSequence = 0
let lastProjectId = null

const productKeys = ['publication_extension_30d', 'project_capacity_2_images_20_mib']
const sections = computed(() =>
  productKeys
    .map((key) => {
      const candidates = offers.value.filter((offer) => offer.key === key)
      const offer =
        candidates.find((entry) => entry.currency === currency.currency) || candidates[0]
      const methods = offer ? paymentMethods(offer) : []
      const method = methods.find((entry) => entry.key === selectedMethods.value[key]) || methods[0]

      return { key, candidates, offer, methods, method }
    })
    .filter((section) => section.offer),
)

function paymentMethods(offer) {
  const methods = []
  const hosted = hostedOption(offer)
  if (hosted) methods.push({ ...hosted, kind: 'hosted' })
  const yape = yapeOption(offer)
  if (yape) methods.push({ ...yape, kind: 'yape' })

  return methods
}

function labelFor(key) {
  return key === 'publication_extension_30d'
    ? t('Extend publication by 30 days')
    : t('Add 2 images and 20 MiB of storage')
}

function benefitFor(key) {
  return key === 'publication_extension_30d'
    ? t('One-time purchase for this project. It does not change your plan or storage allowance.')
    : t('Each purchase adds 2 images and 20 MiB to this project. It does not extend publication.')
}

function methodLabel(method) {
  return method.key === 'yape'
    ? t('Pay with Yape')
    : method.provider === 'paypal'
      ? t('Continue with PayPal')
      : t('Continue with Mercado Pago')
}

function selectMethod(key, value) {
  selectedMethods.value[key] = value
}

function expiryLabel(timestamp) {
  if (!timestamp) return ''
  const formatted = new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(new Date(timestamp))

  return Date.parse(timestamp) <= Date.now()
    ? t('Publication expired at {date} UTC', { date: formatted })
    : t('Current publication expiry: {date} UTC', { date: formatted })
}

async function load({ preserve = false } = {}) {
  const sequence = ++requestSequence
  loading.value = true
  error.value = ''
  if (!preserve) offers.value = []
  try {
    const response = await workspaceService.projectAddons(props.projectId)
    if (sequence !== requestSequence) return
    const refreshedOffers = Array.isArray(response.offers) ? response.offers : []
    const preservedPendingOffers = offers.value.filter((offer) =>
      pendingCheckoutKeys.value.has(offer.key),
    )
    offers.value = [
      ...refreshedOffers.filter((offer) => !pendingCheckoutKeys.value.has(offer.key)),
      ...preservedPendingOffers,
    ]
    pendingExtensions.value = Math.max(0, Number(response.pending_publication_extensions) || 0)
    for (const section of sections.value) {
      if (!section.methods.some((method) => method.key === selectedMethods.value[section.key])) {
        selectedMethods.value[section.key] = section.methods[0]?.key || ''
      }
    }
  } catch (failure) {
    if (sequence === requestSequence) error.value = failure.message
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

function setCheckoutPending(key, pending) {
  const wasPending = pendingCheckoutKeys.value.has(key)
  const next = new Set(pendingCheckoutKeys.value)
  if (pending) next.add(key)
  else next.delete(key)
  pendingCheckoutKeys.value = next
  if (wasPending && !pending) void load({ preserve: true })
}

async function refreshOffer(key) {
  await load({ preserve: true })
  return sections.value.find((section) => section.key === key)?.offer || null
}

async function confirmed(value) {
  await load()
  emit('confirmed', value)
}

watch(
  () => [
    props.projectId,
    props.usage?.images?.remaining,
    props.usage?.project_storage?.remaining_bytes,
    props.refreshToken,
  ],
  ([projectId]) => {
    const preserve = Number(lastProjectId) === Number(projectId)
    if (!preserve) pendingCheckoutKeys.value = new Set()
    lastProjectId = projectId
    void load({ preserve })
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  requestSequence++
})
</script>

<template>
  <section
    v-if="loading || error || sections.length || pendingExtensions"
    class="project-addon-offers"
    aria-live="polite"
    :aria-busy="loading"
    :aria-label="t('Project add-ons')"
  >
    <h3>{{ t('Project add-ons') }}</h3>
    <p v-if="loading" role="status">{{ t('Loading project add-ons…') }}</p>
    <Message v-if="error" severity="error" :closable="false" role="alert">
      {{ t(error) }}
    </Message>
    <Button v-if="error" :label="t('Retry quote')" text :disabled="loading" @click="load" />
    <Message v-if="pendingExtensions" severity="info" :closable="false" role="status">
      {{
        t(
          'Pending publication extensions: {count}. They will apply after you publish this project again with a finite expiry.',
          {
            count: pendingExtensions,
          },
        )
      }}
    </Message>

    <article v-for="section in sections" :key="section.key" class="project-addon-offers__card">
      <div class="project-addon-offers__copy">
        <h4>{{ labelFor(section.key) }}</h4>
        <p>{{ benefitFor(section.key) }}</p>
        <small
          v-if="section.key === 'publication_extension_30d' && section.offer.publication_expires_at"
        >
          {{ expiryLabel(section.offer.publication_expires_at) }}
        </small>
      </div>
      <div class="project-addon-offers__checkout">
        <label v-if="section.candidates.length > 1" class="project-addon-offers__field">
          <span>{{ t('Currency') }}</span>
          <select
            :value="section.offer.currency"
            :aria-label="t('Currency')"
            :disabled="loading"
            @change="currency.select($event.target.value)"
          >
            <option
              v-for="entry in section.candidates"
              :key="entry.currency"
              :value="entry.currency"
            >
              {{ entry.currency }}
            </option>
          </select>
        </label>
        <strong class="project-addon-offers__price">
          {{ formatPrice(section.offer, locale === 'es' ? 'es-PE' : 'en-US') }}
        </strong>
        <label v-if="section.methods.length > 1" class="project-addon-offers__field">
          <span>{{ t('Payment method') }}</span>
          <select
            :value="section.method?.key"
            :aria-label="t('Payment method')"
            :disabled="loading || Boolean(error)"
            @change="selectMethod(section.key, $event.target.value)"
          >
            <option v-for="method in section.methods" :key="method.key" :value="method.key">
              {{ methodLabel(method) }}
            </option>
          </select>
        </label>
        <HostedCheckout
          v-if="section.method?.kind === 'hosted'"
          :key="`${section.key}-${projectId}-${section.offer.individual_product_price_id}-${section.method.provider}`"
          :price="section.offer"
          product="template"
          :template-id="templateId"
          :project-id="projectId"
          :project-addon-product-key="section.key"
          purchase-kind="addon"
          :provider="section.method.provider"
          :allowed="!loading && !error"
          :show-purchase-legal-notice="false"
          :show-renewal-summary="false"
          :before-start="() => refreshOffer(section.key)"
          :on-offer-conflict="() => refreshOffer(section.key)"
          @lock-change="(value) => setCheckoutPending(section.key, value)"
          @confirmed="confirmed"
        />
        <MercadoPagoYapeCheckout
          v-else-if="section.method?.kind === 'yape'"
          :key="`${section.key}-${projectId}-${section.offer.individual_product_price_id}-yape`"
          :price="section.offer"
          product="template"
          :template-id="templateId"
          :project-id="projectId"
          :project-addon-product-key="section.key"
          purchase-kind="addon"
          :allowed="!loading && !error"
          :before-start="() => refreshOffer(section.key)"
          :on-offer-conflict="() => refreshOffer(section.key)"
          @selection-locked="setCheckoutPending(section.key, true)"
          @selection-unlocked="setCheckoutPending(section.key, false)"
          @confirmed="confirmed"
        />
        <Message v-else severity="warn" :closable="false" role="status">
          {{ t('No payment method is currently available for this add-on.') }}
        </Message>
      </div>
    </article>
  </section>
</template>

<style scoped>
.project-addon-offers {
  display: grid;
  gap: 10px;
  min-width: 0;
  margin: 16px 18px 0;
  padding: 14px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 10px;
  background: var(--p-content-background);
  box-sizing: border-box;
}

.project-addon-offers h3,
.project-addon-offers h4,
.project-addon-offers p {
  margin: 0;
}

.project-addon-offers h3 {
  font-size: 14px;
  font-weight: 650;
}

.project-addon-offers__card {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
  min-width: 0;
  padding: 12px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 8px;
  background: var(--app-info-background);
}

.project-addon-offers__copy,
.project-addon-offers__checkout {
  display: grid;
  align-content: start;
  gap: 7px;
  min-width: 0;
}

.project-addon-offers__checkout :deep(.hosted-checkout),
.project-addon-offers__checkout :deep(.hosted-checkout button),
.project-addon-offers__checkout :deep(.mercado-pago-yape-checkout),
.project-addon-offers__checkout :deep(.mercado-pago-yape-checkout button) {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
}

.project-addon-offers__copy h4,
.project-addon-offers__price {
  font-size: 13px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.project-addon-offers__copy p,
.project-addon-offers__copy small {
  color: var(--p-text-muted-color);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.project-addon-offers__field {
  display: grid;
  gap: 4px;
  min-width: 0;
  color: var(--p-text-muted-color);
  font-size: 12px;
}

.project-addon-offers__field select {
  width: 100%;
  min-height: 34px;
  padding: 5px 8px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 6px;
  color: var(--p-text-color);
  background: var(--p-content-background);
}

@media (max-width: 720px) {
  .project-addon-offers__card {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
