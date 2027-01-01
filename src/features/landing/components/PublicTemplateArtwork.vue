<script setup>
import { templatePresentationMedia } from '@/shared/services/templatePresentationMedia.js'
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { templateMetadata } from '@/shared/services/templateMetadata.js'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import Dialog from 'primevue/dialog'
import { apiUrl } from '@/core/api.js'
import { useLocale } from '@/core/i18n.js'
import { useCatalogPreviewPlayback } from '../composables/useCatalogPreviewPlayback.js'

const props = defineProps({
  template: { type: Object, required: true },
  variant: { type: String, default: 'catalog' },
  hoverIntent: Boolean,
})
const { t, locale } = useLocale()
const presentationMedia = computed(() => templatePresentationMedia(props.template, locale.value))
const metadata = computed(() => templateMetadata(props.template, locale.value))
const sourceIndex = ref(0)
const viewerVisible = ref(false)
const openButton = ref(null)
const enlargeButton = ref(null)
const viewerOpener = ref(null)
const artworkRoot = ref(null)
const viewerImage = ref(null)
const viewerVideoMount = ref(null)
const viewerKind = ref('image')
const failedSources = ref(new Set())
const previewVideo = ref(null)
const previewVideoSource = ref('')
const previewFrameReady = ref(false)
const previewActive = ref(false)
const previewFailed = ref(false)
const previewOrigin = ref('')
const detailFrameReady = ref(false)
const detailPreviewFailed = ref(false)
const detailVideoAspectRatio = ref('')
const detailPlaying = ref(false)
let detailPlaybackOrigin = ''
const detailPlayerVisible = ref(false)
const pageVisible = ref(!globalThis.document?.hidden)
const userPaused = ref(false)
const wasPlayingBeforeModal = ref(false)
const constrainedConnection = ref(isConstrainedConnection())
const reducedMotion = ref(
  Boolean(globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
)
const artworkObserver = ref(null)
let hoverTimer = null
let detailFrameTimer = null
let playbackAttempt = 0
let pointerInside = false
let reducedMotionQuery = null
let hoverVisibilityDocument = null
let previewVisibilityDocument = null
let mediaConnection = null
let autoplayBlocked = false
let automaticFrameTimedOut = false
let programmaticViewerStart = false
let viewerClosing = false
let backgroundInertRoot = null
let backgroundWasAlreadyInert = false
let previewEnvironmentActive = false
const canPreview = computed(
  () =>
    ['catalog', 'home'].includes(props.variant) &&
    typeof presentationMedia.value.preview_video_url === 'string' &&
    Boolean(presentationMedia.value.preview_video_url.trim()),
)
const hasDetailPreview = computed(
  () =>
    props.variant === 'detail' &&
    !detailPreviewFailed.value &&
    typeof presentationMedia.value.preview_video_url === 'string' &&
    Boolean(presentationMedia.value.preview_video_url.trim()),
)
const previewEnvironmentEnabled = computed(() => canPreview.value || hasDetailPreview.value)
const detailVideoUrl = computed(() =>
  hasDetailPreview.value ? apiUrl(presentationMedia.value.preview_video_url.trim()) : '',
)
const artworkStyle = computed(() =>
  props.variant === 'detail' && detailVideoAspectRatio.value
    ? { '--public-template-artwork-ratio': detailVideoAspectRatio.value }
    : undefined,
)
const detailVideoVisible = computed(() => detailFrameReady.value && hasDetailPreview.value)
const detailVideoPreload = computed(() => {
  if (constrainedConnection.value) return 'none'
  return detailPlayerVisible.value ? 'auto' : 'metadata'
})
const previewVisible = computed(
  () => previewActive.value && previewFrameReady.value && !previewFailed.value,
)
const availableSources = computed(() => {
  const sources = []
  if (typeof presentationMedia.value.cover?.url === 'string' && presentationMedia.value.cover.url) {
    sources.push({ kind: 'cover', url: apiUrl(presentationMedia.value.cover.url) })
  }
  const thumbnail = props.template.thumbnail
  if (thumbnail?.status === 'ready' && typeof thumbnail.url === 'string' && thumbnail.url) {
    sources.push({ kind: 'thumbnail', url: apiUrl(thumbnail.url) })
  }
  return sources.filter(
    (source, index) => sources.findIndex(({ url }) => url === source.url) === index,
  )
})
const imageSources = computed(() =>
  availableSources.value.filter(({ url }) => !failedSources.value.has(url)),
)
const activeSource = computed(() => imageSources.value[sourceIndex.value] || null)
const generating = computed(() =>
  ['queued', 'rendering'].includes(props.template.thumbnail?.status),
)
const busy = computed(() => Boolean(generating.value && !activeSource.value))

function isConstrainedConnection() {
  const connection =
    globalThis.navigator?.connection ||
    globalThis.navigator?.mozConnection ||
    globalThis.navigator?.webkitConnection
  const effectiveType = String(connection?.effectiveType || '').toLowerCase()
  return connection?.saveData === true || ['slow-2g', '2g'].includes(effectiveType)
}

function clearDetailFrameTimer() {
  if (detailFrameTimer !== null) clearTimeout(detailFrameTimer)
  detailFrameTimer = null
}

function clearHoverTimer() {
  if (hoverTimer !== null) clearTimeout(hoverTimer)
  hoverTimer = null
  hoverVisibilityDocument?.removeEventListener?.('visibilitychange', handlePendingVisibilityChange)
  hoverVisibilityDocument = null
}

function handlePendingVisibilityChange() {
  if (!hoverVisibilityDocument?.hidden) return
  pointerInside = false
  clearHoverTimer()
}

function watchPendingVisibility() {
  const currentDocument = globalThis.document
  if (!currentDocument?.addEventListener || hoverVisibilityDocument) return
  hoverVisibilityDocument = currentDocument
  hoverVisibilityDocument.addEventListener('visibilitychange', handlePendingVisibilityChange)
}

function stopPreview(releaseSource = false) {
  clearHoverTimer()
  playbackAttempt++
  const video = props.variant !== 'detail' ? previewVideo.value : null
  if (video) {
    video.pause()
    try {
      video.currentTime = 0
    } catch {
      // A browser may reject seeking before the first frame is available.
    }
  }
  previewActive.value = false
  previewOrigin.value = ''

  if (releaseSource) {
    previewVideoSource.value = ''
    previewFrameReady.value = false
    video?.removeAttribute?.('src')
    video?.load?.()
  }
  playbackCoordinator.release()
}

function stopDetailPlayback() {
  clearDetailFrameTimer()
  const video = props.variant === 'detail' ? previewVideo.value : null
  if (video && !video.paused) video.pause()
  detailPlaying.value = false
  detailPlaybackOrigin = ''
  playbackCoordinator.release()
}

const playbackCoordinator = useCatalogPreviewPlayback(() => {
  stopPreview(true)
  stopDetailPlayback()
})

function canResumeDetailAutomatically({ modalClose = false, playedBeforeModal = false } = {}) {
  return (
    hasDetailPreview.value &&
    !userPaused.value &&
    detailPlayerVisible.value &&
    pageVisible.value &&
    !globalThis.document?.hidden &&
    !viewerVisible.value &&
    !reducedMotion.value &&
    !constrainedConnection.value &&
    !autoplayBlocked &&
    !automaticFrameTimedOut &&
    (!modalClose || playedBeforeModal)
  )
}

async function startDetailPlayback(origin = 'auto') {
  const manual = origin === 'manual'
  if (!hasDetailPreview.value || !pageVisible.value || globalThis.document?.hidden) return
  if (viewerVisible.value || (!manual && !canResumeDetailAutomatically())) return

  const video = previewVideo.value
  if (!video) return
  if (!manual && !video.paused) {
    detailPlaying.value = true
    return
  }

  if (manual) {
    userPaused.value = false
    autoplayBlocked = false
    automaticFrameTimedOut = false
  }
  detailPlaybackOrigin = origin
  video.muted = true
  video.loop = true
  video.playsInline = true
  playbackCoordinator.claim()

  if (video.readyState >= 2 && !automaticFrameTimedOut) detailFrameReady.value = true
  clearDetailFrameTimer()
  detailFrameTimer = setTimeout(() => {
    detailFrameTimer = null
    if (detailFrameReady.value || !hasDetailPreview.value) return
    if (detailPlaybackOrigin === 'auto') automaticFrameTimedOut = true
    video.pause()
    detailPlaying.value = false
    detailPlaybackOrigin = ''
    playbackCoordinator.release()
  }, 8000)

  try {
    await video.play()
    if (!hasDetailPreview.value || viewerVisible.value) {
      video.pause()
      return
    }
    detailPlaying.value = !video.paused
    if (video.readyState >= 2 && !(automaticFrameTimedOut && origin === 'auto')) {
      clearDetailFrameTimer()
      detailFrameReady.value = true
    }
  } catch (error) {
    if (error?.name === 'AbortError') return
    if (!manual && error?.name === 'NotAllowedError') autoplayBlocked = true
    detailPlaying.value = false
    // A rejected autoplay is recoverable through the visible playback button.
  }
}

function toggleDetailPlayback() {
  const video = previewVideo.value
  if (!video || !hasDetailPreview.value || globalThis.document?.hidden) return

  if (!video.paused) {
    userPaused.value = true
    video.pause()
    detailPlaying.value = false
    detailPlaybackOrigin = ''
    clearDetailFrameTimer()
    playbackCoordinator.release()
    return
  }

  void startDetailPlayback('manual')
}

function handleDetailFrameReady() {
  clearDetailFrameTimer()
  if (automaticFrameTimedOut && detailPlaybackOrigin !== 'manual') return
  detailFrameReady.value = true
}

function handleDetailMetadata(event) {
  const { videoHeight, videoWidth } = event.currentTarget
  if (videoWidth > 0 && videoHeight > 0) {
    detailVideoAspectRatio.value = `${videoWidth} / ${videoHeight}`
  }
}

function handleDetailVideoPlay() {
  detailPlaying.value = true
  if (!programmaticViewerStart && !viewerClosing) userPaused.value = false
}

function handleDetailVideoPause() {
  detailPlaying.value = false
  if (
    viewerVisible.value &&
    !viewerClosing &&
    !globalThis.document?.hidden &&
    !previewVideo.value?.ended
  ) {
    userPaused.value = true
  }
}

function handleDetailVideoError() {
  detailPreviewFailed.value = true
  detailFrameReady.value = false
  detailVideoAspectRatio.value = ''
  detailPlaying.value = false
  detailPlaybackOrigin = ''
  if (viewerKind.value === 'video') viewerVisible.value = false
  clearDetailFrameTimer()
  const video = previewVideo.value
  video?.pause?.()
  playbackCoordinator.release()
}

function setBackgroundInert() {
  const root = globalThis.document?.getElementById?.('app')
  if (!root) return
  backgroundInertRoot = root
  backgroundWasAlreadyInert = Boolean(root.inert)
  root.inert = true
}

function restoreBackgroundInert() {
  if (!backgroundInertRoot) return
  if (!backgroundWasAlreadyInert) backgroundInertRoot.inert = false
  backgroundInertRoot = null
}

function startViewerVideo() {
  const video = previewVideo.value
  if (!video || viewerKind.value !== 'video' || !viewerVisible.value) return

  video.muted = false
  video.loop = false
  video.playsInline = true
  programmaticViewerStart = true
  let playback
  try {
    playback = video.play()
  } catch {
    // Native controls remain available if autoplay with sound is denied.
    programmaticViewerStart = false
    return
  }
  Promise.resolve(playback)
    .catch(() => {
      // Native controls remain available if autoplay with sound is denied.
    })
    .finally(() => {
      programmaticViewerStart = false
    })
}

function openImageViewer(event) {
  if (!activeSource.value) return
  viewerOpener.value = event?.currentTarget || openButton.value
  viewerKind.value = 'image'
  wasPlayingBeforeModal.value = Boolean(
    hasDetailPreview.value && previewVideo.value && !previewVideo.value.paused,
  )
  if (wasPlayingBeforeModal.value) stopDetailPlayback()
  viewerVisible.value = true
}

function openVideoViewer(event) {
  if (!detailVideoVisible.value || !detailVideoUrl.value) return
  viewerOpener.value = event?.currentTarget || enlargeButton.value
  viewerKind.value = 'video'
  wasPlayingBeforeModal.value = Boolean(previewVideo.value && !previewVideo.value.paused)
  setBackgroundInert()
  viewerVisible.value = true
  void startViewerVideo()
}

function openEnlargedContent(event) {
  if (detailVideoVisible.value) openVideoViewer(event)
  else openImageViewer(event)
}

function closeViewerMedia() {
  if (viewerKind.value === 'video') {
    viewerClosing = true
    const video = previewVideo.value
    const playedBeforeModal = wasPlayingBeforeModal.value
    if (video) {
      video.pause()
      video.muted = true
      video.loop = true
      video.playsInline = true
    }
    if (!canResumeDetailAutomatically({ modalClose: true, playedBeforeModal })) {
      wasPlayingBeforeModal.value = false
    }
    return
  }

  const playedBeforeModal = wasPlayingBeforeModal.value
  wasPlayingBeforeModal.value = false
  if (playedBeforeModal && canResumeDetailAutomatically({ modalClose: true, playedBeforeModal })) {
    void startDetailPlayback('auto')
  }
}

function handleViewerAfterHide() {
  if (viewerKind.value === 'video') {
    const playedBeforeModal = wasPlayingBeforeModal.value
    wasPlayingBeforeModal.value = false
    viewerKind.value = 'image'
    viewerClosing = false
    restoreBackgroundInert()
    if (
      playedBeforeModal &&
      canResumeDetailAutomatically({ modalClose: true, playedBeforeModal })
    ) {
      void startDetailPlayback('auto')
    }
  }
  restoreFocus()
}

watch(
  viewerVisible,
  (visible, wasVisible) => {
    if (wasVisible && !visible) closeViewerMedia()
  },
  { flush: 'sync' },
)

function handlePreviewVisibilityChange() {
  pageVisible.value = !globalThis.document?.hidden
  if (!pageVisible.value) {
    clearHoverTimer()
    if (canPreview.value) stopPreview(true)
    if (hasDetailPreview.value) stopDetailPlayback()
    const modalVideo =
      viewerVisible.value && viewerKind.value === 'video' ? previewVideo.value : null
    if (modalVideo && !modalVideo.paused) {
      viewerClosing = true
      modalVideo.pause()
      viewerClosing = false
    }
    return
  }

  if (hasDetailPreview.value && !viewerVisible.value) {
    void startDetailPlayback('auto')
  }
}

function handleConnectionChange() {
  const wasConstrained = constrainedConnection.value
  constrainedConnection.value = isConstrainedConnection()
  if (constrainedConnection.value && detailPlaybackOrigin === 'auto') {
    stopDetailPlayback()
  } else if (wasConstrained && !constrainedConnection.value && hasDetailPreview.value) {
    void startDetailPlayback('auto')
  }
}

async function startPreview(origin) {
  if (!canPreview.value || previewFailed.value || globalThis.document?.hidden) return
  if (origin === 'hover' && (reducedMotion.value || previewOrigin.value === 'manual')) return

  clearHoverTimer()
  const attempt = ++playbackAttempt
  previewOrigin.value = origin
  previewActive.value = true
  playbackCoordinator.claim()
  previewVideoSource.value = apiUrl(presentationMedia.value.preview_video_url.trim())
  await nextTick()

  const video = previewVideo.value
  if (globalThis.document?.hidden) {
    stopPreview(true)
    return
  }
  if (!video || attempt !== playbackAttempt || !previewActive.value) return

  video.muted = true
  video.playsInline = true
  video.loop = true
  if (video.readyState >= 2) previewFrameReady.value = true

  try {
    await video.play()
    if (attempt !== playbackAttempt || !previewActive.value) {
      video.pause()
      return
    }
    if (video.readyState >= 2) previewFrameReady.value = true
  } catch (error) {
    if (attempt !== playbackAttempt || error?.name === 'AbortError') return
    previewFailed.value = true
    stopPreview(true)
  }
}

function supportsHover(event) {
  const pointerCanHover = ['mouse', 'pen'].includes(event?.pointerType)
  return (
    pointerCanHover &&
    globalThis.matchMedia?.('(hover: hover) and (pointer: fine)').matches === true
  )
}

function handlePointerEnter(event) {
  if (globalThis.document?.hidden) {
    pointerInside = false
    clearHoverTimer()
    return
  }
  pointerInside = true
  if (!canPreview.value || reducedMotion.value || !supportsHover(event)) return
  if (previewActive.value && previewOrigin.value === 'manual') return

  clearHoverTimer()
  hoverTimer = setTimeout(() => {
    hoverTimer = null
    hoverVisibilityDocument?.removeEventListener?.(
      'visibilitychange',
      handlePendingVisibilityChange,
    )
    hoverVisibilityDocument = null
    if (pointerInside && !globalThis.document?.hidden) void startPreview('hover')
  }, 300)
  watchPendingVisibility()
}

function handlePointerLeave() {
  pointerInside = false
  clearHoverTimer()
  if (previewOrigin.value === 'hover') stopPreview()
}

function toggleManualPreview(event) {
  event?.preventDefault?.()
  event?.stopPropagation?.()
  clearHoverTimer()
  if (previewActive.value) {
    stopPreview()
    return
  }
  void startPreview('manual')
}

function handleVideoFrameReady() {
  if (previewActive.value && !previewFailed.value) previewFrameReady.value = true
}

function handleVideoError() {
  if (!previewVideoSource.value) return
  previewFailed.value = true
  stopPreview(true)
}

function handleReducedMotionChange(event) {
  reducedMotion.value = event.matches
  if (event.matches && previewOrigin.value === 'hover') stopPreview()
  if (event.matches && detailPlaybackOrigin === 'auto') stopDetailPlayback()
  if (!event.matches && hasDetailPreview.value) void startDetailPlayback('auto')
}

function enablePreviewEnvironment() {
  if (!previewEnvironmentEnabled.value || previewEnvironmentActive || !artworkRoot.value) return
  previewEnvironmentActive = true
  pageVisible.value = !globalThis.document?.hidden

  if (typeof globalThis.IntersectionObserver === 'function') {
    artworkObserver.value = new IntersectionObserver((entries) => {
      const entry = entries[0]
      if (!entry) return
      if (canPreview.value && !entry.isIntersecting) stopPreview(true)
      if (hasDetailPreview.value) {
        detailPlayerVisible.value = entry.isIntersecting
        if (entry.isIntersecting) {
          void nextTick().then(() => startDetailPlayback('auto'))
        } else {
          stopDetailPlayback()
        }
      }
    })
    artworkObserver.value.observe(artworkRoot.value)
  } else if (hasDetailPreview.value) {
    detailPlayerVisible.value = true
    void nextTick().then(() => startDetailPlayback('auto'))
  }

  reducedMotionQuery = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') || null
  if (reducedMotionQuery) {
    reducedMotion.value = reducedMotionQuery.matches
    reducedMotionQuery.addEventListener?.('change', handleReducedMotionChange)
  }

  previewVisibilityDocument = globalThis.document
  previewVisibilityDocument?.addEventListener?.('visibilitychange', handlePreviewVisibilityChange)
  mediaConnection =
    globalThis.navigator?.connection ||
    globalThis.navigator?.mozConnection ||
    globalThis.navigator?.webkitConnection ||
    null
  mediaConnection?.addEventListener?.('change', handleConnectionChange)
  constrainedConnection.value = isConstrainedConnection()
}

function disablePreviewEnvironment() {
  clearHoverTimer()
  clearDetailFrameTimer()
  pointerInside = false
  artworkObserver.value?.disconnect()
  artworkObserver.value = null
  reducedMotionQuery?.removeEventListener?.('change', handleReducedMotionChange)
  reducedMotionQuery = null
  previewVisibilityDocument?.removeEventListener?.(
    'visibilitychange',
    handlePreviewVisibilityChange,
  )
  previewVisibilityDocument = null
  mediaConnection?.removeEventListener?.('change', handleConnectionChange)
  mediaConnection = null
  previewEnvironmentActive = false
  stopPreview(true)
  stopDetailPlayback()
  detailPlayerVisible.value = false
}

watch(availableSources, () => {
  failedSources.value = new Set()
  sourceIndex.value = 0
  viewerVisible.value = false
})

watch(
  [() => locale.value, () => presentationMedia.value.preview_video_url],
  () => {
    stopPreview(true)
    previewFailed.value = false
    stopDetailPlayback()
    if (viewerKind.value === 'video') viewerVisible.value = false
    detailFrameReady.value = false
    detailPreviewFailed.value = false
    detailVideoAspectRatio.value = ''
    detailPlaying.value = false
    detailPlaybackOrigin = ''
    userPaused.value = false
    wasPlayingBeforeModal.value = false
    autoplayBlocked = false
    automaticFrameTimedOut = false
  },
  { flush: 'sync' },
)

watch(
  () => props.hoverIntent,
  (isInsideArtwork) => {
    if (isInsideArtwork) handlePointerEnter({ pointerType: 'mouse' })
    else handlePointerLeave()
  },
)

watch(previewEnvironmentEnabled, (available) => {
  if (available) enablePreviewEnvironment()
  else disablePreviewEnvironment()
})

onMounted(enablePreviewEnvironment)

onUnmounted(() => {
  viewerClosing = true
  previewVideo.value?.pause?.()
  if (previewVideo.value) previewVideo.value.muted = true
  restoreBackgroundInert()
  disablePreviewEnvironment()
  stopPreview(true)
  stopDetailPlayback()
})

watch(
  viewerImage,
  async (element, _, onCleanup) => {
    if (!element || !globalThis.matchMedia?.('(prefers-reduced-motion: no-preference)').matches)
      return
    let disposed = false
    let motion
    onCleanup(() => {
      disposed = true
      motion?.revert()
    })
    const { gsap } = await import('gsap').catch(() => ({}))
    if (disposed || !gsap || !element.isConnected) return
    motion = gsap.matchMedia()
    motion.add('(prefers-reduced-motion: no-preference)', () => {
      gsap.from(element, {
        scale: 0.98,
        opacity: 0.8,
        duration: 0.32,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      })
    })
  },
  { flush: 'post' },
)

function handleImageError(event) {
  const url = event.target.getAttribute('src')
  if (!url || failedSources.value.has(url)) return
  const activeUrl = activeSource.value?.url
  failedSources.value = new Set([...failedSources.value, url])
  const activeIndex = imageSources.value.findIndex((source) => source.url === activeUrl)
  sourceIndex.value =
    activeIndex < 0
      ? Math.min(sourceIndex.value, Math.max(0, imageSources.value.length - 1))
      : activeIndex
  if (!activeSource.value) viewerVisible.value = false
}

async function restoreFocus() {
  await nextTick()
  ;(viewerOpener.value || openButton.value || enlargeButton.value || artworkRoot.value)?.focus?.({
    preventScroll: true,
  })
  viewerOpener.value = null
}
</script>

<template>
  <div
    ref="artworkRoot"
    :class="['public-template-artwork', `public-template-artwork--${variant}`]"
    :style="artworkStyle"
    :tabindex="variant === 'detail' ? -1 : undefined"
    :aria-busy="busy"
    @pointerenter="variant !== 'home' && handlePointerEnter($event)"
    @pointerleave="variant !== 'home' && handlePointerLeave()"
  >
    <button
      v-if="variant === 'detail' && activeSource && !detailVideoVisible"
      ref="openButton"
      class="public-template-artwork-trigger"
      type="button"
      :aria-label="t('Enlarge template image')"
      aria-haspopup="dialog"
      @click="openImageViewer"
    >
      <img
        :src="activeSource.url"
        :alt="metadata.name"
        :loading="variant === 'detail' ? 'eager' : 'lazy'"
        decoding="async"
        @error="handleImageError"
      />
    </button>
    <img
      v-else-if="activeSource"
      :src="activeSource.url"
      :alt="metadata.name"
      loading="lazy"
      decoding="async"
      @error="handleImageError"
    />
    <div
      v-else
      class="public-template-artwork-fallback"
      role="img"
      :aria-label="t('gifts.fallback')"
    >
      <div class="public-template-artwork-meta">
        <span>{{ taxonomyName(template.category, locale) || t('gifts.gift') }}</span>
        <i class="pi pi-image" aria-hidden="true"></i>
      </div>
      <div class="public-template-artwork-copy">
        <small>{{ t('gifts.fallback') }}</small>
        <strong>{{ metadata.name }}</strong>
      </div>
    </div>
    <Teleport
      :to="viewerVideoMount || artworkRoot"
      :disabled="!viewerVisible || viewerKind !== 'video' || !viewerVideoMount"
    >
      <video
        v-if="hasDetailPreview"
        ref="previewVideo"
        :src="detailVideoUrl"
        :poster="activeSource?.url"
        :class="[
          'public-template-artwork-video',
          'public-template-artwork-detail-video',
          {
            'is-visible': detailVideoVisible,
            'public-template-artwork-viewer-video': viewerVisible && viewerKind === 'video',
          },
        ]"
        :preload="viewerVisible && viewerKind === 'video' ? 'metadata' : detailVideoPreload"
        :muted="!viewerVisible || viewerKind !== 'video'"
        :loop="!viewerVisible || viewerKind !== 'video'"
        :controls="viewerVisible && viewerKind === 'video'"
        :aria-hidden="viewerVisible && viewerKind === 'video' ? undefined : 'true'"
        :tabindex="viewerVisible && viewerKind === 'video' ? undefined : -1"
        playsinline
        @loadedmetadata="handleDetailMetadata"
        @loadeddata="handleDetailFrameReady"
        @play="handleDetailVideoPlay"
        @pause="handleDetailVideoPause"
        @error="handleDetailVideoError"
      ></video>
    </Teleport>
    <video
      v-if="canPreview"
      ref="previewVideo"
      :src="previewVideoSource || undefined"
      :poster="activeSource?.url"
      :class="['public-template-artwork-video', { 'is-visible': previewVisible }]"
      muted
      playsinline
      loop
      preload="none"
      aria-hidden="true"
      tabindex="-1"
      @loadeddata="handleVideoFrameReady"
      @error="handleVideoError"
    ></video>
    <button
      v-if="hasDetailPreview"
      class="public-template-artwork-detail-toggle"
      type="button"
      :aria-label="t(detailPlaying ? 'gift.detail.pauseVideo' : 'gift.detail.playVideo')"
      :aria-pressed="detailPlaying"
      @click.stop.prevent="toggleDetailPlayback"
    >
      <i class="pi" :class="detailPlaying ? 'pi-pause' : 'pi-play'" aria-hidden="true"></i>
    </button>
    <button
      v-if="variant === 'catalog' && canPreview && !previewFailed"
      class="public-template-artwork-preview-toggle"
      type="button"
      :aria-label="t(previewActive ? 'Stop preview' : 'Play preview')"
      :aria-pressed="previewActive"
      @click="toggleManualPreview"
    >
      <i class="pi" :class="previewActive ? 'pi-pause' : 'pi-play'" aria-hidden="true"></i>
      <span>{{ t(previewActive ? 'Stop preview' : 'Preview') }}</span>
    </button>
    <slot name="badge" />
  </div>

  <button
    v-if="variant === 'detail' && activeSource"
    ref="enlargeButton"
    class="public-template-artwork-detail-enlarge"
    type="button"
    aria-haspopup="dialog"
    @click="openEnlargedContent"
  >
    <i :class="detailVideoVisible ? 'pi pi-expand' : 'pi pi-search-plus'" aria-hidden="true"></i>
    {{ t(detailVideoVisible ? 'gift.detail.enlargeVideo' : 'gift.detail.enlarge') }}
  </button>

  <div
    v-if="variant === 'detail' && imageSources.length > 1"
    class="public-template-artwork-gallery"
    role="group"
    :aria-label="t('gift.detail.gallery')"
  >
    <button
      v-for="(source, index) in imageSources"
      :key="source.url"
      type="button"
      :aria-label="t('gift.detail.gallery.' + source.kind)"
      :aria-pressed="index === sourceIndex"
      @click="sourceIndex = index"
    >
      <img :src="source.url" alt="" loading="lazy" decoding="async" @error="handleImageError" />
    </button>
  </div>

  <Dialog
    v-model:visible="viewerVisible"
    modal
    block-scroll
    dismissable-mask
    :close-on-escape="true"
    :close-button-props="{ 'aria-label': t('Close') }"
    :header="t(viewerKind === 'video' ? 'gift.detail.videoPreviewTitle' : 'Template image')"
    :pt="
      viewerKind === 'video'
        ? { root: { 'aria-label': t('gift.detail.videoPreviewTitle') } }
        : undefined
    "
    class="public-template-artwork-viewer"
    @after-hide="handleViewerAfterHide"
  >
    <img
      v-if="viewerKind !== 'video' && activeSource"
      ref="viewerImage"
      class="public-template-artwork-viewer-image"
      :src="activeSource.url"
      :alt="metadata.name"
      decoding="async"
      @error="handleImageError"
    />
    <div
      v-else-if="viewerKind === 'video'"
      ref="viewerVideoMount"
      class="public-template-artwork-viewer-video-mount"
    ></div>
  </Dialog>
</template>

<style src="./public-template-artwork.css"></style>
