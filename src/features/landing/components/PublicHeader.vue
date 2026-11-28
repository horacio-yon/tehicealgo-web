<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import PublicPreferences from './PublicPreferences.vue'

defineProps({ plansAvailable: { type: Boolean, required: true } })
const { t } = useLocale()
const route = useRoute()
const auth = useAuthStore()
const accountPath = computed(() => (auth.user ? '/dashboard' : '/login'))
const accountLabel = computed(() => t(auth.user ? 'public.mySpace' : 'Sign in'))
</script>

<template>
  <header class="public-header public-container">
    <RouterLink class="public-brand" to="/" :aria-label="t('brand.name')">
      <span class="public-logo">{{ t('brand.name') }}</span>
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
      <PublicPreferences />
      <RouterLink class="public-login" :to="accountPath">
        {{ accountLabel }} <span aria-hidden="true">↗</span>
      </RouterLink>
    </div>
  </header>
</template>
