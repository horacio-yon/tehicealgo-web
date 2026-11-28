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
      <i :class="['pi', theme === 'dark' ? 'pi-sun' : 'pi-moon']" aria-hidden="true"></i>
    </button>
  </div>
</template>
