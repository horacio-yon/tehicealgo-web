import { templatePresentationMedia } from './templatePresentationMedia.js'
import { api, apiUrl, downloadFile } from '@/core/api.js'
const prefix = '/api/v1/account'
const query = (filters) =>
  new URLSearchParams(
    Object.entries(filters).filter(
      ([, value]) => value !== null && value !== undefined && value !== '',
    ),
  ).toString()
export const workspaceService = {
  overview: () => api(prefix + '/overview'),
  templates: (filters) => api(prefix + '/templates?' + query(filters)),
  projects: (filters) => api(prefix + '/projects?' + query(filters)),
  create: (template) =>
    api(prefix + '/templates/' + template.id + '/projects', {
      method: 'POST',
      body: { name: template.name },
    }),
  project: (id) => api(prefix + '/projects/' + id),
  musicAddon: (id) => api(prefix + '/projects/' + id + '/music-addon'),
  projectAddons: (id) => api(prefix + '/projects/' + id + '/addons'),
  save: (id, body) => api(prefix + '/projects/' + id, { method: 'PUT', body }),
  uploadImage: (id, file) => {
    const body = new FormData()
    body.append('image', file)
    return api(prefix + '/projects/' + id + '/images', { method: 'POST', body })
  },
  uploadAudio: (id, file, rightsAccepted, onUploadProgress) => {
    const body = new FormData()
    body.append('audio', file)
    body.append('rights_accepted', rightsAccepted ? '1' : '0')
    return api(prefix + '/projects/' + id + '/audio', {
      method: 'POST',
      body,
      onUploadProgress,
    })
  },
  deleteAudio: (id) => api(prefix + '/projects/' + id + '/audio', { method: 'DELETE' }),
  projectAudioUrl: (id) => apiUrl(prefix + '/projects/' + id + '/audio'),
  previewTemplate: (id) => api(prefix + '/templates/' + id + '/preview', { method: 'POST' }),
  previewProject: (id, body) =>
    api(prefix + '/projects/' + id + '/preview', { method: 'POST', body }),
  previewLatestProject: (id, body) =>
    api(prefix + '/projects/' + id + '/preview?target=latest', { method: 'POST', body }),
  upgradeProjectVersion: (id, body) =>
    api(prefix + '/projects/' + id + '/upgrade-version', { method: 'POST', body }),
  publish: (id, body) => api(prefix + '/projects/' + id + '/publication', { method: 'PUT', body }),
  unpublish: (id) => api(prefix + '/projects/' + id + '/publication', { method: 'DELETE' }),
  activity: (kind, page, templateId = null) =>
    api(
      prefix +
        '/' +
        kind +
        '?' +
        query({ page, template_id: kind === 'purchases' ? templateId : null }),
    ),
  paymentAttempts: () => api(prefix + '/payment-attempts'),
  download: (kind, id) => downloadFile(prefix + '/' + kind + '/' + id + '/download'),
}
export function workspaceTemplatePreviewMode(item, project = false, locale = 'es') {
  if (project || item?.is_premium !== true || item.rights?.preview === true) return 'interactive'
  return templatePresentationMedia(item, locale).preview_video_url ? 'video' : 'cover'
}

export function isolatedPreviewUrl(value, expectedOrigin, appOrigin = globalThis.location?.origin) {
  const url = new URL(value)
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.origin !== expectedOrigin ||
    url.username ||
    url.password ||
    !/^\/preview\/[a-zA-Z0-9]{64}\//.test(url.pathname) ||
    (appOrigin && url.hostname === new URL(appOrigin).hostname)
  )
    throw new Error('The preview origin is unsafe.')
  if (typeof document !== 'undefined') {
    let policy = document.querySelector('meta[data-preview-origin]')
    if (policy && policy.dataset.previewOrigin !== expectedOrigin)
      throw new Error('The preview origin changed. Reload the page.')
    if (!policy) {
      policy = document.createElement('meta')
      policy.httpEquiv = 'Content-Security-Policy'
      policy.content = 'frame-src ' + expectedOrigin + "; object-src 'none'"
      policy.dataset.previewOrigin = expectedOrigin
      document.head.append(policy)
    }
  }
  return url.href
}
