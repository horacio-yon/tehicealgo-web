<script setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { useLocale } from '@/core/i18n.js'

const props = defineProps({
  usage: { type: Object, required: true },
  rights: { type: Object, default: () => ({}) },
  accessExpiresAt: { type: String, default: null },
  publication: { type: Object, default: null },
})

const { t, locale } = useLocale()
const currentTime = ref(Date.now())
let refreshTimer

const images = computed(() => {
  const used = Math.max(0, Number(props.usage?.images?.used) || 0)
  const limit = Math.max(0, Number(props.usage?.images?.limit) || 0)

  return {
    used,
    limit,
    remaining: Math.max(0, Number(props.usage?.images?.remaining ?? limit - used) || 0),
    progress: Math.min(used, limit),
  }
})

const storage = computed(() => {
  const usedBytes = Math.max(0, Number(props.usage?.project_storage?.used_bytes) || 0)
  const limitBytes = Math.max(0, Number(props.usage?.project_storage?.limit_bytes) || 0)
  const remainingBytes = Math.max(
    0,
    Number(props.usage?.project_storage?.remaining_bytes ?? limitBytes - usedBytes) || 0,
  )

  return {
    used: formatMiB(usedBytes),
    limit: formatMiB(limitBytes),
    remaining: formatMiB(remainingBytes),
    progress: Math.min(usedBytes, limitBytes),
    progressLimit: Math.max(limitBytes, 1),
  }
})

const imageUploadLimits = computed(() => ({
  processed: formatMiB(props.usage?.image_upload?.max_processed_bytes),
}))

const accessStatus = computed(() => {
  const hasAccess = props.rights?.customize || props.rights?.publish || props.rights?.download

  return hasAccess ? expiryStatus(props.accessExpiresAt) : { state: 'unavailable' }
})

const publicationStatus = computed(() => {
  if (props.publication?.active !== true) return { state: 'unpublished' }

  return expiryStatus(props.publication.effective_expires_at)
})

function formatMiB(bytes) {
  const value = Math.max(0, Number(bytes) || 0) / 1024 / 1024

  return value.toLocaleString(locale.value, { maximumFractionDigits: 1 })
}

function formatDate(timestamp) {
  const date = new Date(timestamp)

  return new Intl.DateTimeFormat(locale.value, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date)
}

function expiryStatus(timestamp) {
  if (typeof timestamp !== 'string' || timestamp === '') return { state: 'none' }

  const expiresAt = Date.parse(timestamp)
  if (!Number.isFinite(expiresAt)) return { state: 'none' }

  const date = formatDate(timestamp)
  const remaining = Math.ceil((expiresAt - currentTime.value) / 86_400_000)

  return remaining > 0 ? { state: 'active', days: remaining, date } : { state: 'expired', date }
}

function remainingLabel(status) {
  if (status.state === 'active') {
    return status.days === 1
      ? t('Expires in one day')
      : t('Expires in {days} days', { days: status.days })
  }
  if (status.state === 'expired') return t('Expired {date}', { date: status.date })
  if (status.state === 'unavailable') return t('No active access')
  if (status.state === 'unpublished') return t('Not published')

  return t('No scheduled expiry')
}

onMounted(() => {
  refreshTimer = window.setInterval(() => {
    currentTime.value = Date.now()
  }, 60_000)
})

onUnmounted(() => {
  window.clearInterval(refreshTimer)
})
</script>

<template>
  <section class="project-usage-summary" :aria-label="t('Project limits and access')">
    <h2>{{ t('Project limits and access') }}</h2>

    <div class="project-usage-summary__metrics">
      <article class="project-usage-summary__metric">
        <div class="project-usage-summary__metric-heading">
          <span>{{ t('Images') }}</span>
          <strong>{{ t('Images available: {count}', { count: images.remaining }) }}</strong>
        </div>
        <progress
          class="project-usage-summary__progress"
          :max="Math.max(images.limit, 1)"
          :value="images.progress"
          :aria-label="t('Image usage')"
        ></progress>
        <p>{{ t('Images used: {used} / {limit}', { used: images.used, limit: images.limit }) }}</p>
      </article>

      <article class="project-usage-summary__metric">
        <div class="project-usage-summary__metric-heading">
          <span>{{ t('Project storage') }}</span>
          <strong>{{ t('Storage available: {size} MiB', { size: storage.remaining }) }}</strong>
        </div>
        <progress
          class="project-usage-summary__progress"
          :max="storage.progressLimit"
          :value="storage.progress"
          :aria-label="t('Project storage usage')"
        ></progress>
        <p>
          {{
            t('Storage used: {used} / {limit} MiB', { used: storage.used, limit: storage.limit })
          }}
        </p>
      </article>
    </div>

    <p class="project-usage-summary__image-limit">
      {{
        t('Image file must be smaller than 5 MiB. Processed image limit: {processed} MiB.', {
          processed: imageUploadLimits.processed,
        })
      }}
    </p>

    <div class="project-usage-summary__expiries">
      <article class="project-usage-summary__expiry">
        <span>{{ t('Template access') }}</span>
        <strong>{{ remainingLabel(accessStatus) }}</strong>
        <small v-if="accessStatus.state === 'active'">{{
          t('Expires {date}', { date: accessStatus.date })
        }}</small>
      </article>

      <article class="project-usage-summary__expiry">
        <span>{{ t('Published link') }}</span>
        <strong>{{ remainingLabel(publicationStatus) }}</strong>
        <small v-if="publicationStatus.state === 'active'">{{
          t('Expires {date}', { date: publicationStatus.date })
        }}</small>
      </article>
    </div>
  </section>
</template>

<style scoped>
.project-usage-summary {
  display: grid;
  gap: 10px;
  min-width: 0;
  margin: 18px 18px 0;
  padding: 14px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 10px;
  background: var(--p-content-background);
  box-sizing: border-box;
}

.project-usage-summary h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 650;
  line-height: 1.35;
}

.project-usage-summary__metrics,
.project-usage-summary__expiries {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.project-usage-summary__metric,
.project-usage-summary__expiry {
  display: grid;
  align-content: start;
  gap: 6px;
  min-width: 0;
  padding: 10px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 8px;
  background: var(--app-info-background);
}

.project-usage-summary__metric-heading {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.project-usage-summary__metric-heading > span,
.project-usage-summary__expiry > span {
  color: var(--p-text-muted-color);
  font-size: 12px;
  font-weight: 550;
  line-height: 1.35;
}

.project-usage-summary__metric-heading strong,
.project-usage-summary__expiry strong {
  overflow-wrap: anywhere;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.35;
}

.project-usage-summary__progress {
  display: block;
  width: 100%;
  height: 7px;
  overflow: hidden;
  border: 0;
  border-radius: 999px;
  background: var(--app-surface-border);
  accent-color: var(--p-primary-color);
}

.project-usage-summary__progress::-webkit-progress-bar {
  border-radius: 999px;
  background: var(--app-surface-border);
}

.project-usage-summary__progress::-webkit-progress-value {
  border-radius: 999px;
  background: var(--p-primary-color);
}

.project-usage-summary__progress::-moz-progress-bar {
  border-radius: 999px;
  background: var(--p-primary-color);
}

.project-usage-summary__metric p,
.project-usage-summary__expiry small {
  margin: 0;
  color: var(--p-text-muted-color);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

.project-usage-summary__image-limit {
  margin: -2px 0 0;
  color: var(--p-text-muted-color);
  font-size: 12px;
  line-height: 1.4;
  overflow-wrap: anywhere;
}

@media (max-width: 360px) {
  .project-usage-summary__metrics,
  .project-usage-summary__expiries {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
