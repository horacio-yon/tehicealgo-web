<script setup>
import { onUnmounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useSeason } from '@/core/season.js'
import { catalogService } from '@/shared/services/catalog.js'
import PublicHeader from '@/features/landing/components/PublicHeader.vue'
import PublicFooter from '@/features/landing/components/PublicFooter.vue'
import '@/layouts/public.css'

const { t } = useLocale()
const { activeSeason, isChristmas } = useSeason()
const route = useRoute()
const plansAvailable = ref(false)
let pendingAvailability
let disposed = false

function loadPlanAvailability() {
  if (!pendingAvailability) {
    pendingAvailability = catalogService
      .planAvailability()
      .then((availability) => {
        if (!disposed) plansAvailable.value = availability?.available === true
        return availability
      })
      .catch((error) => {
        if (!disposed) plansAvailable.value = false
        throw error
      })
      .finally(() => {
        pendingAvailability = null
      })
  }
  return pendingAvailability
}

watch(
  () => route.path,
  () => {
    if (route.meta.seoPage !== 'pricing') void loadPlanAvailability().catch(() => {})
  },
  { immediate: true },
)
onUnmounted(() => {
  disposed = true
})
</script>

<template>
  <div class="public-layout" :data-season="activeSeason">
    <a class="public-skip" href="#public-content">{{ t('Skip to main content') }}</a>
    <div class="public-header-shell">
      <PublicHeader :plans-available="plansAvailable" :christmas-active="isChristmas" />
    </div>
    <main id="public-content" class="public-main" tabindex="-1">
      <slot
        :plans-available="plansAvailable"
        :load-plan-availability="loadPlanAvailability"
        :christmas-active="isChristmas"
      />
    </main>
    <PublicFooter :plans-available="plansAvailable" />
  </div>
</template>
