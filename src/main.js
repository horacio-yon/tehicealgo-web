import { createApp, watch } from 'vue'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import ConfirmationService from 'primevue/confirmationservice'
import Aura from '@primeuix/themes/aura'
import { definePreset } from '@primeuix/themes'
import 'primeicons/primeicons.css'
import './app.css'
import './admin.css'
import './workspace.css'
import { router } from './router.js'
import { i18n } from './i18n.js'
import { configurePrimeLocale } from './primeLocale.js'
import { useAuthStore } from './stores/auth.js'
import App from './App.vue'

const preset = definePreset(Aura, { semantic: { primary: { 50: '{teal.50}', 100: '{teal.100}', 200: '{teal.200}', 300: '{teal.300}', 400: '{teal.400}', 500: '{teal.500}', 600: '{teal.600}', 700: '{teal.700}', 800: '{teal.800}', 900: '{teal.900}', 950: '{teal.950}' } } })
const app = createApp(App)
app.use(createPinia()).use(i18n).use(PrimeVue, { theme: { preset, options: { darkModeSelector: '[data-theme="dark"]', cssLayer: { name: 'primevue', order: 'legacy, primevue, app' } } } }).use(ToastService).use(ConfirmationService).use(router)
const applyPrimeLocale = configurePrimeLocale(app.config.globalProperties.$primevue.config)
watch(i18n.global.locale, applyPrimeLocale, { immediate: true })
window.addEventListener('manage-template:session-expired', () => {
  if (!router.currentRoute.value.meta.requiresAuth) return
  const redirect = router.currentRoute.value.fullPath
  useAuthStore().expire()
  router.replace({ path: '/login', query: { redirect, expired: '1' } })
})
router.isReady().then(() => app.mount('#app'))
