/** Pure display rules for Web Profiles. The Host owns capability decisions; these helpers only name them. */

export function stateLabelKey(kind) {
  switch (kind) {
    case 'starting':
      return 'state.starting'
    case 'running':
      return 'state.running'
    case 'stopping':
      return 'state.stopping'
    case 'error':
      return 'state.error'
    case 'stopped':
    default:
      return 'state.stopped'
  }
}

/** Format an elapsed span as `3m`, `1h 24m`, or `2d 4h`. */
export function formatDuration(ms) {
  const totalSeconds = Number.isFinite(ms) ? Math.max(0, Math.floor(ms / 1000)) : 0
  const days = Math.floor(totalSeconds / 86400)
  const hours = Math.floor((totalSeconds % 86400) / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  if (minutes > 0) return `${minutes}m`
  return `${seconds}s`
}

/** The local `MM-DD HH:mm` form used by the last-seen line, or null for an unusable date. */
export function formatLastSeen(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  const pad = number => String(number).padStart(2, '0')
  return `${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Elapsed time since an ISO timestamp, or null when the Host sent an unreadable one. */
export function elapsedSince(startedAt, now = Date.now()) {
  if (typeof startedAt !== 'string') return null
  const started = Date.parse(startedAt)
  if (Number.isNaN(started)) return null
  return formatDuration(Math.max(0, now - started))
}

export function runningCount(profiles) {
  if (!Array.isArray(profiles)) return 0
  let count = 0
  for (const profile of profiles) {
    if (profile?.state?.kind === 'running') count += 1
  }
  return count
}

/** The one solid button of a row: lifecycle for stopped, error, and starting; open for running. */
export function primarySlotOf(profile) {
  const kind = profile?.state?.kind
  const lifecycle = profile?.actions?.lifecycle
  if (kind === 'running') return 'open'
  if ((kind === 'stopped' || kind === 'error' || kind === 'starting')
    && (lifecycle === 'start' || lifecycle === 'retry' || lifecycle === 'cancel')) {
    return 'lifecycle'
  }
  return null
}

/** Why edit, copy, and delete are unavailable while something is active. */
export function stopFirstReasonKey(kind) {
  if (kind === 'starting') return 'reason.cancelFirst'
  if (kind === 'running') return 'reason.stopFirst'
  if (kind === 'stopping') return 'reason.stopping'
  return 'reason.unavailable'
}

/**
 * The secondary line(s) under a status label, derived only from the Host state.
 * @returns {{kind: string, pid?: number, duration?: string | null, time?: string, text?: string | null, tone?: string}[]}
 */
export function secondaryLines(profile, now = Date.now()) {
  const state = profile?.state
  if (!state) return []
  let lines
  if (state.kind === 'running') {
    if (state.openable === false) {
      lines = [{ kind: 'urlProblem', text: state.urlProblem || null, tone: 'warn' }]
    } else {
      lines = [{ kind: 'runningDetail', pid: state.pid, duration: elapsedSince(state.startedAt, now), tone: 'muted' }]
    }
  } else if (state.kind === 'stopped') {
    lines = []
    const time = state.endedAt ? formatLastSeen(state.endedAt) : null
    if (time) lines.push({ kind: 'lastSeen', time, tone: 'muted' })
    if (state.portOccupied) lines.push({ kind: 'portOccupied', tone: 'warn' })
  } else if (state.kind === 'error') {
    lines = [{ kind: 'reason', text: state.reason, tone: 'err' }]
  } else {
    lines = []
  }
  const runningAlreadyExplainsHost = state.kind === 'running' && state.openable === false
  if (profile.hostAvailable === false && !runningAlreadyExplainsHost) {
    lines = [...lines, { kind: 'hostUnavailable', tone: 'warn' }]
  }
  return lines
}

/** Error messages from the Host are already user-facing; never add a transport prefix. */
export function errorMessage(error) {
  if (error && typeof error.message === 'string') return error.message
  if (typeof error === 'string') return error
  return ''
}
