<script setup>
import { templatePresentationMedia } from '@/shared/services/templatePresentationMedia.js'
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { templateMetadata } from '@/shared/services/templateMetadata.js'
import { computed, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import AlternateCurrencyButton from './AlternateCurrencyButton.vue'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import { templateDescriptionSegments } from '../services/templateExperience.js'

const props = defineProps({
  template: { type: Object, required: true },
  shelf: Boolean,
  heading: { type: String, default: 'h2' },
})
const emit = defineEmits(['open', 'remember'])
const artworkElement = ref(null)
const pointerOverArtwork = ref(false)
const { t, locale } = useLocale()
const metadata = computed(() => templateMetadata(props.template, locale.value))
const commercial = useCommercialCurrencyStore()
const offer = computed(() => commercialPrice(props.template.prices, commercial.currency))
const accessState = computed(() => {
  const state = props.template.catalog_access
  if (['premium', 'purchased', 'included', 'administrative_grant'].includes(state)) return state
  if (Object.prototype.hasOwnProperty.call(props.template, 'catalog_access')) return null
  return props.template.is_premium ? 'premium' : null
})
const accessLabel = computed(() =>
  accessState.value ? t(`catalog.access.${accessState.value}.label`) : '',
)
const accessDescription = computed(() =>
  accessState.value && accessState.value !== 'premium'
    ? t(`catalog.access.${accessState.value}.description`)
    : '',
)
const accessIcon = computed(
  () =>
    ({
      premium: 'pi-star-fill',
      purchased: 'pi-check',
      included: 'pi-crown',
      administrative_grant: 'pi-gift',
    })[accessState.value] || '',
)
const category = computed(() => taxonomyName(props.template.category, locale.value))
const detailLinkLabel = computed(() => `${metadata.value.name}, ${t('catalog.viewDetail')}`)
const description = computed(() => {
  const copy = metadata.value.description?.trim()
  const identity = [metadata.value.name, props.template.slug].map((value) =>
    value?.trim().toLowerCase(),
  )
  return copy && !identity.includes(copy.toLowerCase()) ? copy : t('catalog.genericDescription')
})
const descriptionSegments = computed(() => templateDescriptionSegments(description.value))
const price = computed(() =>
  props.template.is_premium === false
    ? t('Free')
    : t(formatPrice(offer.value.selected, locale.value === 'es' ? 'es-PE' : 'en-US')),
)
const tags = computed(() =>
  (props.template.tags ?? [])
    .map((tag) => ({
      label: taxonomyName(tag, locale.value),
      icon:
        {
          responsive: 'pi-desktop',
          minimal: 'pi-minus',
          interactive: 'pi-play-circle',
          music: 'pi-volume-up',
        }[tag.slug] || 'pi-tag',
    }))
    .filter((tag) => tag.label)
    .slice(0, 2),
)

function updateArtworkHover(event) {
  if (
    !templatePresentationMedia(props.template, locale.value).preview_video_url ||
    !['mouse', 'pen'].includes(event.pointerType)
  )
    return

  const bounds = artworkElement.value?.getBoundingClientRect()
  const isOverArtwork = Boolean(
    bounds &&
    event.buttons === 0 &&
    event.clientX >= bounds.left &&
    event.clientX <= bounds.right &&
    event.clientY >= bounds.top &&
    event.clientY <= bounds.bottom,
  )
  if (pointerOverArtwork.value !== isOverArtwork) pointerOverArtwork.value = isOverArtwork
}

function leaveCard() {
  pointerOverArtwork.value = false
}
</script>

<template>
  <article
    class="template-card catalog-product"
    :class="{ 'catalog-product--shelf': shelf }"
    :data-catalog-access="accessState || 'free'"
    @pointerenter="updateArtworkHover"
    @pointermove="updateArtworkHover"
    @pointerleave="leaveCard"
  >
    <RouterLink
      :to="{ path: '/catalog', query: { template: template.slug } }"
      custom
      v-slot="{ href }"
    >
      <a
        class="catalog-product-hit-area"
        :href="href"
        :aria-label="detailLinkLabel"
        :data-template-detail-trigger="template.slug"
        @click="emit('open', template, $event)"
        @auxclick="emit('remember', template.slug, $event)"
        @contextmenu="emit('remember', template.slug, $event)"
      ></a>
    </RouterLink>
    <div ref="artworkElement" class="catalog-product-art">
      <PublicTemplateArtwork :template="template" :hover-intent="pointerOverArtwork" />
      <span
        v-if="accessState === 'premium'"
        class="catalog-product-badge"
        :class="`catalog-product-badge--${accessState}`"
      >
        <i class="pi" :class="accessIcon" aria-hidden="true"></i>{{ accessLabel }}
      </span>
    </div>
    <div class="template-card-body">
      <span v-if="!shelf && category" class="template-category-label">{{ category }}</span>
      <div class="template-title">
        <component :is="heading">
          {{ metadata.name }}
        </component>
      </div>
      <p class="catalog-product-description">
        <template v-for="(segment, index) in descriptionSegments" :key="index">
          <strong v-if="segment.type === 'strong'">{{ segment.text }}</strong>
          <em v-else-if="segment.type === 'em'">{{ segment.text }}</em>
          <template v-else>{{ segment.text }}</template>
        </template>
      </p>
      <div
        v-if="['purchased', 'included', 'administrative_grant'].includes(accessState)"
        class="catalog-product-access-strip"
      >
        <span class="catalog-product-badge" :class="`catalog-product-badge--${accessState}`">
          <i class="pi" :class="accessIcon" aria-hidden="true"></i>{{ accessLabel }}
        </span>
        <span>{{ accessDescription }}</span>
      </div>
      <div v-if="tags.length" class="catalog-product-tags">
        <span v-for="(tag, index) in tags" :key="index"
          ><i class="pi" :class="tag.icon" aria-hidden="true"></i>{{ tag.label }}</span
        >
      </div>
      <div class="template-card-bottom">
        <AlternateCurrencyButton
          v-if="template.is_premium && !offer.selected && offer.alternate"
          :currency="offer.alternate"
        />
        <strong v-else class="template-card-price">{{ price }}</strong>
        <span class="template-card-detail" aria-hidden="true">
          {{ t('catalog.viewDetail') }}
          <span><i class="pi pi-arrow-up-right" aria-hidden="true"></i></span>
        </span>
      </div>
    </div>
  </article>
</template>
