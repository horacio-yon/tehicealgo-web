<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Message from 'primevue/message'
import { useLocale } from '../i18n.js'
import { catalogService, formatPrice, templateForCheckoutReturn } from '../services/catalog'
import { allowedCheckoutReturnPath, consumeCheckoutConfirmation } from '../services/checkout.js'
import { guestService } from '../services/guest.js'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import TemplateExperienceDetail from './TemplateExperienceDetail.vue'

const { t, locale } = useLocale()
const router = useRouter()
const route = useRoute()
const collectionStatePrefix = 'te-hice.catalog-collection.'

function routeString(value) {
  return typeof value === 'string' ? value : ''
}

function queryTags(value) {
  return (Array.isArray(value) ? value : [value]).filter(
    (tag) => typeof tag === 'string' && tag.length > 0,
  )
}

function pageNumber(value, fallback = 1) {
  const parsed = Number(value)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback
}

function normalizedFilters(value = {}) {
  return {
    q: typeof value.q === 'string' ? value.q : '',
    category: typeof value.category === 'string' ? value.category : '',
    tier: ['free', 'premium'].includes(value.tier) ? value.tier : '',
    sort: value.sort === 'name' ? 'name' : 'latest',
    tags: queryTags(value.tags),
  }
}

function readCollectionState(slug) {
  if (!slug) return null
  try {
    const state = JSON.parse(sessionStorage.getItem(collectionStatePrefix + slug) || 'null')
    if (!state || typeof state !== 'object') return null
    return {
      filters: normalizedFilters(state.filters),
      page: pageNumber(state.page),
      scrollY: Number.isFinite(state.scrollY) && state.scrollY >= 0 ? state.scrollY : 0,
      focusSlug: typeof state.focusSlug === 'string' ? state.focusSlug : slug,
    }
  } catch {
    return null
  }
}

function currentTemplateSlug() {
  return routeString(route.query.template)
}

const initialState = readCollectionState(currentTemplateSlug())
const routeTags = route.query['tags[]'] ?? route.query.tags
const filters = reactive({
  ...normalizedFilters({
    q: routeString(route.query.q),
    category: routeString(route.query.category),
    tier: routeString(route.query.tier),
    sort: routeString(route.query.sort),
    tags: routeTags,
  }),
  ...(initialState?.filters || {}),
})
const page = ref(initialState?.page || pageNumber(route.query.page))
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
const creatingGuestGift = ref(false)
const createGuestError = ref('')
const checkoutConfirmation = ref(null)
const detailSlug = computed(currentTemplateSlug)
let detailOpenedFromCollection = false
let hasLoadedList = false
let pendingCollectionRestore = null
let listRequest = 0
let detailRequest = 0

function displayPrice(price) {
  return t(formatPrice(price, locale.value === 'es' ? 'es-PE' : 'en-US'))
}

function saveCollectionState(slug) {
  const snapshot = {
    filters: normalizedFilters(filters),
    page: pageNumber(meta.value?.current_page, page.value),
    scrollY: window.scrollY,
    focusSlug: slug,
  }
  try {
    sessionStorage.setItem(collectionStatePrefix + slug, JSON.stringify(snapshot))
  } catch {
    // Local component state still preserves the collection when storage is unavailable.
  }
}

async function restoreCollectionPosition(snapshot, request) {
  await nextTick()
  await new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(resolve)
    else setTimeout(resolve, 0)
  })
  if (request !== detailRequest || detailSlug.value) return

  if (snapshot) window.scrollTo({ left: 0, top: snapshot.scrollY, behavior: 'instant' })
  const target =
    (detailTrigger.value?.isConnected && detailTrigger.value) ||
    [...document.querySelectorAll('[data-template-detail-trigger]')].find(
      (button) => button.dataset.templateDetailTrigger === snapshot?.focusSlug,
    )
  ;(target || document.querySelector('.catalog-search input'))?.focus({ preventScroll: true })
  detailTrigger.value = null
}

async function restoreCollection(slug) {
  const snapshot = readCollectionState(slug)
  const request = ++detailRequest
  selected.value = null
  detailError.value = ''
  detailLoading.value = false
  detailOpenedFromCollection = false

  if (snapshot) {
    Object.assign(filters, snapshot.filters)
    page.value = snapshot.page
  }

  pendingCollectionRestore = { snapshot, request }
  if (!hasLoadedList && !loading.value) await load(page.value)
  if (hasLoadedList && pendingCollectionRestore?.request === request) {
    pendingCollectionRestore = null
    await restoreCollectionPosition(snapshot, request)
  }
}

async function load(pageToLoad = 1) {
  resultsMinHeight.value = Math.max(
    resultsMinHeight.value,
    resultsContainer.value?.offsetHeight || 0,
  )
  page.value = pageNumber(pageToLoad)
  const request = ++listRequest
  loading.value = true
  error.value = ''
  fieldErrors.value = {}
  try {
    const result = await catalogService.list({
      ...normalizedFilters(filters),
      page: page.value,
      per_page: 12,
    })
    if (request !== listRequest) return
    templates.value = result.data
    meta.value = result.meta
    page.value = pageNumber(result.meta?.current_page, page.value)
  } catch (failure) {
    if (request !== listRequest) return
    templates.value = []
    meta.value = null
    error.value = failure.message
    fieldErrors.value = failure.errors || {}
  } finally {
    if (request === listRequest) {
      loading.value = false
      hasLoadedList = true
      if (pendingCollectionRestore?.request === detailRequest && !detailSlug.value) {
        const pending = pendingCollectionRestore
        pendingCollectionRestore = null
        await restoreCollectionPosition(pending.snapshot, pending.request)
      }
    }
  }
}

async function openTemplate(template, event) {
  const requested = templateForCheckoutReturn([], template?.slug)
  if (!requested) return
  detailTrigger.value = event?.currentTarget || null
  saveCollectionState(requested.slug)
  detailOpenedFromCollection = true
  try {
    await router.push({ path: '/catalog', query: { template: requested.slug } })
  } catch {
    detailOpenedFromCollection = false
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
  if (!detailSlug.value) return
  const backTarget = history.state?.back
  const canGoBack =
    detailOpenedFromCollection ||
    (typeof backTarget === 'string' && backTarget.startsWith('/catalog'))
  if (canGoBack) {
    router.back()
    return
  }
  const query = { ...route.query }
  delete query.template
  router.replace({ path: '/catalog', query })
}

function clearFilters() {
  Object.assign(filters, { q: '', category: '', tier: '', sort: 'latest', tags: [] })
  load()
}

watch(
  () => route.query.template,
  async (value, previous) => {
    const slug = routeString(value)
    if (!slug) {
      if (typeof previous === 'string') await restoreCollection(previous)
      return
    }

    const requested = templateForCheckoutReturn([], slug)
    const request = ++detailRequest
    pendingCollectionRestore = null
    selected.value = null
    detailError.value = ''
    detailLoading.value = true
    if (!previous) window.scrollTo({ left: 0, top: 0, behavior: 'instant' })

    if (!requested) {
      detailError.value = 'Template details are temporarily unavailable.'
      detailLoading.value = false
      return
    }

    try {
      const result = await catalogService.detail(requested.slug)
      if (request === detailRequest && currentTemplateSlug() === requested.slug)
        selected.value = result.data
    } catch (failure) {
      if (request === detailRequest && currentTemplateSlug() === requested.slug)
        detailError.value = failure.message
    } finally {
      if (request === detailRequest && currentTemplateSlug() === requested.slug)
        detailLoading.value = false
    }
  },
  { immediate: true },
)

onMounted(() => {
  const returnPath = detailSlug.value
    ? allowedCheckoutReturnPath(`/catalog?template=${encodeURIComponent(detailSlug.value)}`)
    : null
  checkoutConfirmation.value = consumeCheckoutConfirmation(returnPath)
  load(page.value)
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
  pendingCollectionRestore = null
})
</script>

<template>
  <section
    class="catalog public-container public-section"
    :class="{ 'catalog--detail': detailSlug }"
    :aria-labelledby="detailSlug ? undefined : 'catalog-title'"
    :aria-label="detailSlug ? t('TEMPLATE DETAILS') : undefined"
  >
    <Message
      v-if="checkoutConfirmation"
      severity="success"
      :closable="false"
      role="status"
      class="catalog-payment-confirmation"
    >
      {{ t('Your payment is confirmed and your access period is active.') }}
    </Message>
    <div v-show="!detailSlug" class="catalog-collection">
      <div class="catalog-topline">
        <span class="public-eyebrow">{{ t('THE TEMPLATE COLLECTION') }}</span>
        <RouterLink class="catalog-workspace-link" to="/dashboard">
          {{ t('Your workspace') }} <span aria-hidden="true">→</span>
        </RouterLink>
      </div>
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
        <label class="catalog-category"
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
        <label class="catalog-collection"
          >{{ t('Collection')
          }}<select v-model="filters.tier">
            <option value="">{{ t('All templates') }}</option>
            <option value="free">{{ t('Free') }}</option>
            <option value="premium">{{ t('Premium') }}</option>
          </select></label
        >
        <label class="catalog-sort"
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
          <span>{{ t('templateCount', Number(meta?.total || 0)) }}</span><button
            type="button"
            :disabled="loading"
            class="text-button"
            @click="clearFilters"
          >
            {{ t('Clear filters') }}
          </button>
        </div>
        <div v-if="templates.length" class="template-grid">
          <article v-for="template in templates" :key="template.id" class="template-card">
            <PublicTemplateArtwork :template="template" />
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
                }}</span><button
                  class="text-button"
                  :data-template-detail-trigger="template.slug"
                  @click="openTemplate(template, $event)"
                >
                  {{ t('View details') }} <span aria-hidden="true">→</span>
                </button>
              </div>
            </div>
          </article>
        </div>
        <div v-else-if="!loading && !error" class="catalog-empty">
          <h2>{{ t('No templates found.') }}</h2>
          <p>
            {{
              t('Try another search or clear the filters. Only published templates appear here.')
            }}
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
    </div>
    <TemplateExperienceDetail
      v-if="detailSlug && selected?.capabilities?.product_details"
      :template="selected"
      @close="closeDetail"
    />
    <section
      v-else-if="detailSlug"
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
        <h1 id="template-detail-heading">{{ selected.name }}</h1>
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
