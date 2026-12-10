<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import Button from 'primevue/button'
import Message from 'primevue/message'
import { adminService } from '@/features/admin/services/admin.js'
import { useLocale } from '@/core/i18n.js'

defineProps({ compact: Boolean })

const { t } = useLocale()
const settings = ref(null)
const selectedProvider = ref('disabled')
const savedProvider = ref('disabled')
const loading = ref(true)
const saving = ref(false)
const error = ref('')
const success = ref(false)
let activeRequest = 0

const providers = computed(() => settings.value?.providers || {})
const canSave = computed(() => {
  if (
    loading.value ||
    saving.value ||
    !settings.value ||
    selectedProvider.value === savedProvider.value
  )
    return false
  if (selectedProvider.value === 'disabled') return true

  return Boolean(providers.value[selectedProvider.value]?.selectable)
})

async function load() {
  const request = ++activeRequest
  loading.value = true
  error.value = ''
  success.value = false
  try {
    const response = await adminService.paymentProviderSettings()
    if (request !== activeRequest) return
    settings.value = response.data
    selectedProvider.value = settings.value.active_pen_card_provider || 'disabled'
    savedProvider.value = selectedProvider.value
  } catch {
    if (request === activeRequest) error.value = 'adminPayments.loadError'
  } finally {
    if (request === activeRequest) loading.value = false
  }
}

async function save() {
  if (!canSave.value) return
  const request = ++activeRequest
  saving.value = true
  error.value = ''
  success.value = false
  try {
    const response = await adminService.updatePaymentProviderSettings({
      active_pen_card_provider: selectedProvider.value,
    })
    if (request !== activeRequest) return
    settings.value = response.data
    selectedProvider.value = settings.value.active_pen_card_provider || 'disabled'
    savedProvider.value = selectedProvider.value
    success.value = true
  } catch {
    if (request === activeRequest) error.value = 'adminPayments.saveError'
  } finally {
    if (request === activeRequest) saving.value = false
  }
}

onMounted(load)
onBeforeUnmount(() => {
  activeRequest++
})
</script>

<template>
  <section
    class="admin-surface admin-payment-provider-settings"
    :class="{ 'is-compact': compact }"
    :aria-busy="loading || saving"
  >
    <div class="surface-heading">
      <div>
        <h2>{{ t('adminPayments.title') }}</h2>
        <p>{{ t('adminPayments.description') }}</p>
      </div>
    </div>

    <Message v-if="error" severity="error" :closable="false" role="alert">
      {{ t(error) }}
      <Button text :label="t('notifications.tryAgain')" @click="load" />
    </Message>
    <Message v-if="success" severity="success" :closable="false" role="status">
      {{ t('adminPayments.saved') }}
    </Message>
    <Message severity="info" :closable="false">
      {{ t('adminPayments.sandboxOnly') }}
    </Message>
    <Message v-if="settings?.real_charges_enabled" severity="warn" :closable="false">
      {{ t('adminPayments.realChargesGuard') }}
    </Message>

    <p class="admin-payment-provider-notice">{{ t('adminPayments.exclusiveNotice') }}</p>
    <p class="admin-payment-provider-notice">{{ t('adminPayments.productFlagsNotice') }}</p>

    <fieldset class="admin-payment-provider-options" :disabled="loading || saving || !settings">
      <legend>{{ t('adminPayments.selectProvider') }}</legend>
      <label
        v-for="provider in ['mercadopago', 'culqi', 'disabled']"
        :key="provider"
        class="admin-payment-provider-option"
        :class="{ 'is-unavailable': provider !== 'disabled' && !providers[provider]?.selectable }"
      >
        <input
          v-model="selectedProvider"
          type="radio"
          name="active-pen-card-provider"
          :value="provider"
          :disabled="provider !== 'disabled' && !providers[provider]?.selectable"
        />
        <span class="admin-payment-provider-option-copy">
          <strong>{{ t(`adminPayments.provider.${provider}`) }}</strong>
          <span>{{ t(`adminPayments.providerDescription.${provider}`) }}</span>
          <small v-if="provider !== 'disabled'">
            {{
              t(
                providers[provider]?.selectable
                  ? 'adminPayments.providerReady'
                  : 'adminPayments.providerUnavailable',
              )
            }}
          </small>
        </span>
      </label>
    </fieldset>

    <div class="admin-payment-provider-actions">
      <span v-if="loading" role="status">{{ t('adminPayments.loading') }}</span>
      <Button
        :label="t(saving ? 'adminPayments.saving' : 'adminPayments.save')"
        icon="pi pi-check"
        :disabled="!canSave"
        :loading="saving"
        @click="save"
      />
    </div>
  </section>
</template>

<style scoped>
.admin-payment-provider-settings {
  display: grid;
  gap: 1rem;
}

.admin-payment-provider-notice {
  margin: 0;
  color: var(--text-color-secondary);
  line-height: 1.55;
}

.admin-payment-provider-options {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr));
  gap: 0.75rem;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
}

.admin-payment-provider-options legend {
  grid-column: 1 / -1;
  margin-bottom: 0.75rem;
  color: var(--text-color);
  font-weight: 700;
}

.admin-payment-provider-option {
  display: flex;
  align-items: flex-start;
  gap: 0.8rem;
  padding: 1rem;
  border: 1px solid var(--surface-border);
  border-radius: 0.85rem;
  background: var(--surface-card);
  cursor: pointer;
}

.admin-payment-provider-option:has(input:checked) {
  border-color: var(--primary-color);
  background: color-mix(in srgb, var(--primary-color) 7%, var(--surface-card));
}

.admin-payment-provider-option.is-unavailable {
  opacity: 0.68;
  cursor: not-allowed;
}

.admin-payment-provider-option input {
  appearance: auto;
  flex: 0 0 1rem;
  width: 1rem;
  height: 1rem;
  margin-top: 0.2rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  box-shadow: none;
  accent-color: var(--primary-color);
}

.admin-payment-provider-option input:focus-visible {
  outline: 2px solid var(--primary-color);
  outline-offset: 3px;
}

.admin-payment-provider-option-copy {
  display: grid;
  gap: 0.3rem;
  flex: 1 1 auto;
  min-width: 0;
  line-height: 1.45;
}

.admin-payment-provider-option-copy strong {
  color: var(--text-color);
}

.admin-payment-provider-option-copy > span,
.admin-payment-provider-option-copy small {
  color: var(--text-color-secondary);
}

.admin-payment-provider-option-copy small {
  font-size: 0.78rem;
}

.admin-payment-provider-actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 1rem;
}

@media (max-width: 600px) {
  .admin-payment-provider-actions {
    align-items: stretch;
    flex-direction: column;
  }

  .admin-payment-provider-actions :deep(.p-button) {
    width: 100%;
  }
}
</style>
