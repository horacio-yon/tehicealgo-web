<script setup>
import { useRoute } from 'vue-router'
import { useLocale } from '../i18n.js'

defineProps({ plansAvailable: { type: Boolean, required: true } })
const { t } = useLocale()
const route = useRoute()
</script>

<template>
  <footer class="public-footer public-container">
    <div>
      <RouterLink class="public-footer-brand" to="/">m. / Manage Template</RouterLink>
      <p>{{ t('gifts.footer') }}</p>
    </div>
    <nav class="public-links" :aria-label="t('Footer navigation')">
      <RouterLink to="/catalog">{{ t('Collection') }}</RouterLink>
      <a
        href="/#how"
        :aria-current="route.path === '/' && route.hash === '#how' ? 'location' : undefined"
      >
        {{ t('gifts.how') }}
      </a>
      <RouterLink v-if="plansAvailable" to="/pricing">{{ t('Plans') }}</RouterLink>
      <RouterLink to="/login">{{ t('Sign in') }}</RouterLink>
    </nav>
    <small>© {{ new Date().getFullYear() }} Manage Template</small>
  </footer>
</template>
