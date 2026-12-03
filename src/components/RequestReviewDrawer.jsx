import { useRef } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { useSwipeToDismiss } from '../lib/useSwipeToDismiss'
import { useBodyScrollLock } from '../lib/useBodyScrollLock'
import { useIsDesktop } from '../lib/useIsDesktop'

// Right-side, persistent request-review drawer — the desktop counterpart to
// Modal.jsx for panels that should keep their originating list visible
// beside them rather than eclipsing it centered+dimmed (docs/design/
// layout-spec.md §12), collapsing to a full-width sheet below 768px (§15).
// Visually matches SlideOverPanel (no dimmed backdrop — the first outside
// click just closes the drawer, same as every other popover in the app —
// see useDismissablePopover), but `onClose` is a plain callback instead of
// a router navigation: this drawer is driven by a component's own
// open/closed state (e.g. LeaveApprovalQueue's `expandedId`), not a
// dedicated route, so there's no backgroundLocation to return to.
//
// `title`/`statusTag`/`meta` build the "identity and status" header (status
// pill inline with the title, "Received X · Y" directly below) — deliberately
// no breadcrumb row here; the corner × is the only way back out, per the
// "back affordance for a page, close affordance for a drawer" rule.
//
// UPDATED: below 768px it is a bottom sheet like Modal's (dimmed page
// behind, rounded top, up to 85% of the screen, swipe the header down to
// close), not a full-screen panel. Drawn onto <body>, as Modal is.
export default function RequestReviewDrawer({ title, statusTag, meta, onClose, children, footer }) {
  const panelRef = useRef(null)
  useDismissablePopover(true, onClose, panelRef)
  const desktop = useIsDesktop(768)
  const swipe = useSwipeToDismiss(onClose)
  useBodyScrollLock(!desktop)

  return createPortal(
    <>
      {/* Phone only: the page dims behind the sheet. A tap on it is outside
          the panel, so it closes the sheet. */}
      {!desktop && <div className="fixed inset-0 z-50 scrim" aria-hidden="true" />}
      <div
      ref={panelRef}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      style={desktop ? undefined : swipe.style}
      className={desktop
        ? 'fixed inset-y-0 right-0 z-50 flex w-[520px] flex-col border-l border-slate-line bg-canvas-raised shadow-[-3px_0_10px_0_rgba(15,23,42,0.18)]'
        : 'fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col overflow-hidden rounded-t-xl border border-b-0 border-edge bg-canvas-raised shadow-raised'}
    >
      <div
        {...(desktop ? {} : swipe.handleProps)}
        className={`flex flex-shrink-0 items-start justify-between gap-3 border-b border-slate-line px-5 py-4 ${desktop ? '' : 'touch-none'}`}
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-ink">{title}</h2>
            {statusTag}
          </div>
          {meta && <p className="mt-0.5 text-xs text-ink-muted">{meta}</p>}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="btn-close h-11 w-11 text-ink-muted md:h-8 md:w-8"
        >
          <X className="h-5 w-5 md:h-4 md:w-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-4">{children}</div>
      {footer && (
        <div className="flex-shrink-0 border-t border-slate-line px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          {footer}
        </div>
      )}
      </div>
    </>,
    document.body,
  )
}
