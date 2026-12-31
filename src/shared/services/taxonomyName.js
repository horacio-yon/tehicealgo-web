export function taxonomyName(item, locale) {
  const english = typeof item?.name_en === 'string' ? item.name_en.trim() : ''
  return locale === 'en' && english ? english : item?.name?.trim() || ''
}
