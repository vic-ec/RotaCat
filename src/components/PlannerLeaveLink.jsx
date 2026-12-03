import { ChevronRight } from 'lucide-react'

// The row half of this pair lives in src/lib/usePlannerLeaveLink.jsx (the
// hook that opens a row: Leave details in place, or Requests).

// One row of a planner list: a plain <li> for a viewer who can't open it,
// else the whole row is a button with a chevron at its right end.
// `className` is the row's own layout (flex, gaps, padding), kept on
// whichever element carries the content. `label` names the row for a
// screen reader ("Landes, approved. Open leave details").
export function PlannerLeaveRow({ entry, link, label, className = '', children }) {
  if (!link?.canOpen(entry)) return <li className={className}>{children}</li>
  return (
    <li>
      <button
        type="button"
        onClick={() => link.open(entry)}
        aria-label={label}
        className={`${className} -mx-1.5 w-[calc(100%+0.75rem)] rounded px-1.5 text-left transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken`}
      >
        {children}
        <ChevronRight className="h-3.5 w-3.5 flex-shrink-0 self-center text-ink-muted" aria-hidden="true" />
      </button>
    </li>
  )
}
