<script setup>
import { computed } from 'vue'
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { useRoute } from 'vue-router'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import AdminRuleCatalogView from './AdminRuleCatalogView.vue'
import AdminPaymentAttemptsView from './AdminPaymentAttemptsView.vue'
import AdminPaymentReviewView from './AdminPaymentReviewView.vue'
import AdminPurchaseHistoryView from './AdminPurchaseHistoryView.vue'
import AdminPaymentProviderSettings from '../components/AdminPaymentProviderSettings.vue'
const props = defineProps({ section: String })
const route = useRoute()
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme()
const paymentAttemptUuid = computed(() => {
  if (props.section !== 'payments' || typeof route.query.attempt_uuid !== 'string') return ''

  return route.query.attempt_uuid
})
const paymentProductType = computed(() =>
  ['pass', 'template'].includes(route.query.product_type) ? route.query.product_type : null,
)
const descriptions = {
  users: 'User administration is not available yet.',
  roles:
    'The current Admin role grants template management. A permission-matrix editor is not available yet.',
  payments: 'Payment providers and verified transactions are not connected yet.',
}
</script>
<template>
  <AdminPaymentReviewView
    v-if="paymentAttemptUuid"
    :attempt-uuid="paymentAttemptUuid"
    :product-type="paymentProductType"
  />
  <AdminPaymentAttemptsView v-else-if="section === 'payments'" />
  <AdminPurchaseHistoryView v-else-if="section === 'purchases'" />
  <AdminRuleCatalogView v-else-if="section === 'plans'" />
  <section v-else class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Administration') }}</span>
        <h1>{{ t(section[0].toUpperCase() + section.slice(1)) }}</h1>
      </div>
    </div>
    <template v-if="section === 'settings'">
      <div class="admin-surface settings-surface">
        <div class="surface-heading">
          <div>
            <h2>{{ t('Personal preferences') }}</h2>
            <p>{{ t('Preferences are saved in this browser.') }}</p>
          </div>
        </div>
        <div class="settings-row">
          <div>
            <strong>{{ t('Language') }}</strong>
            <p>{{ t('Choose the language of your workspace.') }}</p>
          </div>
          <SelectButton
            :model-value="locale"
            :options="['es', 'en']"
            :allow-empty="false"
            @update:model-value="setLocale"
            ><template #option="{ option }">{{ option.toUpperCase() }}</template></SelectButton
          >
        </div>
        <div class="settings-row">
          <div>
            <strong>{{ t('Appearance') }}</strong>
            <p>{{ t('Choose a comfortable color scheme.') }}</p>
          </div>
          <Button
            :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
            :label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
            severity="secondary"
            outlined
            @click="toggleTheme"
          />
        </div>
      </div>
      <AdminPaymentProviderSettings />
    </template>
    <div v-else class="admin-surface module-empty">
      <span class="empty-icon"><i class="pi pi-box"></i></span
      ><Tag :value="t('Coming soon')" severity="secondary" />
      <h2>{{ t('This module is in development') }}</h2>
      <p>{{ t(descriptions[section]) }}</p>
      <RouterLink to="/admin" class="p-button p-component"
        ><i class="pi pi-arrow-left"></i>{{ t('Back to overview') }}</RouterLink
      >
    </div>
  </section>
</template>
