import ProfileAvatar from './ProfileAvatar'
import SectionLabel from './SectionLabel'
import { naturalLeavePeriodLabel } from '../lib/leaveRequests'
import { formatWeekdayDayMonthYear } from '../lib/dateRange'

// Identity + requested-period summary for the leave-request review drawer —
// the top of the content hierarchy, per the redesign's "who is requesting,
// what leave and dates" priority. Leads with a natural-language sentence
// ("3–11 October 2026 · 9 calendar days"), always as text. UPDATED: the
// start/end date blocks it used to add for a range crossing a month are
// gone; the sentence already names both months ("25 Jul – 7 Aug 2026"),
// and every leave window now reads the dates the same way.
export default function LeaveRequestSummary({
  request, fullName, categoryLabel, totalDays, annualLeaveDays,
  publicHolidayFrom = false, publicHolidayTo = false,
  // `periodOnly`: the dates alone, for a card that lists the day counts
  // itself just below (LeaveBlockDetail).
  periodOnly = false,
  // `showIdentity`: false drops the avatar, name and category row, for a
  // window that already names the person above (the day's name stepper).
  showIdentity = true,
  // `fullPeriod`: the period centred and written out in full, "Sat 25 Jul
  // 2026 to Tue 4 Aug 2026" (the Leave details window).
  fullPeriod = false,
}) {
  return (
    <div className="space-y-4">
      {showIdentity && <div className="flex items-center gap-3">
        <ProfileAvatar profile={{ id: request.profile_id, ...request.profiles }} size={40} />
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{fullName}</p>
          {categoryLabel && <p className="mt-0.5 truncate text-xs text-ink-muted">{categoryLabel}</p>}
        </div>
      </div>}

      <div className={fullPeriod ? 'text-center' : ''}>
        <SectionLabel>Requested period</SectionLabel>
        <p className="text-sm text-ink">
          {fullPeriod
            ? `${formatWeekdayDayMonthYear(request.date_from.slice(0, 10))} to ${formatWeekdayDayMonthYear(request.date_to.slice(0, 10))}`
            : naturalLeavePeriodLabel(request.date_from, request.date_to)}{!periodOnly && ` · ${totalDays} calendar day${totalDays === 1 ? '' : 's'}`}
        </p>
        {!periodOnly && annualLeaveDays != null && (
          <p className="mt-0.5 text-xs text-ink-muted">{annualLeaveDays} annual-leave day{annualLeaveDays === 1 ? '' : 's'}</p>
        )}
        {/* What the old date blocks marked: a start or end on a public
            holiday, as a line of text. */}
        {(publicHolidayFrom || publicHolidayTo) && (
          <p className="mt-0.5 text-xs text-ink-muted">
            {publicHolidayFrom && publicHolidayTo ? 'Starts and ends on a public holiday' : publicHolidayFrom ? 'Starts on a public holiday' : 'Ends on a public holiday'}
          </p>
        )}
      </div>
    </div>
  )
}
