import { api } from '@/core/api.js'

const root = '/api/v1/admin/rule-catalog'

export function editableFeaturePayload(body) {
  const editable = { ...body }
  delete editable.is_implemented
  return editable
}

export function normalizeRuleValue(value, valueType) {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === ''))
    return null
  if (valueType === 'boolean') return value === true || value === 'true'
  if (valueType === 'number' || valueType === 'duration') return numericRuleValue(value)
  if (valueType === 'enum' && typeof value === 'string') {
    try {
      return JSON.parse(value)
    } catch {
      return value
    }
  }
  return value
}

export function defaultRuleValue(valueType) {
  if (valueType === 'boolean') return true
  if (valueType === 'number' || valueType === 'duration') return null
  return ''
}

export function isValidRuleValue(value, valueType) {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === ''))
    return false
  if (valueType === 'boolean')
    return typeof value === 'boolean' || value === 'true' || value === 'false'
  if (valueType === 'number')
    return Number.isFinite(numericRuleValue(value)) && numericRuleValue(value) >= 0
  if (valueType === 'duration')
    return Number.isInteger(numericRuleValue(value)) && numericRuleValue(value) > 0
  if (valueType === 'enum') return typeof value === 'string' && value.trim() !== ''
  return false
}

export function isValidAccessPriority(value) {
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === ''))
    return false
  const priority = numericRuleValue(value)
  return Number.isInteger(priority) && priority >= 0 && priority <= 2147483647
}

function numericRuleValue(value) {
  if (typeof value === 'number') return value
  if (typeof value === 'string' && value.trim() !== '') return Number(value)
  return Number.NaN
}

function currencyFractionDigits(currency) {
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) return null
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
      .maximumFractionDigits
  } catch {
    return null
  }
}

export function decimalSeparatorForLocale(locale) {
  try {
    return (
      new Intl.NumberFormat(locale, {
        useGrouping: false,
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      })
        .formatToParts(1.1)
        .find((part) => part.type === 'decimal')?.value || '.'
    )
  } catch {
    return '.'
  }
}

export function currencyUnitName(currency, locale) {
  if (currencyFractionDigits(currency) === null) return null
  try {
    return (
      new Intl.NumberFormat(locale, {
        style: 'currency',
        currency,
        currencyDisplay: 'name',
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      })
        .formatToParts(2)
        .find((part) => part.type === 'currency')?.value || null
    )
  } catch {
    return null
  }
}

export function formatMinorAmountForInput(amountMinor, currency, decimalSeparator) {
  const fractionDigits = currencyFractionDigits(currency)
  if (
    fractionDigits === null ||
    !Number.isSafeInteger(amountMinor) ||
    amountMinor < 0 ||
    typeof decimalSeparator !== 'string' ||
    decimalSeparator.length === 0
  ) {
    return null
  }

  const amount = BigInt(amountMinor)
  const scale = 10n ** BigInt(fractionDigits)
  const whole = (amount / scale).toString()
  if (fractionDigits === 0) return whole

  const fraction = (amount % scale).toString().padStart(fractionDigits, '0')
  return `${whole}${decimalSeparator}${fraction}`
}

export function parseMajorAmountToMinor(input, currency, decimalSeparator) {
  const fractionDigits = currencyFractionDigits(currency)
  if (fractionDigits === null) return { valid: false, reason: 'currency' }
  if (typeof input !== 'string' || input.length === 0) return { valid: false, reason: 'empty' }
  if (typeof decimalSeparator !== 'string' || decimalSeparator.length === 0)
    return { valid: false, reason: 'format' }

  if (decimalSeparator !== '.' && input.includes('.') && !input.includes(decimalSeparator)) {
    decimalSeparator = '.'
  }
  const separatorIndex = input.indexOf(decimalSeparator)
  let integerPart = input
  let fractionPart = ''
  if (separatorIndex !== -1) {
    if (input.indexOf(decimalSeparator, separatorIndex + decimalSeparator.length) !== -1) {
      return { valid: false, reason: 'format' }
    }
    if (fractionDigits === 0) return { valid: false, reason: 'precision' }
    integerPart = input.slice(0, separatorIndex)
    fractionPart = input.slice(separatorIndex + decimalSeparator.length)
    if (!/^\d+$/.test(fractionPart)) return { valid: false, reason: 'format' }
    if (fractionPart.length > fractionDigits) return { valid: false, reason: 'precision' }
  }
  if (!/^\d+$/.test(integerPart)) return { valid: false, reason: 'format' }

  const whole = integerPart.replace(/^0+(?=\d)/, '')
  if (whole.length > 16) return { valid: false, reason: 'range' }

  const minorDigits = `${whole}${fractionPart.padEnd(fractionDigits, '0')}`.replace(/^0+(?=\d)/, '')
  const amountMinor = BigInt(minorDigits)
  if (amountMinor > BigInt(Number.MAX_SAFE_INTEGER)) return { valid: false, reason: 'range' }

  return { valid: true, amountMinor: Number(amountMinor) }
}

export function suggestedPriceMinor(amountMinor, rate, targetCurrency) {
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return null
  if (!/^\d{1,5}(?:[.,]\d{1,6})?$/.test(rate)) return null
  const [whole, fraction = ''] = rate.split(/[.,]/)
  const scaledRate = BigInt(whole + fraction)
  if (scaledRate === 0n) return null
  const scale = 10n ** BigInt(fraction.length)
  const amount = BigInt(amountMinor)
  const numerator = targetCurrency === 'PEN' ? amount * scaledRate : amount * scale
  const divisor = targetCurrency === 'PEN' ? scale : scaledRate
  const result = (numerator * 2n + divisor) / (divisor * 2n)
  return result <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(result) : null
}

export const adminRuleCatalogService = {
  features: () => api(`${root}/features`),
  saveFeature: (id, body) =>
    api(`${root}/features${id ? '/' + id : ''}`, {
      method: id ? 'PUT' : 'POST',
      body: editableFeaturePayload(body),
    }),
  deleteFeature: (id) => api(`${root}/features/${id}`, { method: 'DELETE' }),

  featureSets: () => api(`${root}/feature-sets`),
  saveFeatureSet: (id, body) =>
    api(`${root}/feature-sets${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body }),
  deleteFeatureSet: (id) => api(`${root}/feature-sets/${id}`, { method: 'DELETE' }),
  setFeatureSetRule: (setId, featureId, value) =>
    api(`${root}/feature-sets/${setId}/rules/${featureId}`, { method: 'PUT', body: { value } }),
  removeFeatureSetRule: (setId, featureId) =>
    api(`${root}/feature-sets/${setId}/rules/${featureId}`, { method: 'DELETE' }),

  plans: () => api(`${root}/plans`),
  savePlan: (id, body) =>
    api(`${root}/plans${id ? '/' + id : ''}`, { method: id ? 'PUT' : 'POST', body }),
  previewPlan: (id) => api(`${root}/plans/${id}/preview`),
  assignFeatureSet: (planId, setId, sortOrder) =>
    api(`${root}/plans/${planId}/feature-sets/${setId}`, {
      method: 'PUT',
      body: { sort_order: sortOrder },
    }),
  unassignFeatureSet: (planId, setId) =>
    api(`${root}/plans/${planId}/feature-sets/${setId}`, { method: 'DELETE' }),
  setPlanFeature: (planId, featureId, operation, value) =>
    api(`${root}/plans/${planId}/features/${featureId}`, {
      method: 'PUT',
      body: { operation, ...(operation === 'set' ? { value } : {}) },
    }),

  prices: (planId) => api(`${root}/plans/${planId}/prices`),
  savePrice: (planId, priceId, body) =>
    api(`${root}/plans/${planId}/prices${priceId ? '/' + priceId : ''}`, {
      method: priceId ? 'PUT' : 'POST',
      body,
    }),
  changePrice: (planId, priceId, body) =>
    api(`${root}/plans/${planId}/prices/${priceId}/change`, {
      method: 'POST',
      body,
    }),
}
