import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import DoctorDropdown from './DoctorDropdown'
import ShiftMenuHeader from './ShiftMenuHeader'
import SheetFooter from './SheetFooter'
import InfoPopover from './InfoPopover'
import { CircleHelp } from 'lucide-react'
import NewLocumModal from './NewLocumModal'
import SelectMenu from './SelectMenu'
import DateFieldButton from './DateFieldButton'
import {
  findSameDayConflict, resolveVacancy, VACANCY_REASON_OPTIONS, VACANCY_LEAVE_TYPE_OPTIONS,
} from '../lib/rosterVacancy'
import { leaveRangeOn } from '../lib/approvedLeave'
import { isOnApprovedLeave } from '../lib/rosterAssignmentEligibility'
import { LEAVE_TYPE_LABELS } from '../lib/leaveRequests'
import { formatShortDateRange } from '../lib/dateRange'
import { labelForShiftCode } from '../lib/shiftLabels'
import { shortDate } from '../lib/reviewLog'

function applyEntryPatch(entries, entryId, patch) {
  return entries.map(e => (e.id === entryId ? { ...e, ...patch } : e))
}

// What happens to the shift. "No cover" is the new state (the doctor off,
// nobody wanted in their place) and is not offered for a swap, which by
// definition has someone taking the shift.
const COVER_OPTIONS = [
  { value: 'replace', label: 'Replace now', hint: 'A doctor or locum takes the shift' },
  { value: 'advertise', label: 'Advertise for a locum', hint: 'An open slot, offered to locums' },
  { value: 'open', label: "Open slot, don't advertise", hint: 'An open slot, filled later by hand' },
  { value: 'none', label: 'No cover', hint: 'The shift runs short; only the struck-through name shows' },
]

// One step of the recursive removal/reassignment workflow for a single
// vacancy on a PUBLISHED roster (see RosterVacancyManager for the stack that
// drives the recursion). `vacancy` = { entryId, date, shiftCode,
// currentProfileId, suggestedReason? }. `entries` is the manager's current
// working copy of the roster month's entries, used only for the same-day
// conflict check — this component doesn't own or refetch that list.
//
// One form, one Save: WHY the doctor is coming off the shift (and, when the
// reason is leave, the leave itself), and WHAT happens to the shift. The
// writes all happen in resolveVacancy, so a half-finished state — leave on
// record but the doctor still rostered, or the reverse — isn't something an
// admin can leave behind by closing the dialog between steps.
export default function RosterVacancyModal({ vacancy, entries, shiftTypes, profiles, displayNames, rosterMonthId, leaveByProfile = {}, locums = [], contacts = [], batchId = null, onBack = null, onResolved, onClose }) {
  const { user } = useAuth()
  const [reason, setReason] = useState(vacancy.suggestedReason || '')
  const [otherLeaveType, setOtherLeaveType] = useState('family_responsibility')
  const [dateFrom, setDateFrom] = useState(vacancy.date)
  const [dateTo, setDateTo] = useState(vacancy.date)
  const [note, setNote] = useState('')
  const [cover, setCover] = useState('')
  // Who takes the shift over: a cover object (see lib/locumCover.js).
  const [replacement, setReplacement] = useState(null)
  const replacementId = replacement?.kind === 'doctor' ? replacement.id : null
  const [picking, setPicking] = useState(false)
  const [addingLocum, setAddingLocum] = useState(false)
  const [search, setSearch] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  const doctor = profiles.find(p => p.id === vacancy.currentProfileId)
  const doctorName = doctor ? `${doctor.name} ${doctor.surname}` : 'This doctor'
  const replacementDoctor = profiles.find(p => p.id === replacementId)
  const replacementName = replacement
    ? (replacement.kind === 'doctor' ? (replacementDoctor ? `${replacementDoctor.name} ${replacementDoctor.surname}` : 'Doctor') : `${replacement.name} (locum)`)
    : null
  const isLeave = reason === 'sick' || reason === 'leave'
  const leaveType = reason === 'sick' ? 'sick' : otherLeaveType
  // Leave already on record over this shift's date (captured from Team
  // Leave, say): it is linked as it stands, not filed a second time.
  const existingLeave = leaveRangeOn(leaveByProfile, vacancy.currentProfileId, vacancy.date)

  // Nobody who is themself on leave that day; the doctor coming off the
  // shift is never their own replacement.
  const candidates = profiles.filter(p =>
    p.id !== vacancy.currentProfileId
    && !isOnApprovedLeave({ leaveByProfile, profileId: p.id, date: vacancy.date }))
  // A locum already on another shift that day is simply not offered: unlike
  // a rostered doctor, there is no second shift of theirs to re-home.
  const freeLocums = locums.filter(l => l.is_active !== false
    && !findSameDayConflict({ entries, date: vacancy.date, profileId: l.id, excludeEntryId: vacancy.entryId }))

  async function handleSave(e) {
    e.preventDefault()
    setSaving(true)
    setError('')
    try {
      const { patch } = await resolveVacancy({
        rosterMonthId, vacancy, reason, leaveType, dateFrom, dateTo, note, cover, replacement,
        existingLeaveId: isLeave && existingLeave ? (existingLeave[3] || null) : null,
        adminId: user.id,
        entryBefore: entries.find(e => e.id === vacancy.entryId) || null,
        batchId,
      })
      const updatedEntries = applyEntryPatch(entries, vacancy.entryId, patch)
      // A replacement who already holds another shift that day leaves THAT
      // shift needing the same decision — hand it back as the next vacancy.
      const conflict = cover === 'replace' && replacementId
        ? findSameDayConflict({ entries: updatedEntries, date: vacancy.date, profileId: replacementId, excludeEntryId: vacancy.entryId })
        : null
      if (conflict) {
        onResolved({
          entryId: conflict.id,
          date: conflict.date,
          shiftCode: shiftTypes[conflict.shift_type_id] || 'UNKNOWN',
          currentProfileId: replacementId,
          suggestedReason: 'swap',
        }, updatedEntries, { leaveChanged: isLeave, cover, replacementName })
      } else {
        onResolved(null, updatedEntries, { leaveChanged: isLeave, cover, replacementName })
      }
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  if (addingLocum) {
    return (
      <NewLocumModal
        adminId={user.id}
        onDone={cover_ => { setReplacement(cover_); setCover('replace'); setAddingLocum(false) }}
        onClose={() => setAddingLocum(false)}
      />
    )
  }

  if (picking) {
    return (
      <DoctorDropdown
        profiles={candidates}
        displayNames={displayNames}
        search={search}
        onSearchChange={setSearch}
        onSelect={id => { setReplacement({ kind: 'doctor', id }); setCover('replace'); setPicking(false) }}
        locums={freeLocums}
        contacts={contacts}
        onSelectCover={cover_ => { setReplacement(cover_); setCover('replace'); setPicking(false) }}
        onNewLocum={() => { setPicking(false); setAddingLocum(true) }}
        onRemove={null}
        onClose={() => setPicking(false)}
        cancelLabel="Back"
        date={vacancy.date}
        shiftCode={labelForShiftCode(vacancy.shiftCode)}
      />
    )
  }

  const canSave = Boolean(reason) && Boolean(cover) && (cover !== 'replace' || Boolean(replacement))

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center scrim sm:items-center sm:px-4" onClick={saving ? undefined : onClose}>
      <form
        role="dialog"
        aria-modal="true"
        aria-label="Replace or open shift"
        onSubmit={handleSave}
        className="card flex max-h-[85vh] w-full sm:max-w-sm flex-col rounded-b-none border-edge p-2 sm:rounded-b-lg"
        onClick={e => e.stopPropagation()}
      >
        {/* The shift menu's own header and footer, so this reads as the
            next step of that menu: who and the action at the top, Save and
            Cancel pinned at the foot while the form scrolls between. */}
        <ShiftMenuHeader
          who={{ kind: 'doctor', text: doctorName, color: doctor?.color_code }}
          action="Mark absent"
          sub={`${shortDate(vacancy.date)} · ${labelForShiftCode(vacancy.shiftCode)}`}
          onClose={saving ? () => {} : onClose}
        />
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-3">
        <p className="text-xs text-ink-muted">
          This roster is published. Say why {doctor ? doctor.name : 'this doctor'} is coming off the shift and what happens to it.
        </p>

        <div>
          <label htmlFor="vacancy-reason" className="label-text">Reason</label>
          <SelectMenu
            id="vacancy-reason"
            value={reason}
            onChange={value => { setReason(value); if (value === 'swap' && cover === 'none') setCover('') }}
            // Absences only: a move or swap is the shift menu's Rearrange
            // (not struck through). "Swap" stays only for the follow-on
            // shift of a replacement who was already working that day.
            options={VACANCY_REASON_OPTIONS.filter(o => o.value !== 'swap' || vacancy.suggestedReason === 'swap')}
            placeholder="Choose a reason…"
          />
        </div>

        {isLeave && existingLeave && (
          <p className="rounded-lg bg-canvas-sunken p-3 text-xs text-ink-light" data-testid="existing-leave-note">
            {doctorName} already has approved {existingLeave[2] ? (LEAVE_TYPE_LABELS[existingLeave[2]] || 'leave').toLowerCase() : 'leave'} for{' '}
            {formatShortDateRange(existingLeave[0], existingLeave[1])}. This shift is linked to it; no new leave is captured.
          </p>
        )}

        {isLeave && !existingLeave && (
          <>
            {reason === 'leave' && (
              <div>
                <label htmlFor="vacancy-leave-type" className="label-text">Leave type</label>
                <SelectMenu id="vacancy-leave-type" value={otherLeaveType} onChange={setOtherLeaveType} options={VACANCY_LEAVE_TYPE_OPTIONS} />
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <DateFieldButton id="vacancy-leave-from" label="Leave from" required fullWidth max={vacancy.date} value={dateFrom} onChange={setDateFrom} />
              <DateFieldButton id="vacancy-leave-to" label="Leave to" required fullWidth min={vacancy.date} value={dateTo} onChange={setDateTo} />
            </div>
            <p className="-mt-2 text-xs text-ink-muted">
              Captured for {doctorName} and approved straight away. Extend the dates if they are off for longer than this shift.
            </p>
          </>
        )}

        <div>
          <label htmlFor="vacancy-note" className="label-text">
            Note{reason === 'other' ? ' (required)' : ''}
          </label>
          <textarea
            id="vacancy-note"
            value={note}
            onChange={e => setNote(e.target.value)}
            rows={2}
            required={reason === 'other'}
            className="input-field w-full"
            placeholder={isLeave ? 'Optional — saved with the leave…' : 'Optional — admins only…'}
          />
        </div>

        <fieldset>
          <legend className="label-text">What happens to the shift</legend>
          <div className="mt-1">
            {COVER_OPTIONS.filter(opt => opt.value !== 'none' || reason !== 'swap').map(opt => (
              <div key={opt.value} className="flex items-center gap-2">
              <label className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-sm text-ink md:min-h-[36px]">
                <input
                  type="radio"
                  name="vacancy-cover"
                  value={opt.value}
                  checked={cover === opt.value}
                  onChange={() => { setCover(opt.value); if (opt.value === 'replace' && !replacement) setPicking(true) }}
                />
                <span className="min-w-0">{opt.label}</span>
                {opt.value === 'replace' && replacement && (
                  <button type="button" onClick={() => setPicking(true)} className="ml-auto truncate text-xs font-medium text-accent underline hover:text-accent-dark">
                    {replacementName} · change
                  </button>
                )}
              </label>
              <InfoPopover icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} title={opt.label} label={`About ${opt.label}`} hover>
                <p className="text-sm text-ink">{opt.hint}</p>
              </InfoPopover>
              </div>
            ))}
          </div>
        </fieldset>

        {error && <p className="text-xs text-flagRed" role="alert">{error}</p>}

        </div>
        <div className="pb-[max(env(safe-area-inset-bottom),8px)] sm:pb-0">
          <SheetFooter actionLabel={saving ? 'Saving…' : 'Save'} actionType="submit" actionDisabled={saving || !canSave} backLabel={onBack ? 'Back' : 'Cancel'} onBack={onBack || onClose} backDisabled={saving} />
        </div>
      </form>
    </div>
  )
}
