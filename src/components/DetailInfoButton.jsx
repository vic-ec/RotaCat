import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { computeAnchoredPosition } from '../lib/popoverPosition'
import { CircleHelp, X } from 'lucide-react'

// (?) button — the app's one hint icon, the same question mark the
// newer sheets use through InfoPopover — next to a truncated table cell — opens an anchored popover
// with the full text instead of wrapping the cell and blowing out the
// row's height, which is what happened before with the review log's
// Details column. Also reused anywhere else a field needs a hover-or-tap
// hint rather than a permanently-visible caption line (e.g. the pending-
// approval Active from/until fields) — `label` names what's being
// revealed for those callers; table-cell truncation callers leave it at
// the default. Deliberately click/tap-triggered rather than the native
// `title` attribute: `title` never opens on a touch tap at all (no hover
// to trigger it), so a mobile viewer got no explainer whatsoever — a
// real popover works the same way on both.
export default function DetailInfoButton({ text, label = 'View full details' }) {
  const [open, setOpen] = useState(false)
  const [anchorRect, setAnchorRect] = useState(null)
  const triggerRef = useRef(null)
  const popRef = useRef(null)
  useDismissablePopover(open, () => setOpen(false), popRef, [triggerRef])

  function toggle() {
    if (open) { setOpen(false); return }
    setAnchorRect(triggerRef.current.getBoundingClientRect())
    setOpen(true)
  }

  const width = 260
  const positionStyle = anchorRect ? computeAnchoredPosition(anchorRect, width) : null

  return (
    <span className="relative inline-flex flex-shrink-0">
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        className="tap-44 flex h-5 w-5 items-center justify-center rounded-full text-ink-muted hover:bg-canvas-sunken hover:text-ink"
      >
        <CircleHelp className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && positionStyle && createPortal(
        <div
          ref={popRef}
          style={{ ...positionStyle, width }}
          className="fixed z-50 popup"
        >
          {/* The close every popover has (see InfoPopover): top right,
              level with the first line of the hint. */}
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close"
            className="btn-close absolute right-2 top-2 h-6 w-6 text-ink-muted"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="pr-6">{text}</div>
        </div>,
        document.body
      )}
    </span>
  )
}
