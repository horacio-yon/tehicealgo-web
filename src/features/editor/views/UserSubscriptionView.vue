<script setup>
import { onMounted, ref } from 'vue'
import Tag from 'primevue/tag'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import PageContainer from '@/features/editor/components/PageContainer.vue'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { useLocale } from '@/core/i18n.js'
import { catalogService } from '@/shared/services/catalog.js'
import { isCardCheckoutAvailable } from '@/shared/services/checkout.js'
import { hostedOption } from '@/shared/services/hostedCheckout.js'
import { yapeOption } from '@/shared/services/yapeCheckout.js'

const workspace = useWorkspaceStore()
const { t, locale } = useLocale()
const checkoutStatus = ref('unknown')
const date = (value) => {
  const instant = new Date(value)
  if (Number.isNaN(instant.getTime())) return ''

  return new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    timeZone: 'America/Lima',
    timeZoneName: 'short',
  }).format(instant)
}

onMounted(async () => {
  try {
    const availability = await catalogService.planAvailability()
    if (availability?.available !== true) {
      checkoutStatus.value = 'disabled'
      return
    }

    const result = await catalogService.plans(locale.value)
    const plans = Array.isArray(result?.data) ? result.data : []
    const hasCheckout = plans.some((plan) =>
      (plan.prices || []).some((price) =>
        Boolean(isCardCheckoutAvailable(price) || hostedOption(price) || yapeOption(price)),
      ),
    )
    checkoutStatus.value = hasCheckout ? 'available' : 'disabled'
  } catch {
    checkoutStatus.value = 'unknown'
  }
})
</script>

<template>
  <PageContainer variant="narrow">
    <section class="admin-page user-subscription-page" :data-checkout-state="checkoutStatus">
      <div class="page-heading">
        <div>
          <span class="section-kicker">{{ t('Your workspace') }}</span>
          <h1>{{ t('Subscription') }}</h1>
          <p>
            {{ t('Your active plan is separate from your account role and individual purchases.') }}
          </p>
        </div>
      </div>

      <div v-if="!workspace.overview" class="admin-surface subscription-surface">
        <Skeleton width="100%" height="180px" />
      </div>
      <div v-else class="admin-surface subscription-surface">
        <span class="section-kicker">{{ t('Current plan') }}</span>
        <div class="subscription-plan">
          <span class="metric-icon" aria-hidden="true"><i class="pi pi-star"></i></span>
          <h2>{{ t('plan.' + workspace.overview.profile.plan) }}</h2>
          <Tag
            :value="
              t(workspace.overview.profile.plan === 'guest' ? 'No active subscription' : 'Active')
            "
            :severity="workspace.overview.profile.plan === 'guest' ? 'secondary' : 'success'"
          />
        </div>
        <p>{{ t('plan.description.' + workspace.overview.profile.plan) }}</p>
        <p v-if="workspace.overview.profile.plan_ends_at" class="muted">
          {{ t('Access until') }} {{ date(workspace.overview.profile.plan_ends_at) }}
        </p>

        <Message
          v-if="checkoutStatus === 'disabled'"
          class="subscription-message"
          severity="info"
          :closable="false"
        >
          {{
            t(
              'Plan purchases and renewals are currently unavailable. Your existing access is shown above.',
            )
          }}
        </Message>
      </div>
    </section>
  </PageContainer>
</template>
