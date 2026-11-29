const viewportPlayback = 'play pause resume pause'

const scenes = {
  selection(timeline, find, start) {
    timeline
      .from(find('[data-how-left]'), { x: 49, y: -7, rotation: 15, duration: 0.7 }, start)
      .from(
        find('[data-how-right]'),
        { x: -51, y: -4, rotation: -15, duration: 0.76 },
        start + 0.08,
      )
      .from(find('[data-how-center]'), { y: 14, scale: 0.86, duration: 0.59 }, start + 0.24)
      .from(
        find('[data-how-pick]'),
        { opacity: 0, scale: 0.55, ease: 'back.out(1.6)', duration: 0.32 },
        start + 0.77,
      )
  },
  acquisition(timeline, find, start) {
    timeline
      .from(
        find('[data-how-lid]'),
        { x: 24, y: 65, rotation: 10, svgOrigin: '130 41', duration: 0.83 },
        start,
      )
      .from(
        find('[data-how-confirm]'),
        { y: 49, opacity: 0, scale: 0.76, duration: 0.66 },
        start + 0.32,
      )
  },
  personalize(timeline, find, start) {
    const writing = { duration: 0.95, ease: 'power1.inOut' }
    timeline
      .from(find('[data-how-content]'), { opacity: 0, y: 6, duration: 0.42 }, start)
      .from(
        find('[data-how-pencil]'),
        { x: -62, duration: writing.duration, ease: writing.ease },
        start + 0.38,
      )
      .fromTo(
        find('[data-how-ink]'),
        { attr: { width: 0 } },
        { attr: { width: 68 }, ...writing },
        start + 0.38,
      )
  },
  share(timeline, find, start) {
    timeline
      .from(
        find('[data-how-phone]'),
        { y: 12, x: 15, rotation: 5, scale: 0.93, opacity: 0, duration: 0.57 },
        start,
      )
      .from(find('[data-how-dedication]'), { scale: 0.9, opacity: 0, duration: 0.39 }, start + 0.32)
      .from(find('[data-how-link]'), { x: 39, y: 7, opacity: 0, duration: 0.56 }, start + 0.57)
      .from(
        find('[data-how-send]'),
        { x: -67, y: 13, rotation: -8, opacity: 0, duration: 0.57 },
        start + 0.9,
      )
      .from(
        find('[data-how-flight], [data-how-sparks]'),
        { opacity: 0, stagger: 0.14, duration: 0.41 },
        start + 1.02,
      )
  },
}

export function animateHowItWorks(gsap, root) {
  const find = gsap.utils.selector(root)
  const intro = gsap.timeline({
    defaults: { ease: 'power2.out', duration: 0.55 },
    scrollTrigger: {
      trigger: find('[data-how-header]')[0],
      start: 'top 92%',
      endTrigger: root,
      end: 'bottom top',
      toggleActions: viewportPlayback,
    },
  })
  intro
    .from(find('[data-how-header] > *'), { y: 9, stagger: 0.08 })
    .from(find('[data-how-track]'), { '--how-track-progress': 0, duration: 0.9 }, 0.16)

  find('[data-how-scene]').forEach((scene, index) => {
    const number = scene.parentElement.querySelector('[data-how-number]')
    const start = 0.1 + index * 0.16
    const timeline = gsap.timeline({
      defaults: { ease: 'power3.out', transformOrigin: '50% 50%' },
      scrollTrigger: {
        trigger: scene,
        start: 'top 94%',
        end: 'bottom top',
        toggleActions: viewportPlayback,
      },
    })
    timeline.from(number, { scale: 0.85, duration: 0.36 }, start - 0.1)
    scenes[scene.dataset.howScene](timeline, gsap.utils.selector(scene), start)
  })

  const [cta] = find('[data-how-cta]')
  gsap.from(cta, {
    y: 8,
    duration: 0.5,
    scrollTrigger: {
      trigger: cta,
      start: 'top 94%',
      end: 'bottom top',
      toggleActions: viewportPlayback,
    },
  })
}
