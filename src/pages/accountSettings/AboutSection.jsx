import { useSyncExternalStore } from 'react'
import { ExternalLink } from 'lucide-react'
import { APP_VERSION, versionLabel } from '../../lib/appVersion'
import { appUpdater } from '../../lib/appUpdate'
import { UPDATES_PAGE_URL } from '../../lib/whatsNew'

// "About RotaCat": which version this device is running, whether a newer
// one is out, and the list of changes. Updates normally arrive on their
// own (lib/appUpdate.js); the action is for the phone that has not caught
// up, and for telling an admin which version a problem was seen on.
//
// Two rows, not three: the version with its action on the same line (a
// quiet "Check for updates" link, or a filled "Update" once one is out),
// then the What's new link row.
export default function AboutSection() {
  const updater = appUpdater()
  const { checking, available, applying, checkedAt, latest } = useSyncExternalStore(updater.subscribe, updater.getState)

  let status = ''
  if (available) status = latest?.label ? `${latest.label} is available` : 'Update available'
  else if (!checking && checkedAt) status = latest ? 'Up to date' : 'Could not check. Are you online?'

  return (
    <div className="card overflow-hidden divide-y divide-slate-line">
      <div className="flex min-h-[56px] items-center justify-between gap-3 px-5 py-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">Version</p>
          <p className="mt-0.5 text-xs text-ink-muted" data-testid="app-version">{versionLabel(APP_VERSION)}</p>
          {status && <p className="mt-0.5 text-xs font-medium text-ink-light" role="status">{status}</p>}
        </div>
        {available ? (
          <button type="button" onClick={() => updater.applyNow()} disabled={applying} className="btn-primary btn-page flex-shrink-0">
            {applying ? 'Updating…' : 'Update'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => updater.check()}
            disabled={checking}
            className="flex min-h-[44px] flex-shrink-0 items-center whitespace-nowrap text-sm font-medium text-accent hover:text-accent-dark disabled:opacity-60 md:min-h-0"
          >
            {checking ? 'Checking…' : 'Check for updates'}
          </button>
        )}
      </div>
      <a
        href={UPDATES_PAGE_URL}
        target="_blank"
        rel="noreferrer"
        className="flex min-h-[44px] w-full items-center gap-3 px-5 py-2 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken"
      >
        <span className="min-w-0 flex-1">What’s new</span>
        <ExternalLink className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
      </a>
    </div>
  )
}
