<script setup>
import { computed, ref } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import SelectButton from 'primevue/selectbutton'
import { RouterLink, useRoute } from 'vue-router'
import PageContainer from '@/features/editor/components/PageContainer.vue'
import SettingsRow from '@/features/editor/components/SettingsRow.vue'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { authService } from '@/shared/services/auth.js'
import { startGoogleLinkFlow, verifyGoogleLinkEmailCode } from './googleLinkFlow.js'

const { t, locale, setLocale } = useLocale()
const { themePreference, setTheme } = useTheme()
const auth = useAuthStore()
const route = useRoute()
const googleLinkBusy = ref(false)
const googleEmailCodeAction = ref('')
const googleLinkError = ref('')
const googleEmailCodeRequired = ref(false)
const googleEmailCode = ref('')
const googleEmailCodeNotice = ref('')
const googleErrorKeys = {
  cancelled: 'auth.google.cancelled',
  conflict: 'auth.google.conflict',
  email_control_required: 'auth.google.emailControlRequired',
  failed: 'auth.google.failed',
  local_unverified: 'auth.google.local_unverified',
  unavailable: 'auth.google.unavailable',
  unverified: 'auth.google.unverified',
}
const googleErrorKey = computed(() =>
  typeof route.query.google_error === 'string' ? googleErrorKeys[route.query.google_error] : null,
)
const googleLinkedNotice = computed(() =>
  route.query.google_linked === '1' ? 'auth.google.linked' : null,
)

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

async function linkGoogle() {
  googleLinkBusy.value = true
  googleLinkError.value = ''
  try {
    const result = await startGoogleLinkFlow()
    if (result.status === 'email_confirmation_required') {
      googleEmailCodeRequired.value = true
      googleEmailCodeNotice.value =
        result.delivery?.delivery_status === 'pending'
          ? 'auth.google.emailCodeSending'
          : 'auth.google.emailCodeSent'
      return
    }

    redirectToGoogle(result.redirectUrl)
  } catch (failure) {
    if (
      failure?.data?.error === 'too_many_requests' ||
      failure?.data?.error === 'email_delivery_failed'
    ) {
      googleEmailCodeRequired.value = true
    }
    googleLinkError.value = googleLinkFailureKey(failure)
  } finally {
    googleLinkBusy.value = false
  }
}

function redirectToGoogle(url) {
  const authorizationUrl = new URL(url, globalThis.location.origin)
  if (
    authorizationUrl.protocol !== 'https:' ||
    authorizationUrl.hostname !== 'accounts.google.com'
  ) {
    throw new Error('Invalid Google authorization URL.')
  }
  globalThis.location.assign(authorizationUrl.href)
}

function googleLinkFailureKey(failure) {
  const error = failure?.data?.error ?? failure?.data?.code
  if (error === 'unavailable') return 'auth.google.unavailable'
  if (error === 'local_unverified') return 'auth.google.local_unverified'
  if (error === 'email_control_required') return 'auth.google.emailControlRequired'
  if (error === 'email_delivery_failed') return 'auth.google.emailCodeFailed'
  if (error === 'verification_code_expired') return 'auth.google.emailCodeExpired'
  if (error === 'invalid_verification_code' || error === 'verification_attempts_exhausted') {
    return 'auth.google.emailCodeInvalid'
  }
  if (error === 'too_many_requests' || failure?.status === 429) {
    return 'auth.google.emailCodeRateLimited'
  }
  return 'auth.google.failed'
}

async function resendGoogleEmailCode() {
  googleEmailCodeAction.value = 'resend'
  googleLinkError.value = ''
  googleEmailCodeNotice.value = ''
  try {
    const delivery = await authService.sendGoogleLinkEmailCode()
    googleEmailCodeNotice.value =
      delivery?.delivery_status === 'pending'
        ? 'auth.google.emailCodeSending'
        : 'auth.google.emailCodeSent'
  } catch (failure) {
    googleLinkError.value = googleLinkFailureKey(failure)
  } finally {
    googleEmailCodeAction.value = ''
  }
}

async function verifyGoogleEmailCode() {
  if (googleLinkBusy.value || !/^\d{6}$/.test(googleEmailCode.value)) return

  googleLinkBusy.value = true
  googleEmailCodeAction.value = 'verify'
  googleLinkError.value = ''
  try {
    const result = await verifyGoogleLinkEmailCode(googleEmailCode.value)
    googleEmailCodeRequired.value = false
    googleEmailCodeNotice.value = ''
    redirectToGoogle(result.redirectUrl)
  } catch (failure) {
    googleLinkError.value = googleLinkFailureKey(failure)
  } finally {
    googleEmailCodeAction.value = ''
    googleLinkBusy.value = false
  }
}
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

      <Message v-if="googleErrorKey" severity="error" :closable="false" role="alert">
        <span>{{ t(googleErrorKey) }}</span>
      </Message>
      <Message v-if="googleLinkError" severity="error" :closable="false" role="alert">
        <span>{{ t(googleLinkError) }}</span>
      </Message>
      <Message v-if="googleLinkedNotice" severity="success" :closable="false" role="status">
        <span>{{ t(googleLinkedNotice) }}</span>
      </Message>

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
            <SettingsRow
              title="auth.google.accountTitle"
              description="auth.google.accountDescription"
            >
              <Button
                v-if="auth.user?.google_link_available"
                severity="secondary"
                outlined
                :label="t('auth.google.link')"
                :loading="googleLinkBusy"
                :disabled="googleLinkBusy || googleEmailCodeAction !== ''"
                @click="linkGoogle"
              />
              <Button
                v-else-if="auth.user?.google_link_requires_verification"
                :as="RouterLink"
                to="/verify-email"
                severity="secondary"
                outlined
                icon="pi pi-envelope"
                :label="t('auth.google.verifyEmailFirst')"
              />
              <span v-else-if="auth.user?.google_linked">{{ t('auth.google.linked') }}</span>
              <span v-else>{{ t('auth.google.linkUnavailable') }}</span>
            </SettingsRow>
            <div v-if="googleEmailCodeRequired" class="google-link-email-confirmation">
              <Message v-if="googleEmailCodeNotice" severity="info" :closable="false" role="status">
                {{ t(googleEmailCodeNotice) }}
              </Message>
              <label class="google-link-email-code">
                <span>{{ t('auth.google.emailCodeLabel') }}</span>
                <input
                  v-model.trim="googleEmailCode"
                  inputmode="numeric"
                  autocomplete="one-time-code"
                  maxlength="6"
                  pattern="[0-9]{6}"
                  :aria-label="t('auth.google.emailCodeLabel')"
                  :disabled="googleLinkBusy || googleEmailCodeAction !== ''"
                />
              </label>
              <div class="google-link-email-actions">
                <Button
                  severity="primary"
                  :label="t('auth.google.emailCodeVerify')"
                  :loading="googleEmailCodeAction === 'verify'"
                  :disabled="
                    googleLinkBusy ||
                    googleEmailCodeAction !== '' ||
                    !/^\d{6}$/.test(googleEmailCode)
                  "
                  @click="verifyGoogleEmailCode"
                />
                <Button
                  severity="secondary"
                  text
                  :label="t('auth.google.emailCodeResend')"
                  :loading="googleEmailCodeAction === 'resend'"
                  :disabled="googleLinkBusy || googleEmailCodeAction !== ''"
                  @click="resendGoogleEmailCode"
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </section>
  </PageContainer>
</template>

<style scoped>
.google-link-email-confirmation {
  display: grid;
  gap: 12px;
  width: 100%;
  max-width: 100%;
  min-width: 0;
  margin-bottom: 16px;
  padding: 16px;
  border: 1px solid var(--app-surface-border);
  border-radius: 12px;
  background: var(--app-surface-chrome);
}

.google-link-email-code {
  display: grid;
  gap: 8px;
  min-width: 0;
  color: var(--p-text-color);
  font-size: 13px;
}

.google-link-email-code input {
  box-sizing: border-box;
  width: 100%;
  max-width: 320px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--p-form-field-border-color);
  border-radius: var(--p-form-field-border-radius);
  background: var(--p-form-field-background);
  color: var(--p-form-field-color);
  font: inherit;
}

.google-link-email-code input:focus-visible {
  outline: 2px solid var(--p-primary-color);
  outline-offset: 2px;
}

.google-link-email-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
}

.google-link-email-actions :deep(.p-button) {
  min-height: 44px;
  max-width: 100%;
}
</style>
