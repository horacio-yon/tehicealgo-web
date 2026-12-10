<script setup>
import { computed, defineAsyncComponent } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import PublicPreferences from './PublicPreferences.vue'
import BrandLogo from '@/shared/components/BrandLogo.vue'

defineProps({
  plansAvailable: { type: Boolean, required: true },
  christmasActive: { type: Boolean, default: false },
})
const { t } = useLocale()
const route = useRoute()
const auth = useAuthStore()
const ChristmasHat = defineAsyncComponent(() => import('./seasonal/christmas/ChristmasHat.vue'))
const accountPath = computed(() => (auth.user ? '/dashboard' : '/login'))
const accountLabel = computed(() => t(auth.user ? 'public.mySpace' : 'Sign in'))
</script>

<template>
  <header class="public-header public-container">
    <RouterLink class="public-brand" to="/" :aria-label="t('brand.name')">
      <BrandLogo />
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
      <PublicPreferences :mobile-language="true" />
      <RouterLink
        class="public-login"
        :class="{ 'public-login--seasonal': christmasActive }"
        :to="accountPath"
        :aria-label="accountLabel"
      >
        <span class="public-login-icon" aria-hidden="true">
          <svg viewBox="0 0 28 28" focusable="false">
            <circle cx="14" cy="10" r="4.1" />
            <path d="M5.5 24c.8-5 3.7-7.5 8.5-7.5s7.7 2.5 8.5 7.5" />
          </svg>
          <ChristmasHat v-if="christmasActive" />
        </span>
        {{ accountLabel }} <span aria-hidden="true">↗</span>
      </RouterLink>
    </div>
  </header>
</template>
