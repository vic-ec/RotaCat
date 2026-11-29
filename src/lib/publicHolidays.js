import { addDays, dayOfWeek, formatLocalDate } from './dateRange'

// `public_holidays.name` is where the "(observed)" suffix lives for a
// holiday whose day off was shifted onto another date (e.g. a Sunday
// holiday observed on the Monday — both rows exist, one plain and one
// suffixed). Splitting the suffix off lets the UI state the holiday and
// its observed/actual status separately, rather than leaving the reader
// to parse a parenthetical out of a wrapped label.
export function splitHolidayName(name) {
  const match = /^(.*?)\s*\(\s*observed\s*\)\s*$/i.exec(name ?? '')
  return match
    ? { baseName: match[1], observed: true }
    : { baseName: (name ?? '').trim(), observed: false }
}

// ── Admin management (Planners → Public holidays) ───────────────────────────
// public_holidays is the one list the roster grid, the scheduler, leave-day
// counting and days in lieu all read. Nothing fills it automatically: an
// admin adds each year's holidays, helped by the standard list below.

// Easter Sunday for a year (Gregorian; the anonymous "Meeus" algorithm).
export function easterSunday(year) {
  const a = year % 19
  const b = Math.floor(year / 100)
  const c = year % 100
  const d = Math.floor(b / 4)
  const e = b % 4
  const f = Math.floor((b + 8) / 25)
  const g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4)
  const k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return formatLocalDate(new Date(year, month - 1, day))
}

const FIXED_SA_HOLIDAYS = [
  ['01-01', "New Year's Day"], ['03-21', 'Human Rights Day'], ['04-27', 'Freedom Day'],
  ['05-01', "Workers' Day"], ['06-16', 'Youth Day'], ['08-09', "National Women's Day"],
  ['09-24', 'Heritage Day'], ['12-16', 'Day of Reconciliation'], ['12-25', 'Christmas Day'],
  ['12-26', 'Day of Goodwill'],
]

// The holidays the Public Holidays Act fixes for a year: the ten set dates,
// Good Friday and Family Day either side of Easter, and — for a holiday
// that lands on a Sunday — the Monday after as "(observed)", unless that
// Monday is a holiday already. Pure, so the page can show what is missing.
//
// Deliberately NOT the whole truth: election days and other one-off
// holidays are declared by the President and cannot be calculated. That is
// why this only suggests rows for an admin to add, and never writes them.
export function standardSouthAfricanHolidays(year) {
  const easter = easterSunday(year)
  const rows = [
    ...FIXED_SA_HOLIDAYS.map(([md, name]) => ({ date: `${year}-${md}`, name })),
    { date: addDays(easter, -2), name: 'Good Friday' },
    { date: addDays(easter, 1), name: 'Family Day' },
  ]
  const taken = new Set(rows.map(r => r.date))
  for (const r of [...rows]) {
    if (dayOfWeek(r.date) !== 0) continue
    const monday = addDays(r.date, 1)
    if (taken.has(monday)) continue
    taken.add(monday)
    rows.push({ date: monday, name: `${r.name} (observed)` })
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date))
}

// The standard holidays for a year that are not on record yet (by date).
export function missingStandardHolidays(year, existing) {
  const have = new Set((existing || []).map(h => h.date?.slice(0, 10)))
  return standardSouthAfricanHolidays(year).filter(h => !have.has(h.date))
}
