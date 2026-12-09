import { ArrowLeftRight } from 'lucide-react'
import ShiftLink from './ShiftLink'
import { shiftTimes } from '../../lib/swapRequests'

function Panel({ label, entry, doctorId, seam, children }) {
  return (
    <div className={`min-w-0 flex-1 rounded-lg bg-canvas-cool px-3 py-2.5 ${seam === 'right' ? 'pr-6' : seam === 'left' ? 'pl-6' : ''}`}>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="mt-0.5 text-sm"><ShiftLink entry={entry} doctorId={doctorId} form="date" /></p>
      {entry?.date && <p className="mt-0.5 text-xs text-ink-muted">{shiftTimes(entry)}</p>}
      {children}
    </div>
  )
}

// The two halves of a swap: equal panels side by side, the swap arrows in a
// circle centred on the seam. `give` / `get` are { label, entry, doctorId }.
// Cover only (no `get`): one panel and "Nothing given back".
export default function GiveGetBlock({ give, get = null }) {
  if (!get) {
    return (
      <div data-testid="give-get">
        <Panel label={give.label} entry={give.entry} doctorId={give.doctorId}>
          <p className="mt-1 text-xs text-ink-muted">Nothing given back</p>
        </Panel>
      </div>
    )
  }
  return (
    <div className="relative flex gap-1.5" data-testid="give-get">
      <Panel label={give.label} entry={give.entry} doctorId={give.doctorId} seam="right" />
      <Panel label={get.label} entry={get.entry} doctorId={get.doctorId} seam="left" />
      <span className="absolute left-1/2 top-1/2 flex h-[30px] w-[30px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-slate-line bg-canvas-raised text-ink-muted" aria-hidden="true" data-testid="give-get-arrows">
        <ArrowLeftRight className="h-3.5 w-3.5" />
      </span>
    </div>
  )
}
