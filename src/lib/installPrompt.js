// Offering to install RotaCat on a phone's home screen, where it runs full
// screen without the browser's bars. Phone browsers only: an installed app
// never sees the offer, and desktop has the room already.
//
// Android browsers hand the page an install event (beforeinstallprompt)
// that a button can trigger. iPhones do not let a site install itself, so
// there the offer is three taps of instructions, worded for the browser in
// use.

const DISMISS_KEY = 'rotacat.installPrompt.dismissedAt'
export const DISMISS_DAYS = 30

// Opened from the home screen icon (either platform's way of saying so).
export function isStandalone(win = window) {
  try {
    return Boolean(win.matchMedia?.('(display-mode: standalone)').matches || win.navigator?.standalone === true)
  } catch {
    return false
  }
}

// 'ios' | 'android' for a phone or tablet browser, null for anything else.
// An iPad that reports itself as a Mac is told apart by its touch screen.
export function installPlatform(nav = window.navigator) {
  const ua = nav?.userAgent || ''
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1)) return 'ios'
  if (/Android/.test(ua)) return 'android'
  return null
}

// Which iPhone browser, for the wording of the first step.
export function iosBrowser(ua = window.navigator.userAgent) {
  if (/EdgiOS/.test(ua)) return 'edge'
  if (/CriOS/.test(ua)) return 'chrome'
  if (/FxiOS/.test(ua)) return 'firefox'
  return 'safari'
}

// The three taps on an iPhone. Only where Share lives differs by browser.
export function iosSteps(browser) {
  const share = {
    safari: 'Tap the Share button (a square with an arrow) in the toolbar.',
    edge: 'Tap the menu button (three lines) in the toolbar, then Share.',
    chrome: 'Tap the Share button at the end of the address bar.',
    firefox: 'Tap the menu button in the toolbar, then Share.',
  }[browser] || 'Open your browser’s Share menu.'
  return [share, 'Choose “Add to Home Screen”.', 'Open RotaCat from the new icon on your home screen.']
}

// ── The Android install event ─────────────────────────────────────────
// It fires once, early, so it is caught here at import (main.jsx imports
// this module) and kept until a button asks for it.
let deferredEvent = null
const listeners = new Set()
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault()
    deferredEvent = event
    listeners.forEach(fn => fn())
  })
  window.addEventListener('appinstalled', () => {
    deferredEvent = null
    listeners.forEach(fn => fn())
  })
}
export const canPromptInstall = () => Boolean(deferredEvent)
export function subscribeInstall(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
// Shows the browser's own install dialog. → true when the person accepted.
export async function promptInstall() {
  if (!deferredEvent) return false
  const event = deferredEvent
  deferredEvent = null
  listeners.forEach(fn => fn())
  try {
    await event.prompt()
    const choice = await event.userChoice
    return choice?.outcome === 'accepted'
  } catch {
    return false
  }
}

// Whether to offer at all: a phone browser, not already the installed app.
export function canOfferInstall(win = window) {
  return !isStandalone(win) && installPlatform(win.navigator) !== null
}

// The Dashboard card's own "not now": hidden for DISMISS_DAYS, then it
// comes back. Storage can be unavailable (private mode); then the card
// simply shows again next time.
export function isInstallPromptDismissed(now = Date.now(), storage = window.localStorage) {
  try {
    const at = Number(storage.getItem(DISMISS_KEY))
    return Boolean(at) && now - at < DISMISS_DAYS * 24 * 60 * 60 * 1000
  } catch {
    return false
  }
}
export function dismissInstallPrompt(now = Date.now(), storage = window.localStorage) {
  try { storage.setItem(DISMISS_KEY, String(now)) } catch { /* nothing to remember it in */ }
}
