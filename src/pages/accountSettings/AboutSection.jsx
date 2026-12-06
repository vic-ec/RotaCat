import { useSyncExternalStore } from 'react'
import { ExternalLink } from 'lucide-react'
import { APP_VERSION, versionLabel } from '../../lib/appVersion'
import { appUpdater } from '../../lib/appUpdate'
import { UPDATES_PAGE_URL } from '../../lib/whatsNew'

// "About RotaCat": which version this device is running, whether a newer
// one is out, and the list of changes. Updates normally arrive on their
// own (lib/appUpdate.js); the two buttons are for the phone that has not
// caught up, and for telling an admin which version a problem was seen on.
export default function AboutSection() {
  const updater = appUpdater()
  const { checking, available, applying, checkedAt, latest } = useSyncExternalStore(updater.subscribe, updater.getState)

  let status = ''
  if (applying) status = 'Updating…'
  else if (checking) status = 'Checking…'
  else if (available) status = latest?.label ? `${latest.label} is available` : 'Update available'
  else if (checkedAt) status = latest ? 'Up to date' : 'Could not check. Are you online?'

  return (
    <div className="card overflow-hidden divide-y divide-slate-line">
      <div className="flex items-center justify-between gap-3 px-5 py-3">
        <div className="min-w-0">
          <p className="text-sm font-medium text-ink">Version</p>
          <p className="mt-0.5 text-xs text-ink-muted" data-testid="app-version">{versionLabel(APP_VERSION)}</p>
        </div>
        {status && <p className="flex-shrink-0 text-xs font-medium text-ink-light" role="status">{status}</p>}
      </div>
      <div className="flex flex-wrap gap-2 px-5 py-3">
        {available ? (
          <button type="button" onClick={() => updater.applyNow()} disabled={applying} className="btn-primary">
            {applying ? 'Updating…' : 'Update now'}
          </button>
        ) : (
          <button type="button" onClick={() => updater.check()} disabled={checking} className="btn-secondary">
            {checking ? 'Checking…' : 'Check for updates'}
          </button>
        )}
      </div>
      <a
        href={UPDATES_PAGE_URL}
        target="_blank"
        rel="noreferrer"
        className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken"
      >
        <span className="min-w-0 flex-1">What’s new</span>
        <span className="flex-shrink-0 rounded p-1 text-ink-muted"><ExternalLink className="h-4 w-4" /></span>
      </a>
    </div>
  )
}
