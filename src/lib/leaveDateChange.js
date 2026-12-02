// Change leave dates (admins): shorten approved leave from either end, or
// take days out of the middle (it splits in two). Only ever removes days.
// The pure part of the dialog lives here; the write is the
// change_leave_dates() database function (migration 20261202180000).
import { supabase } from './supabase'
import { addDays, parseLocalDate } from './dateRange'

export const CHANGE_MODES = [
  { value: 'end', label: 'End early' },
  { value: 'start', label: 'Start later' },
  { value: 'out', label: 'Take days out' },
]

// Every date from `from` to `to`, inclusive.
export function daysBetween(from, to) {
  const out = []
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d)
  return out
}

// The periods that stay as leave for a choice, or { error }.
//   end   { lastDay }        leave ends on lastDay (before the current end)
//   start { firstDay }       leave starts on firstDay (after the current start)
//   out   { outFrom, outTo } those days come out; at least one day stays on
//                            each side (else it is "end early"/"start later")
export function partsForChange(request, mode, { lastDay, firstDay, outFrom, outTo } = {}) {
  const from = request.date_from.slice(0, 10)
  const to = request.date_to.slice(0, 10)
  if (mode === 'end') {
    if (!lastDay || lastDay < from || lastDay >= to) return { error: 'Choose a last day before the current end of the leave.' }
    return { parts: [{ from, to: lastDay }] }
  }
  if (mode === 'start') {
    if (!firstDay || firstDay <= from || firstDay > to) return { error: 'Choose a first day after the current start of the leave.' }
    return { parts: [{ from: firstDay, to }] }
  }
  if (!outFrom || !outTo || outTo < outFrom) return { error: 'Choose the days to take out.' }
  if (outFrom <= from || outTo >= to) return { error: 'Leave at least one day of leave on each side. To remove days from the start or end, use Start later or End early.' }
  return { parts: [{ from, to: addDays(outFrom, -1) }, { from: addDays(outTo, 1), to }] }
}

// The dates the change removes from the leave.
export function removedDates(request, parts) {
  const kept = new Set(parts.flatMap(p => daysBetween(p.from, p.to)))
  return daysBetween(request.date_from.slice(0, 10), request.date_to.slice(0, 10)).filter(d => !kept.has(d))
}

// Annual leave days in a period, counted automatically: weekdays that are
// not public holidays. An admin can overrule the figure in the dialog.
export function autoLeaveDays(from, to, holidays = new Set()) {
  return daysBetween(from, to).filter(d => {
    const dow = parseLocalDate(d).getDay()
    return dow !== 0 && dow !== 6 && !holidays.has(d)
  }).length
}

export async function fetchHolidaySet(from, to) {
  try {
    const { data } = await supabase.from('public_holidays').select('date').gte('date', from).lte('date', to)
    return new Set((data || []).map(h => h.date.slice(0, 10)))
  } catch { return new Set() }
}

// The whole request, as the dialog needs it (callers hold different shapes).
export async function fetchLeaveRequest(id) {
  const { data, error } = await supabase.from('leave_requests')
    .select('*, profiles!leave_requests_profile_id_fkey(name, surname)').eq('id', id).maybeSingle()
  if (error || !data) return null
  return { ...data, date_from: data.date_from.slice(0, 10), date_to: data.date_to.slice(0, 10) }
}

// parts: [{ from, to, leaveDays | null }]. Resolves to the updated rows.
export async function changeLeaveDates(requestId, parts, reason) {
  const { data, error } = await supabase.rpc('change_leave_dates', {
    p_request_id: requestId,
    p_parts: parts.map(p => ({ date_from: p.from, date_to: p.to, annual_leave_days: p.leaveDays ?? null })),
    p_reason: (reason || '').trim(),
  })
  if (error) {
    const m = error.message || ''
    if (/does not exist/i.test(m)) throw new Error('Changing leave dates is not available yet. Please ask an admin to finish the update.')
    if (/permission denied|row-level security/i.test(m)) throw new Error("You don't have permission to change this leave.")
    throw new Error(m || 'Could not change these leave dates. Please try again.')
  }
  return data
}
