import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useIsDesktop } from '../../lib/useIsDesktop'
import { MONTH_ABBR, todayStr } from '../../lib/dateRange'
import { leaveGroupInk, leaveTypeInk, LEAVE_GROUP_OPTIONS } from '../../lib/leaveMatrix'
import { LEAVE_TYPE_LABELS, SPECIAL_LEAVE_TYPES, leaveTypeCode } from '../../lib/leaveRequests'
import { yearWeekColumns, daysByMonth, dayPill } from '../../lib/myYear'
import { bandForCode } from '../../lib/shiftBands'
import { WEEKDAY_SHORT_MONDAY_FIRST } from '../../lib/plannerCalendar'
import { plannerMonthLink } from '../../lib/myYearLinks'
import LeaveTypeIcon from '../LeaveTypeIcon'
import SectionBar from '../SectionBar'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']

// "18 Nov: Sick leave" — the square's title and accessible name, so the
// colour is never the only thing saying what a day is.
function dayLabel(day, { showLate = false } = {}) {
  const [, m, d] = day.date.split('-').map(Number)
  const parts = []
  if (day.leave) parts.push(LEAVE_TYPE_LABELS[day.leave.leave_type] || 'Leave')
  if (day.holidayName) parts.push(day.holidayName)
  if (day.onCall) parts.push('On call')
  if (showLate && day.late) parts.push('Late arrival')
  return `${d} ${MONTH_ABBR[m - 1]}${parts.length ? `: ${parts.join(', ')}` : ''}`
}

// Leave takes its group's colour (--leave-ink-*, so it follows the theme);
// every other day the same light grey (weekends are not shaded).
function squareStyle(day, isToday = false) {
  // Today: solid accent, whatever the day holds (the panel under the grid
  // says what that is), so it stands out from every leave colour.
  if (isToday) return { backgroundColor: 'rgb(var(--color-accent))' }
  if (day.leaveGroup) {
    const ink = leaveGroupInk(day.leaveGroup)
    return { backgroundColor: `color-mix(in srgb, ${ink} 62%, transparent)` }
  }
  return { backgroundColor: 'rgb(var(--color-ink) / 0.07)' }
}

function Square({ day, showLate, selected, onSelect, interactive }) {
  const isToday = day.date === todayStr()
  const label = `${dayLabel(day, { showLate })}${isToday ? ' (today)' : ''}`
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
    return <span role="img" aria-label={label} title={label} data-date={day.date} data-today={isToday || undefined} className={className} style={squareStyle(day, isToday)}>{dot}</span>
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
      style={squareStyle(day, isToday)}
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

// The month calendar's own key (desktop, under the calendar).
export function CalendarKey({ showLate = false }) {
  return (
    <ul className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted" aria-label="Calendar key">
      <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'shift', text: '08h', code: 'WD_08' }} />Day</li>
      <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'shift', text: '22h', code: 'WD_22' }} />Night</li>
      <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'leave', text: 'AL', leaveType: 'annual' }} />Leave</li>
      <li>Empty: off · * times changed</li>
      {showLate && <li className="flex items-center gap-1.5"><span aria-hidden="true" className="inline-block h-1.5 w-1.5 rounded-full bg-ink" />Late arrival</li>}
    </ul>
  )
}

// Under the grid. `calendar`: also the month calendar's pills.
function Legend({ days, showLate, calendar = false }) {
  const groups = LEAVE_GROUP_OPTIONS.filter(g => days.some(d => d.leaveGroup === g.key))
  const sample = 'inline-block h-3 w-3 rounded-[3px]'
  return (
    <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted" aria-label="Legend">
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={sample} style={{ backgroundColor: 'rgb(var(--color-accent))' }} />Today
      </li>
      {!calendar && groups.map(g => (
        <li key={g.key} className="flex items-center gap-1.5"><LeaveTypeIcon groupKey={g.key} size="sm" />{g.label}</li>
      ))}
      {calendar && (
        <>
          <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'shift', text: '08h', code: 'WD_08' }} />Day shift</li>
          <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'shift', text: '22h', code: 'WD_22' }} />Night shift</li>
          <li className="flex items-center gap-1.5"><DayPill pill={{ kind: 'leave', text: 'AL', leaveType: 'annual' }} />Leave</li>
          <li>Empty: off</li>
          <li>* times changed on the roster</li>
        </>
      )}
      <li className="flex items-center gap-1.5">
        <span aria-hidden="true" className={`${sample} outline outline-1 -outline-offset-1 outline-ink`} />Public holiday
      </li>
      {showLate && (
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
export function MonthCalendar({ year, monthIndex, monthDays, selectedDate, onSelect, showLate, profileId, onPrev = null, onNext = null, tall = false }) {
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
        <span className="text-sm font-semibold text-ink">{MONTH_NAMES[monthIndex]} {year}</span>
        {onNext && <button type="button" onClick={onNext} disabled={monthIndex === 11} aria-label="Next month" className={arrow}><ChevronRight className="h-4 w-4" /></button>}
        <Link to={plannerMonthLink(year, monthIndex + 1, { special })} className="ml-auto text-sm font-medium text-accent hover:text-accent-dark">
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
export default function YearGlance({ days, year, selectedDate, onSelect, showLate = false, openOn = null, profileId = null, onMonth = null }) {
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
            className={`-mx-2 flex min-h-[44px] w-[calc(100%+1rem)] items-center gap-2 rounded-md px-2 py-1.5 text-left active:bg-canvas-sunken ${open ? 'bg-accent-tint' : ''}`}
          >
            <span className={`w-8 flex-shrink-0 text-xs ${i === currentMonth ? 'font-bold text-accent' : 'font-semibold text-ink'}`} data-current-month={i === currentMonth || undefined}>{MONTH_ABBR[i]}</span>
            <span className="grid min-w-0 flex-1 gap-[2px]" style={{ gridTemplateColumns: 'repeat(31, minmax(0, 1fr))' }}>
              {monthDays.map(day => <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} />)}
            </span>
            <ChevronDown className={`h-4 w-4 flex-shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open && (
            <MonthCalendar year={year} monthIndex={i} monthDays={monthDays} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} />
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
            <MonthCalendar year={year} monthIndex={currentMonth} monthDays={months[currentMonth]} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} />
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
          <Legend days={days} showLate={showLate} calendar />
        </div>
      )
    }

    return (
      <div data-testid="year-glance-months">
        <ul className="divide-y divide-slate-line">
          {months.map((_, i) => monthRow(i))}
        </ul>
        <Legend days={days} showLate={showLate} calendar />
      </div>
    )
  }

  const columns = yearWeekColumns(days)
  const template = { gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }
  return (
    <div data-testid="year-glance-weeks">
      <div className="flex gap-2">
        <div className="flex w-7 flex-shrink-0 flex-col pt-5 text-[10px] leading-none text-ink-muted" aria-hidden="true">
          <div className="grid flex-1 grid-rows-7 gap-[3px]">
            {ROW_LABELS.map((l, i) => <span key={i} className="flex items-center">{l}</span>)}
          </div>
        </div>
        <div className="min-w-0 flex-1">
          <div className="mb-1 grid h-4 gap-[3px] text-[10px] font-medium leading-none text-ink-muted" style={template} aria-hidden={onMonth ? undefined : 'true'}>
            {columns.map((column, i) => {
              const first = column.find(d => d && d.date.endsWith('-01'))
              const m = first ? Number(first.date.slice(5, 7)) - 1 : null
              const cls = `overflow-visible whitespace-nowrap text-left ${m !== null && m === currentMonth ? 'font-bold text-accent' : ''}`
              if (m !== null && onMonth) {
                return <button key={i} type="button" onClick={() => onMonth(m)} aria-label={`Show ${MONTH_NAMES[m]} in the calendar`} className={`${cls} hover:text-ink hover:underline`} data-current-month={m === currentMonth || undefined}>{MONTH_ABBR[m]}</button>
              }
              return <span key={i} className={cls} data-current-month={(m !== null && m === currentMonth) || undefined}>{m !== null ? MONTH_ABBR[m] : ''}</span>
            })}
          </div>
          <div className="grid gap-[3px]" style={template}>
            {columns.map((column, i) => (
              <div key={i} className="grid grid-rows-7 gap-[3px]">
                {column.map((day, row) => day
                  ? <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} onSelect={onSelect} interactive />
                  : <span key={`pad-${row}`} className="block aspect-square w-full" aria-hidden="true" />)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Legend days={days} showLate={showLate} />
    </div>
  )
}
