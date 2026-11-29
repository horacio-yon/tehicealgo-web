<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Message from 'primevue/message'
import { useLocale } from '@/core/i18n.js'
import {
  catalogService,
  formatPrice,
  templateForCheckoutReturn,
} from '@/shared/services/catalog.js'
import {
  allowedCheckoutReturnPath,
  consumeCheckoutConfirmation,
} from '@/shared/services/checkout.js'
import { guestService } from '@/shared/services/guest.js'
import PublicTemplateArtwork from '@/features/landing/components/PublicTemplateArtwork.vue'
import TemplateExperienceDetail from '@/features/landing/components/TemplateExperienceDetail.vue'

const ChristmasOrnaments = defineAsyncComponent(
  () => import('../components/seasonal/christmas/ChristmasOrnaments.vue'),
)
defineProps({ christmasActive: Boolean })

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
const publicCategories = computed(() =>
  categories.value
    .map((category) => ({ ...category, publicLabel: publicCategoryLabel(category) }))
    .filter((category) => category.publicLabel),
)
const advancedFilterCount = computed(
  () => Number(Boolean(filters.tier)) + Number(filters.sort !== 'latest') + filters.tags.length,
)
const creatingGuestGift = ref(false)
const createGuestError = ref('')
const checkoutConfirmation = ref(null)
const detailSlug = computed(currentTemplateSlug)
let detailOpenedFromCollection = false
let hasLoadedList = false
let pendingCollectionRestore = null
let listRequest = 0
let detailRequest = 0
let searchTimer = null
let lastLoadedFiltersKey = ''
let lastLoadedPage = 0

function publicCategoryLabel(category) {
  if (typeof category?.public_name === 'string' && category.public_name.trim()) {
    return category.public_name.trim()
  }
  if (category?.slug === 'landing-pages') return t('catalog.category.digitalGifts')
  return ''
}

function commercialCategoryLabel(template) {
  return typeof template?.category?.public_name === 'string'
    ? template.category.public_name.trim()
    : ''
}

function giftCardDescription(template) {
  const description = template?.description?.trim()
  const identity = [template?.name, template?.slug]
    .filter(Boolean)
    .map((value) => value.trim().toLocaleLowerCase())
  return description && !identity.includes(description.toLocaleLowerCase())
    ? description
    : t('catalog.genericDescription')
}

function tagLabel(tag) {
  if (tag?.slug === 'responsive') return t('catalog.tag.mobileFriendly')
  return typeof tag?.public_name === 'string' ? tag.public_name : tag?.name || ''
}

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
  const filtersKey = JSON.stringify(normalizedFilters(filters))
  const restoredPage = pageNumber(page.value)
  if (!hasLoadedList || filtersKey !== lastLoadedFiltersKey || restoredPage !== lastLoadedPage) {
    await load(restoredPage)
  }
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
  const requestedFilters = normalizedFilters(filters)
  const requestedPage = pageNumber(pageToLoad)
  page.value = requestedPage
  const request = ++listRequest
  loading.value = true
  error.value = ''
  fieldErrors.value = {}
  try {
    const result = await catalogService.list({
      ...requestedFilters,
      page: requestedPage,
      per_page: 12,
    })
    if (request !== listRequest) return
    templates.value = result.data
    meta.value = result.meta
    page.value = pageNumber(result.meta?.current_page, page.value)
    lastLoadedFiltersKey = JSON.stringify(requestedFilters)
    lastLoadedPage = page.value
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
  if (
    event &&
    (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
  ) {
    saveCollectionState(template.slug)
    return
  }
  event?.preventDefault()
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
  applyFilters()
}

function applyFilters() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  page.value = 1
  void load(1)
}

function selectCategory(slug) {
  filters.category = filters.category === slug ? '' : slug
  page.value = 1
  void load(1)
}

function scheduleSearch() {
  listRequest++
  loading.value = false
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTimer = null
    page.value = 1
    void load(1)
  }, 280)
}

watch(() => filters.q, scheduleSearch, { flush: 'sync' })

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
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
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
    :aria-label="detailSlug ? t('catalog.detailAria') : undefined"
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
        <span class="public-eyebrow">{{ t('catalog.collectionLabel') }}</span>
        <RouterLink class="catalog-workspace-link" to="/dashboard">
          {{ t('Your gifts') }} <span aria-hidden="true">→</span>
        </RouterLink>
      </div>
      <header class="catalog-heading" :class="{ 'catalog-heading--christmas': christmasActive }">
        <ChristmasOrnaments
          v-if="christmasActive && !detailSlug"
          placement="catalog"
          :animated="false"
        />
        <h1 id="catalog-title" class="public-title">
          {{ t('catalog.headline') }} <em>{{ t('catalog.headlineAccent') }}</em>
        </h1>
        <p>{{ t('catalog.description') }}</p>
      </header>
      <div class="catalog-toolbar">
        <form class="catalog-search-row" @submit.prevent="applyFilters">
          <label class="catalog-search">
            <i class="pi pi-search" aria-hidden="true"></i>
            <span class="sr-only">{{ t('catalog.searchLabel') }}</span>
            <input
              v-model="filters.q"
              type="search"
              maxlength="100"
              :placeholder="t('catalog.searchPlaceholder')"
            />
          </label>
          <button
            type="submit"
            class="catalog-search-button"
            :aria-label="t('Search gifts')"
            :disabled="loading"
          >
            <span>{{ t('Search') }}</span><i class="pi pi-arrow-right" aria-hidden="true"></i>
          </button>
        </form>
        <div class="catalog-filter-row">
          <nav class="catalog-category-chips" :aria-label="t('catalog.categoryFilters')">
            <button
              type="button"
              class="catalog-category-chip"
              :class="{ 'is-active': !filters.category }"
              :aria-pressed="!filters.category"
              data-category-slug=""
              @click="selectCategory('')"
            >
              {{ t('catalog.allGifts') }}
            </button>
            <button
              v-for="category in publicCategories"
              :key="category.id"
              type="button"
              class="catalog-category-chip"
              :class="{ 'is-active': filters.category === category.slug }"
              :aria-pressed="filters.category === category.slug"
              :data-category-slug="category.slug"
              @click="selectCategory(category.slug)"
            >
              {{ category.publicLabel }}
            </button>
          </nav>
          <details class="catalog-advanced-filters">
            <summary>
              <i class="pi pi-sliders-h" aria-hidden="true"></i>
              {{ t('catalog.filters') }}
              <span v-if="advancedFilterCount" class="catalog-filter-count">{{
                advancedFilterCount
              }}</span>
            </summary>
            <form class="catalog-filters" @submit.prevent="applyFilters">
              <label class="catalog-collection"
                >{{ t('catalog.priceFilter')
                }}<select v-model="filters.tier" name="tier">
                  <option value="">{{ t('All details') }}</option>
                  <option value="free">{{ t('Free') }}</option>
                  <option value="premium">{{ t('For sale') }}</option>
                </select></label
              >
              <label class="catalog-sort"
                >{{ t('Sort by')
                }}<select v-model="filters.sort" name="sort">
                  <option value="latest">{{ t('catalog.sortLatest') }}</option>
                  <option value="name">{{ t('Name') }}</option>
                </select></label
              >
              <fieldset v-if="tags.length" class="catalog-tags">
                <legend>{{ t('catalog.tagFilters') }}</legend>
                <label v-for="tag in tags" :key="tag.id"
                  ><input
                    v-model="filters.tags"
                    type="checkbox"
                    :value="tag.slug"
                    :disabled="!filters.tags.includes(tag.slug) && filters.tags.length >= 10"
                  />{{ tagLabel(tag) }}</label
                >
              </fieldset>
              <button type="submit" class="catalog-apply-filters">
                {{ t('catalog.applyFilters') }}
              </button>
            </form>
          </details>
        </div>
      </div>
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
          <span role="status" aria-live="polite">{{
            t('catalog.availableCount', Number(meta?.total || 0))
          }}</span><button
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
              <div class="template-card-meta">
                <span class="template-category-label">{{ commercialCategoryLabel(template) }}</span>
                <span
                  v-if="typeof template.is_premium === 'boolean'"
                  class="template-classification"
                  >{{ template.is_premium ? t('Premium') : t('Free') }}</span
                >
              </div>
              <div class="template-title">
                <h2>
                  <a
                    :href="
                      router.resolve({ path: '/catalog', query: { template: template.slug } }).href
                    "
                    :data-template-detail-trigger="template.slug"
                    @click="openTemplate(template, $event)"
                    @auxclick="saveCollectionState(template.slug)"
                    @contextmenu="saveCollectionState(template.slug)"
                    >{{ template.name }}</a
                  >
                </h2>
              </div>
              <strong class="template-card-price">{{
                template.is_premium === false
                  ? t('Free')
                  : template.prices.length
                    ? displayPrice(template.prices[0])
                    : t('Pricing unavailable')
              }}</strong>
              <p>{{ giftCardDescription(template) }}</p>
              <div class="template-card-bottom">
                <span class="template-card-detail" aria-hidden="true">
                  {{ t('catalog.viewDetail') }} <span aria-hidden="true">→</span>
                </span>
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
