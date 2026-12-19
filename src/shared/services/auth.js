import { api, apiUrl } from '@/core/api.js'

const prefix = '/api/v1/auth'
const accountPrefix = '/api/v1/account'
export function safeLocalAuthRedirect(value, origin = globalThis.location?.origin) {
  if (
    typeof value !== 'string' ||
    !origin ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    value.includes('\\') ||
    Array.from(value).some((character) => {
      const code = character.charCodeAt(0)
      return code <= 0x20 || code === 0x7f
    }) ||
    /%(?:2f|5c)/i.test(value)
  )
    return null

  try {
    const base = new URL(origin)
    const target = new URL(value, base.origin)
    if (target.origin !== base.origin) return null
    return target.pathname + target.search + target.hash
  } catch {
    return null
  }
}

export const authService = {
  me: () => api(`${accountPrefix}/me`),
  login: (body) => api(`${prefix}/login`, { method: 'POST', body }),
  register: (body) => api(`${prefix}/register`, { method: 'POST', body }),
  googleRedirectUrl: (redirect) => {
    const url = apiUrl(`${prefix}/google/redirect`)
    return redirect ? `${url}?${new URLSearchParams({ redirect }).toString()}` : url
  },
  googleLink: () => api(`${accountPrefix}/google/link`, { method: 'POST' }),
  sendGoogleLinkEmailCode: () => api(`${accountPrefix}/google/link/email-code`, { method: 'POST' }),
  verifyGoogleLinkEmailCode: (body) =>
    api(`${accountPrefix}/google/link/email-code/verify`, { method: 'POST', body }),
  logout: () => api(`${prefix}/logout`, { method: 'POST' }),
  forgotPassword: (body) => api(`${prefix}/forgot-password`, { method: 'POST', body }),
  resetPassword: (body) => api(`${prefix}/reset-password`, { method: 'POST', body }),
  emailVerificationStatus: () => api(`${accountPrefix}/email/verification/status`),
  sendEmailVerificationCode: () =>
    api(`${accountPrefix}/email/verification/send`, { method: 'POST' }),
  verifyEmailCode: (body) =>
    api(`${accountPrefix}/email/verification/verify`, { method: 'POST', body }),
  changeEmail: (body) => api(`${accountPrefix}/email/change`, { method: 'POST', body }),
}
