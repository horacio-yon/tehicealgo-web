<script setup>
import { computed } from 'vue'
import { useLocale } from '@/core/i18n.js'
import { formatPrice } from '@/shared/services/catalog.js'
import PublicTemplateArtwork from './PublicTemplateArtwork.vue'
import AlternateCurrencyButton from './AlternateCurrencyButton.vue'
import { commercialPrice, useCommercialCurrencyStore } from '@/shared/stores/commercialCurrency.js'

const props = defineProps({
  template: { type: Object, required: true },
  shelf: Boolean,
  heading: { type: String, default: 'h2' },
})
const emit = defineEmits(['open', 'remember'])
const { t, locale } = useLocale()
const commercial = useCommercialCurrencyStore()
const offer = computed(() => commercialPrice(props.template.prices, commercial.currency))
const category = computed(() => props.template.category?.public_name?.trim())
const detailLinkLabel = computed(() => `${props.template.name}, ${t('catalog.viewDetail')}`)
const description = computed(() => {
  const copy = props.template.description?.trim()
  const identity = [props.template.name, props.template.slug].map((value) =>
    value?.trim().toLowerCase(),
  )
  return copy && !identity.includes(copy.toLowerCase()) ? copy : t('catalog.genericDescription')
})
const price = computed(() =>
  props.template.is_premium === false
    ? t('Free')
    : t(formatPrice(offer.value.selected, locale.value === 'es' ? 'es-PE' : 'en-US')),
)
const tags = computed(() =>
  (props.template.tags ?? [])
    .map((tag) => ({
      label:
        tag.slug === 'responsive' ? t('catalog.tag.mobileFriendly') : tag.public_name || tag.name,
      icon: tag.slug === 'responsive' ? 'pi-mobile' : 'pi-tag',
    }))
    .filter((tag) => tag.label)
    .slice(0, 2),
)
</script>

<template>
  <article class="template-card catalog-product" :class="{ 'catalog-product--shelf': shelf }">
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
    <div class="catalog-product-art">
      <PublicTemplateArtwork :template="template" />
      <span v-if="template.is_premium" class="catalog-product-badge">
        <i class="pi pi-star-fill" aria-hidden="true"></i>{{ t('Premium') }}
      </span>
    </div>
    <div class="template-card-body">
      <span v-if="!shelf && category" class="template-category-label">{{ category }}</span>
      <div class="template-title">
        <component :is="heading">
          {{ template.name }}
        </component>
      </div>
      <p>{{ description }}</p>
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
