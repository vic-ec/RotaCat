import { formatShortDateRange } from '../../lib/dateRange'
import { LEAVE_TYPE_LABELS } from '../../lib/leaveRequests'
import { fullDoctorName } from '../../lib/doctorNames'

// Doctors on other approved leave over one weekend (a course, annual leave,
// sick leave: anything but a weekend off, which has its own list above).
// Listed under the weekend's requests in the Selected weekend card and the
// phone's quick-glance sheet, the same row shape as WeekendRequestsList.
// `onLeave` is that weekend's Map<profileId, leave row>; `assignedIds` marks
// the ones planned to work it anyway. Only doctors on the weekend rotation
// are listed. Omitted entirely when there are none.
export default function WeekendOnLeaveList({ onLeave, doctorById, displayNames, assignedIds = new Set() }) {
  const rows = [...(onLeave?.values() ?? [])]
    .filter(r => doctorById.has(r.profile_id))
    .sort((a, b) => (doctorById.get(a.profile_id).surname || '').localeCompare(doctorById.get(b.profile_id).surname || ''))
  if (rows.length === 0) return null
  return (
    <div data-testid="weekend-on-leave" className="mt-3 border-t border-slate-line pt-3">
      <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">On leave this weekend</p>
      <ul className="mt-1 divide-y divide-slate-line">
        {rows.map(r => (
          <li key={r.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
            <span className="min-w-0">
              <span className="block truncate font-medium text-ink">
                {fullDoctorName(doctorById.get(r.profile_id), displayNames.get(r.profile_id) ?? '(unknown)')}
              </span>
              <span className="block truncate text-xs text-ink-muted">
                {LEAVE_TYPE_LABELS[r.leave_type] || 'Leave'} · {formatShortDateRange(r.date_from, r.date_to)}
              </span>
            </span>
            {assignedIds.has(r.profile_id) && (
              <span className="flex-shrink-0 text-xs font-medium text-flagAmber">Planned to work</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
