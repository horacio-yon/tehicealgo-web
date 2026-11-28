<script setup>
import Tag from 'primevue/tag'
import Skeleton from 'primevue/skeleton'
import Message from 'primevue/message'
import PageContainer from '@/features/editor/components/PageContainer.vue'
import SettingsRow from '@/features/editor/components/SettingsRow.vue'
import { useWorkspaceStore } from '@/shared/stores/workspace.js'
import { useLocale } from '@/core/i18n.js'

const workspace = useWorkspaceStore()
const { t, locale } = useLocale()
const date = (value) =>
  new Intl.DateTimeFormat(locale.value === 'es' ? 'es-PE' : 'en-US', { dateStyle: 'long' }).format(
    new Date(value),
  )
</script>

<template>
  <PageContainer variant="narrow">
    <section class="admin-page user-subscription-page">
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

        <SettingsRow title="Account role">
          <Tag
            v-for="role in workspace.overview.profile.roles"
            :key="role"
            :value="t(role)"
            severity="secondary"
          />
        </SettingsRow>

        <Message class="subscription-message" severity="info" :closable="false">
          {{
            t('Plan checkout and renewals are not configured. Your existing access is shown above.')
          }}
        </Message>
      </div>
    </section>
  </PageContainer>
</template>
