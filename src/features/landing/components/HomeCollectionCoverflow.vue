<script setup>
import { taxonomyName } from '@/shared/services/taxonomyName.js'
import { templateMetadata } from '@/shared/services/templateMetadata.js'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocale } from '@/core/i18n.js'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'
import AlternateCurrencyButton from '@/features/landing/components/AlternateCurrencyButton.vue'
import { catalogService, formatPrice } from '@/shared/services/catalog.js'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import { useCollectionCoverflow } from '../composables/useCollectionCoverflow.js'

const props = defineProps({
  templates: { type: Array, required: true },
})
const { t, locale } = useLocale()
const { t: localize } = useI18n({ useScope: 'global' })
const group = ref(null)
const stage = ref(null)
const hoveredCard = ref(null)
const localizedTemplates = computed(() =>
  props.templates.map((item) => ({ ...item, ...templateMetadata(item, locale.value) })),
)
const count = computed(() => props.templates.length)
const {
  active,
  dragging,
  onClick,
  onKey,
  onPointerDown,
  onPointerMove,
  onPointerEnd,
  select,
  stepBy,
} = useCollectionCoverflow(stage, group, () => count.value)

function updateCardHover(event, id) {
  hoveredCard.value =
    !dragging.value && event.buttons === 0 && ['mouse', 'pen'].includes(event.pointerType)
      ? id
      : null
}

function description(item) {
  const copy = item.description?.trim()
  const identity = [item.name, item.slug].map((value) => value?.trim().toLocaleLowerCase())
  return copy && !identity.includes(copy.toLocaleLowerCase()) ? copy : t('gifts.productDescription')
}

const commercial = useCommercialCurrencyStore()
const offerFor = (item) => commercialPrice(item.prices, commercial.currency)

function price(item) {
  if (!item.is_premium) return t('Free')
  return t(formatPrice(offerFor(item).selected, locale.value === 'es' ? 'es-PE' : 'en-US'))
}
</script>

<template>
  <div
    ref="group"
    class="gift-coverflow"
    role="group"
    :aria-label="t('gifts.coverflow.label')"
    :tabindex="count > 1 ? 0 : undefined"
    @keydown="onKey"
  >
    <ul
      ref="stage"
      class="gift-cover-stage"
      :class="{ 'is-dragging': dragging }"
      role="list"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="onPointerEnd"
      @pointercancel="onPointerEnd"
      @lostpointercapture.self="onPointerEnd"
      @click.capture="onClick"
      @dragstart.prevent
    >
      <li
        v-for="(item, index) in localizedTemplates"
        :key="item.id"
        class="gift-cover-card"
        :class="{ 'is-current': index === active }"
        :data-cover-index="index"
        :aria-hidden="index !== active ? 'true' : undefined"
        @pointerenter="updateCardHover($event, item.id)"
        @pointermove="updateCardHover($event, item.id)"
        @pointerleave="hoveredCard = null"
        @pointerdown="hoveredCard = null"
        @pointercancel="hoveredCard = null"
      >
        <RouterLink
          v-if="index === active"
          class="gift-product"
          :draggable="false"
          :to="{ path: '/catalog', query: { template: item.slug } }"
          :aria-labelledby="`collection-detail-${item.id} collection-name-${item.id}`"
          :aria-describedby="`collection-description-${item.id} collection-price-${item.id}`"
          @click="catalogService.rememberCard(item)"
        />
        <PublicTemplateArtwork
          :template="item"
          variant="home"
          :hover-intent="hoveredCard === item.id && !dragging"
        />
        <div class="gift-product-info">
          <span v-if="taxonomyName(item.category, locale)" class="gift-product-category">
            {{ taxonomyName(item.category, locale) }}
          </span>
          <h3 :id="`collection-name-${item.id}`">{{ item.name }}</h3>
          <p :id="`collection-description-${item.id}`" class="gift-description">
            {{ description(item) }}
          </p>
          <div class="gift-product-footer">
            <span :id="`collection-price-${item.id}`" class="gift-product-price">
              <AlternateCurrencyButton
                v-if="
                  index === active &&
                  item.is_premium &&
                  !offerFor(item).selected &&
                  offerFor(item).alternate
                "
                :currency="offerFor(item).alternate"
              />
              <template v-else>{{ price(item) }}</template>
            </span>
            <span :id="`collection-detail-${item.id}`" class="gift-discover">
              {{ t('gifts.details') }}
              <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
            </span>
          </div>
        </div>
      </li>
    </ul>
    <div v-if="count > 1" class="gift-cover-controls">
      <button
        type="button"
        class="gift-cover-arrow"
        :aria-label="t('gifts.coverflow.previous')"
        @click="stepBy(-1)"
      >
        <i class="pi pi-angle-left" aria-hidden="true"></i>
      </button>
      <div class="gift-cover-pages" role="group" :aria-label="t('gifts.coverflow.positions')">
        <button
          v-for="(item, index) in localizedTemplates"
          :key="item.id"
          type="button"
          class="gift-cover-dot"
          :aria-label="localize('gifts.coverflow.show', { name: item.name })"
          :aria-current="active === index ? 'true' : undefined"
          @click="select(index)"
        >
          <span aria-hidden="true"></span>
        </button>
      </div>
      <button
        type="button"
        class="gift-cover-arrow"
        :aria-label="t('gifts.coverflow.next')"
        @click="stepBy(1)"
      >
        <i class="pi pi-angle-right" aria-hidden="true"></i>
      </button>
    </div>
    <p v-if="count > 1" class="gift-cover-hint">{{ t('gifts.coverflow.hint') }}</p>
    <p v-if="count > 1" class="gift-cover-announcement" aria-live="polite" aria-atomic="true">
      {{
        localize('gifts.coverflow.position', {
          index: active + 1,
          total: count,
          name: localizedTemplates[active]?.name,
        })
      }}
    </p>
  </div>
</template>
