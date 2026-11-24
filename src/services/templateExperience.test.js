import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  templateExperienceRuleState,
  templateExperienceSections,
  templateExperienceState,
  templateExperienceValue,
} from './templateExperience.js'

test('template experience shows loading, error, empty and ready states distinctly', () => {
  assert.equal(templateExperienceState({ loading: true, error: '', plans: [] }), 'loading')
  assert.equal(
    templateExperienceState({ loading: false, error: 'unavailable', plans: [] }),
    'error',
  )
  assert.equal(templateExperienceState({ loading: false, error: '', plans: [] }), 'empty')
  assert.equal(
    templateExperienceState({ loading: false, error: '', plans: [{ key: 'data-plan' }] }),
    'ready',
  )
})

test('template experience rules use the backend compatibility state', () => {
  assert.equal(templateExperienceRuleState({ included: true }), 'included')
  assert.equal(templateExperienceRuleState({ included: false }), 'unavailable')
  assert.equal(templateExperienceRuleState({}), 'included')
  assert.equal(
    templateExperienceValue(
      { included: false, availability: 'excluded_by_plan' },
      'en',
      (key) => key,
    ),
    'Not included in this plan',
  )
  assert.equal(
    templateExperienceValue(
      { included: false, availability: 'unsupported_by_template' },
      'en',
      (key) => key,
    ),
    'Not supported by this template',
  )
})

test('technical limits and lifetime modes use customer-readable values', () => {
  const translate = (key) => key
  const value = (key, raw, type = 'number') =>
    templateExperienceValue(
      {
        key,
        value: raw,
        value_type: type,
        included: true,
      },
      'en',
      translate,
    )

  assert.equal(value('max_image_upload_kilobytes', 3072), '3 MiB per uploaded image')
  assert.equal(value('max_processed_image_bytes', 5 * 1024 * 1024), '5 MiB after processing')
  assert.equal(value('max_project_bytes', 50 * 1024 * 1024), '50 MiB per project')
  assert.equal(value('max_images', 20), '20 images')
  assert.equal(value('max_projects', 100), '100 projects')
  assert.equal(value('page_lifetime_value', 12), '12 hours')
  assert.equal(value('page_lifetime_mode', 'plan_period', 'enum'), 'While the plan is active')
  assert.equal(value('page_lifetime_mode', 'permanent', 'enum'), 'Permanent')
  assert.equal(value('link_duration_hours', 1, 'duration'), '1 hour')
  assert.equal(value('unknown_enum', 'internal_value', 'enum'), 'Not available for this experience')
})

test('template-native capabilities remain available without public plans', () => {
  const capabilities = [{ key: 'max_images', label: 'Image capacity', value: 12 }]
  const sections = templateExperienceSections({ template_features: capabilities, plans: [] }, '')

  assert.equal(sections.hasPublicPlans, false)
  assert.deepEqual(sections.templateFeatures, capabilities)
  assert.deepEqual(sections.planBenefits, [])
})

test('the includes section renders native capabilities independently of the plan selector', async () => {
  const component = await readFile(
    new URL('../components/TemplateExperienceDetail.vue', import.meta.url),
    'utf8',
  )

  assert.match(
    component,
    /v-if="sections\.templateFeatures\.length" class="template-native-section"/,
  )
  assert.match(component, /v-for="feature in sections\.templateFeatures"/)
  assert.match(component, /v-for="rule in sections\.planBenefits"/)
  assert.match(component, /v-if="sections\.hasPublicPlans" class="plan-benefits-section"/)
  assert.match(component, /selectedPlan\.type === null/)
})

test('changing the selected plan changes plan benefits without changing template capabilities', () => {
  const capabilities = [{ key: 'interactive_feature', label: 'Interactive feature' }]
  const experience = {
    template_features: capabilities,
    plans: [
      { key: 'free', rules: [{ key: 'max_images', value: 12 }] },
      { key: 'paid', rules: [{ key: 'max_images', value: 20 }] },
    ],
  }
  const free = templateExperienceSections(experience, 'free')
  const paid = templateExperienceSections(experience, 'paid')

  assert.deepEqual(free.templateFeatures, paid.templateFeatures)
  assert.notDeepEqual(free.planBenefits, paid.planBenefits)
  assert.equal(free.planBenefits[0].value, 12)
  assert.equal(paid.planBenefits[0].value, 20)
})

test('template detail adapts to narrow screens and reduced-motion preferences', async () => {
  const styles = await readFile(
    new URL('../components/template-experience.css', import.meta.url),
    'utf8',
  )
  assert.match(styles, /@media \(max-width: 650px\)/)
  assert.match(styles, /\.experience-rule-grid\s*\{\s*grid-template-columns: 1fr;/)
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/)
})
