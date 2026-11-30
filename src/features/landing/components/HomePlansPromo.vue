<script setup>
import { useLocale } from '@/core/i18n.js'
import HomePlansArtwork from './HomePlansArtwork.vue'

defineProps({ christmasActive: { type: Boolean, default: false } })

const { t } = useLocale()
const copy = (key) => t('gifts.plansPromo.' + key)
const options = [
  { key: 'individual', icon: 'pi-gift' },
  { key: 'plans', icon: 'pi-sparkles' },
]
</script>

<template>
  <div class="home-plans" :class="{ 'home-plans--christmas': christmasActive }">
    <div class="home-plans__copy">
      <span class="gift-kicker home-plans__label">{{ copy('label') }}</span>
      <h2 id="home-plans-title">
        <span>{{ copy('title') }}</span>
        {{ ' ' }}
        <em>{{ copy('accent') }}</em>
      </h2>
      <p class="home-plans__intro">{{ copy('body') }}</p>
      <ul class="home-plans__options" role="list">
        <li v-for="{ key, icon } in options" :key="key">
          <i :class="['pi', icon]" aria-hidden="true"></i>
          <div>
            <strong>{{ copy(key) }}</strong>
            <p>{{ copy(key + 'Body') }}</p>
          </div>
        </li>
      </ul>
      <RouterLink class="home-plans__cta" to="/pricing">
        {{ copy('cta') }} <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
      </RouterLink>
    </div>
    <div class="home-plans__artwork" aria-hidden="true">
      <HomePlansArtwork :christmas-active="christmasActive" />
    </div>
  </div>
</template>

<style src="./home-plans-promo.css"></style>
