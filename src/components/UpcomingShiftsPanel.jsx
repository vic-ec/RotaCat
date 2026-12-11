import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Moon, Smartphone, Sun, SunMedium, Sunset } from 'lucide-react'
import { parseLocalDate } from '../lib/dateRange'
import {
  KIND_LABEL, dayBarSpan, nextShift, parseCoworker, restBetween, shiftHoursLabel, shiftKind,
  shiftLength, shiftStartLabel, shiftStatus, sortShifts, weekDays,
} from '../lib/upcomingShifts'

// The doctor Dashboard's "Upcoming shifts": a week strip over one shift
// card. The strip is the list — seven days, a coloured mark on the ones
// worked — and tapping a day shows that day's shift in the card (or "Day
// off"). It opens on the next shift. The panel keeps one height whichever
// day is picked, so the sections under it never jump.
//
// From md up the next shift after the one shown is also listed, as a
// one-line row under the card.
//
// Kind colours follow the roster's own time-of-day palette (the `shift`
// tokens): the accent family through the day, deep plum for nights. Never the
// flag*/success colours — a time of day is not a roster state.
const KIND = {
  day: { Icon: Sun, pip: 'bg-accent', bar: 'bg-accent', badge: 'bg-accent-tint text-accent-dark' },
  midday: { Icon: SunMedium, pip: 'bg-accent/70', bar: 'bg-accent/70', badge: 'bg-shift-12 text-accent-dark' },
  late: { Icon: Sunset, pip: 'bg-accent-dark', bar: 'bg-accent-dark', badge: 'bg-accent-panel text-accent-dark' },
  night: { Icon: Moon, pip: 'bg-shift-night-ink', bar: 'bg-shift-night-ink', badge: 'bg-shift-20 text-shift-night-ink' },
}

const longDate = date => parseLocalDate(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
const isHoliday = entry => entry.shift_type?.day_type === 'PH' || entry.shift_type?.day_type === 'PH_weekday'
const rosterLink = (entry, doctorId) => (entry.roster_month_id ? `/roster/${entry.roster_month_id}?date=${entry.date}&doctor=${doctorId}` : null)
const coworkerKey = entry => `${entry.date}|${entry.shift_type?.code}`

// The clock the countdown reads, re-read each minute.
function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60 * 1000)
    return () => clearInterval(id)
  }, [])
  return now
}

function KindBadge({ entry }) {
  const kind = shiftKind(entry)
  const { Icon, badge } = KIND[kind]
  return (
    <span className={`inline-flex flex-shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-semibold ${badge}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
      {KIND_LABEL[kind]} · {shiftLength(entry)}
    </span>
  )
}

function WeekStrip({ days, selected, today, onSelect }) {
  return (
    <div className="grid grid-cols-7 gap-1 border-b border-slate-line px-2 py-2" role="group" aria-label="The next seven days">
      {days.map(day => {
        const date = parseLocalDate(day.date)
        const worked = day.shifts.length > 0
        const isToday = day.date === today
        const pressed = day.date === selected
        const summary = worked
          ? day.shifts.map(e => `${KIND_LABEL[shiftKind(e)]} shift, ${shiftHoursLabel(e)}`).join('; ')
          : 'day off'
        return (
          <button
            key={day.date}
            type="button"
            aria-pressed={pressed}
            aria-label={`${longDate(day.date)}, ${summary}`}
            onClick={() => onSelect(day.date)}
            className={`flex min-h-[44px] flex-col items-center gap-0.5 rounded-lg border pb-1.5 pt-1 transition-colors ${
              pressed ? 'border-accent bg-canvas-raised ring-1 ring-accent' : 'border-transparent hover:bg-canvas-cool'
            }`}
          >
            <span className={`text-[10px] font-semibold uppercase tracking-wide ${isToday ? 'text-accent-dark' : 'text-ink-muted'}`}>
              {date.toLocaleDateString('en-GB', { weekday: 'short' })}
            </span>
            <span className={`text-sm tabular-nums ${worked ? 'font-bold' : 'font-medium'} ${isToday ? 'text-accent-dark' : worked ? 'text-ink' : 'text-ink-muted'}`}>
              {date.getDate()}
            </span>
            <span className="flex h-1.5 items-center gap-0.5" aria-hidden="true">
              {day.shifts.map(e => (
                <span key={coworkerKey(e)} className={`h-1.5 w-5 rounded-full ${KIND[shiftKind(e)].pip}`} />
              ))}
            </span>
          </button>
        )
      })}
    </div>
  )
}

function ConsultantOnCall({ entry, consultant, doctorId, onContact }) {
  const self = consultant.id === doctorId
  return (
    <div data-testid="upcoming-on-call">
      <p className="text-[11px] text-ink-muted">Consultant on call</p>
      <div className="flex items-center gap-2">
        <span className="min-w-0 truncate text-sm font-semibold text-ink">{self ? 'You' : consultant.name}</span>
        {/* Sized as the team pills above it, on the name's own line. */}
        {!self && consultant.id && (
          <button
            type="button"
            onClick={e => onContact({ key: `on-call|${entry.date}|${entry.shift_type?.code}`, profileId: consultant.id, name: consultant.name, meta: 'Consultant on call' }, e.currentTarget)}
            aria-label={`${consultant.name}, consultant on call. Contact`}
            aria-haspopup="menu"
            className="pointer-events-auto inline-flex flex-shrink-0 items-center gap-1 rounded-full border border-slate-line bg-canvas-raised px-2.5 py-0.5 text-xs font-medium text-accent-dark hover:border-accent"
          >
            <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
            Contact
          </button>
        )}
      </div>
    </div>
  )
}

// One shift in full. The whole card opens the roster on that day (a
// stretched link under the text); the Contact button sits above it.
function ShiftCard({ entry, next, now, today, coworkers, holidayName, consultant, doctorId, onContact }) {
  const to = rosterLink(entry, doctorId)
  const bar = dayBarSpan(entry)
  const kind = shiftKind(entry)
  const rest = next ? restBetween(entry, next) : ''
  const dayType = holidayName || (entry.shift_type?.day_type === 'weekend' ? 'Weekend' : null)
  return (
    <div className={`relative flex flex-1 flex-col gap-2.5 p-3.5 ${to ? 'transition-colors hover:bg-canvas-cool/60' : ''}`}>
      {to && (
        <Link to={to} aria-label={`${entry.shift_type?.label || 'Shift'}, ${entry.date}. Open on the roster`} className="absolute inset-0" />
      )}
      <div className="pointer-events-none relative flex flex-1 flex-col gap-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] font-semibold text-accent-dark">{shiftStatus(entry, now, today)}</span>
          <KindBadge entry={entry} />
        </div>
        <div>
          <p className="font-display text-[26px] font-bold leading-tight tabular-nums text-ink">{shiftHoursLabel(entry)}</p>
          <p className="text-[13px] text-ink-light">{[longDate(entry.date), dayType].filter(Boolean).join(' · ')}</p>
        </div>
        {bar && (
          <div aria-hidden="true">
            <div className="relative h-2 overflow-hidden rounded-full bg-canvas-sunken">
              <span className={`absolute inset-y-0 rounded-full ${KIND[kind].bar}`} style={{ left: `${bar.left}%`, width: `${bar.width}%` }} />
            </div>
            <div className="mt-0.5 flex justify-between text-[10px] tabular-nums text-ink-muted">
              <span>06</span><span>12</span><span>18</span><span>00</span><span>06</span><span>12</span>
            </div>
          </div>
        )}
        {coworkers.length > 0 && (
          <div>
            <p className="mb-1 text-[11px] text-ink-muted" id={`on-with-${coworkerKey(entry)}`}>On with</p>
            <ul className="flex flex-wrap gap-1.5" aria-labelledby={`on-with-${coworkerKey(entry)}`}>
              {coworkers.map(parseCoworker).map((c, i) => {
                const pill = `rounded-full px-2.5 py-0.5 text-xs font-medium ${c.locum ? 'border border-ink-muted text-ink-light' : 'bg-canvas-sunken text-ink'}`
                const label = c.locum ? `${c.name} · locum` : c.name
                // A name with someone behind it (an account, or a locum's
                // contact record) opens the same contact menu as the
                // consultant's Contact button.
                const contactable = Boolean(onContact && (c.profileId || c.contactId))
                return (
                  <li key={`${c.name}-${i}`} className="flex">
                    {contactable ? (
                      <button
                        type="button"
                        onClick={e => onContact({ key: `with|${coworkerKey(entry)}|${c.profileId || c.contactId}`, profileId: c.profileId, contactId: c.contactId, name: c.name, meta: c.locum ? 'Locum' : null }, e.currentTarget)}
                        aria-label={`${label}. Contact`}
                        aria-haspopup="menu"
                        className={`pointer-events-auto ${pill} transition-colors hover:ring-1 hover:ring-accent`}
                      >
                        {label}
                      </button>
                    ) : (
                      <span className={pill}>{label}</span>
                    )}
                  </li>
                )
              })}
            </ul>
          </div>
        )}
        {consultant && <ConsultantOnCall entry={entry} consultant={consultant} doctorId={doctorId} onContact={onContact} />}
        <p className="mt-auto border-t border-dashed border-slate-line pt-2 text-[13px] text-ink-light">
          {next
            ? <>{rest && <><span className="font-semibold text-ink">{rest}</span> afterwards · </>}next on {shiftStartLabel(next)}</>
            : 'Nothing else rostered yet'}
        </p>
      </div>
    </div>
  )
}

function DayOffCard({ date, next }) {
  return (
    <div className="flex flex-1 flex-col gap-1 p-3.5">
      <p className="font-display text-xl font-bold text-ink">Day off</p>
      <p className="text-sm text-ink-light">{longDate(date)}</p>
      <p className="mt-auto border-t border-dashed border-slate-line pt-2 text-[13px] text-ink-light">
        {next ? `Next on ${shiftStartLabel(next)}` : 'Nothing else rostered yet'}
      </p>
    </div>
  )
}

// One shift on one line: the desktop "next shift" row under the card.
function AgendaRow({ entry, coworkers, consultant, doctorId }) {
  const to = rosterLink(entry, doctorId)
  const date = parseLocalDate(entry.date)
  const kind = shiftKind(entry)
  const detail = [
    `${KIND_LABEL[kind]} · ${shiftLength(entry)}`,
    coworkers.map(parseCoworker).map(c => c.name).join(', ') || null,
    consultant ? `on call ${consultant.id === doctorId ? 'you' : consultant.name}` : null,
  ].filter(Boolean).join(' · ')
  const body = (
    <>
      <span className="w-10 flex-shrink-0 text-center leading-tight">
        <span className="block text-[10px] font-semibold uppercase tracking-wide text-ink-muted">{date.toLocaleDateString('en-GB', { weekday: 'short' })}</span>
        <span className="block text-lg font-semibold text-ink">{date.getDate()}</span>
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold tabular-nums text-ink">{shiftHoursLabel(entry)}</span>
        <span className="block truncate text-[13px] text-ink-light">{detail}</span>
      </span>
      {to && <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />}
    </>
  )
  const className = 'flex items-center gap-3 px-3.5 py-2.5'
  return to
    ? <Link to={to} className={`${className} transition-colors hover:bg-canvas-cool`}>{body}</Link>
    : <div className={className}>{body}</div>
}

// `laterShift`: the viewer's first shift after the seven days shown, so the
// last card of the week (or a day off at the end of it) can still say when
// they are next on.
export default function UpcomingShiftsPanel({ shifts, laterShift = null, coworkersByKey, phByDate, onCallByDate, doctorId, today, onContact }) {
  const now = useNow()
  const sorted = sortShifts(shifts)
  const days = weekDays(sorted, today)
  // Until a day is picked, the panel follows the next shift.
  const [picked, setPicked] = useState(null)
  const selected = picked && days.some(d => d.date === picked) ? picked : (nextShift(sorted, now)?.date || today)
  const dayShifts = days.find(d => d.date === selected)?.shifts || []
  const after = entry => sorted[sorted.indexOf(entry) + 1] || laterShift
  const upNext = dayShifts.length > 0 ? after(dayShifts[dayShifts.length - 1]) : (sorted.find(e => e.date > selected) || laterShift)
  const holidayName = entry => (isHoliday(entry) ? (phByDate[entry.date] || 'Public holiday') : null)

  return (
    <div className="card overflow-hidden">
      <WeekStrip days={days} selected={selected} today={today} onSelect={setPicked} />
      <div>
        <div
          className="flex min-h-[16.5rem] flex-col divide-y divide-slate-line bg-gradient-to-br from-accent-tint to-canvas-raised md:min-h-0"
          aria-live="polite"
          data-testid="upcoming-shift-card"
        >
          {dayShifts.length === 0
            ? <DayOffCard date={selected} next={sorted.find(e => e.date > selected) || laterShift} />
            : dayShifts.map(entry => (
              <ShiftCard
                key={coworkerKey(entry)}
                entry={entry}
                next={after(entry)}
                now={now}
                today={today}
                coworkers={coworkersByKey[coworkerKey(entry)] || []}
                holidayName={holidayName(entry)}
                consultant={onCallByDate[entry.date] || null}
                doctorId={doctorId}
                onContact={onContact}
              />
            ))}
        </div>
        {/* From md up: the shift after the one shown, as a row under it. */}
        {upNext && (
          <div className="hidden border-t border-slate-line md:block" data-testid="upcoming-next-row">
            <AgendaRow entry={upNext} coworkers={coworkersByKey[coworkerKey(upNext)] || []} consultant={onCallByDate[upNext.date] || null} doctorId={doctorId} />
          </div>
        )}
      </div>
    </div>
  )
}
