function readHttpsUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return ''

  try {
    const url = new URL(value.trim())
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

function readEmail(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  const email = value.trim()
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : ''
}

function readPhone(value) {
  if (typeof value !== 'string' || !value.trim()) return ''
  const phone = value.trim()
  return /^[+\d][\d().\s-]{4,30}$/.test(phone) ? phone : ''
}

const environment = import.meta.env || {}

export const publicFooterConfig = Object.freeze({
  email: readEmail(environment.VITE_BRAND_CONTACT_EMAIL),
  phone: readPhone(environment.VITE_BRAND_CONTACT_PHONE) || '+51 934 717 356',
  developerChannel: readHttpsUrl(environment.VITE_DEVELOPER_CHANNEL_URL),
  social: Object.freeze({
    instagram: readHttpsUrl(environment.VITE_BRAND_INSTAGRAM_URL),
    tiktok: readHttpsUrl(environment.VITE_BRAND_TIKTOK_URL),
    youtube: readHttpsUrl(environment.VITE_BRAND_YOUTUBE_URL),
    facebook: readHttpsUrl(environment.VITE_BRAND_FACEBOOK_URL),
  }),
})
