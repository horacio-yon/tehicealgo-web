<script setup>
import { onMounted, onUnmounted, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'

defineProps({ title: { type: String, required: true }, railKey: { type: String, required: true } })
const { t } = useLocale()
const root = ref(null)
const viewport = ref(null)
const track = ref(null)
const previous = ref(false)
const next = ref(false)
let destination
let drag
let suppressClick = false
let resize
let observer
let animation
let disposed = false

function measure() {
  const { scrollLeft, scrollWidth, clientWidth } = viewport.value
  previous.value = scrollLeft > 2
  next.value = scrollWidth - clientWidth - scrollLeft > 2
}

function scrollTo(left) {
  const el = viewport.value
  const interrupted = destination !== undefined
  destination = Math.min(Math.max(0, left), Math.max(0, el.scrollWidth - el.clientWidth))
  if (!interrupted && Math.abs(destination - el.scrollLeft) < 1) {
    destination = undefined
    measure()
    return
  }
  el.scrollTo({
    left: destination,
    behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}

function cardStep() {
  const item = track.value.firstElementChild
  return item
    ? item.getBoundingClientRect().width + parseFloat(getComputedStyle(track.value).columnGap)
    : 0
}

function move(direction) {
  const el = viewport.value
  const step = cardStep()
  if (!step) return
  const count = Math.max(1, Math.floor((el.clientWidth + 1) / step))
  const start = destination ?? el.scrollLeft
  scrollTo(start + direction * step * count)
}

function resetDestination() {
  destination = undefined
}

function keyboard(event) {
  if (!previous.value && !next.value) return
  if (event.key === 'ArrowRight') move(1)
  else if (event.key === 'ArrowLeft') move(-1)
  else return
  event.preventDefault()
}

function startDrag(event) {
  suppressClick = false
  resetDestination()
  if (event.pointerType !== 'mouse' || event.button !== 0 || (!previous.value && !next.value))
    return
  drag = { id: event.pointerId, x: event.clientX, left: viewport.value.scrollLeft, moved: false }
}

function dragRail(event) {
  if (drag?.id !== event.pointerId) return
  const el = viewport.value
  const distance = event.clientX - drag.x
  if (!drag.moved) {
    if (Math.abs(distance) < 7) return
    drag.moved = true
    suppressClick = true
    el.classList.add('is-dragging')
    el.setPointerCapture(event.pointerId)
  }
  el.scrollTo({ left: drag.left - distance, behavior: 'instant' })
}

function endDrag(event) {
  if (drag?.id !== event.pointerId) return
  const moved = drag.moved
  drag = undefined
  if (!moved) return
  const el = viewport.value
  const left = el.scrollLeft
  el.classList.remove('is-dragging')
  const step = cardStep()
  if (step) scrollTo(Math.round(left / step) * step)
}

function blockDragClick(event) {
  if (!suppressClick || event.detail === 0) return
  suppressClick = false
  event.preventDefault()
  event.stopPropagation()
}

onMounted(() => {
  resize = new ResizeObserver(() => {
    resetDestination()
    measure()
  })
  resize.observe(viewport.value)
  resize.observe(track.value)
  if (!matchMedia('(prefers-reduced-motion: no-preference)').matches) return
  observer = new IntersectionObserver(
    async ([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      const library = await import('gsap').catch(() => null)
      if (!library || disposed || !matchMedia('(prefers-reduced-motion: no-preference)').matches)
        return
      animation = library.gsap.from([root.value.firstElementChild, ...track.value.children], {
        y: 9,
        opacity: 0.75,
        duration: 0.36,
        stagger: 0.035,
        ease: 'power2.out',
        clearProps: 'opacity,transform',
      })
    },
    { threshold: 0.12 },
  )
  observer.observe(root.value)
})
onUnmounted(() => {
  disposed = true
  resize?.disconnect()
  observer?.disconnect()
  animation?.revert()
})
</script>

<template>
  <section ref="root" class="catalog-rail" :aria-label="title">
    <div class="catalog-rail-heading">
      <h2>{{ title }}</h2>
      <div class="catalog-rail-actions">
        <slot name="action" />
        <div v-if="previous || next" class="catalog-rail-buttons">
          <button
            type="button"
            :disabled="!previous"
            :aria-label="t('catalog.previous') + ' · ' + title"
            @click="move(-1)"
          >
            <i class="pi pi-angle-left" aria-hidden="true"></i>
          </button>
          <button
            type="button"
            :disabled="!next"
            :aria-label="t('catalog.next') + ' · ' + title"
            @click="move(1)"
          >
            <i class="pi pi-angle-right" aria-hidden="true"></i>
          </button>
        </div>
      </div>
    </div>
    <div
      ref="viewport"
      class="catalog-rail-viewport"
      role="group"
      :data-catalog-rail="railKey"
      :tabindex="previous || next ? 0 : undefined"
      :aria-label="title"
      @scroll.passive="measure"
      @scrollend="resetDestination"
      @wheel.passive="resetDestination"
      @keydown.self="keyboard"
      @pointerdown="startDrag"
      @pointermove="dragRail"
      @pointerup="endDrag"
      @pointercancel="endDrag"
      @lostpointercapture.self="endDrag"
      @pointerleave="!drag?.moved && endDrag($event)"
      @click.capture="blockDragClick"
      @dragstart.prevent
    >
      <div ref="track" class="catalog-rail-track">
        <slot />
      </div>
    </div>
  </section>
</template>
