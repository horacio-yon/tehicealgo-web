import { createApp, nextTick, watch } from 'vue'
import { createPinia } from 'pinia'
import PrimeVue from 'primevue/config'
import ToastService from 'primevue/toastservice'
import ConfirmationService from 'primevue/confirmationservice'
import Aura from '@primeuix/themes/aura'
import { definePreset } from '@primeuix/themes'
import 'primeicons/primeicons.css'
import '@/shared/styles/app.css'
import '@/features/admin/styles/admin.css'
import '@/shared/styles/workspace.css'
import '@/shared/styles/lavender-light.css'
import { router } from './router.js'
import { i18n } from '@/core/i18n.js'
import { configurePrimeLocale } from '@/core/primeLocale.js'
import { useSeason } from '@/core/season.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import App from './App.vue'

const preset = definePreset(Aura, {
  semantic: {
    primary: {
      50: '{teal.50}',
      100: '{teal.100}',
      200: '{teal.200}',
      300: '{teal.300}',
      400: '{teal.400}',
      500: '{teal.500}',
      600: '{teal.600}',
      700: '{teal.700}',
      800: '{teal.800}',
      900: '{teal.900}',
      950: '{teal.950}',
    },
    colorScheme: {
      light: {
        surface: {
          0: '#f6f5f1',
          50: '#f0efe9',
          100: '#e8e7e0',
          200: '#deddd4',
          300: '#cbc9bf',
          400: '#a9a69b',
          500: '#848176',
          600: '#69675e',
          700: '#525149',
          800: '#393a35',
          900: '#272a26',
          950: '#1b1e1c',
        },
      },
    },
  },
})
const app = createApp(App)
app
  .use(createPinia())
  .use(i18n)
  .use(PrimeVue, {
    theme: {
      preset,
      options: {
        darkModeSelector: '[data-theme="dark"]',
        cssLayer: { name: 'primevue', order: 'legacy, primevue, app' },
      },
    },
  })
  .use(ToastService)
  .use(ConfirmationService)
  .use(router)
const applyPrimeLocale = configurePrimeLocale(app.config.globalProperties.$primevue.config)
watch(i18n.global.locale, applyPrimeLocale, { immediate: true })
const { activeSeason } = useSeason()
document.documentElement.dataset.season = activeSeason.value

app.config.errorHandler = (error, instance, info) => {
  console.error('Application rendering failed.', { error, info })
  window.__APP_BOOT__?.fail(error)
}

router.onError((error) => {
  console.error('Route loading failed.', error)
  window.__APP_BOOT__?.fail(error)
})

window.addEventListener('manage-template:session-expired', () => {
  if (!router.currentRoute.value.meta.requiresAuth) return
  const redirect = router.currentRoute.value.fullPath
  useAuthStore().expire()
  router.replace({ path: '/login', query: { redirect, expired: '1' } })
})

async function mountApplication() {
  try {
    await router.isReady()
    app.mount('#app')
    await nextTick()
    const root = document.getElementById('app')
    if (!root?.firstElementChild) throw new Error('The application did not render visible content.')
    window.__APP_BOOT__?.ready()
  } catch (error) {
    console.error('Application startup failed.', error)
    window.__APP_BOOT__?.fail(error)
  }
}

void mountApplication()
