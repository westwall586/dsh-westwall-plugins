import { errorMessage } from './format.mjs'

const DEFAULT_POLL_MS = 2000
const DEFAULT_TOAST_MS = 2500

/**
 * One external store for the panel, the sidebar count, and the polling loop.
 * The Host's row order and action flags are kept as sent.
 */
export function createStore(api, options = {}) {
  const pollMs = options.pollMs ?? DEFAULT_POLL_MS
  const toastMs = options.toastMs ?? DEFAULT_TOAST_MS

  let snapshot = {
    phase: 'loading',
    profiles: [],
    loadError: null,
    pending: {},
    toast: null,
  }
  const listeners = new Set()
  const stopWatches = new Set()
  let disposed = false
  let listSeq = 0
  let toastSeq = 0
  let toastTimer = null
  let pollTimer = null
  let listening = false
  let visibilityDocument = null

  const getSnapshot = () => snapshot
  const subscribe = (listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function set(patch) {
    if (disposed) return
    let changed = false
    for (const key of Object.keys(patch)) {
      if (!Object.is(snapshot[key], patch[key])) {
        changed = true
        break
      }
    }
    if (!changed) return
    snapshot = { ...snapshot, ...patch }
    for (const listener of [...listeners]) listener()
  }

  function setPending(name, key, value) {
    if (disposed) return
    const next = { ...(snapshot.pending[name] || {}) }
    if (value) next[key] = true
    else delete next[key]
    const pending = { ...snapshot.pending }
    if (Object.keys(next).length > 0) pending[name] = next
    else delete pending[name]
    set({ pending })
  }

  const isBusy = name => Object.keys(snapshot.pending[name] || {}).length > 0

  function notify(message) {
    if (disposed) return
    const id = ++toastSeq
    let toast
    if (typeof message === 'string') toast = { id, text: message }
    else if (message && typeof message.key === 'string') {
      toast = { id, key: message.key, params: message.params, tone: message.tone }
    } else {
      toast = { id, text: message?.text ?? '', tone: message?.tone }
    }
    set({ toast })
    if (toastTimer !== null) clearTimeout(toastTimer)
    toastTimer = setTimeout(() => {
      toastTimer = null
      set({ toast: null })
    }, toastMs)
  }

  function notifyError(error) {
    const message = errorMessage(error)
    if (message) notify({ text: message, tone: 'error' })
    else notify({ key: 'error.unknown', tone: 'error' })
  }

  function settleStopWatches() {
    if (stopWatches.size === 0) return
    for (const name of [...stopWatches]) {
      const profile = snapshot.profiles.find(item => item.name === name)
      if (!profile) {
        stopWatches.delete(name)
        continue
      }
      const state = profile.state
      if (!state) continue
      if (state.kind === 'stopped') {
        stopWatches.delete(name)
        notify({ key: 'toast.stopped' })
      } else if (state.kind === 'error') {
        stopWatches.delete(name)
        if (state.reason) notify({ text: state.reason, tone: 'error' })
      }
    }
  }

  async function refresh() {
    if (disposed) return
    const seq = ++listSeq
    try {
      const view = await api.list()
      if (disposed || seq !== listSeq) return
      const profiles = Array.isArray(view?.profiles) ? view.profiles : []
      set({ phase: 'ready', profiles, loadError: null })
      settleStopWatches()
    } catch (error) {
      if (disposed || seq !== listSeq) return
      const message = errorMessage(error)
      if (snapshot.phase === 'loading' || snapshot.profiles.length === 0) {
        set({ phase: 'error', loadError: message })
      } else {
        set({ loadError: message })
      }
    }
  }

  function retry() {
    if (disposed) return Promise.resolve()
    if (snapshot.phase === 'error') set({ phase: 'loading', loadError: null })
    return refresh()
  }

  function stopInterval() {
    if (pollTimer !== null) {
      clearInterval(pollTimer)
      pollTimer = null
    }
  }

  function startInterval() {
    if (pollTimer !== null || disposed) return
    pollTimer = setInterval(() => { void refresh() }, pollMs)
  }

  function onVisibilityChange() {
    if (disposed) return
    if (visibilityDocument?.hidden) {
      stopInterval()
    } else {
      startInterval()
      void refresh()
    }
  }

  function startPolling() {
    if (disposed || listening) return
    listening = true
    const document = typeof globalThis.document !== 'undefined' ? globalThis.document : null
    visibilityDocument = document
    if (document) {
      document.addEventListener('visibilitychange', onVisibilityChange)
      if (!document.hidden) startInterval()
    } else {
      startInterval()
    }
    void refresh()
  }

  function dispose() {
    if (disposed) return
    disposed = true
    stopInterval()
    if (visibilityDocument) visibilityDocument.removeEventListener('visibilitychange', onVisibilityChange)
    visibilityDocument = null
    if (toastTimer !== null) {
      clearTimeout(toastTimer)
      toastTimer = null
    }
    stopWatches.clear()
    listeners.clear()
    listSeq += 1
  }

  async function start(name) {
    if (disposed || isBusy(name)) return
    setPending(name, 'life', true)
    try {
      await api.start(name)
    } catch (error) {
      notifyError(error)
    } finally {
      await refresh()
      setPending(name, 'life', false)
    }
  }

  async function stop(name) {
    if (disposed || isBusy(name)) return
    setPending(name, 'life', true)
    try {
      await api.stop(name)
      stopWatches.add(name)
      await refresh()
    } catch (error) {
      notifyError(error)
      await refresh()
    } finally {
      setPending(name, 'life', false)
    }
  }

  async function open(name) {
    if (disposed || isBusy(name)) return
    setPending(name, 'open', true)
    try {
      const result = await api.open(name)
      const url = result?.url
      if (typeof url !== 'string' || url.length === 0) {
        notify({ key: 'status.urlUnavailable', tone: 'error' })
      } else {
        try {
          window.open(url, '_blank', 'noreferrer')
        } catch {
          // A blocked popup is still an open request; only the Host error is reported as failure.
        }
        notify({ key: 'toast.openRequested' })
      }
    } catch (error) {
      notifyError(error)
    } finally {
      setPending(name, 'open', false)
      void refresh()
    }
  }

  async function command(name) {
    if (disposed || isBusy(name)) return null
    setPending(name, 'copy', true)
    try {
      return await api.command(name)
    } catch (error) {
      notifyError(error)
      return null
    } finally {
      setPending(name, 'copy', false)
      void refresh()
    }
  }

  async function accessUrl(name) {
    if (disposed || isBusy(name)) return null
    setPending(name, 'copyAddress', true)
    try {
      return await api.accessUrl(name)
    } catch (error) {
      notifyError(error)
      return null
    } finally {
      setPending(name, 'copyAddress', false)
      void refresh()
    }
  }

  return {
    subscribe,
    getSnapshot,
    startPolling,
    dispose,
    refresh,
    retry,
    start,
    stop,
    open,
    command,
    accessUrl,
    notify,
  }
}
