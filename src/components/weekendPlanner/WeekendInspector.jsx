import { Link } from 'react-router-dom'
import { Pencil, Users, CircleCheck, CircleAlert, Copy, ClipboardPaste, Trash2, Calendar, CalendarDays, CalendarRange } from 'lucide-react'
import PageActionsMenu from '../PageActionsMenu'
import { weekendCoverageSummary, formatWeekendRange } from '../../lib/weekendPlanner'
import { weekendBadge, myRequestLine } from './viewHelpers'
import WeekendRequestsList from './WeekendRequestsList'
import WeekendOnLeaveList from './WeekendOnLeaveList'

const copyOption = (title, detail) => (
  <span className="min-w-0 flex-1">{title}<span className="block text-xs font-normal text-ink-muted">{detail}</span></span>
)

// The desktop split view's right-hand panel: the actions for whichever
// weekend is selected in the table (edit assignments, requests, copy,
// paste, clear) under its status — not a second copy of the row's names,
// which are read off the table itself. The per-category rows appear only
// while editing. Editing state is local and resets
// whenever the selected weekend changes, so switching weekends never leaves
// a stale picker open.
export default function WeekendInspector({
  saturday, weekendIndex, bySaturday, displayNames, doctorById, isAdmin, myRequest, myRequestName, canViewRequests,
  exceptions = [], onLeave, onDataChanged, editing = false, onToggleEditing, onClearWeekend, onCopyWeekend, onCopyMonth, onChooseMonths, onPaste, hasClipboard, monthLabel, canCopyMonth,
}) {

  const coverage = weekendCoverageSummary(bySaturday)
  const needsPlanning = coverage.openGroups.length > 0
  const badge = weekendBadge(saturday, weekendIndex)

  return (
    <div data-testid="weekend-inspector">
      <div>
        <p className="whitespace-nowrap text-base font-semibold text-ink">{formatWeekendRange(saturday)}</p>
        <span className={`mt-1 inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ${badge.chip}`}>{badge.label}</span>
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-line pt-3">
        <span className="text-sm text-ink-muted">Overall status</span>
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
          needsPlanning ? 'bg-flagAmber-bg text-flagAmber' : 'bg-success-bg text-success'
        }`}>
          {needsPlanning ? <CircleAlert className="h-3.5 w-3.5" /> : <CircleCheck className="h-3.5 w-3.5" />}
          {needsPlanning
            ? `${coverage.openGroups.length} role${coverage.openGroups.length === 1 ? '' : 's'} open`
            : `${coverage.filledGroups} of ${coverage.totalGroups} groups planned`}
        </span>
      </div>

      {myRequest && (
        <p className="mt-2 text-xs font-semibold text-ink-light">
          {myRequestLine(myRequest.status, myRequestName)}
        </p>
      )}

      <WeekendRequestsList heading={formatWeekendRange(saturday)} exceptions={exceptions} displayNames={displayNames} doctorById={doctorById} onDataChanged={onDataChanged} />
      <WeekendOnLeaveList onLeave={onLeave} doctorById={doctorById} displayNames={displayNames} assignedIds={new Set(Object.values(bySaturday).flat().map(e => e.profile_id))} />

      {/* No assignments list here: the names are read off — and, while
          editing, changed on — the weekend's own row in the table beside
          this card. The card is for acting on the selected weekend: its
          status, then the actions. */}
          {/* The standard pairs: two equal buttons per row, the action on
              the left; the destructive one keeps a row of its own. */}
          <div className="mt-4 space-y-2">
            {(isAdmin || canViewRequests) && (
              <div className="flex gap-2">
                {isAdmin && (
                  <button type="button" onClick={onToggleEditing} className="btn-primary btn-sheet">
                    {editing ? <><CircleCheck className="h-3.5 w-3.5" aria-hidden="true" /> Done</> : <><Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Edit</>}
                  </button>
                )}
                {canViewRequests && (
                  <Link to="/leave?tab=requests&from=weekends" className="btn-secondary btn-sheet">
                    <Users className="h-3.5 w-3.5" aria-hidden="true" /> View requests
                  </Link>
                )}
              </div>
            )}
            {isAdmin && (
              <div className="flex gap-2">
                {/* Copy asks what to copy: this weekend, the month on
                    screen, or a run of months chosen from a grid. */}
                <PageActionsMenu
                  title="Copy"
                  items={[
                    { key: 'copy-weekend', icon: <Calendar className="h-4 w-4" />, label: copyOption('This weekend', formatWeekendRange(saturday)), disabled: coverage.filledGroups === 0, onClick: () => onCopyWeekend(saturday) },
                    { key: 'copy-month', icon: <CalendarDays className="h-4 w-4" />, label: copyOption('This month', monthLabel), disabled: !canCopyMonth, onClick: onCopyMonth },
                    { key: 'copy-months', icon: <CalendarRange className="h-4 w-4" />, label: copyOption('Choose months…', 'Any run of months, from a grid'), onClick: onChooseMonths },
                  ]}
                  trigger={(onClick, open) => (
                    <button type="button" onClick={onClick} aria-expanded={open} aria-haspopup="menu" className="btn-secondary btn-sheet">
                      <Copy className="h-3.5 w-3.5" aria-hidden="true" /> Copy
                    </button>
                  )}
                />
                {hasClipboard && (
                  <button type="button" onClick={() => onPaste(saturday)} className="btn-secondary btn-sheet">
                    <ClipboardPaste className="h-3.5 w-3.5" aria-hidden="true" /> Paste
                  </button>
                )}
              </div>
            )}
            {isAdmin && (
              <button
                type="button"
                onClick={() => onClearWeekend(saturday)}
                disabled={coverage.filledGroups === 0}
                className="btn-danger-outline min-h-[44px] w-full text-sm md:min-h-[36px]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Clear weekend
              </button>
            )}
          </div>
    </div>
  )
}
