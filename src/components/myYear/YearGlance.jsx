import { useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { useIsDesktop } from '../../lib/useIsDesktop'
import { MONTH_ABBR, todayStr } from '../../lib/dateRange'
import { leaveGroupInk, leaveTypeInk, LEAVE_GROUP_OPTIONS } from '../../lib/leaveMatrix'
import { LEAVE_TYPE_LABELS, SPECIAL_LEAVE_TYPES, leaveTypeCode } from '../../lib/leaveRequests'
import { yearWeekColumns, daysByMonth, dayPill, monthKeyItems } from '../../lib/myYear'
import { bandForCode, startForCode } from '../../lib/shiftBands'
import { WEEKDAY_SHORT_MONDAY_FIRST } from '../../lib/plannerCalendar'
import { plannerMonthLink } from '../../lib/myYearLinks'
import LeaveTypeIcon, { LeaveTypePill } from '../LeaveTypeIcon'
import SectionBar from '../SectionBar'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun']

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
// every other day the same light grey (weekends are not shaded).
// A worked shift: a stronger step of the roster's ramp than the calendar
// pills use (those carry text; a square is a few pixels and must still read
// against the grey of a day off). Teal in three well-spaced steps through
// the day; deep plum for the nights, clear of sick red and parental pink.
const SHIFT_SQUARE = {
  '08': 'rgb(var(--color-accent) / 0.16)',
  '12': 'rgb(var(--color-accent) / 0.42)',
  '13': 'rgb(var(--color-accent) / 0.42)',
  '15': 'rgb(var(--color-accent) / 0.78)',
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
  return { backgroundColor: 'rgb(var(--color-ink) / 0.07)' }
}

// Thin ink lines along a square's sides where the next day is in another
// month (or there is none), in the gap between squares, so each month
// reads as one outlined block. `edges`: { top, right, bottom, left }.
function MonthEdges({ edges }) {
  if (!edges) return null
  const line = 'pointer-events-none absolute bg-ink/70'
  return (
    <>
      {edges.top && <span aria-hidden="true" className={`${line} -left-[2px] -right-[2px] -top-[2px] h-px`} />}
      {edges.bottom && <span aria-hidden="true" className={`${line} -bottom-[2px] -left-[2px] -right-[2px] h-px`} />}
      {edges.left && <span aria-hidden="true" className={`${line} -bottom-[2px] -left-[2px] -top-[2px] w-px`} />}
      {edges.right && <span aria-hidden="true" className={`${line} -bottom-[2px] -right-[2px] -top-[2px] w-px`} />}
    </>
  )
}

// The week columns each month covers: [{ m, from, to }], column indexes.
function monthSpans(columns) {
  const spans = []
  columns.forEach((column, c) => {
    for (const day of column) {
      if (!day) continue
      const m = Number(day.date.slice(5, 7)) - 1
      const span = spans[m] || (spans[m] = { m, from: c, to: c })
      span.to = c
    }
  })
  return spans.filter(Boolean)
}

function monthEdges(columns, c, r) {
  const month = d => (d ? d.date.slice(0, 7) : null)
  const here = month(columns[c][r])
  const other = d => month(d) !== here
  return {
    top: r === 0 || other(columns[c][r - 1]),
    bottom: r === 6 || other(columns[c][r + 1]),
    left: c === 0 || other(columns[c - 1][r]),
    right: c === columns.length - 1 || other(columns[c + 1][r]),
  }
}

function Square({ day, showLate, selected, onSelect, interactive, edges = null, profileId = null }) {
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
    return <span role="img" aria-label={label} title={label} data-date={day.date} data-today={isToday || undefined} className={className} style={squareStyle(day, isToday, profileId)}>{dot}<MonthEdges edges={edges} /></span>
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
      <MonthEdges edges={edges} />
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
// The shifts on one line ("08h Day · 12h 13h Midday · 15h Late · 22h
// Night"), then each leave type as its icon and code, on call, times
// changed, late arrivals and "Empty: off".
export function MonthKey({ monthDays, profileId, showLate = false }) {
  const k = monthKeyItems(monthDays, profileId, { showLate })
  const item = 'flex items-center gap-1'
  const others = k.leave.length || k.onCall || k.adjusted || k.late || k.empty
  return (
    <div className="mb-3 space-y-2 text-xs text-ink-muted" aria-label="Calendar key" role="group" data-testid="month-key">
      {k.shifts.length > 0 && (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="month-key-shifts">
          {k.shifts.map(s => (
            <li key={s.kind} className={item}>
              {s.starts.map(x => <DayPill key={x.start} pill={{ kind: 'shift', text: `${x.start}h`, code: x.code }} />)}
              <span className="ml-0.5">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
      {others ? (
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-2">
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

function Legend({ days, showLate, profileId = null }) {
  const groups = LEAVE_GROUP_OPTIONS.filter(g => days.some(d => d.leaveGroup === g.key))
  const worked = new Set(days.filter(d => !d.leave).map(d => shiftStart(d, profileId)).filter(Boolean))
  const kinds = SQUARE_KINDS.filter(([, starts]) => starts.some(st => worked.has(st)))
  const sample = 'inline-block h-3 w-3 rounded-[3px]'
  return (
    <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-muted" aria-label="Legend">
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
export function MonthCalendar({ year, monthIndex, monthDays, selectedDate, onSelect, showLate, profileId, onPrev = null, onNext = null, tall = false, withKey = false }) {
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
              {monthDays.map(day => <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} profileId={profileId} />)}
            </span>
            <ChevronDown className={`h-4 w-4 flex-shrink-0 text-ink-muted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </button>
          {open && (
            <MonthCalendar year={year} monthIndex={i} monthDays={monthDays} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} withKey />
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
            <MonthCalendar year={year} monthIndex={currentMonth} monthDays={months[currentMonth]} selectedDate={selectedDate} onSelect={onSelect} showLate={showLate} profileId={profileId} withKey />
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
          <Legend days={days} showLate={showLate} profileId={profileId} />
        </div>
      )
    }

    return (
      <div data-testid="year-glance-months">
        <ul className="divide-y divide-slate-line">
          {months.map((_, i) => monthRow(i))}
        </ul>
        <Legend days={days} showLate={showLate} profileId={profileId} />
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
          {/* Each month's name centred over its block of weeks. */}
          <div className="mb-1 grid h-4 gap-[3px] text-[10px] font-medium leading-none text-ink-muted" style={template} aria-hidden={onMonth ? undefined : 'true'}>
            {monthSpans(columns).map(({ m, from, to }) => {
              const cls = `overflow-visible whitespace-nowrap text-center ${m === currentMonth ? 'font-bold text-accent' : ''}`
              const style = { gridColumn: `${from + 1} / ${to + 2}`, gridRow: 1 }
              if (onMonth) {
                return <button key={m} type="button" onClick={() => onMonth(m)} aria-label={`Show ${MONTH_NAMES[m]} in the calendar`} className={`${cls} hover:text-ink hover:underline`} style={style} data-current-month={m === currentMonth || undefined}>{MONTH_ABBR[m]}</button>
              }
              return <span key={m} className={cls} style={style} data-current-month={m === currentMonth || undefined}>{MONTH_ABBR[m]}</span>
            })}
          </div>
          <div className="grid gap-[3px]" style={template}>
            {columns.map((column, i) => (
              <div key={i} className="grid grid-rows-7 gap-[3px]">
                {column.map((day, row) => day
                  ? <Square key={day.date} day={day} showLate={showLate} selected={day.date === selectedDate} onSelect={onSelect} interactive edges={monthEdges(columns, i, row)} profileId={profileId} />
                  : <span key={`pad-${row}`} className="block aspect-square w-full" aria-hidden="true" />)}
              </div>
            ))}
          </div>
        </div>
      </div>
      <Legend days={days} showLate={showLate} profileId={profileId} />
    </div>
  )
}
