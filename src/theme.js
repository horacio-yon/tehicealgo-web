import { ref } from 'vue'
import { readPreference } from './i18n.js'
const theme = ref(readPreference('manage-template.theme', 'light') === 'dark' ? 'dark' : 'light')
function applyTheme() {
  if (typeof document !== 'undefined') document.documentElement.dataset.theme = theme.value
}
applyTheme()
export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
  try { globalThis.localStorage?.setItem('manage-template.theme', theme.value) } catch { /* Storage is optional. */ }
  applyTheme()
}
export function useTheme() { return { theme, toggleTheme } }
