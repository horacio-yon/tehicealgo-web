import { computed, ref } from 'vue'
import { readPreference } from './i18n.js'

const preferenceKey = 'manage-template.theme'
const availablePreferences = ['light', 'dark', 'system']
const savedPreference = readPreference(preferenceKey, 'light')
export const themePreference = ref(
  availablePreferences.includes(savedPreference) ? savedPreference : 'light',
)

const systemThemeQuery = globalThis.matchMedia?.('(prefers-color-scheme: dark)')
const systemTheme = ref(systemThemeQuery?.matches ? 'dark' : 'light')
export const theme = computed(() => (
  themePreference.value === 'system' ? systemTheme.value : themePreference.value
))

function applyTheme() {
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.theme = theme.value
  }
}

function updateSystemTheme(event) {
  systemTheme.value = event.matches ? 'dark' : 'light'
  if (themePreference.value === 'system') {
    applyTheme()
  }
}

if (systemThemeQuery?.addEventListener) {
  systemThemeQuery.addEventListener('change', updateSystemTheme)
} else {
  systemThemeQuery?.addListener?.(updateSystemTheme)
}

applyTheme()

export function setTheme(preference) {
  if (!availablePreferences.includes(preference)) {
    return
  }

  themePreference.value = preference
  try {
    globalThis.localStorage?.setItem(preferenceKey, preference)
  } catch {
    // Storage is optional.
  }
  applyTheme()
}

export function toggleTheme() {
  setTheme(theme.value === 'dark' ? 'light' : 'dark')
}

export function useTheme() {
  return { theme, themePreference, setTheme, toggleTheme }
}
