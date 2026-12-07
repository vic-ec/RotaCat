/* global __APP_VERSION__ */
// The version this copy of the app was built as — worked out at build time
// from the merged pull request's number (scripts/appVersion.mjs), so it is
// never typed in. `number` is null for a preview or local build.
export const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__
  ? __APP_VERSION__
  : { label: 'dev', number: null, sha: '', builtAt: null }

// "7.12.26" (day.month.year), by the South African calendar wherever the
// device is.
export function versionDate(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'numeric', year: '2-digit', timeZone: 'Africa/Johannesburg' }).formatToParts(d)
  const get = type => parts.find(p => p.type === type)?.value
  return `${Number(get('day'))}.${Number(get('month'))}.${get('year')}`
}

// What the app shows: "v1.534.7.12.26" — the version, then the date it was
// built. A preview or local build has no number, so its date stands apart:
// "preview abc1234 · 7.12.26".
export function versionLabel(version = APP_VERSION) {
  const date = versionDate(version.builtAt)
  if (!date) return version.label
  return version.number ? `${version.label}.${date}` : `${version.label} · ${date}`
}
