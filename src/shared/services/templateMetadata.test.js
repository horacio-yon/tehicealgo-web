import assert from 'node:assert/strict'
import test from 'node:test'
import { computed, ref } from 'vue'
import { templateMetadata } from './templateMetadata.js'

test('template metadata falls back independently and follows reactive language and content', () => {
  const language = ref('en')
  const template = ref({
    name: 'Original',
    description: 'Descripcion ES',
    name_en: 'English',
    description_en: null,
  })
  const metadata = computed(() => templateMetadata(template.value, language.value))
  assert.deepEqual(metadata.value, { name: 'English', description: 'Descripcion ES' })
  template.value.description_en = 'English description'
  template.value.name_en = '   '
  assert.deepEqual(metadata.value, { name: 'Original', description: 'English description' })
  language.value = 'es'
  assert.deepEqual(metadata.value, { name: 'Original', description: 'Descripcion ES' })
  language.value = 'US'
  assert.equal(metadata.value.name, 'Original')
  assert.equal(template.value.description_en, 'English description')
  assert.deepEqual(templateMetadata(null, 'en'), { name: '', description: '' })
})
