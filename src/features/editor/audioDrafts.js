export function isValidExternalAudioUrl(value) {
  if (typeof value !== 'string' || value.length > 2048) return false
  for (const character of value) {
    const code = character.charCodeAt(0)
    if (code <= 0x20 || code === 0x7f) return false
  }

  try {
    const url = new URL(value)
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password
  } catch {
    return false
  }
}

export function audioDraftStatus(fields, overrides, audioState) {
  let dirty = false
  let invalid = false

  for (const field of fields || []) {
    if (field?.type !== 'audio') continue

    const state = audioState?.[field.key]
    if (state?.mode !== 'external' || typeof state.draft !== 'string') continue

    const persistedValue = overrides?.[field.key] ?? field.default ?? ''
    dirty ||= state.draft !== persistedValue
    invalid ||= state.draft !== '' && !isValidExternalAudioUrl(state.draft)
  }

  return { dirty, invalid }
}
