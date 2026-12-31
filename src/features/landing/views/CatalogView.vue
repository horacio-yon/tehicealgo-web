<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import Message from 'primevue/message'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'
import { useLocale } from '@/core/i18n.js'
import { templateMetadata } from '@/shared/services/templateMetadata.js'
import { applyPublicSeo, localizedPublicPath } from '@/core/publicSeo.js'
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
import { useAuthStore } from '@/shared/stores/auth.js'
import TemplateExperienceDetail from '@/features/landing/components/TemplateExperienceDetail.vue'
import CatalogHero from '../components/CatalogHero.vue'
import CatalogRail from '../components/CatalogRail.vue'
import CatalogCategoryArt from '../components/CatalogCategoryArt.vue'
import CatalogProductCard from '../components/CatalogProductCard.vue'
import {
  loadCatalogCategories,
  loadCatalogShelves,
  peekCatalogCategories,
  peekCatalogShelves,
} from '../services/catalogShelves.js'

defineProps({ christmasActive: Boolean })

const { t, locale } = useLocale()
const { t: translateNamed } = useI18n({ useScope: 'global' })
const router = useRouter()
const route = useRoute()
const auth = useAuthStore()
const collectionStatePrefix = 'te-hice.catalog-collection.'
const pageSizes = [6, 12, 24]

function pageSize(value) {
  return Array.isArray(value)
    ? pageSizes[0]
    : (pageSizes.find((size) => String(size) === String(value)) ?? pageSizes[0])
}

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
      perPage: pageSize(state.perPage),
      viewAll: state.viewAll === true,
      rail: typeof state.rail === 'string' ? state.rail : '',
      railLeft: Number.isFinite(state.railLeft) ? Math.max(0, state.railLeft) : 0,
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
function filtersFromQuery(query) {
  return normalizedFilters({ ...query, tags: query['tags[]'] ?? query.tags })
}

const filters = reactive(initialState?.filters ?? filtersFromQuery(route.query))
const page = ref(initialState?.page || pageNumber(route.query.page))
const perPage = ref(initialState?.perPage ?? pageSize(route.query.per_page))
const categories = ref([])
const shelves = ref([])
const viewAll = ref(initialState?.viewAll ?? route.query.view === 'all')
const browseMode = ref(false)
const tags = ref([])
const templates = ref([])
const meta = ref(null)
const selected = ref(null)
const selectedMetadata = computed(() => templateMetadata(selected.value, locale.value))
watch(
  [selected, locale, () => route.fullPath],
  () => {
    applyPublicSeo(
      route,
      locale.value,
      import.meta.env.VITE_PUBLIC_SITE_URL,
      document,
      selected.value,
    )
  },
  { flush: 'post' },
)
const detailTrigger = ref(null)
const loading = ref(false)
const detailLoading = ref(false)
const error = ref('')
const detailError = ref('')
const fieldErrors = ref({})
const resultsContainer = ref(null)
const pageItems = computed(() => {
  const last = meta.value?.last_page ?? 1
  const current = meta.value?.current_page ?? 1
  if (last <= 5) return Array.from({ length: last }, (_, index) => index + 1)
  const start = Math.min(Math.max(current - 1, 2), last - 3)
  const end = start + 2
  return [
    1,
    ...(start > 2 ? ['start-gap'] : []),
    start,
    start + 1,
    end,
    ...(end < last - 1 ? ['end-gap'] : []),
    last,
  ]
})
const publicCategories = computed(() =>
  categories.value
    .map((category) => ({ ...category, publicLabel: publicCategoryLabel(category) }))
    .filter((category) => category.publicLabel),
)
const categoryOptions = computed(() => [
  { slug: '', publicLabel: t('catalog.allGifts') },
  ...publicCategories.value,
])
const advancedFilterCount = computed(() => Number(Boolean(filters.tier)) + filters.tags.length)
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
let syncingFilters = false

function getCategories(onRevalidated) {
  return loadCatalogCategories(onRevalidated).then((result) => (categories.value = result))
}

function wantsShelves(values, size, currentPage) {
  return (
    !viewAll.value &&
    !values.q.trim() &&
    !values.category &&
    !values.tier &&
    !values.tags.length &&
    values.sort === 'latest' &&
    size === pageSizes[0] &&
    currentPage === 1
  )
}

function syncFiltersFromRoute() {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  syncingFilters = true
  Object.assign(filters, filtersFromQuery(route.query))
  syncingFilters = false
  perPage.value = pageSize(route.query.per_page)
  viewAll.value = route.query.view === 'all'
}

function collectionQuery(values, currentPage, size, all = viewAll.value) {
  const { q, category, tier, sort, tags: selectedTags } = normalizedFilters(values)
  return {
    q: q.trim() || undefined,
    category: category || undefined,
    tier: tier || undefined,
    sort: sort === 'latest' ? undefined : sort,
    'tags[]': selectedTags.length ? selectedTags : undefined,
    page: currentPage === 1 ? undefined : String(currentPage),
    per_page: size === pageSizes[0] ? undefined : String(size),
    view: all ? 'all' : undefined,
  }
}

async function navigateCollection(currentPage, size = perPage.value, replace = false) {
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = null
  const to = {
    path: catalogRoutePath(),
    query: collectionQuery(filters, currentPage, size),
  }
  if (router.resolve(to).fullPath === route.fullPath) {
    syncFiltersFromRoute()
    await load(currentPage)
    return
  }
  await router[replace ? 'replace' : 'push'](to)
}

function catalogRoutePath() {
  return route.meta.localizedSeo ? localizedPublicPath(route.meta.locale, 'catalog') : '/catalog'
}

async function selectPage(currentPage) {
  if (currentPage === page.value || loading.value) return
  await navigateCollection(currentPage)
  resultsContainer.value?.focus({ preventScroll: true })
  resultsContainer.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
}

function publicCategoryLabel(category) {
  if (typeof category?.public_name === 'string' && category.public_name.trim()) {
    return category.public_name.trim()
  }
  return category?.name?.trim() || ''
}

function tagLabel(tag) {
  if (tag?.slug === 'responsive') return t('catalog.tag.mobileFriendly')
  return typeof tag?.public_name === 'string' ? tag.public_name : tag?.name || ''
}

const commercial = useCommercialCurrencyStore()
const detailPrice = computed(() => commercialPrice(selected.value?.prices, commercial.currency))

function displayPrice(price) {
  return t(formatPrice(price, locale.value === 'es' ? 'es-PE' : 'en-US'))
}

function saveCollectionState(slug, event) {
  const rail = event?.currentTarget?.closest('[data-catalog-rail]')
  const snapshot = {
    filters: filtersFromQuery(route.query),
    page: pageNumber(meta.value?.current_page, page.value),
    perPage: pageSize(route.query.per_page),
    viewAll: viewAll.value,
    rail: rail?.dataset.catalogRail,
    railLeft: rail?.scrollLeft,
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
  const rail = [...document.querySelectorAll('[data-catalog-rail]')].find(
    (node) => node.dataset.catalogRail === snapshot?.rail,
  )
  if (rail) rail.scrollLeft = snapshot.railLeft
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

  syncFiltersFromRoute()

  pendingCollectionRestore = { snapshot, request }
  const filtersKey = JSON.stringify([normalizedFilters(filters), perPage.value, viewAll.value])
  const restoredPage = pageNumber(route.query.page)
  if (!hasLoadedList || filtersKey !== lastLoadedFiltersKey || restoredPage !== lastLoadedPage) {
    await load(restoredPage)
  }
  if (hasLoadedList && pendingCollectionRestore?.request === request) {
    pendingCollectionRestore = null
    await restoreCollectionPosition(snapshot, request)
  }
}

async function load(pageToLoad = 1) {
  const requestedFilters = normalizedFilters(filters)
  const requestedSize = perPage.value
  const requestedPage = pageNumber(pageToLoad)
  const all = viewAll.value
  browseMode.value = wantsShelves(requestedFilters, requestedSize, requestedPage)
  page.value = requestedPage
  const request = ++listRequest
  const listFilters = {
    ...requestedFilters,
    page: requestedPage,
    per_page: requestedSize,
  }
  const cachedCategories = browseMode.value ? peekCatalogCategories() : null
  const cachedBrowse = cachedCategories ? peekCatalogShelves(cachedCategories) : null
  const cachedList = browseMode.value ? null : catalogService.peekList(listFilters)
  if (cachedBrowse) {
    categories.value = cachedCategories
    shelves.value = cachedBrowse
    templates.value = []
    meta.value = null
  } else if (cachedList) {
    templates.value = cachedList.data
    meta.value = cachedList.meta
    page.value = pageNumber(cachedList.meta?.current_page, requestedPage)
  }
  loading.value = !cachedBrowse && !cachedList
  error.value = ''
  fieldErrors.value = {}
  try {
    if (browseMode.value) {
      const taxonomy = await getCategories((updated) => {
        if (request === listRequest) categories.value = updated
      })
      if (request !== listRequest) return
      if (taxonomy.length) {
        const pendingShelfUpdates = new Map()
        const updateShelf = (slug, items) => {
          if (request !== listRequest) return
          pendingShelfUpdates.set(slug, items)
          const replaceShelf = (itemsToUpdate) =>
            itemsToUpdate.map((group) =>
              group.slug === slug ? { ...group, templates: items, failed: false } : group,
            )
          if (shelves.value.length) shelves.value = replaceShelf(shelves.value)
        }
        const groups = await loadCatalogShelves(
          publicCategories.value,
          () => request === listRequest,
          updateShelf,
        )
        if (request !== listRequest) return
        shelves.value = groups.map((group) =>
          pendingShelfUpdates.has(group.slug)
            ? { ...group, templates: pendingShelfUpdates.get(group.slug), failed: false }
            : group,
        )
        templates.value = []
        meta.value = null
        lastLoadedFiltersKey = JSON.stringify([requestedFilters, requestedSize, all])
        lastLoadedPage = 1
        return
      }
      browseMode.value = false
    }
    let listRevalidated = false
    const result = await catalogService.list(listFilters, {
      onRevalidated: (fresh) => {
        if (request !== listRequest || detailSlug.value) return
        listRevalidated = true
        templates.value = fresh.data
        meta.value = fresh.meta
        page.value = pageNumber(fresh.meta?.current_page, requestedPage)
      },
    })
    if (request !== listRequest) return
    if (
      !detailSlug.value &&
      !listRevalidated &&
      result.meta?.last_page &&
      requestedPage > result.meta.last_page
    ) {
      void navigateCollection(result.meta.last_page, requestedSize, true)
      return
    }
    if (!listRevalidated) {
      templates.value = result.data
      meta.value = result.meta
      page.value = pageNumber(result.meta?.current_page, page.value)
    }
    lastLoadedFiltersKey = JSON.stringify([requestedFilters, requestedSize, all])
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
  catalogService.rememberCard(template)
  if (
    event &&
    (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
  ) {
    saveCollectionState(template.slug, event)
    return
  }
  event?.preventDefault()
  const requested = templateForCheckoutReturn([], template?.slug)
  if (!requested) return
  detailTrigger.value = event?.currentTarget || null
  saveCollectionState(requested.slug, event)
  detailOpenedFromCollection = true
  try {
    await router.push({ path: catalogRoutePath(), query: { template: requested.slug } })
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
    (typeof backTarget === 'string' && backTarget.startsWith(catalogRoutePath()))
  if (canGoBack) {
    router.back()
    return
  }
  const snapshot = readCollectionState(detailSlug.value)
  const query = snapshot
    ? collectionQuery(snapshot.filters, snapshot.page, snapshot.perPage, snapshot.viewAll)
    : { ...route.query }
  delete query.template
  router.replace({ path: catalogRoutePath(), query })
}

function clearFilters() {
  viewAll.value = false
  Object.assign(filters, { q: '', category: '', tier: '', sort: 'latest', tags: [] })
  applyFilters()
}

function applyFilters() {
  void navigateCollection(1)
}

async function selectCategory(slug, jump = false) {
  viewAll.value = false
  filters.category = slug
  await navigateCollection(1)
  if (jump) {
    resultsContainer.value?.focus({ preventScroll: true })
    resultsContainer.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
}

async function showAll() {
  viewAll.value = true
  Object.assign(filters, { q: '', category: '', tier: '', sort: 'latest', tags: [] })
  await navigateCollection(1)
  resultsContainer.value?.focus({ preventScroll: true })
  resultsContainer.value?.scrollIntoView({ block: 'start', behavior: 'instant' })
}

function scheduleSearch() {
  if (syncingFilters) return
  listRequest++
  loading.value = false
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    searchTimer = null
    void navigateCollection(1, perPage.value, true)
  }, 280)
}

watch(() => filters.q, scheduleSearch, { flush: 'sync' })

watch(
  () => route.query,
  (_, previous) => {
    if (route.path !== catalogRoutePath() || detailSlug.value || previous.template) return
    syncFiltersFromRoute()
    void load(pageNumber(route.query.page))
  },
)

watch(
  () => route.query.template,
  async (value, previous) => {
    const slug = routeString(value)
    if (!slug) {
      if (typeof previous === 'string') await restoreCollection(previous)
      return
    }

    if (searchTimer) clearTimeout(searchTimer)
    searchTimer = null
    const requested = templateForCheckoutReturn([], slug)
    const request = ++detailRequest
    pendingCollectionRestore = null
    const cachedDetail = requested && catalogService.peekDetail(requested.slug)
    selected.value = cachedDetail?.data ?? (requested && catalogService.peekCard(requested.slug))
    detailError.value = ''
    detailLoading.value = !selected.value
    if (!previous) window.scrollTo({ left: 0, top: 0, behavior: 'instant' })

    if (!requested) {
      detailError.value = 'Template details are temporarily unavailable.'
      detailLoading.value = false
      return
    }

    try {
      const result = await catalogService.detail(requested.slug, {
        onRevalidated: (fresh) => {
          if (request === detailRequest && currentTemplateSlug() === requested.slug)
            selected.value = fresh.data
        },
      })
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

watch(
  () => auth.user?.id,
  (userId, previousId) => {
    if (userId === previousId) return

    if (detailSlug.value) {
      const slug = detailSlug.value
      const request = ++detailRequest
      selected.value = null
      detailError.value = ''
      detailLoading.value = true
      void catalogService
        .detail(slug)
        .then((result) => {
          if (request === detailRequest && detailSlug.value === slug) selected.value = result.data
        })
        .catch((failure) => {
          if (request === detailRequest && detailSlug.value === slug)
            detailError.value = failure.message
        })
        .finally(() => {
          if (request === detailRequest && detailSlug.value === slug) detailLoading.value = false
        })
      return
    }

    templates.value = []
    shelves.value = []
    hasLoadedList = false
    lastLoadedFiltersKey = ''
    lastLoadedPage = 0
    void load(page.value)
  },
)

onMounted(() => {
  const returnPath = detailSlug.value
    ? allowedCheckoutReturnPath(`/catalog?template=${encodeURIComponent(detailSlug.value)}`)
    : null
  checkoutConfirmation.value = consumeCheckoutConfirmation(returnPath)
  if (!detailSlug.value) void load(page.value)
  void getCategories().catch(() => {})
  const cachedTags = catalogService.peekTags()
  if (cachedTags) tags.value = cachedTags.data
  void catalogService
    .tags({ onRevalidated: (result) => (tags.value = result.data) })
    .then((result) => (tags.value = result.data))
    .catch(() => {})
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
    :class="{ 'catalog--detail': detailSlug, 'catalog--christmas': christmasActive }"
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
      <CatalogHero :christmas-active="christmasActive" :visible="!detailSlug" />
      <div id="catalog-discover" class="catalog-toolbar">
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
          <button type="button" class="catalog-all-link" @click="showAll">
            {{ t('catalog.viewAllGifts') }} <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
          </button>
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
              <button type="button" class="text-button" @click="clearFilters">
                {{ t('Clear filters') }}
              </button>
            </form>
          </details>
        </div>
      </div>
      <CatalogRail
        v-if="publicCategories.length"
        class="catalog-taxonomy"
        :title="t('catalog.exploreCategories')"
        rail-key="categories"
      >
        <button
          v-for="category in categoryOptions"
          :key="category.slug"
          type="button"
          class="catalog-category-tile"
          :aria-pressed="
            filters.category === category.slug && (Boolean(category.slug) || browseMode)
          "
          :data-category-slug="category.slug"
          @click="selectCategory(category.slug, Boolean(category.slug))"
        >
          <CatalogCategoryArt :slug="category.slug" />
          <strong>{{ category.publicLabel }}</strong>
          <span
            >{{ t('catalog.exploreCategory') }} <i class="pi pi-arrow-right" aria-hidden="true"></i
          ></span>
        </button>
      </CatalogRail>
      <div v-if="error" class="catalog-error" role="alert">
        <p>{{ t(error) }}</p>
        <p v-for="(messages, field) in fieldErrors" :key="field">
          {{ messages.map((message) => t(message)).join(' ') }}
        </p>
        <button @click="load(page)">{{ t('Try again') }}</button>
      </div>
      <p v-if="loading" class="catalog-status" role="status">{{ t('catalog.loading') }}</p>
      <div v-if="browseMode" class="catalog-shelves" :aria-busy="loading">
        <div v-if="loading" class="template-grid catalog-shelf-loading" aria-hidden="true">
          <div v-for="item in 4" :key="item" class="catalog-skeleton">
            <div></div>
            <span></span><span></span>
          </div>
        </div>
        <template v-else>
          <template v-for="group in shelves" :key="group.slug">
            <CatalogRail
              v-if="group.templates.length || group.failed"
              :title="
                publicCategories.find((category) => category.slug === group.slug)?.publicLabel ||
                group.slug
              "
              :rail-key="'gifts-' + group.slug"
            >
              <template #action>
                <button
                  class="catalog-all-link"
                  type="button"
                  @click="selectCategory(group.slug, true)"
                >
                  {{ t('catalog.viewAllCategory') }}
                  <i class="pi pi-arrow-right" aria-hidden="true"></i>
                </button>
              </template>
              <p v-if="group.failed" class="catalog-shelf-error">
                {{ t('catalog.previewUnavailable') }}
              </p>
              <CatalogProductCard
                v-for="template in group.templates"
                :key="template.id"
                :template="template"
                shelf
                heading="h3"
                @open="openTemplate"
                @remember="saveCollectionState"
              />
            </CatalogRail>
          </template>
          <p
            v-if="!error && !shelves.some((group) => group.templates.length || group.failed)"
            class="catalog-empty"
          >
            {{ t('No templates found.') }}
          </p>
        </template>
      </div>
      <div v-else ref="resultsContainer" class="catalog-results" tabindex="-1" :aria-busy="loading">
        <div class="catalog-resultbar">
          <span role="status" aria-live="polite">{{
            t('catalog.availableCount', Number(meta?.total || 0))
          }}</span>
          <div class="catalog-result-controls">
            <label>
              {{ t('Sort by') }}
              <select v-model="filters.sort" name="sort" @change="applyFilters">
                <option value="latest">{{ t('catalog.sortLatest') }}</option>
                <option value="name">{{ t('Name') }}</option>
              </select>
            </label>
            <label>
              {{ t('catalog.pageSize') }}
              <select
                :value="perPage"
                name="per_page"
                @change="navigateCollection(1, Number($event.target.value))"
              >
                <option v-for="size in pageSizes" :key="size" :value="size">{{ size }}</option>
              </select>
            </label>
          </div>
        </div>
        <div v-if="loading" class="template-grid" aria-hidden="true">
          <div v-for="item in perPage" :key="item" class="catalog-skeleton">
            <div></div>
            <span></span>
            <span></span>
          </div>
        </div>
        <Transition name="catalog-results">
          <div v-if="templates.length && !error" v-show="!loading" class="template-grid">
            <CatalogProductCard
              v-for="template in templates"
              :key="template.id"
              :template="template"
              @open="openTemplate"
              @remember="saveCollectionState"
            />
          </div>
        </Transition>
        <div v-if="!templates.length && !loading && !error" class="catalog-empty">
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
          <button
            type="button"
            :disabled="loading || meta.current_page <= 1"
            :aria-label="t('catalog.previous')"
            @click="selectPage(meta.current_page - 1)"
          >
            <i class="pi pi-angle-left" aria-hidden="true"></i>
          </button>
          <template v-for="item in pageItems" :key="item">
            <button
              v-if="typeof item === 'number'"
              type="button"
              :disabled="loading"
              :aria-label="translateNamed('catalog.pageNumber', { page: item })"
              :aria-current="item === meta.current_page ? 'page' : undefined"
              @click="selectPage(item)"
            >
              {{ item }}
            </button>
            <span v-else class="catalog-page-gap" aria-hidden="true">&hellip;</span>
          </template>
          <button
            type="button"
            :disabled="loading || meta.current_page >= meta.last_page"
            :aria-label="t('catalog.next')"
            @click="selectPage(meta.current_page + 1)"
          >
            <i class="pi pi-angle-right" aria-hidden="true"></i>
          </button>
        </nav>
        <p v-if="!loading && meta?.total && templates.length" class="catalog-range" role="status">
          {{
            translateNamed('catalog.resultRange', {
              from: meta.from ?? (meta.current_page - 1) * perPage + 1,
              to: meta.to ?? (meta.current_page - 1) * perPage + templates.length,
              total: meta.total,
            })
          }}
        </p>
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
        <h1 id="template-detail-heading">{{ selectedMetadata.name }}</h1>
        <p>{{ selectedMetadata.description }}</p>
        <p>
          {{ selected.category?.name || t('Uncategorized') }} ·
          {{ selected.tags.map((tag) => tag.name).join(', ') }}
        </p>
        <AlternateCurrencyButton
          v-if="selected.is_premium && !detailPrice.selected && detailPrice.alternate"
          :currency="detailPrice.alternate"
        />
        <div v-if="selected.is_premium && detailPrice.selected" class="price-option">
          <strong>{{ displayPrice(detailPrice.selected) }}</strong><span>{{
            [
              detailPrice.selected.rights.customize && t('Customize'),
              detailPrice.selected.rights.publish && t('Publish'),
              detailPrice.selected.rights.download && t('Download'),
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
<style src="./catalog-editorial.css"></style>
