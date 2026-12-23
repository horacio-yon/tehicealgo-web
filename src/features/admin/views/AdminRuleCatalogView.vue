<script setup>
import { computed, onMounted, reactive, ref } from 'vue'
import Button from 'primevue/button'
import PriceSuggestion from '../components/PriceSuggestion.vue'
import Column from 'primevue/column'
import DataTable from 'primevue/datatable'
import Dialog from 'primevue/dialog'
import InputNumber from 'primevue/inputnumber'
import InputText from 'primevue/inputtext'
import Message from 'primevue/message'
import Select from 'primevue/select'
import Tab from 'primevue/tab'
import TabList from 'primevue/tablist'
import TabPanel from 'primevue/tabpanel'
import TabPanels from 'primevue/tabpanels'
import Tabs from 'primevue/tabs'
import Tag from 'primevue/tag'
import Textarea from 'primevue/textarea'
import ToggleSwitch from 'primevue/toggleswitch'
import { useConfirm } from 'primevue/useconfirm'
import { useToast } from 'primevue/usetoast'
import { useLocale } from '@/core/i18n.js'
import {
  adminRuleCatalogService as catalog,
  currencyUnitName,
  decimalSeparatorForLocale,
  defaultRuleValue,
  formatMinorAmountForInput,
  isValidAccessPriority,
  isValidRuleValue,
  normalizeRuleValue,
  parseMajorAmountToMinor,
} from '@/features/admin/services/adminRuleCatalog.js'

const { t, locale } = useLocale()
const toast = useToast()
const confirm = useConfirm()
const activeTab = ref('features')
const features = ref([]),
  featureSets = ref([]),
  plans = ref([])
const loading = ref(true),
  busy = ref(false),
  disabled = ref(false),
  error = ref('')
const featureDialog = ref(false),
  editingFeatureId = ref(null)
const featureForm = reactive({
  key: '',
  value_type: 'boolean',
  label: '',
  label_en: '',
  description: '',
  description_en: '',
  icon: '',
  category: 'general',
  sort_order: 0,
  visible_to_customer: false,
  commercially_available: false,
  requires_template_capability: false,
})
const featureSetDialog = ref(false),
  editingFeatureSetId = ref(null)
const featureSetForm = reactive({ key: '', name: '', is_active: false })
const rulesDialog = ref(false),
  selectedFeatureSet = ref(null),
  ruleFeatureId = ref(null),
  ruleRawValue = ref('')
const planDialog = ref(false),
  selectedPlan = ref(null),
  planPreview = ref(null),
  planPreviewError = ref(''),
  planLoading = ref(false)
const planEditorDialog = ref(false),
  editingPlanId = ref(null)
const planForm = reactive({
  key: '',
  name: '',
  type: null,
  extends_plan_id: null,
  access_priority: null,
  is_active: false,
  is_public: false,
  sort_order: 0,
  badge: '',
})
const packageToAssign = ref(null),
  packageOrder = ref(0),
  overrideDrafts = reactive({})
const commercialCurrencies = ['PEN', 'USD']
const missingCommercialCurrencies = computed(() =>
  commercialCurrencies.filter(
    (currency) =>
      !prices.value.some(
        (price) => price.currency === currency && price.is_active && price.is_confirmed,
      ),
  ),
)
const prices = ref([]),
  priceDialog = ref(false),
  editingPriceId = ref(null)
const changePriceDialog = ref(false),
  changePriceTarget = ref(null),
  changePriceInput = ref(''),
  changePriceError = ref(''),
  changePriceConflict = ref('')
const priceForm = reactive({
  currency: 'PEN',
  billing_mode: 'prepaid_pass',
  period_days: 30,
  credits_included: null,
  is_active: false,
  is_confirmed: false,
})
const priceAmountInput = ref(''),
  priceAmountError = ref('')
const priceDecimalSeparator = computed(() => decimalSeparatorForLocale(locale.value))
const priceAmountConversion = computed(() =>
  parseMajorAmountToMinor(priceAmountInput.value, priceForm.currency, priceDecimalSeparator.value),
)
const priceAmountLabel = computed(() => {
  const name = currencyUnitName(priceForm.currency, locale.value)
  return `${t('Amount in')} ${priceForm.currency}${name ? ` (${name})` : ''}`
})
const changePriceCurrency = computed(() => changePriceTarget.value?.currency || 'PEN')
const changePriceConversion = computed(() =>
  parseMajorAmountToMinor(
    changePriceInput.value,
    changePriceCurrency.value,
    priceDecimalSeparator.value,
  ),
)
const activePriorityConflict = computed(
  () =>
    planForm.is_active &&
    Number.isInteger(Number(planForm.access_priority)) &&
    plans.value.some(
      (plan) =>
        plan.id !== editingPlanId.value &&
        plan.is_active &&
        Number(plan.access_priority) === Number(planForm.access_priority),
    ),
)
const canSavePlan = computed(
  () => isValidAccessPriority(planForm.access_priority) && !activePriorityConflict.value,
)
const canSavePackageRule = computed(() => {
  const feature = featureById(ruleFeatureId.value)
  return Boolean(feature && isValidRuleValue(ruleRawValue.value, feature.value_type))
})

const valueTypeOptions = computed(() =>
  ['boolean', 'number', 'enum', 'duration'].map((value) => ({ value, label: t(value) })),
)
const planTypeOptions = computed(() =>
  ['', 'free_temporary', 'one_time', 'credit_pack', 'subscription'].map((value) => ({
    value: value || null,
    label: value ? t(value) : t('Not specified'),
  })),
)
const billingOptions = computed(() =>
  ['prepaid_pass', 'auto_renew', 'one_time'].map((value) => ({ value, label: t(value) })),
)
const featureOptions = computed(() =>
  features.value.map((feature) => ({
    value: feature.id,
    label: `${featureLabel(feature)} · ${feature.key}`,
  })),
)
const availableFeatureSets = computed(() =>
  featureSets.value.filter(
    (set) => !selectedPlan.value?.feature_sets?.some((assigned) => assigned.id === set.id),
  ),
)
const parentPlanOptions = computed(() => [
  { value: null, label: t('No parent plan') },
  ...plans.value
    .filter((plan) => plan.id !== editingPlanId.value)
    .map((plan) => ({ value: plan.id, label: plan.name })),
])

function unwrap(response) {
  return response?.data?.data ?? response?.data ?? null
}
function showError(value) {
  error.value = value?.message || t('The request could not be completed.')
  toast.add({
    severity: 'error',
    summary: t('Could not save changes'),
    detail: error.value,
    life: 5000,
  })
}
function notify(key) {
  toast.add({ severity: 'success', summary: t(key), life: 3000 })
}
function cleanForm(target, values) {
  Object.assign(target, values)
}
function featureById(id) {
  return features.value.find((feature) => feature.id === id)
}
function featureLabel(feature) {
  return locale.value === 'en'
    ? feature?.label_en || feature?.label || feature?.key
    : feature?.label || feature?.label_en || feature?.key
}
function displayValue(value) {
  return typeof value === 'boolean'
    ? t(value ? 'Included' : 'Not included')
    : (value ?? t('Removed'))
}

async function load() {
  loading.value = true
  disabled.value = false
  error.value = ''
  try {
    const [featureResponse, setResponse, planResponse] = await Promise.all([
      catalog.features(),
      catalog.featureSets(),
      catalog.plans(),
    ])
    features.value = unwrap(featureResponse) || []
    featureSets.value = unwrap(setResponse) || []
    plans.value = unwrap(planResponse) || []
  } catch (failure) {
    if (failure?.status === 404) disabled.value = true
    else showError(failure)
  } finally {
    loading.value = false
  }
}

function editFeature(feature = null) {
  editingFeatureId.value = feature?.id || null
  cleanForm(
    featureForm,
    feature
      ? { ...feature }
      : {
          key: '',
          value_type: 'boolean',
          label: '',
          label_en: '',
          description: '',
          description_en: '',
          icon: '',
          category: 'general',
          sort_order: 0,
          visible_to_customer: false,
          commercially_available: false,
          requires_template_capability: false,
        },
  )
  featureDialog.value = true
}
async function saveFeature() {
  busy.value = true
  try {
    const body = { ...featureForm }
    delete body.is_implemented
    await catalog.saveFeature(editingFeatureId.value, body)
    featureDialog.value = false
    error.value = ''
    notify('Feature saved')
    await load()
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
function deleteFeature(feature) {
  confirm.require({
    message: t(
      'Unused features can be deleted. The backend rejects deletion when a feature is referenced or recorded in a publication.',
    ),
    header: t('Delete feature?'),
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: t('Delete'),
    rejectLabel: t('Cancel'),
    accept: async () => {
      busy.value = true
      try {
        await catalog.deleteFeature(feature.id)
        notify('Feature deleted')
        await load()
      } catch (failure) {
        showError(failure)
      } finally {
        busy.value = false
      }
    },
  })
}
function editFeatureSet(set = null) {
  editingFeatureSetId.value = set?.id || null
  cleanForm(featureSetForm, set ? { ...set } : { key: '', name: '', is_active: false })
  featureSetDialog.value = true
}
async function saveFeatureSet() {
  busy.value = true
  try {
    await catalog.saveFeatureSet(editingFeatureSetId.value, { ...featureSetForm })
    featureSetDialog.value = false
    error.value = ''
    notify('Package saved')
    await load()
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
function deleteFeatureSet(set) {
  confirm.require({
    message: t(
      'Unassigned feature sets can be deleted. The backend rejects deletion while a plan uses the package.',
    ),
    header: t('Delete feature set?'),
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: t('Delete'),
    rejectLabel: t('Cancel'),
    accept: async () => {
      busy.value = true
      try {
        await catalog.deleteFeatureSet(set.id)
        notify('Feature set deleted')
        await load()
      } catch (failure) {
        showError(failure)
      } finally {
        busy.value = false
      }
    },
  })
}
function manageRules(set) {
  selectedFeatureSet.value = set
  ruleFeatureId.value = null
  ruleRawValue.value = ''
  rulesDialog.value = true
}
function addRuleDraft() {
  const feature = featureById(ruleFeatureId.value)
  if (!feature) return
  ruleRawValue.value = feature.value_type === 'boolean' ? 'true' : ''
}
async function savePackageRule() {
  const feature = featureById(ruleFeatureId.value)
  if (!feature || !isValidRuleValue(ruleRawValue.value, feature.value_type)) return
  busy.value = true
  try {
    await catalog.setFeatureSetRule(
      selectedFeatureSet.value.id,
      feature.id,
      normalizeRuleValue(ruleRawValue.value, feature.value_type),
    )
    ruleFeatureId.value = null
    ruleRawValue.value = ''
    await load()
    selectedFeatureSet.value =
      featureSets.value.find((item) => item.id === selectedFeatureSet.value.id) ||
      selectedFeatureSet.value
    notify('Rule saved')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
async function removePackageRule(featureId) {
  busy.value = true
  try {
    await catalog.removeFeatureSetRule(selectedFeatureSet.value.id, featureId)
    await load()
    selectedFeatureSet.value =
      featureSets.value.find((item) => item.id === selectedFeatureSet.value.id) ||
      selectedFeatureSet.value
    notify('Rule removed')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

function editPlan(plan = null) {
  editingPlanId.value = plan?.id || null
  cleanForm(
    planForm,
    plan
      ? { ...plan, access_priority: plan.access_priority ?? null, badge: plan.badge || '' }
      : {
          key: '',
          name: '',
          type: null,
          extends_plan_id: null,
          access_priority: null,
          is_active: false,
          is_public: false,
          sort_order: 0,
          badge: '',
        },
  )
  planEditorDialog.value = true
}
async function savePlan() {
  busy.value = true
  try {
    const body = {
      ...planForm,
      access_priority: Number(planForm.access_priority),
      badge: planForm.badge || null,
    }
    await catalog.savePlan(editingPlanId.value, body)
    planEditorDialog.value = false
    error.value = ''
    notify('Plan saved')
    await load()
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
async function openPlan(plan) {
  selectedPlan.value = plan
  planDialog.value = true
  planPreview.value = null
  planPreviewError.value = ''
  planLoading.value = true
  prices.value = []
  for (const feature of features.value) {
    const override = plan.features?.find((item) => item.feature_id === feature.id)
    overrideDrafts[feature.id] = {
      operation: override?.operation || 'inherit',
      value: override?.value ?? defaultValue(feature),
    }
  }
  try {
    const [previewResult, pricesResult] = await Promise.allSettled([
      catalog.previewPlan(plan.id),
      catalog.prices(plan.id),
    ])
    if (previewResult.status === 'fulfilled') planPreview.value = unwrap(previewResult.value)
    else planPreviewError.value = previewResult.reason?.message || t('Preview could not be loaded.')
    if (pricesResult.status === 'fulfilled') prices.value = unwrap(pricesResult.value) || []
    else showError(pricesResult.reason)
  } catch (failure) {
    planPreviewError.value = failure?.message || t('Preview could not be loaded.')
  } finally {
    planLoading.value = false
  }
}
function defaultValue(feature) {
  return defaultRuleValue(feature.value_type)
}
function canSavePlanFeature(feature) {
  const draft = overrideDrafts[feature.id]
  return Boolean(
    draft && (draft.operation !== 'set' || isValidRuleValue(draft.value, feature.value_type)),
  )
}
async function savePlanFeature(feature) {
  const draft = overrideDrafts[feature.id]
  if (!canSavePlanFeature(feature)) return
  busy.value = true
  try {
    const value =
      draft.operation === 'set' ? normalizeRuleValue(draft.value, feature.value_type) : undefined
    await catalog.setPlanFeature(selectedPlan.value.id, feature.id, draft.operation, value)
    error.value = ''
    notify('Rule saved')
    await refreshPlan()
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
async function refreshPlan() {
  const latest = await catalog.plans()
  plans.value = unwrap(latest) || []
  selectedPlan.value =
    plans.value.find((plan) => plan.id === selectedPlan.value.id) || selectedPlan.value
  try {
    const preview = await catalog.previewPlan(selectedPlan.value.id)
    planPreview.value = unwrap(preview)
    planPreviewError.value = ''
  } catch (failure) {
    planPreview.value = null
    planPreviewError.value = failure?.message || t('Preview could not be loaded.')
  }
  for (const feature of features.value) {
    const override = selectedPlan.value.features?.find((item) => item.feature_id === feature.id)
    overrideDrafts[feature.id] = {
      operation: override?.operation || 'inherit',
      value: override?.value ?? defaultValue(feature),
    }
  }
}
async function assignPackage() {
  if (!packageToAssign.value) return
  busy.value = true
  try {
    await catalog.assignFeatureSet(selectedPlan.value.id, packageToAssign.value, packageOrder.value)
    packageToAssign.value = null
    packageOrder.value = 0
    error.value = ''
    await refreshPlan()
    notify('Package assigned')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
async function unassignPackage(setId) {
  busy.value = true
  try {
    await catalog.unassignFeatureSet(selectedPlan.value.id, setId)
    error.value = ''
    await refreshPlan()
    notify('Package unassigned')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}

function editPrice(price = null) {
  editingPriceId.value = price?.id || null
  cleanForm(priceForm, {
    currency: price?.currency || 'PEN',
    billing_mode: price?.billing_mode || 'prepaid_pass',
    period_days: price?.period_days ?? 30,
    credits_included: price?.credits_included ?? null,
    is_active: price?.is_active ?? false,
    is_confirmed: price?.is_confirmed ?? false,
  })
  priceAmountInput.value = price
    ? (formatMinorAmountForInput(price.amount_minor, price.currency, priceDecimalSeparator.value) ??
      '')
    : ''
  priceAmountError.value = ''
  priceDialog.value = true
}
const priceTermsLocked = computed(() =>
  Boolean(
    editingPriceId.value &&
    prices.value.find((price) => price.id === editingPriceId.value)?.is_confirmed,
  ),
)
async function savePrice() {
  const conversion = priceAmountConversion.value
  if (!conversion.valid) {
    priceAmountError.value = {
      empty: 'Enter an amount.',
      currency: 'Currency must use three uppercase letters.',
      precision: 'This amount has more decimal places than the currency allows.',
      range: 'Amount exceeds the supported maximum.',
      format:
        'Use only digits and the displayed decimal separator. Do not use thousands separators.',
    }[conversion.reason]
    return
  }
  priceAmountError.value = ''
  busy.value = true
  try {
    const body = {
      ...priceForm,
      amount_minor: conversion.amountMinor,
      period_days: priceForm.billing_mode === 'one_time' ? null : priceForm.period_days,
      credits_included: priceForm.credits_included || null,
    }
    await catalog.savePrice(selectedPlan.value.id, editingPriceId.value, body)
    priceDialog.value = false
    error.value = ''
    prices.value = unwrap(await catalog.prices(selectedPlan.value.id)) || []
    notify('Price saved')
  } catch (failure) {
    showError(failure)
  } finally {
    busy.value = false
  }
}
function openChangePrice(price) {
  if (!price?.is_active || !price?.is_confirmed) return
  changePriceTarget.value = { ...price }
  changePriceInput.value =
    formatMinorAmountForInput(price.amount_minor, price.currency, priceDecimalSeparator.value) ?? ''
  changePriceError.value = ''
  changePriceConflict.value = ''
  changePriceDialog.value = true
}
function clearChangePrice() {
  changePriceTarget.value = null
  changePriceInput.value = ''
  changePriceError.value = ''
  changePriceConflict.value = ''
}
function requestPriceChange() {
  const target = changePriceTarget.value
  const conversion = changePriceConversion.value
  if (!target || changePriceConflict.value) return
  if (!conversion.valid) {
    changePriceError.value = {
      empty: 'Enter an amount.',
      currency: 'Currency must use three uppercase letters.',
      precision: 'This amount has more decimal places than the currency allows.',
      range: 'Amount exceeds the supported maximum.',
      format:
        'Use only digits and the displayed decimal separator. Do not use thousands separators.',
    }[conversion.reason]
    return
  }
  if (conversion.amountMinor === target.amount_minor) {
    changePriceError.value = 'The new amount must differ from the current price.'
    return
  }
  changePriceError.value = ''
  const nextAmountMinor = conversion.amountMinor
  confirm.require({
    message: t('price.change.confirmation', {
      from: moneyMinor(target.amount_minor, target.currency),
      to: moneyMinor(nextAmountMinor, target.currency),
    }),
    header: t('Change price?'),
    icon: 'pi pi-exclamation-triangle',
    acceptLabel: t('Confirm'),
    rejectLabel: t('Cancel'),
    accept: () => saveChangedPrice(target, nextAmountMinor),
  })
}
async function saveChangedPrice(target, amountMinor) {
  busy.value = true
  try {
    await catalog.changePrice(selectedPlan.value.id, target.id, {
      amount_minor: amountMinor,
      expected_lock_version: target.lock_version,
    })
    changePriceDialog.value = false
    error.value = ''
    notify('Price changed')
    try {
      prices.value = unwrap(await catalog.prices(selectedPlan.value.id)) || []
    } catch (refreshFailure) {
      showError(refreshFailure)
    }
  } catch (failure) {
    if (failure?.status === 409) {
      changePriceConflict.value =
        failure.message ||
        'This price changed while you were editing. Refresh the price list and try again.'
      toast.add({
        severity: 'warn',
        summary: t('Price change conflict'),
        detail: t(changePriceConflict.value),
        life: 6000,
      })
      try {
        prices.value = unwrap(await catalog.prices(selectedPlan.value.id)) || []
      } catch (refreshFailure) {
        showError(refreshFailure)
      }
      return
    }
    showError(failure)
  } finally {
    busy.value = false
  }
}
function moneyMinor(amount, currency) {
  if (amount === null || amount === undefined) return t('Not set')
  const scale =
    10 **
    new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits
  return new Intl.NumberFormat(locale.value === 'es' ? 'es-PE' : 'en-US', {
    style: 'currency',
    currency,
  }).format(amount / scale)
}
function closePlan() {
  planDialog.value = false
  planPreview.value = null
  selectedPlan.value = null
}

onMounted(load)
</script>

<template>
  <section class="admin-page rule-catalog-admin">
    <div class="page-heading">
      <div>
        <span class="section-kicker">{{ t('Catalog configuration') }}</span>
        <h1>{{ t('Rule catalog') }}</h1>
        <p>
          {{ t('Manage feature definitions, reusable packages, plans and their stored prices.') }}
        </p>
      </div>
      <Button
        icon="pi pi-refresh"
        :label="t('Refresh')"
        severity="secondary"
        outlined
        :loading="loading"
        @click="load"
      />
    </div>

    <Message v-if="disabled" severity="info" :closable="false" class="catalog-state">
      <strong>{{ t('Administration is disabled') }}</strong>
      <p>
        {{
          t(
            'The backend rule-catalog administration flag is off. Enable ADMIN_RULE_CATALOG_ENABLED to open this screen.',
          )
        }}
      </p>
    </Message>
    <Message v-else-if="error" severity="error" :closable="false" class="catalog-state">
      <strong>{{ t('Could not load the catalog') }}</strong>
      <p>{{ error }}</p>
      <Button
        :label="t('Try again')"
        icon="pi pi-refresh"
        size="small"
        severity="secondary"
        outlined
        @click="load"
      />
    </Message>

    <div v-if="!disabled" class="admin-surface catalog-surface">
      <div class="catalog-notice">
        <i class="pi pi-info-circle" aria-hidden="true"></i
        ><span>{{
          t(
            'New features remain inactive in the resolver until backend support is shipped. Prices are records only; checkout is not available here.',
          )
        }}</span>
      </div>
      <Tabs v-model:value="activeTab" class="catalog-tabs" :show-navigators="false">
        <TabList :aria-label="t('Rule catalog sections')">
          <Tab value="features"
            >{{ t('Features') }} <span class="tab-count">{{ features.length }}</span></Tab
          >
          <Tab value="packages"
            >{{ t('Feature sets') }} <span class="tab-count">{{ featureSets.length }}</span></Tab
          >
          <Tab value="plans"
            >{{ t('Plans') }} <span class="tab-count">{{ plans.length }}</span></Tab
          >
        </TabList>
        <TabPanels>
          <TabPanel value="features">
            <div class="surface-heading">
              <div>
                <h2>{{ t('Feature definitions') }}</h2>
                <p>
                  {{
                    t(
                      'Define customer-facing rule metadata. Backend implementation status is read-only.',
                    )
                  }}
                </p>
              </div>
              <Button icon="pi pi-plus" :label="t('New feature')" @click="editFeature()" />
            </div>
            <DataTable
              :value="features"
              data-key="id"
              :loading="loading"
              striped-rows
              responsive-layout="scroll"
              :empty-message="t('No features are registered yet.')"
            >
              <Column field="label" :header="t('Feature')"
                ><template #body="{ data }"
                  ><div class="catalog-cell-title">
                    <strong>{{ featureLabel(data) }}</strong><code>{{ data.key }}</code>
                  </div></template
                ></Column
              >
              <Column field="value_type" :header="t('Value type')"
                ><template #body="{ data }">{{ t(data.value_type) }}</template></Column
              >
              <Column field="category" :header="t('Category')" />
              <Column :header="t('Implementation')"
                ><template #body="{ data }"
                  ><Tag
                    :value="t(data.is_implemented ? 'Implemented in backend' : 'Not implemented')"
                    :severity="data.is_implemented ? 'success' : 'secondary'" /></template
              ></Column>
              <Column :header="t('Commercial status')"
                ><template #body="{ data }"
                  ><Tag
                    :value="t(data.commercially_available ? 'Available' : 'Unavailable')"
                    :severity="data.commercially_available ? 'success' : 'secondary'" /></template
              ></Column>
              <Column :header="t('Customer visibility')"
                ><template #body="{ data }"
                  ><Tag
                    :value="t(data.visible_to_customer ? 'Visible' : 'Hidden')"
                    :severity="data.visible_to_customer ? 'info' : 'secondary'" /></template
              ></Column>
              <Column :header="t('Actions')" style="width: 9rem"
                ><template #body="{ data }"
                  ><div class="table-actions">
                    <Button
                      icon="pi pi-pencil"
                      :aria-label="`${t('Edit')} ${featureLabel(data)}`"
                      text
                      rounded
                      @click="editFeature(data)"
                    /><Button
                      icon="pi pi-trash"
                      severity="danger"
                      :aria-label="`${t('Delete')} ${featureLabel(data)}`"
                      text
                      rounded
                      @click="deleteFeature(data)"
                    /></div></template
              ></Column>
            </DataTable>
          </TabPanel>

          <TabPanel value="packages">
            <div class="surface-heading">
              <div>
                <h2>{{ t('Reusable feature sets') }}</h2>
                <p>{{ t('Group product rules and assign the same package to multiple plans.') }}</p>
              </div>
              <Button icon="pi pi-plus" :label="t('New feature set')" @click="editFeatureSet()" />
            </div>
            <DataTable
              :value="featureSets"
              data-key="id"
              :loading="loading"
              striped-rows
              responsive-layout="scroll"
              :empty-message="t('No feature sets are registered yet.')"
            >
              <Column field="name" :header="t('Feature set')"
                ><template #body="{ data }"
                  ><div class="catalog-cell-title">
                    <strong>{{ data.name }}</strong><code>{{ data.key }}</code>
                  </div></template
                ></Column
              >
              <Column :header="t('Rules')"
                ><template #body="{ data }">{{ data.rules?.length || 0 }}</template></Column
              >
              <Column :header="t('Status')"
                ><template #body="{ data }"
                  ><Tag
                    :value="t(data.is_active ? 'Active' : 'Inactive')"
                    :severity="data.is_active ? 'success' : 'secondary'" /></template
              ></Column>
              <Column :header="t('Actions')" style="width: 14rem"
                ><template #body="{ data }"
                  ><div class="table-actions">
                    <Button
                      :label="t('Manage rules')"
                      size="small"
                      text
                      @click="manageRules(data)"
                    /><Button
                      icon="pi pi-pencil"
                      :aria-label="`${t('Edit')} ${data.name}`"
                      text
                      rounded
                      @click="editFeatureSet(data)"
                    /><Button
                      icon="pi pi-trash"
                      severity="danger"
                      :aria-label="`${t('Delete')} ${data.name}`"
                      text
                      rounded
                      @click="deleteFeatureSet(data)"
                    /></div></template
              ></Column>
            </DataTable>
          </TabPanel>

          <TabPanel value="plans">
            <div class="surface-heading">
              <div>
                <h2>{{ t('Plan catalog') }}</h2>
                <p>
                  {{
                    t(
                      'Configure inheritance, rule overrides and stored price records. No purchase actions are exposed.',
                    )
                  }}
                </p>
              </div>
              <Button icon="pi pi-plus" :label="t('New plan')" @click="editPlan()" />
            </div>
            <DataTable
              :value="plans"
              data-key="id"
              :loading="loading"
              striped-rows
              responsive-layout="scroll"
              :empty-message="t('No plans are registered yet.')"
            >
              <Column field="name" :header="t('Plan')"
                ><template #body="{ data }"
                  ><div class="catalog-cell-title">
                    <strong>{{ data.name }}</strong><code>{{ data.key }}</code>
                  </div></template
                ></Column
              >
              <Column :header="t('Inherits from')"
                ><template #body="{ data }">{{
                  plans.find((plan) => plan.id === data.extends_plan_id)?.name || t('None')
                }}</template></Column
              >
              <Column :header="t('Status')"
                ><template #body="{ data }"
                  ><div class="status-stack">
                    <Tag
                      :value="t(data.is_active ? 'Active' : 'Inactive')"
                      :severity="data.is_active ? 'success' : 'secondary'"
                    /><Tag
                      :value="t(data.is_public ? 'Public' : 'Private')"
                      :severity="data.is_public ? 'info' : 'secondary'"
                    /></div></template
              ></Column>
              <Column :header="t('Actions')" style="width: 17rem"
                ><template #body="{ data }"
                  ><div class="table-actions">
                    <Button
                      :label="t('Prices')"
                      icon="pi pi-tag"
                      size="small"
                      text
                      @click="openPlan(data)"
                    /><Button :label="t('Configure')" size="small" @click="openPlan(data)" /><Button
                      icon="pi pi-pencil"
                      :aria-label="`${t('Edit')} ${data.name}`"
                      text
                      rounded
                      @click="editPlan(data)"
                    /></div></template
              ></Column>
            </DataTable>
          </TabPanel>
        </TabPanels>
      </Tabs>
    </div>

    <Dialog
      v-model:visible="featureDialog"
      modal
      :header="t(editingFeatureId ? 'Edit feature' : 'New feature')"
      class="admin-editor-dialog"
      :style="{ width: 'min(680px, 96vw)' }"
    >
      <form class="admin-editor-form" @submit.prevent="saveFeature">
        <div class="field-grid">
          <div class="form-field">
            <label for="feature-key">{{ t('Stable key') }}</label><InputText
              id="feature-key"
              v-model="featureForm.key"
              :disabled="Boolean(editingFeatureId)"
              required
              maxlength="80"
            /><small class="field-help">{{
              t('Use lowercase letters, numbers and underscores.')
            }}</small>
          </div>
          <div class="form-field">
            <label for="feature-type">{{ t('Value type') }}</label><Select
              id="feature-type"
              v-model="featureForm.value_type"
              :options="valueTypeOptions"
              option-label="label"
              option-value="value"
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="feature-label">{{ t('Label (Spanish)') }}</label><InputText
              id="feature-label"
              v-model="featureForm.label"
              required
              maxlength="120"
            />
          </div>
          <div class="form-field">
            <label for="feature-label-en">{{ t('Label (English)') }}</label><InputText
              id="feature-label-en"
              v-model="featureForm.label_en"
              maxlength="120"
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="feature-description">{{ t('Description (Spanish)') }}</label><Textarea
              id="feature-description"
              v-model="featureForm.description"
              rows="3"
              auto-resize
            />
          </div>
          <div class="form-field">
            <label for="feature-description-en">{{ t('Description (English)') }}</label><Textarea
              id="feature-description-en"
              v-model="featureForm.description_en"
              rows="3"
              auto-resize
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="feature-category">{{ t('Category') }}</label><InputText
              id="feature-category"
              v-model="featureForm.category"
              required
              maxlength="60"
            />
          </div>
          <div class="form-field">
            <label for="feature-icon">{{ t('Icon name') }}</label><InputText
              id="feature-icon"
              v-model="featureForm.icon"
              maxlength="80"
              placeholder="pi pi-star"
            />
          </div>
        </div>
        <div class="form-field">
          <label for="feature-order">{{ t('Display order') }}</label><InputNumber
            id="feature-order"
            v-model="featureForm.sort_order"
            :min="0"
            :max="2147483647"
            :use-grouping="false"
          />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Visible to customers') }}</strong><small>{{
              t('Controls public display metadata only.')
            }}</small>
          </div>
          <ToggleSwitch
            v-model="featureForm.visible_to_customer"
            aria-label="Visible to customers"
          />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Available commercially') }}</strong><small>{{
              t('Only implemented features can be offered in plans or template purchases.')
            }}</small>
          </div>
          <ToggleSwitch
            v-model="featureForm.commercially_available"
            :disabled="!features.find((feature) => feature.id === editingFeatureId)?.is_implemented"
            aria-label="Available commercially"
          />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Requires template support') }}</strong><small>{{
              t('Only use this for rules constrained by a template capability.')
            }}</small>
          </div>
          <ToggleSwitch
            v-model="featureForm.requires_template_capability"
            aria-label="Requires template support"
          />
        </div>
        <Message v-if="editingFeatureId" severity="secondary" :closable="false"
          ><span
            >{{ t('Implementation status') }}:
            {{
              t(
                features.find((feature) => feature.id === editingFeatureId)?.is_implemented
                  ? 'Implemented in backend'
                  : 'Not implemented',
              )
            }}. {{ t('This status is managed by backend code and cannot be changed here.') }}</span
          ></Message
        >
        <div class="dialog-actions">
          <Button
            type="button"
            :label="t('Cancel')"
            severity="secondary"
            text
            @click="featureDialog = false"
          /><Button type="submit" :label="t('Save feature')" icon="pi pi-check" :loading="busy" />
        </div>
      </form>
    </Dialog>

    <Dialog
      v-model:visible="featureSetDialog"
      modal
      :header="t(editingFeatureSetId ? 'Edit feature set' : 'New feature set')"
      class="admin-editor-dialog"
      :style="{ width: 'min(520px, 96vw)' }"
    >
      <form class="admin-editor-form" @submit.prevent="saveFeatureSet">
        <div class="form-field">
          <label for="set-key">{{ t('Stable key') }}</label><InputText
            id="set-key"
            v-model="featureSetForm.key"
            :disabled="
              Boolean(editingFeatureSetId) &&
              plans.some((plan) => plan.feature_sets?.some((set) => set.id === editingFeatureSetId))
            "
            required
            maxlength="80"
          /><small class="field-help">{{ t('Assigned package keys cannot be changed.') }}</small>
        </div>
        <div class="form-field">
          <label for="set-name">{{ t('Name') }}</label><InputText
            id="set-name"
            v-model="featureSetForm.name"
            required
            maxlength="120"
          />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Active') }}</strong><small>{{
              t('Inactive feature sets do not contribute rules to plans.')
            }}</small>
          </div>
          <ToggleSwitch v-model="featureSetForm.is_active" aria-label="Active" />
        </div>
        <div class="dialog-actions">
          <Button
            type="button"
            :label="t('Cancel')"
            severity="secondary"
            text
            @click="featureSetDialog = false"
          /><Button
            type="submit"
            :label="t('Save feature set')"
            icon="pi pi-check"
            :loading="busy"
          />
        </div>
      </form>
    </Dialog>

    <Dialog
      v-model:visible="rulesDialog"
      modal
      :header="`${t('Rules in')} ${selectedFeatureSet?.name || ''}`"
      class="admin-editor-dialog"
      :style="{ width: 'min(760px, 96vw)' }"
    >
      <div v-if="selectedFeatureSet" class="admin-editor-form">
        <DataTable
          :value="selectedFeatureSet.rules || []"
          data-key="feature_id"
          responsive-layout="scroll"
          :empty-message="t('This feature set has no rules yet.')"
        >
          <Column field="label" :header="t('Feature')"
            ><template #body="{ data }"
              ><div class="catalog-cell-title">
                <strong>{{ featureLabel(featureById(data.feature_id) || data) }}</strong><code>{{
                  data.key
                }}</code>
              </div></template
            ></Column
          >
          <Column field="value" :header="t('Value')"
            ><template #body="{ data }">{{ displayValue(data.value) }}</template></Column
          >
          <Column :header="t('Actions')" style="width: 5rem"
            ><template #body="{ data }"
              ><Button
                icon="pi pi-trash"
                severity="danger"
                text
                rounded
                :aria-label="`${t('Remove')} ${featureLabel(featureById(data.feature_id) || data)}`"
                @click="removePackageRule(data.feature_id)" /></template
          ></Column>
        </DataTable>
        <div class="rule-add-row">
          <Select
            v-model="ruleFeatureId"
            :options="
              featureOptions.filter(
                (option) =>
                  !selectedFeatureSet.rules?.some((rule) => rule.feature_id === option.value),
              )
            "
            option-label="label"
            option-value="value"
            :placeholder="t('Choose a feature')"
            @update:model-value="addRuleDraft"
          /><template v-if="ruleFeatureId"
            ><Select
              v-if="featureById(ruleFeatureId)?.value_type === 'boolean'"
              v-model="ruleRawValue"
              :options="[
                { value: 'true', label: t('Included') },
                { value: 'false', label: t('Not included') },
              ]"
              option-label="label"
              option-value="value"
              :aria-label="t('Rule value')" /><InputNumber
              v-else-if="['number', 'duration'].includes(featureById(ruleFeatureId)?.value_type)"
              v-model="ruleRawValue"
              :use-grouping="false"
              :aria-label="t('Rule value')" /><InputText
              v-else
              v-model="ruleRawValue"
              :placeholder="t('Enter enum value')"
              :aria-label="t('Rule value')" /></template
          ><Button
            :label="t('Add rule')"
            icon="pi pi-plus"
            :disabled="!canSavePackageRule"
            :loading="busy"
            @click="savePackageRule"
          />
        </div>
      </div>
      <template #footer
        ><Button :label="t('Done')" severity="secondary" outlined @click="rulesDialog = false"
      /></template>
    </Dialog>

    <Dialog
      v-model:visible="planEditorDialog"
      modal
      :header="t(editingPlanId ? 'Edit plan' : 'New plan')"
      class="admin-editor-dialog"
      :style="{ width: 'min(620px, 96vw)' }"
    >
      <form class="admin-editor-form" @submit.prevent="savePlan">
        <div class="field-grid">
          <div class="form-field">
            <label for="plan-key">{{ t('Stable key') }}</label><InputText
              id="plan-key"
              v-model="planForm.key"
              :disabled="Boolean(editingPlanId)"
              required
              maxlength="80"
            />
          </div>
          <div class="form-field">
            <label for="plan-name">{{ t('Name') }}</label><InputText
              id="plan-name"
              v-model="planForm.name"
              required
              maxlength="160"
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="plan-type">{{ t('Plan type') }}</label><Select
              id="plan-type"
              v-model="planForm.type"
              :options="planTypeOptions"
              option-label="label"
              option-value="value"
            />
          </div>
          <div class="form-field">
            <label for="plan-parent">{{ t('Extends plan') }}</label><Select
              id="plan-parent"
              v-model="planForm.extends_plan_id"
              :options="parentPlanOptions"
              option-label="label"
              option-value="value"
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="plan-priority">{{ t('Access priority') }}</label><InputNumber
              id="plan-priority"
              v-model="planForm.access_priority"
              :min="0"
              :max="2147483647"
              :use-grouping="false"
              required
            /><small class="field-help">{{
              t(
                'Higher values take precedence across active subscriptions. Active plans must have unique priorities.',
              )
            }}</small>
          </div>
          <div class="form-field">
            <label for="plan-order">{{ t('Display order') }}</label><InputNumber
              id="plan-order"
              v-model="planForm.sort_order"
              :min="0"
              :use-grouping="false"
            />
          </div>
        </div>
        <div class="field-grid">
          <div class="form-field">
            <label for="plan-badge">{{ t('Badge (optional)') }}</label><InputText
              id="plan-badge"
              v-model="planForm.badge"
              maxlength="80"
            />
          </div>
        </div>
        <Message v-if="activePriorityConflict" severity="warn" :closable="false">{{
          t('Another active plan already uses this access priority.')
        }}</Message>
        <div class="switch-field">
          <div>
            <strong>{{ t('Active') }}</strong><small>{{
              t('Controls eligibility in plan resolution.')
            }}</small>
          </div>
          <ToggleSwitch v-model="planForm.is_active" aria-label="Active" />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Public') }}</strong><small>{{
              t('Public plans may appear in the public catalog when its flag is enabled.')
            }}</small>
          </div>
          <ToggleSwitch v-model="planForm.is_public" aria-label="Public" />
        </div>
        <div class="dialog-actions">
          <Button
            type="button"
            :label="t('Cancel')"
            severity="secondary"
            text
            @click="planEditorDialog = false"
          /><Button
            type="submit"
            :label="t('Save plan')"
            icon="pi pi-check"
            :loading="busy"
            :disabled="!canSavePlan"
          />
        </div>
      </form>
    </Dialog>

    <Dialog
      v-model:visible="planDialog"
      modal
      :header="`${t('Configure')} ${selectedPlan?.name || ''}`"
      class="admin-editor-dialog plan-config-dialog"
      :style="{ width: 'min(1120px, 96vw)' }"
      @hide="closePlan"
    >
      <div v-if="selectedPlan" class="admin-editor-form">
        <div class="plan-meta">
          <span
            ><small>{{ t('Stable key') }}</small
            ><code>{{ selectedPlan.key }}</code></span
          ><span
            ><small>{{ t('Inheritance') }}</small
            ><strong>{{
              plans.find((plan) => plan.id === selectedPlan.extends_plan_id)?.name ||
              t('No parent plan')
            }}</strong></span
          ><span
            ><small>{{ t('Assigned packages') }}</small
            ><strong>{{ selectedPlan.feature_sets?.length || 0 }}</strong></span
          >
        </div>
        <Message v-if="error" severity="error" :closable="false">{{ error }}</Message>
        <section class="plan-config-section">
          <div class="surface-heading">
            <div>
              <h3>{{ t('Plan price records') }}</h3>
              <p>
                {{
                  t(
                    'Amounts are stored in minor currency units. New entries are inactive and unconfirmed by default.',
                  )
                }}
              </p>
            </div>
            <Button
              :label="t('Add price record')"
              icon="pi pi-plus"
              size="small"
              @click="editPrice()"
            />
          </div>
          <p v-if="missingCommercialCurrencies.length" class="field-help">
            {{
              t('pricing.missingPlanPrices', { currencies: missingCommercialCurrencies.join(', ') })
            }}
          </p>
          <DataTable
            :value="prices"
            data-key="id"
            responsive-layout="scroll"
            :empty-message="t('No price records. Price is pending until an amount is confirmed.')"
          >
            <Column field="currency" :header="t('Price')"
              ><template #body="{ data }"
                ><strong>{{ moneyMinor(data.amount_minor, data.currency) }}</strong
                ><small class="price-currency">{{ data.currency }}</small></template
              ></Column
            >
            <Column field="billing_mode" :header="t('Billing mode')"
              ><template #body="{ data }"
                >{{ t(data.billing_mode)
                }}<small v-if="data.period_days" class="price-currency"
                  >{{ data.period_days }} {{ t('days') }}</small
                ></template
              ></Column
            >
            <Column :header="t('Credits')"
              ><template #body="{ data }">{{
                data.credits_included ?? t('None')
              }}</template></Column
            >
            <Column :header="t('Status')"
              ><template #body="{ data }"
                ><div class="status-stack">
                  <Tag
                    :value="t(data.is_active ? 'Active' : 'Inactive')"
                    :severity="data.is_active ? 'success' : 'secondary'"
                  /><Tag
                    :value="t(data.is_confirmed ? 'Confirmed' : 'Unconfirmed')"
                    :severity="data.is_confirmed ? 'info' : 'warn'"
                  /></div></template
            ></Column>
            <Column :header="t('Actions')"
              ><template #body="{ data }"
                ><div class="table-actions">
                  <Button
                    v-if="data.is_active && data.is_confirmed"
                    icon="pi pi-refresh"
                    :label="t('Change price')"
                    size="small"
                    text
                    @click="openChangePrice(data)"
                  /><Button
                    icon="pi pi-pencil"
                    :label="t('Edit')"
                    size="small"
                    text
                    @click="editPrice(data)"
                  /></div></template
            ></Column>
          </DataTable>
        </section>
        <section class="plan-config-section">
          <div class="surface-heading">
            <div>
              <h3>{{ t('Assigned feature sets') }}</h3>
              <p>{{ t('Package rules are resolved before plan overrides.') }}</p>
            </div>
          </div>
          <div v-if="selectedPlan.feature_sets?.length" class="package-list">
            <div v-for="item in selectedPlan.feature_sets" :key="item.id" class="package-chip">
              <span
                ><strong>{{ item.name }}</strong
                ><code>{{ item.key }}</code
                ><Tag
                  :value="t(item.is_active ? 'Active' : 'Inactive')"
                  :severity="item.is_active ? 'success' : 'secondary'"
              /></span>
              <div class="table-actions">
                <InputNumber
                  v-model="item.sort_order"
                  :min="0"
                  :use-grouping="false"
                  :aria-label="`${t('Sort order')} ${item.name}`"
                /><Button
                  :label="t('Update order')"
                  size="small"
                  severity="secondary"
                  outlined
                  @click="
                    catalog
                      .assignFeatureSet(selectedPlan.id, item.id, item.sort_order)
                      .then(refreshPlan)
                      .catch(showError)
                  "
                /><Button
                  icon="pi pi-times"
                  severity="danger"
                  text
                  rounded
                  :aria-label="`${t('Unassign')} ${item.name}`"
                  @click="unassignPackage(item.id)"
                />
              </div>
            </div>
          </div>
          <p v-else class="empty-inline">{{ t('No feature sets are assigned.') }}</p>
          <div class="rule-add-row">
            <Select
              v-model="packageToAssign"
              :options="availableFeatureSets.map((set) => ({ value: set.id, label: set.name }))"
              option-label="label"
              option-value="value"
              :placeholder="t('Choose a feature set')"
            /><InputNumber
              v-model="packageOrder"
              :min="0"
              :use-grouping="false"
              :aria-label="t('Sort order')"
            /><Button
              :label="t('Assign package')"
              icon="pi pi-plus"
              :disabled="!packageToAssign"
              :loading="busy"
              @click="assignPackage"
            />
          </div>
        </section>
        <section class="plan-config-section">
          <div class="surface-heading">
            <div>
              <h3>{{ t('Plan rule overrides') }}</h3>
              <p>
                {{
                  t(
                    'Choose inherit, set or remove for each feature. Unsupported features remain excluded by backend code.',
                  )
                }}
              </p>
            </div>
          </div>
          <DataTable
            :value="features"
            data-key="id"
            :loading="planLoading"
            striped-rows
            responsive-layout="scroll"
            :empty-message="t('No features are registered yet.')"
          >
            <Column field="label" :header="t('Feature')"
              ><template #body="{ data }"
                ><div class="catalog-cell-title">
                  <strong>{{ featureLabel(data) }}</strong><code>{{ data.key }}</code
                  ><Tag
                    :value="t(data.is_implemented ? 'Implemented in backend' : 'Not implemented')"
                    :severity="data.is_implemented ? 'success' : 'secondary'"
                  /></div></template
            ></Column>
            <Column :header="t('Effective value')"
              ><template #body="{ data }">{{
                displayValue(planPreview?.effective_rules?.[data.key])
              }}</template></Column
            >
            <Column :header="t('Operation')"
              ><template #body="{ data }"
                ><Select
                  v-model="overrideDrafts[data.id].operation"
                  :options="[
                    { value: 'inherit', label: t('Inherit') },
                    { value: 'set', label: t('Set value') },
                    { value: 'remove', label: t('Remove inherited rule') },
                  ]"
                  option-label="label"
                  option-value="value" /></template
            ></Column>
            <Column :header="t('Override value')"
              ><template #body="{ data }"
                ><Select
                  v-if="
                    overrideDrafts[data.id]?.operation === 'set' && data.value_type === 'boolean'
                  "
                  v-model="overrideDrafts[data.id].value"
                  :options="[
                    { value: true, label: t('Included') },
                    { value: false, label: t('Not included') },
                  ]"
                  option-label="label"
                  option-value="value"
                /><InputNumber
                  v-else-if="
                    overrideDrafts[data.id]?.operation === 'set' &&
                    ['number', 'duration'].includes(data.value_type)
                  "
                  v-model="overrideDrafts[data.id].value"
                  :use-grouping="false"
                /><InputText
                  v-else-if="overrideDrafts[data.id]?.operation === 'set'"
                  v-model="overrideDrafts[data.id].value"
                  :placeholder="t('Enter enum value')"
                /><span v-else class="muted-cell">{{ t('Not applicable') }}</span></template
              ></Column
            >
            <Column :header="t('Actions')"
              ><template #body="{ data }"
                ><Button
                  :label="t('Save')"
                  size="small"
                  text
                  :disabled="!canSavePlanFeature(data)"
                  @click="savePlanFeature(data)" /></template
            ></Column>
          </DataTable>
          <Message v-if="planPreviewError" severity="warn" :closable="false">{{
            planPreviewError
          }}</Message>
          <div v-else-if="planPreview" class="preview-rules">
            <h4>{{ t('Resolved rules preview') }}</h4>
            <div
              v-if="Object.keys(planPreview.effective_rules || {}).length"
              class="preview-rule-grid"
            >
              <span v-for="(value, key) in planPreview.effective_rules" :key="key"
                ><code>{{ key }}</code
                ><strong>{{ displayValue(value) }}</strong></span
              >
            </div>
            <p v-else class="empty-inline">
              {{ t('No implemented rules resolve for this plan.') }}
            </p>
          </div>
        </section>
      </div>
      <template #footer
        ><Button :label="t('Done')" severity="secondary" outlined @click="closePlan"
      /></template>
    </Dialog>

    <Dialog
      v-model:visible="priceDialog"
      modal
      :header="t(editingPriceId ? 'Edit price record' : 'Add price record')"
      class="admin-editor-dialog"
      :style="{ width: 'min(600px, 96vw)' }"
    >
      <form class="admin-editor-form" @submit.prevent="savePrice">
        <Message v-if="priceTermsLocked" severity="info" :closable="false">{{
          t(
            'Confirmed price terms are immutable. Deactivate it and add a new price record to change its terms.',
          )
        }}</Message>
        <div class="field-grid">
          <div class="form-field">
            <label for="price-currency">{{ t('ISO currency') }}</label><InputText
              id="price-currency"
              v-model="priceForm.currency"
              :disabled="priceTermsLocked"
              required
              maxlength="3"
              @input="priceAmountError = ''"
            />
          </div>
          <div class="form-field">
            <label for="price-amount">{{ priceAmountLabel }}</label><InputText
              id="price-amount"
              v-model="priceAmountInput"
              type="text"
              inputmode="decimal"
              :disabled="priceTermsLocked"
              :invalid="Boolean(priceAmountError)"
              :aria-describedby="
                priceAmountError ? 'price-amount-help price-amount-error' : 'price-amount-help'
              "
              autocomplete="off"
              required
              @input="priceAmountError = ''"
            />
            <small id="price-amount-help" class="field-help">
              {{ t('Decimal separator') }}: <code>{{ priceDecimalSeparator }}</code>.
              {{ t('Do not use thousands separators.') }}
            </small>
            <small
              v-if="priceAmountError"
              id="price-amount-error"
              class="field-error"
              role="alert"
              >{{ t(priceAmountError) }}</small
            >
          </div>
        </div>
        <PriceSuggestion
          v-if="!priceTermsLocked"
          :currency="priceForm.currency"
          :separator="priceDecimalSeparator"
          @apply="priceAmountInput = $event"
        />
        <div class="field-grid">
          <div class="form-field">
            <label for="price-mode">{{ t('Billing mode') }}</label><Select
              id="price-mode"
              v-model="priceForm.billing_mode"
              :options="billingOptions"
              option-label="label"
              option-value="value"
              :disabled="priceTermsLocked"
            />
          </div>
          <div v-if="priceForm.billing_mode !== 'one_time'" class="form-field">
            <label for="price-period">{{ t('Period (days)') }}</label><InputNumber
              id="price-period"
              v-model="priceForm.period_days"
              :disabled="priceTermsLocked"
              :min="1"
              :max="36500"
              :use-grouping="false"
              required
            />
          </div>
        </div>
        <div class="form-field">
          <label for="price-credits">{{ t('Credits included (optional)') }}</label><InputNumber
            id="price-credits"
            v-model="priceForm.credits_included"
            :disabled="priceTermsLocked"
            :min="0"
            :max="2147483647"
            :use-grouping="false"
          />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Active') }}</strong><small>{{
              t('Only confirmed active records are eligible for public display.')
            }}</small>
          </div>
          <ToggleSwitch v-model="priceForm.is_active" aria-label="Active" />
        </div>
        <div class="switch-field">
          <div>
            <strong>{{ t('Confirmed') }}</strong><small>{{
              t('Confirm only an amount approved for display; this does not enable checkout.')
            }}</small>
          </div>
          <ToggleSwitch
            v-model="priceForm.is_confirmed"
            :disabled="priceTermsLocked"
            aria-label="Confirmed"
          />
        </div>
        <div class="dialog-actions">
          <Button
            type="button"
            :label="t('Cancel')"
            severity="secondary"
            text
            @click="priceDialog = false"
          /><Button
            type="submit"
            :label="t('Save price record')"
            icon="pi pi-check"
            :loading="busy"
          />
        </div>
      </form>
    </Dialog>
    <Dialog
      v-model:visible="changePriceDialog"
      modal
      :header="t('Change price')"
      class="admin-editor-dialog"
      :style="{ width: 'min(600px, 96vw)' }"
      @hide="clearChangePrice"
    >
      <form v-if="changePriceTarget" class="admin-editor-form" @submit.prevent="requestPriceChange">
        <Message v-if="changePriceConflict" severity="warn" :closable="false">
          {{ t(changePriceConflict) }}
        </Message>
        <div class="field-grid change-price-details">
          <div class="form-field">
            <label>{{ t('ISO currency') }}</label>
            <span>{{ changePriceTarget.currency }}</span>
          </div>
          <div class="form-field">
            <label>{{ t('Billing mode') }}</label>
            <span>{{ t(changePriceTarget.billing_mode) }}</span>
          </div>
          <div class="form-field">
            <label>{{ t('Period (days)') }}</label>
            <span>
              {{
                changePriceTarget.period_days === null
                  ? t('No recurring period')
                  : `${changePriceTarget.period_days} ${t('days')}`
              }}
            </span>
          </div>
          <div class="form-field">
            <label>{{ t('Credits') }}</label>
            <span>{{ changePriceTarget.credits_included ?? t('None') }}</span>
          </div>
        </div>
        <div class="form-field">
          <label for="change-price-amount">{{ t('Amount in') }} {{ changePriceCurrency }}</label>
          <InputText
            id="change-price-amount"
            v-model="changePriceInput"
            type="text"
            inputmode="decimal"
            autocomplete="off"
            required
            :invalid="Boolean(changePriceError)"
            :disabled="Boolean(changePriceConflict)"
            @input="changePriceError = ''"
          />
          <small class="field-help">
            {{ t('Decimal separator') }}: <code>{{ priceDecimalSeparator }}</code>.
            {{ t('Do not use thousands separators.') }}
          </small>
          <small v-if="changePriceError" class="field-error" role="alert">
            {{ t(changePriceError) }}
          </small>
        </div>
        <Message severity="info" :closable="false">
          {{ t('Existing quotes and payment attempts keep their terms.') }}
        </Message>
        <div class="dialog-actions">
          <Button
            type="button"
            :label="t('Cancel')"
            severity="secondary"
            text
            @click="changePriceDialog = false"
          /><Button
            type="submit"
            :label="t('Change price')"
            icon="pi pi-check"
            :loading="busy"
            :disabled="Boolean(changePriceConflict)"
          />
        </div>
      </form>
    </Dialog>
  </section>
</template>

<style scoped>
.catalog-state {
  margin-bottom: 18px;
}
.catalog-state p {
  margin: 5px 0 0;
}
.catalog-surface {
  overflow: hidden;
}
.catalog-tabs :deep(.p-tablist) {
  align-items: stretch;
  padding-inline: 12px;
  border-bottom: 1px solid var(--app-surface-border);
  background: var(--app-surface-chrome);
}
.catalog-tabs :deep(.p-tablist-content) {
  width: 100%;
  min-width: 0;
}
.catalog-tabs :deep(.p-tablist-viewport) {
  overflow-x: auto;
  overflow-y: hidden;
  overscroll-behavior-x: contain;
}
.catalog-tabs :deep(.p-tablist-tab-list) {
  width: 100%;
  min-width: 100%;
  gap: 6px;
  border: 0;
}
.catalog-tabs :deep(.p-tab) {
  display: flex;
  flex: 1 1 0;
  align-items: center;
  justify-content: center;
  min-width: 0;
  margin: 4px 0 -1px;
  padding: 12px 10px;
  border: 1px solid transparent;
  border-bottom-color: transparent;
  border-radius: 9px 9px 0 0;
  color: var(--app-text-muted);
}
.catalog-tabs :deep(.p-tab:not(.p-tab-active):hover) {
  background: color-mix(in srgb, var(--app-surface-card) 70%, transparent);
  color: var(--p-text-color);
}
.catalog-tabs :deep(.p-tab.p-tab-active) {
  z-index: 1;
  border-color: var(--app-surface-border);
  border-bottom-color: var(--app-surface-card);
  background: var(--app-surface-card);
  color: var(--p-primary-color);
  font-weight: 600;
}
.catalog-tabs :deep(.p-tablist-active-bar) {
  display: none;
}
.catalog-tabs :deep(.p-tabpanels) {
  border: 1px solid var(--app-surface-border);
  border-top: 0;
  border-radius: 0 0 10px 10px;
  background: var(--app-surface-card);
  color: var(--p-text-color);
}
.catalog-notice {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  padding: 15px 20px;
  border-bottom: 1px solid var(--app-info-border);
  background: var(--app-info-background);
  color: var(--app-info-color);
  font-size: 12px;
  line-height: 1.6;
}
.catalog-notice .pi {
  color: var(--app-info-color);
  margin-top: 2px;
}
.tab-count {
  display: inline-grid;
  place-items: center;
  min-width: 20px;
  height: 20px;
  margin-left: 6px;
  border-radius: 10px;
  background: var(--app-surface-chrome);
  color: var(--app-text-muted);
  font-size: 10px;
}
.catalog-tabs :deep(.p-tab-active .tab-count) {
  background: color-mix(in srgb, var(--p-primary-color) 12%, var(--app-surface-card));
  color: var(--p-primary-color);
  font-weight: 600;
}
.catalog-cell-title {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 160px;
}
.catalog-cell-title code,
.package-chip code,
.plan-meta code,
.preview-rule-grid code {
  color: var(--p-text-muted-color);
  font-size: 10px;
  overflow-wrap: anywhere;
}
.catalog-cell-title .p-tag {
  align-self: flex-start;
  margin-top: 4px;
}
.table-actions,
.status-stack {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.change-price-details .form-field > span {
  min-height: 40px;
  display: flex;
  align-items: center;
  padding: 9px 11px;
  border: 1px solid var(--p-content-border-color);
  border-radius: var(--p-form-field-border-radius);
  background: var(--p-form-field-background);
  color: var(--p-form-field-color);
  font-size: 13px;
}
.status-stack {
  flex-direction: column;
  align-items: flex-start;
}
.dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 9px;
  padding-top: 20px;
  margin-top: 8px;
  border-top: 1px solid var(--p-content-border-color);
}
.rule-add-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 15px 0;
}
.rule-add-row > .p-select:first-child {
  min-width: 220px;
  flex: 1;
}
.plan-meta {
  display: flex;
  gap: 24px;
  flex-wrap: wrap;
  padding: 14px 0 20px;
}
.plan-meta > span {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.plan-meta small,
.price-currency {
  font-size: 10px;
  color: var(--p-text-muted-color);
}
.plan-config-section {
  border: 1px solid var(--p-content-border-color);
  border-radius: 10px;
  margin: 14px 0 20px;
  overflow: hidden;
}
.plan-config-section > .surface-heading {
  padding: 17px 18px;
}
.plan-config-section > .p-datatable {
  font-size: 12px;
}
.package-list {
  padding: 0 16px;
}
.package-chip {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--p-content-border-color);
}
.package-chip > span {
  display: flex;
  align-items: center;
  gap: 9px;
  flex-wrap: wrap;
}
.package-chip .p-inputnumber {
  width: 88px;
}
.package-chip .p-inputnumber-input {
  width: 88px;
}
.empty-inline,
.muted-cell {
  color: var(--p-text-muted-color);
  font-size: 12px;
  padding: 12px 18px;
}
.preview-rules {
  padding: 16px 18px;
  border-top: 1px solid var(--p-content-border-color);
}
.preview-rules h4 {
  font-size: 12px;
  margin: 0 0 12px;
}
.preview-rule-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 8px;
}
.preview-rule-grid > span {
  display: flex;
  justify-content: space-between;
  gap: 8px;
  padding: 9px;
  border: 1px solid var(--p-content-border-color);
  border-radius: 7px;
  font-size: 11px;
}
.price-currency {
  display: block;
  margin-top: 3px;
}
.plan-config-dialog :deep(.p-dialog-content) {
  max-height: 75vh;
}
@media (max-width: 650px) {
  .catalog-notice {
    padding: 13px;
  }
  .catalog-tabs :deep(.p-tablist) {
    padding-inline: 8px;
  }
  .catalog-tabs :deep(.p-tablist-tab-list) {
    width: max-content;
    min-width: 100%;
  }
  .catalog-tabs :deep(.p-tab) {
    flex: 0 0 auto;
    min-width: max-content;
    padding-inline: 12px;
  }
  .rule-add-row {
    align-items: stretch;
    flex-direction: column;
  }
  .rule-add-row > .p-select:first-child {
    min-width: 0;
    width: 100%;
  }
  .preview-rule-grid {
    grid-template-columns: 1fr;
  }
  .package-chip {
    align-items: flex-start;
    flex-direction: column;
  }
  .package-chip .table-actions {
    width: 100%;
  }
}
</style>
