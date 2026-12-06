// Moves a running copy of the app onto a new version without anyone
// losing what they were doing, and without asking them.
//
// Finding out: the browser's offline copy (the service worker) looks for
// a new build when the app is opened, when it comes back to the front,
<<<<<<< HEAD
// every half hour while it stays open, and when the Account page is
// opened. /version.json, published by every
=======
// every half hour while it stays open, and when someone presses "Check
// for updates" on the Account page. /version.json, published by every
>>>>>>> origin/main
// build, says which version is the latest.
//
// Switching: a new build is downloaded in the background and then waits.
// It takes over only at a safe moment:
//   - the app has just been opened or refreshed;
//   - the user moves to another page (what was on the old one is already
//     left behind);
//   - the app is in the background and nothing has been typed or changed
//     on the page since it was opened.
// So a half-filled form is never reloaded from under someone. A page
// kept open and in use simply stays on the old version until one of
// those happens; "Update now" on the Account page switches on request.
import { APP_VERSION } from './appVersion'

const CHECK_EVERY_MS = 30 * 60 * 1000
const CHECK_GAP_MS = 60 * 1000      // coming back to the app: not more than once a minute
const JUST_OPENED_MS = 10 * 1000    // an update found this soon after opening switches at once
const SWITCH_TIMEOUT_MS = 20 * 1000

/**
 * `current` is this copy's version; start() takes vite-plugin-pwa's
 * registerSW (nothing, where there is no offline copy).
 * Everything from the browser is passed in so the rules can be tested.
 */
export function createAppUpdater({ win, doc, current, fetchLatest, now = () => Date.now() }) {
  let state = { checking: false, available: false, latest: null, applying: false, checkedAt: null }
  const listeners = new Set()
  const openedAt = now()
  let waiting = false       // a new version is downloaded and ready to take over
  let dirty = false         // something was typed or changed on this page
  let registration = null
  let switchToWaiting = null
  let lastCheck = 0
  let switching = false

  function set(patch) {
    state = { ...state, ...patch }
    listeners.forEach(fn => fn())
  }

  function switchNow() {
    if (switching) return
    switching = true
    set({ applying: true })
    // The page reloads itself once the new version is in control; if that
    // never comes (the browser lost the worker), reload anyway.
    win.setTimeout(() => win.location.reload(), SWITCH_TIMEOUT_MS)
    if (switchToWaiting) Promise.resolve(switchToWaiting(true)).catch(() => win.location.reload())
    else win.location.reload()
  }

  function onWaiting() {
    waiting = true
    set({ available: true })
    if (state.applying) { switchNow(); return }
    if (dirty) return
    if (now() - openedAt < JUST_OPENED_MS || doc.visibilityState === 'hidden') switchNow()
  }

  async function check() {
    lastCheck = now()
    set({ checking: true })
    let latest = null
    try { latest = await fetchLatest() } catch { /* offline — say nothing new */ }
    try { await registration?.update() } catch { /* offline */ }
    const newer = Boolean(
      latest?.builtAt && current.builtAt && latest.sha !== current.sha && latest.builtAt > current.builtAt
    )
    set({ checking: false, latest, available: waiting || newer, checkedAt: now() })
    return state
  }

  /** "Update now": switch even mid-page, downloading first if need be. */
  async function applyNow() {
    if (waiting) { switchNow(); return }
    set({ applying: true })
    if (!registration) { win.location.reload(); return }
    // onWaiting finishes the job when the download lands.
    win.setTimeout(() => win.location.reload(), SWITCH_TIMEOUT_MS)
    try { await registration.update() } catch { win.location.reload() }
  }

  /** The user moved to another page. */
  function noteNavigation() {
    dirty = false
    if (waiting) switchNow()
  }

  function start(registerSW) {
    const markDirty = () => { dirty = true }
    doc.addEventListener('input', markDirty, true)
    doc.addEventListener('change', markDirty, true)
    doc.addEventListener('visibilitychange', () => {
      if (doc.visibilityState === 'hidden') {
        if (waiting && !dirty) switchNow()
      } else if (now() - lastCheck > CHECK_GAP_MS) {
        check()
      }
    })
    win.setInterval(check, CHECK_EVERY_MS)
    if (registerSW) {
      switchToWaiting = registerSW({
        immediate: true,
        onNeedRefresh: onWaiting,
        onRegisteredSW: (_url, r) => { registration = r || null },
      })
    }
  }

  return {
    start, check, applyNow, noteNavigation,
    getState: () => state,
    subscribe: fn => { listeners.add(fn); return () => listeners.delete(fn) },
  }
}

async function fetchLatestVersion() {
  const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
  if (!res.ok) throw new Error('version.json unavailable')
  return res.json()
}

let updater = null

/** The one updater for this page. Inert until startAppUpdates() runs. */
export function appUpdater() {
  if (!updater) {
    updater = createAppUpdater({ win: window, doc: document, current: APP_VERSION, fetchLatest: fetchLatestVersion })
  }
  return updater
}

export async function startAppUpdates() {
  let registerSW = null
  if ('serviceWorker' in navigator) {
    try { ({ registerSW } = await import('virtual:pwa-register')) } catch { /* no offline copy in this build */ }
  }
  appUpdater().start(registerSW)
}
