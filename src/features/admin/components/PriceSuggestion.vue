<script setup>
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import InputText from 'primevue/inputtext'
import { useLocale } from '@/core/i18n.js'
import {
  formatMinorAmountForInput,
  parseMajorAmountToMinor,
  suggestedPriceMinor,
} from '../services/adminRuleCatalog.js'

const props = defineProps({
  currency: { type: String, required: true },
  separator: { type: String, required: true },
  sourceAmount: { type: String, default: '' },
  max: { type: Number, default: Number.MAX_SAFE_INTEGER },
})
const emit = defineEmits(['apply'])
const { t } = useLocale()
const manualAmount = ref('')
const rate = ref('')
const sourceCurrency = computed(() => (props.currency === 'PEN' ? 'USD' : 'PEN'))
const result = computed(() => {
  const parsed = parseMajorAmountToMinor(
    props.sourceAmount || manualAmount.value,
    sourceCurrency.value,
    props.separator,
  )
  if (!parsed.valid) return null
  const minor = suggestedPriceMinor(parsed.amountMinor, rate.value, props.currency)
  return minor > 0 && minor <= props.max
    ? formatMinorAmountForInput(minor, props.currency, props.separator)
    : null
})
</script>

<template>
  <details v-if="['PEN', 'USD'].includes(currency)" class="price-suggestion">
    <summary>{{ t('pricing.suggestion') }}</summary>
    <label v-if="!sourceAmount">
      {{ t('pricing.sourceAmount', { currency: sourceCurrency }) }}
      <InputText v-model="manualAmount" inputmode="decimal" />
    </label>
    <label>
      {{ t('pricing.manualRate') }}
      <InputText v-model="rate" inputmode="decimal" />
    </label>
    <Button
      type="button"
      size="small"
      outlined
      :label="
        result ? t('pricing.copySuggestion', { amount: result, currency }) : t('pricing.suggestion')
      "
      :disabled="!result"
      @click="emit('apply', result)"
    />
  </details>
</template>

<style scoped>
.price-suggestion {
  margin-block: 0.5rem;
}

.price-suggestion summary {
  cursor: pointer;
}

.price-suggestion label {
  display: grid;
  gap: 0.25rem;
  margin-block: 0.5rem;
}
</style>
