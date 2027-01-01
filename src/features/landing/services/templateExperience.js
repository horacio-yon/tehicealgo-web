export function templateExperienceState({ loading, error, plans }) {
  if (loading) return 'loading'
  if (error) return 'error'
  if (!Array.isArray(plans) || plans.length === 0) return 'empty'
  return 'ready'
}

export function templateExperienceSections(experience, selectedPlanKey) {
  const templateFeatures = Array.isArray(experience?.template_features)
    ? experience.template_features
    : []
  const plans = Array.isArray(experience?.plans) ? experience.plans : []
  const selectedPlan = plans.find((plan) => plan.key === selectedPlanKey) || null

  return {
    templateFeatures,
    selectedPlan,
    planBenefits: Array.isArray(selectedPlan?.rules) ? selectedPlan.rules : [],
    hasPublicPlans: plans.length > 0,
  }
}

export function templateExperienceRuleState(rule) {
  return rule?.included === false ? 'unavailable' : 'included'
}

export function templateExperienceValue(rule, locale, translate) {
  if (templateExperienceRuleState(rule) === 'unavailable') {
    if (rule?.availability === 'excluded_by_plan') return translate('Not included in this plan')
    if (rule?.availability === 'unsupported_by_template')
      return translate('Not supported by this template')
    return translate('Not available for this experience')
  }
  if (rule?.value_type === 'boolean') return translate('Included')

  if (rule?.key === 'page_lifetime_mode') {
    const lifetimeLabels = {
      hours: 'For a limited time',
      plan_period: 'While the plan is active',
      permanent: 'Permanent',
    }
    return lifetimeLabels[rule.value]
      ? translate(lifetimeLabels[rule.value])
      : translate('Not available for this experience')
  }

  const formatter = new Intl.NumberFormat(locale === 'es' ? 'es-PE' : 'en-US', {
    maximumFractionDigits: 2,
  })
  if (typeof rule?.value === 'number') {
    const display = formatter.format(rule.value)
    if (rule.key === 'max_images') {
      return `${display} ${translate(rule.value === 1 ? 'image' : 'images')}`
    }
    if (rule.key === 'max_projects') {
      return `${display} ${translate(rule.value === 1 ? 'project' : 'projects')}`
    }
    if (rule.key === 'max_image_upload_kilobytes') {
      return `${formatter.format(rule.value / 1024)} ${translate('MiB per uploaded image')}`
    }
    if (rule.key === 'max_processed_image_bytes') {
      return `${formatter.format(rule.value / (1024 * 1024))} ${translate('MiB after processing')}`
    }
    if (rule.key === 'max_project_bytes') {
      return `${formatter.format(rule.value / (1024 * 1024))} ${translate('MiB per project')}`
    }
    if (rule.key === 'page_lifetime_value') {
      if (rule.value > 0 && rule.value % 24 === 0) {
        const days = rule.value / 24
        return `${formatter.format(days)} ${translate(days === 1 ? 'day' : 'days')}`
      }
      return `${display} ${translate(rule.value === 1 ? 'hour' : 'hours')}`
    }
    if (rule.key === 'monthly_page_quota') {
      return `${display} ${translate(rule.value === 1 ? 'page per month' : 'pages per month')}`
    }
    if (rule.key === 'code_discount_percent') {
      return `${display}%`
    }
    if (rule.value_type === 'duration') {
      return `${display} ${translate(rule.value === 1 ? 'hour' : 'hours')}`
    }
    return display
  }

  if (rule?.value_type === 'enum') return translate('Not available for this experience')

  return String(rule?.value ?? '')
}

export function templateGiftIncludedBenefits(offers, locale, translate) {
  const quoteOffers = Array.isArray(offers)
    ? offers.filter((offer) => offer && typeof offer === 'object')
    : []
  if (!quoteOffers.length) return []

  const duplicateKeys = new Set([
    'customize',
    'publish',
    'download',
    'page_duration_package',
    'page_lifetime_mode',
    'page_lifetime_value',
    'permanent_publications',
  ])
  const snapshots = quoteOffers.map((offer) =>
    Array.isArray(offer.included_benefit_snapshot) ? offer.included_benefit_snapshot : [],
  )
  const included = snapshots[0].filter((benefit) => {
    if (
      !benefit ||
      benefit.assignment_type !== 'included' ||
      typeof benefit.key !== 'string' ||
      duplicateKeys.has(benefit.key)
    )
      return false

    const hasPositiveValue =
      (benefit.value_type === 'boolean' && benefit.value === true) ||
      (['number', 'duration'].includes(benefit.value_type) &&
        typeof benefit.value === 'number' &&
        Number.isFinite(benefit.value) &&
        benefit.value > 0)
    if (!hasPositiveValue) return false

    return snapshots.every((snapshot) =>
      snapshot.some(
        (candidate) =>
          candidate?.assignment_type === 'included' &&
          candidate.key === benefit.key &&
          JSON.stringify(candidate.value) === JSON.stringify(benefit.value),
      ),
    )
  })

  const seenKeys = new Set()
  const features = included.flatMap((benefit) => {
    if (seenKeys.has(benefit.key)) return []

    const label =
      benefit.key === 'music_enabled'
        ? translate('gift.detail.includes.customMusic')
        : locale === 'en'
          ? benefit.label_en || benefit.label
          : benefit.label || benefit.label_en
    if (typeof label !== 'string' || !label.trim()) return []
    seenKeys.add(benefit.key)

    return [
      {
        key: benefit.key,
        label: label.trim(),
        detail: ['number', 'duration'].includes(benefit.value_type)
          ? templateExperienceValue(benefit, locale, translate)
          : '',
      },
    ]
  })

  const hasPermanentPackage = quoteOffers.every((offer) => {
    const selectedIds = new Set(
      (Array.isArray(offer.selected_addon_product_ids) ? offer.selected_addon_product_ids : [])
        .map(Number)
        .filter(Number.isSafeInteger),
    )
    return (
      Array.isArray(offer.selected_addon_snapshot) &&
      offer.selected_addon_snapshot.some((benefit) => {
        const productId = Number(benefit?.optional_product_id)
        return (
          benefit?.assignment_type === 'optional' &&
          Number.isSafeInteger(productId) &&
          selectedIds.has(productId) &&
          benefit.optional_product?.product_type === 'page_package' &&
          benefit.optional_product?.is_permanent === true
        )
      })
    )
  })
  if (hasPermanentPackage) {
    features.push({
      key: 'permanent-page',
      label: translate('gift.detail.includes.permanentPage'),
      detail: '',
    })
  }

  return features
}

export function templateDescriptionSegments(value) {
  const text = typeof value === 'string' ? value : ''
  const emphasis = /(?<![\\*])\*\*([^*\n]+)\*\*(?![\\*])|(?<![\\*])\*([^*\n]+)\*(?![\\*])/g
  const segments = []
  let cursor = 0

  for (const match of text.matchAll(emphasis)) {
    const index = match.index ?? cursor
    if (index > cursor) segments.push({ type: 'text', text: text.slice(cursor, index) })
    segments.push({
      type: match[1] ? 'strong' : 'em',
      text: match[1] || match[2],
    })
    cursor = index + match[0].length
  }

  if (cursor < text.length) segments.push({ type: 'text', text: text.slice(cursor) })
  return segments
}
