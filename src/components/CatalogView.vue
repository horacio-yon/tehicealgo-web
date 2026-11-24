<script setup>
import { useLocale } from '../i18n.js'
const { t, locale } = useLocale()
import { nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Message from 'primevue/message'
import { catalogService, formatPrice, templateForCheckoutReturn } from '../services/catalog'
import { allowedCheckoutReturnPath, consumeCheckoutConfirmation } from '../services/checkout.js'
import { guestService } from '../services/guest.js'
import TemplateExperienceDetail from './TemplateExperienceDetail.vue'

function displayPrice(price) {
  return t(formatPrice(price, locale.value === 'es' ? 'es-PE' : 'en-US'))
}

const filters = reactive({
  q: new URLSearchParams(location.search).get('q') || '',
  category: '',
  tier: '',
  sort: 'latest',
  tags: [],
})
const categories = ref([])
const tags = ref([])
const templates = ref([])
const meta = ref(null)
const selected = ref(null)
const detailTrigger = ref(null)
const loading = ref(false)
const detailLoading = ref(false)
const error = ref('')
const detailError = ref('')
const fieldErrors = ref({})
const resultsContainer = ref(null)
const resultsMinHeight = ref(480)
const router = useRouter()
const route = useRoute()
const creatingGuestGift = ref(false)
const createGuestError = ref('')
const checkoutConfirmation = ref(null)
let listRequest = 0
let detailRequest = 0

async function load(page = 1) {
  resultsMinHeight.value = Math.max(
    resultsMinHeight.value,
    resultsContainer.value?.offsetHeight || 0,
  )
  const request = ++listRequest
  loading.value = true
  error.value = ''
  fieldErrors.value = {}
  try {
    const result = await catalogService.list({ ...filters, page, per_page: 12 })
    if (request !== listRequest) return
    templates.value = result.data
    meta.value = result.meta
    const requestedSlug = typeof route.query.template === 'string' ? route.query.template : ''
    const returnedTemplate = templateForCheckoutReturn(templates.value, requestedSlug)
    if (returnedTemplate) await openTemplate(returnedTemplate)
  } catch (failure) {
    if (request !== listRequest) return
    templates.value = []
    meta.value = null
    error.value = failure.message
    fieldErrors.value = failure.errors || {}
  } finally {
    if (request === listRequest) loading.value = false
  }
}

async function openTemplate(template, event) {
  detailTrigger.value = event?.currentTarget || null
  const request = ++detailRequest
  detailError.value = ''
  selected.value = null
  detailLoading.value = true
  try {
    const result = await catalogService.detail(template.slug)
    if (request === detailRequest) selected.value = result.data
  } catch (failure) {
    if (request === detailRequest) detailError.value = failure.message
  } finally {
    if (request === detailRequest) detailLoading.value = false
  }
}

async function createGuestGift() {
  if (
    !selected.value ||
    selected.value.is_premium ||
    !selected.value.capabilities?.anonymous_guest_create ||
    creatingGuestGift.value
  )
    return
  creatingGuestGift.value = true
  createGuestError.value = ''
  try {
    const result = await guestService.create(selected.value.id, selected.value.name)
    await router.push('/guest/projects/' + result.data.id)
  } catch (failure) {
    createGuestError.value = failure.message
  } finally {
    creatingGuestGift.value = false
  }
}

function closeDetail() {
  detailRequest++
  selected.value = null
  detailError.value = ''
  detailLoading.value = false
  nextTick(() => detailTrigger.value?.focus())
  if (typeof route.query.template === 'string') router.replace('/catalog')
}

function clearFilters() {
  Object.assign(filters, { q: '', category: '', tier: '', sort: 'latest', tags: [] })
  load()
}

onMounted(() => {
  const returnPath =
    typeof route.query.template === 'string'
      ? allowedCheckoutReturnPath(`/catalog?template=${encodeURIComponent(route.query.template)}`)
      : null
  checkoutConfirmation.value = consumeCheckoutConfirmation(returnPath)
  load()
  Promise.allSettled([catalogService.categories(), catalogService.tags()]).then(
    ([categoryResult, tagResult]) => {
      if (categoryResult.status === 'fulfilled') categories.value = categoryResult.value.data
      if (tagResult.status === 'fulfilled') tags.value = tagResult.value.data
    },
  )
})
onUnmounted(() => {
  listRequest++
  detailRequest++
})
</script>

<template>
  <section class="catalog public-container public-section" aria-labelledby="catalog-title">
    <div class="catalog-topline">
      <span class="public-eyebrow">{{ t('THE TEMPLATE COLLECTION') }}</span>
      <RouterLink class="catalog-workspace-link" to="/dashboard">
        {{ t('Your workspace') }} <span aria-hidden="true">→</span>
      </RouterLink>
    </div>
    <Message
      v-if="checkoutConfirmation"
      severity="success"
      :closable="false"
      role="status"
      class="catalog-payment-confirmation"
    >
      {{ t('Your payment is confirmed and your access period is active.') }}
    </Message>
    <header class="catalog-heading">
      <h1 id="catalog-title" class="public-title">
        {{ t('catalog.headline') }} <em>{{ t('catalog.headlineAccent') }}</em>
      </h1>
      <p>{{ t('Explore web templates for your next idea.') }}</p>
    </header>
    <form class="catalog-filters" @submit.prevent="load()">
      <label class="catalog-search"
        >{{ t('Search')
        }}<input
          v-model="filters.q"
          type="search"
          maxlength="100"
          :placeholder="t('catalog.searchPlaceholder')"
      /></label>
      <label
        >{{ t('Category')
        }}<input
          v-model="filters.category"
          list="catalog-categories"
          :placeholder="t('All categories')"
        /><datalist id="catalog-categories">
          <option v-for="category in categories" :key="category.id" :value="category.slug">
            {{ category.name }}
          </option>
        </datalist></label
      >
      <label
        >{{ t('Collection')
        }}<select v-model="filters.tier">
          <option value="">{{ t('All templates') }}</option>
          <option value="free">{{ t('Free') }}</option>
          <option value="premium">{{ t('Premium') }}</option>
        </select></label
      >
      <label
        >{{ t('Sort by')
        }}<select v-model="filters.sort">
          <option value="latest">{{ t('Latest published') }}</option>
          <option value="name">{{ t('Name') }}</option>
        </select></label
      >
      <button :disabled="loading" class="catalog-search-button">{{ t('Search') }}</button>
      <fieldset v-if="tags.length" class="catalog-tags">
        <legend>{{ t('Match all selected tags') }}</legend>
        <label v-for="tag in tags" :key="tag.id"
          ><input
            v-model="filters.tags"
            type="checkbox"
            :value="tag.slug"
            :disabled="!filters.tags.includes(tag.slug) && filters.tags.length >= 10"
          />{{ tag.name }}</label
        >
      </fieldset>
    </form>
    <div v-if="error" class="catalog-error" role="alert">
      <p>{{ t(error) }}</p>
      <p v-for="(messages, field) in fieldErrors" :key="field">
        {{ messages.map((message) => t(message)).join(' ') }}
      </p>
      <button @click="load()">{{ t('Try again') }}</button>
    </div>
    <p v-if="loading" class="catalog-status" role="status">{{ t('catalog.loading') }}</p>
    <div
      ref="resultsContainer"
      class="catalog-results"
      :style="{ minHeight: resultsMinHeight + 'px' }"
      :aria-busy="loading"
    >
      <div class="catalog-resultbar">
        <span>{{ meta?.total || 0 }} {{ t('templates') }}</span
        ><button type="button" :disabled="loading" class="text-button" @click="clearFilters">
          {{ t('Clear filters') }}
        </button>
      </div>
      <div v-if="templates.length" class="template-grid">
        <article v-for="(template, index) in templates" :key="template.id" class="template-card">
          <div class="template-art" :class="'art-' + (index % 3)" aria-hidden="true">
            <span>{{ template.category?.name || t('Web template') }}</span><strong>{{
              template.name
            }}</strong>
            <div class="art-line"></div>
            <div class="art-blocks"><i></i><i></i><i></i></div>
          </div>
          <div class="template-card-body">
            <div class="template-title">
              <h2>{{ template.name }}</h2>
              <span class="tier-badge" :class="{ premium: template.is_premium }">{{
                template.is_premium ? t('Premium') : t('Free')
              }}</span>
            </div>
            <p>{{ template.description }}</p>
            <div class="template-card-bottom">
              <span>{{
                template.is_premium
                  ? template.prices.length
                    ? displayPrice(template.prices[0])
                    : t('Pricing unavailable')
                  : t('Free')
              }}</span><button class="text-button" @click="openTemplate(template, $event)">
                {{ t('View details') }} <span aria-hidden="true">→</span>
              </button>
            </div>
          </div>
        </article>
      </div>
      <div v-else-if="!loading && !error" class="catalog-empty">
        <h2>{{ t('No templates found.') }}</h2>
        <p>
          {{ t('Try another search or clear the filters. Only published templates appear here.') }}
        </p>
        <button type="button" class="text-button" @click="clearFilters">
          {{ t('Clear filters') }}
        </button>
      </div>
      <nav
        v-if="meta && meta.last_page > 1"
        class="catalog-pagination"
        :aria-label="t('Catalog pages')"
      >
        <button :disabled="meta.current_page <= 1" @click="load(meta.current_page - 1)">
          <span aria-hidden="true">←</span> {{ t('catalog.previous') }}</button
        ><span>{{ t('Page') }} {{ meta.current_page }} {{ t('of') }} {{ meta.last_page }}</span
        ><button
          :disabled="meta.current_page >= meta.last_page"
          @click="load(meta.current_page + 1)"
        >
          {{ t('catalog.next') }} <span aria-hidden="true">→</span>
        </button>
      </nav>
    </div>
    <TemplateExperienceDetail
      v-if="selected?.capabilities?.product_details"
      :template="selected"
      @close="closeDetail"
    />
    <section
      v-else-if="selected || detailLoading || detailError"
      class="template-detail"
      aria-labelledby="template-detail-heading"
      aria-live="polite"
    >
      <button class="text-button close-detail" @click="closeDetail">
        {{ t('catalog.closeDetails') }} <span aria-hidden="true">×</span>
      </button>
      <p v-if="detailLoading" role="status">{{ t('catalog.loadingDetails') }}</p>
      <p v-if="detailError" role="alert">{{ t(detailError) }}</p>
      <template v-if="selected"
        ><span class="public-eyebrow">{{ t('TEMPLATE DETAILS') }}</span>
        <h2 id="template-detail-heading">{{ selected.name }}</h2>
        <p>{{ selected.description }}</p>
        <p>
          {{ selected.category?.name || t('Uncategorized') }} ·
          {{ selected.tags.map((tag) => tag.name).join(', ') }}
        </p>
        <div v-for="price in selected.prices" :key="price.id" class="price-option">
          <strong>{{ displayPrice(price) }}</strong><span>{{
            [
              price.rights.customize && t('Customize'),
              price.rights.publish && t('Publish'),
              price.rights.download && t('Download'),
            ]
              .filter(Boolean)
              .join(' · ')
          }}</span>
        </div>
        <p v-if="createGuestError" class="catalog-error" role="alert">{{ t(createGuestError) }}</p>
        <button
          v-if="!selected.is_premium && selected.capabilities?.anonymous_guest_create"
          type="button"
          class="catalog-search-button guest-create-button"
          :disabled="creatingGuestGift"
          @click="createGuestGift"
        >
          {{ creatingGuestGift ? t('guest.creatingGift') : t('guest.createGift') }}
        </button>
        <p
          v-if="!selected.is_premium && selected.capabilities?.anonymous_guest_create"
          class="availability-note"
        >
          {{ t('guest.temporaryGiftNote') }}
        </p>
        <p v-else-if="selected.is_premium" class="availability-note">
          {{ t('Preview, purchasing and customization will become available in a later release.') }}
        </p></template
      >
    </section>
  </section>
</template>

<style src="./public-catalog.css"></style>
