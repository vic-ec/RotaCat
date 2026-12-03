import { ChevronRight } from 'lucide-react'
import CategoryBadge from './CategoryBadge'
import Tag from './Tag'
import { REVIEW_STATUS_LABELS } from '../lib/statusLabels'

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

// What one person's row says, the same in every planner's right-hand panel
// (Annual and Special, year and month views, and their phone sheets):
//
//   [MO]  Exford                  Approved  >
//         Study · 9–19 Dec
//
// The category is the badge, not a word after the name. Name over detail,
// so the detail starts under the name, and the status sits at the right
// end of every row, so the tags line up down the list. A person with no
// category badge (a locum) gets an empty slot of the same width, so their
// name lines up with everyone else's.
export function PlannerPersonLine({ badge, name, detail, status }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        {badge ? <CategoryBadge label={badge} size={24} /> : <span className="h-6 w-6 flex-shrink-0" aria-hidden="true" />}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-medium text-ink">{name}</span>
          {detail && <span className="block truncate text-xs text-ink-muted">{detail}</span>}
        </span>
      </span>
      <Tag variant="status" tone={status === 'pending' ? 'warning' : 'success'}>
        {status === 'pending' ? REVIEW_STATUS_LABELS.pending : 'Approved'}
      </Tag>
    </>
  )
}
