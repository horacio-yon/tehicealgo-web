import { defineStore } from 'pinia'
import { ref, computed, watch } from 'vue'
import { authService } from '../services/auth.js'
import { setCatalogIdentity } from '../services/catalog.js'
import { useWorkspaceStore } from './workspace.js'

export const useAuthStore = defineStore('auth', () => {
  const user = ref(null)
  const initialized = ref(false)
  const bootstrapError = ref('')
  const pendingSensitiveAction = ref(null)
  const canManageTemplates = computed(() => !!user.value?.permissions?.manage_templates)
  watch(
    () => user.value?.id,
    (userId) => setCatalogIdentity(userId),
    { immediate: true, flush: 'sync' },
  )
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
  async function refreshUser() {
    const response = await authService.me()
    user.value = response.data
    return user.value
  }
  function setPendingSensitiveAction(action) {
    pendingSensitiveAction.value = action
  }
  function clearPendingSensitiveAction() {
    pendingSensitiveAction.value = null
  }
  function expire() {
    user.value = null
    pendingSensitiveAction.value = null
    useWorkspaceStore().reset()
  }
  return {
    user,
    initialized,
    bootstrapError,
    pendingSensitiveAction,
    canManageTemplates,
    bootstrap,
    refreshUser,
    setPendingSensitiveAction,
    clearPendingSensitiveAction,
    logout,
    expire,
  }
})
