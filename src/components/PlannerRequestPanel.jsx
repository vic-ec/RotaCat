import { ArrowLeft, Plus } from 'lucide-react'
import { useAuth } from '../context/AuthContext'

// The one "here's where you stand, here's how to ask" panel, shared by all
// three planners — Annual's own capacity card was the only entry point to a
// leave request from any planner page, and only on a phone. Same four slots
// everywhere, and a planner fills the ones it has something to say in:
//
// The slots, in the one order every planner uses:
//
//   eyebrow      which planner and which view ("Annual leave · Overview",
//                "Annual leave · Month")
//   aside        one optional secondary control on the eyebrow's own line
//   onBack       month views: the way back to the overview. On a phone it
//                turns the top of the panel into one row, as the roster
//                toolbar: [<-] [< February 2026 >] [aside]. The eyebrow
//                is dropped there (the planner tab above already says
//                which planner, the stepper which month); on a desktop
//                the back link lives in PlannerToolbar and the panel is
//                unchanged.
//   belowStepper an optional line under the stepper (the weekend counts)
//   stepper      the period being browsed — the view's ONE period control
//                (year on an overview, month on a month view): a DateStepper,
//                `centered`, no Today
//   children     the "Showing" picker — its label is always "Showing"
//   headline     the reading (PanelReading) — month views only
//   capacityBar  a CapacityBar — month views on the leave planners only
//   action       a full-width primary button, the only filled button on
//                the page
//
// The action is gated here rather than at each call site, so a clerk reads
// the same panel without a button they'd be refused at submission. An admin
// always gets it: the form it opens lets them capture leave for any doctor,
// whether or not they can file leave themself. Everything else renders for
// everyone.
//
// `phoneMerged` is for the leave planners' month views, where on a phone
// the month grid shares this panel's box and the action leads the page:
// below lg the panel drops its own box (the workspace draws one around
// panel and grid together, PHONE_PANEL_BOX) and its button (the workspace
// puts a PlannerRequestButton above the box, where a longer month cannot
// move it). On a desktop nothing changes.
//
// Placement is the same on every planner page, overview and month view
// alike: on a desktop (lg+) it leads the sticky right-hand rail beside the
// grid (see PANEL_RAIL); below that it sits above the grid, full width.
// `actionAboveOnPhone` (the year overviews): below lg the caller puts a
// PlannerRequestButton above the panel, over the year stepper, as the
// month views do, so the panel keeps its own button for lg+ only.
export default function PlannerRequestPanel({ eyebrow, aside, stepper, children, headline, capacityBar, actionLabel, onAction, className = '', onBack, backLabel = 'Back to overview', belowStepper, phoneMerged = false, actionAboveOnPhone = false }) {

  return (
    <div data-testid="planner-request-panel" className={`${phoneMerged ? 'lg:rounded-xl lg:border lg:border-slate-line lg:bg-gradient-to-br lg:from-accent-tint lg:to-canvas lg:p-3' : PANEL_BOX} ${className}`}>
      {onBack ? (
        // One grid, each control once in the DOM. Phone: back, stepper and
        // aside share a row. Desktop (lg+): eyebrow and aside on the first
        // row, the stepper across the second, no back button.
        <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 lg:gap-y-2">
          <button type="button" onClick={onBack} aria-label={backLabel} title={backLabel} className="btn-utility h-[30px] w-[30px] p-0 lg:hidden">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <p className="hidden text-[10px] font-bold uppercase tracking-wide text-accent-dark lg:col-span-2 lg:col-start-1 lg:row-start-1 lg:block">{eyebrow}</p>
          <div className={`min-w-0 lg:col-span-3 lg:col-start-1 lg:row-start-2 ${aside ? '' : 'col-span-2'}`}>{stepper}</div>
          {aside && <div className="lg:col-start-3 lg:row-start-1">{aside}</div>}
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-bold uppercase tracking-wide text-accent-dark">{eyebrow}</p>
            {aside}
          </div>
          {stepper && <div className="mt-2">{stepper}</div>}
        </>
      )}
      {belowStepper}
      {children}
      {headline}
      {capacityBar && <div className="mt-3">{capacityBar}</div>}
      <PlannerRequestButton label={actionLabel} onClick={onAction} className={phoneMerged || actionAboveOnPhone ? 'mt-2 hidden lg:flex' : 'mt-2 flex'} />
    </div>
  )
}

const PANEL_BOX = 'rounded-xl border border-slate-line bg-gradient-to-br from-accent-tint to-canvas p-3'
// The same box, below lg only — drawn by a month workspace around its
// panel and grid together (see phoneMerged).
export const PHONE_PANEL_BOX = 'max-lg:rounded-xl max-lg:border max-lg:border-slate-line max-lg:bg-gradient-to-br max-lg:from-accent-tint max-lg:to-canvas max-lg:p-3'

// The panel's action. "+" in front, as the Dashboard's and My year's
// Request leave. Gated here (see above), so it renders nothing for someone
// who cannot file leave. `className` sets its display (flex / hidden).
export function PlannerRequestButton({ label, onClick, className = 'flex' }) {
  const { canSubmitLeave, isAdmin } = useAuth()
  if (!(canSubmitLeave || isAdmin) || !label) return null
  return (
    <button type="button" onClick={onClick} className={`btn-primary btn-page w-full items-center justify-center gap-1.5 text-center ${className}`}>
      <Plus className="h-4 w-4" aria-hidden="true" />
      {label}
    </button>
  )
}

// One number and what it counts — the panel's reading. Tabular figures so
// the number doesn't jump width as the month changes.
export function PanelReading({ value, unit, valueClassName = 'text-ink' }) {
  return (
    <p className="mt-1.5 flex items-baseline gap-1.5">
      <span className={`font-display text-3xl font-bold tabular-nums ${valueClassName}`}>{value}</span>
      <span className="text-xs text-ink-muted">{unit}</span>
    </p>
  )
}

// The rail every planner page hangs this panel in, beside its grid: on a
// desktop (lg+) a 320px column that sticks to the top of the viewport
// while the grid scrolls; below that it comes first in the stack, full
// width, so the panel sits above the grid on a phone. A flex child of a
// `flex flex-col gap-4 lg:flex-row lg:items-start` row whose grid is
// `min-w-0 lg:flex-1`.
//
// lg:w-80, never a bare w-80 beside w-full: both are unscoped `width`
// utilities on one element, and which wins is Tailwind's stylesheet order,
// not this string's — it was landing on w-full at every size and starving
// the grid beside it of any width at all.
// No order utility here: where the panel sits in the phone stack differs
// per page (first on the year overviews, under the toolbar on the month
// views), and `order-first` alongside a caller's own `order-2` on one
// element resolves by stylesheet order rather than by this string — the
// same trap as the w-full/lg:w-80 note above. Callers state their own.
export const PANEL_RAIL = 'w-full flex-shrink-0 lg:order-none lg:sticky lg:top-4 lg:w-80'
