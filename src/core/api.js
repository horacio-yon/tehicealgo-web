import { i18n } from './i18n.js'

export class ApiError extends Error {
  constructor(message, status, errors = {}, details = {}) {
    super(message)
    this.status = status
    this.errors = errors
    this.code = details.code || null
    this.retryAfterSeconds = Number(details.retry_after_seconds) || 0
    this.data = details.payload ?? null
  }
}

const baseUrl = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
export const apiUrl = (path) => baseUrl + path
function expiredSession(status) {
  if (status === 401 && typeof window !== 'undefined')
    window.dispatchEvent(new Event('manage-template:session-expired'))
}

function requestEmailVerification(action) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent('manage-template:email-verification-required', { detail: action }),
  )
}

function responseError(status, data, retryAfter, pendingAction) {
  expiredSession(status)
  if (status === 403 && data?.code === 'email_not_verified' && pendingAction) {
    requestEmailVerification(pendingAction)
  }

  return new ApiError(
    data?.message || 'The request could not be completed.',
    status,
    data?.errors,
    {
      code: data?.code,
      retry_after_seconds: Number(data?.retry_after_seconds) || Number(retryAfter) || 0,
      payload: data,
    },
  )
}

async function send(path, options = {}, pendingAction = null) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers: {
      Accept: 'application/json',
      'Accept-Language': i18n.global.locale.value,
      ...options.headers,
    },
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    throw responseError(response.status, data, response.headers.get('Retry-After'), pendingAction)
  }
  return data
}

function sendWithProgress(path, options, pendingAction, onUploadProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(options.method, `${baseUrl}${path}`)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    xhr.setRequestHeader('Accept-Language', i18n.global.locale.value)
    for (const [name, value] of Object.entries(options.headers || {})) {
      xhr.setRequestHeader(name, value)
    }
    xhr.upload.addEventListener('progress', (event) => {
      onUploadProgress(
        event.lengthComputable ? Math.round((event.loaded / event.total) * 100) : null,
      )
    })
    xhr.addEventListener('load', () => {
      const data =
        xhr.status === 204
          ? null
          : (() => {
              try {
                return JSON.parse(xhr.responseText)
              } catch {
                return null
              }
            })()
      if (xhr.status < 200 || xhr.status >= 300) {
        reject(responseError(xhr.status, data, xhr.getResponseHeader('Retry-After'), pendingAction))
        return
      }
      resolve(data)
    })
    xhr.addEventListener('error', () =>
      reject(new ApiError('The request could not be completed.', 0)),
    )
    xhr.addEventListener('abort', () => reject(new ApiError('The request was cancelled.', 0)))
    xhr.send(options.body)
  })
}

export async function api(
  path,
  {
    method = 'GET',
    body,
    cache: requestCache,
    headers: requestHeaders = {},
    onUploadProgress,
  } = {},
) {
  const headers = { ...requestHeaders }
  const multipart = typeof FormData !== 'undefined' && body instanceof FormData
  if (method !== 'GET') {
    await send('/sanctum/csrf-cookie')
    const cookie = document.cookie.split('; ').find((value) => value.startsWith('XSRF-TOKEN='))
    if (!cookie)
      throw new ApiError('The CSRF cookie is unavailable. Check the API and cookie domain.', 419)
    headers['X-XSRF-TOKEN'] = decodeURIComponent(cookie.slice('XSRF-TOKEN='.length))
    if (!multipart) headers['Content-Type'] = 'application/json'
  }
  const options = {
    method,
    headers,
    ...(requestCache ? { cache: requestCache } : {}),
    ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
  }
  const pendingAction = { path, method, body, transport: 'api' }

  if (multipart && typeof onUploadProgress === 'function') {
    return sendWithProgress(path, options, pendingAction, onUploadProgress)
  }

  return send(path, options, pendingAction)
}

export async function downloadFile(path) {
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    headers: { Accept: 'application/zip' },
  })
  if (!response.ok) {
    expiredSession(response.status)
    const data = await response.json().catch(() => null)
    if (response.status === 403 && data?.code === 'email_not_verified') {
      requestEmailVerification({ path, method: 'GET', body: null, transport: 'download' })
    }
    throw new ApiError(
      data?.message || 'The request could not be completed.',
      response.status,
      data?.errors,
      {
        code: data?.code,
        retry_after_seconds:
          Number(data?.retry_after_seconds) || Number(response.headers.get('Retry-After')) || 0,
        payload: data,
      },
    )
  }
  const blob = await response.blob()
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = (
    response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || 'template.zip'
  ).replace(/[\\/\r\n]/g, '')
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function resumeSensitiveAction(action) {
  if (action?.transport === 'download') return downloadFile(action.path)
  return api(action.path, { method: action.method, body: action.body })
}
