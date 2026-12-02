export class ApiError extends Error {
  constructor(message, status, errors = {}) {
    super(message)
    this.status = status
    this.errors = errors
  }
}

const baseUrl = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '')
export const apiUrl = (path) => baseUrl + path
function expiredSession(status) {
  if (status === 401 && typeof window !== 'undefined')
    window.dispatchEvent(new Event('manage-template:session-expired'))
}

async function send(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    ...options,
    credentials: 'include',
    headers: { Accept: 'application/json', ...options.headers },
  })
  const data = response.status === 204 ? null : await response.json().catch(() => null)
  if (!response.ok) {
    expiredSession(response.status)
    throw new ApiError(
      data?.message || 'The request could not be completed.',
      response.status,
      data?.errors,
    )
  }
  return data
}

export async function api(
  path,
  { method = 'GET', body, cache: requestCache, headers: requestHeaders = {} } = {},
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
  return send(path, {
    method,
    headers,
    ...(requestCache ? { cache: requestCache } : {}),
    ...(body === undefined ? {} : { body: multipart ? body : JSON.stringify(body) }),
  })
}

export async function downloadFile(path) {
  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    headers: { Accept: 'application/zip' },
  })
  if (!response.ok) {
    expiredSession(response.status)
    const data = await response.json().catch(() => null)
    throw new ApiError(
      data?.message || 'The request could not be completed.',
      response.status,
      data?.errors,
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
