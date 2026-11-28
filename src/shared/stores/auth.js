import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { authService } from '../services/auth.js'
import { useWorkspaceStore } from './workspace.js'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const initialized = ref(false)
  const bootstrapError = ref('')
  const canManageTemplates = computed(() => !!user.value?.permissions?.manage_templates)
  let pending
  async function bootstrap() {
    if (initialized.value) return
    if (pending) return pending
    pending = (async () => {
      try {
        user.value = (await authService.me()).data
      } catch (failure) {
        if (failure.status !== 401)
          bootstrapError.value = 'The API is unavailable. Check that Laravel is running.'
      } finally {
        initialized.value = true
      }
    })()
    return pending
  }
  async function logout() {
    try {
      await authService.logout()
    } catch (failure) {
      if (failure.status !== 401) throw failure
    }
    expire()
  }
  function expire() {
    user.value = null
    useWorkspaceStore().reset()
  }
  return { user, initialized, bootstrapError, canManageTemplates, bootstrap, logout, expire }
})
