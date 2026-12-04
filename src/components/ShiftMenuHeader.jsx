import { X } from 'lucide-react'
import { useSwatch } from '../lib/useSwatch'

// The shift menu's header (and the Mark absent form's): who, in the roster's own cell style (a doctor's colour
// as the left border; a locum or open slot dashed, as on the grid), with
// the close button on that row; the date and shift on the line under it.
const WHO_STYLE = {
  doctor: 'rounded-sm border border-slate-line border-l-[3px] bg-canvas-raised text-ink',
  locum: 'rounded border border-dashed border-flagAmber bg-flagAmber-bg text-flagAmber',
  open: 'rounded border border-dashed border-flagRed bg-canvas-raised text-flagRed',
  add: 'rounded border border-dashed border-accent/70 bg-canvas-raised text-accent-dark',
}
export default function ShiftMenuHeader({ who, action = null, sub, onClose }) {
  const swatch = useSwatch()
  return (
    <div className="grid flex-shrink-0 gap-1.5 border-b border-slate-line px-3 pb-2.5 pt-2" data-testid="shift-menu-header">
      {/* The name and the close button share the top row, centred on each
          other; the date and shift sit under them. */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span
          className={`inline-flex min-w-0 flex-shrink-0 max-w-[60%] items-center px-2 py-0.5 text-[15px] font-semibold ${WHO_STYLE[who.kind]}`}
          style={who.kind === 'doctor' && who.color ? { borderLeftColor: swatch.stroke(who.color) } : undefined}
          data-testid="shift-menu-who"
        >
          <span className="truncate">{who.text}</span>
        </span>
        {/* What is being done to them, on every step after the first menu,
            so the action stays in view while its choices are made. */}
        {action && <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-accent-dark" data-testid="shift-menu-action">{action}</span>}
        <button type="button" onClick={onClose} aria-label="Close" className="btn-close -my-1 -mr-1 h-8 w-8 flex-shrink-0 text-ink-muted">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{sub}</span>
    </div>
  )
}
