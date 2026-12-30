<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Breadcrumb from 'primevue/breadcrumb'
import Drawer from 'primevue/drawer'
import Menu from 'primevue/menu'
import SelectButton from 'primevue/selectbutton'
import Tag from 'primevue/tag'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import Toast from 'primevue/toast'
import ConfirmDialog from 'primevue/confirmdialog'
import { useToast } from 'primevue/usetoast'
import SupportSessionBanner from '@/shared/components/SupportSessionBanner.vue'
import UserNavigation from '@/features/editor/components/UserNavigation.vue'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import PaymentNotificationBell from '@/shared/components/PaymentNotificationBell.vue'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { useLocale, readPreference } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import { accountRoleLabel } from '@/shared/services/accountRoleLabel.js'
const auth = useAuthStore(),
  workspace = useWorkspaceStore(),
  route = useRoute(),
  router = useRouter(),
  toast = useToast()
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme()
const compact = ref(readPreference('manage-template.user-sidebar', 'open') === 'compact'),
  mobileOpen = ref(false),
  menu = ref(),
  busy = ref(false)
const initials = computed(
  () =>
    auth.user?.name
      ?.split(' ')
      .map((value) => value[0])
      .slice(0, 2)
      .join('') || 'MT',
)
const breadcrumbs = computed(() => [{ label: t(route.meta.title || 'Home') }])
const accountItems = computed(() => [
  { label: auth.user?.email, disabled: true },
  { separator: true },
  ...(auth.canManageTemplates
    ? [{ label: t('Administration'), icon: 'pi pi-shield', command: () => router.push('/admin') }]
    : []),
  { label: t('Settings'), icon: 'pi pi-cog', command: () => router.push('/dashboard/settings') },
  { label: t('Sign out'), icon: 'pi pi-sign-out', command: logout, disabled: busy.value },
])
function toggleSidebar() {
  if (window.matchMedia('(max-width: 1023px)').matches) mobileOpen.value = !mobileOpen.value
  else {
    compact.value = !compact.value
    try {
      localStorage.setItem('manage-template.user-sidebar', compact.value ? 'compact' : 'open')
    } catch {
      /* Storage is optional. */
    }
  }
}
async function logout() {
  busy.value = true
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
    busy.value = false
  }
}
async function refresh() {
  try {
    await workspace.refresh()
  } catch {
    /* The store exposes the error to the layout. */
  }
}
onMounted(() => {
  workspace.ensure().catch(() => {})
})
</script>
<template>
  <div class="admin-shell user-shell" :class="{ 'is-compact': compact }">
    <Toast /><ConfirmDialog />
    <aside class="admin-sidebar">
      <RouterLink
        to="/dashboard"
        class="admin-brand"
        :title="t('brand.name')"
        :aria-label="t('brand.name')"
      >
        <span class="admin-brand-mark">
          <BrandLogo :size="compact ? 'icon' : 'medium'" />
          <small v-if="!compact">{{ t('Your workspace') }}</small>
        </span>
      </RouterLink>
      <UserNavigation :compact="compact" />
      <div
        class="user-sidebar-profile"
        :title="
          [
            auth.user?.name,
            accountRoleLabel(auth.user?.roles?.[0] || 'Invitado', t),
            workspace.overview && t('plan.' + workspace.overview.profile.plan),
          ]
            .filter(Boolean)
            .join(' · ')
        "
        :aria-label="
          [
            auth.user?.name,
            accountRoleLabel(auth.user?.roles?.[0] || 'Invitado', t),
            workspace.overview && t('plan.' + workspace.overview.profile.plan),
          ]
            .filter(Boolean)
            .join(', ')
        "
      >
        <span class="account-avatar" aria-hidden="true">{{ initials }}</span>
        <div v-if="!compact">
          <strong>{{ auth.user?.name }}</strong>
          <small>{{ accountRoleLabel(auth.user?.roles?.[0] || 'Invitado', t) }}</small>
        </div>
        <Tag
          v-if="workspace.overview"
          :value="t('plan.' + workspace.overview.profile.plan)"
          severity="secondary"
        />
      </div>
    </aside>
    <Drawer v-model:visible="mobileOpen" :header="t('Your workspace')" class="admin-mobile-drawer"
      ><UserNavigation @navigate="mobileOpen = false"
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
          />
          <Breadcrumb :home="{ icon: 'pi pi-home', route: '/dashboard' }" :model="breadcrumbs">
            <template #item="{ item }">
              <RouterLink v-if="item.route" :to="item.route" :aria-label="t('Home')"
                ><i :class="item.icon"></i
              ></RouterLink>
              <span v-else>{{ item.label }}</span>
            </template>
          </Breadcrumb>
        </div>
        <div class="topbar-actions">
          <Tag
            v-if="workspace.overview"
            class="workspace-plan-badge"
            :value="t('plan.' + workspace.overview.profile.plan)"
            severity="secondary"
          />
          <Skeleton v-else width="4rem" height="1.5rem" />
          <SelectButton
            :model-value="locale"
            :options="['es', 'en']"
            :allow-empty="false"
            :aria-label="t('Language')"
            @update:model-value="setLocale"
          >
            <template #option="{ option }">{{ option.toUpperCase() }}</template>
          </SelectButton>
          <PaymentNotificationBell :admin="false" />
          <Button
            :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
            text
            severity="secondary"
            :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
            @click="toggleTheme"
          />
          <Button
            class="account-button"
            text
            severity="secondary"
            aria-haspopup="true"
            aria-controls="workspace-account"
            @click="menu.toggle($event)"
          >
            <span class="account-avatar">{{ initials }}</span>
            <span class="account-name"
              >{{ auth.user?.name
              }}<small>{{ accountRoleLabel(auth.user?.roles?.[0] || 'Invitado', t) }}</small></span
            >
            <i class="pi pi-angle-down"></i>
          </Button>
          <Menu id="workspace-account" ref="menu" :model="accountItems" popup />
        </div>
      </header>
      <main class="admin-content">
        <SupportSessionBanner />
        <section
          v-if="auth.user && auth.user.email_verified === false"
          class="email-verification-banner"
          role="status"
          aria-live="polite"
        >
          <i class="pi pi-envelope" aria-hidden="true"></i>
          <div>
            <strong>{{ t('emailVerification.bannerTitle') }}</strong>
            <p>{{ t('emailVerification.bannerDescription') }}</p>
          </div>
          <Button
            :label="t('emailVerification.verifyNow')"
            icon="pi pi-arrow-right"
            icon-pos="right"
            severity="help"
            outlined
            @click="router.push('/verify-email')"
          />
        </section>
        <Message v-if="workspace.error" severity="error" :closable="false"
          ><span>{{ t(workspace.error) }}</span
          ><Button
            text
            :label="t('Try again')"
            :loading="workspace.loading"
            @click="refresh" /></Message
        ><RouterView :key="route.path" />
      </main>
      <footer class="admin-bottom">
        <span>{{ t('brand.name') }}</span><RouterLink to="/dashboard/explore"
          >{{ t('Explore the collection') }} <i class="pi pi-arrow-up-right"></i
        ></RouterLink>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.email-verification-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  margin-bottom: 20px;
  padding: 15px 17px;
  border: 1px solid color-mix(in srgb, var(--p-primary-color) 38%, var(--app-surface-border));
  border-radius: 14px;
  background: color-mix(in srgb, var(--p-primary-color) 10%, var(--app-surface-card));
  color: var(--p-text-color);
}

.email-verification-banner > i {
  color: var(--p-primary-color);
  font-size: 21px;
}

.email-verification-banner strong {
  font-size: 14px;
}

.email-verification-banner p {
  margin: 4px 0 0;
  color: var(--app-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.email-verification-banner :deep(button) {
  min-height: 44px;
}

@media (max-width: 680px) {
  .email-verification-banner {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
  }

  .email-verification-banner :deep(button) {
    grid-column: 1 / -1;
    justify-content: center;
    width: 100%;
  }
}
</style>
