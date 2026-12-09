import { useEffect, useState } from 'react'
import { TriangleAlert } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import SelectMenu from './SelectMenu'
import LeaveCoverStep from './LeaveCoverStep'
import { applyLeaveCover, fetchCoverCandidates, fetchRosterOverlapEntries, DEFAULT_COVER_CHOICE } from '../lib/leaveCover'
import LeaveCapacityBanner from './LeaveCapacityBanner'
import { addDays, datesInRange, formatShortDateRange, rangesOverlap, todayStr } from '../lib/dateRange'
import { LEAVE_CAPACITY_COLUMNS } from '../lib/leaveYearGrid'
import {
  LEAVE_TYPE_OPTIONS, SPECIAL_LEAVE_TYPES, submitLeaveRequest, fetchAnnualCapacityPreview, fetchSpecialLeavePressure,
  fetchWeekendExceptionPreview, fetchLeaveCaptureCandidates, fetchRosterOverlapShifts, rosterShiftLink,
  fetchActiveLeaveForProfile, LEAVE_TYPE_LABELS, leaveYearStart, ROSTERED_SHIFT_ALLOWED_LEAVE_TYPES,
} from '../lib/leaveRequests'
import {
  INTERN_ROTATION_CATEGORY, fetchInternRotationsForDoctorIds, rotationBoundaryNote, resolveLeaveCapacityColumn,
} from '../lib/internRotations'
import DateFieldButton from './DateFieldButton'

// How many flagged roster days get their own link before the rest are
// summed up — a fortnight of sick leave should not print fourteen links.
const MAX_ROSTER_LINKS = 6
// How far back "already on record" looks once a doctor is chosen: far
// enough to catch sick leave another admin captured earlier this week.
const RECENT_LEAVE_DAYS = 14
const MAX_LEAVE_ON_RECORD = 5

function describeLeave(lr) {
  return `${LEAVE_TYPE_LABELS[lr.leave_type] || 'Leave'}, ${formatShortDateRange(lr.date_from, lr.date_to)} (${lr.status})`
}

// "Go to roster" links for the days a doctor is still rostered on. Each
// opens the roster in a new tab — the form behind it is usually half
// filled — on that day, with the doctor's shift lit up.
function RosterLinks({ shifts, profileId }) {
  const links = shifts
    .map(s => ({ date: s.date, href: rosterShiftLink({ rosterMonthId: s.rosterMonthId, date: s.date, profileId, cover: true }) }))
    .filter(l => l.href)
  if (links.length === 0) return null
  const shown = links.slice(0, MAX_ROSTER_LINKS)
  // The first link carries the "Go to roster" words too, so the whole
  // phrase is the thing to click — not just a small date after it.
  return (
    <span data-testid="roster-links">
      {shown.map((l, i) => (
        <span key={l.date}>
          {i > 0 && ' · '}
          <a href={l.href} target="_blank" rel="noopener noreferrer" className="font-semibold underline hover:no-underline">
            {i === 0 && 'Arrange cover: '}{formatShortDateRange(l.date, l.date)}
          </a>
        </span>
      ))}
      {links.length > shown.length && ` · +${links.length - shown.length} more`}
    </span>
  )
}

const WEEKEND_EXCEPTION_HINT = 'Pick the Saturday — the Sunday is added automatically. Must be a single weekend.'
// The Leave Rules page's single-day rules, short (see LeaveRulesPage).
const SINGLE_DAY_HINT = 'One day off, any day of the week; the hours are made up on another day. It can’t be added on to annual leave, but can go with a weekend off. For a Friday post-call day, add (PC) to the motivation.'

// initialDateFrom/initialDateTo: optional prefill for a specific date (or
// range) — used by the Annual planner's month workspace when someone opens
// this form from a day they clicked, rather than starting from a blank
// date field. initialLeaveType does the same for the type: the Special
// planner opens this form from a special-leave day, where landing on
// "Annual leave" would be the one type that tab isn't about.
//
// Who the leave is for: a doctor always files under their own profile. An
// admin also gets a "Leave for" picker and can choose any doctor — that is
// a CAPTURE, not a request: approved on the spot, recorded as filed by the
// admin, and exempt from the checks that only make sense for a doctor asking
// in advance (see submitLeaveRequest's capturedBy). Every preview below reads
// `subject` (the doctor the leave is for), never the signed-in profile.
// `leaveTypes`: the types this form offers, for a planner that is about some
// types only (see ANNUAL_PLANNER_LEAVE_TYPES); left out, it offers them all.
// `editRequest`: the signed-in user's own PENDING request, opened to be
// changed. The form starts on its values, is always for the user themself
// (no "Leave for" picker), and saves over the request instead of filing a
// new one (see submitLeaveRequest's editRequestId).
// `captureOnly`: opened from an admin-only "Capture leave" action, so the
// picker starts empty instead of on the admin themself.
export default function LeaveRequestForm({ onSubmitted, onCancel = null, initialDateFrom = '', initialDateTo = '', initialLeaveType = 'annual', captureOnly = false, initialSubjectId = null, leaveTypes = null, editRequest = null }) {
  const { profile: ownProfile, isAdmin: viewerIsAdmin, canSubmitLeave } = useAuth()
  const isEdit = Boolean(editRequest)
  const editId = editRequest?.id ?? null
  // Editing is always the user's own request: the admin-only parts of this
  // form (the picker, capture) stay out of it.
  const isAdmin = viewerIsAdmin && !isEdit
  // An admin who isn't a doctor themself has nobody to default to either.
  const canFileForSelf = !captureOnly && (!isAdmin || canSubmitLeave !== false)
  const [subjectId, setSubjectId] = useState(isEdit ? (ownProfile?.id ?? null) : initialSubjectId ?? (canFileForSelf ? (ownProfile?.id ?? null) : null))
  const [candidates, setCandidates] = useState([])
  const [rosterOverlaps, setRosterOverlaps] = useState([]) // [{ date, rosterMonthId }]
  const [subjectLeave, setSubjectLeave] = useState(null)   // null until read
  const [subjectLeaveVersion, setSubjectLeaveVersion] = useState(0)
  const [oldDateConfirmed, setOldDateConfirmed] = useState(false)
  // Capture only: the second panel, shown when the dates touch a rostered
  // shift — what happens to each one (see LeaveCoverStep, lib/leaveCover).
  const [coverStep, setCoverStep] = useState(null) // { shifts } while open
  const [coverChoices, setCoverChoices] = useState({})
  const [coverReplacements, setCoverReplacements] = useState({})
  const [coverCandidates, setCoverCandidates] = useState(null)
  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    fetchLeaveCaptureCandidates().then(rows => { if (!cancelled) setCandidates(rows) })
    return () => { cancelled = true }
  }, [isAdmin])
  const isCapture = Boolean(isAdmin && subjectId && subjectId !== ownProfile?.id)
  const profile = !isAdmin
    ? ownProfile
    : isCapture
      ? (candidates.find(c => c.id === subjectId) ?? null)
      : (subjectId ? ownProfile : null)
  const subjectName = isCapture && profile ? `${profile.name || ''} ${profile.surname || ''}`.trim() : null
  const subjectOptions = [
    ...(canFileForSelf && ownProfile?.id ? [{ value: ownProfile.id, label: 'Myself' }] : []),
    ...candidates.filter(c => c.id !== ownProfile?.id).map(c => ({
      value: c.id,
      label: `${c.surname || ''}, ${c.name || ''}${c.is_active === false ? ' (inactive)' : ''}`,
    })),
  ]
  const typeOptions = leaveTypes ? LEAVE_TYPE_OPTIONS.filter(o => leaveTypes.includes(o.value)) : LEAVE_TYPE_OPTIONS
  const [leaveType, setLeaveType] = useState(
    isEdit ? editRequest.leave_type
      : typeOptions.some(o => o.value === initialLeaveType) ? initialLeaveType : (typeOptions[0]?.value ?? initialLeaveType)
  )
  const [dateFrom, setDateFrom] = useState(isEdit ? (editRequest.date_from || '').slice(0, 10) : initialDateFrom)
  const [dateTo, setDateTo] = useState(isEdit ? (editRequest.date_to || '').slice(0, 10) : initialDateTo)
  const [annualLeaveDays, setAnnualLeaveDays] = useState(isEdit && editRequest.annual_leave_days != null ? String(editRequest.annual_leave_days) : '')
  const [notes, setNotes] = useState(isEdit ? (editRequest.notes || '') : '')
  const [submitting, setSubmitting] = useState(false)
  const [msg, setMsg] = useState(null) // { type: 'error' | 'success', text }
  const [annualPreview, setAnnualPreview] = useState(null)
  const [annualPreviewLoading, setAnnualPreviewLoading] = useState(false)
  const [specialPressure, setSpecialPressure] = useState(null)
  const [weekendPreview, setWeekendPreview] = useState(null)
  const [myRotations, setMyRotations] = useState([])
  const [myRotationsLoaded, setMyRotationsLoaded] = useState(false)
  const [columnOverride, setColumnOverride] = useState(null)

  const isWeekendException = leaveType === 'weekend_exception'
  // Single day: one date, and To is always the same day.
  const isSingleDay = leaveType === 'single_day'
  const isAnnual = leaveType === 'annual'
  const isSpecial = SPECIAL_LEAVE_TYPES.includes(leaveType)
  const isIntern = profile?.category === INTERN_ROTATION_CATEGORY
  const totalDays = dateFrom && dateTo && dateFrom <= dateTo ? datesInRange(dateFrom, dateTo).length : null
  const hasValidRange = Boolean(totalDays)

  // An Intern's own rotation blocks — fetched once per signed-in profile
  // (not per date change), live rather than cached, so an admin's
  // last-minute rotation swap is reflected the next time this form
  // mounts/re-fetches. Drives both the boundary-straddle note below and the
  // "no rotation assigned yet" state — never blocks the rest of the form on
  // failure (see leaveRequests.js's own resolveLeaveCapacityColumn callers
  // for the same never-throw contract).
  useEffect(() => {
    if (!isIntern || !profile?.id) { setMyRotations([]); setMyRotationsLoaded(false); return }
    let cancelled = false
    fetchInternRotationsForDoctorIds([profile.id])
      .then(rotations => { if (!cancelled) { setMyRotations(rotations); setMyRotationsLoaded(true) } })
      .catch(() => { if (!cancelled) { setMyRotations([]); setMyRotationsLoaded(true) } })
    return () => { cancelled = true }
  }, [isIntern, profile?.id])

  // Date-driven per requirement #2/#3: resolved off the START of the
  // requested range (dateFrom), never today's date and never split
  // day-by-day across a range that straddles two blocks — matches exactly
  // what checkAnnualLeaveCapacity/fetchAnnualCapacityPreview resolve this
  // same request against.
  const boundaryNote = isAnnual && isIntern && hasValidRange ? rotationBoundaryNote(myRotations, dateFrom, dateTo) : null
  const noRotationAssigned = isAnnual && isIntern && hasValidRange && myRotationsLoaded
    && !myRotations.some(r => r.start_date <= dateFrom && dateFrom <= r.end_date)

  // The category this request would actually be checked against today, for
  // this exact date range — the same resolution the annual_leave_capacity
  // RPC applies server-side (see migration 20261110120000's rules table).
  // Drives both the default selection and the visibility of the "Checking
  // capacity for" picker below (a category with no capacity column at all,
  // e.g. Consultant, has nothing to preview). `columnOverride` lets the
  // picker preview a DIFFERENT column's room without changing what actually
  // gets submitted — useful for an Intern (or anyone) looking ahead into a
  // month they expect to be on a different rotation for, before that
  // rotation is confirmed on record.
  const resolvedColumnKey = isAnnual && hasValidRange
    ? resolveLeaveCapacityColumn({
      category: profile?.category, contractType: profile?.contract_type, profileId: profile?.id, date: dateFrom,
      rotationsByDoctorId: profile?.id ? new Map([[profile.id, myRotations]]) : new Map(),
    })
    : null
  const resolvedColumnDef = LEAVE_CAPACITY_COLUMNS.find(c => c.key === resolvedColumnKey)
  const previewColumnKey = columnOverride ?? resolvedColumnKey
  const isColumnOverridden = Boolean(columnOverride) && columnOverride !== resolvedColumnKey

  // Live capacity feedback for a range that's actually complete — a date
  // <input>'s onChange already only fires on a committed value (not per
  // keystroke the way a text field would), so reacting to dateFrom/dateTo
  // here already behaves like "on blur," without needing to wire that up
  // separately across two fields (and however dateFrom/dateTo got set —
  // typed, prefilled via initialDateFrom/To, or derived from the weekend-
  // exception Saturday picker — this still fires exactly once each way).
  // Neither fetch can throw (see fetchAnnualCapacityPreview/
  // fetchSpecialLeavePressure), so this is purely informative — it never
  // blocks submission. It IS the same server-side read submission makes,
  // though, so what it says about room is what submission will record.
  useEffect(() => {
    if (!isAnnual || !hasValidRange) { setAnnualPreview(null); setAnnualPreviewLoading(false); return }
    let cancelled = false
    setAnnualPreviewLoading(true)
    fetchAnnualCapacityPreview({
      dateFrom, dateTo, profileId: profile?.id, columnKeyOverride: columnOverride || undefined,
      ...(editId ? { excludeRequestId: editId } : {}),
    }).then(result => {
      if (!cancelled) { setAnnualPreview(result); setAnnualPreviewLoading(false) }
    })
    return () => { cancelled = true }
  }, [isAnnual, hasValidRange, dateFrom, dateTo, profile?.id, columnOverride, editId])

  // No slot free for the doctor's REAL column on some day of the range (a
  // previewed other column doesn't count — submission checks the real one).
  // The request can still go in, as an emergency: a motivation becomes
  // required and the row is flagged for the admin to approve as overbooked.
  const overCapacity = isAnnual && hasValidRange && !isColumnOverridden && Boolean(annualPreview?.overCapacity)

  useEffect(() => {
    if (!isSpecial || !hasValidRange) { setSpecialPressure(null); return }
    let cancelled = false
    fetchSpecialLeavePressure({ dateFrom, dateTo }).then(result => {
      if (!cancelled) setSpecialPressure(result)
    })
    return () => { cancelled = true }
  }, [isSpecial, hasValidRange, dateFrom, dateTo])

  // Live coverage read for the weekend-exception advisory banner below —
  // purely informative (see fetchWeekendExceptionPreview's own never-throw
  // contract), same as the annual/special previews above: a weekend
  // exception has no capacity check at all, so this can never block or
  // interfere with submission. Fires off dateFrom alone (the picked
  // Saturday) rather than waiting on hasValidRange/dateTo, since
  // handleWeekendSaturdayChange already derives dateTo from it in the same
  // update.
  useEffect(() => {
    if (!isWeekendException || !dateFrom) { setWeekendPreview(null); return }
    let cancelled = false
    fetchWeekendExceptionPreview({ saturday: dateFrom }).then(result => {
      if (!cancelled) setWeekendPreview(result)
    })
    return () => { cancelled = true }
  }, [isWeekendException, dateFrom])

  // Shifts the doctor already holds in the range, for a capture or for a
  // doctor's own request of a type a shift doesn't block. A warning, not a
  // block — the roster is left as it is.
  const ownOverShift = !isCapture && ROSTERED_SHIFT_ALLOWED_LEAVE_TYPES.includes(leaveType)
  useEffect(() => {
    if (!(isCapture || ownOverShift) || !hasValidRange || !profile?.id) { setRosterOverlaps([]); return }
    let cancelled = false
    fetchRosterOverlapShifts({ profileId: profile.id, dateFrom, dateTo }).then(shifts => {
      if (!cancelled) setRosterOverlaps(shifts)
    })
    return () => { cancelled = true }
  }, [isCapture, ownOverShift, hasValidRange, profile?.id, dateFrom, dateTo])
  const rosterOverlapDates = rosterOverlaps.map(s => s.date)

  // Capture only: the leave this doctor already has on record, read as soon
  // as they are chosen (and again after each capture). Submission rejects a
  // range that overlaps existing leave; reading it here says so before the
  // admin fills the form in — and shows two admins logging the same sick
  // day that the first one already did.
  useEffect(() => {
    if (!isCapture || !profile?.id) { setSubjectLeave(null); return }
    let cancelled = false
    setSubjectLeave(null)
    fetchActiveLeaveForProfile(profile.id).then(rows => { if (!cancelled) setSubjectLeave(rows) })
    return () => { cancelled = true }
  }, [isCapture, profile?.id, subjectLeaveVersion])
  const leaveOnRecord = (subjectLeave || []).filter(lr => lr.date_to >= addDays(todayStr(), -RECENT_LEAVE_DAYS))
  const overlappingLeave = isCapture && hasValidRange
    ? (subjectLeave || []).filter(lr => rangesOverlap(dateFrom, dateTo, lr.date_from, lr.date_to))
    : []
  const alreadyOnLeave = overlappingLeave.length > 0

  // Capture only: leave dated before the current leave year needs an
  // explicit tick, so a mistyped year can't slip through unnoticed.
  const needsOldDateConfirm = isCapture && Boolean(dateFrom) && dateFrom < leaveYearStart()
  useEffect(() => { setOldDateConfirmed(false) }, [dateFrom, subjectId])

  // Picking From fills an empty To with the same day, so a single day is
  // one pick, and a longer span's To picker opens on From's month rather
  // than today's. To follows From only when it is empty or now earlier
  // than From; a range already set is left alone. (Weekend off does the
  // same with Sunday, in handleWeekendSaturdayChange below.)
  function handleFromChange(value) {
    setDateFrom(value)
    if (value && (!dateTo || dateTo < value)) setDateTo(value)
  }

  function handleWeekendSaturdayChange(value) {
    setDateFrom(value)
    if (!value) { setDateTo(''); return }
    const [y, m, d] = value.split('-').map(Number)
    const sunday = new Date(y, m - 1, d + 1)
    const sy = sunday.getFullYear()
    const sm = String(sunday.getMonth() + 1).padStart(2, '0')
    const sd = String(sunday.getDate()).padStart(2, '0')
    setDateTo(`${sy}-${sm}-${sd}`)
  }

  async function handleSubmit(e) {
    e?.preventDefault()
    setMsg(null)
    if (!profile) { setMsg({ type: 'error', text: 'Choose who this leave is for.' }); return }
    // Rostered inside the leave: ask what happens to those shifts first.
    // Nothing is saved until the second panel's Capture leave.
    if (isCapture && rosterOverlaps.length > 0 && !coverStep) {
      setSubmitting(true)
      const shifts = await fetchRosterOverlapEntries({ profileId: profile.id, dateFrom, dateTo })
      setSubmitting(false)
      if (shifts.length > 0) {
        setCoverChoices(Object.fromEntries(shifts.map(s => [s.entryId, DEFAULT_COVER_CHOICE])))
        setCoverReplacements({})
        setCoverCandidates(null)
        setCoverStep({ shifts })
        fetchCoverCandidates({ dates: [...new Set(shifts.map(s => s.date))], excludeProfileId: profile.id }).then(setCoverCandidates)
        return
      }
    }
    setSubmitting(true)
    try {
      const result = await submitLeaveRequest({
        profileId: profile.id,
        isAdmin: viewerIsAdmin,
        leaveType,
        dateFrom,
        dateTo,
        annualLeaveDays: isAnnual ? Number(annualLeaveDays) : null,
        notes,
        isActive: profile.is_active,
        scheduledActiveDate: profile.scheduled_active_date,
        ...(isCapture ? { capturedBy: ownProfile.id } : {}),
        ...(isEdit ? { editRequestId: editRequest.id } : {}),
      })
      const flagged = result?.overCapacity ? ' Flagged as overbooked for the admin to decide.' : ''
      // The leave is on record: now the roster, one shift at a time. A
      // shift that could not be changed, or was left for later, still
      // needs cover and is said so below.
      let cover = null
      if (coverStep && result?.leaveRequestId) {
        cover = await applyLeaveCover({
          shifts: coverStep.shifts, choices: coverChoices, replacements: coverReplacements,
          leaveType, leaveRequestId: result.leaveRequestId, profileId: profile.id, adminId: ownProfile.id,
        })
      }
      const stillRostered = coverStep
        ? coverStep.shifts.filter(s => (coverChoices[s.entryId] || DEFAULT_COVER_CHOICE) === 'later' || cover?.failed.some(f => f.date === s.date) || !cover)
        : null
      const overlapCount = stillRostered ? stillRostered.length : (result?.rosterOverlapDates?.length || 0)
      const coverText = cover
        ? `${cover.changed ? ` Roster updated for ${cover.changed} shift${cover.changed === 1 ? '' : 's'}.` : ''}${cover.failed.length ? ` Could not update ${cover.failed.map(f => formatShortDateRange(f.date, f.date)).join(', ')}: ${cover.failed[0].message}` : ''}`
        : ''
      setMsg({
        type: 'success',
        // The links outlive the form reset below, so the admin can still
        // jump to the shifts that now need replacing.
        rosterShifts: isCapture && overlapCount
          ? (stillRostered ? stillRostered.map(s => ({ date: s.date, rosterMonthId: s.rosterMonthId })) : rosterOverlaps)
          : [],
        rosterProfileId: profile.id,
        text: isCapture
          ? `Leave captured for ${subjectName} and approved.${result?.overCapacity ? ' Recorded as overbooked.' : ''}${coverText}${overlapCount ? ` ${overlapCount} shift${overlapCount === 1 ? '' : 's'} still need${overlapCount === 1 ? 's' : ''} cover.` : ''}`
          : isEdit
            ? `Leave request updated. It is still pending admin approval.${flagged}`
          : isAnnual
            ? `Leave request submitted — ${totalDays} total day${totalDays === 1 ? '' : 's'} (${annualLeaveDays} annual leave) — pending admin approval.${flagged}`
            : 'Leave request submitted — pending admin approval.',
      })
      setDateFrom('')
      setDateTo('')
      setAnnualLeaveDays('')
      setNotes('')
      if (isCapture) setSubjectLeaveVersion(v => v + 1)
      setCoverStep(null)
      onSubmitted?.()
    } catch (err) {
      // A refusal (overlapping leave, over capacity with no note) belongs
      // to the form's own fields: back to the first panel to fix it.
      setCoverStep(null)
      setMsg({ type: 'error', text: err.message })
    }
    setSubmitting(false)
  }

  if (coverStep) {
    return (
      <LeaveCoverStep
        heading={`${LEAVE_TYPE_OPTIONS.find(o => o.value === leaveType)?.label || 'Leave'} · ${subjectName} · ${formatShortDateRange(dateFrom, dateTo)}`}
        shifts={coverStep.shifts}
        choices={coverChoices}
        onChoice={(entryId, value) => setCoverChoices(c => ({ ...c, [entryId]: value }))}
        replacements={coverReplacements}
        onReplacement={(entryId, cover) => setCoverReplacements(r => ({ ...r, [entryId]: cover }))}
        candidatesByDate={coverCandidates}
        submitting={submitting}
        onBack={() => setCoverStep(null)}
        onConfirm={() => handleSubmit()}
        sheet={Boolean(onCancel)}
      />
    )
  }

  return (
    <form onSubmit={handleSubmit} className="card space-y-4 p-5">
      {isAdmin && (
        <div>
          <label htmlFor="leave-subject" className="label-text">Leave for</label>
          <SelectMenu
            id="leave-subject"
            value={subjectId}
            onChange={setSubjectId}
            options={subjectOptions}
            placeholder="Choose a doctor…"
            searchable
            searchPlaceholder="Type a name…"
          />
          {isCapture && (
            <p className="mt-1 text-xs text-ink-muted">
              Captured on {subjectName}&rsquo;s behalf: approved straight away, recorded under your name, and they are notified.
            </p>
          )}
          {isCapture && subjectLeave && (
            <div className="mt-2 rounded-lg bg-canvas-sunken p-3 text-xs text-ink-light" data-testid="leave-on-record">
              {leaveOnRecord.length === 0 ? (
                <p>No recent or upcoming leave on record for {subjectName}.</p>
              ) : (
                <>
                  <p className="font-semibold text-ink">Already on record for {subjectName}</p>
                  <ul className="mt-1 space-y-0.5">
                    {leaveOnRecord.slice(0, MAX_LEAVE_ON_RECORD).map(lr => <li key={lr.id}>{describeLeave(lr)}</li>)}
                  </ul>
                  {leaveOnRecord.length > MAX_LEAVE_ON_RECORD && (
                    <p className="mt-1 text-ink-muted">+{leaveOnRecord.length - MAX_LEAVE_ON_RECORD} more in Team Leave</p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      <div>
        <label className="label-text">Leave type</label>
        <SelectMenu
          value={leaveType}
          onChange={v => { setLeaveType(v); setDateFrom(''); setDateTo(''); setAnnualLeaveDays('') }}
          options={typeOptions}
          showCodes
        />
      </div>

      {isWeekendException ? (
        <div>
          <DateFieldButton
            id="leave-date-saturday"
            label="Saturday"
            required
            value={dateFrom}
            onChange={handleWeekendSaturdayChange}
          />
          <p className="mt-1 text-xs text-ink-muted">{WEEKEND_EXCEPTION_HINT}</p>
        </div>
      ) : isSingleDay ? (
        <div>
          <DateFieldButton
            id="leave-date-single"
            label="Date"
            required
            value={dateFrom}
            onChange={v => { setDateFrom(v); setDateTo(v) }}
          />
          <p className="mt-1 text-xs text-ink-muted">{SINGLE_DAY_HINT}</p>
        </div>
      ) : (
        // Two equal columns that end flush with the fields above, rather
        // than two fixed-width buttons stopping short of the right edge.
        <div className="grid grid-cols-2 gap-3">
          <DateFieldButton id="leave-date-from" label="From" required fullWidth value={dateFrom} onChange={handleFromChange} />
          <DateFieldButton id="leave-date-to" label="To" required fullWidth min={dateFrom || undefined} value={dateTo} onChange={setDateTo} />
        </div>
      )}

      {isWeekendException && dateFrom && (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <div className="space-y-1">
            {isAdmin ? (
              <p>
                {isCapture ? 'Capturing' : 'Approving'} this takes the doctor out of the alternating weekend pattern. The weekend is not made up
                automatically; schedule it elsewhere or ask for annual leave instead.
              </p>
            ) : (
              <ul className="list-disc space-y-0.5 pl-4">
                <li>You will be taken out of the alternating weekend pattern.</li>
                <li>The weekend is made up elsewhere, at the admin&rsquo;s discretion.</li>
                <li>If you don&rsquo;t want to make it up, submit annual leave instead.</li>
              </ul>
            )}
            {weekendPreview && (
              <p>This weekend is currently {weekendPreview.filledGroups} of {weekendPreview.totalGroups} groups planned.</p>
            )}
          </div>
        </div>
      )}

      {isAnnual && hasValidRange && resolvedColumnDef && (
        <div>
          <label className="label-text">Checking capacity for</label>
          <SelectMenu
            value={previewColumnKey}
            onChange={v => setColumnOverride(v === resolvedColumnKey ? null : v)}
            options={LEAVE_CAPACITY_COLUMNS.map(c => ({ value: c.key, label: c.label }))}
          />
          {isColumnOverridden && (
            <p className="mt-1 text-xs text-ink-muted">
              {isCapture ? `${subjectName}’s` : 'Your own'} category resolves to {resolvedColumnDef.label} for these dates — this previews {LEAVE_CAPACITY_COLUMNS.find(c => c.key === columnOverride)?.label}&rsquo;s room only.
              Submitting still checks against {isCapture ? 'their' : 'your'} real category.
            </p>
          )}
        </div>
      )}

      {isAnnual && hasValidRange && (
        annualPreviewLoading ? (
          <p className="text-xs text-ink-muted">Checking availability…</p>
        ) : annualPreview && (
          <div>
            <LeaveCapacityBanner
              mySlots={{ taken: annualPreview.taken, max: annualPreview.max }}
              columnLabel={annualPreview.columnLabel}
              pooled={annualPreview.pooled}
            />
            {overCapacity && (
              <p className="-mt-1 text-xs text-ink-light" data-testid="over-capacity-note">
                No slot is free on {formatShortDateRange(annualPreview.breachDate ?? annualPreview.date, annualPreview.breachDate ?? annualPreview.date)}.{' '}
                {isCapture
                  ? 'You can still capture it; add a note below and it is recorded as overbooked leave.'
                  : 'You can still submit for an emergency; an admin must approve it as overbooked leave.'}
              </p>
            )}
          </div>
        )
      )}

      {noRotationAssigned && (
        <p className="text-xs text-ink-muted">
          No EC/OT rotation is assigned to {isCapture ? subjectName : 'you'} yet for this date — showing the default pool until an admin sets one.
        </p>
      )}

      {boundaryNote && (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <p>{boundaryNote}</p>
        </div>
      )}

      {isSpecial && hasValidRange && specialPressure?.overSoftCap && (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <p>
            {specialPressure.count} doctor{specialPressure.count === 1 ? '' : 's'} already {specialPressure.count === 1 ? 'has' : 'have'} special
            leave requests over this period — above the informal guideline of {specialPressure.softCap}{isCapture ? '.' : ', but you can still submit; admin will review.'}
          </p>
        </div>
      )}

      {isAnnual && (
        <div>
          <label htmlFor="leave-annual-days" className="label-text">How many days will be taken as annual leave?</label>
          <input
            id="leave-annual-days"
            type="number"
            min="1"
            step="1"
            max={totalDays || undefined}
            required
            value={annualLeaveDays}
            onChange={e => setAnnualLeaveDays(e.target.value)}
            className="input-field w-full"
          />
          <p className="mt-1 text-xs text-ink-muted">
            {totalDays
              ? `Total days requested: ${totalDays}. If this span includes a padding weekend that doesn't count as annual leave (see Rules), enter only the days that do.`
              : "Pick From/To first — if the span includes a padding weekend that doesn't count as annual leave (see Rules), enter only the days that do."}
          </p>
        </div>
      )}

      {/* One notice at a time. Leave already on record wins — nothing can
          be captured then — and carries the roster line with it, so the
          admin never has to read two amber boxes against each other. */}
      {alreadyOnLeave ? (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber" role="alert" data-testid="leave-overlap-note">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <div className="space-y-1">
            <p>
              <span className="font-semibold">Already captured:</span> {overlappingLeave.map(describeLeave).join('; ')}.
              Choose other dates to add a separate period.
            </p>
            {rosterOverlapDates.length > 0 && (
              <p>Shift still needs cover. <RosterLinks shifts={rosterOverlaps} profileId={profile?.id} /></p>
            )}
          </div>
        </div>
      ) : isCapture && rosterOverlapDates.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber" data-testid="roster-overlap-note">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <p>
            Rostered on {rosterOverlapDates.length === 1
              ? formatShortDateRange(rosterOverlapDates[0], rosterOverlapDates[0])
              : `${rosterOverlapDates.length} of these days`}. You&rsquo;ll choose what happens to {rosterOverlapDates.length === 1 ? 'the shift' : 'each shift'} next.
          </p>
        </div>
      )}

      {ownOverShift && !alreadyOnLeave && rosterOverlapDates.length > 0 && (
        <div className="flex items-start gap-2 rounded-lg bg-flagAmber-bg p-3 text-xs text-flagAmber" data-testid="own-roster-note">
          <TriangleAlert className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <p>
            You are rostered on {rosterOverlapDates.length === 1
              ? formatShortDateRange(rosterOverlapDates[0], rosterOverlapDates[0])
              : `${rosterOverlapDates.length} of these days`}. You can still submit for admin approval; the roster stays as it is until an admin approves. If it is urgent, also let the admin or the consultant on call know.
          </p>
        </div>
      )}

      {leaveType === 'sick' && !isCapture && (
        <p className="text-xs text-ink-muted">
          Sick leave can be backdated within the admin-configured window. Older dates need an admin to log them.
        </p>
      )}

      <div>
        <label htmlFor="leave-notes" className="label-text">
          {isCapture ? 'Notes' : 'Motivations'}{overCapacity ? ' (required for an overbooked request)' : ''} — see{' '}
          {/* Opens in a new tab rather than navigating: this form is often
              half-filled by the time someone goes looking for the rule, and
              leaving the page would lose what they typed. A plain anchor
              rather than a Link — target="_blank" gets a fresh document
              either way, so routing context buys nothing here. */}
          <a href="/leave?tab=rules" target="_blank" rel="noopener noreferrer" className="text-accent underline hover:text-accent-dark">
            Rules
          </a>{' '}
          for details
        </label>
        <textarea
          id="leave-notes"
          value={notes}
          onChange={e => setNotes(e.target.value)}
          rows={3}
          required={overCapacity}
          className="input-field w-full"
          placeholder={isCapture
            ? (overCapacity ? 'Required — why this overbooked leave is being captured…' : 'Optional — e.g. phoned in sick, certificate received…')
            : (overCapacity ? 'Required — explain the emergency for the admin reviewing this overbooked request…' : 'Explain your reasoning for the admin reviewing this request…')}
        />
      </div>

      {msg && (
        <p className={`text-sm ${msg.type === 'error' ? 'text-flagRed' : 'text-success'}`} role="status">
          {msg.text}
          {msg.rosterShifts?.length > 0 && (
            <>{' '}<RosterLinks shifts={msg.rosterShifts} profileId={msg.rosterProfileId} /></>
          )}
        </p>
      )}

      {needsOldDateConfirm && (
        <label className="flex items-start gap-2 text-xs text-ink">
          <input
            type="checkbox"
            required
            checked={oldDateConfirmed}
            onChange={e => setOldDateConfirmed(e.target.checked)}
            className="mt-0.5"
          />
          <span>These dates are before the current leave year ({leaveYearStart().slice(0, 4)}). I confirm they are correct.</span>
        </label>
      )}

      {/* Submit, then Cancel to its right (when the form sits in a window
          that can be closed). In a window the pair stays in view at the
          foot of the sheet, both buttons the same size, like every sheet. */}
      <div className={onCancel
        ? 'sticky bottom-0 z-10 -mx-5 !-mb-5 flex gap-2 rounded-b-lg border-t border-slate-line bg-canvas-raised px-5 py-3'
        : 'flex flex-wrap items-center gap-2'}
      >
        <button type="submit" disabled={submitting || (isAdmin && !profile) || alreadyOnLeave} className={onCancel ? 'btn-primary btn-sheet' : 'btn-primary'}>
          {isCapture
            ? (rosterOverlaps.length > 0 ? 'Next: cover' : submitting ? 'Capturing…' : 'Capture leave')
            : isEdit ? (submitting ? 'Saving…' : 'Save changes')
            : (submitting ? 'Submitting…' : overCapacity ? 'Submit for admin approval' : 'Submit request')}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} disabled={submitting} className="btn-secondary btn-sheet">
            Cancel
          </button>
        )}
      </div>
    </form>
  )
}
