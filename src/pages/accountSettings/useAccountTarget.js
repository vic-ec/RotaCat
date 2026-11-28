import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { MISSING_ACCOUNT_MESSAGE, describeTargetLoadError } from './accountSettingsHelpers'
import { todayStr, addDays } from '../../lib/dateRange'

// The account being viewed when it isn't your own (an admin on /account/:id):
// its profile, email and load error, the reload after a save, and whether
// that person is on leave today. Moved out of AccountSettingsPage as it was.
export function useAccountTarget({ isOwnAccount, targetId, refreshProfile }) {
  const [targetProfile, setTargetProfile] = useState(null)
  const [targetLoadError, setTargetLoadError] = useState('')
  const [targetEmail, setTargetEmail] = useState('')
  const [onLeaveUntil, setOnLeaveUntil] = useState(null)

  // ── Load the account being viewed (self or, for admins, someone else) ──
  async function reloadTarget() {
    if (isOwnAccount) {
      await refreshProfile()
      return
    }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', targetId).maybeSingle()
    if (error) setTargetLoadError(describeTargetLoadError(error))
    else if (!data) setTargetLoadError(MISSING_ACCOUNT_MESSAGE)
    else setTargetProfile(data)
  }

  useEffect(() => {
    if (isOwnAccount) return
    setTargetLoadError('')
    setTargetProfile(null)
    supabase.from('profiles').select('*').eq('id', targetId).maybeSingle().then(({ data, error }) => {
      if (error) setTargetLoadError(describeTargetLoadError(error))
      else if (!data) setTargetLoadError(MISSING_ACCOUNT_MESSAGE)
      else setTargetProfile(data)
    })
    supabase.rpc('get_staff_emails').then(({ data }) => {
      const row = (data || []).find(r => r.id === targetId)
      setTargetEmail(row?.email || '')
    })
  }, [targetId, isOwnAccount])

  // On leave today, and until when: approved leave of any type but a
  // weekend off (that changes which weekend someone works, it isn't time
  // away). Back-to-back requests read as one stretch, so "until" is the
  // last day before they're back. leave_requests RLS decides what the
  // viewer may see (approved leave, consultants' to consultants only).
  useEffect(() => {
    if (!targetId) return
    let live = true
    const today = todayStr()
    supabase
      .from('leave_requests')
      .select('date_from, date_to, leave_type')
      .eq('profile_id', targetId)
      .eq('status', 'approved')
      .neq('leave_type', 'weekend_exception')
      .gte('date_to', today)
      .order('date_from', { ascending: true })
      .then(({ data }) => { if (live) setOnLeaveUntil(leaveStretchEnd(data || [], today)) })
    return () => { live = false }
  }, [targetId])
  const isOnLeave = Boolean(onLeaveUntil)

  return { targetProfile, targetLoadError, targetEmail, setTargetEmail, reloadTarget, isOnLeave, onLeaveUntil }
}

// The last day of the leave stretch covering `today`, or null if today
// isn't covered. `requests` are approved, ending today or later, sorted by
// start; one starting the day after (or before) the current end joins it.
export function leaveStretchEnd(requests, today) {
  let end = null
  for (const r of requests) {
    const from = r.date_from.slice(0, 10)
    const to = r.date_to.slice(0, 10)
    if (end === null) {
      if (from <= today && to >= today) end = to
      continue
    }
    if (from <= addDays(end, 1)) { if (to > end) end = to } else break
  }
  return end
}
