import { api } from './api.js'
export const adminService = {
  list: (kind, query) => api('/api/v1/admin/' + kind + '?' + new URLSearchParams(query)),
  save: (kind, id, body) => api('/api/v1/admin/' + kind + (id ? '/' + id : ''), { method: id ? 'PUT' : 'POST', body }),
  remove: (kind, id) => api('/api/v1/admin/' + kind + '/' + id, { method: 'DELETE' }),
  duplicate: id => api('/api/v1/admin/templates/' + id + '/duplicate', { method: 'POST' }),
  overview: () => api('/api/v1/admin/overview'),
  versions: id => api('/api/v1/admin/templates/' + id + '/versions'),
  uploadVersion: (id, body) => api('/api/v1/admin/templates/' + id + '/versions', { method: 'POST', body }),
  regenerateThumbnail: id => api('/api/v1/admin/templates/' + id + '/thumbnail', { method: 'POST' }),
}
