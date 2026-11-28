import { ref, watch } from 'vue'

export const chapterDuration = 4
const settledChapterTime = 2
const revealOffsets = {
  letter: { y: 74, rotation: -8 },
  gift: { y: 65, rotation: -5, scale: 0.92, svgOrigin: '250 153' },
  dedication: { x: 34, rotation: 2 },
  birthday: { y: 24, scale: 0.94 },
  surprise: { y: 28, rotation: 5, scale: 0.9 },
}
const closedPoses = {
  letter: { rotationX: 0 },
  gift: { x: 0, y: 0, rotation: 0 },
  dedication: { rotationY: -78 },
  surprise: { x: 36, rotation: 9, opacity: 0 },
}

export function useAuthScene(stage, chapters, progressTrack) {
  const current = ref(0)
  const playing = ref(false)
  const finished = ref(false)
  const motionAvailable = ref(false)
  let timeline
  let updatePlayback = () => {}
  function updateProgress() {
    const elapsed = timeline ? timeline.time() - current.value * chapterDuration : chapterDuration
    const progress = Math.min(1, Math.max(0, elapsed / chapterDuration))
    progressTrack.value?.style.setProperty('--chapter-progress', progress)
  }

  function next() {
    const index = (current.value + 1) % chapters.length
    current.value = index
    finished.value = false
    timeline?.seek(index * chapterDuration + (playing.value ? 0 : settledChapterTime))
    updateProgress()
    updatePlayback()
  }

  function togglePlayback() {
    if (!timeline) return
    if (finished.value) {
      current.value = 0
      timeline.seek(0)
      updateProgress()
      finished.value = false
    }
    playing.value = !playing.value
    updatePlayback()
  }

  watch(
    stage,
    async (element, _, onCleanup) => {
      if (!element) return
      let disposed = false
      let media
      onCleanup(() => {
        disposed = true
        media?.revert()
      })

      const { gsap } = await import('gsap').catch(() => ({}))
      if (disposed || !gsap) return
      media = gsap.matchMedia()
      media.add(
        '(prefers-reduced-motion: no-preference)',
        () => {
          const scenes = [...element.querySelectorAll('[data-chapter]')]
          let inView = true
          let pointerTweens = []
          motionAvailable.value = true
          playing.value = true
          timeline = gsap.timeline({
            paused: true,
            onUpdate: updateProgress,
            onComplete() {
              playing.value = false
              finished.value = true
            },
          })

          gsap.set(scenes, { autoAlpha: 0 })
          scenes.forEach((scene, index) => {
            const chapter = chapters[index]
            const start = index * chapterDuration
            const reveal = scene.querySelector('[data-reveal]')
            const open = scene.querySelector('[data-open]')
            const glints = scene.querySelectorAll('[data-glint]')
            timeline
              .call(
                () => {
                  current.value = index
                },
                [],
                start,
              )
              .set([reveal, ...glints], { opacity: 0 }, start)
              .fromTo(
                scene,
                { autoAlpha: 0, x: index ? 27 : 0, scale: 0.965 },
                {
                  autoAlpha: 1,
                  x: 0,
                  scale: 1,
                  duration: 0.72,
                  ease: 'power2.out',
                  immediateRender: false,
                },
                start,
              )
            if (open) {
              timeline.from(
                open,
                {
                  ...closedPoses[chapter],
                  duration: 0.96,
                  ease: 'power3.inOut',
                  immediateRender: false,
                },
                start,
              )
              if (chapter === 'gift') timeline.addLabel('gift-lid-open', '>')
            }
            timeline.fromTo(
              reveal,
              { opacity: 0, ...revealOffsets[chapter] },
              {
                opacity: 1,
                x: 0,
                y: 0,
                rotation: chapter === 'letter' ? 2 : 0,
                scale: 1,
                duration: 0.82,
                ease: 'power3.out',
                immediateRender: false,
              },
              chapter === 'gift' ? 'gift-lid-open+=0.07' : start + 0.51,
            )
            timeline.fromTo(
              glints,
              { opacity: 0, scale: 0.45 },
              { opacity: 1, scale: 1, stagger: 0.1, duration: 0.42, immediateRender: false },
              start + 1.16,
            )
            if (index < scenes.length - 1) {
              timeline.to(
                scene,
                { autoAlpha: 0, x: -22, scale: 1.025, duration: 0.59, ease: 'power2.inOut' },
                start + chapterDuration,
              )
            }
          })
          timeline.to({}, { duration: 1 }, scenes.length * chapterDuration - 1)
          timeline.seek(current.value * chapterDuration)
          updateProgress()

          updatePlayback = () => {
            const visible = !document.hidden && inView
            timeline.paused(!playing.value || !visible)
            if (!visible) pointerTweens.forEach((tween) => tween.pause())
          }
          const observer = new IntersectionObserver(([entry]) => {
            inView = entry.isIntersecting
            updatePlayback()
          })
          observer.observe(element)
          document.addEventListener('visibilitychange', updatePlayback)

          const pointerMedia = gsap.matchMedia()
          pointerMedia.add('(min-width: 981px) and (hover: hover) and (pointer: fine)', () => {
            const layers = [...element.querySelectorAll('[data-depth]')].map((layer) => ({
              depth: Number(layer.dataset.depth),
              x: gsap.quickTo(layer, 'x', { duration: 0.55, ease: 'power3.out' }),
              y: gsap.quickTo(layer, 'y', { duration: 0.55, ease: 'power3.out' }),
            }))
            pointerTweens = layers.flatMap(({ x, y }) => [x.tween, y.tween])
            const move = (event) => {
              if (event.pointerType !== 'mouse' || document.hidden || !inView || !playing.value)
                return
              const bounds = element.getBoundingClientRect()
              const x = (event.clientX - bounds.left) / bounds.width - 0.5
              const y = (event.clientY - bounds.top) / bounds.height - 0.5
              layers.forEach((layer) => {
                layer.x(x * layer.depth)
                layer.y(y * layer.depth)
              })
            }
            const reset = () =>
              layers.forEach(({ x, y }) => {
                x(0)
                y(0)
              })
            element.addEventListener('pointermove', move, { passive: true })
            element.addEventListener('pointerleave', reset)
            return () => {
              element.removeEventListener('pointermove', move)
              element.removeEventListener('pointerleave', reset)
              pointerTweens = []
            }
          })

          updatePlayback()
          return () => {
            document.removeEventListener('visibilitychange', updatePlayback)
            observer.disconnect()
            pointerMedia.revert()
            timeline = undefined
            updatePlayback = () => {}
            motionAvailable.value = false
            playing.value = false
            finished.value = false
            updateProgress()
          }
        },
        element,
      )
    },
    { flush: 'post' },
  )

  return { current, playing, finished, motionAvailable, next, togglePlayback }
}
