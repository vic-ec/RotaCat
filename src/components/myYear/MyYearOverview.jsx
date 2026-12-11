import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { useIsDesktop } from '../../lib/useIsDesktop'
import { formatWeekdayDate, formatShortDateRange, todayStr } from '../../lib/dateRange'
import { LEAVE_TYPE_LABELS } from '../../lib/leaveRequests'
import { leaveDayCountLabel } from '../../lib/leaveCard'
import { coverKind } from '../../lib/myYear'
import { rosterLinkForDate } from '../../lib/myYearData'
import { leaveDestination } from '../../lib/myYearLinks'
import { LeaveTypePill } from '../LeaveTypeIcon'
import { shortWeekdayDate } from '../../lib/whosAway'
import YearGlance, { Legend } from './YearGlance'
import { bandForCode } from '../../lib/shiftBands'
import { BreakdownPanel, BreakdownSheet } from './MonthBreakdown'
import { ActionSheet } from '../ActionSheet'
import DetailInfoButton from '../DetailInfoButton'
import { plural } from '../../lib/text'

const rangeWithYear = r => `${formatShortDateRange(r.from, r.to)} ${r.to.slice(0, 4)}`

// Same shape as My leave's balance card, six figures instead of three:
// six across on desktop, three across on a phone.
// Under Pending requests, when some fall outside the year shown: the dates
// of one ("18–19 Jan 2027"), or how many and which years.
function pendingElsewhereLine(rows = []) {
  if (!rows.length) return null
  if (rows.length === 1) return `${formatShortDateRange(rows[0].date_from, rows[0].date_to)} ${rows[0].date_to.slice(0, 4)}`
  const years = [...new Set(rows.map(r => r.date_from.slice(0, 4)))].join(', ')
  return `${rows.length} in ${years}`
}

// One slim strip of six figures: the label above, the number with its note
// beside it. One row on a desktop; three across, two rows on a phone. The
// allowance is the note under Annual leave left ("of 22"), its rule on
// hover.
export function TotalsCard({ totals, holidaysWorked, lieuOwed }) {
  const stats = [
    { label: 'Annual leave left', value: totals.daysLeft, sub: `of ${totals.allowance}`, title: `${totals.allowance} days a year · resets on 1 January` },
    { label: 'Annual leave booked', value: totals.daysBooked, sub: `${totals.daysTaken} taken · ${totals.daysUpcoming} upcoming` },
    { label: 'Pending leave requests', value: totals.pendingRequests, sub: pendingElsewhereLine(totals.pendingElsewhere) },
    { label: 'Sick days taken', value: totals.sickDays, sub: plural(totals.sickRequests, 'request') },
    { label: 'Public holidays worked', value: holidaysWorked },
    { label: 'Days in lieu owed', value: lieuOwed },
  ]
  return (
    <div className="card overflow-hidden" data-testid="my-year-totals">
      <dl className="-ml-px -mt-px grid grid-cols-3 md:grid-cols-6">
        {stats.map(stat => (
          <div key={stat.label} title={stat.title} className="row-span-2 grid min-w-0 grid-rows-subgrid gap-0 border-l border-t border-slate-line px-3 py-2.5 md:border-t-0 md:px-4">
            <dt className="text-xs font-medium text-ink-muted">{stat.label}</dt>
            <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-1.5">
              <span className="font-display text-2xl font-bold text-ink">{stat.value}</span>
              {stat.sub && <span className="text-xs text-ink-muted">{stat.sub}</span>}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Line({ label, children }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-4 py-3">
      <dt className="text-sm text-ink-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-2 text-sm font-semibold text-ink">{children}</dd>
    </div>
  )
}

export function BreaksCard({ breaks, year, longBreakDays }) {
  const { last, next, longestStretch, noneSinceJoining } = breaks
  const long = last && !last.ongoing && last.daysAgo > longBreakDays
  return (
    <div className="card overflow-hidden" data-testid="my-year-breaks">
      <dl className="divide-y divide-slate-line">
        <Line label={<span className="inline-flex items-center gap-1">Last break<DetailInfoButton text="A break is 5 or more days of annual leave in a row." label="What counts as a break" /></span>}>
          {noneSinceJoining ? 'None since joining' : (
            <>
              <span>{rangeWithYear(last)} · {last.ongoing ? 'on a break now' : `${plural(last.daysAgo, 'day')} ago`}</span>
              {long && <span className="chip-amber rounded-full px-2 py-0.5 text-xs font-medium">Over {longBreakDays} days</span>}
            </>
          )}
        </Line>
        <Line label={`Longest stretch without a break in ${year}`}>{plural(longestStretch, 'day')}</Line>
        <Line label="Next booked break">
          {next ? `${rangeWithYear(next)} · in ${plural(next.daysAway, 'day')}` : 'None booked'}
        </Line>
      </dl>
    </div>
  )
}

const COVER_LINE = { not_covered: 'Shift not covered', open_locum: 'Open locum slot' }

const linkClass = 'inline-flex min-h-[44px] items-center whitespace-nowrap text-sm font-medium text-accent hover:text-accent-dark md:min-h-0'
const chipBase = 'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold'

// What a day holds, as the Today panel and the desktop day row show it:
// only what's on (the shift as a teal chip, the leave as its coloured
// chip; both only when both are on record, e.g. rostered then sick), or
// "Off". One link: the leave's (planner, request) or the roster's.
function useDayFacts(day, { data, profileId, isAdmin, own }) {
  const teamLeaveFits = useIsDesktop(1024)
  const { leave, shift } = day
  const cameOff = shift && (shift.vacated_profile_id === profileId || (shift.profile_id === profileId && leave && !shift.is_locum))
  const kind = cameOff ? coverKind(shift, profileId) : null
  const coverName = kind === 'colleague'
    ? (data.names[shift.profile_id] || 'a colleague')
    : kind === 'locum' ? (String(shift.locum_name || '').trim() || data.names[shift.profile_id] || 'a locum') : null
  const published = data.publishedMonths.has(day.date.slice(0, 7))
  // The shift type's label already says its times ("Weekend 08:00–20:00").
  const shiftLabel = shift?.shift_types?.label || shift?.shift_types?.code || 'Shift'
  const rosterTo = rosterLinkForDate(data.monthIds, day.date, shift ? { entry: shift.id, mark: true } : { doctor: profileId, mark: true })
  const dest = leave && leaveDestination(leave, { isAdmin, own, wide: teamLeaveFits, profileId, teamLeave: true })
  // "Planner ›" whichever planner it is: the link still opens the one the
  // leave belongs on (Annual or Special), and the short label fits on the
  // line beside the leave.
  const shortLabel = /planner/i.test(dest?.label || '') ? 'Planner' : dest?.label
  const link = dest ? { to: dest.to, label: `${shortLabel} ›`, aria: `Open in ${dest.label}` }
    : rosterTo ? { to: rosterTo, label: 'Roster ›', aria: 'Open this day on the roster' } : null
  const capturedBy = leave?.submitted_by && leave.submitted_by !== leave.profile_id ? data.names[leave.submitted_by] : null
  const coverText = kind ? (COVER_LINE[kind] ? COVER_LINE[kind].toLowerCase() : `covered by ${coverName}`) : ''
  return { leave, shift, shiftLabel, published, link, capturedBy, coverText }
}

// What a day holds, split in two: the title (the leave's pill and name,
// the shift's chip, or "Off") and the details (the shift taken off and
// who covered it, who captured it, the dates, the public holiday).
function dayTitle(day, facts) {
  const { leave, shift, shiftLabel, published } = facts
  if (leave) {
    return (
      <span data-testid="day-leave" className="flex min-w-0 items-center gap-2">
        <LeaveTypePill leaveType={leave.leave_type} className="text-[12px]" />
        <span className="truncate font-semibold text-ink">{LEAVE_TYPE_LABELS[leave.leave_type] || 'Leave'}</span>
      </span>
    )
  }
  if (shift) {
    // Filled in the shift's roster colour: light, mid, dark teal through
    // the day, plum at night.
    const band = bandForCode(shift.shift_types?.code)
    const fill = band ? `border-transparent ${band.fill} ${band.text}` : 'border-accent/35 bg-accent-tint text-accent-dark'
    return <span data-testid="day-shift" className={`${chipBase} ${fill}`}>{shiftLabel}{day.onCall ? ' · on call' : ''}</span>
  }
  return <span data-testid="day-off" className="font-semibold text-ink-light">{day.onCall ? 'On call' : published ? 'Off' : 'No published roster yet'}</span>
}

function dayDetails(day, facts) {
  const { leave, shift, shiftLabel, capturedBy, coverText } = facts
  const parts = []
  if (leave) {
    parts.push(shift ? `off ${shiftLabel}${coverText ? ` · ${coverText}` : ''}` : `${formatShortDateRange(leave.date_from, leave.date_to)} · ${leaveDayCountLabel(leave)}`)
    if (capturedBy) parts.push(`captured by ${capturedBy}`)
  }
  if (day.holidayName) parts.push(`Public holiday · ${day.holidayName}`)
  return parts.join(' · ')
}

function DayWhat({ day, facts }) {
  const details = dayDetails(day, facts)
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {dayTitle(day, facts)}
      {details && <span className="text-xs text-ink-muted">{details}</span>}
    </span>
  )
}

// The Today panel (a phone): "Today · Sat 28 Nov" with the link on that
// same row, and under it what the day holds. Also a tapped day's sheet
// body (no heading of its own there: the sheet's title is the date).
function DayCard({ day, data, profileId, isAdmin, own, heading = true }) {
  const facts = useDayFacts(day, { data, profileId, isAdmin, own })
  const isToday = day.date === todayStr()
  const link = facts.link && <Link to={facts.link.to} aria-label={facts.link.aria} className={`${linkClass} flex-shrink-0`}>{facts.link.label}</Link>
  return (
    <div className={heading ? 'card mb-2 px-3.5 py-2.5' : ''} data-testid={heading ? 'selected-day-card' : undefined}>
      {heading ? (
        <div className="flex items-center justify-between gap-3">
          <p className="min-w-0 truncate text-sm">
            <span className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">{isToday ? 'Today' : 'Selected'}</span>
            <span className="text-ink-muted"> · </span>
            <span className="font-display font-semibold text-ink">{shortWeekdayDate(day.date)}</span>
          </p>
          {link}
        </div>
      ) : (
        // The sheet (its title is the date): what the day holds, with the
        // link on the same line at the right. Centred on each other: the
        // link is a 44px tap target, taller than the text beside it.
        <div className="flex min-h-[44px] items-center justify-between gap-3">
          <DayWhat day={day} facts={facts} />
          {link}
        </div>
      )}
      {heading && <div className="mt-1"><DayWhat day={day} facts={facts} /></div>}
    </div>
  )
}

// The day row (a desktop), under the grid: today or the day clicked.
// First line: date, what it is (leave, shift or Off) and the link at the
// right (and × back to today); the details on a second line under it, so
// nothing wraps.
function DayRow({ day, data, profileId, isAdmin, own, onClose, bare = false }) {
  const facts = useDayFacts(day, { data, profileId, isAdmin, own })
  const isToday = day.date === todayStr()
  const details = dayDetails(day, facts)
  return (
    <div className={bare ? 'mt-4 border-t border-slate-line pt-3' : 'card mb-2 px-4 py-2'} data-testid="selected-day-card">
      <div className="flex items-center gap-x-3">
        <p className="flex-shrink-0 text-sm">
          <span className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">{isToday ? 'Today' : 'Selected'}</span>
          <span className="text-ink-muted"> · </span>
          <span className="font-display font-semibold text-ink">{formatWeekdayDate(day.date)}</span>
        </p>
        <span aria-hidden="true" className="h-5 w-px flex-shrink-0 bg-slate-line" />
        <span className="min-w-0 text-sm">{dayTitle(day, facts)}</span>
        {/* min-h: the × (28px) only shows for a day other than today, and
            without a floor the Today row came out shorter than Selected. */}
        <span className="ml-auto flex min-h-[28px] flex-shrink-0 items-center gap-3">
          {facts.link && <Link to={facts.link.to} aria-label={facts.link.aria} className={linkClass}>{facts.link.label}</Link>}
          {onClose && !isToday && (
            <button type="button" onClick={onClose} aria-label="Back to today" className="btn-close h-7 w-7 text-ink-muted">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </span>
      </div>
      {details && <p className="mt-1 text-xs text-ink-muted" data-testid="day-details">{details}</p>}
    </div>
  )
}

export default function MyYearOverview({
  year, totals, days, breaks, lieu, holidaysWorked, data, profileId, isAdmin, own = false, showLate = false, selectedDate, onSelectDate,
  shifts, leaveMonths, shiftLines,
}) {
  const isDesktop = useIsDesktop(768)
  // A phone: the Today panel above the grid; a day tapped in an opened
  // month opens in a sheet where it was tapped.
  const [sheetDate, setSheetDate] = useState(null)
  const sheetDay = sheetDate ? days.find(d => d.date === sheetDate) : null
  // Desktop: the day clicked, else today (this year). Another year starts
  // on nothing, with a prompt. Phone: today.
  const todayDay = days.find(d => d.date === todayStr()) || null
  const selected = isDesktop
    ? ((selectedDate && days.find(d => d.date === selectedDate)) || todayDay)
    : todayDay

  // The month totals each row ends in, and the breakdown behind them.
  const monthTotals = shifts.months.map((m, i) => ({ shifts: m.total, nights: m.nights, leave: leaveMonths[i].leave, sick: leaveMonths[i].sick }))
  const [breakdown, setBreakdown] = useState(null) // { month, tab }
  const triggerRef = useRef(null)
  const openBreakdown = (month, tab, el) => { triggerRef.current = el; setBreakdown({ month, tab }) }
  const closeBreakdown = () => { setBreakdown(null); triggerRef.current?.focus?.() }
  const breakdownProps = breakdown && {
    month: breakdown.month,
    year,
    tab: breakdown.tab,
    onTab: tab => setBreakdown(b => ({ ...b, tab })),
    onClose: closeBreakdown,
    lines: shiftLines,
    tally: shifts.months[breakdown.month],
    leave: leaveMonths[breakdown.month],
  }

  return (
    <div className="space-y-4 md:space-y-5">
      <TotalsCard totals={totals} holidaysWorked={holidaysWorked} lieuOwed={lieu.owed} />

      {isDesktop ? (
        <>
          <section className="card p-4 lg:p-5" aria-labelledby="year-glance-heading">
            <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
              <h2 id="year-glance-heading" className="font-display text-base font-semibold text-ink">Year at a glance · {year}</h2>
              <Legend days={days} showLate={showLate} profileId={profileId} className="ml-auto justify-end" />
            </div>
            <YearGlance
              days={days}
              year={year}
              selectedDate={selected?.date || null}
              openOn={selected?.date || null}
              onSelect={onSelectDate}
              showLate={showLate}
              profileId={profileId}
              totals={monthTotals}
              onBreakdown={openBreakdown}
            />
            <p className="mt-3 text-xs text-ink-muted">Click a month to open its strip. Click a day for its detail. Click a Shifts, Nights, Leave or Sick total for its breakdown.</p>
          </section>
          <div className="grid grid-cols-2 items-start gap-4">
            {selected
              ? <DayRow day={selected} data={data} profileId={profileId} isAdmin={isAdmin} own={own} onClose={() => onSelectDate(null)} />
              : <p className="card px-4 py-3 text-sm text-ink-muted" data-testid="selected-day-card">Pick a day in the year to see what it holds.</p>}
            <BreaksCard breaks={breaks} year={year} longBreakDays={data.settings.longBreakDays} />
          </div>
        </>
      ) : (
        <section className="min-w-0">
          <h2 className="mb-2 text-sm font-semibold text-ink">Year at a glance · {year}</h2>
          {selected && <DayCard day={selected} data={data} profileId={profileId} isAdmin={isAdmin} own={own} />}
          <div className="card p-4">
            <YearGlance
              days={days}
              year={year}
              selectedDate={sheetDate}
              openOn={todayStr()}
              onSelect={setSheetDate}
              showLate={showLate}
              profileId={profileId}
              totals={monthTotals}
              onBreakdown={openBreakdown}
            />
          </div>
        </section>
      )}

      {!isDesktop && sheetDay && (
        <ActionSheet title={formatWeekdayDate(sheetDay.date)} onClose={() => setSheetDate(null)}>
          <div className="px-3 pb-2" data-testid="day-sheet">
            <DayCard day={sheetDay} data={data} profileId={profileId} isAdmin={isAdmin} own={own} heading={false} />
          </div>
        </ActionSheet>
      )}

      {breakdownProps && (isDesktop ? <BreakdownPanel {...breakdownProps} /> : <BreakdownSheet {...breakdownProps} />)}

      {!isDesktop && (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-ink">Breaks</h2>
          <BreaksCard breaks={breaks} year={year} longBreakDays={data.settings.longBreakDays} />
        </section>
      )}
    </div>
  )
}
