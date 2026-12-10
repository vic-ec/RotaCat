import { addDays, parseLocalDate } from './dateRange'
import { timeToMinutes } from './shiftTimes'

// Everything the Dashboard's "Upcoming shifts" panel works out from the
// week's roster rows: when a shift starts and ends, how long it is, what
// kind of shift it is, how soon it starts and how long the break after it
// is. Pure, so the panel only formats. Entries are roster_entries rows with
// their joined shift_type, after applyTimeOverrides.

const MINUTE = 60 * 1000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// A shift's real [start, end): the end rolls into the next day when it is
// not after the start (22:00 → 08:00). null without a shift type or times.
export function shiftWindow(entry) {
  const st = entry?.shift_type
  if (!entry?.date || !st?.start_time || !st?.end_time) return null
  const start = new Date(`${entry.date}T${st.start_time.slice(0, 5)}:00`)
  let end = new Date(`${entry.date}T${st.end_time.slice(0, 5)}:00`)
  if (end <= start) end = new Date(end.getTime() + DAY)
  return { start, end }
}

// 'night' is the shift type's own flag, never guessed from the hours.
// Otherwise by start, as the roster names them: 'midday' from 12:00 (the
// weekday 12h, the weekend and public holiday 13h), 'late' from 15:00 or
// any shift that runs past midnight; the rest are 'day' (08h).
export function shiftKind(entry) {
  const st = entry?.shift_type
  if (st?.is_night_shift) return 'night'
  const start = timeToMinutes(st?.start_time)
  const end = timeToMinutes(st?.end_time)
  if (start == null || end == null) return 'day'
  if (start >= 15 * 60 || end <= start) return 'late'
  return start >= 12 * 60 ? 'midday' : 'day'
}

export const KIND_LABEL = { day: 'Day', midday: 'Midday', late: 'Late', night: 'Night' }

// "12h", "9h 30m" — a shift's length.
export function shiftLength(entry) {
  const w = shiftWindow(entry)
  return w ? formatDuration(w.end - w.start) : ''
}

// "45m", "2h 10m", "19h", "1 day 21h", "2 days". Minutes are dropped from a
// day up: nobody plans a two-day break to the minute.
export function formatDuration(ms) {
  const minutes = Math.max(0, Math.round(ms / MINUTE))
  const days = Math.floor(minutes / (24 * 60))
  const hours = Math.floor((minutes % (24 * 60)) / 60)
  const mins = minutes % 60
  if (days > 0) return `${days} day${days === 1 ? '' : 's'}${hours ? ` ${hours}h` : ''}`
  if (hours > 0) return `${hours}h${mins ? ` ${mins}m` : ''}`
  return `${mins}m`
}

// "08:00 – 20:00"
export function shiftHoursLabel(entry) {
  const st = entry?.shift_type
  if (!st?.start_time || !st?.end_time) return st?.label || 'Shift'
  return `${st.start_time.slice(0, 5)} – ${st.end_time.slice(0, 5)}`
}

// Time left on a shift under way: whole hours, then the last hour in
// minutes ("11h", "1h", "45m"). The hours are rounded down, so it never
// promises more than is left.
export function timeLeft(ms) {
  const minutes = Math.max(0, Math.ceil(ms / MINUTE))
  return minutes >= 60 ? `${Math.floor(minutes / 60)}h` : `${minutes}m`
}

// The line above a shift's hours: how soon it is, from `now`.
export function shiftStatus(entry, now, today) {
  const w = shiftWindow(entry)
  if (!w) return ''
  if (now >= w.end) return 'Finished'
  if (now >= w.start) return `On now · ${timeLeft(w.end - now)} left`
  if (entry.date === today) return `Today · starts in ${formatDuration(w.start - now)}`
  if (entry.date === addDays(today, 1)) return `Tomorrow · starts in ${formatDuration(w.start - now)}`
  const days = Math.round((parseLocalDate(entry.date) - parseLocalDate(today)) / DAY)
  return `In ${days} days`
}

// "Monday 30 November at 15:00" — when a shift starts, for "next on …".
export function shiftStartLabel(entry) {
  const day = parseLocalDate(entry.date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
  const time = entry.shift_type?.start_time?.slice(0, 5)
  return time ? `${day} at ${time}` : day
}

// Time off between the end of one shift and the start of the next:
// "19h off". '' when they touch or overlap, or either has no times.
export function restBetween(entry, next) {
  const a = shiftWindow(entry)
  const b = shiftWindow(next)
  if (!a || !b || b.start <= a.end) return ''
  return `${formatDuration(b.start - a.end)} off`
}

// Shifts in start order.
export function sortShifts(shifts) {
  return [...shifts].sort((a, b) => (shiftWindow(a)?.start || 0) - (shiftWindow(b)?.start || 0))
}

// The shift the panel opens on: the first one that has not finished.
export function nextShift(shifts, now) {
  return sortShifts(shifts).find(e => { const w = shiftWindow(e); return w && w.end > now }) || null
}

// The seven days from `today`, each with that day's shifts.
export function weekDays(shifts, today) {
  const sorted = sortShifts(shifts)
  return Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i)
    return { date, shifts: sorted.filter(e => e.date === date) }
  })
}

// Where a shift sits on the day bar, as percentages. The bar runs 06:00 to
// 12:00 the next day (30 hours), so a night shift never wraps.
const BAR_START = 6 * 60
const BAR_SPAN = 30 * 60
export function dayBarSpan(entry) {
  const st = entry?.shift_type
  const start = timeToMinutes(st?.start_time)
  let end = timeToMinutes(st?.end_time)
  if (start == null || end == null) return null
  if (end <= start) end += 24 * 60
  const from = Math.max(0, start - BAR_START)
  const to = Math.min(BAR_SPAN, end - BAR_START)
  if (to <= from) return null
  return { left: (from / BAR_SPAN) * 100, width: ((to - from) / BAR_SPAN) * 100 }
}

// The dashboard's co-worker names carry locums in square brackets, as the
// paper roster writes them: "[Mehl]" → { name: 'Mehl', locum: true }.
// A co-worker comes as that string, or as { name, profileId, contactId }
// where the ids say whose contact menu a tap opens.
export function parseCoworker(raw) {
  const text = String((raw && typeof raw === 'object' ? raw.name : raw) || '')
  const m = text.match(/^\[(.*)\]$/)
  const ids = raw && typeof raw === 'object' ? { profileId: raw.profileId || null, contactId: raw.contactId || null } : { profileId: null, contactId: null }
  return m ? { name: m[1].trim(), locum: true, ...ids } : { name: text, locum: false, ...ids }
}
