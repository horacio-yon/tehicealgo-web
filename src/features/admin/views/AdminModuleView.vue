<script setup>
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import AdminRuleCatalogView from './AdminRuleCatalogView.vue'
defineProps({ section: String })
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme()
const descriptions = {
  users: 'User administration is not available yet.',
  roles:
    'The current Admin role grants template management. A permission-matrix editor is not available yet.',
  purchases: 'Orders and purchase history will be available when checkout is enabled.',
  payments: 'Payment providers and verified transactions are not connected yet.',
}
</script>
<template>
  <AdminRuleCatalogView v-if="section === 'plans'" />
  <section v-else class="admin-page">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Administration') }}</span>
        <h1>{{ t(section[0].toUpperCase() + section.slice(1)) }}</h1>
      </div>
    </div>
    <div v-if="section === 'settings'" class="admin-surface settings-surface">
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
