<script setup>
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'

const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
</script>

<template>
  <div class="public-preferences">
    <div class="public-languages" role="group" :aria-label="t('Language')">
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
