import { useState } from 'react'
import { Trash2 } from 'lucide-react'
import { CATEGORY_GROUPS, resolveWeekendCategoryForDoctor, formatWeekendRange } from '../../lib/weekendPlanner'
import Modal from '../Modal'
import SelectMenu from '../SelectMenu'
import Tag from '../Tag'
import { LEAVE_TYPE_LABELS } from '../../lib/leaveRequests'

// Part 5's doctor picker, rebuilt: a category dropdown (switchable, not a
// fixed groupKey passed in from outside) plus a checkbox multi-select list,
// so opening it from either the card-level "Add doctor" button (no category
// preselected — the admin picks one) or a specific role row's "Open"/"+"
// (that row's category preselected, still changeable) lands on the same
// sheet. Multi-select matters because a category routinely holds several
// doctors at once (3-4 MOs on rotation together): the original one-tap-then-
// close picker meant re-opening it once per name. Candidates still come from
// the date-aware resolveWeekendCategoryForDoctor (Part 10), not a static
// category field, so a copied-over EC/OT rotation is reflected immediately.
// Eligibility filtering is limited to "not already assigned this weekend"
// and "no approved weekend exception for it" — the latter because an
// approved exception is a decision that this doctor is not working this
// weekend, so offering them would invite an assignment contradicting it.
// A doctor on any OTHER approved leave over the weekend (`onLeave`, that
// weekend's Map<profileId, leave row>) can still be picked, but is listed
// apart under "On leave" with the leave named, as on the roster's picker.
export default function WeekendAddDoctorsSheet({ saturday, initialGroupKey, doctors, assignedIds, excusedIds, onLeave, rotationsByDoctorId, swapping, onAdd, onRemove, onClose }) {
  const [groupKey, setGroupKey] = useState(initialGroupKey)
  const [selectedIds, setSelectedIds] = useState(new Set())

  const excused = excusedIds ?? new Set()
  const group = CATEGORY_GROUPS.find(g => g.key === groupKey)
  // Excused doctors hold an APPROVED weekend exception for this weekend, so
  // they are not rosterable on it — offering them here would invite an
  // assignment that contradicts a decision an admin has already made.
  const eligible = doctors.filter(d => !assignedIds.has(d.id) && !excused.has(d.id))
  const candidates = eligible
    .map(d => ({ doctor: d, ...resolveWeekendCategoryForDoctor({ doctor: d, targetDate: saturday, rotationsByDoctorId }) }))
    .filter(r => r.groupKey === groupKey)
    .sort((a, b) => a.doctor.surname.localeCompare(b.doctor.surname))
  const available = candidates.filter(c => !onLeave?.has(c.doctor.id))
  const awayCandidates = candidates.filter(c => onLeave?.has(c.doctor.id))

  // How many of THIS category were withheld — a name vanishing from a
  // picker with no explanation reads as a bug, and the admin would
  // otherwise have to go hunting for why.
  const excusedInGroup = doctors
    .filter(d => excused.has(d.id) && !assignedIds.has(d.id))
    .filter(d => resolveWeekendCategoryForDoctor({ doctor: d, targetDate: saturday, rotationsByDoctorId }).groupKey === groupKey)
    .length

  function changeGroup(key) {
    setGroupKey(key)
    setSelectedIds(new Set())
  }
  function toggle(doctorId) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      if (next.has(doctorId)) next.delete(doctorId)
      else next.add(doctorId)
      return next
    })
  }

  // One candidate's row; `leave` is their approved leave over this weekend.
  function row({ doctor, resolved }, leave = null) {
    return (
      <label
        key={doctor.id}
        className="flex min-h-[44px] w-full cursor-pointer items-center justify-between gap-2 px-1 text-left text-sm text-ink hover:bg-canvas-sunken"
      >
        <span className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={selectedIds.has(doctor.id)}
            onChange={() => toggle(doctor.id)}
            className="h-4 w-4 rounded border-slate-line text-accent focus:ring-accent"
          />
          {doctor.name} {doctor.surname}
        </span>
        <span className="flex flex-shrink-0 items-center gap-2">
          {leave && <span className="text-xs text-ink-muted">On {(LEAVE_TYPE_LABELS[leave.leave_type] || 'leave').toLowerCase()}</span>}
          {!resolved && <Tag variant="status" tone="warning">Needs rotation record</Tag>}
        </span>
      </label>
    )
  }

  const title = swapping ? `Swap ${swapping}` : 'Add doctor'
  const count = selectedIds.size
  const actionLabel = swapping
    ? 'Swap'
    : count > 0 ? `Add ${count} doctor${count === 1 ? '' : 's'}` : 'Add doctors'

  // The shared sheet: the weekend drops to a second line so the title never
  // wraps, and the action shares the standard footer with Cancel.
  return (
    <Modal
      title={title}
      onClose={onClose}
      maxWidthClassName="md:max-w-sm"
      header={(
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          <p className="text-sm text-ink-muted">{formatWeekendRange(saturday)}</p>
        </div>
      )}
      footer={(
        <>
          <button
            type="button"
            onClick={() => onAdd(groupKey, [...selectedIds])}
            disabled={count === 0}
            className="btn-primary btn-sheet"
          >
            {actionLabel}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Cancel</button>
        </>
      )}
    >
      <label htmlFor="add-doctor-category" className="label-text">Category</label>
      <SelectMenu
        id="add-doctor-category"
        className="mt-1 w-full"
        value={groupKey}
        onChange={changeGroup}
        options={CATEGORY_GROUPS.map(g => ({ value: g.key, label: g.label }))}
      />

      <div className="mt-3 divide-y divide-slate-line border-y border-slate-line">
        {candidates.length === 0 && (
          <p className="py-3 text-sm text-ink-muted">No eligible doctors available for {group?.label}.</p>
        )}
        {available.map(c => row(c))}
        {awayCandidates.length > 0 && (
          <p className="bg-canvas-sunken px-1 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">On leave</p>
        )}
        {awayCandidates.map(c => row(c, onLeave.get(c.doctor.id)))}
      </div>

      {excusedInGroup > 0 && (
        <p data-testid="excused-note" className="mt-2 text-xs text-ink-muted">
          {excusedInGroup} {excusedInGroup === 1 ? 'doctor is' : 'doctors are'} not listed — approved weekend off for this weekend.
        </p>
      )}

      {/* Tapping an assigned name opens this same sheet in swap mode, so
          the remove action lives here too, on its own row above the
          footer: never a third button in the footer. */}
      {swapping && onRemove && (
        <button
          type="button"
          onClick={onRemove}
          className="btn-danger-outline mt-4 min-h-[44px] w-full text-sm md:min-h-[36px]"
        >
          <Trash2 className="h-4 w-4" aria-hidden="true" /> Remove from this weekend
        </button>
      )}
    </Modal>
  )
}
