import { X, ChevronRight } from 'lucide-react'
import Modal from './Modal'
import { DayCount } from './DaySheet'
import { StepperShell } from './DateStepper'
import LeaveBlockDetail from './LeaveBlockDetail'
import { labelForLeaveCategory } from '../lib/leaveYearGrid'

// The one Leave details window, wherever a leave request opens from a list
// (a planner's day, month or weekend; All Requests; Who's away; Approved
// leave; All Leave):
//
//   [2/3 ON LEAVE]      Sat, 1 Aug 2026        ×
//   ─────────────────────────────────────────────
//   ‹        Nadine Venter · MO        ›
//            REQUESTED PERIOD
//   Sat 25 Jul 2026 to Fri 7 Aug 2026
//   …the request's details (LeaveBlockDetail)
//
// The name stepper walks the list the window was opened from, and loops:
// › on the last request goes back to the first, ‹ on the first goes to the
// last. With one request there is nothing to step to, so the name sits in
// the same box without arrows.
//
//   requests     the list, in the order it is shown (full leave_requests
//                rows, LEAVE_DETAIL_SELECT)
//   current      the request on show; not in `requests` (filtered out
//                since), it is shown on its own
//   onSelect     (request) — the stepper moved
//   heading      the bold, centred line at the top (a date, a month, a
//                weekend; "Leave details" when there is nothing better)
//   countLabel   the word under the count box ("on leave", "requests");
//                leave out for no box
//   variant      'modal' (default), or 'panel' for a wide screen's sticky
//                side panel and the All Leave card beside a bar
//   canCancel    boolean, or (request) => boolean
//   onReview     (request) — an admin's pending request gets a "Review in
//                Requests" button, decided there with its capacity check
function requestStepLabel(request) {
  const p = request?.profiles || {}
  const name = `${p.name || ''} ${p.surname || ''}`.trim() || 'Unknown'
  const category = p.category ? labelForLeaveCategory(p.category, p.contract_type) : null
  return category ? `${name} · ${category}` : name
}

function Header({ index, total, heading, countLabel }) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      {countLabel ? (
        <DayCount value={`${index + 1}/${total}`} label={countLabel} title={`${index + 1} of ${total} ${countLabel}`} />
      ) : <span className="w-[40px] flex-shrink-0" aria-hidden="true" />}
      <p className="min-w-0 flex-1 truncate text-center font-display text-base font-bold text-ink">{heading}</p>
      {/* Balances the box against the close button, so the heading sits
          in the middle of the window. */}
      <span aria-hidden="true" className="w-[8px] flex-shrink-0" />
    </div>
  )
}

export default function LeaveDetailsWindow({
  requests = [], current, onSelect, heading = 'Leave details', countLabel, variant = 'modal',
  onClose, canCancel = false, onCancelled, onReview, testId,
}) {
  if (!current) return null
  const found = requests.findIndex(r => r.id === current.id)
  const list = found === -1 ? [current] : requests
  const index = found === -1 ? 0 : found
  const total = list.length
  const step = delta => onSelect?.(list[(index + delta + total) % total])
  const label = requestStepLabel(current)
  const cancellable = typeof canCancel === 'function' ? canCancel(current) : canCancel

  const body = (
    <div data-testid={testId}>
      <div className="mb-4">
        {total > 1 ? (
          <StepperShell
            centered
            label={label}
            onPrev={() => step(-1)}
            onNext={() => step(1)}
            prevLabel="Previous request"
            nextLabel="Next request"
          />
        ) : (
          <div className="btn-utility flex h-[30px] w-full items-center justify-center px-2 py-0">
            <span className="truncate font-display text-base font-semibold text-ink">{label}</span>
          </div>
        )}
      </div>
      <LeaveBlockDetail
        key={current.id}
        request={current}
        canCancel={cancellable}
        onCancelled={onCancelled}
        showIdentity={false}
      />
      {onReview && current.status === 'pending' && (
        <button
          type="button"
          onClick={() => onReview(current)}
          className="btn-primary mt-4 flex w-full items-center justify-center gap-1.5"
        >
          Review in Requests
          <ChevronRight className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )

  const header = <Header index={index} total={total} heading={heading} countLabel={countLabel} />

  if (variant === 'panel') {
    return (
      <div role="region" aria-label="Leave details">
        <div className="-mx-4 -mt-4 mb-4 flex items-center gap-2 border-b border-slate-line px-4 py-3">
          {header}
          <button type="button" onClick={onClose} aria-label="Close" title="Close" className="btn-close h-8 w-8 flex-shrink-0 text-ink-muted">
            <X className="h-4 w-4" />
          </button>
        </div>
        {body}
      </div>
    )
  }
  return (
    <Modal title="Leave details" header={header} onClose={onClose}>
      {body}
    </Modal>
  )
}
