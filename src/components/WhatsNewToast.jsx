import { useEffect, useState } from 'react'
import { APP_VERSION } from '../lib/appVersion'
import { fetchUpdates, markSeen, readSeenAt, unseenUpdates } from '../lib/whatsNew'

const SHOWN = 4

// Shown once after the app has moved to a new version, and only when that
// version changed something users would notice (lib/whatsNew.js). One
// toast for everything since this device last looked, however many merges
// that was. The whole toast is the dismiss button. Same dark toast colours
// and placement as UndoToast.
export default function WhatsNewToast({ version = APP_VERSION }) {
  const [items, setItems] = useState([])

  useEffect(() => {
    if (!version.number || !version.builtAt) return
    const seenAt = readSeenAt()
    // First run on this device: nothing to compare with, start from here.
    if (!seenAt) { markSeen(version.builtAt); return }
    if (seenAt >= version.builtAt) return
    let cancelled = false
    fetchUpdates()
      .then(entries => {
        if (cancelled) return
        const unseen = unseenUpdates(entries, seenAt, version.builtAt)
        if (unseen.length === 0) markSeen(version.builtAt)
        else setItems(unseen)
      })
      .catch(() => { /* offline — try again next time the app opens */ })
    return () => { cancelled = true }
  }, [version.number, version.builtAt])

  if (items.length === 0) return null

  function dismiss() {
    markSeen(version.builtAt)
    setItems([])
  }

  const extra = items.length - SHOWN
  return (
    <button
      type="button"
      onClick={dismiss}
      data-testid="whats-new-toast"
      className="fixed bottom-[calc(70px+env(safe-area-inset-bottom))] left-1/2 z-50 w-[calc(100vw-2rem)] -translate-x-1/2 rounded-lg border border-[rgb(var(--color-toast-edge)/0.55)] bg-[rgb(var(--color-toast-bg))] px-4 py-3 text-left text-sm text-[rgb(var(--color-toast-ink))] shadow-lg md:bottom-4 md:left-auto md:right-4 md:w-auto md:max-w-sm md:translate-x-0"
    >
      <span className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">What’s new in {version.label}</span>
        <span className="flex-shrink-0 text-xs font-medium text-[rgb(var(--color-toast-muted))]">Dismiss</span>
      </span>
      <span className="mt-1.5 block space-y-1">
        {items.slice(0, SHOWN).map(item => (
          <span key={item.number ?? item.mergedAt} className="block">• {item.summary}</span>
        ))}
        {extra > 0 && <span className="block text-[rgb(var(--color-toast-muted))]">and {extra} more</span>}
      </span>
    </button>
  )
}
