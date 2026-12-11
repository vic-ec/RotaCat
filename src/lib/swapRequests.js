// Staff swap requests, as the Swaps page reads and changes them.
//
// Reads go straight to the tables: row-level security already limits a
// doctor to requests they made, were asked about or won, and lets an
// administrator see all of them. Changes never do. Every one goes through
// the swap-requests Edge Function (callSwap), which checks the caller,
// re-runs the rules on fresh data and only then writes.
//
// Everything below "Pure" is plain data in, plain data out, so the page
// only formats.
import { supabase } from './supabase'
import { parseLocalDate } from './dateRange'
import { shortDate } from './reviewLog'

const FUNCTION_NAME = 'swap-requests'

const PERSON = 'id, name, surname, category, role, color_code, avatar_url, pattern_type, swap_group'
const ENTRY = 'id, date, roster_month_id, profile_id, start_time_override, end_time_override, shift_type:shift_types(code, label, start_time, end_time, duration_hours, is_night_shift)'
const REQUEST_COLUMNS = `
  id, kind, status, requester_id, requester_entry_id, target_id, target_entry_id,
  requester_notes, target_response_notes, admin_notes, admin_reasons, needs_admin,
  expires_at, accepted_at, applied_at, cancelled_at, cancel_reason, admin_approved_at, created_at, updated_at,
  requester:profiles!swap_requests_requester_id_fkey(${PERSON}),
  winner:profiles!swap_requests_target_id_fkey(${PERSON}),
  requester_entry:roster_entries!swap_requests_requester_entry_id_fkey(${ENTRY}),
  target_entry:roster_entries!swap_requests_target_entry_id_fkey(${ENTRY}),
  targets:swap_request_targets(
    id, target_id, target_entry_id, status, response_note, responded_at, created_at,
    person:profiles!swap_request_targets_target_id_fkey(${PERSON}),
    entry:roster_entries!swap_request_targets_target_entry_id_fkey(${ENTRY})
  )`

// ── Reading ──────────────────────────────────────────────────────────────
// Every request this person may see, newest first.
export async function fetchSwapRequests({ limit = 300 } = {}) {
  const { data, error } = await supabase
    .from('swap_requests').select(REQUEST_COLUMNS)
    .order('created_at', { ascending: false }).limit(limit)
  return { requests: data || [], error: error?.message ?? null }
}

// "Sent to n people" for a colleague, who can see only their own row.
export async function fetchTargetCount(requestId) {
  const { data, error } = await supabase.rpc('swap_request_target_count', { p_request_id: requestId })
  return error || typeof data !== 'number' ? null : data
}

// A doctor's own upcoming shifts on published rosters, soonest first: the
// "which shift?" list when a request starts from the Swaps page.
export async function fetchMyUpcomingShifts(profileId, today) {
  const { data, error } = await supabase
    .from('roster_entries')
    .select(`${ENTRY}, is_locum, counts_toward_contract_hours, roster_months!inner(status, deleted_at)`)
    .eq('profile_id', profileId).eq('is_locum', false).gte('date', today)
    .eq('roster_months.status', 'published').is('roster_months.deleted_at', null)
    .order('date', { ascending: true }).limit(120)
  return { shifts: (data || []).filter(e => e.counts_toward_contract_hours !== false), error: error?.message ?? null }
}

// Names for the candidate list, which comes back from the server as ids.
export async function fetchPeople(ids) {
  if (!ids || ids.length === 0) return {}
  const { data } = await supabase.from('profiles').select(PERSON).in('id', [...new Set(ids)])
  return Object.fromEntries((data || []).map(p => [p.id, p]))
}

// The two nav badges.
export async function countNeedingMyReply(profileId) {
  const { data } = await supabase
    .from('swap_request_targets').select('swap_request_id, request:swap_requests!inner(status)')
    .eq('target_id', profileId).eq('status', 'pending').eq('request.status', 'pending')
  return new Set((data || []).map(r => r.swap_request_id)).size
}

export async function countAwaitingAdmin() {
  const { count } = await supabase.from('swap_requests').select('id', { count: 'exact', head: true }).eq('status', 'awaiting_admin')
  return count || 0
}

// ── Changing ─────────────────────────────────────────────────────────────
// Resolves to { ok: true, ...result } or { ok: false, error, blocked, findings }.
export async function callSwap(action, payload = {}) {
  const { data, error } = await supabase.functions.invoke(FUNCTION_NAME, { body: { action, ...payload } })
  if (error) {
    let body = null
    try { body = await error.context?.json?.() } catch { /* not JSON */ }
    return {
      ok: false,
      error: body?.error || 'Something went wrong. Please try again.',
      blocked: body?.blocked === true,
      findings: body?.findings || [],
    }
  }
  return { ok: true, ...(data || {}) }
}

// ── Pure ─────────────────────────────────────────────────────────────────
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// The one line under the Swap shifts | Cover only switch.
export const EXPLAINER = {
  swap: 'Clean swaps are updated as soon as the other person accepts; otherwise admin decides.',
  cover: 'Cover only means nobody gives you a shift back. Cover-only requests require admin approval, as hours need to be made up elsewhere.',
}

export const OPEN_STATUSES = ['pending', 'awaiting_admin']

// "Thursday 17 December"
export function longDate(dateStr) {
  if (!dateStr) return ''
  const d = parseLocalDate(dateStr)
  return `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

// "15:00–01:00", honouring a time override on the shift.
export function shiftTimes(entry) {
  const start = entry?.start_time_override || entry?.shift_type?.start_time || entry?.start
  const end = entry?.end_time_override || entry?.shift_type?.end_time || entry?.end
  if (!start || !end) return ''
  return `${String(start).slice(0, 5)}–${String(end).slice(0, 5)}`
}

// "Thu 17 Dec · 15:00–01:00"
export function shiftLine(entry) {
  if (!entry?.date) return 'Shift no longer on the roster'
  return `${shortDate(entry.date)} · ${shiftTimes(entry)}`
}

export function shiftHours(entry) {
  const h = Number(entry?.shift_type?.duration_hours ?? entry?.hours)
  return Number.isFinite(h) && h > 0 ? h : null
}

const shortDay = dateStr => { const d = parseLocalDate(dateStr); return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}` }

// The four parts of the day a swap list is filtered by, from the start
// time: Day (08h), Midday (12h and 13h), Late (15h), Night (20h and 22h).
export const SHIFT_BANDS = [['day', 'Day'], ['midday', 'Midday'], ['late', 'Late'], ['night', 'Night']]
export function shiftBand(entry) {
  const start = Number(String(entry?.start_time_override || entry?.shift_type?.start_time || entry?.start || '').slice(0, 2))
  if (entry?.shift_type?.is_night_shift || start >= 19 || start < 6) return 'night'
  if (start >= 14) return 'late'
  return start >= 11 ? 'midday' : 'day'
}

// "Mon 28 Dec 2026 08h-18h": one shift on one line of a title bar.
export function shiftTitleLine(entry) {
  const d = parseLocalDate(entry.date)
  const hh = t => `${String(t || '').slice(0, 2)}h`
  const start = entry?.start_time_override || entry?.shift_type?.start_time || entry?.start
  const end = entry?.end_time_override || entry?.shift_type?.end_time || entry?.end
  return `${WEEKDAYS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)} ${d.getFullYear()} ${hh(start)}-${hh(end)}`
}

// Day, Late or Night, as the Dashboard's shift cards name them.
export function shiftKindLabel(entry) {
  const st = entry?.shift_type
  if (st?.is_night_shift) return 'Night'
  if (Number(String(entry?.start_time_override || st?.start_time || entry?.start || '').slice(0, 2)) >= 20) return 'Night'
  const start = Number(String(entry?.start_time_override || st?.start_time || '').slice(0, 2))
  const end = Number(String(entry?.end_time_override || st?.end_time || '').slice(0, 2))
  return start >= 12 || end <= start ? 'Late' : 'Day'
}

// Where a named shift links to: that day on the roster, with the doctor lit.
export function rosterLinkFor(entry, doctorId) {
  if (!entry?.roster_month_id || !entry?.date) return null
  return `/roster/${entry.roster_month_id}?date=${entry.date}${doctorId ? `&doctor=${doctorId}` : ''}`
}

export function surname(person) {
  return (person?.surname || person?.name || 'A colleague').trim()
}

// "Sarah Naidoo": first name and surname, as the roster's own dialogs show.
export function fullName(person) {
  const name = [person?.name, person?.surname].map(v => (v || '').trim()).filter(Boolean).join(' ')
  return name || 'A colleague'
}

// "Sarah Naidoo (MO)"
export function nameAndCategory(person) {
  const meta = personMeta(person)
  return meta ? `${fullName(person)} (${meta})` : fullName(person)
}

// The category, shortened where the full word is long.
const CATEGORY_SHORT = { Registrar: 'Reg', Consultant: 'Cons' }
export function personMeta(person) {
  if (!person?.category) return ''
  return CATEGORY_SHORT[person.category] || person.category
}

// "Thu 17 Dec, 08:00"
export function dateTimeLabel(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = n => String(n).padStart(2, '0')
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
  return `${shortDate(day)}, ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// The status tag of a whole request: { label, tone, icon }. `icon` is the
// name of a Lucide icon, or null (see SwapStatusTag).
export function requestStatus(request) {
  switch (request?.status) {
    case 'pending': return { label: 'Waiting for a reply', tone: 'warning', icon: 'MessageCircleMore' }
    case 'awaiting_admin': return { label: 'Waiting for admin', tone: 'warning', icon: 'Clock' }
    case 'completed': return { label: 'Swapped', tone: 'success', icon: 'MessageCircleCheck' }
    case 'admin_rejected': return { label: 'Declined by admin', tone: 'danger', icon: 'MessageCircleX' }
    case 'expired': return { label: 'Expired', tone: 'neutral', icon: 'Hourglass' }
    default: return { label: 'Cancelled', tone: 'neutral', icon: null }
  }
}

// One colleague's reply.
export function targetStatus(row) {
  switch (row?.status) {
    case 'pending': return { label: 'Waiting', tone: 'warning', icon: 'MessageCircleMore' }
    case 'accepted': return { label: 'Accepted', tone: 'success', icon: 'MessageCircleCheck' }
    case 'declined': return { label: 'Declined', tone: 'danger', icon: 'MessageCircleX' }
    case 'filled': return { label: 'Filled by someone else', tone: 'neutral', icon: null }
    case 'expired': return { label: 'Expired', tone: 'neutral', icon: 'Hourglass' }
    default: return { label: 'Cancelled', tone: 'neutral', icon: null }
  }
}

// What a request looks like to this person in History: the winner and the
// requester see the request's outcome; anyone else asked sees their own.
export function statusForViewer(request, viewerId) {
  if (request.requester_id === viewerId || request.target_id === viewerId) return requestStatus(request)
  const mine = (request.targets || []).filter(t => t.target_id === viewerId)
  const row = mine.find(t => t.status !== 'withdrawn') || mine[0]
  return row ? targetStatus(row) : requestStatus(request)
}

// The rows of a request still waiting on this person.
export function pendingRowsFor(request, viewerId) {
  if (request.status !== 'pending') return []
  return (request.targets || []).filter(t => t.target_id === viewerId && t.status === 'pending')
}

function involves(request, viewerId) {
  return request.requester_id === viewerId || request.target_id === viewerId
    || (request.targets || []).some(t => t.target_id === viewerId)
}

// The three sections of a doctor's Swaps page.
export function splitMySwaps(requests, viewerId) {
  const needsReply = []
  const mine = []
  const history = []
  for (const r of requests || []) {
    if (!involves(r, viewerId)) continue
    if (pendingRowsFor(r, viewerId).length > 0) needsReply.push(r)
    else if (r.requester_id === viewerId && OPEN_STATUSES.includes(r.status)) mine.push(r)
    else history.push(r)
  }
  const recent = (a, b) => String(b.updated_at || b.created_at).localeCompare(String(a.updated_at || a.created_at))
  return { needsReply, mine, history: history.sort(recent) }
}

// The three tabs of the administrator's view.
export function splitAdminSwaps(requests) {
  const list = requests || []
  return {
    approval: list.filter(r => r.status === 'awaiting_admin'),
    progress: list.filter(r => r.status === 'pending'),
    all: list,
  }
}

// "Asked Jacobs, Naidoo · 1 declined" / "With Jacobs · Thu 17 Dec · 08:00–18:00"
export function askedSummary(request) {
  if (request.target_id) {
    const withWhom = `With ${nameAndCategory(request.winner)}`
    return request.kind === 'cover' ? `${withWhom} · cover only` : `${withWhom} · ${shiftLine(request.target_entry)}`
  }
  const rows = (request.targets || []).filter(t => t.status !== 'withdrawn')
  const names = [...new Map(rows.map(t => [t.target_id, nameAndCategory(t.person)])).values()]
  const declined = new Set(rows.filter(t => t.status === 'declined').map(t => t.target_id)).size
  if (names.length === 0) return 'Nobody is being asked'
  return `Asked ${names.join(', ')}${declined > 0 ? ` · ${declined} declined` : ''}`
}

// The notes behind "Reason and replies · n": the requester's reason, each
// colleague's reply, and anything an administrator added.
export function reasonAndReplies(request) {
  const notes = []
  if (request.requester_notes) notes.push({ key: 'reason', who: fullName(request.requester), label: 'reason for the request', text: request.requester_notes })
  for (const t of request.targets || []) {
    if (!t.response_note) continue
    notes.push({ key: t.id, who: fullName(t.person), label: t.status === 'accepted' ? 'reply on accepting' : 'reply', text: t.response_note })
  }
  if (request.admin_notes) notes.push({ key: 'admin', who: 'Admin', label: 'suggestion to both doctors', text: request.admin_notes })
  if (request.cancel_reason) notes.push({ key: 'cancel', who: 'RotaCat', label: 'why it was closed', text: request.cancel_reason })
  return notes
}

// Reason and replies are shown in full whenever an administrator is, or
// was, needed. For a clean swap they sit behind one row.
export function showsNotesInFull(request) {
  return request.kind === 'cover' || request.needs_admin === true
    || request.status === 'awaiting_admin' || request.status === 'admin_rejected'
}

// A reason is required when the request will need admin approval: cover
// only, or any ticked choice marked "Needs admin".
export function reasonRequired({ kind, selected }) {
  return kind === 'cover' || (selected || []).some(c => c.tier === 'admin')
}

// The warning tags on a card, from the findings an administrator will see.
const FINDING_LABEL = {
  cover_only: 'Cover only',
  inside_48_hours: 'Inside 48 hours',
  backward_rotation: 'Earlier shift next day',
  day_run: 'Too many days in a row',
  night_run: 'Too many nights in a row',
  hours_over: 'Hours over the limit',
  hours_under: 'Hours under the minimum',
  days_off: 'Too few days off',
  registrar_teaching_if_necessary: 'Teaching day',
  weekend_split: 'Weekend split',
  cross_group: 'Senior and junior swap',
}

// Why each alert appears, in one sentence. `who` is "You" or a colleague's
// full name. No figures: a colleague's hours are not the reader's to see.
const RULE_INFO = {
  cover_only: { title: 'Cover only', why: () => 'Nobody gives a shift back, so the hours have to be made up elsewhere.' },
  inside_48_hours: { title: 'Inside 48 hours', why: () => 'A shift in this swap starts in less than 48 hours.' },
  backward_rotation: {
    title: 'Earlier shift next day',
    why: (who, f) => (f?.dates?.length === 2
      ? `${who} would start earlier on ${shortDay(f.dates[1])} than on ${shortDay(f.dates[0])}, the day before.`
      : `${who} would start earlier than the shift the day before.`),
  },
  day_run: { title: 'Too many days in a row', why: who => `${who} would work too many day shifts in a row.` },
  night_run: { title: 'Too many nights in a row', why: who => `${who} would work too many night shifts in a row.` },
  hours_over: { title: 'Hours over the limit', why: who => `${who} would be over the monthly hours limit.` },
  hours_under: { title: 'Hours under the minimum', why: who => `${who} would be under the monthly minimum hours.` },
  days_off: { title: 'Too few days off', why: who => `${who} would have too few days off in the month.` },
  registrar_teaching_if_necessary: { title: 'Teaching day', why: who => `${who} would work on the registrars' teaching day.` },
  cross_group: { title: 'Senior and junior swap', why: () => 'A senior and a junior are swapping, so admin checks senior cover first.' },
  weekend_split: { title: 'Weekend split', why: who => `${who} would work only one day of a weekend, or a day and a night shift on it.` },
}
const OTHER_RULE = { title: 'Scheduling rule', why: () => 'This swap touches a scheduling rule, so admin reviews it before the roster is updated.' }

// What happens next, by where the alert is being read.
export const RULE_NEXT = {
  ask: 'You can still ask: admin decides once your colleague accepts.',
  reply: 'If you accept, admin decides before the roster changes.',
  waiting: 'Admin has been told and will decide.',
  admin: '',
}

// What one doctor may read of a request's findings (the same cut the
// server makes): every rule that needs an administrator, and what blocks
// the swap only when it is about them. Administrators read everything.
export function findingsFor(findings, viewerId, admin = false) {
  return (findings || []).map(f => (admin || f.tier !== 'blocked' || f.doctorId == null || f.doctorId === viewerId
    ? f
    : { code: 'other', tier: f.tier, doctorId: null, message: '' }))
}

// Everyone named on a request, by id, for the alerts' wording.
export function peopleOf(request) {
  const out = {}
  if (request?.requester_id) out[request.requester_id] = request.requester
  if (request?.target_id && request.winner) out[request.target_id] = request.winner
  for (const t of request?.targets || []) if (t.person) out[t.target_id] = t.person
  return out
}

// The alerts on a request, one per rule: [{ code, title, lines }].
// A doctor reads one short sentence a rule ("You would be over the monthly
// hours limit."). An administrator reads the server's own sentences, with
// the figures, because they decide.
export function ruleAlerts(findings, kind, { viewerId = null, people = {}, admin = false } = {}) {
  const byCode = new Map()
  const add = (code, line) => {
    const info = RULE_INFO[code] || OTHER_RULE
    const key = RULE_INFO[code] ? code : 'other'
    if (!byCode.has(key)) byCode.set(key, { code: key, title: info.title, lines: [] })
    if (line && !byCode.get(key).lines.includes(line)) byCode.get(key).lines.push(line)
  }
  for (const f of findings || []) {
    if (f.tier === 'blocked') continue
    const info = RULE_INFO[f.code] || OTHER_RULE
    const who = f.doctorId == null ? 'One of you' : f.doctorId === viewerId ? 'You' : people[f.doctorId] ? fullName(people[f.doctorId]) : 'Your colleague'
    add(f.code, admin && f.message ? f.message : info.why(who, f))
  }
  if (kind === 'cover') add('cover_only', RULE_INFO.cover_only.why())
  return [...byCode.values()]
}

export function findingTags(findings) {
  const labels = (findings || []).filter(f => f.tier !== 'blocked').map(f => FINDING_LABEL[f.code] || 'Needs admin')
  return [...new Set(labels)]
}

// The lines of the check list on the reply and approval screens:
// [{ ok, text }].
export function checkList({ request, review, viewerId, people = {}, admin = false }) {
  const findings = review?.findings || []
  const has = code => findings.some(f => f.code === code)
  const group = request.requester?.swap_group === 'junior' ? 'juniors' : 'seniors'
  const lines = [has('cross_group')
    ? { ok: false, text: 'A senior and a junior: both shifts keep senior cover' }
    : { ok: true, text: `Same group: both ${group}` }]
  const blocked = findings.some(f => f.tier === 'blocked')
  lines.push({ ok: !blocked, text: blocked ? 'There is a leave, post-call or same-day clash' : `No leave, post-call or same-day clash for either ${admin ? 'doctor' : 'of you'}` })
  for (const [id, months] of Object.entries(review?.hours || {})) {
    for (const h of months) {
      const who = id === viewerId ? 'Your' : `${fullName(people[id])}'s`
      const warn = findings.some(f => (f.code === 'hours_over' || f.code === 'hours_under') && f.doctorId === id)
      lines.push({
        ok: !warn,
        text: h.before === h.after ? `${who} hours in ${MONTHS[Number(h.month.slice(5, 7)) - 1]} stay at ${h.after}` : `${who} hours in ${MONTHS[Number(h.month.slice(5, 7)) - 1]} go from ${h.before} to ${h.after}`,
      })
    }
  }
  lines.push({ ok: !has('inside_48_hours'), text: has('inside_48_hours') ? 'Less than 48 hours before a shift' : 'More than 48 hours before both shifts' })
  return lines
}

// ── On the roster ────────────────────────────────────────────────────────
// The viewer's own open requests, by the shift each one is about:
// { [entryId]: requestId }. Decides "Request swap" or "View swap request".
export async function fetchMyOpenRequestsByEntry(profileId) {
  // Best effort: the roster must open whether or not this read works.
  try {
    const { data } = await supabase
      .from('swap_requests').select('id, requester_entry_id')
      .eq('requester_id', profileId).in('status', OPEN_STATUSES)
    return Object.fromEntries((data || []).filter(r => r.requester_entry_id).map(r => [r.requester_entry_id, r.id]))
  } catch { return {} }
}

// Shifts on one roster month that changed hands through a swap:
// { [entryId]: "Swapped with Jacobs on Thu 17 Dec" }. Best effort too.
export async function fetchSwappedEntries(rosterMonthId) {
  try {
    const { data, error } = await supabase.rpc('swapped_entries', { p_roster_month_id: rosterMonthId })
    if (error) return {}
    return Object.fromEntries((data || []).map(r => [r.entry_id, swappedHint(r)]))
  } catch { return {} }
}

export function swappedHint(row) {
  const who = row.other_surname || 'a colleague'
  return row.kind === 'cover' || !row.other_date
    ? `Covering for ${who}`
    : `Swapped with ${who} on ${shortDate(String(row.other_date).slice(0, 10))}`
}

// May this person ask to swap this shift from the roster? Their own,
// not a locum entry, on a published roster, and not yet started.
export function canRequestSwap({ entry, profile, rosterStatus, startMs, now = Date.now() }) {
  if (!entry || !profile || entry.profile_id !== profile.id) return false
  if (rosterStatus !== 'published' || entry.is_locum) return false
  if (entry.counts_toward_contract_hours === false) return false
  return Number.isFinite(startMs) && startMs > now
}

// How one chip is drawn in swap mode:
//   'mine'    the shift being swapped
//   'chosen'  a shift ticked to ask for
//   'can'     could be taken, no rule touched
//   'admin'   could be taken, an administrator would decide
//   'off'     everything else, the viewer's other shifts included
export function swapChipState({ entryId, myEntryId, tiers, chosen }) {
  if (entryId === myEntryId) return 'mine'
  if (chosen?.has(entryId)) return 'chosen'
  const tier = tiers?.get(entryId)
  return tier === 'clean' ? 'can' : tier === 'admin' ? 'admin' : 'off'
}
