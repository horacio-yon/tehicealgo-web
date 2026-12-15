<script setup>
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import Button from 'primevue/button'
import Dialog from 'primevue/dialog'
import Drawer from 'primevue/drawer'
import Message from 'primevue/message'
import SelectButton from 'primevue/selectbutton'
import Skeleton from 'primevue/skeleton'
import Tag from 'primevue/tag'
import Toast from 'primevue/toast'
import { useToast } from 'primevue/usetoast'
import EditorProperties from '@/features/editor/components/EditorProperties.vue'
import PublicationDialog from '@/features/editor/components/PublicationDialog.vue'
import { audioDraftStatus } from '@/features/editor/audioDrafts.js'
import { useLocale } from '@/core/i18n.js'
import BrandLogo from '@/shared/components/BrandLogo.vue'
import { useTheme } from '@/core/theme.js'
import { useAuthStore } from '@/shared/stores/auth.js'
import {
  guestService,
  getGuestClaimToken,
  secondsUntil,
  takeGuestRecoveryNotice,
} from '@/shared/services/guest.js'
import { consumeCheckoutConfirmation, pricingPath } from '@/shared/services/checkout.js'
import { isolatedPreviewUrl } from '@/shared/services/workspace.js'

const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore(),
  toast = useToast()
const { t, locale, setLocale } = useLocale(),
  { theme, toggleTheme } = useTheme()
const project = ref(null),
  loading = ref(true),
  busy = ref(false),
  error = ref(''),
  previewError = ref('')
const previewUrl = ref(''),
  frameLoading = ref(false),
  iframe = ref(),
  device = ref('desktop')
const propertiesOpen = ref(false),
  publicationOpen = ref(false),
  claimOpen = ref(false)
const recoveryToken = ref(''),
  recoveryBusy = ref(false),
  recoveryError = ref('')
const claimError = ref(''),
  tokenNoticeOpen = ref(false),
  copied = ref(false),
  countdownNow = ref(Date.now())
const paymentConfirmation = ref(null)
const form = reactive({ name: '', overrides: {} })
const audioState = reactive({})
const baseline = ref('')
const serverOffsetMs = ref(0)
const audioDrafts = computed(() =>
  audioDraftStatus(project.value?.editable_schema, form.overrides, audioState),
)
const invalidAudioDraft = computed(() => audioDrafts.value.invalid)
const dirty = computed(
  () => !!project.value && (JSON.stringify(form) !== baseline.value || audioDrafts.value.dirty),
)
const expirySeconds = computed(() =>
  secondsUntil(project.value?.publication?.expires_at, countdownNow.value, serverOffsetMs.value),
)
const temporaryExpired = computed(
  () =>
    !!project.value?.publication?.active &&
    project.value.publication.lifetime_mode === 'hours' &&
    expirySeconds.value === 0,
)
const countdownLabel = computed(() => {
  if (expirySeconds.value === null) return ''
  const days = Math.floor(expirySeconds.value / 86400)
  const hours = Math.floor((expirySeconds.value % 86400) / 3600)
  const minutes = Math.floor((expirySeconds.value % 3600) / 60)
  const seconds = expirySeconds.value % 60
  return days
    ? `${days}${t('guest.daysShort')} ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
    : `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
})
const viewportStyle = computed(() => ({
  width: device.value === 'mobile' ? '390px' : device.value === 'tablet' ? '768px' : '100%',
  maxWidth: '100%',
}))
const token = ref(getGuestClaimToken())
let timer,
  loadSequence = 0,
  closed = false

function payload() {
  const editable = new Set(project.value?.editable_schema?.map((field) => field.key) || [])
  return {
    name: form.name,
    overrides: Object.fromEntries(
      Object.entries(form.overrides).filter(([key]) => editable.has(key)),
    ),
    expected_revision: project.value.last_revision,
  }
}

function hydrate(record) {
  project.value = {
    ...record,
    editable_schema: Array.isArray(record.editable_schema) ? record.editable_schema : [],
  }
  form.name = record.name
  form.overrides = { ...record.overrides }
  baseline.value = JSON.stringify(form)
}

function applyServerClock(serverNow) {
  const parsed = Date.parse(serverNow)
  if (Number.isFinite(parsed)) serverOffsetMs.value = parsed - Date.now()
}

function applyPreview(preview, origin) {
  if (!preview?.url || !origin) throw new Error('The preview is not available.')
  frameLoading.value = true
  previewUrl.value = isolatedPreviewUrl(preview.url, origin)
}

function comparePlans() {
  router.push(pricingPath(`/guest/projects/${route.params.id}`))
}

async function load() {
  Object.keys(audioState).forEach((key) => delete audioState[key])
  const sequence = ++loadSequence
  loading.value = true
  error.value = ''
  previewError.value = ''
  try {
    const response = await guestService.project(route.params.id)
    if (closed || sequence !== loadSequence) return
    hydrate(response.data)
    applyServerClock(response.server_now)
    try {
      applyPreview(response.preview, response.preview_origin)
    } catch (failure) {
      previewError.value = failure.message
    }
    token.value = getGuestClaimToken()
    if (takeGuestRecoveryNotice() && token.value) tokenNoticeOpen.value = true
    if (route.query.claim === '1' && auth.user) claimOpen.value = true
  } catch (failure) {
    if (sequence === loadSequence) {
      error.value = failure.message
    }
  } finally {
    if (sequence === loadSequence) loading.value = false
  }
}

async function save() {
  if (!dirty.value || !project.value || invalidAudioDraft.value) return
  busy.value = true
  error.value = ''
  previewError.value = ''
  try {
    await guestService.save(project.value.id, payload())
    await load()
    toast.add({ severity: 'success', summary: t('guest.saved'), life: 3500 })
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

async function uploadImage(key, file) {
  if (
    !file ||
    !project.value?.editable_schema.some((field) => field.key === key && field.type === 'image')
  )
    return
  busy.value = true
  error.value = ''
  try {
    const result = await guestService.uploadImage(project.value.id, file)
    project.value.image_assets = [...(project.value.image_assets || []), result.data.path]
    form.overrides[key] = result.data.path
    toast.add({ severity: 'success', summary: t('Project image uploaded'), life: 3500 })
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

function updateAudioState(key, state) {
  audioState[key] = state
}

async function afterPublished() {
  await load()
}

function openPublication() {
  if (busy.value || dirty.value || invalidAudioDraft.value || temporaryExpired.value) return
  publicationOpen.value = true
}

async function unpublish() {
  busy.value = true
  error.value = ''
  try {
    await guestService.unpublish(project.value.id)
    await load()
    toast.add({ severity: 'success', summary: t('guest.unpublished'), life: 3500 })
  } catch (failure) {
    error.value = failure.message
  } finally {
    busy.value = false
  }
}

async function recover() {
  recoveryBusy.value = true
  recoveryError.value = ''
  try {
    await guestService.recover(recoveryToken.value.trim())
    recoveryToken.value = ''
    token.value = getGuestClaimToken()
    await load()
  } catch (failure) {
    recoveryError.value = failure.message
  } finally {
    recoveryBusy.value = false
  }
}

function beginClaim() {
  claimError.value = ''
  if (!auth.user) {
    const redirect = `/guest/projects/${project.value.id}?claim=1`
    router.push({ path: '/login', query: { redirect } })
    return
  }
  if (!token.value) {
    claimOpen.value = true
    return
  }
  claimOpen.value = true
}

async function claimProject() {
  if (!project.value) return
  busy.value = true
  claimError.value = ''
  try {
    await guestService.claim(project.value.id, token.value)
    claimOpen.value = false
    await router.replace(`/editor/projects/${project.value.id}`)
  } catch (failure) {
    claimError.value = failure.message
  } finally {
    busy.value = false
  }
}

function publishBeforeClaim() {
  if (dirty.value || invalidAudioDraft.value || temporaryExpired.value) return
  claimOpen.value = false
  publicationOpen.value = true
}

async function copyClaimToken() {
  if (!token.value || !navigator.clipboard?.writeText) return
  await navigator.clipboard.writeText(token.value)
  copied.value = true
  window.setTimeout(() => {
    copied.value = false
  }, 2200)
}

watch(
  () => route.query.claim,
  (value) => {
    if (value === '1' && auth.user && project.value) claimOpen.value = true
  },
)
onMounted(() => {
  paymentConfirmation.value = consumeCheckoutConfirmation(route.path)
  load()
  timer = window.setInterval(() => {
    countdownNow.value = Date.now()
  }, 1000)
})
onUnmounted(() => {
  closed = true
  loadSequence++
  window.clearInterval(timer)
})
</script>

<template>
  <main class="guest-editor">
    <Toast />
    <header class="guest-editor-header">
      <a href="/catalog" class="guest-brand" :aria-label="t('brand.name')">
        <span class="guest-brand-mark">
          <BrandLogo size="small" />
          <small>{{ t('guest.editorLabel') }}</small>
        </span>
      </a>
      <div class="guest-header-actions">
        <SelectButton
          :model-value="locale"
          :options="['es', 'en']"
          :allow-empty="false"
          :aria-label="t('Language')"
          @update:model-value="setLocale"
          ><template #option="{ option }">{{ option.toUpperCase() }}</template></SelectButton
        >
        <Button
          :icon="theme === 'dark' ? 'pi pi-sun' : 'pi pi-moon'"
          text
          severity="secondary"
          :aria-label="t(theme === 'dark' ? 'Light mode' : 'Dark mode')"
          @click="toggleTheme"
        />
        <Button
          v-if="project"
          icon="pi pi-user-plus"
          :label="t('guest.claim')"
          :aria-label="t('guest.claim')"
          outlined
          size="small"
          @click="beginClaim"
        />
      </div>
    </header>

    <div v-if="project" class="guest-editor-plan-action">
      <Button
        :label="t('Compare plans')"
        icon="pi pi-sparkles"
        text
        severity="secondary"
        @click="comparePlans"
      />
    </div>
    <Message v-if="paymentConfirmation" severity="success" :closable="false" role="status">
      {{ t('Your payment is confirmed and your access period is active.') }}
    </Message>

    <section class="guest-editor-main">
      <div v-if="loading" class="guest-editor-loading" role="status">
        <Skeleton width="100%" height="70vh" />
      </div>
      <div v-else-if="!project" class="guest-state-card">
        <span class="guest-state-icon"><i class="pi pi-key"></i></span>
        <p class="eyebrow">{{ t('guest.recoveryEyebrow') }}</p>
        <h1>{{ t('guest.sessionMissingTitle') }}</h1>
        <p>{{ t('guest.sessionMissingBody') }}</p>
        <Message v-if="error" severity="warn" :closable="false">{{ t(error) }}</Message>
        <form class="guest-recovery-form" @submit.prevent="recover">
          <label for="guest-recovery-token">{{ t('guest.recoveryTokenLabel') }}</label>
          <input
            id="guest-recovery-token"
            v-model="recoveryToken"
            type="text"
            inputmode="text"
            autocomplete="off"
            maxlength="64"
            minlength="64"
            spellcheck="false"
            :placeholder="t('guest.recoveryTokenPlaceholder')"
            required
          />
          <p v-if="recoveryError" class="guest-inline-error" role="alert">{{ t(recoveryError) }}</p>
          <Button
            type="submit"
            icon="pi pi-refresh"
            :label="t('guest.recoverSession')"
            :loading="recoveryBusy"
            :disabled="recoveryToken.trim().length !== 64"
          />
        </form>
        <a href="/catalog" class="guest-text-link">{{ t('guest.backToCollection') }}</a>
      </div>

      <template v-else>
        <section class="guest-gift-summary">
          <div class="guest-summary-copy">
            <span class="eyebrow">{{ t('guest.madeForSomeone') }}</span>
            <h1>{{ project.name }}</h1>
            <p>{{ t('guest.editorIntro') }}</p>
          </div>
          <div
            v-if="project.publication?.active"
            class="guest-link-card"
            :class="{ expired: temporaryExpired }"
          >
            <span class="guest-link-state"
              ><i :class="temporaryExpired ? 'pi pi-clock' : 'pi pi-link'"></i
              >{{ t(temporaryExpired ? 'guest.expiredLabel' : 'guest.sharedLabel') }}</span
            >
            <strong v-if="temporaryExpired">{{ t('guest.giftExpired') }}</strong>
            <strong
              v-else-if="expirySeconds !== null"
              class="guest-countdown"
              role="timer"
              :aria-label="t('guest.timeRemaining') + ' ' + countdownLabel"
              >{{ countdownLabel }}</strong
            >
            <span v-else>{{ t('guest.linkActive') }}</span>
            <a
              v-if="!temporaryExpired"
              :href="project.publication.url"
              target="_blank"
              rel="noopener noreferrer"
              >{{ t('guest.openGift') }} <i class="pi pi-arrow-up-right"></i
            ></a>
          </div>
          <Tag v-else :value="t('guest.draftLabel')" severity="secondary" />
        </section>

        <Message
          v-if="temporaryExpired"
          severity="warn"
          :closable="false"
          class="guest-expired-message"
        >
          <strong>{{ t('guest.expiredTitle') }}</strong>
          <p>{{ t('guest.expiredBody') }}</p>
          <div class="guest-expired-actions">
            <Button
              :label="t('guest.keepInAccount')"
              icon="pi pi-user-plus"
              size="small"
              @click="beginClaim"
            />
            <Button
              :label="t('guest.createAnotherGift')"
              text
              size="small"
              @click="router.push('/catalog')"
            />
          </div>
        </Message>
        <Message
          v-else-if="project.publication?.active && expirySeconds !== null"
          severity="info"
          :closable="false"
          class="guest-countdown-message"
        >
          {{ t('guest.countdownHint') }} <strong>{{ countdownLabel }}</strong>
        </Message>
        <Message v-if="error" severity="error" :closable="false" class="guest-editor-error">{{
          t(error)
        }}</Message>

        <div class="guest-editor-shell">
          <aside class="guest-properties-pane">
            <EditorProperties
              :name="form.name"
              :overrides="form.overrides"
              :fields="project.editable_schema"
              :assets="project.image_assets"
              :audio-assets="project.audio_assets"
              :audio-state="audioState"
              :disabled="busy"
              prefix="guest-desktop-"
              :version="project.version_number"
              :revision="project.last_revision"
              @name="form.name = $event"
              @property="
                (key, value) => {
                  form.overrides[key] = value
                }
              "
              @audio-state="updateAudioState"
              @upload="uploadImage"
            />
          </aside>
          <section class="guest-canvas-pane">
            <div class="editor-preview-toolbar">
              <span><i class="pi pi-eye"></i>{{ t('Live preview') }}</span>
              <SelectButton
                v-model="device"
                :options="['desktop', 'tablet', 'mobile']"
                :allow-empty="false"
                :aria-label="t('Preview device')"
                ><template #option="{ option }"
                  ><i
                    :class="
                      'pi pi-' +
                      (option === 'desktop' ? 'desktop' : option === 'tablet' ? 'tablet' : 'mobile')
                    "
                    :aria-label="t(option)"
                  ></i></template
              ></SelectButton>
              <Button
                class="guest-mobile-properties"
                icon="pi pi-sliders-h"
                text
                :aria-label="t('Properties')"
                @click="propertiesOpen = true"
              />
            </div>
            <div class="guest-canvas-feedback">
              <Message v-if="previewError" severity="warn" :closable="false">{{
                t(previewError)
              }}</Message>
              <a
                v-if="project.publication?.active && !temporaryExpired"
                :href="project.publication.url"
                target="_blank"
                rel="noopener noreferrer"
                class="editor-publication-link"
                ><i class="pi pi-globe"></i>{{ t('guest.openPublishedGift') }}
                <i class="pi pi-arrow-up-right"></i
              ></a>
            </div>
            <div class="editor-preview-scroll guest-preview-scroll">
              <div class="editor-viewport" :style="viewportStyle">
                <Skeleton v-if="frameLoading" width="100%" height="100%" />
                <iframe
                  v-if="previewUrl"
                  ref="iframe"
                  :key="previewUrl"
                  :src="previewUrl"
                  sandbox="allow-scripts"
                  referrerpolicy="no-referrer"
                  :title="t('Isolated template preview')"
                  @load="frameLoading = false"
                ></iframe>
                <div v-else class="table-empty">
                  <i class="pi pi-eye-slash"></i>
                  <p>{{ t('Preview is not available.') }}</p>
                </div>
              </div>
            </div>
            <div class="guest-editor-footer">
              <span><i class="pi pi-shield"></i>{{ t('guest.privatePreview') }}</span>
              <span>{{ t(dirty ? 'Changes not saved' : 'All changes saved') }}</span>
              <div class="guest-editor-actions">
                <Button
                  v-if="project.publication?.active"
                  :label="t('guest.unpublish')"
                  text
                  severity="secondary"
                  :disabled="busy"
                  @click="unpublish"
                />
                <Button
                  :label="t('Save')"
                  icon="pi pi-check"
                  :loading="busy"
                  :disabled="!dirty || invalidAudioDraft"
                  @click="save"
                />
                <Button
                  :label="t(project.publication?.active ? 'guest.republish' : 'Publish')"
                  icon="pi pi-globe"
                  severity="contrast"
                  :disabled="busy || dirty || invalidAudioDraft || temporaryExpired"
                  @click="openPublication"
                />
              </div>
            </div>
          </section>
        </div>
      </template>
    </section>

    <Drawer
      v-model:visible="propertiesOpen"
      position="right"
      :header="t('Properties')"
      class="editor-mobile-properties"
    >
      <EditorProperties
        v-if="project"
        :name="form.name"
        :overrides="form.overrides"
        :fields="project.editable_schema"
        :assets="project.image_assets"
        :audio-assets="project.audio_assets"
        :audio-state="audioState"
        :disabled="busy"
        prefix="guest-mobile-"
        :version="project.version_number"
        :revision="project.last_revision"
        @name="form.name = $event"
        @property="
          (key, value) => {
            form.overrides[key] = value
          }
        "
        @audio-state="updateAudioState"
        @upload="uploadImage"
      />
    </Drawer>
    <PublicationDialog
      v-model="publicationOpen"
      :project="project"
      guest
      @published="afterPublished"
    />

    <Dialog
      v-model:visible="claimOpen"
      modal
      :header="t('guest.claimTitle')"
      :style="{ width: 'min(520px, 94vw)' }"
      :breakpoints="{ '600px': '95vw' }"
    >
      <div class="guest-claim-content">
        <p>{{ t('guest.claimBody') }}</p>
        <Message v-if="!token" severity="warn" :closable="false">{{
          t('guest.claimNeedsRecovery')
        }}</Message>
        <form
          v-if="!token"
          class="guest-recovery-form guest-claim-recovery"
          @submit.prevent="recover"
        >
          <label for="guest-claim-recovery-token">{{ t('guest.recoveryTokenLabel') }}</label>
          <input
            id="guest-claim-recovery-token"
            v-model="recoveryToken"
            type="text"
            autocomplete="off"
            maxlength="64"
            minlength="64"
            spellcheck="false"
            :placeholder="t('guest.recoveryTokenPlaceholder')"
            required
          />
          <p v-if="recoveryError" class="guest-inline-error" role="alert">{{ t(recoveryError) }}</p>
          <Button
            type="submit"
            icon="pi pi-refresh"
            :label="t('guest.recoverSession')"
            :loading="recoveryBusy"
            :disabled="recoveryToken.trim().length !== 64"
          />
        </form>
        <Message
          v-if="project?.status === 'draft' || !project?.publication"
          severity="info"
          :closable="false"
        >
          <strong>{{ t('guest.draftClaimTitle') }}</strong>
          <p>{{ t('guest.draftClaimBody') }}</p>
          <Button
            :label="t('guest.publishAsGuest')"
            icon="pi pi-globe"
            text
            @click="publishBeforeClaim"
          />
        </Message>
        <Message severity="warn" :closable="false">{{ t('guest.claimDoesNotExtendLink') }}</Message>
        <p v-if="claimError" class="guest-inline-error" role="alert">{{ t(claimError) }}</p>
      </div>
      <template #footer>
        <Button :label="t('Cancel')" severity="secondary" text @click="claimOpen = false" />
        <Button
          :label="t('guest.claimThisGift')"
          icon="pi pi-user-plus"
          :loading="busy"
          :disabled="!token"
          @click="claimProject"
        />
      </template>
    </Dialog>

    <Dialog
      v-model:visible="tokenNoticeOpen"
      modal
      :header="t('guest.saveRecoveryTitle')"
      :style="{ width: 'min(520px, 94vw)' }"
      :closable="false"
      :close-on-escape="false"
    >
      <p>{{ t('guest.saveRecoveryBody') }}</p>
      <label class="guest-token-label" for="guest-claim-token">{{
        t('guest.recoveryTokenLabel')
      }}</label>
      <code id="guest-claim-token" class="guest-token-value">{{ token }}</code>
      <template #footer>
        <Button
          :label="copied ? t('guest.copied') : t('guest.copyToken')"
          icon="pi pi-copy"
          outlined
          @click="copyClaimToken"
        />
        <Button
          :label="t('guest.savedToken')"
          icon="pi pi-check"
          @click="tokenNoticeOpen = false"
        />
      </template>
    </Dialog>
  </main>
</template>
