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
  if (Number.isSafeInteger(price?.amount_minor) && price.amount_minor === 0) {
    const symbol = { PEN: 'S/', USD: 'US$' }[price.currency]
    if (symbol)
      return `${symbol} ${new Intl.NumberFormat(locale === 'es' ? 'es-PE' : 'en-US').format(0)}`
  }

  return formatPrice(price, locale === 'es' ? 'es-PE' : 'en-US')
}

export function planBenefitIncluded(benefit) {
  if (benefit?.value_type === 'boolean') {
    return benefit.included !== false && benefit.value === true
  }

  if (['number', 'duration'].includes(benefit?.value_type)) {
    const numericValue = Number(benefit.value)
    if (Number.isFinite(numericValue) && numericValue <= 0) return false
  }

  return benefit?.included !== false && benefit?.value !== null && benefit?.value !== undefined
}

export function planPeriodLabel(price, _locale, translate) {
  if (!Number.isInteger(price?.period_days) || price.period_days <= 0) return ''

  const number = new Intl.NumberFormat(_locale === 'es' ? 'es-PE' : 'en-US').format(
    price.period_days,
  )
  const unit = translate(price.period_days === 1 ? 'day' : 'days')
  return translate('For {period}', { period: `${number} ${unit}` })
}

export function planBillingModeLabel(mode, translate) {
  const labels = {
    prepaid_pass: 'Prepaid pass',
    auto_renew: 'Auto-renewing subscription',
    one_time: 'One-time payment',
  }
  return translate(labels[mode] || mode || 'Billing mode unavailable')
}

function numberText(value, locale) {
  return new Intl.NumberFormat(locale === 'es' ? 'es-PE' : 'en-US', {
    maximumFractionDigits: 2,
  }).format(Number(value))
}

function quantityUnit(key, value) {
  const singular = Number(value) === 1
  const units = {
    max_active_pages: singular ? 'active page' : 'active pages',
    max_images: singular ? 'image per page' : 'images per page',
    max_custom_subdomains: singular ? 'custom subdomain' : 'custom subdomains',
    max_music_files: singular ? 'music file per page' : 'music files per page',
    premium_templates_quota: singular
      ? 'premium template per period'
      : 'premium templates per period',
  }
  return units[key] || null
}

function localizedBenefitLabel(benefit, locale) {
  return (locale === 'en' ? benefit?.label_en : benefit?.label) || benefit?.label || ''
}

function benefitText(benefit, locale, translate, allBenefits) {
  if (benefit.key === 'remove_watermark') {
    return planBenefitIncluded(benefit)
      ? localizedBenefitLabel(benefit, locale)
      : translate('Published with a watermark')
  }

  if (benefit.value_type === 'boolean') {
    return localizedBenefitLabel(benefit, locale)
  }

  if (benefit.key === 'page_lifetime_value') {
    const duration = templateExperienceValue(benefit, locale, translate)
    return translate('Published for {duration}', { duration })
  }

  if (benefit.key === 'page_lifetime_mode') {
    if (benefit.value === 'permanent') {
      const permanent = allBenefits.find((item) => item.key === 'permanent_publications')
      return planBenefitIncluded(permanent) ? '' : translate('Permanent publication')
    }
    if (benefit.value === 'plan_period') return translate('Published while the plan is active')
  }

  if (benefit.key === 'max_music_size_mb') {
    const size = `${numberText(benefit.value, locale)} MB`
    return translate('Music files up to {size}', { size })
  }

  const unit = quantityUnit(benefit.key, benefit.value)
  if (unit) {
    const value = numberText(benefit.value, locale)
    const quantity = `${value} ${translate(unit)}`
    return benefit.value_scope === 'plan_maximum'
      ? translate('Up to {benefit}', { benefit: quantity })
      : quantity
  }

  const value = templateExperienceValue(benefit, locale, translate)
  const label = localizedBenefitLabel(benefit, locale)
  const summary = label
    ? `${value} ${label.toLocaleLowerCase(locale === 'es' ? 'es-PE' : 'en-US')}`
    : value
  return benefit.value_scope === 'plan_maximum'
    ? translate('Up to {benefit}', { benefit: summary })
    : summary
}

export function planBenefitItems(plan, locale, translate) {
  const benefits = Array.isArray(plan?.benefits) ? plan.benefits : []
  const musicFiles = benefits.find((benefit) => benefit.key === 'max_music_files')
  const musicSize = benefits.find((benefit) => benefit.key === 'max_music_size_mb')
  const musicEnabled = benefits.find((benefit) => benefit.key === 'music_enabled')
  const combineMusic =
    planBenefitIncluded(musicEnabled) &&
    planBenefitIncluded(musicFiles) &&
    planBenefitIncluded(musicSize)

  const items = []
  for (const benefit of benefits) {
    if (
      combineMusic &&
      ['music_enabled', 'max_music_files', 'max_music_size_mb'].includes(benefit.key)
    ) {
      if (benefit.key === 'max_music_files') {
        const size = `${numberText(musicSize.value, locale)} MB`
        const files = numberText(musicFiles.value, locale)
        const musicKey =
          Number(musicFiles.value) === 1
            ? 'Music: {files} file up to {size}'
            : 'Music: {files} files up to {size}'
        items.push({
          key: 'music',
          icon: musicEnabled.icon || musicFiles.icon,
          text: translate(musicKey, {
            files,
            size,
          }),
          restriction: false,
        })
      }
      continue
    }

    const included = planBenefitIncluded(benefit)
    if (!included && benefit.key !== 'remove_watermark') continue

    const text = benefitText(benefit, locale, translate, benefits)
    if (!text) continue

    items.push({
      key: benefit.key,
      icon: benefit.icon,
      text,
      restriction: benefit.key === 'remove_watermark' && !included,
    })
  }

  return items
}

export function planBenefitValue(benefit, locale, translate) {
  if (!planBenefitIncluded(benefit)) return ''
  return templateExperienceValue({ ...benefit, included: true }, locale, translate)
}
