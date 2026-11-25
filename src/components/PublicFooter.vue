<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '../i18n.js'
import { useAuthStore } from '../stores/auth.js'
import PublicPreferences from './PublicPreferences.vue'

defineProps({ plansAvailable: { type: Boolean, required: true } })
const { t } = useLocale()
const route = useRoute()
const auth = useAuthStore()
const accountPath = computed(() => (auth.user ? '/dashboard' : '/login'))
const accountLabel = computed(() => t(auth.user ? 'public.mySpace' : 'Sign in'))
</script>

<template>
  <footer class="public-footer">
    <div class="public-footer-main public-container">
      <div class="public-footer-brand-block">
        <RouterLink class="public-brand public-footer-brand" to="/" aria-label="Manage Template">
          <span class="public-logo" aria-hidden="true">m<span>✳</span></span>
          <span aria-hidden="true">manage<br /><b>template</b></span>
        </RouterLink>
        <p class="public-footer-tagline">{{ t('gifts.footer') }}</p>
      </div>

      <nav
        class="public-footer-group public-footer-group--explore"
        :aria-label="t('public.explore')"
      >
        <h2>{{ t('public.explore') }}</h2>
        <div class="public-footer-links">
          <RouterLink to="/catalog">{{ t('Collection') }}</RouterLink>
          <a
            href="/#how"
            :aria-current="route.path === '/' && route.hash === '#how' ? 'location' : undefined"
          >
            {{ t('gifts.how') }}
          </a>
          <RouterLink v-if="plansAvailable" to="/pricing">{{ t('Plans') }}</RouterLink>
        </div>
      </nav>

      <nav class="public-footer-group public-footer-group--account" :aria-label="t('Account')">
        <h2>{{ t('Account') }}</h2>
        <div class="public-footer-links">
          <RouterLink :to="accountPath">{{ accountLabel }}</RouterLink>
        </div>
      </nav>

      <nav class="public-footer-group public-footer-group--legal" :aria-label="t('public.legal')">
        <h2>{{ t('public.legal') }}</h2>
        <div class="public-footer-links">
          <RouterLink to="/terms">{{ t('public.terms') }}</RouterLink>
        </div>
      </nav>
    </div>

    <div class="public-footer-bottom public-container">
      <small class="public-footer-copyright"
        >© {{ new Date().getFullYear() }} Manage Template</small
      >
      <div class="public-footer-credit">
        <img
          src="/codea-con-horacio.jpg"
          alt=""
          class="public-footer-credit-logo"
          loading="lazy"
          decoding="async"
        />
        <div class="public-footer-credit-copy">
          <small>{{ t('publicFooter.developedBy') }}</small>
          <span>{{ t('publicFooter.codeaName') }}</span>
        </div>
        <div class="public-footer-socials" aria-hidden="true">
          <i class="pi pi-instagram"></i>
          <i class="pi pi-tiktok"></i>
          <i class="pi pi-youtube"></i>
          <i class="pi pi-facebook"></i>
        </div>
      </div>
      <div class="public-footer-controls">
        <PublicPreferences />
      </div>
    </div>
  </footer>
</template>
