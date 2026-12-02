<script setup>
import Dialog from 'primevue/dialog'
import { useLocale } from '@/core/i18n.js'
import CookieInventoryTable from './CookieInventoryTable.vue'

const visible = defineModel('visible', { type: Boolean, default: false })
const { t } = useLocale()
</script>

<template>
  <Dialog
    v-model:visible="visible"
    modal
    class="cookie-preferences-dialog"
    :header="t('legal.cookies.panelTitle')"
    :style="{ width: 'min(94vw, 920px)' }"
    :breakpoints="{ '720px': '96vw' }"
    :draggable="false"
  >
    <div class="cookie-preferences-content">
      <p>{{ t('legal.cookies.panelIntro') }}</p>
      <p class="cookie-preferences-status">
        <i class="pi pi-shield" aria-hidden="true"></i>
        <span>{{ t('legal.cookies.noOptional') }}</span>
      </p>
      <CookieInventoryTable />
      <p class="cookie-preferences-note">{{ t('legal.cookies.panelNote') }}</p>
      <RouterLink class="legal-inline-link" to="/privacy#cookies" @click="visible = false">
        {{ t('legal.cookies.policyLink') }}
      </RouterLink>
    </div>
  </Dialog>
</template>
