<script setup>
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Select from 'primevue/select'
import { useLocale } from '@/core/i18n.js'
import { localizedPublicPath } from '@/core/publicSeo.js'
import { useTheme } from '@/core/theme.js'
import {
  commercialCurrencies,
  useCommercialCurrencyStore,
} from '@/shared/stores/commercialCurrency.js'

defineProps({ mobileLanguage: { type: Boolean, default: false } })

const { t, locale, setLocale } = useLocale()
const route = useRoute()
const router = useRouter()
const { theme, toggleTheme } = useTheme()
const commercial = useCommercialCurrencyStore()
const currencyOptions = computed(() =>
  commercialCurrencies.map((code) => ({ code, label: t('public.currency.' + code) })),
)
const languageOptions = ['es', 'en'].map((code) => ({ code, label: code.toUpperCase() }))

function selectLocale(language) {
  setLocale(language)
  const page = route.meta.seoPage
  if (!page) return

  const path = localizedPublicPath(language, page)
  if (route.path !== path) {
    void router.replace({ path, query: route.query, hash: route.hash })
  }
}
</script>

<template>
  <div class="public-preferences">
    <div class="public-choice-group public-languages" role="group" :aria-label="t('Language')">
      <button
        v-for="language in ['es', 'en']"
        :key="language"
        type="button"
        :aria-pressed="locale === language"
        @click="selectLocale(language)"
      >
        {{ language.toUpperCase() }}
      </button>
    </div>
    <Select
      v-if="mobileLanguage"
      class="public-language-select"
      overlay-class="public-language-overlay"
      :aria-label="t('Language')"
      :model-value="locale"
      :options="languageOptions"
      option-label="label"
      option-value="code"
      checkmark
      @update:model-value="selectLocale"
    >
      <template #value="{ value }">
        <span class="public-language-current">
          <i class="pi pi-globe" aria-hidden="true"></i>
          <span>{{ value.toUpperCase() }}</span>
        </span>
      </template>
    </Select>
    <Select
      class="public-currency-select"
      overlay-class="public-currency-overlay"
      :aria-label="t('public.currency.current', { currency: commercial.currency })"
      :model-value="commercial.currency"
      :options="currencyOptions"
      option-label="label"
      option-value="code"
      checkmark
      @update:model-value="commercial.select"
    >
      <template #value="{ value }">{{ value }}</template>
    </Select>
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
