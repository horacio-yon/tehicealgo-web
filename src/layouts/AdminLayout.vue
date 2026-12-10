<script setup>
import { computed, ref } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import Button from 'primevue/button'
import Drawer from 'primevue/drawer'
import Breadcrumb from 'primevue/breadcrumb'
import Menu from 'primevue/menu'
import Toast from 'primevue/toast'
import ConfirmDialog from 'primevue/confirmdialog'
import SelectButton from 'primevue/selectbutton'
import { useToast } from 'primevue/usetoast'
import AdminNavigation from '@/features/admin/components/AdminNavigation.vue'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import PaymentNotificationBell from '@/shared/components/PaymentNotificationBell.vue'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale, readPreference } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
const auth = useAuthStore(),
  router = useRouter(),
  route = useRoute(),
  toast = useToast()
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme()
const compact = ref(readPreference('manage-template.sidebar', 'open') === 'compact'),
  mobileOpen = ref(false),
  accountMenu = ref(),
  signingOut = ref(false)
const breadcrumbs = computed(() => [{ label: t(route.meta.title || 'Overview') }])
const initials = computed(
  () =>
    auth.user?.name
      ?.split(' ')
      .map((part) => part[0])
      .slice(0, 2)
      .join('') || 'MT',
)
function toggleSidebar() {
  if (window.matchMedia('(max-width: 1023px)').matches) mobileOpen.value = !mobileOpen.value
  else {
    compact.value = !compact.value
    try {
      localStorage.setItem('manage-template.sidebar', compact.value ? 'compact' : 'open')
    } catch {
      /* Storage is optional. */
    }
  }
}
async function logout() {
  signingOut.value = true
  try {
    await auth.logout()
    await router.replace('/login')
  } catch (failure) {
    toast.add({
      severity: 'error',
      summary: t('The request could not be completed.'),
      detail: t(failure.message),
      life: 6000,
    })
  } finally {
    signingOut.value = false
  }
}
const accountItems = computed(() => [
  { label: auth.user?.email, disabled: true },
  { separator: true },
  { label: t('Your workspace'), icon: 'pi pi-home', command: () => router.push('/dashboard') },
  { label: t('Settings'), icon: 'pi pi-cog', command: () => router.push('/admin/settings') },
  { label: t('Sign out'), icon: 'pi pi-sign-out', command: logout, disabled: signingOut.value },
])
</script>
<template>
  <div class="admin-shell" :class="{ 'is-compact': compact }">
    <Toast /><ConfirmDialog />
    <aside class="admin-sidebar">
      <RouterLink
        to="/admin"
        class="admin-brand"
        :title="t('brand.name')"
        :aria-label="t('brand.name')"
      >
        <span class="admin-brand-mark">
          <BrandLogo :size="compact ? 'icon' : 'medium'" />
          <small v-if="!compact">{{ t('Administration') }}</small>
        </span>
      </RouterLink>
      <AdminNavigation :compact="compact" />
      <div v-if="!compact" class="sidebar-footer">
        <span class="session-indicator"></span>{{ t('Your session is active') }}
      </div>
    </aside>
    <Drawer v-model:visible="mobileOpen" :header="t('Administration')" class="admin-mobile-drawer"
      ><AdminNavigation @navigate="mobileOpen = false"
    /></Drawer>
    <div class="admin-body">
      <header class="admin-topbar">
        <div class="topbar-start">
          <Button
            icon="pi pi-bars"
            text
            severity="secondary"
            :aria-label="t('Toggle navigation')"
            @click="toggleSidebar"
          /><Breadcrumb :home="{ icon: 'pi pi-home', route: '/admin' }" :model="breadcrumbs"
            ><template #item="{ item }"
              ><RouterLink v-if="item.route" :to="item.route" :aria-label="t('Overview')"
                ><i :class="item.icon"></i></RouterLink
              ><span v-else>{{ item.label }}</span></template
            ></Breadcrumb
          >
        </div>
        <div class="topbar-actions">
          <SelectButton
            :model-value="locale"
            :options="['es', 'en']"
            :allow-empty="false"
            :aria-label="t('Language')"
            @update:model-value="setLocale"
            ><template #option="{ option }">{{ option.toUpperCase() }}</template></SelectButton
          ><PaymentNotificationBell :admin="true" /><Button
            :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
            text
            severity="secondary"
            :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
            @click="toggleTheme"
          /><Button
            class="account-button"
            text
            severity="secondary"
            aria-haspopup="true"
            aria-controls="admin-account-menu"
            @click="accountMenu.toggle($event)"
            ><span class="account-avatar">{{ initials }}</span
            ><span class="account-name"
              >{{ auth.user?.name }}<small>{{ t('Administrator') }}</small></span
            ><i class="pi pi-angle-down"></i></Button
          ><Menu id="admin-account-menu" ref="accountMenu" :model="accountItems" popup />
        </div>
      </header>
      <main class="admin-content"><RouterView :key="route.path" /></main>
      <footer class="admin-bottom">
        <span>{{ t('brand.name') }}</span><RouterLink to="/catalog"
          >{{ t('View public catalog') }} <i class="pi pi-arrow-up-right"></i
        ></RouterLink>
      </footer>
    </div>
  </div>
</template>
