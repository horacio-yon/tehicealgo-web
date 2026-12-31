export function templateMetadata(template, language) {
  const select = (field) => {
    const translated = template?.[field + '_en']
    return language === 'en' && typeof translated === 'string' && translated.trim()
      ? translated
      : template?.[field] || ''
  }
  return { name: select('name'), description: select('description') }
}
