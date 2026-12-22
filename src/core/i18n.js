import { createI18n } from 'vue-i18n'
import es from './locales/es.json' with { type: 'json' }
import en from './locales/en.json' with { type: 'json' }

export const messages = { es, en }
export function readPreference(key, fallback) {
  try {
    return globalThis.localStorage?.getItem(key) || fallback
  } catch {
    return fallback
  }
}
const initialLocale = readPreference('manage-template.locale', 'es')
export const i18n = createI18n({
  legacy: false,
  locale: Object.hasOwn(messages, initialLocale) ? initialLocale : 'es',
  fallbackLocale: 'en',
  messages,
  missingWarn: false,
  fallbackWarn: false,
  messageResolver: (dictionary, key) => dictionary?.[key] ?? null,
})
const locale = i18n.global.locale
export function translate(key, languageOrCount = locale.value, count) {
  if (!key) return ''
  const language = typeof languageOrCount === 'string' ? languageOrCount : locale.value
  const pluralCount = typeof languageOrCount === 'number' ? languageOrCount : count
  const named = languageOrCount && typeof languageOrCount === 'object' ? languageOrCount : {}
  const unsupportedArchiveExtension = key.match(
    /^The archive contains an unsupported extension: ([a-z0-9]{1,10}|none|other)\.$/,
  )
  if (unsupportedArchiveExtension) {
    return i18n.global.t(
      'The archive contains an unsupported extension: {extension}.',
      { extension: unsupportedArchiveExtension[1] },
      { locale: language },
    )
  }
  if (language === 'es') {
    const fields = {
      name: 'nombre',
      email: 'correo electrónico',
      password: 'contraseña',
      password_confirmation: 'confirmación de contraseña',
      q: 'búsqueda',
      category: 'categoría',
      tags: 'etiquetas',
      page: 'página',
      per_page: 'cantidad por página',
    }
    const required = key.match(/^The (.+) field is required\.$/)
    const adminFields = {
      slug: 'identificador',
      description: 'descripción',
      category_id: 'categoría',
      tag_ids: 'etiquetas',
      price_currency: 'moneda',
      price_amount_minor: 'precio',
      status: 'estado',
      is_premium: 'premium',
      image: 'imagen',
      archive: 'archivo ZIP',
      entrypoint: 'HTML de entrada',
      editable_schema: 'configuración editable',
      expected_revision: 'revisión esperada',
      overrides: 'propiedades',
      subdomain: 'subdominio',
    }
    Object.assign(fields, adminFields)
    if (required) return `El campo ${fields[required[1]] || required[1]} es obligatorio.`
    const taken = key.match(/^The (.+) field has already been taken\.$/)
    if (taken) return `El campo ${fields[taken[1]] || taken[1]} ya está en uso.`
    const format = key.match(/^The (.+) field format is invalid\.$/)
    if (format) return `El formato del campo ${fields[format[1]] || format[1]} no es válido.`
    const maximum = key.match(/^The (.+) field must not be greater than (\d+) characters\.$/)
    if (maximum)
      return `El campo ${fields[maximum[1]] || maximum[1]} no debe superar ${maximum[2]} caracteres.`
    const fileSize = key.match(/^The (.+) field must not be greater than (\d+) kilobytes\.$/)
    if (fileSize)
      return `El archivo ${fields[fileSize[1]] || fileSize[1]} no debe superar ${fileSize[2]} KB.`
    const selected = key.match(/^The selected (.+) is invalid\.$/)
    if (selected)
      return `El valor seleccionado para ${fields[selected[1]] || selected[1]} no es válido.`
    if (key === 'The image field must be an image.') return 'El archivo debe ser una imagen válida.'
    if (key === 'The image field has invalid image dimensions.')
      return 'La imagen no debe superar 3000 × 3000 píxeles.'
    const minimum = key.match(/^The (.+) field must be at least (\d+) characters\.$/)
    if (minimum)
      return `El campo ${fields[minimum[1]] || minimum[1]} debe tener al menos ${minimum[2]} caracteres.`
    if (key === 'The email field must be a valid email address.')
      return 'Introduce un correo electrónico válido.'
    if (key === 'The password field confirmation does not match.')
      return 'Las contraseñas no coinciden.'
    if (
      key === 'The email has already been taken.' ||
      key === 'The email field has already been taken.'
    )
      return 'Este correo electrónico ya está registrado.'
  }
  if (!Object.hasOwn(messages[language] || {}, key) && !Object.hasOwn(messages.en, key)) {
    return key
  }

  return pluralCount === undefined
    ? i18n.global.t(key, named, { locale: language })
    : i18n.global.t(key, pluralCount, { locale: language })
}
export function setLocale(language) {
  if (!Object.hasOwn(messages, language)) return
  locale.value = language
  try {
    globalThis.localStorage?.setItem('manage-template.locale', language)
  } catch {
    /* Storage can be unavailable in private contexts. */
  }
  if (typeof document !== 'undefined') document.documentElement.lang = language
}
if (typeof document !== 'undefined') document.documentElement.lang = locale.value
export function useLocale() {
  return { locale, setLocale, t: translate }
}
