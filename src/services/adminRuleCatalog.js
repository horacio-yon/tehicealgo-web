import { api } from './api.js'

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
}
