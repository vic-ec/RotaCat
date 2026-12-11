// The rules for a staff shift swap, written once.
//
// Two callers run this same file:
//   - the browser (through src/lib/swapRules.js), to build the list of
//     shifts a doctor could swap into. Display only.
//   - the swap-requests Edge Function, at accept and again at admin
//     approve, against fresh data. Its answer is the one that counts.
//
// Keep it pure: no Deno, no browser, no Supabase, no imports. Everything it
// needs is passed in, and every rule value comes from the `constraints`
// table (passed in as a { key: value } map of strings).
//
// checkSwap returns { tier, findings, hours }:
//   tier      'blocked'  never offered, refused by the server
//             'admin'    offered, but an administrator decides
//             'clean'    applied as soon as the colleague accepts
//   findings  [{ code, tier, doctorId, message }]
//   hours     { [doctorId]: [{ month: 'YYYY-MM', before, after }] }
//
// A "needs admin" finding is raised only when the swap causes the problem
// or makes it worse. A doctor who is already under their hours floor, or
// already working one day of a weekend, can still make a clean swap that
// leaves that as it was.

const HOUR = 3600 * 1000
// South Africa has no daylight saving: local time is always UTC+2.
const SAST_OFFSET_HOURS = 2
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export const SWAP_WINDOW_HOURS = 48
export const OPEN_REQUEST_STATUSES = ['pending', 'awaiting_admin']

// ── Dates and times ──────────────────────────────────────────────────────
function utcDate(dateStr) {
  const [y, m, d] = String(dateStr).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d))
}

export function addDaysStr(dateStr, days) {
  const d = utcDate(dateStr)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

// 0 = Sunday … 6 = Saturday.
export function weekdayOf(dateStr) {
  return utcDate(dateStr).getUTCDay()
}

// "Thu 17 Dec"
export function shortDay(dateStr) {
  const d = utcDate(dateStr)
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`
}

function hhmm(time) {
  return String(time || '').slice(0, 5)
}

function minutesOf(time) {
  const [h, m] = hhmm(time).split(':').map(Number)
  return h * 60 + (m || 0)
}

function instantOf(dateStr, time) {
  return utcDate(dateStr).getTime() + minutesOf(time) * 60000 - SAST_OFFSET_HOURS * HOUR
}

function typeOf(entry, shiftTypes) {
  return shiftTypes?.[entry.shift_type_id] || null
}

export function startTimeOf(entry, shiftTypes) {
  return hhmm(entry.start_time_override || typeOf(entry, shiftTypes)?.start_time)
}

export function endTimeOf(entry, shiftTypes) {
  return hhmm(entry.end_time_override || typeOf(entry, shiftTypes)?.end_time)
}

// The moment a shift starts, as epoch milliseconds.
export function shiftStartMs(entry, shiftTypes) {
  return instantOf(entry.date, startTimeOf(entry, shiftTypes))
}

// The moment it ends. A shift whose end time is not after its start time
// (15:00–01:00, 22:00–10:00) ends on the next day.
export function shiftEndMs(entry, shiftTypes) {
  const start = startTimeOf(entry, shiftTypes)
  const end = endTimeOf(entry, shiftTypes)
  const date = minutesOf(end) <= minutesOf(start) ? addDaysStr(entry.date, 1) : entry.date
  return instantOf(date, end)
}

// "Thu 17 Dec (15:00)"
export function shiftWhen(entry, shiftTypes) {
  return `${shortDay(entry.date)} (${startTimeOf(entry, shiftTypes)})`
}

// "Sat 19 Dec 08:00–20:00", as notifications and email subjects name a shift.
export function shiftLabel(entry, shiftTypes) {
  if (!entry) return 'a shift'
  return `${shortDay(entry.date)} ${startTimeOf(entry, shiftTypes)}–${endTimeOf(entry, shiftTypes)}`
}

function nowMs(now) {
  if (now == null) return Date.now()
  return typeof now === 'number' ? now : new Date(now).getTime()
}

// An unanswered request expires 48 hours before the requester's shift
// starts. One made inside those 48 hours would already be expired, so it
// runs until the shift starts instead.
export function swapExpiresAt(requesterEntry, shiftTypes, now) {
  const start = shiftStartMs(requesterEntry, shiftTypes)
  const cutoff = start - SWAP_WINDOW_HOURS * HOUR
  return new Date(cutoff > nowMs(now) ? cutoff : start).toISOString()
}

// The dates both doctors' shifts must be loaded for: the month before the
// earlier shift to the month after the later one, so rest and run-length
// rules work across a month end.
export function swapEntriesWindow(dates) {
  const sorted = dates.filter(Boolean).map(d => String(d).slice(0, 10)).sort()
  const first = utcDate(sorted[0])
  const last = utcDate(sorted[sorted.length - 1])
  const from = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() - 1, 1))
  const to = new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 2, 0))
  return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) }
}

// ── Rule values ──────────────────────────────────────────────────────────
function num(constraints, key, fallback) {
  const n = Number(constraints?.[key])
  return Number.isFinite(n) && constraints?.[key] !== '' && constraints?.[key] != null ? n : fallback
}

function flag(constraints, key, fallback) {
  const v = constraints?.[key]
  return v == null ? fallback : String(v).toLowerCase() === 'true'
}

function list(constraints, key) {
  return String(constraints?.[key] || '').split(',').map(s => s.trim()).filter(Boolean)
}

function rankMap(constraints) {
  const map = {}
  for (const pair of list(constraints, 'shift_rank_order')) {
    const [code, rank] = pair.split(':')
    if (code && Number.isFinite(Number(rank))) map[code.trim()] = Number(rank)
  }
  return map
}

const HOURS_KEY = { full: 'full_time', five_eighths: 'five_eighths', Junior_Doctor_Overtime: 'psych_overtime' }

function hoursLimits(profile, constraints) {
  const suffix = HOURS_KEY[profile?.contract_type]
  if (!suffix) return { min: null, max: null }
  return {
    min: num(constraints, `min_hours_${suffix}`, null),
    max: num(constraints, `max_hours_${suffix}`, null),
  }
}

// ── People ───────────────────────────────────────────────────────────────
export function surnameOf(profiles, id) {
  const p = profiles?.[id]
  return (p?.surname || p?.name || 'This doctor').trim()
}

// Why this person cannot take part in staff swaps at all, or null.
// Consultants are out of scope for now even though their group is senior.
export function swapParticipantProblem(profile) {
  if (!profile) return 'not_found'
  if (profile.role === 'clerk') return 'clerk'
  if (profile.role !== 'doctor') return 'locum'
  if (profile.category === 'Consultant') return 'consultant'
  if (profile.category === 'Locum') return 'locum'
  if (profile.is_approved !== true || profile.is_active !== true) return 'inactive'
  return null
}

export function sameSwapGroup(a, b, constraints) {
  if (!flag(constraints, 'swap_groups_enforced', true)) return true
  return Boolean(a?.swap_group) && a.swap_group === b?.swap_group
}

// The shifts a senior-junior swap would leave short of senior cover, as
// their labels. A shift is everyone on the same date and shift type; a
// senior is a permanent MO or registrar (cover.seniorIds), never a locum.
function seniorCoverShortfall({ requesterEntry, targetEntry, cover, constraints, shiftTypes }) {
  const least = num(constraints, 'min_supervision_per_shift', 1)
  const seniors = new Set(cover.seniorIds || [])
  const moves = [[requesterEntry, targetEntry.profile_id], [targetEntry, requesterEntry.profile_id]]
  const moved = new Set([requesterEntry.id, targetEntry.id])
  const short = []
  // Two doctors on the very same shift: its cover does not change.
  if (requesterEntry.date === targetEntry.date && requesterEntry.shift_type_id === targetEntry.shift_type_id) return short
  for (const [slot, incoming] of moves) {
    let count = seniors.has(incoming) ? 1 : 0
    for (const e of cover.entries || []) {
      if (moved.has(e.id) || e.date !== slot.date || e.shift_type_id !== slot.shift_type_id) continue
      if (e.is_locum || e.locum_name || e.locum_contact_id || !seniors.has(e.profile_id)) continue
      count += 1
    }
    if (count < least) short.push(shiftWhen(slot, shiftTypes))
  }
  return short
}

// ── The two checks the admin Edit-mode swap has always made ──────────────
// rosterEdits.swapProblem calls this, so that swap and a staff swap cannot
// disagree about a same-day clash or leave. Returns the first problem as
// { code, doctorId, date } or null.
export function basicSwapClash({ a, b, entries, isOnLeave = () => false }) {
  const others = (entries || []).filter(e => e.id !== a.id && e.id !== b.id)
  const clash = (profileId, date) => others.some(e => e.date === date && e.profile_id === profileId)
  if (clash(a.profile_id, b.date)) return { code: 'same_day', doctorId: a.profile_id, date: b.date }
  if (clash(b.profile_id, a.date)) return { code: 'same_day', doctorId: b.profile_id, date: a.date }
  if (isOnLeave(a.profile_id, b.date)) return { code: 'on_leave', doctorId: a.profile_id, date: b.date }
  if (isOnLeave(b.profile_id, a.date)) return { code: 'on_leave', doctorId: b.profile_id, date: a.date }
  return null
}

// ── The full check ───────────────────────────────────────────────────────
//   kind              'swap' | 'cover'
//   requesterEntry    the roster_entries row the requester gives up
//   targetEntry       the row the colleague gives up (null for cover)
//   covererId         who takes the shift, for cover
//   entries           both doctors' roster_entries rows, the month before
//                     to the month after (see swapEntriesWindow)
//   shiftTypes        { [id]: shift_types row }
//   rosterMonths      { [id]: { status, deleted_at } }
//   leave             approved leave: [{ profile_id, date_from, date_to }]
//   profiles          { [id]: profiles row }
//   constraints       { key: value }
//   publicHolidays    ['YYYY-MM-DD']
//   rotations         intern_rotations rows: [{ doctor_id, start_date, end_date }]
//   lockedEntryIds    shifts that are the requester's shift in another open
//                     request, or either shift in one waiting for admin
//   now               Date | ISO string | epoch ms
export function checkSwap({
  kind = 'swap', requesterEntry, targetEntry = null, covererId = null,
  entries = [], shiftTypes = {}, rosterMonths = {}, leave = [], profiles = {},
  constraints = {}, publicHolidays = [], rotations = [], lockedEntryIds = [], now = null,
  cover = null,
}) {
  const findings = []
  const add = (tier, code, doctorId, message, extra = {}) => findings.push({ code, tier, doctorId, message, ...extra })
  const block = (code, doctorId, message) => add('blocked', code, doctorId, message)
  const admin = (code, doctorId, message, extra) => add('admin', code, doctorId, message, extra)
  const done = () => ({
    tier: findings.some(f => f.tier === 'blocked') ? 'blocked' : findings.some(f => f.tier === 'admin') ? 'admin' : 'clean',
    findings,
    hours,
  })
  let hours = {}

  const isCover = kind === 'cover'
  const requesterId = requesterEntry?.profile_id || null
  const takerId = isCover ? covererId : targetEntry?.profile_id || null
  const name = id => surnameOf(profiles, id)

  // ── The request itself ────────────────────────────────────────────────
  if (!requesterEntry || !requesterId) {
    block('no_shift', null, 'That shift is no longer on the roster.')
    return done()
  }
  if (!isCover && !targetEntry) {
    block('no_shift', null, 'The other shift is no longer on the roster.')
    return done()
  }
  if (!takerId) {
    block('no_shift', null, 'The other shift has nobody on it.')
    return done()
  }
  if (takerId === requesterId || (targetEntry && targetEntry.id === requesterEntry.id)) {
    block('same_doctor', requesterId, 'Both shifts belong to the same doctor.')
    return done()
  }

  // ── Who ───────────────────────────────────────────────────────────────
  const PARTICIPANT_TEXT = {
    not_found: 'is not on the staff list.',
    clerk: 'is a clerk and cannot swap shifts.',
    locum: 'is a locum. Locum shifts cannot be swapped here.',
    consultant: 'is a consultant. Consultant swaps are not available yet.',
    inactive: 'is not an active member of staff.',
  }
  for (const id of [requesterId, takerId]) {
    const problem = swapParticipantProblem(profiles[id])
    if (problem) block(`participant_${problem}`, id, `${name(id)} ${PARTICIPANT_TEXT[problem]}`)
  }
  if (profiles[requesterId] && profiles[takerId] && !sameSwapGroup(profiles[requesterId], profiles[takerId], constraints)) {
    // A senior and a junior may swap only when both shifts keep their senior
    // cover, and an administrator always decides. `cover` is everyone on
    // the roster those days: { entries, seniorIds }. Without it (or for a
    // cover request) the old answer stands: the groups do not mix.
    const mixed = [profiles[requesterId].swap_group, profiles[takerId].swap_group].sort().join('+') === 'junior+senior'
    const short = isCover || !cover || !targetEntry || !mixed ? null : seniorCoverShortfall({ requesterEntry, targetEntry, cover, constraints, shiftTypes })
    if (short === null) {
      block('swap_group', takerId, `${name(requesterId)} and ${name(takerId)} are in different swap groups. Seniors swap with seniors, juniors with juniors.`)
    } else if (short.length > 0) {
      for (const when of short) block('senior_cover', null, `The shift on ${when} would be left without senior cover.`)
    } else {
      admin('cross_group', null, `${name(requesterId)} and ${name(takerId)} are in different swap groups (senior and junior). Both shifts keep senior cover.`)
    }
  }

  // ── The shifts ────────────────────────────────────────────────────────
  const at = nowMs(now)
  const locked = new Set(lockedEntryIds || [])
  const given = [[requesterId, requesterEntry]]
  if (targetEntry) given.push([takerId, targetEntry])
  for (const [ownerId, entry] of given) {
    const when = shiftWhen(entry, shiftTypes)
    if (!typeOf(entry, shiftTypes)) {
      block('no_shift', ownerId, `The shift on ${shortDay(entry.date)} could not be read.`)
      continue
    }
    const month = rosterMonths[entry.roster_month_id]
    if (!month || month.status !== 'published' || month.deleted_at) {
      block('not_published', ownerId, `The roster for ${when} is not published.`)
    }
    if (entry.is_locum || entry.locum_contact_id || entry.locum_name) {
      block('locum_entry', ownerId, `The shift on ${when} is a locum shift.`)
    } else if (entry.counts_toward_contract_hours === false) {
      block('paid_locum_shift', ownerId, `The shift on ${when} is a paid locum shift and cannot be swapped.`)
    }
    if (entry.vacated_profile_id) {
      block('vacated_entry', ownerId, `The shift on ${when} is already covering for someone else.`)
    }
    if (shiftStartMs(entry, shiftTypes) <= at) {
      block('started', ownerId, `The shift on ${when} has already started.`)
    }
    if (locked.has(entry.id)) {
      block('in_open_request', ownerId, `The shift on ${when} is already part of another swap request.`)
    }
  }
  // Anything above means the shifts or people are not what a swap needs;
  // the schedule rules below would only add noise.
  // Anything that already blocks the swap ends the check; a finding that
  // only needs an administrator does not: the other rules still run.
  if (findings.some(f => f.tier === 'blocked')) return done()

  // ── Before and after ──────────────────────────────────────────────────
  // Only real doctors' own shifts count toward a doctor's schedule.
  const byId = new Map()
  for (const e of entries) if (e?.id && e.profile_id && !e.is_locum) byId.set(e.id, e)
  byId.set(requesterEntry.id, requesterEntry)
  if (targetEntry) byId.set(targetEntry.id, targetEntry)
  const before = [...byId.values()]
  const after = before.map(e => {
    if (e.id === requesterEntry.id) return { ...e, profile_id: takerId }
    if (targetEntry && e.id === targetEntry.id) return { ...e, profile_id: requesterId }
    return e
  })
  const scheduleOf = (rows, id) => rows.filter(e => e.profile_id === id).sort((x, y) => shiftStartMs(x, shiftTypes) - shiftStartMs(y, shiftTypes))

  const holidays = new Set((publicHolidays || []).map(d => String(d).slice(0, 10)))
  const gapMs = num(constraints, 'post_call_gap_hours', 46) * HOUR
  const maxDayRun = num(constraints, 'max_consecutive_day_shifts', 6)
  const maxNightRun = num(constraints, 'night_block_max', 3)
  const minDaysOff = num(constraints, 'min_days_off_per_month', 9)
  const teachingDay = num(constraints, 'registrar_teaching_day', 3) % 7
  const teachingSkipsPh = flag(constraints, 'registrar_teaching_skip_ph', true)
  const hardBlockCodes = new Set(list(constraints, 'registrar_wednesday_hard_block'))
  const ifNecessaryCodes = new Set(list(constraints, 'registrar_wednesday_allowed_if_necessary'))
  const overtimeCodes = new Set(list(constraints, 'cosmo_psych_allowed_shifts'))
  const rotationEnforced = flag(constraints, 'forward_rotation_enforced', true)
  const ranks = rankMap(constraints)
  const isNight = e => typeOf(e, shiftTypes)?.is_night_shift === true
  const codeOf = e => typeOf(e, shiftTypes)?.code || ''
  const rankOf = e => ranks[codeOf(e)] ?? typeOf(e, shiftTypes)?.shift_rank ?? null
  const hoursOf = e => (e.counts_toward_contract_hours === false ? 0 : Number(typeOf(e, shiftTypes)?.duration_hours || 0) + Number(e.extra_hours || 0))
  const monthOf = e => String(e.date).slice(0, 7)

  // Each doctor, the shift they take and the shift they give up.
  const moves = [
    { id: takerId, taken: requesterEntry, givenUp: targetEntry },
    ...(targetEntry ? [{ id: requesterId, taken: targetEntry, givenUp: requesterEntry }] : [{ id: requesterId, taken: null, givenUp: requesterEntry }]),
  ]

  for (const { id, taken, givenUp } of moves) {
    const profile = profiles[id]
    const was = scheduleOf(before, id)
    const will = scheduleOf(after, id)
    const who = name(id)

    // Hours and days off, in every month this doctor's shifts change.
    const months = [...new Set([taken, givenUp].filter(Boolean).map(monthOf))].sort()
    const limits = hoursLimits(profile, constraints)
    hours[id] = months.map(month => {
      const sum = rows => rows.filter(e => monthOf(e) === month).reduce((t, e) => t + hoursOf(e), 0)
      return { month, before: sum(was), after: sum(will) }
    })
    for (const h of hours[id]) {
      const label = MONTHS[Number(h.month.slice(5, 7)) - 1]
      if (limits.max != null && h.after > limits.max && h.after > h.before) {
        admin('hours_over', id, `${who} would go from ${h.before} to ${h.after} hours in ${label}. The most for this contract is ${limits.max}.`)
      }
      if (limits.min != null && h.after < limits.min && h.after < h.before) {
        admin('hours_under', id, `${who} would go from ${h.before} to ${h.after} hours in ${label}. The least for this contract is ${limits.min}.`)
      }
      const [y, m] = h.month.split('-').map(Number)
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
      const off = rows => daysInMonth - new Set(rows.filter(e => monthOf(e) === h.month).map(e => e.date)).size
      if (off(will) < minDaysOff && off(will) < off(was)) {
        admin('days_off', id, `${who} would have ${off(will)} days off in ${label}. The least is ${minDaysOff}.`)
      }
    }

    // Weekends: the one they join and the one they leave.
    if (profile?.weekend_day_saturday_only !== true) {
      const saturdays = new Set()
      for (const e of [taken, givenUp]) {
        if (!e) continue
        const dow = weekdayOf(e.date)
        if (dow === 6) saturdays.add(e.date)
        if (dow === 0) saturdays.add(addDaysStr(e.date, -1))
      }
      for (const sat of saturdays) {
        const sun = addDaysStr(sat, 1)
        const state = rows => {
          const s = rows.find(e => e.date === sat)
          const u = rows.find(e => e.date === sun)
          if (!s && !u) return 'off'
          if (!s || !u) return 'one_day'
          return isNight(s) === isNight(u) ? 'whole' : 'mixed'
        }
        const [pre, post] = [state(was), state(will)]
        if (post === pre || post === 'off' || post === 'whole') continue
        admin('weekend_split', id, post === 'one_day'
          ? `${who} would work only one day of the weekend of ${shortDay(sat)}. A weekend is normally worked as Saturday and Sunday together.`
          : `${who} would work a day shift and a night shift on the weekend of ${shortDay(sat)}. Both days are normally the same kind of shift.`)
      }
    }

    if (!taken) continue
    const takenWhen = shiftWhen(taken, shiftTypes)
    const takenCode = codeOf(taken)
    const rest = will.filter(e => e.id !== taken.id)

    // ── Blocked ─────────────────────────────────────────────────────────
    if (rest.some(e => e.date === taken.date)) {
      block('same_day', id, `${who} already has another shift on ${shortDay(taken.date)}.`)
    }
    if ((leave || []).some(l => l.profile_id === id && taken.date >= String(l.date_from).slice(0, 10) && taken.date <= String(l.date_to).slice(0, 10))) {
      block('on_leave', id, `${who} is on approved leave on ${shortDay(taken.date)}.`)
    }
    // Post-call rest, both ways: the shift they take against nights they
    // already hold, and their other shifts against a night they take.
    // Only the shifts either side of it matter: rest is owed after the
    // last night of a run, and the next night of a run is not a return.
    const takenStart = shiftStartMs(taken, shiftTypes)
    const earlier = rest.filter(e => shiftStartMs(e, shiftTypes) <= takenStart).pop()
    const later = rest.find(e => shiftStartMs(e, shiftTypes) > takenStart)
    for (const [first, second] of [[earlier, taken], [taken, later]]) {
      if (!first || !second || !isNight(first)) continue
      if (isNight(second) && second.date === addDaysStr(first.date, 1)) continue
      if (shiftStartMs(second, shiftTypes) < shiftEndMs(first, shiftTypes) + gapMs) {
        block('post_call', id, `${who} would work ${shiftWhen(second, shiftTypes)} too soon after the night shift of ${shortDay(first.date)}. ${num(constraints, 'post_call_gap_hours', 46)} hours of rest are needed after a night.`)
      }
    }
    const onTeachingDay = profile?.category === 'Registrar'
      && weekdayOf(taken.date) === teachingDay
      && !(teachingSkipsPh && holidays.has(taken.date))
    if (onTeachingDay && hardBlockCodes.has(takenCode)) {
      block('registrar_teaching', id, `${who} is a registrar and cannot work the ${startTimeOf(taken, shiftTypes)} shift on ${shortDay(taken.date)}, the teaching day.`)
    }
    if (profile?.contract_type === 'Junior_Doctor_Overtime' && overtimeCodes.size > 0 && !overtimeCodes.has(takenCode)) {
      block('overtime_shift', id, `${who} works overtime shifts only and cannot take the shift on ${takenWhen}.`)
    }
    if (profile?.scheduled_inactive_date && taken.date >= String(profile.scheduled_inactive_date).slice(0, 10)) {
      block('leaving', id, `${who} will no longer be working in the EC on ${shortDay(taken.date)}.`)
    }
    const mine = (rotations || []).filter(r => r.doctor_id === id)
    if (mine.length > 0 && mine.every(r => r.end_date)) {
      const lastEnd = mine.map(r => String(r.end_date).slice(0, 10)).sort().pop()
      if (taken.date > lastEnd) block('rotation_ended', id, `${who}'s rotation in the EC ends before ${shortDay(taken.date)}.`)
    }

    // ── Needs admin ─────────────────────────────────────────────────────
    if (onTeachingDay && ifNecessaryCodes.has(takenCode)) {
      admin('registrar_teaching_if_necessary', id, `${who} is a registrar and would work ${takenWhen}, the teaching day. That shift is allowed only when necessary.`)
    }
    if (rotationEnforced) {
      const dayBefore = will.find(e => e.date === addDaysStr(taken.date, -1))
      const dayAfter = will.find(e => e.date === addDaysStr(taken.date, 1))
      for (const [first, second] of [[dayBefore, taken], [taken, dayAfter]]) {
        if (!first || !second) continue
        const [r1, r2] = [rankOf(first), rankOf(second)]
        if (r1 == null || r2 == null || r2 >= r1) continue
        admin('backward_rotation', id, `${who} would go from a later shift on ${shiftWhen(first, shiftTypes)} to an earlier one on ${shiftWhen(second, shiftTypes)}. Shift times should not move earlier on back-to-back days.`, { dates: [first.date, second.date] })
      }
    }
    // A run of back-to-back days of the same kind (day or night) that
    // includes the shift taken.
    const night = isNight(taken)
    const sameKind = new Set(will.filter(e => isNight(e) === night).map(e => e.date))
    let run = 1
    let firstDay = taken.date
    for (let d = addDaysStr(taken.date, -1); sameKind.has(d); d = addDaysStr(d, -1)) { run += 1; firstDay = d }
    for (let d = addDaysStr(taken.date, 1); sameKind.has(d); d = addDaysStr(d, 1)) run += 1
    if (!night && run > maxDayRun) {
      admin('day_run', id, `${who} would work ${run} day shifts in a row from ${shortDay(firstDay)}. The most is ${maxDayRun}.`)
    }
    if (night && run > maxNightRun) {
      admin('night_run', id, `${who} would work ${run} night shifts in a row from ${shortDay(firstDay)}. The most is ${maxNightRun}.`)
    }
  }

  // ── Needs admin, whatever the schedule ────────────────────────────────
  if (isCover) {
    admin('cover_only', requesterId, `${name(takerId)} would cover ${name(requesterId)}'s shift on ${shiftWhen(requesterEntry, shiftTypes)} and get no shift back, so hours need to be made up elsewhere.`)
  }
  const soonest = Math.min(...given.map(([, e]) => shiftStartMs(e, shiftTypes)))
  if (soonest - at < SWAP_WINDOW_HOURS * HOUR) {
    const first = given.map(([, e]) => e).sort((x, y) => shiftStartMs(x, shiftTypes) - shiftStartMs(y, shiftTypes))[0]
    admin('inside_48_hours', null, `The shift on ${shiftWhen(first, shiftTypes)} starts in less than ${SWAP_WINDOW_HOURS} hours.`)
  }

  return done()
}
