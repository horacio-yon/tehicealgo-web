import assert from 'node:assert/strict'
import test from 'node:test'
import { computed, ref } from 'vue'
import { templatePresentationMedia } from './templatePresentationMedia.js'

test('presentation media resolves English cover and video independently without filling raw fields', () => {
  const locale = ref('en')
  const template = ref({
    cover: { url: '/es.webp' },
    cover_en: null,
    preview_video_url: '/es.mp4',
    preview_video_en_url: '/en.mp4',
  })
  const media = computed(() => templatePresentationMedia(template.value, locale.value))
  assert.equal(media.value.cover.url, '/es.webp')
  assert.equal(media.value.preview_video_url, '/en.mp4')
  template.value.cover_en = { url: '/en.webp' }
  template.value.preview_video_en_url = null
  assert.equal(media.value.cover.url, '/en.webp')
  assert.equal(media.value.preview_video_url, '/es.mp4')
  locale.value = 'es'
  assert.equal(media.value.cover.url, '/es.webp')
  assert.equal(template.value.preview_video_en_url, null)
  assert.deepEqual(templatePresentationMedia(null, 'en'), { cover: null, preview_video_url: null })
})
