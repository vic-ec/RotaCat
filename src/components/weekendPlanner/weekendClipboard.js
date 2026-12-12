// What Copy puts on the Weekend Planner's clipboard, and the reads that
// let Copy and Paste reach months the month view has not loaded.
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { addDays, MONTH_ABBR } from '../../lib/dateRange'
import { saturdaysInMonth, groupEntriesByWeekend, formatWeekendRange } from '../../lib/weekendPlanner'
import { MONTH_LABELS } from './viewHelpers'

export const MAX_COPY_MONTHS = 12

// `count` consecutive months from (year, month), across a year end.
export function monthsFrom(year, month, count) {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(year, month - 1 + i, 1)
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  })
}

// Months as one comparable number, and back.
export const monthIndex = ({ year, month }) => year * 12 + (month - 1)
export const monthFromIndex = i => ({ year: Math.floor(i / 12), month: (i % 12) + 1 })

// "December 2026", "Oct-Dec 2026", "Dec 2026-Feb 2027".
export function monthRangeLabel(months) {
  const first = months[0]
  const last = months[months.length - 1]
  if (months.length === 1) return `${MONTH_LABELS[first.month - 1]} ${first.year}`
  const firstLabel = first.year === last.year ? MONTH_ABBR[first.month - 1] : `${MONTH_ABBR[first.month - 1]} ${first.year}`
  return `${firstLabel}-${MONTH_ABBR[last.month - 1]} ${last.year}`
}

// A weekend that is already over is never a paste target: the plan of a
// weekend that has happened is a record, not a plan.
export const isPastWeekend = (saturday, today) => addDays(saturday, 1) < today

// One weekend as the clipboard holds it: its own date, and its entries in
// the { groupKey, profileId, category } shape planWeekendPaste takes.
function clipboardWeekend(saturday, bySaturday) {
  const entries = Object.entries(bySaturday || {}).flatMap(([groupKey, groupEntries]) =>
    groupEntries.map(e => ({ groupKey, profileId: e.profile_id, category: e.category })))
  return { saturday, entries }
}

export function weekendClipboard(saturday, bySaturday) {
  return {
    granularity: 'weekend', sourceLabel: formatWeekendRange(saturday), sourceSaturday: saturday,
    months: [[clipboardWeekend(saturday, bySaturday)]],
  }
}

// One block per month, never one flat list: see planWeekendPasteAcrossMonths.
export function monthsClipboard(months, entriesBySaturday) {
  return {
    granularity: 'months', sourceLabel: monthRangeLabel(months), sourceMonths: months,
    months: months.map(({ year, month }) => saturdaysInMonth(year, month).map(s => clipboardWeekend(s, entriesBySaturday.get(s)))),
  }
}

export const clipboardWeekendCount = clipboard => clipboard.months.reduce((sum, m) => sum + m.length, 0)
export const clipboardDoctorCount = clipboard => clipboard.months.reduce((sum, m) => sum + m.reduce((s, w) => s + w.entries.length, 0), 0)

// Entries by weekend for any Saturdays: the month view's own (current, and
// already patched by this visit's edits) where it has them, fetched for
// the rest.
export async function loadEntriesBySaturday(saturdays, { fetchedSet, byWeekend }) {
  const map = new Map()
  const missing = saturdays.filter(s => !fetchedSet.has(s)).sort()
  for (const s of saturdays) if (fetchedSet.has(s) && byWeekend.has(s)) map.set(s, byWeekend.get(s))
  if (missing.length === 0) return map
  const { data, error } = await supabase.from('weekend_planner_entries').select('id, weekend_saturday, profile_id, category')
    .gte('weekend_saturday', missing[0]).lte('weekend_saturday', missing[missing.length - 1])
  if (error) throw error
  const fetched = groupEntriesByWeekend(data || [])
  for (const s of missing) if (fetched.has(s)) map.set(s, fetched.get(s))
  return map
}

// The same, kept current for a window that is open: re-read when the
// Saturdays asked for change, or the month view's own entries do.
export function useEntriesBySaturday(saturdays, { fetchedSet, byWeekend }) {
  const key = saturdays.join(',')
  const [state, setState] = useState({ key: null, map: new Map(), error: '' })
  useEffect(() => {
    let live = true
    loadEntriesBySaturday(saturdays, { fetchedSet, byWeekend })
      .then(map => { if (live) setState({ key, map, error: '' }) })
      .catch(err => { if (live) setState({ key, map: new Map(), error: err.message || 'Could not load those weekends.' }) })
    return () => { live = false }
  }, [key, fetchedSet, byWeekend]) // eslint-disable-line react-hooks/exhaustive-deps -- `key` stands for `saturdays`
  return { entriesBySaturday: state.map, loading: state.key !== key, error: state.error }
}

// Approved leave touching any of these Saturdays' weekends, every type.
export function useApprovedLeaveFor(saturdays) {
  const sorted = useMemo(() => [...saturdays].sort(), [saturdays.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps
  const key = sorted.length ? `${sorted[0]}|${sorted[sorted.length - 1]}` : ''
  const [state, setState] = useState({ key: '', rows: [] })
  useEffect(() => {
    if (!key) return
    let live = true
    supabase.from('leave_requests').select('id, profile_id, leave_type, date_from, date_to, status')
      .eq('status', 'approved').lte('date_from', addDays(sorted[sorted.length - 1], 1)).gte('date_to', sorted[0])
      // Never blocks a paste: without it, nobody reads as on leave.
      .then(({ data, error }) => { if (live) setState({ key, rows: error ? [] : (data || []) }) })
    return () => { live = false }
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps -- `key` stands for `sorted`
  return { leaveRows: key && state.key === key ? state.rows : [], loading: Boolean(key) && state.key !== key }
}
