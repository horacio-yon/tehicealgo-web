import { onMounted, onUnmounted, ref } from 'vue'

const clamp = (value, min, max) => Math.min(max, Math.max(min, value))
const wrap = (value, length) => ((value % length) + length) % length

export function useCollectionCoverflow(stage, group, count) {
  const active = ref(0)
  const dragging = ref(false)
  const cursor = { position: 0 }
  let slides = []
  let destination = 0
  let step = 1
  let mode = 'desktop'
  let gesture
  let suppressClick = false
  let gsap
  let snap
  let reveal
  let resize
  let observer
  let motion
  let disposed = false

  function offset(index, position) {
    if (count() <= 2) return index - position
    const half = count() / 2
    return wrap(index - position + half, count()) - half
  }

  function render() {
    const mobile = mode === 'mobile'
    const visibleDistance = mode === 'desktop' && count() >= 5 ? 2.5 : 1.48
    const fadeEdge = Math.min(visibleDistance, count() > 2 ? count() / 2 : Infinity)
    slides.forEach((slide, index) => {
      const distance = offset(index, cursor.position)
      const depth = Math.abs(distance)
      // Fade the outer slot before its wrapped position crosses to the other side.
      const fade = clamp((fadeEdge - depth) / (mode === 'desktop' ? 0.5 : 0.46), 0, 1)
      const alpha = Math.max(0.28, 1 - depth * (mobile ? 0.28 : 0.23)) * fade
      const scale = Math.max(0.65, 1 - depth * (mobile ? 0.105 : 0.14))
      const rotation = -clamp(distance, -2, 2) * (mobile ? 6 : 10)
      slide.style.transform = `translate3d(${distance * step}px, ${depth * 10}px, ${-depth * (mobile ? 24 : 45)}px) rotateY(${rotation}deg) scale(${scale})`
      slide.style.opacity = alpha
      slide.style.zIndex = Math.round(100 - depth * 10)
      slide.style.visibility = alpha > 0.01 ? 'visible' : 'hidden'
      slide.style.pointerEvents = alpha > 0.12 ? '' : 'none'
    })
  }

  function measure() {
    mode = getComputedStyle(stage.value).getPropertyValue('--cover-mode').trim()
    const card = slides[0]?.offsetWidth || 1
    const width = stage.value.clientWidth
    if (mode === 'mobile') step = card * 0.75
    else if (mode === 'tablet') step = Math.min(card * 0.76, (width - card * 0.85) / 2)
    else step = Math.min(card * 0.7, (width - card * 0.72 - 24) / 4)
    step = Math.max(1, step)
    render()
  }

  function finish() {
    cursor.position = destination = wrap(destination, count())
    const next = destination
    if (next !== active.value && slides[active.value]?.contains(document.activeElement)) {
      group.value?.focus({ preventScroll: true })
    }
    active.value = next
    render()
  }

  function move(target, flick = false) {
    if (count() < 2) return
    snap?.kill()
    destination = count() === 2 ? wrap(target, 2) : target
    if (!gsap || motion.matches || Math.abs(destination - cursor.position) < 0.001) {
      finish()
      return
    }
    snap = gsap.to(cursor, {
      position: destination,
      duration: flick ? 0.54 : 0.64,
      ease: flick ? 'power3.out' : 'power3.inOut',
      onUpdate: render,
      onComplete: finish,
    })
  }

  function stepBy(direction) {
    move(destination + direction)
  }

  function select(index) {
    move(destination + offset(index, destination))
  }

  function onKey(event) {
    if (count() < 2 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    if (event.key === 'ArrowLeft') stepBy(-1)
    else if (event.key === 'ArrowRight') stepBy(1)
    else if (event.key === 'Home') select(0)
    else if (event.key === 'End') select(count() - 1)
    else return
    event.preventDefault()
  }

  function onPointerDown(event) {
    if (count() < 2 || !event.isPrimary || event.button !== 0) return
    reveal?.progress(1)
    suppressClick = false
    gesture = {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      lastX: event.clientX,
      time: event.timeStamp,
      speed: 0,
    }
  }

  function onPointerMove(event) {
    if (!gesture || event.pointerId !== gesture.id) return
    const dx = event.clientX - gesture.x
    const dy = event.clientY - gesture.y
    if (!dragging.value) {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
        gesture = undefined
        return
      }
      if (Math.abs(dx) < 8) return
      snap?.kill()
      gesture.start = cursor.position
      dragging.value = true
      suppressClick = true
      stage.value.setPointerCapture(event.pointerId)
    }
    const elapsed = event.timeStamp - gesture.time
    if (elapsed > 0) {
      const speed = (gesture.lastX - event.clientX) / elapsed
      gesture.speed = elapsed > 90 ? speed : gesture.speed * 0.35 + speed * 0.65
    }
    gesture.lastX = event.clientX
    gesture.time = event.timeStamp
    const position = gesture.start - dx / step
    cursor.position = count() === 2 ? clamp(position, 0, 1) : position
    render()
  }

  function onPointerEnd(event) {
    if (!gesture || event.pointerId !== gesture.id) return
    if (dragging.value) {
      const coast =
        event.type === 'pointerup' && event.timeStamp - gesture.time < 90 && !motion.matches
          ? clamp((gesture.speed * 145) / step, -0.72, 0.72)
          : 0
      const target = Math.round(cursor.position + coast)
      move(count() === 2 ? clamp(target, 0, 1) : target, true)
    }
    dragging.value = false
    gesture = undefined
  }

  function onClick(event) {
    if (suppressClick && event.detail > 0) {
      suppressClick = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    const slide = event.target.closest('[data-cover-index]')
    if (!slide) return
    const index = Number(slide.dataset.coverIndex)
    if (index === active.value && (!snap?.isActive() || event.detail === 0)) return
    event.preventDefault()
    event.stopPropagation()
    select(index)
  }

  function onMotionChange() {
    if (!motion.matches) return
    if (snap?.isActive()) {
      snap.kill()
      finish()
    }
    reveal?.progress(1)
  }

  onMounted(async () => {
    slides = [...stage.value.querySelectorAll('[data-cover-index]')]
    motion = matchMedia('(prefers-reduced-motion: reduce)')
    motion.addEventListener('change', onMotionChange)
    measure()
    resize = new ResizeObserver(measure)
    resize.observe(stage.value)

    const library = await import('gsap').catch(() => null)
    if (disposed || !library) return
    gsap = library.gsap
    if (motion.matches) return
    observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || disposed) return
        observer.disconnect()
        if (motion.matches || group.value.contains(document.activeElement)) return
        reveal = gsap.from(stage.value, {
          opacity: 0.42,
          y: 16,
          duration: 0.66,
          ease: 'power2.out',
          clearProps: 'opacity,transform',
        })
      },
      { threshold: 0.16 },
    )
    observer.observe(stage.value)
  })

  onUnmounted(() => {
    disposed = true
    snap?.kill()
    reveal?.kill()
    resize?.disconnect()
    observer?.disconnect()
    motion?.removeEventListener('change', onMotionChange)
  })

  return {
    active,
    dragging,
    onClick,
    onKey,
    onPointerDown,
    onPointerMove,
    onPointerEnd,
    select,
    stepBy,
  }
}
