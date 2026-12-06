/* global __APP_VERSION__ */
// The version this copy of the app was built as — worked out at build time
// from the merged pull request's number (scripts/appVersion.mjs), so it is
// never typed in. `number` is null for a preview or local build.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
  ? __APP_VERSION__
  : { label: 'dev', number: null, sha: '', builtAt: null }

// "6 Dec 2026", by the South African calendar wherever the device is.
export function versionDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Africa/Johannesburg' })
}

// "v1.526 · 6 Dec 2026"
export function versionLabel(version = APP_VERSION) {
  return [version.label, versionDate(version.builtAt)].filter(Boolean).join(' · ')
}
