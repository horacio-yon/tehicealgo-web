<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onMounted,
  onUnmounted,
  reactive,
  ref,
  watch,
} from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useEmailVerificationStore } from '@/shared/stores/emailVerification.js'
import { useLocale } from '@/core/i18n.js'
import { applyPublicSeo } from '@/core/publicSeo.js'
import { authService, safeLocalAuthRedirect } from '@/shared/services/auth.js'
import CatalogView from '@/features/landing/views/CatalogView.vue'
import LandingView from '@/features/landing/views/LandingView.vue'
import TermsView from '@/features/landing/views/TermsView.vue'
import PrivacyView from '@/features/landing/views/PrivacyView.vue'
import RefundsView from '@/features/landing/views/RefundsView.vue'
import ComplaintsView from '@/features/landing/views/ComplaintsView.vue'
import PublicLayout from './layouts/PublicLayout.vue'
import { useTheme } from '@/core/theme.js'
import { useSeason } from '@/core/season.js'
import AuthScene from '@/features/auth/components/AuthScene.vue'
import BrandLogo from '@/shared/components/BrandLogo.vue'
const ChristmasOrnaments = defineAsyncComponent(
  () => import('@/features/landing/components/seasonal/christmas/ChristmasOrnaments.vue'),
)
const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const { isChristmas } = useSeason()
const router = useRouter(),
  route = useRoute(),
  auth = useAuthStore()
const emailVerification = useEmailVerificationStore()
const { user } = storeToRefs(auth)
const screen = computed(() => route.meta.screen || 'home')
const authArrival = ref(false)
const visiblePasswords = reactive({ password: false, password_confirmation: false })
const loading = ref(false),
  busy = ref(false),
  error = ref(auth.bootstrapError),
  notice = ref(''),
  errors = ref({})
const isLocalDevelopmentHost = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(
  globalThis.location?.hostname,
)
const requestedReturnPath = computed(() => safeLocalAuthRedirect(route.query.redirect))
const googleLoginUrl = computed(() => authService.googleRedirectUrl(requestedReturnPath.value))
const googleErrorKeys = {
  cancelled: 'auth.google.cancelled',
  conflict: 'auth.google.conflict',
  existing_account: 'auth.google.existing_account',
  failed: 'auth.google.failed',
  local_unverified: 'auth.google.local_unverified',
  signup_session_proof_required: 'auth.google.signupSessionProofRequired',
  unavailable: 'auth.google.unavailable',
  unverified: 'auth.google.unverified',
}
const googleErrorKey = computed(() =>
  typeof route.query.google_error === 'string' ? googleErrorKeys[route.query.google_error] : null,
)
const demoCredentials =
  import.meta.env.DEV && import.meta.env.VITE_DEMO_LOGIN === 'true' && isLocalDevelopmentHost
    ? { email: 'demo@manage-template.test', password: '123456' }
    : null
const form = reactive({
  name: '',
  email: route.query.email || demoCredentials?.email || '',
  password: demoCredentials?.password || '',
  password_confirmation: '',
})
watch(
  [() => route.fullPath, locale],
  () => applyPublicSeo(route, locale.value, import.meta.env.VITE_PUBLIC_SITE_URL),
  { immediate: true },
)
const titleKeys = {
  login: 'auth.title.login',
  register: 'auth.title.register',
  'forgot-password': 'auth.title.forgot',
  'reset-password': 'auth.title.reset',
}
const descriptionKeys = {
  login: 'auth.description.login',
  register: 'auth.description.register',
  'forgot-password': 'auth.description.forgot',
  'reset-password': 'auth.description.reset',
}
const actionKeys = {
  login: 'auth.action.login',
  register: 'auth.action.register',
  'forgot-password': 'auth.action.forgot',
  'reset-password': 'auth.action.reset',
}
const title = computed(() => t(titleKeys[screen.value] || 'auth.title.login'))
const description = computed(() => t(descriptionKeys[screen.value] || 'auth.description.login'))
const primaryAction = computed(() =>
  t(busy.value ? 'auth.action.wait' : actionKeys[screen.value] || 'auth.action.login'),
)
function setRoute(path) {
  return router.push(path.startsWith('/') ? path : '/' + path)
}
function onDocumentClick(event) {
  if (
    event.button !== 0 ||
    event.ctrlKey ||
    event.metaKey ||
    event.shiftKey ||
    event.altKey ||
    event.defaultPrevented
  )
    return
  const link = event.target.closest?.('a[href]')
  if (!link || link.target || link.hasAttribute('download')) return
  const url = new URL(link.href, location.origin)
  if (url.origin !== location.origin || (url.hash && url.pathname === location.pathname)) return
  if (!router.resolve(url.pathname).matched.length) return
  event.preventDefault()
  router.push(url.pathname + url.search + url.hash)
}
watch(
  () => route.path,
  () => {
    error.value = route.query.expired === '1' ? 'Unauthenticated.' : ''
    errors.value = {}
    notice.value = ''
    form.password = ''
    form.password_confirmation = ''
    visiblePasswords.password = false
    visiblePasswords.password_confirmation = false
  },
)
async function submit() {
  busy.value = true
  error.value = ''
  notice.value = ''
  errors.value = {}
  try {
    if (screen.value === 'forgot-password')
      notice.value = (await authService.forgotPassword({ email: form.email })).message
    else if (screen.value === 'reset-password') {
      const result = await authService.resetPassword({
        email: form.email,
        token: route.query.token,
        password: form.password,
        password_confirmation: form.password_confirmation,
      })
      await setRoute('login')
      notice.value = result.message
    } else {
      const payload =
        screen.value === 'register' ? { ...form } : { email: form.email, password: form.password }
      const result = await authService[screen.value](payload)
      auth.user = result.data
      if (screen.value === 'register') {
        emailVerification.initializeFromRegistration(result.verification_delivery)
      }
      const requestedRedirect = requestedReturnPath.value
      const redirect = auth.user.email_verified
        ? requestedRedirect || (auth.canManageTemplates ? '/admin' : '/dashboard')
        : requestedRedirect
          ? { path: '/verify-email', query: { returnTo: requestedRedirect } }
          : '/verify-email'
      authArrival.value = true
      try {
        await router.replace(redirect)
        await nextTick()
      } finally {
        authArrival.value = false
      }
    }
  } catch (failure) {
    error.value = failure.message
    errors.value = failure.errors || {}
  } finally {
    busy.value = false
    form.password = ''
    form.password_confirmation = ''
    visiblePasswords.password = false
    visiblePasswords.password_confirmation = false
  }
}
async function logout() {
  busy.value = true
  try {
    await auth.logout()
    await router.replace('/login')
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}
function onEmailVerificationRequired(event) {
  const action = event.detail
  if (!action?.path || route.path === '/verify-email') return
  const isPurchase =
    /\/(?:templates\/\d+\/)?checkout\/attempts(?:\/|$)/.test(action.path) ||
    action.path.includes('/hosted-checkout/')
  auth.setPendingSensitiveAction({
    ...action,
    kind: isPurchase ? 'purchase' : action.transport === 'download' ? 'download' : 'mutation',
    returnTo: route.fullPath,
  })
  router.push('/verify-email')
}
onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  window.addEventListener(
    'manage-template:email-verification-required',
    onEmailVerificationRequired,
  )
})
onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
  window.removeEventListener(
    'manage-template:email-verification-required',
    onEmailVerificationRequired,
  )
})
</script>

<template>
  <PublicLayout
    v-if="
      ['home', 'catalog', 'pricing', 'terms', 'privacy', 'refunds', 'complaints'].includes(screen)
    "
    v-slot="{ plansAvailable, loadPlanAvailability, christmasActive }"
  >
    <LandingView
      v-if="screen === 'home'"
      :plans-available="plansAvailable"
      :christmas-active="christmasActive"
    />
    <CatalogView v-else-if="screen === 'catalog'" :christmas-active="christmasActive" />
    <TermsView v-else-if="screen === 'terms'" />
    <PrivacyView v-else-if="screen === 'privacy'" />
    <RefundsView v-else-if="screen === 'refunds'" />
    <ComplaintsView v-else-if="screen === 'complaints'" />
    <RouterView v-else v-slot="{ Component }">
      <component
        :is="Component"
        :load-plan-availability="loadPlanAvailability"
        :christmas-active="christmasActive"
      />
    </RouterView>
  </PublicLayout>
  <RouterView v-else-if="['admin', 'workspace'].includes(screen)" v-slot="{ Component }">
    <Transition name="auth-arrival" :appear="authArrival" :css="authArrival">
      <component :is="Component" />
    </Transition>
  </RouterView>
  <RouterView v-else-if="['editor', 'guest-editor'].includes(screen)" />
  <RouterView v-else-if="screen === 'verify-email'" />
  <div v-else class="auth-layout">
    <header class="auth-header">
      <a class="auth-wordmark" href="/login" :aria-label="t('brand.name')">
        <BrandLogo />
      </a>
      <div class="auth-controls">
        <div class="auth-language" role="group" :aria-label="t('Language')">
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
          class="auth-theme-toggle"
          type="button"
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          @click="toggleTheme"
        >
          <i :class="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'" aria-hidden="true"></i>
        </button>
      </div>
    </header>
    <section class="auth-story" aria-labelledby="auth-story-title">
      <ChristmasOrnaments
        v-if="screen === 'login' && isChristmas"
        placement="login"
        :animated="false"
      />
      <div class="auth-story-content">
        <p class="auth-story-eyebrow">{{ t('auth.story.eyebrow') }}</p>
        <h1 id="auth-story-title">
          {{ t('auth.story.title') }}<br /><em>{{ t('auth.story.titleAccent') }}</em>
        </h1>
        <p class="auth-story-description">{{ t('auth.story.description') }}</p>
        <AuthScene />
      </div>
    </section>
    <main class="auth-main">
      <div v-if="loading" class="auth-loading" role="status" aria-live="polite">
        <i class="pi pi-spinner pi-spin" aria-hidden="true"></i>
        <span>{{ t('auth.loading') }}</span>
      </div>
      <section v-else-if="screen === 'dashboard' && user" class="auth-form auth-dashboard">
        <span class="auth-form-kicker">{{ t('YOUR WORKSPACE') }}</span>
        <h2>{{ t('Hello,') }} {{ user.name }}.</h2>
        <p>{{ t('You are signed in as') }} {{ user.email }}.</p>
        <div class="auth-session-active">
          <span class="auth-status-dot"></span> {{ t('Your session is active') }}
        </div>
        <p>
          {{
            t(
              'Explore the published collection while editor and purchase tools are being completed.',
            )
          }}
        </p>
        <p>
          <a href="/catalog">{{ t('Browse the catalog →') }}</a>
        </p>
        <p v-if="user.permissions?.manage_templates">
          <a href="/admin/templates">{{ t('Manage templates') }}</a>
        </p>
        <p v-if="error" role="alert" class="auth-feedback auth-feedback--error">{{ t(error) }}</p>
        <button
          class="auth-submit auth-submit--secondary"
          type="button"
          :disabled="busy"
          @click="logout"
        >
          {{ busy ? t('Signing out…') : t('Sign out') }}
        </button>
      </section>
      <section v-else :key="screen" class="auth-form" aria-labelledby="auth-form-title">
        <header class="auth-form-heading">
          <p class="auth-form-kicker">{{ t('auth.form.kicker') }}</p>
          <h2 id="auth-form-title">{{ title }}</h2>
          <p>{{ description }}</p>
        </header>
        <p
          v-if="error"
          class="auth-feedback auth-feedback--error"
          role="alert"
          aria-live="assertive"
        >
          <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
          <span>{{ t(error) }}</span>
        </p>
        <p
          v-if="notice"
          class="auth-feedback auth-feedback--success"
          role="status"
          aria-live="polite"
        >
          <i class="pi pi-check-circle" aria-hidden="true"></i>
          <span>{{ t(notice) }}</span>
        </p>
        <p
          v-if="googleErrorKey"
          class="auth-feedback auth-feedback--error"
          role="alert"
          aria-live="assertive"
        >
          <i class="pi pi-exclamation-circle" aria-hidden="true"></i>
          <span>{{ t(googleErrorKey) }}</span>
        </p>
        <p v-if="demoCredentials && screen === 'login'" class="auth-demo-note">
          <span>{{ t('auth.demo.label') }}</span>
          <code>{{ demoCredentials.email }}</code>
          <span aria-hidden="true">·</span>
          <span>{{ t('auth.demo.passwordLabel') }}</span>
          <code>{{ demoCredentials.password }}</code>
        </p>
        <div v-if="screen === 'login' || screen === 'register'" class="auth-google-login">
          <a
            class="auth-google-button"
            :href="googleLoginUrl"
            :aria-label="t('auth.google.button')"
            @click.stop
          >
            <svg viewBox="0 0 48 48" aria-hidden="true" focusable="false">
              <path
                fill="#4285F4"
                d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15Z"
              />
              <path
                fill="#34A853"
                d="M24 44c5.5 0 10.1-1.8 13.5-4.9l-6.6-5.1c-1.8 1.2-4 1.9-6.9 1.9-5.3 0-9.8-3.6-11.4-8.5H5.8v5.3A20 20 0 0 0 24 44Z"
              />
              <path
                fill="#FBBC05"
                d="M12.6 27.4a12 12 0 0 1 0-6.8v-5.3H5.8a20 20 0 0 0 0 17.4l6.8-5.3Z"
              />
              <path
                fill="#EA4335"
                d="M24 12.1c3 0 5.7 1 7.8 3.1l5.8-5.8C34.1 6.1 29.5 4 24 4A20 20 0 0 0 5.8 15.3l6.8 5.3c1.6-4.9 6.1-8.5 11.4-8.5Z"
              />
            </svg>
            <span>{{ t('auth.google.button') }}</span>
          </a>
          <div class="auth-google-divider" aria-hidden="true">
            <span>{{ t('auth.google.divider') }}</span>
          </div>
        </div>
        <form class="auth-fields" :aria-busy="busy" @submit.prevent="submit">
          <div v-if="screen === 'register'" class="auth-field">
            <label for="auth-name">{{ t('Full name') }}</label>
            <input
              id="auth-name"
              v-model="form.name"
              autocomplete="name"
              required
              maxlength="255"
              :aria-invalid="Boolean(errors.name?.length)"
              :aria-describedby="errors.name?.length ? 'auth-name-errors' : undefined"
            />
            <div
              v-if="errors.name?.length"
              id="auth-name-errors"
              class="auth-field-errors"
              aria-live="polite"
              aria-atomic="true"
            >
              <small v-for="message in errors.name" :key="message">{{ t(message) }}</small>
            </div>
          </div>
          <div class="auth-field">
            <label for="auth-email">{{ t('Email address') }}</label>
            <input
              id="auth-email"
              v-model="form.email"
              type="email"
              autocomplete="email"
              required
              maxlength="254"
              :aria-invalid="Boolean(errors.email?.length)"
              :aria-describedby="errors.email?.length ? 'auth-email-errors' : undefined"
            />
            <div
              v-if="errors.email?.length"
              id="auth-email-errors"
              class="auth-field-errors"
              aria-live="polite"
              aria-atomic="true"
            >
              <small v-for="message in errors.email" :key="message">{{ t(message) }}</small>
            </div>
          </div>
          <template v-if="screen !== 'forgot-password'">
            <div class="auth-field">
              <label for="auth-password">{{ t('Password') }}</label>
              <div class="auth-password-control">
                <input
                  id="auth-password"
                  v-model="form.password"
                  :type="visiblePasswords.password ? 'text' : 'password'"
                  :autocomplete="screen === 'login' ? 'current-password' : 'new-password'"
                  autocapitalize="none"
                  spellcheck="false"
                  required
                  :minlength="screen === 'login' ? 1 : 12"
                  maxlength="1024"
                  :aria-invalid="Boolean(errors.password?.length)"
                  :aria-describedby="
                    [
                      screen !== 'login' && 'auth-password-hint',
                      errors.password?.length && 'auth-password-errors',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  "
                />
                <button
                  class="auth-password-toggle"
                  type="button"
                  aria-controls="auth-password"
                  :aria-label="
                    t(visiblePasswords.password ? 'auth.password.hide' : 'auth.password.show')
                  "
                  @click="visiblePasswords.password = !visiblePasswords.password"
                >
                  <i
                    :class="visiblePasswords.password ? 'pi pi-eye-slash' : 'pi pi-eye'"
                    aria-hidden="true"
                  ></i>
                </button>
              </div>
              <small v-if="screen !== 'login'" id="auth-password-hint" class="auth-field-hint">
                {{ t('Use at least 12 characters with letters and numbers.') }}
              </small>
              <div
                v-if="errors.password?.length"
                id="auth-password-errors"
                class="auth-field-errors"
                aria-live="polite"
                aria-atomic="true"
              >
                <small v-for="message in errors.password" :key="message">{{ t(message) }}</small>
              </div>
            </div>
            <div v-if="screen !== 'login'" class="auth-field">
              <label for="auth-password-confirmation">{{ t('Confirm password') }}</label>
              <div class="auth-password-control">
                <input
                  id="auth-password-confirmation"
                  v-model="form.password_confirmation"
                  :type="visiblePasswords.password_confirmation ? 'text' : 'password'"
                  autocomplete="new-password"
                  autocapitalize="none"
                  spellcheck="false"
                  required
                  minlength="12"
                  maxlength="1024"
                  :aria-invalid="Boolean(errors.password_confirmation?.length)"
                  :aria-describedby="
                    errors.password_confirmation?.length
                      ? 'auth-password-confirmation-errors'
                      : undefined
                  "
                />
                <button
                  class="auth-password-toggle"
                  type="button"
                  aria-controls="auth-password-confirmation"
                  :aria-label="
                    t(
                      visiblePasswords.password_confirmation
                        ? 'auth.password.hide'
                        : 'auth.password.show',
                    )
                  "
                  @click="
                    visiblePasswords.password_confirmation = !visiblePasswords.password_confirmation
                  "
                >
                  <i
                    :class="
                      visiblePasswords.password_confirmation ? 'pi pi-eye-slash' : 'pi pi-eye'
                    "
                    aria-hidden="true"
                  ></i>
                </button>
              </div>
              <div
                v-if="errors.password_confirmation?.length"
                id="auth-password-confirmation-errors"
                class="auth-field-errors"
                aria-live="polite"
                aria-atomic="true"
              >
                <small v-for="message in errors.password_confirmation" :key="message">
                  {{ t(message) }}
                </small>
              </div>
            </div>
          </template>
          <a v-if="screen === 'login'" class="auth-forgot" href="/forgot-password">
            {{ t('Forgot password?') }}
            <i class="pi pi-arrow-up-right" aria-hidden="true"></i>
          </a>
          <button class="auth-submit" type="submit" :disabled="busy">
            <i v-if="busy" class="pi pi-spinner pi-spin" aria-hidden="true"></i>
            <span>{{ primaryAction }}</span>
            <i v-if="!busy" class="pi pi-arrow-right" aria-hidden="true"></i>
          </button>
        </form>
        <div class="auth-form-meta">
          <p v-if="screen === 'login'" class="auth-switch">
            {{ t('New here?') }}
            <a href="/register">{{ t('Create an account') }}</a>
          </p>
          <p v-else-if="screen === 'register'" class="auth-switch">
            {{ t('Already have an account?') }} <a href="/login">{{ t('Sign in') }}</a>
          </p>
          <p v-else class="auth-switch">
            {{ t('auth.returnToLogin') }} <a href="/login">{{ t('Sign in') }}</a>
          </p>
          <a class="auth-catalog-link" href="/catalog">{{ t('auth.catalogLink') }}</a>
        </div>
      </section>
      <footer class="auth-footer">
        <span>© {{ new Date().getFullYear() }} {{ t('brand.name') }}</span>
        <span
          ><small>{{ t('auth.footer.developedBy') }}</small> Codea con Horacio</span
        >
      </footer>
    </main>
  </div>
</template>
