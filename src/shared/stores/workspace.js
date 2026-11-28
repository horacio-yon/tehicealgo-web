import { defineStore } from 'pinia'
import { ref } from 'vue'
import { workspaceService } from '../services/workspace.js'
export const useWorkspaceStore = defineStore('workspace', () => {
  const overview = ref(null),
    loading = ref(false),
    error = ref('')
  let pending
  let generation = 0
  async function refresh() {
    if (pending) return pending
    const current = generation
    loading.value = true
    error.value = ''
    pending = (async () => {
      try {
        const result = await workspaceService.overview()
        if (current === generation) overview.value = result.data
      } catch (failure) {
        if (current === generation) error.value = failure.message
        throw failure
      } finally {
        if (current === generation) {
          loading.value = false
          pending = null
        }
      }
    })()
    return pending
  }
  async function ensure() {
    if (!overview.value) return refresh()
  }
  function reset() {
    generation++
    pending = null
    overview.value = null
    error.value = ''
    loading.value = false
  }
  return { overview, loading, error, refresh, ensure, reset }
})
