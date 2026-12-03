import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { buildLeaveByDate } from '../lib/leaveYearGrid'
import { fetchInternRotationsForDoctorIds, groupRotationsByDoctorId } from '../lib/internRotations'
import { buildDoctorDisplayNames } from '../lib/doctorNames'
import SpecialPlannerOverview from './SpecialPlannerOverview'
import SpecialMonthWorkspace from './SpecialMonthWorkspace'

// Special Leave planner: every non-annual leave type (single day, special
// leave, course/CPD, sick) at any status. Annual is excluded at every
// status — it belongs to the Annual Leave tab and its own enforced 3-doctor
// cap, and carrying pending annual here as well put a single request on two
// planners under two different capacity rules. Weekend exceptions are the
// other deliberate exclusion at every status: they belong to the Weekend
// Planner, not here (see the fetch below). No concurrency cap is enforced in code
// here (that rule only covers annual leave) — the EC Leave Planner sheet
// does cap special leave at 3 doctors (any category) concurrently, but
// that's currently a documented guideline only, not a submission-time
// check.
const RULE_INTRO = "Single days off, courses/CPD, and special leave don't count against the 22-day annual leave allowance. Shows every leave type but annual, at every status."

const RULE_BULLETS = [
  'Covers single days off, courses/CPD, and special leave requests — these do not count against the 22-day annual leave allowance.',
  'The requested day/shift is made up elsewhere, unless it\'s flagged as a "special leave day."',
  'Shows every non-annual leave type at any status. Annual leave — approved or pending — lives on the Annual Leave tab only.',
  'Weekend off requests are not shown here — they swap which weekend you work rather than reducing your hours. Request and track them on the Weekend planner; approval still runs through Planners → Requests.',
  'Italicised entries are pending admin approval.',
  'Guideline: no more than 3 doctors (any category) applying for special leave at the same time — not yet checked automatically at submission, unlike the Annual Leave cap (see the Annual Leave tab).',
]

// Two views share one year-wide fetch, exactly as AnnualLeavePlanner does:
// SpecialPlannerOverview (the 12-month landing) and SpecialMonthWorkspace
// (one month's calendar). year/mode/month live in the URL (`syear`/`sview`/
// `smonth`) rather than plain state — same reasoning as the Annual
// planner's ayear/aview/amonth: a backgrounded mobile browser or PWA can be
// killed and reloaded by the OS at any time, which remounts this component
// from scratch, and the URL is what survives that.
export default function SpecialLeavePlanner() {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const year = Number(searchParams.get('syear')) || new Date().getFullYear()
  const mode = searchParams.get('sview') === 'workspace' ? 'workspace' : 'overview'
  const workspaceMonth = Number(searchParams.get('smonth')) || new Date().getMonth() + 1

  function setYear(newYear) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('syear', String(newYear))
      return next
    }, { replace: true })
  }

  function openWorkspace(month) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('smonth', String(month))
      next.set('sview', 'workspace')
      return next
    }, { replace: true })
  }

  // `alsoUpdate`: lets the workspace move its selected day in this same URL
  // write (stepping a day past the month's edge) rather than a second one.
  function changeWorkspaceMonth(y, m, alsoUpdate) {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.set('syear', String(y))
      next.set('smonth', String(m))
      alsoUpdate?.(next)
      return next
    }, { replace: true })
  }

  function backToOverview() {
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('sview')
      return next
    }, { replace: true })
  }

  const [leaveByDate, setLeaveByDate] = useState(new Map())
  const [displayNames, setDisplayNames] = useState(new Map())
  const [publicHolidaysByDate, setPublicHolidaysByDate] = useState(new Map())
  const [rotationsByDoctorId, setRotationsByDoctorId] = useState(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => { load() }, [year]) // eslint-disable-line react-hooks/exhaustive-deps -- load is redefined every render; including it would refetch in a loop

  async function load() {
    setLoading(true)
    setError('')
    const yearStart = `${year}-01-01`
    const yearEnd = `${year}-12-31`

    const [leaveRes, phRes] = await Promise.all([
      supabase
        .from('leave_requests')
        .select('id, profile_id, date_from, date_to, leave_type, status, annual_leave_days, profiles!leave_requests_profile_id_fkey(name, surname, category, contract_type)')
        // Every leave type but annual, at any status. Annual belongs to the
        // Annual planner and its own enforced cap; carrying it here too put
        // one request on two planners under two different capacity rules.
        .neq('leave_type', 'annual')
        // ...but never weekend exceptions, at any status. A weekend
        // exception swaps WHICH weekend a doctor works rather than reducing
        // required hours, so it is not special leave (SPECIAL_LEAVE_TYPES
        // excludes it, and it carries no special-leave capacity weight).
        // It is approved through Planners -> Requests like any other
        // request, and read on the Weekend Planner's Selected month panel,
        // which lists approved and pending exceptions for the month —
        // including a month-straddling weekend, under both its months. This
        // chains as AND with the .or() above, so a PENDING weekend
        // exception is excluded here too, rather than slipping back in via
        // the "any pending request" arm.
        .neq('leave_type', 'weekend_exception')
        // Live requests only. specialPlanner.js counts anything that is not
        // pending as approved, so rejected and cancelled rows must never
        // reach it — they would inflate the headcount and the pressure days.
        .in('status', ['pending', 'approved'])
        .lte('date_from', yearEnd)
        .gte('date_to', yearStart),
      supabase.from('public_holidays').select('date, name').gte('date', yearStart).lte('date', yearEnd),
    ])
    if (leaveRes.error) { setError(leaveRes.error.message); setLoading(false); return }
    if (phRes.error) { setError(phRes.error.message); setLoading(false); return }

    const byDate = buildLeaveByDate(leaveRes.data || [], { yearFrom: year, yearTo: year })
    const reshaped = new Map()
    for (const [date, entries] of byDate) {
      // Annual leave belongs to the Annual planner and only to it. This tab
      // used to carry pending annual alongside sick and special so a viewer
      // could see everything pending at once, but that made the same request
      // appear on two planners with two different capacity rules attached to
      // it — 3 doctors enforced on one, a 3-doctor guideline on the other.
      const entriesHere = entries.filter(e => e.leave_type !== 'annual')
      if (entriesHere.length === 0) continue
      reshaped.set(date, entriesHere.map(e => ({
        id: e.id, profileId: e.profile_id, surname: e.profiles?.surname ?? '?', category: e.profiles?.category, contractType: e.profiles?.contract_type, status: e.status,
        dateFrom: e.date_from, dateTo: e.date_to, leaveType: e.leave_type, annualLeaveDays: e.annual_leave_days,
      })))
    }
    setLeaveByDate(reshaped)
    // Surname alone, unless it collides with another doctor with a
    // non-annual/pending leave entry sometime this year (any category) —
    // see buildDoctorDisplayNames. Built from this same fetch, deduped by
    // profile, rather than a separate roster fetch.
    const doctorsById = new Map()
    for (const e of leaveRes.data || []) {
      if (!doctorsById.has(e.profile_id)) doctorsById.set(e.profile_id, { id: e.profile_id, name: e.profiles?.name, surname: e.profiles?.surname })
    }
    setDisplayNames(buildDoctorDisplayNames([...doctorsById.values()]))
    setPublicHolidaysByDate(new Map((phRes.data || []).map(ph => [ph.date, ph.name])))

    try {
      const rotations = await fetchInternRotationsForDoctorIds((leaveRes.data || []).map(e => e.profile_id))
      setRotationsByDoctorId(groupRotationsByDoctorId(rotations))
    } catch {
      setRotationsByDoctorId(new Map()) // degrade to static category bucketing, same as leave_requests fetch failures elsewhere
    }

    setLoading(false)
  }

  return (
    <div>
      {loading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}
      {error && <p className="mt-6 text-sm text-flagRed">{error}</p>}
      {!loading && !error && (
        mode === 'overview' ? (
          <SpecialPlannerOverview
            year={year}
            onYearChange={setYear}
            onRequestSubmitted={load}
            leaveByDate={leaveByDate}
            displayNames={displayNames}
            publicHolidaysByDate={publicHolidaysByDate}
            rotationsByDoctorId={rotationsByDoctorId}
            myCategory={profile?.category}
            myContractType={profile?.contract_type}
            onOpenWorkspace={openWorkspace}
            // The rules reach the viewer through the Legend sheet, not a
            // permanently-open card — one entry point to both the colour key
            // and the rules, matching the Annual planner (see LegendSheet.jsx,
            // which exists to retire exactly that "legend button + separate
            // info icon" split).
            ruleIntro={RULE_INTRO}
            ruleBullets={RULE_BULLETS}
          />
        ) : (
          <SpecialMonthWorkspace
            year={year}
            month={workspaceMonth}
            onMonthChange={changeWorkspaceMonth}
            leaveByDate={leaveByDate}
            displayNames={displayNames}
            publicHolidaysByDate={publicHolidaysByDate}
            rotationsByDoctorId={rotationsByDoctorId}
            onBack={backToOverview}
            onDataChanged={load}
            ruleIntro={RULE_INTRO}
            ruleBullets={RULE_BULLETS}
          />
        )
      )}
    </div>
  )
}
