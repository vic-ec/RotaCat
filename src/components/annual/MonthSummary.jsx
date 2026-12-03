import { Link } from 'react-router-dom'
import { PlannerLeaveRow, PlannerPersonLine } from '../PlannerLeaveLink'
import { resolveLeaveCapacityColumn } from '../../lib/internRotations'
import { usePlannerLeaveLink } from '../../lib/usePlannerLeaveLink'
import { ExternalLink } from 'lucide-react'
import CapacityBar from '../CapacityBar'
import { MonthChip } from '../CapacityLegend'
import { COLUMN_BADGE_LABEL, CAPACITY_DAY_WORDS } from '../../lib/leaveYearGrid'
import { formatShortDateRange } from '../../lib/dateRange'

// The Annual overview's SELECTED MONTH card content: the stat row, the
// month's capacity bar, who is on leave, and the two ways on — mounted in
// PlannerDetailsCard. Pure display; everything is computed by the overview.
//
//   stats     { approved: { days, requests }, pending: { days, requests } }
//   buckets   daysBySlotsUsed's output for the month
//   totalDays days in the month; fullDays the count at the top level
//   entries   entriesInRange's output: { profileId, surname, category,
//             contractType, status, dateFrom, dateTo }
export default function MonthSummary({
  stats, buckets, totalDays, fullDays, entries, displayNames = new Map(), rotationsByDoctorId, isAdmin, chip, onOpenMonth, requestsHref, onDataChanged, heading,
}) {
  // Admin: each person opens their request (see PlannerLeaveLink).
  const leaveLink = usePlannerLeaveLink({ onChanged: onDataChanged, entries, heading })
  return (
    <div>
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-slate-line pt-3">
        <Stat label="Approved" days={stats.approved.days} requests={stats.approved.requests} />
        <Stat label="Pending" days={stats.pending.days} requests={stats.pending.requests} />
      </div>

      {/* A doctor reads the month as the cards do — its label (Available,
          Limited, Some days full, Fully booked) and how many days are open,
          filling up, nearly full or full — not as slot counts. */}
      <CapacityBar
        className="mt-3 border-t border-slate-line pt-3"
        buckets={buckets}
        labels={isAdmin ? undefined : CAPACITY_DAY_WORDS}
        heading={isAdmin ? `Leave slots · ${totalDays} days` : `Capacity · ${totalDays} days`}
        aside={!isAdmin && chip ? <MonthChip label={chip.label} state={chip.state.key} /> : `${fullDays} ${fullDays === 1 ? 'day' : 'days'} full`}
      />

      <div className="mt-3 border-t border-slate-line pt-3">
        <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">On leave</p>
        {entries.length === 0 ? (
          <p className="mt-1 text-sm text-ink-muted">No leave this month.</p>
        ) : (
          <ul className="mt-1 divide-y divide-slate-line">
            {entries.map(e => (
              <PlannerLeaveRow
                key={`${e.profileId}-${e.status}`}
                entry={e}
                link={leaveLink}
                label={`${displayNames.get(e.profileId) ?? e.surname}, ${e.status === 'pending' ? 'pending review' : 'approved'}. Open leave details`}
                className="flex items-center gap-2 py-2 text-sm"
              >
                <PlannerPersonLine
                  badge={COLUMN_BADGE_LABEL[resolveLeaveCapacityColumn({ category: e.category, contractType: e.contractType, profileId: e.profileId, date: e.dateFrom, rotationsByDoctorId })]}
                  name={displayNames.get(e.profileId) ?? e.surname}
                  detail={formatShortDateRange(e.dateFrom, e.dateTo)}
                  status={e.status}
                />
              </PlannerLeaveRow>
            ))}
          </ul>
        )}
        {leaveLink.modal}
      </div>

      {/* Outlined, not filled: the panel's primary action is the one filled
          button on the page. */}
      <button type="button" onClick={onOpenMonth} className="btn-secondary mt-4 flex w-full items-center justify-center gap-1.5 text-sm">
        <ExternalLink className="h-3.5 w-3.5" /> Open month
      </button>
      <p className="mt-2 text-center text-xs">
        <Link to={requestsHref} className="font-medium text-accent underline-offset-2 hover:underline">
          {isAdmin ? 'Requests' : 'My requests'}
        </Link>
      </p>
    </div>
  )
}

function Stat({ label, days, requests }) {
  return (
    <div>
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="text-sm font-semibold text-ink">{days} {days === 1 ? 'day' : 'days'}</p>
      <p className="text-xs text-ink-light">{requests} {requests === 1 ? 'request' : 'requests'}</p>
    </div>
  )
}
