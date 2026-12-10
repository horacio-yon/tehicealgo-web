<script setup>
import { useLocale } from '@/core/i18n.js'
defineProps({ compact: Boolean })
defineEmits(['navigate'])
const { t } = useLocale()
const groups = [
  {
    label: 'Workspace',
    items: [
      ['Overview', 'pi-chart-pie', '/admin'],
      ['Manage templates', 'pi-objects-column', '/admin/templates'],
      ['Categories', 'pi-folder', '/admin/categories'],
      ['Tags', 'pi-tags', '/admin/tags'],
    ],
  },
  {
    label: 'Business',
    items: [
      ['Users', 'pi-users', '/admin/users'],
      ['Roles', 'pi-shield', '/admin/roles'],
      ['Purchases', 'pi-shopping-bag', '/admin/purchases'],
      ['Payments', 'pi-credit-card', '/admin/payments'],
      ['Notifications', 'pi-bell', '/admin/notifications'],
      ['Plans', 'pi-sparkles', '/admin/plans'],
    ],
  },
  { label: 'Preferences', items: [['Settings', 'pi-cog', '/admin/settings']] },
]
</script>
<template>
  <nav class="admin-navigation" :aria-label="t('Administration')">
    <div v-for="group in groups" :key="group.label" class="nav-group">
      <span v-if="!compact" class="nav-group-label">{{ t(group.label) }}</span>
      <RouterLink
        v-for="[label, icon, path] in group.items"
        :key="path"
        :to="path"
        :title="t(label)"
        :aria-label="t(label)"
        :class="{ 'nav-exact': $route.path === path }"
        @click="$emit('navigate')"
        ><i :class="['pi', icon]" aria-hidden="true"></i
        ><span v-if="!compact">{{ t(label) }}</span></RouterLink
      >
    </div>
  </nav>
</template>
