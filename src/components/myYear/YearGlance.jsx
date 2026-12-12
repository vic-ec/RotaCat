import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useIsDesktop } from '../../lib/useIsDesktop'
import { MONTH_ABBR, todayStr, dayOfWeek } from '../../lib/dateRange'
import { leaveGroupInk, leaveTypeInk, LEAVE_GROUP_OPTIONS } from '../../lib/leaveMatrix'
import { LEAVE_TYPE_LABELS, SPECIAL_LEAVE_TYPES, leaveTypeCode } from '../../lib/leaveRequests'
import { daysByMonth, dayPill, monthKeyItems, monthTotalsLine } from '../../lib/myYear'
import { bandForCode, startForCode } from '../../lib/shiftBands'
import { WEEKDAY_SHORT_MONDAY_FIRST } from '../../lib/plannerCalendar'
import { plannerMonthLink } from '../../lib/myYearLinks'
import LeaveTypeIcon, { LeaveTypePill } from '../LeaveTypeIcon'
import SectionBar from '../SectionBar'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const WEEKDAY_LETTER = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

// "18 Nov: Sick leave" — the square's title and accessible name, so the
// colour is never the only thing saying what a day is.
function dayLabel(day, { showLate = false, profileId = null } = {}) {
  const [, m, d] = day.date.split('-').map(Number)
  const parts = []
  if (day.leave) parts.push(LEAVE_TYPE_LABELS[day.leave.leave_type] || 'Leave')
  else if (shiftStart(day, profileId)) parts.push(`${shiftStart(day, profileId)}h shift`)
  if (day.holidayName) parts.push(day.holidayName)
  if (day.onCall) parts.push('On call')
  if (showLate && day.late) parts.push('Late arrival')
  return `${d} ${MONTH_ABBR[m - 1]}${parts.length ? `: ${parts.join(', ')}` : ''}`
}

// Leave takes its group's colour (--leave-ink-*, so it follows the theme);
// a free day light grey, a free weekend day a shade darker.
// A worked shift: a stronger step of the roster's ramp than the calendar
// pills use (those carry text; a square is a few pixels and must still read
// against the grey of a day off). Teal in three well-spaced steps through
// the day; deep plum for the nights, clear of sick red and parental pink.
const SHIFT_SQUARE = {
  '08': 'var(--square-08)',
  '12': 'var(--square-12)',
  '13': 'var(--square-12)',
  '15': 'var(--square-15)',
  '20': 'var(--square-night-20)',
  '22': 'var(--square-night-22)',
}
function shiftStart(day, profileId) {
  const e = day.shift
  if (!profileId || !e || e.profile_id !== profileId || !e.shift_types) return null
  return startForCode(e.shift_types.code)
}

function squareStyle(day, isToday = false, profileId = null) {
  // Today: solid accent, whatever the day holds (the panel under the grid
  // says what that is), so it stands out from every leave colour.
  if (isToday) return { backgroundColor: 'rgb(var(--color-accent))' }
  if (day.leaveGroup) {
    const ink = leaveGroupInk(day.leaveGroup)
    return { backgroundColor: `color-mix(in srgb, ${ink} 62%, transparent)` }
  }
  const start = shiftStart(day, profileId)
  if (start && SHIFT_SQUARE[start]) return { backgroundColor: SHIFT_SQUARE[start] }
  // A day off, weekend or not: an empty square with a hairline outline, so
  // only the shifts and leave carry colour.
  return { backgroundColor: 'transparent', boxShadow: 'inset 0 0 0 1px var(--square-off-line)' }
}

function Square({ day, showLate, selected, onSelect, interactive, profileId = null }) {
  const isToday = day.date === todayStr()
  const label = `${dayLabel(day, { showLate, profileId })}${isToday ? ' (today)' : ''}`
  // Today wears an accent ring as well as the fill; a selected day that is
  // not today, an ink ring.
  const ring = isToday
    ? 'ring-2 ring-accent ring-offset-1 ring-offset-canvas-raised'
    : selected ? 'ring-2 ring-ink ring-offset-1 ring-offset-canvas-raised' : ''
  const className = `relative block aspect-square w-full rounded-[3px] ${day.holidayName ? 'outline outline-1 -outline-offset-1 outline-ink' : ''} ${ring}`
  const dot = showLate && day.late && (
    <span aria-hidden="true" data-testid="late-dot" className="absolute right-0 top-0 h-1.5 w-1.5 rounded-full bg-ink ring-1 ring-canvas-raised" />
  )
  if (!interactive) {
    return <span role="img" aria-label={label} title={label} data-date={day.date} data-today={isToday || undefined} className={className} style={squareStyle(day, isToday, profileId)}>{dot}</span>
  }
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={selected}
      data-date={day.date}
      onClick={() => onSelect(day.date)}
      data-today={isToday || undefined}
      className={`${className} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent`}
      style={squareStyle(day, isToday, profileId)}
    >
      {dot}
    </button>
  )
}

const PILL = 'inline-flex h-[18px] min-w-[30px] items-center justify-center rounded-[7px] px-1 text-[11px] font-bold leading-none'

// The coloured pill a calendar day carries (see dayPill): a shift's start
// in its roster colour (teal day, rose night), a leave code in its leave
// colour, or OC.
function DayPill({ pill, className = '' }) {
  if (!pill) return null
  if (pill.kind === 'leave') {
    const ink = leaveTypeInk(pill.leaveType)
    return (
      <span className={`${PILL} border ${className}`} style={{ color: ink, backgroundColor: `color-mix(in srgb, ${ink} 14%, rgb(var(--color-canvas-raised)))`, borderColor: `color-mix(in srgb, ${ink} 40%, transparent)` }}>
        {pill.text}
      </span>
    )
  }
  if (pill.kind === 'shift') {
    const band = bandForCode(pill.code)
    return <span className={`${PILL} ${band ? `${band.fill} ${band.text}` : 'bg-shift-08 text-accent-dark'} ${className}`}>{pill.text}</span>
  }
  return <span className={`${PILL} bg-accent-light text-accent-dark ${className}`}>{pill.text}</span>
}

// The month calendar's key: only what that month shows (monthKeyItems).
// The shifts on one line ("08h Day · 12h / 13h Midday · 15h Late · 20h 22h
// Night"), then each leave type as its icon and code, on call, times
// changed, late arrivals and "Empty: off".
export function MonthKey({ monthDays, profileId, showLate = false }) {
  const k = monthKeyItems(monthDays, profileId, { showLate })
  const item = 'flex items-center gap-1'
  const others = k.leave.length || k.onCall || k.adjusted || k.late || k.empty
  return (
    <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-ink-muted" aria-label="Calendar key" role="group" data-testid="month-key">
      {k.shifts.length > 0 && (
        <ul className="contents" data-testid="month-key-shifts">
          {k.shifts.map(s => (
            <li key={s.kind} className={item}>
              {/* Midday's starts share a colour, so one pill ("12h / 13h");
                  the nights are two plums, so a pill each. */}
              {s.kind === 'night'
                ? s.starts.map(x => <DayPill key={x.start} pill={{ kind: 'shift', text: `${x.start}h`, code: x.code }} />)
                : <DayPill pill={{ kind: 'shift', text: s.starts.map(x => `${x.start}h`).join(' / '), code: s.starts[0].code }} />}
              <span className="ml-0.5">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
      {others ? (
        <ul className="contents">
          {k.leave.map(t => (
            <li key={t} className={`${item} gap-1.5`}><LeaveTypePill leaveType={t} className="text-[13px]" />{LEAVE_TYPE_LABELS[t] || 'Leave'}</li>
          ))}
          {k.onCall && <li className={`${item} gap-1.5`}><DayPill pill={{ kind: 'oncall', text: 'OC' }} />On call</li>}
          {k.adjusted && <li>* times changed</li>}
          {k.late && <li className={`${item} gap-1.5`}><span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-ink" />Late arrival</li>}
          {k.empty && <li>Empty: off</li>}
        </ul>
      ) : null}
    </div>
  )
}

// Under the grid: today, the leave groups the year holds, public
// holidays and late arrivals.
const SQUARE_KINDS = [['Day', ['08']], ['Midday', ['12', '13']], ['Late', ['15']], ['Night', ['20', '22']]]

export function Legend({ days, showLate, profileId = null, className = 'mt-4' }) {
  const groups = LEAVE_GROUP_OPTIONS.filter(g => days.some(d => d.leaveGroup === g.key))
  const worked = new Set(days.filter(d => !d.leave).map(d => shiftStart(d, profileId)).filter(Boolean))
  const kinds = SQUARE_KINDS.filter(([, starts]) => starts.some(st => worked.has(st)))
  const sample = 'inline-block h-3 w-3 rounded-[3px]'
  return (
    <ul className={`${className} flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted`} aria-label="Legend">
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={sample} style={{ backgroundColor: 'rgb(var(--color-accent))' }} />Today
      </li>
      {kinds.map(([label, starts]) => (
        <li key={label} className="flex items-center gap-1.5" data-testid="legend-shift">
          <span aria-hidden="true" className={sample} style={{ backgroundColor: SHIFT_SQUARE[starts.find(st => worked.has(st))] }} />{label}
        </li>
      ))}
      {groups.map(g => (
        <li key={g.key} className="flex items-center gap-1.5"><LeaveTypeIcon groupKey={g.key} size="sm" />{g.label}</li>
      ))}
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={sample} style={{ boxShadow: 'inset 0 0 0 1px var(--square-off-line)' }} />Off
      </li>
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`${sample} outline outline-1 -outline-offset-1 outline-ink`} />Public holiday
      </li>
      {showLate && days.some(d => d.late) && (
        <li className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-ink" />Late arrival
        </li>
      )}
    </ul>
  )
}

// A month as a Monday-first calendar (the planners' Mo–Su), each day a
// plain cell holding its date and one coloured pill: the shift's start,
// the leave code, OC, or nothing for a day off (see dayPill). Today's cell
// is filled in the accent. A phone opens one from a month row; a desktop
// shows it beside the year grid, with ‹ › to step months (`onPrev`/`onNext`).
export function MonthCalendar({ year, monthIndex, monthDays, selectedDate, onSelect, showLate, profileId, onPrev = null, onNext = null, tall = false, withKey = false, line = null }) {
  // The Special planner only when the month's leave is special leave (it
  // doesn't show sick leave); the Annual planner otherwise.
  const leaveDays = monthDays.filter(d => d.leave)
  const special = leaveDays.some(d => SPECIAL_LEAVE_TYPES.includes(d.leave.leave_type)) && !leaveDays.some(d => d.leave.leave_type === 'annual')
  const lead = (new Date(year, monthIndex, 1).getDay() + 6) % 7
  const today = todayStr()
  const arrow = 'flex h-7 w-7 items-center justify-center rounded-md border border-slate-line text-ink-muted hover:bg-canvas-sunken disabled:opacity-40'
  return (
    <div className="pb-3 pt-1" data-testid="month-calendar">
      <div className="mb-2 flex items-center gap-2">
        {onPrev && <button type="button" onClick={onPrev} disabled={monthIndex === 0} aria-label="Previous month" className={arrow}><ChevronLeft className="h-4 w-4" /></button>}
        {/* A phone names the month in its row or section header, so its
            breakdown line takes the name's place here. */}
        {line || <span className="text-sm font-semibold text-ink">{MONTH_NAMES[monthIndex]} {year}</span>}
        {onNext && <button type="button" onClick={onNext} disabled={monthIndex === 11} aria-label="Next month" className={arrow}><ChevronRight className="h-4 w-4" /></button>}
        <Link to={plannerMonthLink(year, monthIndex + 1, { special })} className="ml-auto flex-shrink-0 whitespace-nowrap text-sm font-medium text-accent hover:text-accent-dark">
          {special ? 'Special' : 'Annual'} planner ›
        </Link>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-semibold text-ink-muted" aria-hidden="true">
        {WEEKDAY_SHORT_MONDAY_FIRST.map(d => <span key={d}>{d}</span>)}
      </div>
      <div className="mt-1 grid grid-cols-7 gap-1">
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} aria-hidden="true" />)}
        {monthDays.map(day => {
          const isToday = day.date === today
          const selected = day.date === selectedDate
          const pill = dayPill(day, profileId, leaveTypeCode)
          const label = `${dayLabel(day, { showLate })}${pill?.kind === 'shift' ? `, ${pill.text} shift` : ''}${isToday ? ' (today)' : ''}`
          return (
            <button
              key={day.date}
              type="button"
              aria-label={label}
              aria-pressed={selected}
              data-date={day.date}
              data-today={isToday || undefined}
              onClick={() => onSelect(day.date)}
              className={`relative flex items-center justify-center rounded-md border pt-3 ${tall ? 'h-[52px]' : 'aspect-square'} ${
                isToday ? 'border-accent bg-accent' : 'border-slate-line bg-canvas-raised hover:bg-canvas-sunken'
              } ${day.holidayName ? 'outline outline-1 -outline-offset-1 outline-ink' : ''} ${selected && !isToday ? 'ring-2 ring-ink ring-offset-1 ring-offset-canvas-raised' : ''}`}
            >
              <span className={`absolute left-1.5 top-1 text-[10px] font-semibold leading-none ${isToday ? 'text-on-fill' : 'text-ink-light'}`}>{Number(day.date.slice(8, 10))}</span>
              <DayPill pill={pill} />
              {showLate && day.late && <span aria-hidden="true" className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${isToday ? 'bg-on-fill' : 'bg-ink'}`} />}
            </button>
          )
        })}
      </div>
      {withKey && <div className="mt-3"><MonthKey monthDays={monthDays} profileId={profileId} showLate={showLate} /></div>}
    </div>
  )
}

// Desktop: one square per day, weeks as columns, rows Monday to Sunday.
// Phone: one row per month, 31 squares across (too small to tap one); a
// tap on a row opens that month in place as a calendar to pick a day from,
// with the planner a link in its header. One month open at a time; it
// starts on the selected day's month.
// `openOn`: the date whose month starts open on a phone (today), else the
// selected day's.
// The current month's name is in the accent, as on the Rotations table.
export default function YearGlance({ days, year, selectedDate, onSelect, showLate = false, openOn = null, profileId = null, totals = null, onBreakdown = null }) {
  const isDesktop = useIsDesktop(768)
  const today = todayStr()
  const currentMonth = today.startsWith(`${year}-`) ? Number(today.slice(5, 7)) - 1 : null
  const startDate = openOn || selectedDate
  const startMonth = startDate && startDate.startsWith(`${year}-`) ? Number(startDate.slice(5, 7)) - 1 : null
  const [openMonth, setOpenMonth] = useState(startMonth)
  // This year on a phone: Coming months open, Previous months folded.
  const [folded, setFolded] = useState({ coming: false, previous: true })

  if (!isDesktop) {
    const months = daysByMonth(days)
    const monthLine = i => (onBreakdown && totals?.[i] ? <MonthLine month={i} totals={totals} onBreakdown={onBreakdown} /> : null)
    const monthRow = i => {
      const monthDays = months[i]
      const leaveDays = monthDays.filter(d => d.leave)
      const summary = leaveDays.length === 0 ? 'no leave' : `${leaveDays.length} day${leaveDays.length === 1 ? '' : 's'} on leave`
      const open = openMonth === i
      return (
        <li key={i}>
          <button
            type="button"
            onClick={() => setOpenMonth(open ? null : i)}
            aria-expanded={open}
            aria-label={`${MONTH_NAMES[i]}: ${summary}. ${open ? 'Close' : 'Open'} the month to pick a day`}
            className={`-mx-2 flex min-h-[44px] w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left active:bg-row-selected ${open ? 'bg-row-selected' : ''}`}
          >
            <span className={`w-8 flex-shrink-0 text-xs ${i === currentMonth ? 'font-bold text-accent' : 'font-semibold text-ink'}`} data-current-month={i === currentMonth || undefined}>{MONTH_ABBR[i]}</span>
            <span className="grid min-w-0 flex-1 gap-[2px]" style={{ gridTemplateColumns: 'repeat(31, minmax(0, 1fr))' }}>
              {monthDays.map(day => <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} profileId={profileId} />)}
            </span>
            <ChevronDown className={`h-4 w-4 flex-shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open && (
            <>
              <MonthCalendar year={year} monthIndex={i} monthDays={monthDays} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} withKey line={monthLine(i)} />
            </>
          )}
        </li>
      )
    }

    // This year: this month first (its calendar open), then the coming
    // months, then the previous ones (newest first, folded), as the
    // doctors' planners order them, so the year's past isn't a long
    // scroll. Another year: January to December.
    if (currentMonth !== null) {
      const coming = months.map((_, i) => i).filter(i => i > currentMonth)
      const previous = months.map((_, i) => i).filter(i => i < currentMonth).reverse()
      return (
        <div data-testid="year-glance-months">
          <p className="sheen-divider" data-current-month>This month · {MONTH_NAMES[currentMonth]}</p>
          <div data-testid="year-glance-this-month">
            <MonthCalendar year={year} monthIndex={currentMonth} monthDays={months[currentMonth]} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} withKey line={monthLine(currentMonth)} />
          </div>
          {coming.length > 0 && (
            <section className="mt-2" aria-label="Coming months">
              <SectionBar label="Coming months" count={coming.length} collapsed={folded.coming} onToggle={() => setFolded(f => ({ ...f, coming: !f.coming }))} surround="card" />
              {!folded.coming && <ul className="mt-1 divide-y divide-slate-line">{coming.map(monthRow)}</ul>}
            </section>
          )}
          {previous.length > 0 && (
            <section className="mt-2" aria-label="Previous months">
              <SectionBar label="Previous months" count={previous.length} collapsed={folded.previous} onToggle={() => setFolded(f => ({ ...f, previous: !f.previous }))} surround="card" />
              {!folded.previous && <ul className="mt-1 divide-y divide-slate-line">{previous.map(monthRow)}</ul>}
            </section>
          )}
        </div>
      )
    }

    return (
      <div data-testid="year-glance-months">
        <ul className="divide-y divide-slate-line">
          {months.map((_, i) => monthRow(i))}
        </ul>
      </div>
    )
  }

  return (
    <MonthRows
      days={days}
      year={year}
      selectedDate={selectedDate}
      onSelect={onSelect}
      showLate={showLate}
      profileId={profileId}
      totals={totals}
      onBreakdown={onBreakdown}
      currentMonth={currentMonth}
      openMonth={openMonth}
      setOpenMonth={setOpenMonth}
    />
  )
}

// A phone: over an open month's calendar, "6 shifts · 1 night" (and its
// leave and sick days when it has any), one button opening its breakdown.
function MonthLine({ month, totals, onBreakdown }) {
  if (!onBreakdown || !totals?.[month]) return null
  return (
    <button
      type="button"
      onClick={e => onBreakdown(month, 'shifts', e.currentTarget)}
      aria-label={`${MONTH_NAMES[month]} breakdown: ${monthTotalsLine(totals[month], { always: false })}`}
      className="flex min-h-[44px] min-w-0 items-center text-left text-[13px] font-medium leading-tight text-accent underline decoration-accent/40 underline-offset-2"
      data-testid="month-line"
    >
      {monthTotalsLine(totals[month], { always: false })}
    </button>
  )
}

const TOTAL_COLUMNS = [
  { key: 'shifts', label: 'Shifts', tab: 'shifts' },
  { key: 'nights', label: 'Nights', tab: 'nights' },
  { key: 'leave', label: 'Leave', tab: 'leave' },
  { key: 'sick', label: 'Sick', tab: 'leave' },
]

// The Special planner only when the month's leave is special leave (it
// doesn't show sick leave); the Annual planner otherwise.
function plannerFor(year, monthIndex, monthDays) {
  const leaveDays = monthDays.filter(d => d.leave)
  const special = leaveDays.some(d => SPECIAL_LEAVE_TYPES.includes(d.leave.leave_type)) && !leaveDays.some(d => d.leave.leave_type === 'annual')
  return { to: plannerMonthLink(year, monthIndex + 1, { special }), label: `${special ? 'Special' : 'Annual'} planner ›` }
}

// The open month under its row (desktop): 31 equal cells, each its
// weekday letter, date and pill (the shift start or leave code, dayPill).
function DayStrip({ year, monthIndex, monthDays, selectedDate, onSelect, showLate, profileId, totals }) {
  const today = todayStr()
  const planner = plannerFor(year, monthIndex, monthDays)
  return (
    <div className="my-1 rounded-lg border border-slate-line bg-canvas-raised p-2.5" data-testid="month-strip">
      <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm font-semibold text-ink">{MONTH_NAMES[monthIndex]} {year}</span>
        <span className="text-xs text-ink-muted" data-testid="month-strip-totals">{monthTotalsLine(totals)}</span>
        <Link to={planner.to} className="ml-auto text-sm font-medium text-accent hover:text-accent-dark">{planner.label}</Link>
      </div>
      <div className="grid gap-[3px]" style={{ gridTemplateColumns: 'repeat(31, minmax(0, 1fr))' }}>
        {monthDays.map(day => {
          const isToday = day.date === today
          const selected = day.date === selectedDate
          const pill = dayPill(day, profileId, leaveTypeCode)
          const label = `${dayLabel(day, { showLate })}${pill?.kind === 'shift' ? `, ${pill.text} shift` : ''}${isToday ? ' (today)' : ''}`
          return (
            <button
              key={day.date}
              type="button"
              aria-label={label}
              aria-pressed={selected}
              data-date={day.date}
              data-today={isToday || undefined}
              onClick={() => onSelect(day.date)}
              className={`relative flex min-w-0 flex-col items-center rounded-md border px-0 pb-1 pt-0.5 ${
                isToday ? 'border-accent bg-accent text-on-fill' : `border-slate-line ${day.weekend ? 'bg-ink/[0.05]' : 'bg-canvas-raised'} hover:bg-row-selected`
              } ${day.holidayName ? 'outline outline-1 -outline-offset-1 outline-ink' : ''} ${selected && !isToday ? 'ring-2 ring-ink ring-offset-1 ring-offset-canvas-raised' : ''}`}
            >
              <span className={`text-[9px] font-semibold leading-tight ${isToday ? '' : 'text-ink-muted'}`} aria-hidden="true">{WEEKDAY_LETTER[dayOfWeek(day.date)]}</span>
              <span className={`text-xs font-semibold leading-tight ${isToday ? '' : 'text-ink'}`}>{Number(day.date.slice(8, 10))}</span>
              <span className="mt-0.5 flex h-[16px] items-center">{pill && <DayPill pill={pill} className="!h-[14px] !min-w-0 !px-0.5 !text-[9px]" />}</span>
              {showLate && day.late && <span aria-hidden="true" className={`absolute right-0.5 top-0.5 h-1.5 w-1.5 rounded-full ${isToday ? 'bg-on-fill' : 'bg-ink'}`} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Desktop: one row per month, 31 squares across, then that month's
// Shifts, Nights, Leave and Sick, each a button that opens its breakdown.
// A click on a month name or a square opens that month's day strip under
// its row (one at a time); a square also selects its day. The squares
// shrink with the page; under about 12px the rows scroll sideways with the
// month names kept in place.
function MonthRows({ days, year, selectedDate, onSelect, showLate, profileId, totals, onBreakdown, currentMonth, openMonth, setOpenMonth }) {
  const months = daysByMonth(days)
  const template = { gridTemplateColumns: '2.75rem repeat(31, minmax(12px, 1fr)) repeat(4, 3.25rem)' }
  const pick = date => { setOpenMonth(Number(date.slice(5, 7)) - 1); onSelect(date) }
  return (
    <div className="overflow-x-auto" data-testid="year-glance-rows">
      <div className="min-w-[640px]">
        <div className="grid items-end gap-x-[3px] pb-1 text-[10px] font-medium leading-none text-ink-muted" style={template} aria-hidden="true">
          <span className="sticky left-0 bg-canvas-raised" />
          {Array.from({ length: 31 }, (_, i) => <span key={i} className="text-center">{i + 1}</span>)}
          {TOTAL_COLUMNS.map(c => <span key={c.key} className="text-center">{c.label}</span>)}
        </div>
        {months.map((monthDays, i) => {
          const open = openMonth === i
          const t = totals?.[i]
          return (
            <div key={i}>
              <div className={`grid items-center gap-x-[3px] rounded-md py-[2px] ${open ? 'bg-row-selected shadow-[inset_3px_0_0_rgb(var(--color-accent))]' : ''}`} style={template} data-testid="month-row">
                <button
                  type="button"
                  onClick={() => setOpenMonth(open ? null : i)}
                  aria-expanded={open}
                  aria-label={`${MONTH_NAMES[i]}: ${open ? 'close' : 'open'} its day strip`}
                  className={`sticky left-0 z-[1] h-full pl-1 text-left text-xs ${open ? 'bg-row-selected pl-2' : 'bg-canvas-raised'} ${i === currentMonth ? 'font-bold text-accent' : 'font-semibold text-ink'} hover:underline`}
                  data-current-month={i === currentMonth || undefined}
                >
                  {MONTH_ABBR[i]}
                </button>
                {monthDays.map(day => (
                  <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} onSelect={pick} interactive profileId={profileId} />
                ))}
                {Array.from({ length: 31 - monthDays.length }, (_, k) => <span key={`pad-${k}`} aria-hidden="true" />)}
                {TOTAL_COLUMNS.map(c => {
                  const n = t?.[c.key] || 0
                  return (
                    <button
                      key={c.key}
                      type="button"
                      onClick={e => onBreakdown?.(i, c.tab, e.currentTarget)}
                      aria-label={`${MONTH_NAMES[i]} ${c.key === 'sick' ? 'sick leave' : c.key} breakdown`}
                      className="text-center text-sm font-semibold text-accent underline decoration-accent/40 underline-offset-2 hover:text-accent-dark"
                      data-testid={`month-total-${c.key}`}
                    >
                      {n || '–'}
                    </button>
                  )
                })}
              </div>
              {open && (
                <DayStrip year={year} monthIndex={i} monthDays={monthDays} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} totals={t} />
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}
