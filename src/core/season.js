import { computed, ref } from 'vue'

export const SEASON_TIME_ZONE = 'America/Lima'

const seasonModes = ['default', 'christmas', 'auto']
const calendarFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: SEASON_TIME_ZONE,
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
  hourCycle: 'h23',
})

/** @typedef {'default' | 'christmas' | 'auto'} SeasonMode */
/** @typedef {'default' | 'christmas'} ActiveSeason */

/** @param {unknown} value @returns {SeasonMode} */
export function normalizeSeasonMode(value) {
  return seasonModes.includes(value) ? value : 'default'
}

function getCalendarParts(date) {
  try {
    return Object.fromEntries(
      calendarFormatter
        .formatToParts(date)
        .filter(({ type }) => type !== 'literal')
        .map(({ type, value }) => [type, Number(value)]),
    )
  } catch {
    return null
  }
}

/** @param {SeasonMode} mode @param {Date} [now] @returns {ActiveSeason} */
export function resolveSeason(mode, now = new Date()) {
  const normalizedMode = normalizeSeasonMode(mode)
  if (normalizedMode === 'christmas') return 'christmas'
  if (normalizedMode !== 'auto') return 'default'

  const parts = getCalendarParts(now)
  return parts?.month === 12 && parts.day >= 1 && parts.day <= 31 ? 'christmas' : 'default'
}

/** @param {Date} [now] @returns {Date} */
export function getNextMidnightInSeasonTimeZone(now = new Date()) {
  const parts = getCalendarParts(now)
  if (!parts) return new Date(Number.NaN)

  const nextLocalDate = Date.UTC(parts.year, parts.month - 1, parts.day + 1)
  let candidate = nextLocalDate

  // Convert the next local midnight into an instant without assuming a UTC offset.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const candidateParts = getCalendarParts(new Date(candidate))
    if (!candidateParts) return new Date(Number.NaN)
    const representedLocalTime = Date.UTC(
      candidateParts.year,
      candidateParts.month - 1,
      candidateParts.day,
      candidateParts.hour,
      candidateParts.minute,
      candidateParts.second,
    )
    const correction = nextLocalDate - representedLocalTime
    candidate += correction
    if (correction === 0) break
  }

  return new Date(candidate)
}

/** @type {SeasonMode} */
export const seasonMode = normalizeSeasonMode(import.meta.env?.VITE_APP_SEASON)
const currentSeason = ref(resolveSeason(seasonMode))

let midnightTimer

function updateSeasonAndSchedule() {
  if (seasonMode !== 'auto' || typeof window === 'undefined') return

  currentSeason.value = resolveSeason(seasonMode)
  window.clearTimeout(midnightTimer)
  const nextMidnight = getNextMidnightInSeasonTimeZone()
  const delay = Math.max(1000, nextMidnight.getTime() - Date.now() + 50)
  midnightTimer = window.setTimeout(updateSeasonAndSchedule, delay)
}

if (import.meta.hot) {
  // A Vue importer can accept the update without disposing this module first.
  import.meta.hot.data.disposeSeason?.()
}

if (seasonMode === 'auto' && typeof window !== 'undefined') {
  const onVisibilityChange = () => {
    if (document.visibilityState !== 'visible') return
    updateSeasonAndSchedule()
  }

  updateSeasonAndSchedule()
  document.addEventListener('visibilitychange', onVisibilityChange)

  if (import.meta.hot) {
    const disposeSeason = () => {
      window.clearTimeout(midnightTimer)
      document.removeEventListener('visibilitychange', onVisibilityChange)
      delete import.meta.hot.data.disposeSeason
    }

    import.meta.hot.data.disposeSeason = disposeSeason
    import.meta.hot.dispose(disposeSeason)
  }
}

const activeSeason = computed(() => currentSeason.value)
const isChristmas = computed(() => activeSeason.value === 'christmas')

export function useSeason() {
  return { mode: seasonMode, activeSeason, isChristmas }
}
