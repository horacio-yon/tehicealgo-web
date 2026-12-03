<script setup>
import { useLocale } from '@/core/i18n.js'
import { useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'

defineProps({ currency: { type: String, required: true } })
const { t } = useLocale()
const commercial = useCommercialCurrencyStore()
</script>

<template>
  <button
    type="button"
    class="alternate-currency"
    :aria-label="t('pricing.switchCurrency', { currency })"
    @click="commercial.select(currency)"
  >
    {{ t('pricing.availableIn', { currency }) }}
  </button>
</template>

<style scoped>
.alternate-currency {
  position: relative;
  z-index: 2;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-decoration: underline;
  text-underline-offset: 0.2em;
  cursor: pointer;
}
</style>
