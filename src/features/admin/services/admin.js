import { api } from '@/core/api.js'
export const adminService = {
  list: (kind, query) => api('/api/v1/admin/' + kind + '?' + new URLSearchParams(query)),
  save: (kind, id, body, options = {}) => {
    const path = '/api/v1/admin/' + kind + (id ? '/' + id : '')
    if (kind === 'templates' && options.previewVideoFile) {
      const multipart = new FormData()
      if (id) multipart.append('_method', 'PUT')
      multipart.append('template_data', JSON.stringify(body))
      multipart.append('preview_video', options.previewVideoFile, options.previewVideoFile.name)

      return api(path, {
        method: 'POST',
        body: multipart,
        onUploadProgress: options.onUploadProgress,
      })
    }

    const requestBody =
      kind === 'templates' && options.removePreviewVideo
        ? { ...body, remove_preview_video: true }
        : body

    return api(path, { method: id ? 'PUT' : 'POST', body: requestBody })
  },
  remove: (kind, id) => api('/api/v1/admin/' + kind + '/' + id, { method: 'DELETE' }),
  duplicate: (id) => api('/api/v1/admin/templates/' + id + '/duplicate', { method: 'POST' }),
  uploadCover: (id, body) =>
    api('/api/v1/admin/templates/' + id + '/cover', { method: 'POST', body }),
  removeCover: (id) => api('/api/v1/admin/templates/' + id + '/cover', { method: 'DELETE' }),
  testProjects: (templateId) => api('/api/v1/admin/templates/' + templateId + '/test-projects'),
  createTestProject: (templateId, body) =>
    api('/api/v1/admin/templates/' + templateId + '/test-projects', { method: 'POST', body }),
  deleteTestProject: (templateId, projectId) =>
    api('/api/v1/admin/templates/' + templateId + '/test-projects/' + projectId, {
      method: 'DELETE',
    }),
  users: (query) => api('/api/v1/admin/users?' + new URLSearchParams(query)),
  updateUserEmailVerification: (userId, body) =>
    api('/api/v1/admin/users/' + userId + '/email-verification', { method: 'PUT', body }),
  paymentAttempt: (uuid, productType) => {
    const query = new URLSearchParams()
    if (productType) query.set('product_type', productType)
    const suffix = query.size > 0 ? '?' + query.toString() : ''

    return api('/api/v1/admin/payment-attempts/' + encodeURIComponent(uuid) + suffix)
  },
  paymentAttempts: (query = {}) =>
    api('/api/v1/admin/payment-attempts?' + new URLSearchParams(query)),
  paymentReviewCases: (query = {}) =>
    api('/api/v1/admin/payment-review-cases?' + new URLSearchParams(query)),
  recheckPaymentReview: (uuid, body) =>
    api('/api/v1/admin/payment-review-cases/' + encodeURIComponent(uuid) + '/recheck', {
      method: 'POST',
      body,
    }),
  resolvePaymentReview: (uuid, body) =>
    api('/api/v1/admin/payment-review-cases/' + encodeURIComponent(uuid) + '/resolve', {
      method: 'POST',
      body,
    }),
  triagePaymentReviewNotification: (id, body) =>
    api('/api/v1/admin/payment-review-notifications/' + encodeURIComponent(id) + '/triage', {
      method: 'POST',
      body,
    }),
  purchases: (query = {}) => api('/api/v1/admin/purchases?' + new URLSearchParams(query)),
  userProjects: (userId, query) =>
    api('/api/v1/admin/users/' + userId + '/projects?' + new URLSearchParams(query)),
  userTemplateGrants: (userId, query = {}) =>
    api('/api/v1/admin/users/' + userId + '/template-grants?' + new URLSearchParams(query)),
  grantUserTemplate: (userId, body) =>
    api('/api/v1/admin/users/' + userId + '/template-grants', { method: 'POST', body }),
  revokeUserTemplateGrant: (userId, grantId) =>
    api('/api/v1/admin/users/' + userId + '/template-grants/' + grantId, { method: 'DELETE' }),
  deleteUserProject: (userId, projectId) =>
    api('/api/v1/admin/users/' + userId + '/projects/' + projectId, { method: 'DELETE' }),
  overview: () => api('/api/v1/admin/overview'),
  previewVideoConfig: () => api('/api/v1/admin/template-preview-video/config'),
  previewVideoStatus: (templateId) =>
    api('/api/v1/admin/templates/' + templateId + '/preview-video/status'),
  paymentProviderSettings: () => api('/api/v1/admin/payment-provider-settings'),
  templateBenefitOptions: () => api('/api/v1/admin/template-benefits'),
  updatePaymentProviderSettings: (body) =>
    api('/api/v1/admin/payment-provider-settings', { method: 'PUT', body }),
  versions: (id) => api('/api/v1/admin/templates/' + id + '/versions'),
  previewVersion: (id, body) =>
    api('/api/v1/admin/templates/' + id + '/versions/preview', { method: 'POST', body }),
  uploadVersion: (id, body) =>
    api('/api/v1/admin/templates/' + id + '/versions', { method: 'POST', body }),
  updateVersionSchema: (templateId, versionId, editableSchema) =>
    api('/api/v1/admin/templates/' + templateId + '/versions/' + versionId + '/editable-schema', {
      method: 'PUT',
      body: { editable_schema: editableSchema },
    }),
  restoreVersionSchema: (templateId, versionId) =>
    api(
      '/api/v1/admin/templates/' +
        templateId +
        '/versions/' +
        versionId +
        '/editable-schema/restore',
      { method: 'POST' },
    ),
  regenerateThumbnail: (id) =>
    api('/api/v1/admin/templates/' + id + '/thumbnail', { method: 'POST' }),
}
