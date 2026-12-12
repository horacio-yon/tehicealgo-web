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
