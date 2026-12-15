<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import HostedCheckout from '@/features/landing/components/HostedCheckout.vue'
import MercadoPagoYapeCheckout from '@/features/landing/components/MercadoPagoYapeCheckout.vue'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import { useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import { hostedOption } from '@/shared/services/hostedCheckout.js'
import { yapeOption } from '@/shared/services/yapeCheckout.js'
import { workspaceService } from '@/shared/services/workspace.js'

const props = defineProps({
  projectId: { type: Number, required: true },
  templateId: { type: Number, required: true },
})
const emit = defineEmits(['confirmed', 'availability'])
const { t, locale } = useLocale()
const commercialCurrency = useCommercialCurrencyStore()
const loading = ref(false)
const error = ref('')
const eligible = ref(false)
const offers = ref([])
let requestSequence = 0
const selectedMethod = ref('')
const currencies = computed(() => [...new Set(offers.value.map((offer) => offer.currency))])
const selectedCurrency = computed(() =>
  currencies.value.includes(commercialCurrency.currency)
    ? commercialCurrency.currency
    : currencies.value[0] || commercialCurrency.currency,
)
const offer = computed(
  () => offers.value.find((entry) => entry.currency === selectedCurrency.value) || null,
)
const methods = computed(() => {
  if (!offer.value) return []
  const choices = []
  const hosted = hostedOption(offer.value)
  if (hosted) choices.push({ key: hosted.key, provider: hosted.provider, kind: 'hosted' })
  const yape = yapeOption(offer.value)
  if (yape) choices.push({ key: yape.key, provider: yape.provider, kind: 'yape' })
  return choices
})
const activeMethod = computed(
  () =>
    methods.value.find((entry) => entry.key === selectedMethod.value) || methods.value[0] || null,
)
const paymentLabel = (method) =>
  method.key === 'yape'
    ? t('Pay with Yape')
    : method.provider === 'paypal'
      ? t('Continue with PayPal')
      : t('Continue with Mercado Pago')

async function load({ preserve = false } = {}) {
  const sequence = ++requestSequence
  loading.value = true
  error.value = ''
  if (!preserve) {
    eligible.value = false
    offers.value = []
    selectedMethod.value = ''
  }
  emit('availability', { loading: true, eligible: eligible.value, error: false })
  try {
    const response = await workspaceService.musicAddon(props.projectId)
    if (sequence !== requestSequence) return
    eligible.value = response.eligible === true
    offers.value = eligible.value && Array.isArray(response.offers) ? response.offers : []
    if (!eligible.value) selectedMethod.value = ''
    emit('availability', { loading: false, eligible: eligible.value, error: false })
  } catch (failure) {
    if (sequence === requestSequence) {
      error.value = preserve
        ? 'We could not confirm the current music add-on price. The displayed amount may be outdated; retry the quote before paying.'
        : failure.message
      emit('availability', { loading: false, eligible: eligible.value, error: true })
    }
  } finally {
    if (sequence === requestSequence) loading.value = false
  }
}

async function refreshOffer() {
  await load({ preserve: true })
  return error.value ? null : offer.value
}

watch(
  () => props.projectId,
  () => load(),
  { immediate: true },
)
onBeforeUnmount(() => {
  requestSequence++
})

watch(
  () => [offer.value?.template_price_id, methods.value.map((method) => method.key).join(',')],
  () => {
    if (!methods.value.some((method) => method.key === selectedMethod.value)) {
      selectedMethod.value = methods.value[0]?.key || ''
    }
  },
  { immediate: true },
)
</script>

<template>
  <section
    v-if="loading || error || eligible"
    class="project-music-addon"
    aria-live="polite"
    :aria-busy="loading"
  >
    <h4>{{ t('Get customizable music') }}</h4>
    <p>{{ t('Buy the music add-on for this project to upload your own MP3.') }}</p>
    <p v-if="loading" role="status">{{ t('Loading music add-on options…') }}</p>
    <Message
      v-if="error && activeMethod?.kind !== 'yape'"
      severity="error"
      :closable="false"
      role="alert"
    >
      {{ t(error) }}
    </Message>
    <Button
      v-if="error && activeMethod?.kind !== 'yape'"
      :label="t('Retry quote')"
      :disabled="loading"
      data-testid="music-addon-retry-quote"
      text
      @click="refreshOffer"
    />
    <template v-if="eligible && offer">
      <label v-if="currencies.length > 1" class="project-music-addon__field">
        <span>{{ t('Currency') }}</span>
        <select
          :value="selectedCurrency"
          :aria-label="t('Currency')"
          :disabled="loading || Boolean(error)"
          @change="commercialCurrency.select($event.target.value)"
        >
          <option v-for="currency in currencies" :key="currency" :value="currency">
            {{ currency }}
          </option>
        </select>
      </label>
      <p class="project-music-addon__price">
        {{ formatPrice(offer, locale === 'es' ? 'es-PE' : 'en-US') }}
      </p>
      <label v-if="methods.length > 1" class="project-music-addon__field">
        <span>{{ t('Payment method') }}</span>
        <select
          v-model="selectedMethod"
          :aria-label="t('Payment method')"
          :disabled="loading || Boolean(error)"
        >
          <option v-for="method in methods" :key="method.key" :value="method.key">
            {{ paymentLabel(method) }}
          </option>
        </select>
      </label>
      <HostedCheckout
        v-if="activeMethod?.kind === 'hosted'"
        :key="`music-addon-${projectId}-${offer.template_price_id}-${activeMethod.provider}`"
        :price="offer"
        product="template"
        :template-id="templateId"
        :project-id="projectId"
        purchase-kind="addon"
        :provider="activeMethod.provider"
        :allowed="!loading && !error"
        :show-purchase-legal-notice="false"
        :show-renewal-summary="false"
        :before-start="refreshOffer"
        :on-offer-conflict="refreshOffer"
        @confirmed="emit('confirmed', $event)"
      />
      <MercadoPagoYapeCheckout
        v-else-if="activeMethod?.kind === 'yape'"
        :key="`music-addon-${projectId}-${offer.template_price_id}-yape`"
        :price="offer"
        product="template"
        :template-id="templateId"
        :project-id="projectId"
        purchase-kind="addon"
        :allowed="!loading && !error"
        :before-start="refreshOffer"
        :on-offer-conflict="refreshOffer"
        @confirmed="emit('confirmed', $event)"
      />
      <Message v-else severity="warn" :closable="false" role="status">
        {{ t('No payment method is currently available for this add-on.') }}
      </Message>
    </template>
    <Message v-else-if="!loading && eligible" severity="warn" :closable="false" role="status">
      {{ t('No payment method is currently available for this add-on.') }}
      <Button :label="t('Refresh options')" text @click="refreshOffer" />
    </Message>
  </section>
</template>
