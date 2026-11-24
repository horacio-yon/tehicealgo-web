<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import Button from 'primevue/button'
import Card from 'primevue/card'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tag from 'primevue/tag'
import { useRouter } from 'vue-router'
import { useLocale } from '../i18n.js'
import { catalogService, formatPrice } from '../services/catalog.js'
import { pricingPath } from '../services/checkout.js'
import { guestService } from '../services/guest.js'
import {
  templateExperienceRuleState,
  templateExperienceSections,
  templateExperienceState,
  templateExperienceValue,
} from '../services/templateExperience.js'

const props = defineProps({ template: { type: Object, required: true } })
const emit = defineEmits(['close'])
const { t, locale } = useLocale()
const router = useRouter()
const experience = ref(null)
const selectedPlanKey = ref('')
const loading = ref(false)
const error = ref('')
const createError = ref('')
const creating = ref(false)
const sections = computed(() => templateExperienceSections(experience.value, selectedPlanKey.value))
const selectedPlan = computed(() => sections.value.selectedPlan)
const planOptions = computed(() =>
  (experience.value?.plans || []).map((plan) => ({ label: plan.name, value: plan.key })),
)
const state = computed(() =>
  templateExperienceState({
    loading: loading.value,
    error: error.value,
    plans: experience.value?.plans,
  }),
)
function displayPrice(price) {
  return t(formatPrice(price, locale.value === 'es' ? 'es-PE' : 'en-US'))
}

function valueFor(rule) {
  return templateExperienceValue(rule, locale.value, t)
}

function iconFor(rule) {
  return typeof rule.icon === 'string' && /^pi pi-[a-z0-9-]+$/.test(rule.icon)
    ? rule.icon
    : 'pi pi-sparkles'
}

function comparePlans() {
  router.push(pricingPath(`/catalog?template=${encodeURIComponent(props.template.slug)}`))
}

async function load() {
  loading.value = true
  error.value = ''
  experience.value = null
  try {
    const result = await catalogService.experience(props.template.slug, locale.value)
    experience.value = result.data
    selectedPlanKey.value = result.data.plans?.[0]?.key || ''
  } catch (failure) {
    error.value = failure.message
  } finally {
    loading.value = false
  }
}

async function createGift() {
  if (
    creating.value ||
    props.template.is_premium ||
    !props.template.capabilities?.anonymous_guest_create
  )
    return
  creating.value = true
  createError.value = ''
  try {
    const result = await guestService.create(props.template.id, props.template.name)
    await router.push('/guest/projects/' + result.data.id)
  } catch (failure) {
    createError.value = failure.message
  } finally {
    creating.value = false
  }
}

onMounted(load)
watch(() => [props.template.slug, locale.value], load)
</script>

<template>
  <section class="template-experience" aria-labelledby="experience-title" :aria-busy="loading">
    <div class="experience-topbar">
      <span><i class="pi pi-gift" aria-hidden="true"></i>{{ t('A gift worth opening') }}</span>
      <Button
        :label="t('Back to collection')"
        icon="pi pi-arrow-left"
        text
        severity="secondary"
        @click="emit('close')"
      />
    </div>

    <div v-if="loading" class="experience-state" role="status" aria-live="polite">
      <i class="pi pi-spin pi-spinner" aria-hidden="true"></i
      ><span>{{ t('Loading template experience...') }}</span>
    </div>
    <Message
      v-else-if="state === 'error'"
      severity="error"
      :closable="false"
      role="alert"
      class="experience-message"
    >
      <span>{{ t(error) }}</span>
      <Button :label="t('Try again')" icon="pi pi-refresh" text @click="load" />
    </Message>

    <template v-else-if="experience">
      <header class="experience-hero">
        <div class="experience-copy">
          <Tag
            :value="t('A little surprise, made personal')"
            icon="pi pi-sparkles"
            severity="warn"
          />
          <h2 id="experience-title">{{ experience.template.name }}</h2>
          <p class="experience-lede">{{ experience.template.description }}</p>
          <ul
            v-if="sections.templateFeatures.length"
            class="experience-highlights"
            :aria-label="t('What this template supports')"
          >
            <li v-for="feature in sections.templateFeatures" :key="feature.key">
              <i :class="iconFor(feature)" aria-hidden="true"></i><span>{{ feature.label }}</span>
            </li>
          </ul>
          <div class="experience-actions">
            <Button
              v-if="!template.is_premium && template.capabilities?.anonymous_guest_create"
              :label="t('Create this gift')"
              icon="pi pi-arrow-up-right"
              icon-pos="right"
              :loading="creating"
              @click="createGift"
            />
            <Button
              :label="t('Compare plans')"
              icon="pi pi-sparkles"
              severity="secondary"
              outlined
              @click="comparePlans"
            />
            <span
              v-if="template.is_premium || !template.capabilities?.anonymous_guest_create"
              class="experience-note"
              ><i class="pi pi-info-circle" aria-hidden="true"></i
              >{{ t('Individual purchase and checkout are not available yet.') }}</span
            >
          </div>
          <Message v-if="createError" severity="error" :closable="false" role="alert">{{
            t(createError)
          }}</Message>
        </div>
        <div class="experience-art" role="img" :aria-label="t('Illustrated digital gift preview')">
          <div class="preview-orbit orbit-one"></div>
          <div class="preview-orbit orbit-two"></div>
          <span class="preview-spark spark-a" aria-hidden="true">✦</span
          ><span class="preview-spark spark-b" aria-hidden="true">♡</span>
          <Card class="preview-card">
            <template #content>
              <div class="preview-card-top">
                <span class="preview-mark">m.</span
                ><span>{{ t('A little something for you') }}</span>
              </div>
              <div class="preview-envelope">
                <i class="pi pi-envelope" aria-hidden="true"></i><span aria-hidden="true">♡</span>
              </div>
              <p>{{ t('A message, a moment, a memory to keep.') }}</p>
              <span class="preview-open"
                >{{ t('Tap to discover') }} <i class="pi pi-arrow-up-right" aria-hidden="true"></i
              ></span>
            </template>
          </Card>
          <span class="preview-caption"
            >{{ t('Made to be shared') }} <i class="pi pi-heart-fill" aria-hidden="true"></i
          ></span>
        </div>
      </header>

      <section class="experience-includes" aria-labelledby="experience-includes-title">
        <div class="includes-heading">
          <div>
            <span class="experience-eyebrow">{{ t('The experience') }}</span>
            <h2 id="experience-includes-title">{{ t('What this template includes') }}</h2>
            <p>{{ t('Template capabilities are shown separately from plan benefits.') }}</p>
          </div>
          <div v-if="experience.plans.length" class="plan-picker">
            <label for="experience-plan">{{ t('Compare by plan') }}</label>
            <Select
              v-model="selectedPlanKey"
              input-id="experience-plan"
              :options="planOptions"
              option-label="label"
              option-value="value"
              overlay-class="public-select-overlay"
              :aria-label="t('Choose a public plan')"
            />
          </div>
        </div>

        <div v-if="sections.templateFeatures.length" class="template-native-section">
          <div class="feature-group-heading">
            <h3>{{ t('Built into this template') }}</h3>
          </div>
          <div class="experience-rule-grid">
            <Card
              v-for="feature in sections.templateFeatures"
              :key="feature.key"
              class="experience-rule-card template-native-card"
            >
              <template #content>
                <div class="rule-icon"><i :class="iconFor(feature)" aria-hidden="true"></i></div>
                <div class="rule-copy">
                  <h4>{{ feature.label }}</h4>
                  <p v-if="feature.description">{{ feature.description }}</p>
                  <Tag :value="valueFor(feature)" severity="success" />
                </div>
              </template>
            </Card>
          </div>
        </div>

        <div v-if="sections.hasPublicPlans" class="plan-benefits-section">
          <div class="feature-group-heading">
            <h3>{{ t('Plan benefits') }}</h3>
          </div>
          <template v-if="selectedPlan">
            <div class="selected-plan-heading">
              <div>
                <Tag
                  v-if="selectedPlan.type === null"
                  :value="t('Free reference')"
                  severity="info"
                /><Tag
                  v-else-if="selectedPlan.badge"
                  :value="selectedPlan.badge"
                  severity="contrast"
                />
                <h4>{{ selectedPlan.name }}</h4>
              </div>
              <span>{{ t('Compatible features') }}</span>
            </div>
            <div v-if="sections.planBenefits.length" class="experience-rule-grid">
              <Card
                v-for="rule in sections.planBenefits"
                :key="rule.key"
                class="experience-rule-card"
                :class="'rule-' + templateExperienceRuleState(rule)"
              >
                <template #content>
                  <div
                    class="rule-icon"
                    :class="{ muted: templateExperienceRuleState(rule) === 'unavailable' }"
                  >
                    <i :class="iconFor(rule)" aria-hidden="true"></i>
                  </div>
                  <div class="rule-copy">
                    <h4>{{ rule.label }}</h4>
                    <p v-if="rule.description">{{ rule.description }}</p>
                    <Tag
                      :value="valueFor(rule)"
                      :severity="
                        templateExperienceRuleState(rule) === 'unavailable'
                          ? 'secondary'
                          : 'success'
                      "
                    />
                  </div>
                  <i
                    v-if="templateExperienceRuleState(rule) === 'unavailable'"
                    class="pi pi-lock rule-lock"
                    :aria-label="t('Unavailable')"
                  ></i>
                </template>
              </Card>
            </div>
            <Message v-else severity="info" :closable="false" class="experience-empty">{{
              t('No public product rules are currently available for this plan and template.')
            }}</Message>
          </template>
        </div>
        <Message v-else severity="info" :closable="false" class="experience-empty">{{
          t('No public plans are available for this template yet.')
        }}</Message>
      </section>

      <section
        v-if="template.is_premium"
        class="individual-license"
        aria-labelledby="individual-license-title"
      >
        <div>
          <span class="experience-eyebrow">{{ t('Separate from plan benefits') }}</span>
          <h2 id="individual-license-title">{{ t('Individual template license') }}</h2>
          <p>
            {{ t('This template’s individual license and plan features are shown separately.') }}
          </p>
        </div>
        <div v-if="template.prices?.length" class="individual-license-list">
          <Card v-for="price in template.prices" :key="price.id" class="individual-license-card">
            <template #content>
              <strong>{{ displayPrice(price) }}</strong>
              <span>{{
                [
                  price.rights?.customize && t('Customize'),
                  price.rights?.publish && t('Publish'),
                  price.rights?.download && t('Download'),
                ]
                  .filter(Boolean)
                  .join(' · ')
              }}</span>
              <Tag :value="t('Checkout unavailable')" severity="secondary" />
            </template>
          </Card>
        </div>
        <Message v-else severity="secondary" :closable="false">{{
          t('Pricing unavailable')
        }}</Message>
      </section>
    </template>
  </section>
</template>

<style src="./template-experience.css"></style>
