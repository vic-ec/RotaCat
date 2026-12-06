// "What's new": the user-facing changes since the version this device last
// saw, shown once after an update (components/WhatsNewToast.jsx).
//
// The list itself lives on GitHub, on the repository's `updates` branch:
// a workflow adds a line each time a pull request labelled "user-facing"
// is merged (.github/workflows/record-update.yml). The app reads the same
// file, so there is one list and nothing to keep in step.
//
// Compared by time, not by version number: pull requests are not always
// merged in the order they were opened.
export const UPDATES_PAGE_URL = 'https://github.com/vic-ec/RotaCat/blob/updates/ROTACAT_UPDATES.md'
export const UPDATES_DATA_URL = 'https://raw.githubusercontent.com/vic-ec/RotaCat/updates/updates.json'

const SEEN_KEY = 'rotacat:whatsNewSeenAt'

export function readSeenAt(storage = localStorage) {
  try { return storage.getItem(SEEN_KEY) } catch { return null }
}

export function markSeen(builtAt, storage = localStorage) {
  try { storage.setItem(SEEN_KEY, builtAt) } catch { /* storage blocked — the toast may show again */ }
}

/** Changes merged after `seenAt` that this build (built at `builtAt`) contains, newest first. */
export function unseenUpdates(entries, seenAt, builtAt) {
  if (!Array.isArray(entries) || !seenAt || !builtAt) return []
  return entries
    .filter(e => e && e.summary && e.mergedAt > seenAt && e.mergedAt <= builtAt)
    .sort((a, b) => (a.mergedAt < b.mergedAt ? 1 : -1))
}

export async function fetchUpdates() {
  const res = await fetch(UPDATES_DATA_URL, { cache: 'no-cache' })
  if (!res.ok) throw new Error('updates list unavailable')
  return res.json()
}
