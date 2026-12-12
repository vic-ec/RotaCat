import { ClipboardPaste } from 'lucide-react'

// The admin's clipboard pill: what is copied, Paste for it, and Clear.
// Paste opens the Paste window, where the target is chosen.
export default function WeekendClipboardBar({ clipboard, onPaste, setClipboard }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent-tint px-3 py-2 text-sm text-accent-dark">
      <span>{clipboard.sourceLabel} copied</span>
      <div className="flex items-center gap-2">
        <button type="button" onClick={onPaste} className="btn-primary btn-page px-3">
          <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" /> Paste…
        </button>
        <button type="button" onClick={() => setClipboard(null)} className="text-xs font-medium text-accent-dark underline hover:no-underline">
          Clear
        </button>
      </div>
    </div>
  )
}
