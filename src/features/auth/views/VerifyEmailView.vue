<script setup>
import { computed, nextTick, onMounted, onUnmounted, reactive, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import OtpInput from '@/features/auth/components/OtpInput.vue'
import { useLocale } from '@/core/i18n.js'
import { useTheme } from '@/core/theme.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useEmailVerificationStore } from '@/shared/stores/emailVerification.js'
import { resumeSensitiveAction } from '@/core/api.js'
import '@/layouts/public.css'

const auth = useAuthStore()
const verification = useEmailVerificationStore()
const route = useRoute()
const router = useRouter()
const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const loading = ref(true)
const busy = ref(false)
const errorKey = ref('')
const errorValues = ref({})
const noticeKey = ref('')
const changingEmail = ref(false)
const purchaseNeedsConfirmation = ref(false)
const enteredCode = ref('')
const otp = ref()
const purchaseConfirmationButton = ref()
const emailForm = reactive({ email: auth.user?.email || '', password: '' })
let pendingDeliveryPoll = null
const status = computed(() => verification.status || {})
const email = computed(() => auth.user?.email || '')
const canVerify = computed(() => status.value.can_verify === true)
const deliveryPending = computed(() => status.value.delivery_status === 'pending')
const resendReady = computed(() => verification.canResend)
const resendLabel = computed(() =>
  verification.retryAfterSeconds > 0
    ? t('emailVerification.resendCountdown', { seconds: verification.retryAfterSeconds })
    : status.value.delivery_status === 'sent'
      ? t('emailVerification.resend')
      : t('emailVerification.send'),
)

function clearFeedback() {
  errorKey.value = ''
  errorValues.value = {}
  noticeKey.value = ''
}

function toggleEmailChange() {
  changingEmail.value = !changingEmail.value
  clearFeedback()
}

function setFailure(failure, context = 'send') {
  if (failure.code === 'email_delivery_failed') {
    errorKey.value = 'emailVerification.sendFailed'
  } else if (failure.code === 'verification_code_expired') {
    errorKey.value = 'emailVerification.expired'
  } else if (failure.data?.reason === 'session_mismatch') {
    errorKey.value = 'emailVerification.otherSession'
  } else if (failure.data?.reason === 'challenge_attempts_exhausted') {
    errorKey.value = 'emailVerification.tooManyAttempts'
    errorValues.value = { minutes: Math.max(1, Math.ceil(failure.retryAfterSeconds / 60)) }
  } else if (failure.code === 'invalid_verification_code') {
    errorKey.value =
      verification.remainingAttempts === null
        ? 'emailVerification.invalid'
        : 'emailVerification.incorrect'
    errorValues.value = { remaining: verification.remainingAttempts }
  } else if (failure.status === 429) {
    errorKey.value =
      context === 'verify' ? 'emailVerification.rateLimited' : 'emailVerification.sendRateLimited'
    errorValues.value = { seconds: failure.retryAfterSeconds || 1 }
  } else if (failure.status === 422 && failure.errors?.password) {
    errorKey.value = 'emailVerification.passwordIncorrect'
  } else if (failure.status === 422 && failure.errors?.email) {
    errorKey.value = 'emailVerification.emailUnavailable'
  } else {
    errorKey.value =
      context === 'send' || context === 'change'
        ? 'emailVerification.sendFailed'
        : 'emailVerification.invalid'
  }
}

async function refreshStatus() {
  try {
    const current = await verification.refreshStatus()
    if (current.delivery_status === 'pending') startPendingDeliveryPoll()
    else stopPendingDeliveryPoll()
    if (current.email_verified) {
      await router.replace('/dashboard')
      return
    }
    if (!current.delivery_status && verification.retryAfterSeconds === 0) {
      await sendCode()
    }
  } catch (failure) {
    setFailure(failure)
  } finally {
    loading.value = false
  }
}

function stopPendingDeliveryPoll() {
  if (pendingDeliveryPoll !== null) {
    clearInterval(pendingDeliveryPoll)
    pendingDeliveryPoll = null
  }
}

function startPendingDeliveryPoll() {
  if (pendingDeliveryPoll !== null) return
  pendingDeliveryPoll = setInterval(async () => {
    if (document.hidden) return
    try {
      const current = await verification.refreshStatus()
      if (current.delivery_status === 'pending') return

      stopPendingDeliveryPoll()
      if (current.delivery_status === 'failed') errorKey.value = 'emailVerification.sendFailed'
      else if (current.can_verify) noticeKey.value = 'emailVerification.sentNotice'
    } catch (failure) {
      if (failure.status !== 429) setFailure(failure)
    }
  }, 2500)
}

async function sendCode() {
  clearFeedback()
  busy.value = true
  try {
    const current = await verification.sendCode()
    if (current.delivery_status === 'sent' && current.can_verify) {
      noticeKey.value = 'emailVerification.sentNotice'
      await otp.value?.focusFirst()
    } else if (current.delivery_status === 'pending') {
      noticeKey.value = 'emailVerification.sending'
      startPendingDeliveryPoll()
    } else if (current.delivery_status === 'failed') {
      errorKey.value = 'emailVerification.sendFailed'
    }
  } catch (failure) {
    setFailure(failure)
  } finally {
    busy.value = false
  }
}

async function verifyCode(code) {
  if (busy.value || !canVerify.value) return
  clearFeedback()
  busy.value = true
  try {
    await verification.verifyCode(code)
    noticeKey.value = 'emailVerification.verified'
    const action = auth.pendingSensitiveAction
    if (!action) {
      await router.replace(safeInternalPath(route.query.returnTo) || '/dashboard')
      return
    }
    if (action.kind === 'purchase') {
      purchaseNeedsConfirmation.value = true
      await nextTick()
      purchaseConfirmationButton.value?.focus()
      return
    }

    try {
      await resumeSensitiveAction(action)
      auth.clearPendingSensitiveAction()
      const target = safeInternalPath(action.returnTo) || '/dashboard'
      await router.replace(target)
    } catch (failure) {
      auth.clearPendingSensitiveAction()
      setFailure(failure, 'resume')
      errorKey.value = 'emailVerification.actionResumeFailed'
    }
  } catch (failure) {
    if (failure.code === 'google_signup_session_proof_required') {
      stopPendingDeliveryPoll()
      auth.expire()
      verification.reset()
      enteredCode.value = ''
      await otp.value?.clear()

      const redirect = safeInternalPath(route.query.returnTo)
      await router.replace({
        path: '/login',
        query: {
          google_error: 'signup_session_proof_required',
          ...(redirect ? { redirect } : {}),
        },
      })
      return
    }

    setFailure(failure, 'verify')
    await otp.value?.clear()
  } finally {
    busy.value = false
  }
}

async function submitEmailChange() {
  clearFeedback()
  busy.value = true
  try {
    await verification.changeEmail({ email: emailForm.email, password: emailForm.password })
    emailForm.password = ''
    changingEmail.value = false
    noticeKey.value = 'emailVerification.changed'
    if (status.value.delivery_status !== 'sent') errorKey.value = 'emailVerification.sendFailed'
    if (status.value.delivery_status === 'pending') startPendingDeliveryPoll()
  } catch (failure) {
    setFailure(failure, 'change')
  } finally {
    busy.value = false
  }
}

function safeInternalPath(value) {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')
    ? value
    : null
}

async function continueAfterPurchaseVerification() {
  const action = auth.pendingSensitiveAction
  auth.clearPendingSensitiveAction()
  purchaseNeedsConfirmation.value = false
  const target = safeInternalPath(action?.returnTo) || '/dashboard'
  await router.replace(target)
}

async function continueLater() {
  auth.clearPendingSensitiveAction()
  await router.replace('/dashboard')
}

async function logout() {
  busy.value = true
  try {
    await auth.logout()
    verification.reset()
    await router.replace('/login')
  } catch (failure) {
    setFailure(failure)
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  emailForm.email = email.value
  void refreshStatus()
})

onUnmounted(stopPendingDeliveryPoll)
</script>

<template>
  <div class="email-verification-page">
    <header class="email-verification-header">
      <RouterLink to="/dashboard" class="email-verification-brand" :aria-label="t('brand.name')">
        <BrandLogo />
      </RouterLink>
      <div class="email-verification-controls">
        <div class="email-verification-language" role="group" :aria-label="t('Language')">
          <button
            v-for="language in ['es', 'en']"
            :key="language"
            type="button"
            :aria-pressed="locale === language"
            @click="setLocale(language)"
          >
            {{ language.toUpperCase() }}
          </button>
        </div>
        <button
          class="email-verification-icon-button"
          type="button"
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          @click="toggleTheme"
        >
          <i :class="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" aria-hidden="true"></i>
        </button>
        <button class="email-verification-logout" type="button" :disabled="busy" @click="logout">
          <i class="pi pi-sign-out" aria-hidden="true"></i>
          <span>{{ t('Sign out') }}</span>
        </button>
      </div>
    </header>

    <main class="email-verification-main">
      <section class="email-verification-card" aria-labelledby="email-verification-title">
        <div class="email-verification-illustration" aria-hidden="true">
          <svg viewBox="0 0 180 138" fill="none">
            <defs>
              <linearGradient
                id="otp-envelope"
                x1="36"
                y1="45"
                x2="142"
                y2="132"
                gradientUnits="userSpaceOnUse"
              >
                <stop stop-color="#E5C7FF" />
                <stop offset="1" stop-color="#A34BD4" />
              </linearGradient>
              <linearGradient
                id="otp-flap"
                x1="48"
                y1="70"
                x2="126"
                y2="121"
                gradientUnits="userSpaceOnUse"
              >
                <stop stop-color="#DDBBFF" />
                <stop offset="1" stop-color="#B56AE5" />
              </linearGradient>
            </defs>
            <path
              d="M29 48 83 10a12 12 0 0 1 14 0l54 38v67a12 12 0 0 1-12 12H41a12 12 0 0 1-12-12V48Z"
              fill="url(#otp-envelope)"
            />
            <rect x="48" y="32" width="84" height="63" rx="8" fill="#FFF9FF" />
            <path
              d="M60 57h60"
              stroke="#8426B2"
              stroke-width="6"
              stroke-linecap="round"
              stroke-dasharray="1 10"
            />
            <path
              d="m31 48 59 45 59-45v67a12 12 0 0 1-12 12H43a12 12 0 0 1-12-12V48Z"
              fill="url(#otp-flap)"
            />
            <path d="m31 115 40-35m78 35-40-35" stroke="#EBD5FF" stroke-width="2" />
            <path
              d="m18 28 3 8 8 3-8 3-3 8-3-8-8-3 8-3 3-8Zm142 7 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Zm-3 49 2 6 6 2-6 2-2 6-2-6-6-2 6-2 2-6Z"
              fill="#FFC94F"
            />
          </svg>
        </div>

        <template v-if="purchaseNeedsConfirmation">
          <span class="email-verification-kicker">{{ t('emailVerification.successKicker') }}</span>
          <h1 id="email-verification-title">{{ t('emailVerification.verifiedTitle') }}</h1>
          <p class="email-verification-description">
            {{ t('emailVerification.purchaseConfirmDescription') }}
          </p>
          <button
            ref="purchaseConfirmationButton"
            class="email-verification-primary"
            type="button"
            @click="continueAfterPurchaseVerification"
          >
            {{ t('emailVerification.reviewOffer') }}
            <i class="pi pi-arrow-right" aria-hidden="true"></i>
          </button>
        </template>

        <template v-else>
          <span class="email-verification-kicker">{{ t('emailVerification.kicker') }}</span>
          <h1 id="email-verification-title">{{ t('emailVerification.title') }}</h1>
          <p class="email-verification-description">
            {{ t('emailVerification.sentTo') }} <strong>{{ email }}</strong>.
            {{ t('emailVerification.description') }}
          </p>

          <div v-if="loading" class="email-verification-loading" role="status" aria-live="polite">
            <i class="pi pi-spin pi-spinner" aria-hidden="true"></i>
            {{ t('emailVerification.checking') }}
          </div>

          <template v-else>
            <div
              v-if="errorKey"
              class="email-verification-feedback is-error"
              role="alert"
              aria-live="assertive"
              aria-atomic="true"
            >
              <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
              <span>{{ t(errorKey, errorValues) }}</span>
            </div>
            <div
              v-if="noticeKey"
              class="email-verification-feedback is-success"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              <i class="pi pi-check-circle" aria-hidden="true"></i>
              <span>{{ t(noticeKey) }}</span>
            </div>

            <div v-if="canVerify" class="email-verification-code">
              <p class="email-verification-code-hint">
                <i class="pi pi-clock" aria-hidden="true"></i>
                {{ t('emailVerification.expiration') }}
              </p>
              <OtpInput
                ref="otp"
                :disabled="busy"
                :invalid="
                  [
                    'emailVerification.invalid',
                    'emailVerification.incorrect',
                    'emailVerification.expired',
                  ].includes(errorKey)
                "
                @update:model-value="enteredCode = $event"
                @complete="verifyCode"
              />
              <button
                class="email-verification-primary"
                type="button"
                :disabled="busy || enteredCode.length !== 6"
                @click="verifyCode(enteredCode)"
              >
                <span>{{
                  busy ? t('emailVerification.verifying') : t('emailVerification.verify')
                }}</span>
                <i v-if="busy" class="pi pi-spin pi-spinner" aria-hidden="true"></i>
                <i v-else class="pi pi-arrow-right" aria-hidden="true"></i>
              </button>
            </div>

            <div v-else class="email-verification-delivery" role="status" aria-live="polite">
              <i
                :class="deliveryPending ? 'pi pi-spin pi-spinner' : 'pi pi-info-circle'"
                aria-hidden="true"
              ></i>
              <span>
                {{
                  deliveryPending
                    ? t('emailVerification.sending')
                    : status.delivery_status === 'sent'
                      ? t('emailVerification.otherSession')
                      : status.delivery_status === 'failed'
                        ? t('emailVerification.sendFailed')
                        : t('emailVerification.noCode')
                }}
              </span>
            </div>

            <div class="email-verification-actions">
              <button
                class="email-verification-resend"
                type="button"
                :disabled="busy || !resendReady"
                @click="sendCode"
              >
                <i class="pi pi-refresh" aria-hidden="true"></i>
                {{ resendLabel }}
              </button>
              <span class="email-verification-divider" aria-hidden="true"></span>
              <button
                class="email-verification-link"
                type="button"
                :disabled="busy"
                @click="toggleEmailChange"
              >
                <i class="pi pi-pencil" aria-hidden="true"></i>
                {{ t('emailVerification.changeEmail') }}
              </button>
            </div>

            <form
              v-if="changingEmail"
              class="email-verification-change-form"
              :aria-busy="busy"
              @submit.prevent="submitEmailChange"
            >
              <label for="verification-new-email">{{ t('emailVerification.newEmail') }}</label>
              <input
                id="verification-new-email"
                v-model="emailForm.email"
                type="email"
                autocomplete="email"
                required
                maxlength="254"
              />
              <label for="verification-current-password">{{
                t('emailVerification.currentPassword')
              }}</label>
              <input
                id="verification-current-password"
                v-model="emailForm.password"
                type="password"
                autocomplete="current-password"
                required
                maxlength="1024"
              />
              <button class="email-verification-primary" type="submit" :disabled="busy">
                {{ busy ? t('emailVerification.sending') : t('emailVerification.saveEmail') }}
              </button>
            </form>

            <aside class="email-verification-access">
              <i class="pi pi-info-circle" aria-hidden="true"></i>
              <div>
                <strong>{{ t('emailVerification.accessTitle') }}</strong>
                <p>{{ t('emailVerification.accessDescription') }}</p>
                <button class="email-verification-later" type="button" @click="continueLater">
                  {{ t('emailVerification.later') }}
                </button>
              </div>
            </aside>
          </template>
        </template>
      </section>
      <footer class="email-verification-footer">
        <i class="pi pi-headphones" aria-hidden="true"></i>
        <span>{{ t('emailVerification.help') }}</span>
        <RouterLink to="/complaints">{{ t('emailVerification.contact') }}</RouterLink>
      </footer>
    </main>
  </div>
</template>

<style scoped>
.email-verification-page {
  min-height: 100vh;
  min-height: 100svh;
  overflow: clip;
  background:
    radial-gradient(
      ellipse at 50% 13%,
      color-mix(in srgb, var(--public-soft) 46%, transparent),
      transparent 55%
    ),
    var(--public-bg);
  color: var(--public-text);
  font-family: var(--public-body-font);
}

.email-verification-header {
  width: min(calc(100% - 48px), 1320px);
  min-height: 76px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  margin-inline: auto;
  padding: 10px 22px;
  border: 1px solid color-mix(in srgb, var(--public-accent) 14%, var(--public-border));
  border-radius: 24px;
  background: color-mix(in srgb, var(--public-surface) 90%, transparent);
  box-shadow: 0 8px 22px rgb(68 29 101 / 8%);
}

.email-verification-brand {
  display: inline-flex;
  align-items: center;
  min-width: 0;
  color: inherit;
}

.email-verification-controls,
.email-verification-language,
.email-verification-logout {
  display: flex;
  align-items: center;
}

.email-verification-controls {
  gap: 12px;
}

.email-verification-language {
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--public-border);
  border-radius: 999px;
  background: var(--public-surface);
}

.email-verification-page button {
  min-width: 44px;
  min-height: 44px;
  border: 0;
  border-radius: 999px;
  font: inherit;
  font-weight: 650;
  cursor: pointer;
}

.email-verification-language button,
.email-verification-icon-button,
.email-verification-logout {
  color: var(--public-accent);
  background: transparent;
}

.email-verification-language button {
  padding-inline: 10px;
  font-size: 12px;
}

.email-verification-language button[aria-pressed='true'] {
  color: #fff;
  background: var(--public-accent);
}

.email-verification-icon-button {
  width: 44px;
  padding: 0;
  font-size: 18px;
}

.email-verification-logout {
  gap: 8px;
  padding-inline: 12px;
}

.email-verification-page button:hover:not(:disabled) {
  filter: brightness(1.08);
}

.email-verification-page button:focus-visible,
.email-verification-page a:focus-visible,
.email-verification-page input:focus-visible {
  outline: 3px solid color-mix(in srgb, var(--public-accent) 55%, transparent);
  outline-offset: 2px;
}

.email-verification-page button:disabled {
  opacity: 1;
  cursor: not-allowed;
}

.email-verification-main {
  width: min(calc(100% - 40px), 1020px);
  display: flex;
  flex-direction: column;
  align-items: center;
  margin: 38px auto 24px;
}

.email-verification-card {
  width: min(100%, 760px);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: clamp(28px, 5vw, 56px) clamp(22px, 6vw, 64px) 38px;
  border: 1px solid color-mix(in srgb, var(--public-accent) 20%, var(--public-border));
  border-radius: 32px;
  background: color-mix(in srgb, var(--public-surface) 91%, transparent);
  box-shadow: 0 15px 38px rgb(57 28 80 / 9%);
  text-align: center;
}

.email-verification-illustration {
  width: min(180px, 43vw);
  margin-bottom: 4px;
  filter: drop-shadow(0 12px 12px rgb(83 32 115 / 13%));
}

.email-verification-illustration svg {
  display: block;
  width: 100%;
  height: auto;
}

.email-verification-kicker {
  margin-top: 3px;
  color: var(--public-accent);
  font-size: 11px;
  font-weight: 750;
  letter-spacing: 0.13em;
  text-transform: uppercase;
}

.email-verification-card h1 {
  margin: 11px 0 0;
  color: var(--public-text);
  font-family: var(--public-display-font);
  font-size: clamp(32px, 5.5vw, 48px);
  font-weight: 600;
  letter-spacing: -0.04em;
  line-height: 1.08;
  text-wrap: balance;
}

.email-verification-description {
  max-width: 580px;
  margin: 14px 0 0;
  color: var(--public-muted);
  font-size: clamp(15px, 2vw, 18px);
  line-height: 1.6;
  overflow-wrap: anywhere;
}

.email-verification-description strong {
  color: var(--public-text);
  font-weight: 750;
}

.email-verification-loading,
.email-verification-delivery,
.email-verification-feedback,
.email-verification-code-hint {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

.email-verification-loading {
  min-height: 112px;
  color: var(--public-muted);
}

.email-verification-feedback {
  width: min(100%, 520px);
  justify-content: flex-start;
  margin-top: 18px;
  padding: 13px 16px;
  border: 1px solid var(--public-border);
  border-radius: 14px;
  text-align: left;
  line-height: 1.5;
}

.email-verification-feedback.is-error {
  border-color: color-mix(in srgb, var(--public-error) 35%, var(--public-border));
  background: var(--public-error-surface);
  color: var(--public-error);
}

.email-verification-feedback.is-success {
  border-color: color-mix(in srgb, var(--public-success) 35%, var(--public-border));
  background: var(--public-success-surface);
  color: var(--public-success);
}

.email-verification-code {
  width: min(100%, 560px);
  display: grid;
  gap: 22px;
  margin-top: 26px;
}

.email-verification-code-hint {
  margin: 0;
  color: var(--public-muted);
  font-size: 13px;
}

.email-verification-primary {
  width: min(100%, 520px);
  min-height: 58px !important;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 11px;
  margin-inline: auto;
  padding: 13px 22px;
  background: var(--public-accent);
  box-shadow: 0 7px 17px color-mix(in srgb, var(--public-accent) 22%, transparent);
  color: #fff;
  font-size: 16px !important;
}

.email-verification-delivery {
  width: min(100%, 520px);
  min-height: 70px;
  justify-content: flex-start;
  margin-top: 23px;
  padding: 14px 18px;
  border: 1px solid var(--public-border);
  border-radius: 15px;
  background: var(--public-soft);
  color: var(--public-text);
  line-height: 1.5;
  text-align: left;
}

.email-verification-delivery > i {
  color: var(--public-accent);
  font-size: 20px;
}

.email-verification-actions {
  width: min(100%, 520px);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: clamp(12px, 3vw, 28px);
  margin-top: 16px;
}

.email-verification-resend,
.email-verification-link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding-inline: 8px;
  background: transparent;
  color: var(--public-accent);
  font-size: 14px;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.email-verification-resend:disabled {
  color: var(--public-muted);
}

.email-verification-divider {
  width: 1px;
  height: 26px;
  background: var(--public-border);
}

.email-verification-change-form {
  width: min(100%, 520px);
  display: grid;
  gap: 9px;
  margin-top: 17px;
  padding: 18px;
  border: 1px solid var(--public-border);
  border-radius: 16px;
  background: var(--public-soft);
  text-align: left;
}

.email-verification-change-form label {
  color: var(--public-text);
  font-size: 13px;
  font-weight: 650;
}

.email-verification-change-form input {
  width: 100%;
  min-height: 48px;
  margin-bottom: 6px;
  padding: 10px 12px;
  border: 1px solid var(--public-control-border);
  border-radius: 10px;
  background: var(--public-surface);
  color: var(--public-text);
  font: inherit;
}

.email-verification-access {
  width: min(100%, 590px);
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: start;
  gap: 15px;
  margin-top: 30px;
  padding: 17px 20px;
  border: 1px solid color-mix(in srgb, var(--public-accent) 24%, var(--public-border));
  border-radius: 16px;
  background: color-mix(in srgb, var(--public-accent) 8%, var(--public-surface));
  text-align: left;
}

.email-verification-access > i {
  margin-top: 2px;
  color: var(--public-accent);
  font-size: 21px;
}

.email-verification-access strong {
  color: var(--public-text);
  font-size: 15px;
}

.email-verification-access p {
  margin: 4px 0 9px;
  color: var(--public-muted);
  font-size: 14px;
  line-height: 1.5;
}

.email-verification-later {
  min-height: 44px;
  padding: 0 17px;
  border: 1px solid var(--public-accent) !important;
  background: transparent;
  color: var(--public-accent);
  font-size: 13px;
}

.email-verification-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 20px 12px 5px;
  color: var(--public-muted);
  font-size: 14px;
}

.email-verification-footer > i {
  color: var(--public-accent);
  font-size: 18px;
}

.email-verification-footer a {
  color: var(--public-accent);
  font-weight: 700;
  text-underline-offset: 3px;
}

[data-theme='dark'] .email-verification-page {
  background:
    radial-gradient(
      ellipse at 50% 13%,
      color-mix(in srgb, var(--public-accent) 18%, transparent),
      transparent 55%
    ),
    var(--public-bg);
}

[data-theme='dark'] .email-verification-header,
[data-theme='dark'] .email-verification-card {
  box-shadow: 0 15px 38px rgb(0 0 0 / 24%);
}

@media (max-width: 620px) {
  .email-verification-header {
    width: calc(100% - 20px);
    min-height: 64px;
    gap: 8px;
    padding: 7px 11px;
    border-radius: 18px;
  }

  .email-verification-controls {
    gap: 3px;
  }

  .email-verification-logout {
    gap: 5px;
    padding-inline: 7px;
    font-size: 12px;
  }

  .email-verification-main {
    width: calc(100% - 22px);
    margin-top: 18px;
  }

  .email-verification-card {
    padding: 22px 17px 22px;
    border-radius: 25px;
  }

  .email-verification-illustration {
    width: 128px;
  }

  .email-verification-card h1 {
    font-size: clamp(30px, 9vw, 38px);
  }

  .email-verification-description {
    margin-top: 10px;
    font-size: 15px;
  }

  .email-verification-code {
    gap: 17px;
    margin-top: 21px;
  }

  .email-verification-primary {
    min-height: 54px !important;
    font-size: 15px !important;
  }

  .email-verification-actions {
    flex-wrap: wrap;
    gap: 5px 12px;
  }

  .email-verification-resend,
  .email-verification-link {
    font-size: 12px;
  }

  .email-verification-divider {
    height: 22px;
  }

  .email-verification-access {
    gap: 10px;
    margin-top: 21px;
    padding: 14px;
  }

  .email-verification-access p {
    font-size: 13px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .email-verification-page *,
  .email-verification-page *::before,
  .email-verification-page *::after {
    scroll-behavior: auto !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
