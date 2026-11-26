<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { storeToRefs } from 'pinia'
import { useAuthStore } from './stores/auth.js'
import { useLocale } from './i18n.js'
import { authService } from './services/auth.js'
import CatalogView from './components/CatalogView.vue'
import LandingView from './components/LandingView.vue'
import TermsView from './components/TermsView.vue'
import PublicLayout from './layouts/PublicLayout.vue'
import { useTheme } from './theme.js'
const { t, locale, setLocale } = useLocale()
const { theme, toggleTheme } = useTheme()
const router = useRouter(),
  route = useRoute(),
  auth = useAuthStore()
const { user } = storeToRefs(auth)
const screen = computed(() => route.meta.screen || 'home')
const loading = ref(false),
  busy = ref(false),
  error = ref(auth.bootstrapError),
  notice = ref(''),
  errors = ref({})
const showDemoLogin = import.meta.env.VITE_DEMO_LOGIN === 'true'
const form = reactive({
  name: '',
  email: route.query.email || (showDemoLogin ? 'demo@manage-template.test' : ''),
  password: showDemoLogin ? '123456' : '',
  password_confirmation: '',
})
const labels = {
  login: 'Welcome back',
  register: 'Create your workspace',
  'forgot-password': 'Reset your password',
  'reset-password': 'Choose a new password',
}
const title = computed(() => t(labels[screen.value] || 'Your workspace'))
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
      auth.user = (await authService[screen.value](payload)).data
      const redirect =
        typeof route.query.redirect === 'string' &&
        route.query.redirect.startsWith('/') &&
        !route.query.redirect.startsWith('//')
          ? route.query.redirect
          : auth.canManageTemplates
            ? '/admin'
            : '/dashboard'
      await router.replace(redirect)
    }
  } catch (failure) {
    error.value = failure.message
    errors.value = failure.errors || {}
  } finally {
    busy.value = false
    form.password = ''
    form.password_confirmation = ''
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
onMounted(() => document.addEventListener('click', onDocumentClick))
onUnmounted(() => document.removeEventListener('click', onDocumentClick))
</script>

<template>
  <PublicLayout
    v-if="['home', 'catalog', 'pricing', 'terms'].includes(screen)"
    v-slot="{ plansAvailable, loadPlanAvailability }"
  >
    <LandingView v-if="screen === 'home'" :plans-available="plansAvailable" />
    <CatalogView v-else-if="screen === 'catalog'" />
    <TermsView v-else-if="screen === 'terms'" />
    <RouterView v-else v-slot="{ Component }">
      <component :is="Component" :load-plan-availability="loadPlanAvailability" />
    </RouterView>
  </PublicLayout>
  <RouterView v-else-if="['admin', 'workspace', 'editor', 'guest-editor'].includes(screen)" />
  <div v-else class="workspace auth-layout">
    <div class="preferences" role="group" :aria-label="t('Language')">
      <button
        v-for="language in ['es', 'en']"
        :key="language"
        :aria-pressed="locale === language"
        @click="setLocale(language)"
      >
        {{ language.toUpperCase() }}
      </button>
      <button @click="toggleTheme" :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')">
        {{ theme === 'dark' ? '☀' : '☾' }}
      </button>
    </div>
    <aside class="brand-panel">
      <a class="wordmark" href="/login"
        ><span class="brand-icon">{{ t('brand.name') }}</span></a
      >
      <div class="brand-story">
        <span class="eyebrow">{{ t('YOUR NEXT IDEA STARTS HERE') }}</span>
        <h1>{{ t('A home for') }}<br />{{ t('your web ideas.') }}</h1>
        <p>{{ t('One workspace to discover, personalize and manage your next website.') }}</p>
        <div class="design-stack" aria-hidden="true">
          <div class="mini-window">
            <div class="window-dots">● ● ●</div>
            <div class="mini-content">
              <span>{{ t('MAKE IT YOURS') }}</span><strong
                >{{ t('Ideas into') }}<br />{{ t('beautiful pages.') }}</strong
              ><i></i>
              <div class="mini-blocks"><b></b><b></b><b></b></div>
            </div>
          </div>
          <div class="floating-label">✦ A space to create</div>
        </div>
      </div>
      <p class="brand-footer">{{ t('Built around your creativity.') }}</p>
    </aside>
    <main>
      <div v-if="loading" class="auth-card" role="status">Loading your workspace…</div>
      <section v-else-if="screen === 'dashboard' && user" class="auth-card dashboard">
        <span class="eyebrow">{{ t('YOUR WORKSPACE') }}</span>
        <h2>{{ t('Hello,') }} {{ user.name }}.</h2>
        <p>{{ t('You are signed in as') }} {{ user.email }}.</p>
        <div class="status-card">
          <span class="status-dot"></span> {{ t('Your session is active') }}
        </div>
        <p>
          {{
            t(
              'Explore the published collection while editor and purchase tools are being completed.',
            )
          }}
        </p>
        <p><a href="/catalog">Browse the catalog →</a></p>
        <p v-if="user.permissions?.manage_templates">
          <a href="/admin/templates">{{ t('Manage templates') }}</a>
        </p>
        <p v-if="error" role="alert" class="message error">{{ t(error) }}</p>
        <button :disabled="busy" @click="logout">
          {{ busy ? 'Signing out…' : t('Sign out') }}
        </button>
      </section>
      <section v-else class="auth-card">
        <span class="eyebrow">{{ t('brand.name') }}</span>
        <h2>{{ title }}</h2>
        <p>
          {{
            screen === 'login'
              ? t('Sign in to continue creating.')
              : t('Your next project is a few steps away.')
          }}
        </p>
        <p v-if="error" role="alert" class="message error">{{ t(error) }}</p>
        <p v-if="notice" role="status" class="message success">{{ t(notice) }}</p>
        <p v-if="showDemoLogin && screen === 'login'" class="demo-note">
          {{ t('Local demo account:') }} <strong>demo@manage-template.test</strong> · password
          <strong>123456</strong>
        </p>
        <form @submit.prevent="submit">
          <label v-if="screen === 'register'"
            >{{ t('Full name')
            }}<input v-model="form.name" autocomplete="name" required maxlength="255" /><small
              v-for="message in errors.name"
              :key="message"
              >{{ t(message) }}</small
            ></label
          >
          <label
            >{{ t('Email address')
            }}<input
              v-model="form.email"
              type="email"
              autocomplete="email"
              required
              maxlength="254"
              placeholder="you@example.com"
            /><small v-for="message in errors.email" :key="message">{{ t(message) }}</small></label
          >
          <template v-if="screen !== 'forgot-password'">
            <label
              >{{ t('Password')
              }}<input
                v-model="form.password"
                type="password"
                :autocomplete="screen === 'login' ? 'current-password' : 'new-password'"
                required
                :minlength="screen === 'login' ? 1 : 12"
                maxlength="1024"
              /><small v-for="message in errors.password" :key="message">{{
                t(message)
              }}</small></label
            >
            <label v-if="screen !== 'login'"
              >{{ t('Confirm password')
              }}<input
                v-model="form.password_confirmation"
                type="password"
                autocomplete="new-password"
                required
                minlength="12"
                maxlength="1024"
            /></label>
            <p v-if="screen !== 'login'" class="password-hint">
              {{ t('Use at least 12 characters with letters and numbers.') }}
            </p>
          </template>
          <a v-if="screen === 'login'" class="forgot" href="/forgot-password">{{
            t('Forgot password?')
          }}</a>
          <button :disabled="busy">
            {{
              busy
                ? 'Please wait…'
                : screen === 'login'
                  ? 'Sign in →'
                  : screen === 'register'
                    ? 'Create account →'
                    : screen === 'forgot-password'
                      ? 'Send reset link →'
                      : 'Save new password →'
            }}
          </button>
        </form>
        <p class="switch">
          {{ screen === 'login' ? t('New here?') : t('Already have an account?') }}
          <a :href="screen === 'login' ? '/register' : '/login'">{{
            screen === 'login' ? t('Create an account') : t('Sign in')
          }}</a>
        </p>
        <p class="session-note">{{ t('Your workspace uses a cookie session.') }}</p>
        <p class="switch"><a href="/catalog">Explore the template collection →</a></p>
      </section>
      <footer>
        {{ t('brand.name') }} <span>{{ t('Workspace / 01') }}</span>
      </footer>
    </main>
  </div>
</template>
