<script setup>
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import {
  commercialCurrencies,
  useCommercialCurrencyStore,
} from '@/shared/stores/commercialCurrency.js'

const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const commercial = useCommercialCurrencyStore()
</script>

<template>
  <div class="public-preferences">
    <div class="public-choice-group public-languages" role="group" :aria-label="t('Language')">
      <button
        v-for="language in ['es', 'en']"
        :key="language"
        type="button"
        :aria-pressed="locale === language"
        @click="setLocale(language)"
      >
        {{ language.toUpperCase() }}
      </button>
    </div>
    <div class="public-choice-group public-currencies" role="group" :aria-label="t('Currency')">
      <button
        v-for="currency in commercialCurrencies"
        :key="currency"
        type="button"
        :aria-pressed="commercial.currency === currency"
        @click="commercial.select(currency)"
      >
        {{ currency }}
      </button>
    </div>
    <button
      class="public-theme"
      type="button"
      :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
      @click="toggleTheme"
    >
      <span class="public-theme-glyphs" :data-current-theme="theme" aria-hidden="true">
        <i class="pi pi-moon"></i>
        <i class="pi pi-sun"></i>
      </span>
    </button>
  </div>
</template>
