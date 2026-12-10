import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { todayStr } from '../lib/dateRange'
import { fetchAllInternRotations, createInternRotation, updateInternRotation, deleteInternRotation, scheduledEndAfterRotationChange } from '../lib/internRotations'
import InternRotationsMatrix from './InternRotationsMatrix'
import EndOfRotationQueue from './EndOfRotationQueue'
import RotationStatusTable from './RotationStatusTable'
import PageTabs from './PageTabs'
import { buildDoctorFullNames } from '../lib/doctorNames'

const TABS = [
  { key: 'active', label: 'Active' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'completed', label: 'Completed' },
]

// Admin-only rotation-block management for Intern/Registrar doctors.
// Matrix is the only view (the old Table view's one remaining job, adding
// a new doctor, is covered by the Matrix's own "+ Add doctor" flow) — see
// InternRotationsMatrix.jsx for the row-per-doctor/column-per-month
// layout and its separate mobile card-strip layout. Always reads live (no
// caching), since rotation blocks are meant to be freely editable,
// including last-minute swaps, and every capacity-counting call site
// elsewhere in the app depends on seeing that edit immediately.
export default function InternRotationsPlanner({ onChanged }) {
  const { profile } = useAuth()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState('active')
  const [interns, setInterns] = useState([])
  const [rotations, setRotations] = useState([])
  // First paint only. `load()` runs again after every mutation, and gating
  // the page on a per-refetch flag unmounted InternRotationsMatrix each time
  // — which threw away its `editing` state, so picking a date, adding a
  // block or deleting one all closed the rotation editor out from under
  // whoever was using it. Refetches now swap the data underneath a matrix
  // that stays mounted; per-block progress is shown by the matrix's own
  // `savingBlockId` instead.
  const [initialLoading, setInitialLoading] = useState(true)
  const [error, setError] = useState('')
  const today = todayStr()
  const currentYear = Number(today.slice(0, 4))
  // Which year the Matrix is showing, and which doctor (if any) its side
  // panel is focused on. Lifted up here (rather than owned inside
  // InternRotationsMatrix) so other actions on this page — the
  // end-of-rotation queue's "View in Matrix", or reactivating a doctor
  // from the Completed tab — can drive both at once.
  const [year, setYear] = useState(currentYear)
  const [selectedDoctorId, setSelectedDoctorId] = useState(null)
  // Upcoming/Completed get their own independent year selector (see
  // RotationStatusTable) — Upcoming opens on the year of the earliest
  // scheduled_active_date among its doctors (set once, after the first
  // load — see the effect below), Completed just opens on the current
  // year like Active does.
  const [upcomingYear, setUpcomingYear] = useState(currentYear)
  const [completedYear, setCompletedYear] = useState(currentYear)
  // One-shot "jump to this doctor and start editing" trigger — consumed
  // immediately by InternRotationsMatrix, same shape as
  // AnnualLeavePlanner's deepLinkMonth/onDeepLinkConsumed pattern.
  const [focusDoctorId, setFocusDoctorId] = useState(null)

  useEffect(() => { load() }, [])

  async function load() {
    setError('')
    const [profilesRes, rotationsData] = await Promise.all([
      // Intern/Registrar -- the OT/72h band (and its LRCHC/DPM-BCH/Psych
      // subtypes) lives on Intern doctors (COSMO was retired as a
      // separate category in Aug 2026 and folded into Intern — an
      // Intern's EC/OT split now comes entirely from their
      // intern_rotations rows, not a distinct staff_category value);
      // Registrars share this same rotation timeline but are always
      // EC-only (see rotationTypeOptionsForCategory). scheduled_inactive_date
      // feeds the end-of-rotation queue below (EndOfRotationQueue) — a
      // doctor with one already set is excluded from it.
      // is_active/scheduled_active_date split doctors across the
      // Active/Upcoming/Completed tabs below.
      supabase.from('profiles')
        .select('id, name, surname, color_code, category, is_active, scheduled_inactive_date, scheduled_active_date')
        .in('category', ['Intern', 'Registrar']),
      fetchAllInternRotations().catch(err => { setError(err.message); return [] }),
    ])
    if (profilesRes.error) { setError(profilesRes.error.message); setInitialLoading(false); return }
    setInterns(profilesRes.data || [])
    setRotations(rotationsData)
    setInitialLoading(false)
  }

  // Every mutation refetches through here, not load() directly, so the
  // page above can refresh its own Rotations tab badge (LeavePlannerPage's
  // endOfRotationBadge) — that count is a separate fetch, and used to stay
  // at its on-mount value after the queue below had already been cleared.
  async function reload() {
    await load()
    onChanged?.()
  }

  // One-shot "open this doctor's card" deep link — the Staff account
  // page's "See rotations" row (AccountSettingsPage.jsx) lands here as
  // `?tab=planners&sub=interns&doctor=<id>`. Waits for `interns` to finish
  // its first load (can't know which tab a doctor belongs on before then),
  // then routes them to the matching tab and, for an active doctor, opens
  // their Matrix side panel the same way "View in Matrix" does — a plain
  // selection, not forced into edit mode. Silently does nothing for an id
  // that isn't found (deleted doctor, stale link, RLS). Stripped from the
  // URL once consumed so switching tabs and back doesn't reopen it.
  useEffect(() => {
    const doctorId = searchParams.get('doctor')
    if (!doctorId || initialLoading) return
    const doctor = interns.find(d => d.id === doctorId)
    if (doctor) {
      if (doctor.is_active) { setTab('active'); setSelectedDoctorId(doctor.id) }
      else if (doctor.scheduled_active_date) setTab('upcoming')
      else setTab('completed')
    }
    setSearchParams(prev => {
      const next = new URLSearchParams(prev)
      next.delete('doctor')
      return next
    }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once interns finishes its first load, consuming whichever doctor id was in the URL at that point
  }, [initialLoading, interns])

  // Active = the Matrix's own doctor pool, unchanged. Upcoming/Completed
  // split the rest by whether a future start is already scheduled (see
  // RotationStatusTable).
  const activeInterns = interns.filter(d => d.is_active)
  const upcomingInterns = interns.filter(d => !d.is_active && d.scheduled_active_date)
  const completedInterns = interns.filter(d => !d.is_active && !d.scheduled_active_date)

  // Upcoming's one-shot default year — the earliest scheduled_active_date
  // on record when the page first loads, so admins land on the year that
  // actually has someone in it rather than always the current one. Fires
  // once, right after the first load finishes; never recomputed after
  // that so it doesn't fight an admin who's since browsed elsewhere.
  useEffect(() => {
    if (initialLoading) return
    const earliest = upcomingInterns
      .map(d => d.scheduled_active_date)
      .filter(Boolean)
      .sort()[0]
    if (earliest) setUpcomingYear(Number(earliest.slice(0, 4)))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fires once when initialLoading flips false, not on every later upcomingInterns change
  }, [initialLoading])

  // Full "First Surname" labels for the Matrix's row labels/chips, its
  // add-doctor dropdown, and the queue/Upcoming/Completed lists — this page
  // has the room for a full name rather than the surname(+initial)
  // shorthand buildDoctorDisplayNames uses elsewhere (weekend planner,
  // roster grid), so there's no same-surname ambiguity to resolve here.
  const displayNames = buildDoctorFullNames(interns)

  // Errors propagate (not caught into this page's own banner) so the
  // Matrix's side panel can show them inline next to the block being
  // edited instead.
  async function updateRotationRaw(rotation, patch) {
    const next = {
      doctorId: rotation.doctor_id, rotationType: rotation.rotation_type, subtype: rotation.subtype,
      startDate: rotation.start_date, endDate: rotation.end_date, ...patch,
    }
    await updateInternRotation(rotation.id, next)
    await followRotationEnd(rotation.doctor_id, rows => rows.map(r => (r.id === rotation.id ? { ...r, end_date: next.endDate } : r)))
    await reload()
  }
  async function createRotationRaw(draft) {
    await createInternRotation(draft)
    await followRotationEnd(draft.doctorId, rows => [...rows, { end_date: draft.endDate }])
    await reload()
  }
  async function deleteRotationRaw(rotation) {
    await deleteInternRotation(rotation.id, rotation.doctor_id)
    await followRotationEnd(rotation.doctor_id, rows => rows.filter(r => r.id !== rotation.id))
    await reload()
  }
  // Keeps a scheduled deactivation on the end of the doctor's rotations
  // when an edit moves that end (see scheduledEndAfterRotationChange).
  async function followRotationEnd(doctorId, change) {
    const doctor = interns.find(d => d.id === doctorId)
    const before = rotations.filter(r => r.doctor_id === doctorId)
    const nextDate = scheduledEndAfterRotationChange(doctor?.scheduled_inactive_date, before, change(before))
    if (nextDate === undefined) return
    const { error: updateError } = await supabase.from('profiles')
      .update({ scheduled_inactive_date: nextDate })
      .eq('id', doctorId)
    if (updateError) throw new Error(updateError.message)
  }

  // End-of-rotation queue actions (EndOfRotationQueue below).
  async function scheduleDeactivation(doctorId, date) {
    const { error: updateError } = await supabase.from('profiles')
      .update({ scheduled_inactive_date: date })
      .eq('id', doctorId)
    if (updateError) throw new Error(updateError.message)
    await reload()
  }

  // Upcoming tab actions (RotationStatusTable below).
  async function updateScheduledActiveDate(doctorId, date) {
    const { error: updateError } = await supabase.from('profiles')
      .update({ scheduled_active_date: date })
      .eq('id', doctorId)
    if (updateError) throw new Error(updateError.message)
    await reload()
  }
  async function activateNow(doctorId) {
    const { error: updateError } = await supabase.from('profiles')
      .update({ is_active: true, scheduled_active_date: null })
      .eq('id', doctorId)
    if (updateError) throw new Error(updateError.message)
    await reload()
  }

  // Completed tab's Reactivate (RotationStatusTable below) — a
  // today-or-earlier date reactivates immediately and drops the admin
  // straight into the Matrix's doctor-edit panel to add the doctor's next
  // block (same focusDoctorId mechanism the end-of-rotation queue's "View
  // in Matrix" uses); a future date just schedules it, same as editing
  // the date on the Upcoming tab would.
  async function reactivate(doctorId, date) {
    if (date <= today) {
      await activateNow(doctorId)
      setTab('active')
      setFocusDoctorId(doctorId)
    } else {
      await updateScheduledActiveDate(doctorId, date)
    }
  }

  // "Edit rotation" on an Upcoming or Completed doctor opens the Active
  // tab's own rotation editor on them: they join the matrix as a row for
  // as long as the admin stays on that tab, selected and already in edit
  // mode. Same mechanism either way — a Completed doctor with no
  // rotations on file, or one whose history just needs a correction,
  // shouldn't have to be reactivated first to add or fix a block.
  const [editingGuestId, setEditingGuestId] = useState(null)
  function editGuestRotation(doctorId) {
    setEditingGuestId(doctorId)
    setTab('active')
    setFocusDoctorId(doctorId)
  }
  useEffect(() => {
    if (tab !== 'active') setEditingGuestId(null)
  }, [tab])
  const guestDoctor = editingGuestId ? interns.find(d => d.id === editingGuestId && !d.is_active) : null
  const matrixDoctors = guestDoctor ? [...activeInterns, guestDoctor] : activeInterns

  const tabsWithBadges = TABS.map(t => {
    if (t.key === 'upcoming') return { ...t, badge: upcomingInterns.length }
    if (t.key === 'completed') return { ...t, badge: completedInterns.length }
    return t
  })

  return (
    <div>
      <h2 className="font-display text-lg font-semibold text-ink">Intern &amp; Registrar Rotations</h2>

      {error && <p className="mt-3 text-sm text-flagRed">{error}</p>}
      {initialLoading && <p className="mt-6 text-sm text-ink-muted">Loading…</p>}

      {!initialLoading && (
        <div className="mt-3">
          <PageTabs tabs={tabsWithBadges} active={tab} onChange={setTab} ariaLabel="Rotations" size="sub" />
        </div>
      )}

      {!initialLoading && tab === 'active' && (
        <>
          <div className="mt-3">
            <EndOfRotationQueue
              doctors={activeInterns}
              rotations={rotations}
              displayNames={displayNames}
              onScheduleDeactivation={scheduleDeactivation}
              onViewInMatrix={setSelectedDoctorId}
            />
          </div>

          <div className="mt-4">
            <InternRotationsMatrix
              doctors={matrixDoctors}
              rotations={rotations}
              displayNames={displayNames}
              currentUserId={profile?.id}
              year={year}
              onYearChange={setYear}
              selectedDoctorId={selectedDoctorId}
              onSelectDoctor={setSelectedDoctorId}
              onUpdateRotation={updateRotationRaw}
              onCreateRotation={createRotationRaw}
              onDeleteRotation={deleteRotationRaw}
              focusDoctorId={focusDoctorId}
              onFocusDoctorConsumed={() => setFocusDoctorId(null)}
            />
          </div>
        </>
      )}

      {!initialLoading && tab === 'upcoming' && (
        <RotationStatusTable
          variant="upcoming"
          doctors={upcomingInterns}
          rotations={rotations}
          displayNames={displayNames}
          year={upcomingYear}
          onYearChange={setUpcomingYear}
          onUpdateDate={updateScheduledActiveDate}
          onActivateNow={activateNow}
          onEditRotation={editGuestRotation}
        />
      )}

      {!initialLoading && tab === 'completed' && (
        <RotationStatusTable
          variant="completed"
          doctors={completedInterns}
          rotations={rotations}
          displayNames={displayNames}
          year={completedYear}
          onYearChange={setCompletedYear}
          onReactivate={reactivate}
          onEditRotation={editGuestRotation}
        />
      )}
    </div>
  )
}
