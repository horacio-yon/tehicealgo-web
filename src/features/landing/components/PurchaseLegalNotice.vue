<script setup>
import { computed } from 'vue'
import { useLocale } from '@/core/i18n.js'

const props = defineProps({
  kind: {
    type: String,
    required: true,
    validator: (value) => ['template', 'plan'].includes(value),
  },
})

const { t } = useLocale()
const noticeKey = computed(() =>
  props.kind === 'template' ? 'legal.purchase.templateNotice' : 'legal.purchase.planNotice',
)
</script>

<template>
  <p class="purchase-legal-notice">
    <i class="pi pi-info-circle" aria-hidden="true"></i>
    <span>
      {{ t(noticeKey) }}
      <RouterLink to="/terms">{{ t('legal.purchase.termsLink') }}</RouterLink>
      <span aria-hidden="true"> · </span>
      <RouterLink to="/refunds">{{ t('legal.purchase.refundsLink') }}</RouterLink>
    </span>
  </p>
</template>

<style scoped>
.purchase-legal-notice {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  max-width: 62ch;
  margin: 12px 0;
  color: var(--public-muted);
  font-size: 12px;
  line-height: 1.6;
}

.purchase-legal-notice > .pi {
  flex: none;
  margin-top: 3px;
  color: var(--public-accent);
}

.purchase-legal-notice a {
  color: var(--public-accent);
  text-underline-offset: 3px;
}
</style>
