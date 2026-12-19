import { onUnmounted } from 'vue'

let activePreview = null
let visibilityDocument = null

function stopWhenPageIsHidden() {
  if (globalThis.document?.hidden) activePreview?.stop()
}

function subscribeToPageVisibility() {
  const currentDocument = globalThis.document
  if (!currentDocument?.addEventListener || visibilityDocument) return

  visibilityDocument = currentDocument
  visibilityDocument.addEventListener('visibilitychange', stopWhenPageIsHidden)
}

function unsubscribeFromPageVisibility() {
  visibilityDocument?.removeEventListener('visibilitychange', stopWhenPageIsHidden)
  visibilityDocument = null
}

export function useCatalogPreviewPlayback(stopPreview) {
  const owner = { stop: stopPreview }

  function claim() {
    const previous = activePreview
    activePreview = owner
    subscribeToPageVisibility()
    if (previous && previous !== owner) previous.stop()
  }

  function release() {
    if (activePreview !== owner) return

    activePreview = null
    unsubscribeFromPageVisibility()
  }

  onUnmounted(() => {
    if (activePreview === owner) owner.stop()
  })

  return { claim, release }
}
