import { useMemo, useState } from 'react'
import { fullDoctorName } from '../lib/doctorNames'
import { ExternalLink, Check } from 'lucide-react'
import { monthsForYear } from '../lib/leaveYearGrid'
import { todayStr, addDays, formatShortDate } from '../lib/dateRange'
import { weekendCoverageSummary, formatWeekendRange, weekendExceptionsForMonth, nextSaturdayToRequestOff } from '../lib/weekendPlanner'
import { useAuth } from '../context/AuthContext'
import LeaveRequestForm from './LeaveRequestForm'
import { WEEKEND_PLANNER_LEAVE_TYPES } from '../lib/leaveRequests'
import Modal from './Modal'
import { monthWeekendMarkers, nextOpenWeekendInYear } from '../lib/weekendYearOverview'
import DateStepper from './DateStepper'
import PlannerRequestPanel, { PANEL_RAIL, PlannerRequestButton } from './PlannerRequestPanel'
import PlannerDetailsCard from './PlannerDetailsCard'

// Small square fill + legend swatch + label per health state — kept to the
// flagRed/flagAmber-bg+flagAmber/success-bg+success roster-state tokens
// (never the capAvailable/capLimited/capNear/capAtCapacity palette, which is
// reserved for the Leave planner's day-capacity heatmap, a different
// concept). Red is a solid fill rather than the -bg+text pairing amber/green
// use — "empty" is the one state genuinely worth calling out at a glance.
const HEALTH_STYLE = {
  green: { square: 'bg-success-bg ring-1 ring-inset ring-success/45', swatch: 'bg-success', label: 'Fully planned' },
  amber: { square: 'bg-flagAmber-bg ring-1 ring-inset ring-flagAmber/45', swatch: 'bg-flagAmber', label: 'Needs staff' },
  red: { square: 'bg-flagRed-bg ring-1 ring-inset ring-flagRed/45', swatch: 'bg-flagRed', label: 'Empty' },
}

// The Weekend Planner's year-overview landing page for admins/clerks — a
// 12-month "which weekends still need staffing" dashboard that fronts the
// existing month-at-a-time grid (WeekendPlannerView, opened via
// onOpenMonth), mirroring AnnualPlannerOverview.jsx's shape for the Annual
// Leave planner. byWeekend is the { [saturday]: { [groupKey]: [entry,...] } }
// Map from groupEntriesByWeekend — the same shape WeekendPlannerView itself
// already works with.
export default function WeekendYearOverview({ year, onYearChange, byWeekend, weekendExceptions = [], displayNames = new Map(), onOpenMonth, onPlanWeekend, onDataChanged }) {
  const { profile } = useAuth()
  const [requestOpen, setRequestOpen] = useState(false)
  const today = todayStr()
  const todayYear = Number(today.slice(0, 4))
  const currentMonth = Number(today.slice(5, 7))
  const [selectedMonth, setSelectedMonth] = useState(todayYear === year ? currentMonth : 1)

  const months = monthsForYear(year)
  const monthCards = months.map(m => ({ ...m, markers: monthWeekendMarkers(m.year, m.month, byWeekend) }))

  const selected = monthCards[selectedMonth - 1]
  const selectedMarkers = selected.markers

  // The nearest weekend (today or later) still short a role, across the
  // whole year already loaded here — not just the currently selected
  // month. Its "Plan now" hands off to WeekendPlannerView (via
  // onPlanWeekend), which scrolls to and opens that exact weekend's
  // add-doctor picker on mount. By definition it's never fully staffed
  // (that's what "needing staff" means), so its fill is only ever amber
  // (some groups filled) or red (none) — the two "still short" HEALTH_STYLE
  // colors, never green.
  const nextOpenWeekend = nextOpenWeekendInYear(year, byWeekend, today)
  const nextOpenWeekendCoverage = nextOpenWeekend ? weekendCoverageSummary(byWeekend.get(nextOpenWeekend)) : null
  const nextOpenWeekendTextClass = nextOpenWeekendCoverage?.filledGroups === 0 ? 'text-flagRed' : 'text-flagAmber'

  const selectedStats = {
    fullyPlanned: selectedMarkers.filter(m => m.health === 'green').length,
    partial: selectedMarkers.filter(m => m.health === 'amber').length,
    empty: selectedMarkers.filter(m => m.health === 'red').length,
  }

  // Weekend exceptions touching the selected month. A weekend straddling a
  // month boundary is listed under both months on purpose — see
  // weekendExceptionsForMonth.
  const selectedExceptions = useMemo(
    () => weekendExceptionsForMonth(weekendExceptions, year, selectedMonth),
    [weekendExceptions, year, selectedMonth],
  )

  return (
    <div>
      <h2 className="font-display text-lg font-semibold text-ink">Weekend Planner</h2>

      {/* ── Main workspace: 3x4 month grid + one sticky rail — bigger cards
          than Annual's own 4-across grid (Weekend cards hold far less
          content — a row of Saturday squares, not a day heatmap — so 3
          across fills the space better without looking sparse). Mobile
          (<lg): rail stacked first, full width. Desktop (lg+): grid + w-72
          sticky rail side by side. ── */}
      <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start">
        {/* min-w-0: a flex item's default min-width is `auto` (its content's
            own min-content size), not 0 — without this, the grid refused to
            shrink below that on desktop and instead squeezed itself and the
            sticky rail beside it into a horizontally-scrolling sliver. */}
        <div data-testid="weekend-year-grid" className="grid w-full min-w-0 grid-cols-2 gap-3 sm:grid-cols-2 lg:flex-1 lg:grid-cols-3">
          {monthCards.map(m => (
            <WeekendMonthCard
              key={m.month}
              month={m}
              isSelected={m.month === selectedMonth}
              // Clicking an unselected month just selects it (updating the
              // inspector); clicking the already-selected one opens its
              // month view — a second click on the same month reads as
              // "open this," not "select this again" (same interaction as
              // AnnualPlannerOverview's MonthCard).
              onSelect={() => m.month === selectedMonth ? onOpenMonth(m.month) : setSelectedMonth(m.month)}
            />
          ))}
        </div>

        {/* The same rail every planner overview hangs beside its grid: the
            request panel on top (the year stepper, then Request weekend
            off — an admin who also works weekends asks from here like
            anyone else; the panel itself hides the button from a viewer
            who cannot submit leave, a clerk say) and the SELECTED MONTH
            card under it, titled by the month the grid has selected. The
            year stepper is this view's only period control. */}
        <div className={`order-first ${PANEL_RAIL}`}>
          {/* Phone: the request button leads, above the panel and its year
              stepper, as on the Annual and Special planners. */}
          <PlannerRequestButton label="Request weekend off" onClick={() => setRequestOpen(true)} className="mb-3 flex lg:hidden" />
          <PlannerRequestPanel
            actionAboveOnPhone
            eyebrow="Weekends · Overview"
            stepper={<DateStepper unit="year" year={year} onChange={onYearChange} showToday={false} centered />}
            actionLabel="Request weekend off"
            onAction={() => setRequestOpen(true)}
          />
          <div data-testid="weekend-year-inspector" className="mt-3">
          <PlannerDetailsCard eyebrow="Selected month" title={`${selected.label} ${year}`}>
            <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-line pt-2">
              <StatCell label="Fully staffed" value={selectedStats.fullyPlanned} colorClass="text-success" bgClass="bg-success-bg ring-1 ring-inset ring-success/45" />
              <StatCell label="Need staff" value={selectedStats.partial} colorClass="text-flagAmber" bgClass="bg-flagAmber-bg ring-1 ring-inset ring-flagAmber/45" />
              <StatCell label="No staff" value={selectedStats.empty} colorClass="text-flagRed" bgClass="bg-flagRed-bg ring-1 ring-inset ring-flagRed/45" />
            </div>

            {/* Weekend exceptions for this month — between the staffing
                counts and Open month, because they qualify those counts: a
                pending exception means the plan above isn't settled yet.
                Both approved and pending are listed (pending italicised and
                badged), and a boundary-straddling weekend appears under both
                its months. These are NOT special leave and carry no
                special-leave capacity weight. Omitted entirely when the
                month has none. */}
            {selectedExceptions.length > 0 && (
              <div data-testid="weekend-exception-list" className="mt-2 border-t border-slate-line pt-2">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
                  Weekend off requests ({selectedExceptions.length})
                </p>
                <ul className="mt-1 space-y-1">
                  {selectedExceptions.map(req => {
                    const isPending = req.status === 'pending'
                    return (
                      <li key={req.id} className="flex items-baseline justify-between gap-2 text-xs">
                        <span className={`min-w-0 truncate ${isPending ? 'italic text-ink-light' : 'text-ink'}`}>
                          <span className="font-semibold">
                            {fullDoctorName(req.profiles, displayNames.get(req.profile_id) || '?')}
                          </span>
                          <span className="text-ink-muted"> · {formatWeekendRange(req.date_from)}</span>
                        </span>
                        <span
                          className={`flex-shrink-0 rounded px-1 py-0.5 text-[10px] font-semibold uppercase leading-none ${
                            isPending ? 'bg-flagAmber-bg text-flagAmber ring-1 ring-inset ring-flagAmber/45' : 'bg-success-bg text-success ring-1 ring-inset ring-success/45'
                          }`}
                        >
                          {isPending ? 'Pending' : 'Approved'}
                        </span>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {/* Outlined: the one filled button on this page is Plan now,
                the action on the weekend that most needs it. */}
            <button
              type="button"
              onClick={() => onOpenMonth(selectedMonth)}
              className="btn-secondary mt-3 flex w-full items-center justify-center gap-1.5 text-sm"
            >
              <ExternalLink className="h-3.5 w-3.5" /> Open month
            </button>
          </PlannerDetailsCard>
          </div>

          {/* Next weekend needing staff — finding the nearest open weekend
              across the whole year belongs with the page that already has
              the whole year loaded. Omitted once every remaining weekend
              this year is fully staffed. Below Selected month rather than
              above it, since Selected month is the section someone's
              actively working from. Urgency still reads via the coloured
              date line (nextOpenWeekendTextClass), not a full tinted
              section background — matches Annual's plain-section styling. */}
          {nextOpenWeekend && (
            <div className="card mt-3 p-4">
              <p className="text-[10px] font-bold uppercase tracking-wide text-ink-muted">Next weekend needing staff</p>
              <p className={`mt-0.5 text-base font-semibold ${nextOpenWeekendTextClass}`}>{formatWeekendRange(nextOpenWeekend)}</p>
              <p className="mt-1 text-sm text-ink-light">
                {nextOpenWeekendCoverage.filledGroups} of {nextOpenWeekendCoverage.totalGroups} groups staffed
              </p>
              <button
                type="button"
                onClick={() => onPlanWeekend(nextOpenWeekend)}
                className="btn-primary mt-2 flex w-full items-center justify-center gap-1.5 text-sm"
              >
                <ExternalLink className="h-3.5 w-3.5" /> Plan now
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Opens on the next weekend this viewer is actually rostered on —
          the one they would be asking about — searched across the whole
          browsed year, as on the doctor's own overview. */}
      {requestOpen && (() => {
        const saturday = nextSaturdayToRequestOff({
          saturdays: monthCards.flatMap(m => m.markers.map(mk => mk.saturday)),
          byWeekend,
          profileId: profile?.id,
          today,
        })
        return (
          <Modal title="Request weekend off" onClose={() => setRequestOpen(false)}>
            <LeaveRequestForm onCancel={() => setRequestOpen(false)}
              initialLeaveType="weekend_exception"
              leaveTypes={WEEKEND_PLANNER_LEAVE_TYPES}
              initialDateFrom={saturday}
              initialDateTo={addDays(saturday, 1)}
              onSubmitted={() => { setRequestOpen(false); onDataChanged?.() }}
            />
          </Modal>
        )
      })()}
    </div>
  )
}

// 3-up grid cell: label on top, big number below, tinted with the same
// -bg fill HEALTH_STYLE uses for the month-grid squares — replaces a
// label/value row so all three counts (fully staffed / needing staff / no
// staff) line up side by side instead of stacking, and the color itself
// (not just the text) doubles as the legend at a glance.
function StatCell({ label, value, colorClass, bgClass }) {
  return (
    <div className={`flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-center ${bgClass}`}>
      <span className="text-xs text-ink-muted">{label}</span>
      <span className={`text-xl font-semibold ${colorClass}`}>{value}</span>
    </div>
  )
}

// One month's compact overview: title + a single row of small squares, one
// per Saturday that month (4, occasionally 5), filled by that weekend's
// health state with a small corner badge — a gap count for anything still
// open, or a solid check for a fully-planned one, so "complete" reads at a
// glance without needing the year-wide totals a separate Select year
// section used to spell out. Mirrors AppLayout.jsx's notification-count
// badge styling for that corner marker.
// overflow-hidden + truncate: a defensive clip — if the grid ever ends up
// narrower than a card's content (fixed-size marker squares, an untruncated
// label), the browser's default is to let that overflow bleed out past the
// card's own box rather than contain it, which is what actually produced
// the "overlapping month text" bug (see MyWeekendYearOverview's identical
// card for the fuller explanation — this is the admin-facing twin).
function WeekendMonthCard({ month, isSelected, onSelect }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={`card overflow-hidden p-3 text-left transition-colors ${isSelected ? 'border-accent ring-2 ring-accent' : 'hover:border-accent/40'}`}
    >
      <span className="block truncate font-display text-sm font-semibold text-ink">{month.label}</span>
      <div className="mt-2.5 flex flex-wrap gap-2 lg:gap-3">
        {month.markers.map(m => {
          const style = HEALTH_STYLE[m.health]
          return (
            <span
              key={m.saturday}
              className="relative h-8 w-8 lg:h-9 lg:w-12"
              title={`${formatShortDate(m.saturday)} — ${style.label}${m.gapCount > 0 ? ` (${m.gapCount} ${m.gapCount === 1 ? 'gap' : 'gaps'})` : ''}`}
            >
              <span className={`block h-8 w-8 rounded-md lg:h-9 lg:w-12 ${style.square}`} />
              {m.gapCount > 0 ? (
                <span className={`absolute -right-1.5 -top-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[9px] font-semibold leading-none text-white ring-1 ring-canvas-raised ${
                  m.health === 'red' ? 'bg-flagRed' : 'bg-flagAmber'
                }`}>
                  {m.gapCount}
                </span>
              ) : (
                <span className="absolute -right-1.5 -top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-success text-on-fill ring-1 ring-canvas-raised">
                  <Check className="h-2.5 w-2.5" strokeWidth={3} />
                </span>
              )}
            </span>
          )
        })}
      </div>
    </button>
  )
}
