<script setup>
import { onMounted, ref } from 'vue'
import { useLocale } from '../i18n.js'
import { catalogService, formatPrice } from '../services/catalog.js'
const { t, locale } = useLocale()
const templates = ref([])
const loading = ref(true)
const error = ref('')
async function load() {
  loading.value = true
  error.value = ''
  try { templates.value = (await catalogService.list({ per_page: 6 })).data }
  catch (failure) { error.value = failure.message }
  finally { loading.value = false }
}
onMounted(load)
</script>

<template>
  <div class="landing">
    <nav class="landing-nav"><a class="wordmark" href="/">m. / Manage Template</a><div><a href="/catalog">{{ t('Collection') }}</a><a href="#plans">{{ t('Plans') }}</a><a href="/login">{{ t('Sign in') }}</a></div></nav>
    <header class="landing-hero">
      <span class="eyebrow">{{ t('A considered start for your next website') }}</span>
      <h1>{{ t('Great websites start with a better canvas.') }}</h1>
      <p>{{ t('Discover a collection of web templates and find the right foundation for your next project.') }}</p>
      <div class="landing-actions"><a class="landing-primary" href="/catalog">{{ t('Explore the collection') }} &rarr;</a><a href="/register">{{ t('Create an account') }} &nearr;</a></div>
      <div class="landing-art" aria-hidden="true"><div class="art-browser"><span>STUDIO / 001</span><strong>Make room<br>for your ideas.</strong><div class="art-shapes"><i></i><i></i><i></i></div></div><div class="art-caption">DESIGN IS A STARTING POINT.</div></div>
    </header>
    <section class="landing-section">
      <div class="section-heading"><div><span class="eyebrow">{{ t('THE TEMPLATE COLLECTION') }}</span><h2>{{ t('Find your next beginning.') }}</h2></div><a href="/catalog">{{ t('All templates') }} &rarr;</a></div>
      <p v-if="loading" role="status">{{ t('Loading the collection?') }}</p>
      <div v-else-if="error" role="alert"><p>{{ t(error) }}</p><button @click="load">{{ t('Try again') }}</button></div>
      <div v-else-if="templates.length" class="landing-grid"><a v-for="(item, index) in templates" :key="item.id" class="landing-card" :href="`/catalog?q=${encodeURIComponent(item.name)}`"><div class="template-art" :class="`art-${index % 3}`"><small>{{ item.category?.name || t('Web template') }}</small><strong>{{ item.name }}</strong><span>01 / {{ t('Web template') }}</span></div><div class="card-caption"><strong>{{ item.name }}</strong><span>{{ item.is_premium ? (item.prices?.[0] ? t(formatPrice(item.prices[0], locale === 'es' ? 'es-PE' : 'en-US')) : t('Pricing unavailable')) : t('Free') }}</span></div></a></div>
      <p v-else>{{ t('No templates found.') }}</p>
    </section>
    <section id="plans" class="landing-section plans-section"><span class="eyebrow">{{ t('Plans') }}</span><h2>{{ t('A workspace that grows with you.') }}</h2><p>{{ t('Subscriptions are coming soon. Explore the collection today.') }}</p><div class="landing-grid"><article v-for="plan in ['Invitado', 'Gold', 'Platinum']" :key="plan" class="plan-card"><span>{{ plan }}</span><h3>{{ t(plan + ' plan title') }}</h3><p>{{ t(plan + ' plan description') }}</p><a href="/register">{{ t('Create an account') }} &rarr;</a></article></div></section>
    <section class="landing-section faq-section"><h2>{{ t('A few things to know.') }}</h2><details v-for="key in ['catalog', 'access', 'publishing']" :key="key"><summary>{{ t('faq.' + key + '.question') }}</summary><p>{{ t('faq.' + key + '.answer') }}</p></details></section>
    <footer class="landing-footer"><strong>m. / Manage Template</strong><a href="/catalog">{{ t('Explore the collection') }} &rarr;</a></footer>
  </div>
</template>
