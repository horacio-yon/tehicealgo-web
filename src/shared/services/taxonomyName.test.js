import assert from 'node:assert/strict'
import test from 'node:test'
import { computed, ref } from 'vue'
import { taxonomyName } from './taxonomyName.js'

test('taxonomy names react to locale and edits without replacing raw fields or using public_name', () => {
  const locale = ref('es')
  const item = ref({
    name: 'Adaptable',
    name_en: 'Custom responsive name',
    public_name: 'Legacy',
    slug: 'responsive',
  })
  const name = computed(() => taxonomyName(item.value, locale.value))
  assert.equal(name.value, 'Adaptable')
  locale.value = 'en'
  assert.equal(name.value, 'Custom responsive name')
  for (const absent of [null, '', '   ', undefined]) {
    item.value.name_en = absent
    assert.equal(name.value, 'Adaptable')
  }
  item.value.name_en = 'New translation'
  assert.equal(name.value, 'New translation')
  locale.value = 'es'
  assert.equal(name.value, 'Adaptable')
  assert.equal(item.value.name_en, 'New translation')
  assert.equal(item.value.slug, 'responsive')
  assert.equal(taxonomyName(null, 'en'), '')
})
