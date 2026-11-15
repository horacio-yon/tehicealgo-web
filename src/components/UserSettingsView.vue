<script setup>
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import { useLocale } from '../i18n.js'
import { useTheme } from '../theme.js'
import { useAuthStore } from '../stores/auth.js'
const { t, locale, setLocale } = useLocale(), { theme, toggleTheme } = useTheme(), auth = useAuthStore()
</script>
<template><section class="admin-page"><div class="page-heading"><div><span class="section-kicker">{{ t('Your workspace') }}</span><h1>{{ t('Settings') }}</h1><p>{{ t('Preferences are saved in this browser.') }}</p></div></div><div class="admin-surface settings-surface"><div class="surface-heading"><div><h2>{{ t('Your account') }}</h2><p>{{ auth.user?.name }} / {{ auth.user?.email }}</p></div></div><div class="settings-row"><div><strong>{{ t('Language') }}</strong><p>{{ t('Choose the language of your workspace.') }}</p></div><SelectButton :model-value="locale" :options="['es','en']" :allow-empty="false" :aria-label="t('Language')" @update:model-value="setLocale"><template #option="{ option }">{{ option.toUpperCase() }}</template></SelectButton></div><div class="settings-row"><div><strong>{{ t('Appearance') }}</strong><p>{{ t('Choose a comfortable color scheme.') }}</p></div><Button :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" :label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')" severity="secondary" outlined @click="toggleTheme" /></div><div class="settings-row"><div><strong>{{ t('Password recovery') }}</strong><p>{{ t('Request a secure password reset link by email.') }}</p></div><RouterLink to="/forgot-password" class="p-button p-component p-button-outlined p-button-secondary">{{ t('Reset your password') }}</RouterLink></div></div></section></template>
