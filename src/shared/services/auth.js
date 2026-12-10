import { api } from '@/core/api.js'

const prefix = '/api/v1/auth'
export const authService = {
  me: () => api(`${prefix}/me`),
  login: (body) => api(`${prefix}/login`, { method: 'POST', body }),
  register: (body) => api(`${prefix}/register`, { method: 'POST', body }),
  logout: () => api(`${prefix}/logout`, { method: 'POST' }),
  forgotPassword: (body) => api(`${prefix}/forgot-password`, { method: 'POST', body }),
  resetPassword: (body) => api(`${prefix}/reset-password`, { method: 'POST', body }),
  emailVerificationStatus: () => api(`${prefix}/email/verification/status`),
  sendEmailVerificationCode: () => api(`${prefix}/email/verification/send`, { method: 'POST' }),
  verifyEmailCode: (body) => api(`${prefix}/email/verification/verify`, { method: 'POST', body }),
  changeEmail: (body) => api(`${prefix}/email/change`, { method: 'POST', body }),
}
