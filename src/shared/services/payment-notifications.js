import { api } from '@/core/api.js'

function basePath(admin) {
  return admin ? '/api/v1/admin/payment-notifications' : '/api/v1/account/notifications'
}

export const paymentNotificationService = {
  list({ admin = false, page = 1, perPage = 20 } = {}) {
    const query = new URLSearchParams({ page: String(page), per_page: String(perPage) })
    return api(`${basePath(admin)}?${query}`, { cache: 'no-store' })
  },
  markRead(id, admin = false) {
    return api(`${basePath(admin)}/${encodeURIComponent(id)}/read`, { method: 'PATCH' })
  },
  markAllRead(admin = false) {
    return api(`${basePath(admin)}/read-all`, { method: 'POST' })
  },
}
