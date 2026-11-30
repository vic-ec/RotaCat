import { useEffect, useState } from 'react'
import { supabase } from './supabase'

// The consultant on call: who holds the call right now, and handing it on.
//
// The rules live in the database (supabase/migrations/…_on_call_handovers):
// the roster's consultant takes the call at 07:30 South African time, but
// only when the rostered name changes; a consultant holding the call can
// hand it to another, and any consultant can take it. This module only
// asks who holds it (on_call_now) and records a handover (hand_over_call).
//
// One shared answer for the whole app: the switch in the header, the one on
// the page and the Dashboard's shift cards all read the same state, so a
// handover made in one shows in the others at once.

const REFRESH_MS = 60 * 1000
const CHANGEOVER_MINUTES = 7 * 60 + 30
const SAST_OFFSET_MINUTES = 2 * 60 // UTC+2 all year; South Africa has no daylight saving

// The "call day" a moment belongs to: it runs 07:30 to 07:30 South African
// time, so 06:00 on the 2nd is still the 1st's call. "YYYY-MM-DD".
export function onCallDate(now = new Date()) {
  const shifted = new Date(now.getTime() + (SAST_OFFSET_MINUTES - CHANGEOVER_MINUTES) * 60 * 1000)
  return shifted.toISOString().slice(0, 10)
}

export function holderName(holder) {
  return [holder?.name, holder?.surname].filter(Boolean).join(' ')
}

export const isConsultant = profile => profile?.category === 'Consultant'

let state = { loaded: false, holder: null }
const listeners = new Set()
function publish(next) {
  state = next
  listeners.forEach(listener => listener(state))
}

// Ask the database who holds the call. Quiet on failure: the last known
// answer stays (hospital wifi), and a mock without rpc() is simply "nobody".
export async function refreshOnCall() {
  try {
    const { data, error } = await supabase.rpc('on_call_now')
    if (error) return state
    const row = Array.isArray(data) ? data[0] : data
    publish({
      loaded: true,
      holder: row?.profile_id ? { id: row.profile_id, name: row.name, surname: row.surname, since: row.since, source: row.source } : null,
    })
  } catch {
    // leave the last known state
  }
  return state
}

// For tests: forget the shared answer between cases.
export function resetOnCall() {
  state = { loaded: false, holder: null }
}

// { loaded, holder: { id, name, surname, since, source } | null }, kept
// fresh each minute while the page is in view.
export function useOnCall({ enabled = true } = {}) {
  const [current, setCurrent] = useState(state)
  useEffect(() => {
    if (!enabled) return undefined
    listeners.add(setCurrent)
    refreshOnCall()
    // Its own minute timer and back-in-view refresh, not useLiveRefresh:
    // this state is shared, and the pages' own refresh cadences stay theirs.
    const whenVisible = () => { if (document.visibilityState === 'visible') refreshOnCall() }
    const timer = setInterval(whenVisible, REFRESH_MS)
    document.addEventListener('visibilitychange', whenVisible)
    return () => {
      listeners.delete(setCurrent)
      clearInterval(timer)
      document.removeEventListener('visibilitychange', whenVisible)
    }
  }, [enabled])
  return current
}

// Consultants the call can be handed to: every approved consultant except
// `excludeId`, without those on approved leave today.
export async function fetchHandoverCandidates(excludeId) {
  const { data, error } = await supabase.rpc('on_call_candidates')
  if (error) throw new Error(error.message)
  return (data || [])
    .filter(c => c.profile_id !== excludeId && !c.on_leave)
    .map(c => ({ id: c.profile_id, name: holderName(c) }))
}

// Hand the call to `toId` (or take it: toId is the caller's own id). The
// database checks who may; its message comes back as the error.
export async function handOverCall(toId) {
  const { error } = await supabase.rpc('hand_over_call', { p_to: toId })
  if (error) throw new Error(error.message)
  await refreshOnCall()
}
