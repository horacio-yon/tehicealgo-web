<script setup>
import { useLocale } from '@/core/i18n.js'
defineProps({ compact: Boolean })
defineEmits(['navigate'])
const { t } = useLocale()
const links = [
  ['Home', 'pi-home', '/dashboard'],
  ['My templates', 'pi-objects-column', '/dashboard/templates'],
  ['Explore', 'pi-compass', '/dashboard/explore'],
  ['My publications', 'pi-globe', '/dashboard/publications'],
  ['Purchases', 'pi-shopping-bag', '/dashboard/purchases'],
  ['Downloads', 'pi-download', '/dashboard/downloads'],
  ['Subscription', 'pi-star', '/dashboard/subscription'],
  ['Settings', 'pi-cog', '/dashboard/settings'],
]
</script>
<template>
  <nav class="admin-navigation user-navigation" :aria-label="t('Your workspace')">
    <div class="nav-group">
      <span v-if="!compact" class="nav-group-label">{{ t('Your workspace') }}</span><RouterLink
        v-for="[label, icon, path] in links"
        :key="path"
        :to="path"
        :class="{ 'nav-exact': $route.path === path }"
        :aria-current="$route.path === path ? 'page' : undefined"
        :title="t(label)"
        :aria-label="t(label)"
        @click="$emit('navigate')"
        ><i :class="['pi', icon]" aria-hidden="true"></i
        ><span v-if="!compact">{{ t(label) }}</span></RouterLink
      >
    </div>
  </nav>
</template>
