import { useState, useSyncExternalStore } from 'react'
import { X } from 'lucide-react'
import Modal from './Modal'
import {
  canOfferInstall, canPromptInstall, dismissInstallPrompt, installPlatform, iosBrowser, iosSteps,
  isInstallPromptDismissed, promptInstall, subscribeInstall,
} from '../lib/installPrompt'

// "Install RotaCat": how to put the app on the home screen, where it runs
// full screen. Android gets one Install button when the browser offers
// one; an iPhone gets the three taps, since a site cannot install itself
// there. Opened from the Dashboard card below and from Account → About.
export function InstallAppSheet({ onClose }) {
  const promptable = useSyncExternalStore(subscribeInstall, canPromptInstall)
  const platform = installPlatform()
  const steps = platform === 'ios'
    ? iosSteps(iosBrowser())
    : platform === 'android'
      ? ['Open your browser’s menu (three dots).', 'Choose “Install app” or “Add to Home screen”.', 'Open RotaCat from the new icon on your home screen.']
      // A computer: Chrome and Edge show an install icon in the address
      // bar; Safari on a Mac has it under File.
      : ['In Chrome or Edge, click the install icon at the right end of the address bar, or open the browser’s menu. In Safari on a Mac, open the File menu.', 'Choose “Install RotaCat” (Safari: “Add to Dock”).', 'Open RotaCat from your apps, like any other program.']

  return (
    <Modal
      title="Install RotaCat"
      onClose={onClose}
      footer={(
        <>
          {promptable && (
            <button type="button" className="btn-primary btn-sheet" onClick={async () => { await promptInstall(); onClose() }}>
              Install
            </button>
          )}
          <button type="button" className="btn-secondary btn-sheet" onClick={onClose}>Close</button>
        </>
      )}
    >
      <p className="text-sm text-ink-light">{platform ? 'Installed on your home screen, RotaCat opens full screen, without the browser’s bars.' : 'Installed, RotaCat opens in its own window, without the browser’s tabs and bars.'}</p>
      {promptable ? (
        <p className="mt-3 text-sm text-ink">{platform ? 'Tap Install and your phone does the rest.' : 'Click Install and your browser does the rest.'}</p>
      ) : (
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-ink" data-testid="install-steps">
          {steps.map(step => <li key={step}>{step}</li>)}
        </ol>
      )}
    </Modal>
  )
}

// The Dashboard's offer: a slim card under the welcome line, in a phone
// browser only. The × hides it for a month (lib/installPrompt).
export function InstallPromptCard() {
  const [hidden, setHidden] = useState(() => !canOfferInstall() || isInstallPromptDismissed())
  const [open, setOpen] = useState(false)
  if (hidden) return null
  return (
    <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-line bg-accent-tint px-3 py-2.5 md:hidden" data-testid="install-prompt">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-ink">Install RotaCat</p>
        <p className="text-xs text-ink-light">Full screen, no browser bars.</p>
      </div>
      <button type="button" onClick={() => setOpen(true)} className="flex-shrink-0 text-[13px] font-semibold text-accent-dark underline underline-offset-2">
        Show me how
      </button>
      <button
        type="button"
        aria-label="Not now"
        onClick={() => { dismissInstallPrompt(); setHidden(true) }}
        className="-mr-1 flex h-9 w-9 flex-shrink-0 items-center justify-center rounded text-ink-muted hover:bg-canvas-sunken"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && <InstallAppSheet onClose={() => setOpen(false)} />}
    </div>
  )
}
