<script setup>
import { useRoute } from 'vue-router'
import { useLocale } from '../i18n.js'
import { useTheme } from '../theme.js'

defineProps({ plansAvailable: { type: Boolean, required: true } })
const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const route = useRoute()
</script>

<template>
  <header class="public-header public-container">
    <RouterLink class="public-brand" to="/" aria-label="Manage Template">
      <span class="public-logo" aria-hidden="true">m<span>✳</span></span>
      <span aria-hidden="true">manage<br /><b>template</b></span>
    </RouterLink>
    <nav class="public-links" :aria-label="t('Navigation')">
      <RouterLink to="/catalog">{{ t('Collection') }}</RouterLink>
      <a
        href="/#how"
        :aria-current="route.path === '/' && route.hash === '#how' ? 'location' : undefined"
      >
        {{ t('gifts.how') }}
      </a>
      <RouterLink v-if="plansAvailable" to="/pricing">{{ t('Plans') }}</RouterLink>
    </nav>
    <div class="public-controls">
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
      <RouterLink class="public-login" to="/login">
        {{ t('Sign in') }} <span aria-hidden="true">↗</span>
      </RouterLink>
    </div>
  </header>
</template>
