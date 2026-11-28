import { formatPrice } from '@/shared/services/catalog.js'
import { templateExperienceValue } from './templateExperience.js'

export function planPricingState({ loading, error, available, plans }) {
  if (loading) return 'loading'
  if (error) return 'error'
  if (available === false) return 'unavailable'
  if (!Array.isArray(plans) || plans.length === 0) return 'empty'
  return 'ready'
}

export function planPriceState(plan) {
  if (Array.isArray(plan?.prices) && plan.prices.length > 0) return 'confirmed'
  return plan?.price_state === 'free_reference' ? 'free_reference' : 'pending'
}

export function planPriceValue(price, locale) {
  return formatPrice(price, locale === 'es' ? 'es-PE' : 'en-US')
}

export function planPeriodLabel(price, locale, translate) {
  if (!Number.isInteger(price?.period_days) || price.period_days <= 0) return ''

  const number = new Intl.NumberFormat(locale === 'es' ? 'es-PE' : 'en-US').format(
    price.period_days,
  )
  const unit = translate(price.period_days === 1 ? 'day' : 'days')
  return `${translate('Period')}: ${number} ${unit}`
}

export function planBillingModeLabel(mode, translate) {
  const labels = {
    prepaid_pass: 'Prepaid pass',
    auto_renew: 'Auto-renewing subscription',
    one_time: 'One-time payment',
  }
  return translate(labels[mode] || mode || 'Billing mode unavailable')
}

export function planBenefitValue(benefit, locale, translate) {
  if (benefit?.value_type === 'boolean') {
    return benefit.requires_template_capability
      ? translate('On supported templates')
      : translate('Included')
  }

  const value = templateExperienceValue({ ...benefit, included: true }, locale, translate)
  if (benefit?.value_scope === 'plan_maximum') return `${translate('Up to')} ${value}`
  if (benefit?.requires_template_capability)
    return `${value} · ${translate('On supported templates')}`

  return value
}
