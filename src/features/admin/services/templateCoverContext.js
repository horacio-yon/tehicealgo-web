import { apiUrl } from '@/core/api.js'

export function templateCoverDisplayUrl(url, resolveApiUrl = apiUrl) {
  if (!url) return ''
  return url.startsWith('blob:') ? url : resolveApiUrl(url)
}

export function createTemplateCoverContext() {
  let generation = 0
  let templateId = null

  function snapshot() {
    return templateId === null ? null : { templateId, generation }
  }

  function isCurrent(context) {
    return Boolean(
      context && context.templateId === templateId && context.generation === generation,
    )
  }

  async function run(context, request, handlers = {}) {
    let succeeded = false
    let value
    let error

    try {
      value = await request()
      succeeded = true
    } catch (failure) {
      error = failure
    }

    if (!isCurrent(context)) return { stale: true, succeeded: false }

    try {
      if (succeeded) {
        handlers.onSuccess?.(value)

        return { stale: false, succeeded: true, value }
      }

      handlers.onError?.(error)

      return { stale: false, succeeded: false, error }
    } finally {
      if (isCurrent(context)) handlers.onFinally?.()
    }
  }

  return {
    activate(id) {
      generation++
      templateId = id ?? null

      return snapshot()
    },
    invalidate() {
      generation++
      templateId = null
    },
    capture: snapshot,
    isCurrent,
    run,
  }
}
