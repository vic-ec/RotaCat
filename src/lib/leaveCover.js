import { supabase } from './supabase'
import { resolveVacancy } from './rosterVacancy'

// Deciding cover while capturing leave. When an admin captures leave over
// days the doctor is rostered on, the capture form's second panel asks what
// happens to each of those shifts. The choices are the roster's own Mark
// absent ones, carried out by the same function (resolveVacancy), so the
// roster, the change log and the locum offers end up exactly as they do
// when the admin works from the roster — plus "Decide later", which leaves
// the shift as it is (it then shows under the Dashboard's Needs attention).

export const COVER_CHOICES = [
  { value: 'replace', label: 'Replace now', short: 'Replace now', hint: 'A doctor or locum takes the shift' },
  { value: 'advertise', label: 'Advertise for a locum', short: 'Advertise', hint: 'An open slot, offered to locums' },
  { value: 'open', label: "Open slot, don't advertise", short: 'Open slot', hint: 'An open slot, filled later by hand' },
  { value: 'none', label: 'No cover', short: 'No cover', hint: 'The shift runs short; only the struck-through name shows' },
  { value: 'later', label: 'Decide later', short: 'Decide later', hint: 'The leave is captured and the roster is left as it is. The shift stays under Needs attention until cover is arranged.' },
]
export const DEFAULT_COVER_CHOICE = 'later'

const fullName = p => [p?.name, p?.surname].filter(Boolean).join(' ')

// The roster rows the doctor holds in the range, earliest first, on draft
// and published rosters alike: { entryId, date, rosterMonthId, shiftCode,
// shiftLabel, entry }. `entry` is the bare row, for the change log's
// snapshot. Never throws: [] when it can't be read.
export async function fetchRosterOverlapEntries({ profileId, dateFrom, dateTo }) {
  try {
    const { data, error } = await supabase
      .from('roster_entries')
      .select('*, shift_type:shift_types(code, label)')
      .eq('profile_id', profileId)
      .gte('date', dateFrom)
      .lte('date', dateTo)
    if (error) return []
    return (data || [])
      .filter(row => row.id && row.profile_id === profileId)
      .map(row => {
        const { shift_type: shiftType, ...entry } = row
        return {
          entryId: row.id,
          date: row.date?.slice(0, 10),
          rosterMonthId: row.roster_month_id ?? null,
          shiftCode: shiftType?.code || 'UNKNOWN',
          shiftLabel: shiftType?.label || shiftType?.code || 'Shift',
          entry,
        }
      })
      .sort((a, b) => a.date.localeCompare(b.date) || a.shiftCode.localeCompare(b.shiftCode))
  } catch {
    return []
  }
}

// Pure. Who could take a shift on each date: active doctors and locums
// with an account, without the doctor going on leave, anyone already
// rostered that day (replacing with them would open a second gap, which is
// the roster's job to chain) and anyone on approved leave that day.
//   people   [{ id, name, surname, role, is_active }]
//   rostered [{ date, profile_id }]
//   leave    [{ profile_id, date_from, date_to }]
// → { [date]: [{ kind: 'doctor' | 'locum', id, name }] }
export function coverCandidatesByDate({ dates, people, rostered, leave, excludeProfileId }) {
  const out = {}
  for (const date of dates) {
    const busy = new Set((rostered || []).filter(r => r.date?.slice(0, 10) === date && r.profile_id).map(r => r.profile_id))
    const away = new Set((leave || []).filter(l => l.date_from <= date && date <= l.date_to).map(l => l.profile_id))
    out[date] = (people || [])
      .filter(p => p.id !== excludeProfileId && p.is_active !== false && !busy.has(p.id) && !away.has(p.id))
      .map(p => ({ kind: p.role === 'locum' ? 'locum' : 'doctor', id: p.id, name: p.name, surname: p.surname, label: `${fullName(p)}${p.role === 'locum' ? ' (locum)' : ''}` }))
      .sort((a, b) => a.label.localeCompare(b.label))
  }
  return out
}

// The reads behind coverCandidatesByDate. Never throws: {} on failure, and
// "Replace now" then has nobody to offer.
export async function fetchCoverCandidates({ dates, excludeProfileId }) {
  if (!dates?.length) return {}
  const from = dates[0]
  const to = dates[dates.length - 1]
  try {
    const [peopleRes, rosteredRes, leaveRes] = await Promise.all([
      supabase.from('profiles').select('id, name, surname, role, is_active').in('role', ['doctor', 'locum']).eq('is_approved', true),
      supabase.from('roster_entries').select('date, profile_id').gte('date', from).lte('date', to),
      supabase.from('leave_requests').select('profile_id, date_from, date_to').eq('status', 'approved').lte('date_from', to).gte('date_to', from),
    ])
    if (peopleRes.error) return {}
    return coverCandidatesByDate({
      dates,
      people: peopleRes.data || [],
      rostered: rosteredRes.data || [],
      leave: leaveRes.data || [],
      excludeProfileId,
    })
  } catch {
    return {}
  }
}

// Carry out the choices, one shift at a time, after the leave is on
// record. A shift on 'later' is left alone. One shift failing does not stop
// the rest: the leave is already captured, so each roster change stands or
// falls on its own and the failures are reported.
//   choices       { [entryId]: 'replace' | 'advertise' | 'open' | 'none' | 'later' }
//   replacements  { [entryId]: { kind, id, name, surname } } for 'replace'
// → { changed: n, failed: [{ date, message }] }
export async function applyLeaveCover({ shifts, choices, replacements = {}, leaveType, leaveRequestId, profileId, adminId }) {
  let changed = 0
  const failed = []
  for (const shift of shifts) {
    const cover = choices[shift.entryId] || DEFAULT_COVER_CHOICE
    if (cover === 'later') continue
    try {
      await resolveVacancy({
        rosterMonthId: shift.rosterMonthId,
        vacancy: { entryId: shift.entryId, date: shift.date, shiftCode: shift.shiftCode, currentProfileId: profileId },
        reason: leaveType === 'sick' ? 'sick' : 'leave',
        leaveType,
        cover,
        replacement: cover === 'replace' ? (replacements[shift.entryId] || null) : null,
        existingLeaveId: leaveRequestId,
        adminId,
        entryBefore: shift.entry,
      })
      changed += 1
    } catch (err) {
      failed.push({ date: shift.date, message: err.message })
    }
  }
  return { changed, failed }
}
