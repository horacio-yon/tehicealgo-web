<script setup>
import { computed } from 'vue'
import Button from 'primevue/button'
import SelectButton from 'primevue/selectbutton'
import { RouterLink } from 'vue-router'
import PageContainer from '@/features/editor/components/PageContainer.vue'
import SettingsRow from '@/features/editor/components/SettingsRow.vue'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import { useAuthStore } from '@/shared/stores/auth.js'

const { t, locale, setLocale } = useLocale()
const { themePreference, setTheme } = useTheme()
const auth = useAuthStore()

const initials = computed(
  () =>
    auth.user?.name
      ?.split(/\s+/)
      .map((part) => part[0])
      .slice(0, 2)
      .join('')
      .toUpperCase() || 'MT',
)

const appearanceOptions = computed(() => [
  { value: 'light', label: t('Light'), icon: 'pi pi-sun' },
  { value: 'dark', label: t('Dark'), icon: 'pi pi-moon' },
  { value: 'system', label: t('System'), icon: 'pi pi-desktop' },
])
</script>

<template>
  <PageContainer variant="narrow">
    <section class="admin-page user-settings-page">
      <div class="page-heading">
        <div>
          <span class="section-kicker">{{ t('Your workspace') }}</span>
          <h1>{{ t('Settings') }}</h1>
          <p>{{ t('Preferences are saved in this browser.') }}</p>
        </div>
      </div>

      <div class="settings-groups">
        <section class="admin-surface settings-surface settings-card">
          <div class="surface-heading">
            <div>
              <h2>{{ t('Account') }}</h2>
            </div>
          </div>
          <div class="settings-account-profile">
            <span class="account-avatar settings-avatar" aria-hidden="true">{{ initials }}</span>
            <div>
              <strong>{{ auth.user?.name }}</strong>
              <span>{{ auth.user?.email }}</span>
            </div>
          </div>
        </section>

        <section class="admin-surface settings-surface settings-card">
          <div class="surface-heading">
            <div>
              <h2>{{ t('Preferences') }}</h2>
            </div>
          </div>
          <div class="settings-card-content">
            <SettingsRow title="Language" description="Choose the language of your workspace.">
              <SelectButton
                :model-value="locale"
                :options="['es', 'en']"
                :allow-empty="false"
                :aria-label="t('Language')"
                @update:model-value="setLocale"
              >
                <template #option="{ option }">{{ option.toUpperCase() }}</template>
              </SelectButton>
            </SettingsRow>
            <SettingsRow title="Appearance" description="Choose a comfortable color scheme.">
              <SelectButton
                :model-value="themePreference"
                :options="appearanceOptions"
                option-label="label"
                option-value="value"
                :allow-empty="false"
                :aria-label="t('Appearance')"
                @update:model-value="setTheme"
              >
                <template #option="{ option }">
                  <i :class="option.icon" aria-hidden="true"></i>
                  <span>{{ option.label }}</span>
                </template>
              </SelectButton>
            </SettingsRow>
          </div>
        </section>

        <section class="admin-surface settings-surface settings-card">
          <div class="surface-heading">
            <div>
              <h2>{{ t('Security') }}</h2>
            </div>
          </div>
          <div class="settings-card-content">
            <SettingsRow
              title="Change password"
              description="We will send a secure password reset link to your email."
            >
              <Button
                :as="RouterLink"
                to="/forgot-password"
                severity="secondary"
                outlined
                icon="pi pi-envelope"
                :label="t('Change password')"
              />
            </SettingsRow>
          </div>
        </section>
      </div>
    </section>
  </PageContainer>
</template>
