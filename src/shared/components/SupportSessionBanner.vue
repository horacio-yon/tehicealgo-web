<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import Button from 'primevue/button'
import { useToast } from 'primevue/usetoast'
import { useAuthStore } from '@/shared/stores/auth.js'
import { useLocale } from '@/core/i18n.js'

const auth = useAuthStore(),
  router = useRouter(),
  toast = useToast()
const { t, locale } = useLocale()
const busy = ref(false)
const supportSession = computed(() =>
  auth.user?.support_session?.active ? auth.user.support_session : null,
)
const supportSessionExpiresAt = computed(() => {
  const value = supportSession.value?.expires_at
  if (!value) return ''
  try {
    return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      timeZoneName: 'short',
    }).format(new Date(value))
  } catch {
    return value
  }
})
async function logout() {
  if (busy.value) return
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
</script>
<template>
  <section v-if="supportSession" class="support-session-banner" role="status" aria-live="polite">
    <i class="pi pi-shield" aria-hidden="true"></i>
    <div>
      <strong>{{ t('supportSession.bannerTitle') }}</strong>
      <p>
        {{
          supportSessionExpiresAt
            ? t('supportSession.bannerDescriptionWithExpiry', {
                expiresAt: supportSessionExpiresAt,
              })
            : t('supportSession.bannerDescription')
        }}
      </p>
    </div>
    <Button
      :label="t('supportSession.close')"
      icon="pi pi-sign-out"
      severity="warn"
      outlined
      :loading="busy"
      @click="logout"
    />
  </section>
</template>
<style scoped>
.support-session-banner {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 13px;
  margin-bottom: 20px;
  padding: 15px 17px;
  border: 1px solid color-mix(in srgb, var(--p-orange-500, #f97316) 45%, var(--app-surface-border));
  border-radius: 14px;
  background: color-mix(in srgb, var(--p-orange-500, #f97316) 12%, var(--app-surface-card));
  color: var(--p-text-color);
}

.support-session-banner > i {
  color: var(--p-orange-500, #f97316);
  font-size: 21px;
}

.support-session-banner strong {
  font-size: 14px;
}

.support-session-banner p {
  margin: 4px 0 0;
  color: var(--app-text-muted);
  font-size: 13px;
  line-height: 1.45;
}

.support-session-banner :deep(button) {
  min-height: 44px;
}

@media (max-width: 680px) {
  .support-session-banner {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: start;
  }
  .support-session-banner :deep(button) {
    grid-column: 1 / -1;
    width: 100%;
    justify-content: center;
  }
}
</style>
