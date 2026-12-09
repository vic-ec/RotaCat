import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { reasonAndReplies, showsNotesInFull } from '../../lib/swapRequests'

// The reason for a request and what each colleague replied. Shown in full,
// each in its own pale panel, when an administrator is or was needed;
// behind one row ("Reason and replies · n") for a clean swap.
export default function SwapNotes({ request, full = showsNotesInFull(request) }) {
  const notes = reasonAndReplies(request)
  const [open, setOpen] = useState(false)
  if (notes.length === 0) return null
  const list = (
    <ul className="space-y-2" data-testid="swap-notes">
      {notes.map(n => (
        <li key={n.key} className="rounded-lg bg-canvas-cool px-3 py-2 text-sm">
          <p className="text-xs text-ink-muted"><span className="font-semibold text-ink">{n.who}</span> · {n.label}</p>
          <p className="mt-0.5 whitespace-pre-wrap text-ink">{n.text}</p>
        </li>
      ))}
    </ul>
  )
  if (full) return list
  return (
    <div>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border border-slate-line px-3 text-left text-sm font-medium text-ink hover:bg-canvas-sunken md:min-h-[36px]">
        <span>Reason and replies · {notes.length}</span>
        <ChevronDown className={`h-4 w-4 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
      </button>
      {open && <div className="mt-2">{list}</div>}
    </div>
  )
}
