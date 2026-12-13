import { api, apiUrl, ApiError } from '@/core/api.js'

const prefix = '/api/v1/guest'
const claimTokenKey = 'manage-template.guest-claim-token'
const deviceIdKey = 'manage-template.guest-device-id'
const recoveryNoticeKey = 'manage-template.guest-recovery-notice'
let memoryClaimToken = ''
let memoryDeviceId = ''

function safeStorage(name) {
  try {
    return globalThis[name]
  } catch {
    return null
  }
}

function validToken(value) {
  return typeof value === 'string' && /^[A-Za-z0-9]{64}$/.test(value)
}

export function getGuestDeviceId() {
  const storage = safeStorage('localStorage')
  try {
    const stored = storage?.getItem(deviceIdKey)
    if (stored && /^[A-Za-z0-9-]{20,80}$/.test(stored)) return stored
  } catch {
    /* Private browsing may block persistent storage. */
  }

  if (!memoryDeviceId) {
    const validDeviceId = (value) =>
      typeof value === 'string' && /^[A-Za-z0-9-]{20,80}$/.test(value)
    try {
      const randomUuid = globalThis.crypto?.randomUUID?.()
      if (validDeviceId(randomUuid)) memoryDeviceId = randomUuid
    } catch {
      /* Fall through to other random sources. */
    }

    if (!memoryDeviceId) {
      try {
        const randomBytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(16))
        const randomHex = Array.from(randomBytes || [])
          .map((value) => value.toString(16).padStart(2, '0'))
          .join('')
        if (randomHex.length === 32) memoryDeviceId = `device-${randomHex}`
      } catch {
        /* Fall through when Web Crypto is unavailable. */
      }
    }

    if (!memoryDeviceId) {
      memoryDeviceId = `device-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
    }
  }
  try {
    storage?.setItem(deviceIdKey, memoryDeviceId)
  } catch {
    /* The in-memory ID still works for this tab. */
  }

  return memoryDeviceId
}

export function storeGuestClaimToken(token) {
  if (!validToken(token)) throw new ApiError('The guest recovery token is invalid.', 422)
  memoryClaimToken = token
  try {
    safeStorage('localStorage')?.setItem(claimTokenKey, token)
  } catch {
    /* Keep it in memory for this tab. */
  }
  try {
    safeStorage('sessionStorage')?.setItem(recoveryNoticeKey, '1')
  } catch {
    /* The notice is optional. */
  }
}

export function getGuestClaimToken() {
  try {
    const stored = safeStorage('localStorage')?.getItem(claimTokenKey)
    if (validToken(stored)) return stored
  } catch {
    /* Use the in-memory copy when storage is unavailable. */
  }

  return memoryClaimToken
}

export function takeGuestRecoveryNotice() {
  const storage = safeStorage('sessionStorage')
  try {
    if (storage?.getItem(recoveryNoticeKey) !== '1') return false
    storage.removeItem(recoveryNoticeKey)
    return true
  } catch {
    return false
  }
}

export function secondsUntil(expiresAt, now = Date.now(), serverOffsetMs = 0) {
  const expiry = Date.parse(expiresAt)
  if (!Number.isFinite(expiry)) return null

  return Math.max(0, Math.ceil((expiry - (now + serverOffsetMs)) / 1000))
}

const deviceHeaders = () => ({ 'X-Guest-Device': getGuestDeviceId() })
const guestCoverPath =
  /^\/api\/v1\/guest\/projects\/[1-9]\d*\/template-cover\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function fetchGuestTemplateCover(path, { signal } = {}) {
  if (!guestCoverPath.test(path)) throw new ApiError('The guest cover URL is invalid.', 422)

  const response = await fetch(apiUrl(path), {
    credentials: 'include',
    headers: { Accept: 'image/*', ...deviceHeaders() },
    signal,
  })
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw new ApiError(data?.message || 'The guest cover could not be loaded.', response.status)
  }

  const blob = await response.blob()
  if (!blob.type.startsWith('image/'))
    throw new ApiError('The guest cover response is not an image.', response.status || 502)

  return blob
}

export const guestService = {
  create: async (templateId, name) => {
    const result = await api(`${prefix}/templates/${templateId}/projects`, {
      method: 'POST',
      body: { name },
      headers: deviceHeaders(),
    })
    if (result?.claim_token) storeGuestClaimToken(result.claim_token)
    return result
  },
  project: (id) => api(`${prefix}/projects/${id}`, { headers: deviceHeaders() }),
  templateCover: fetchGuestTemplateCover,
  save: (id, body) =>
    api(`${prefix}/projects/${id}`, { method: 'PUT', body, headers: deviceHeaders() }),
  uploadImage: (id, file) => {
    const body = new FormData()
    body.append('image', file)
    return api(`${prefix}/projects/${id}/images`, {
      method: 'POST',
      body,
      headers: deviceHeaders(),
    })
  },
  publish: (id, body) =>
    api(`${prefix}/projects/${id}/publication`, { method: 'PUT', body, headers: deviceHeaders() }),
  unpublish: (id) =>
    api(`${prefix}/projects/${id}/publication`, { method: 'DELETE', headers: deviceHeaders() }),
  recover: async (token) => {
    const claimToken = token || getGuestClaimToken()
    if (!validToken(claimToken))
      throw new ApiError('Enter the 64-character guest recovery token.', 422)
    const result = await api(`${prefix}/session/recover`, {
      method: 'POST',
      body: { claim_token: claimToken },
      headers: deviceHeaders(),
    })
    if (result?.claim_token) storeGuestClaimToken(result.claim_token)
    return result
  },
  claim: (projectId, token = getGuestClaimToken()) => {
    if (!validToken(token))
      throw new ApiError('Recover your guest session before claiming this project.', 422)
    return api(`${prefix}/claim`, {
      method: 'POST',
      body: { project_id: Number(projectId), claim_token: token },
    })
  },
}
