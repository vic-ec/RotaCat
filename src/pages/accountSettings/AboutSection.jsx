import { useEffect, useState, useSyncExternalStore } from 'react'
import { ChevronRight, CircleArrowDown, CircleCheck, CircleOff, ExternalLink } from 'lucide-react'
import SpinnerRing from '../../components/icons/SpinnerRing'
import { versionLabel } from '../../lib/appVersion'
import { appUpdater } from '../../lib/appUpdate'
import { UPDATES_PAGE_URL, fetchUpdates } from '../../lib/whatsNew'
import { isStandalone } from '../../lib/installPrompt'
import { InstallAppSheet } from '../../components/InstallApp'

const row = 'flex min-h-[48px] items-center justify-between gap-3 px-5 py-2 text-sm'
const title = 'font-medium text-ink'

// "About RotaCat": which version this device is running and whether a
// newer one is out, in one row: the version, then a tick when it is the
// latest, or an arrow in a circle when a newer one is out — pressing that
// switches to it. The teal ring turns in slow steps while the check is
// running and spins fast while the app is switching version; a crossed-out circle when
// the check could not get through. Each icon says what it means on hover.
//
// The check runs by itself when the page opens (and on the updater's own
// schedule, lib/appUpdate.js).
//
// "What's new" shows only once the list exists: it is written the first
// time a "user-facing" pull request is merged, and until then the link
// would land on a page that is not there.
export default function AboutSection() {
  const updater = appUpdater()
  const { checking, available, applying, checkedAt, latest } = useSyncExternalStore(updater.subscribe, updater.getState)
  const [hasUpdatesList, setHasUpdatesList] = useState(false)
  // Always here, on every device: how to install from a browser (phone or
  // desktop), or simply "Installed" when this is the installed app. The
  // Dashboard's card is the phone-only nudge; this is the standing entry.
  const [installOpen, setInstallOpen] = useState(false)
  const installed = isStandalone()

  useEffect(() => {
    updater.check()
    let live = true
    fetchUpdates()
      .then(list => { if (live && Array.isArray(list) && list.length > 0) setHasUpdatesList(true) })
      .catch(() => { /* no list yet, or offline: the row stays hidden */ })
    return () => { live = false }
  }, [updater])

  let status = null
  if (applying) {
    status = <span title="Updating" className="flex"><SpinnerRing className="h-5 w-5 animate-spin text-accent" role="img" aria-label="Updating" /></span>
  } else if (available) {
    status = (
      <button
        type="button"
        onClick={() => updater.applyNow()}
        title="Update now"
        aria-label="Update now"
        // -my-2: a 44px press area that does not make this row taller than the
        // others (it cancels the row's own padding).
        className="-my-2 -mr-3 flex h-11 w-11 items-center justify-center rounded text-accent transition-colors hover:bg-canvas-sunken hover:text-accent-dark active:bg-canvas-sunken"
      >
        <CircleArrowDown className="h-5 w-5" aria-hidden="true" />
      </button>
    )
  } else if (checking || !checkedAt) {
    status = <span title="Checking" className="flex"><SpinnerRing className="h-5 w-5 animate-[spin_3s_steps(8)_infinite] text-accent" role="img" aria-label="Checking" /></span>
  } else if (!latest) {
    status = <span title="Offline" className="flex"><CircleOff className="h-5 w-5 text-ink-muted" role="img" aria-label="Offline" /></span>
  } else {
    status = <span title="Up to date" className="flex"><CircleCheck className="h-5 w-5 text-accent" role="img" aria-label="Up to date" /></span>
  }

  return (
    <>
    {installOpen && <InstallAppSheet onClose={() => setInstallOpen(false)} />}
    <div className="card overflow-hidden divide-y divide-slate-line">
      <div className={row}>
        <span className={title}>Version</span>
        <span className="flex items-center gap-2" role="status">
          <span className="whitespace-nowrap text-ink-muted" data-testid="app-version">{versionLabel()}</span>
          {status}
        </span>
      </div>
      {installed ? (
        <div className={row} data-testid="install-row">
          <span className={title}>Install the app</span>
          <span className="flex items-center gap-1.5 whitespace-nowrap text-ink-muted">
            Installed on this device
            <CircleCheck className="h-5 w-5 text-accent" aria-hidden="true" />
          </span>
        </div>
      ) : (
        <button type="button" data-testid="install-row" onClick={() => setInstallOpen(true)} className={`${row} w-full text-left transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken`}>
          <span className={title}>Install the app</span>
          <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
        </button>
      )}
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
    </>
  )
}
