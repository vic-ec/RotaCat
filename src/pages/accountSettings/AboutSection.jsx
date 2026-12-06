import { useEffect, useState, useSyncExternalStore } from 'react'
import { ExternalLink } from 'lucide-react'
import { APP_VERSION, versionLabel } from '../../lib/appVersion'
import { appUpdater } from '../../lib/appUpdate'
import { UPDATES_PAGE_URL, fetchUpdates } from '../../lib/whatsNew'

const row = 'flex min-h-[48px] items-center justify-between gap-3 px-5 py-2 text-sm'
const title = 'font-medium text-ink'
const linkClass = 'flex min-h-[44px] items-center whitespace-nowrap font-medium text-accent hover:text-accent-dark md:min-h-0'

// "About RotaCat": which version this device is running and whether a
// newer one is out. Rows of one height, the title on the left and the
// value or link at the right edge; no buttons.
//
// The check runs by itself when the page opens (and on the updater's own
// schedule, lib/appUpdate.js), so there is nothing to press unless a newer
// version is out ("Update now") or the check could not get through.
//
// "What's new" shows only once the list exists: it is written the first
// time a "user-facing" pull request is merged, and until then the link
// would land on a page that is not there.
export default function AboutSection() {
  const updater = appUpdater()
  const { checking, available, applying, checkedAt, latest } = useSyncExternalStore(updater.subscribe, updater.getState)
  const [hasUpdatesList, setHasUpdatesList] = useState(false)

  useEffect(() => {
    updater.check()
    let live = true
    fetchUpdates()
      .then(list => { if (live && Array.isArray(list) && list.length > 0) setHasUpdatesList(true) })
      .catch(() => { /* no list yet, or offline: the row stays hidden */ })
    return () => { live = false }
  }, [updater])

  let update
  if (applying) update = <span className="text-ink-muted">Updating…</span>
  else if (available) update = <button type="button" onClick={() => updater.applyNow()} className={linkClass}>Update now</button>
  else if (checking || !checkedAt) update = <span className="text-ink-muted">Checking…</span>
  else if (!latest) {
    update = (
      <span className="flex items-center gap-2">
        <span className="text-ink-muted">Offline</span>
        <button type="button" onClick={() => updater.check()} className={linkClass}>Try again</button>
      </span>
    )
  } else update = <span className="text-ink-muted">Up to date</span>

  return (
    <div className="card overflow-hidden divide-y divide-slate-line">
      <div className={row}>
        <span className={title}>Version</span>
        <span className="whitespace-nowrap text-ink-muted" data-testid="app-version">{versionLabel(APP_VERSION)}</span>
      </div>
      <div className={row}>
        <span className={title}>Update</span>
        <span role="status">{update}</span>
      </div>
      {hasUpdatesList && (
        <a
          href={UPDATES_PAGE_URL}
          target="_blank"
          rel="noreferrer"
          className={`${row} transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken`}
        >
          <span className={title}>What’s new</span>
          <ExternalLink className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
        </a>
      )}
    </div>
  )
}
