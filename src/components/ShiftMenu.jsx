import { useLayoutEffect, useRef, useState } from 'react'
import SheetFooter from './SheetFooter'
import DayStrip from './DayStrip'
import { dayList } from '../lib/dayList'
import { ChevronRight, CircleHelp, X } from 'lucide-react'
import { useSwatch } from '../lib/useSwatch'
import InfoPopover from './InfoPopover'
import DateFieldButton from './DateFieldButton'
import SelectMenu from './SelectMenu'
import { VACANCY_LEAVE_TYPE_OPTIONS } from '../lib/rosterVacancy'
import { createPortal } from 'react-dom'
import { ActionSheet } from './ActionSheet'
import ShiftTimesForm from './ShiftTimesForm'
import SwapPicker from './SwapPicker'
import { LEAVE_TYPE_LABELS } from '../lib/leaveRequests'
import DoctorDropdown from './DoctorDropdown'
import NewLocumModal from './NewLocumModal'
import { useIsDesktop } from '../lib/useIsDesktop'
import { useDismissablePopover } from '../lib/useDismissablePopover'
import { computeAnchoredPosition } from '../lib/popoverPosition'
import { locumDisplayName } from '../lib/locumCover'
import { describeLinkedLeave, possessive, reinstateBlocker, shiftMenuKind } from '../lib/rosterEdits'
import { labelForShiftCode } from '../lib/shiftLabels'
import { adjustedTimesLabel } from '../lib/shiftTimes'
import { shortDate } from '../lib/reviewLog'

// The one shift menu. Opens from any tap on a name or slot while editing
// and decides, from what was tapped, which menu to show (see shiftMenuKind
// below — the table in the spec). A bottom sheet on a phone; a panel
// anchored beside the tapped cell from md up. Every version ends with
// Cancel.
//
// The menu only DECIDES. The writes are the page's (see lib/rosterEdits.js);
// each handler here hands back what was chosen and closes. The vacancy
// form (a doctor coming off a published shift) is its own component and is
// opened by the page when this returns kind 'vacancy'.
//
// Labels: every remove names the thing removed; the old anonymous remove label is
// retired. Destructive items sit in their own section under a line saying
// what the consequence is.

const REASON_LABELS = { leave: 'leave', swap: 'swap', no_show: 'no-show', other: 'other reason' }

// A choice: a radio and its label on one line; what it does is behind an
// (?) at the right of the row (tap, or hover on a desktop), so the menu
// stays short enough to fit on screen. The (?) sits outside the label so
// opening it never picks the choice.
function Choice({ value, label, hint, danger = false, disabled = false, checked, onChange }) {
  return (
    <div className={`flex items-center ${disabled ? 'opacity-50' : ''}`}>
      <label className={`flex min-h-[44px] min-w-0 flex-1 items-center gap-2.5 px-3 py-1.5 text-sm md:min-h-[36px] ${disabled ? 'cursor-not-allowed' : 'cursor-pointer hover:bg-canvas-sunken'}`}>
        <input
          type="radio"
          name="shift-menu-choice"
          value={value}
          checked={checked}
          disabled={disabled}
          onChange={() => onChange(value)}
          className="h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]"
        />
        <span className={`min-w-0 font-medium ${danger ? 'text-flagRed' : 'text-ink'}`}>{label}</span>
      </label>
      {hint && (
        <span className="flex-shrink-0 pr-1" data-testid="choice-info">
          <InfoPopover icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} title={label} label={`About ${label}`} hover>
            <p className="text-sm text-ink">{hint}</p>
          </InfoPopover>
        </span>
      )}
    </div>
  )
}

function Group({ title, children }) {
  return (
    <div className="py-1">
      {title && <p className="px-3 pb-0.5 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{title}</p>}
      {children}
    </div>
  )
}

// The menu proper: groups of choices, then Continue and Cancel (the
// action first, as in every window's footer).
function Options({ groups, onContinue, onClose, closeLabel = 'Cancel' }) {
  const [choice, setChoice] = useState('')
  const chosen = groups.flatMap(g => g.choices).find(c => c.value === choice)
  return (
    <form onSubmit={e => { e.preventDefault(); if (chosen) onContinue(chosen) }} data-testid="shift-menu-options">
      <div className="divide-y divide-slate-line">
        {groups.map((g, i) => (
          <Group key={g.title || i} title={g.title}>
            {g.choices.map(c => <Choice key={c.value} {...c} checked={choice === c.value} onChange={setChoice} />)}
          </Group>
        ))}
      </div>
      <SheetFooter actionLabel="Continue" actionType="submit" actionDisabled={!chosen} actionVariant={chosen?.danger ? 'danger' : 'primary'} backLabel={closeLabel} onBack={onClose} />
    </form>
  )
}

// The last step of every action: one sentence saying what is about to
// happen (who, which shift), then Yes and Back. Back returns to the step
// before, with its choices as they were.
function Confirm({ question, note = null, confirmLabel, danger = false, onConfirm, onBack }) {
  return (
    <div data-testid="shift-menu-confirm">
      <div className="space-y-1.5 p-3">
        <p className="text-sm text-ink">{question}</p>
        {note && <p className="text-xs text-ink-muted">{note}</p>}
      </div>
      <SheetFooter actionLabel={confirmLabel} actionVariant={danger ? 'danger' : 'primary'} onAction={onConfirm} onBack={onBack} />
    </div>
  )
}

// Restoring a doctor whose leave runs longer than this one day: what happens
// to the rest of it. Cancelling all of it is the usual case (the doctor is
// back), so it is the one ticked. Restore is the confirmation; no further
// step follows.
function LeaveChoice({ heading, name, onRestore, onBack }) {
  const [choice, setChoice] = useState('cancel')
  const choices = [
    { value: 'cancel', label: 'Cancel all of the leave', hint: 'The whole leave is cancelled' },
    { value: 'keep', label: 'Keep the other days', hint: `The leave stays on record; ${name} works this shift and stays off the rest` },
  ]
  return (
    <form onSubmit={e => { e.preventDefault(); onRestore(choice === 'cancel') }} data-testid="leave-choice">
      <fieldset className="px-3 py-2">
        <legend className="pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{heading}</legend>
        {choices.map(c => (
          <label key={c.value} className="flex min-h-[44px] cursor-pointer items-start gap-2.5 py-1.5 text-sm md:min-h-0">
            <input type="radio" name="leave-choice" value={c.value} checked={choice === c.value} onChange={() => setChoice(c.value)} className="mt-[3px] h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]" />
            <span><span className="font-medium text-ink">{c.label}</span><span className="block text-xs text-ink-muted">{c.hint}</span></span>
          </label>
        ))}
      </fieldset>
      <SheetFooter actionLabel="Restore" actionType="submit" onBack={onBack} />
    </form>
  )
}

// What the absent doctor's reason says now, for "Change why … is off".
function absenceReasonText(entry, activeLeave) {
  const r = entry?.vacated_reason
  if (r === 'leave') {
    if (!activeLeave) return entry.vacated_leave_request_id ? 'leave (since cancelled)' : 'leave'
    return (LEAVE_TYPE_LABELS[activeLeave.leave_type] || 'leave').toLowerCase()
  }
  return { swap: 'swap', no_show: 'no-show', other: 'other reason' }[r] || 'not recorded'
}

// "Move <locum> to another shift": a day of the month and one of its shifts.
function MoveCoverForm({ entry, shiftCode, who, shiftsForDate, onSave, onBack }) {
  const [date, setDate] = useState(entry.date)
  const [code, setCode] = useState('')
  const options = shiftsForDate(date)
    .filter(o => !(date === entry.date && o.code === shiftCode))
    .map(o => ({ value: o.code, label: o.label }))
  return (
    <div data-testid="move-cover-form">
    <div className="space-y-3 p-3">
      <p className="text-sm text-ink">Move {who} to:</p>
      <DateFieldButton id="move-cover-date" label="Day" fullWidth value={date} onChange={v => { if (v) { setDate(v); setCode('') } }} />
      <SelectMenu id="move-cover-shift" value={code} onChange={setCode} options={options} placeholder="Choose a shift…" />
      <p className="text-xs text-ink-muted">This shift reopens as [ ], with the absent doctor still struck through.</p>
    </div>
      <SheetFooter actionLabel="Move" actionDisabled={!code} onAction={() => onSave({ date, code })} onBack={onBack} />
    </div>
  )
}

// "Move <doctor> to another shift": a day from the roster's month (a strip,
// starting on the shift's own day), one of that day's shifts with who is
// on it, and what becomes of the slot left behind. `occupants(date, code)`
// names who is on a shift; `warnings(date, code)` the rule checks
// (rest after a night, leave), shown as notes, never blocking.
function MoveForm({ entry, shiftCode, who, monthStart, monthEnd, shiftsForDate, occupants, warnings, onSave, onBack }) {
  const [date, setDate] = useState(entry.date)
  const [code, setCode] = useState('')
  const [leave, setLeave] = useState('close')
  const days = monthStart && monthEnd ? dayList(monthStart, monthEnd) : [entry.date]
  const shifts = shiftsForDate(date).filter(o => !(date === entry.date && o.code === shiftCode))
  const notes = code ? warnings(date, code) : []
  return (
    <div data-testid="move-form">
    <div className="space-y-2 p-3">
      <p className="text-xs font-semibold text-ink-muted">Day</p>
      <DayStrip days={days} value={date} scrollTo={entry.date} onChange={d => { setDate(d); setCode('') }} />
      <p className="pt-1 text-xs font-semibold text-ink-muted">Shift on {shortDate(date)}</p>
      <div className="overflow-hidden rounded-lg border border-slate-line" role="radiogroup" aria-label="Shift">
        {shifts.length === 0 && <p className="px-3 py-2 text-sm text-ink-muted">No other shift that day.</p>}
        {shifts.map(o => (
          <label key={o.code} className={`flex cursor-pointer items-center gap-2 border-t border-slate-line px-3 py-2 text-sm first:border-t-0 ${code === o.code ? 'bg-accent-tint' : 'hover:bg-canvas-sunken'}`}>
            <input type="radio" name="move-shift" checked={code === o.code} onChange={() => setCode(o.code)} className="h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]" />
            <span className="w-24 flex-shrink-0 font-medium text-ink">{o.label}</span>
            <span className="min-w-0 truncate text-xs text-ink-muted">{occupants(date, o.code) || 'Nobody yet'}</span>
          </label>
        ))}
      </div>
      {notes.map(n => <p key={n} className="rounded bg-flagAmber-bg px-2 py-1 text-xs text-flagAmber">{n}</p>)}
      <p className="pt-1 text-xs font-semibold text-ink-muted">The slot {who} leaves ({shortDate(entry.date)}, {labelForShiftCode(shiftCode)})</p>
      <div role="radiogroup" aria-label="The slot left behind">
        {[
          { value: 'close', label: 'Close it', hint: 'No one replaces them; the shift runs one short' },
          { value: 'fill', label: 'Fill it with someone', hint: 'Pick a doctor or locum next' },
          { value: 'advertise', label: 'Advertise for a locum', hint: 'Opens a [ ] slot and offers it to locums' },
          { value: 'open', label: "Open slot, don't advertise", hint: 'Opens a [ ] slot to fill later' },
        ].map(c => (
          <label key={c.value} className="flex cursor-pointer items-start gap-2 py-1.5 text-sm">
            <input type="radio" name="move-leave" checked={leave === c.value} onChange={() => setLeave(c.value)} className="mt-[3px] h-4 w-4 flex-shrink-0 accent-[rgb(var(--color-accent))]" />
            <span><span className="font-medium text-ink">{c.label}</span><span className="block text-xs text-ink-muted">{c.hint}</span></span>
          </label>
        ))}
      </div>
    </div>
      <SheetFooter actionLabel={leave === 'fill' ? 'Next' : 'Move'} actionDisabled={!code} onAction={() => onSave({ date, code, leave })} onBack={onBack} />
    </div>
  )
}

// "Change why <name> is off": the reason recorded when they came off the
// shift. Moving off an active leave asks whether to cancel that leave too.
const REASON_CHOICES = [
  { value: 'sick', label: 'Sick leave' },
  { value: 'leave', label: 'Other leave' },
  { value: 'swap', label: 'Swap', hint: 'They moved to another shift' },
  { value: 'no_show', label: 'No-show' },
  { value: 'other', label: 'Other reason' },
]
function currentReasonChoice(entry, activeLeave) {
  if (entry.vacated_reason === 'leave') return activeLeave?.leave_type === 'sick' ? 'sick' : activeLeave ? 'leave' : ''
  return entry.vacated_reason || ''
}
function ReasonForm({ entry, name, activeLeave, onSave, onBack }) {
  const [reason, setReason] = useState(() => currentReasonChoice(entry, activeLeave))
  const [leaveType, setLeaveType] = useState(activeLeave && activeLeave.leave_type !== 'sick' ? activeLeave.leave_type : 'family_responsibility')
  const [note, setNote] = useState('')
  const [cancelLeave, setCancelLeave] = useState(false)
  const toLeave = reason === 'sick' || reason === 'leave'
  const canSave = Boolean(reason) && (reason !== 'other' || note.trim().length > 0)
  return (
    <form
      data-testid="reason-form"
      onSubmit={e => { e.preventDefault(); if (canSave) onSave({ reason, leaveType, note, cancelLeave: !toLeave && cancelLeave }) }}
    >
      <div className="space-y-3 p-3">
      <fieldset>
        <legend className="mb-1 text-sm text-ink">Why is {name} off this shift?</legend>
        {REASON_CHOICES.map(c => (
          <label key={c.value} className="flex min-h-[40px] items-start gap-2.5 py-1 text-sm md:min-h-0">
            <input type="radio" name="absence-reason" value={c.value} checked={reason === c.value} onChange={() => setReason(c.value)} className="mt-[3px] h-4 w-4 accent-[rgb(var(--color-accent))]" />
            <span className="flex flex-col"><span className="font-medium text-ink">{c.label}</span>{c.hint && <span className="text-xs text-ink-muted">{c.hint}</span>}</span>
          </label>
        ))}
      </fieldset>
      {reason === 'leave' && (
        <div>
          <label htmlFor="reason-leave-type" className="label-text">Leave type</label>
          <SelectMenu id="reason-leave-type" value={leaveType} onChange={setLeaveType} options={VACANCY_LEAVE_TYPE_OPTIONS} />
        </div>
      )}
      {toLeave && !activeLeave && <p className="text-xs text-ink-muted">One day of leave is captured for {name} on this date, approved straight away.</p>}
      {!toLeave && (
        <div>
          <label htmlFor="reason-note" className="label-text">Note{reason === 'other' ? ' (required)' : ''}</label>
          <textarea id="reason-note" rows={2} value={note} onChange={e => setNote(e.target.value)} className="input-field w-full" placeholder="Optional — admins only…" />
        </div>
      )}
      {!toLeave && activeLeave && (
        <label className="flex items-start gap-2 text-sm text-ink">
          <input type="checkbox" checked={cancelLeave} onChange={e => setCancelLeave(e.target.checked)} className="mt-[3px] h-4 w-4 accent-[rgb(var(--color-accent))]" />
          <span>Also cancel {possessive(name)} {(LEAVE_TYPE_LABELS[activeLeave.leave_type] || 'leave').toLowerCase()}</span>
        </label>
      )}
      </div>
      <SheetFooter actionLabel="Save" actionType="submit" actionDisabled={!canSave} onBack={onBack} />
    </form>
  )
}

// The menu's header: who, in the roster's own cell style (a doctor's colour
// as the left border; a locum or open slot dashed, as on the grid), with
// the close button on that row; the date and shift on the line under it.
const WHO_STYLE = {
  doctor: 'rounded-sm border border-slate-line border-l-[3px] bg-canvas-raised text-ink',
  locum: 'rounded border border-dashed border-flagAmber bg-flagAmber-bg text-flagAmber',
  open: 'rounded border border-dashed border-flagRed bg-canvas-raised text-flagRed',
  add: 'rounded border border-dashed border-accent/70 bg-canvas-raised text-accent-dark',
}
function MenuHeader({ who, action = null, sub, onClose }) {
  const swatch = useSwatch()
  return (
    <div className="grid flex-shrink-0 gap-1.5 border-b border-slate-line px-3 pb-2.5 pt-2" data-testid="shift-menu-header">
      {/* The name and the close button share the top row, centred on each
          other; the date and shift sit under them. */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <span
          className={`inline-flex min-w-0 flex-shrink-0 max-w-[60%] items-center px-2 py-0.5 text-[15px] font-semibold ${WHO_STYLE[who.kind]}`}
          style={who.kind === 'doctor' && who.color ? { borderLeftColor: swatch.stroke(who.color) } : undefined}
          data-testid="shift-menu-who"
        >
          <span className="truncate">{who.text}</span>
        </span>
        {/* What is being done to them, on every step after the first menu,
            so the action stays in view while its choices are made. */}
        {action && <span className="min-w-0 flex-1 truncate text-[15px] font-bold text-accent-dark" data-testid="shift-menu-action">{action}</span>}
        <button type="button" onClick={onClose} aria-label="Close" className="btn-close -my-1 -mr-1 h-8 w-8 flex-shrink-0 text-ink-muted">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-muted">{sub}</span>
    </div>
  )
}

// The panel from md up: the sheet's card, placed beside the cell.
function AnchoredPanel({ anchorRect, title, header, onClose, children }) {
  const ref = useRef(null)
  useDismissablePopover(true, onClose, ref)
  const width = 320
  const anchored = anchorRect ? computeAnchoredPosition(anchorRect, width, { maxHeight: 520 }) : { left: 16, top: 80 }
  // Beside the cell where it fits; otherwise slid up (or down) until the
  // whole panel is on screen. It used to keep its anchored edge and run off
  // the bottom of the window when a step grew taller than the room under
  // the cell (Swap's list), with no way to move it. Never taller than the
  // window; what doesn't fit scrolls inside. Re-measured on every render,
  // since each step of the menu is a different height.
  const [top, setTop] = useState(null)
  const EDGE = 12
  useLayoutEffect(() => {
    const place = () => {
      const vh = window.innerHeight
      const height = Math.min(ref.current?.offsetHeight || 0, vh - 2 * EDGE)
      const wanted = anchored.top != null ? anchored.top : vh - anchored.bottom - height
      const next = Math.max(EDGE, Math.min(wanted, vh - EDGE - height))
      setTop(t => (t === next ? t : next))
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  })
  const style = {
    left: anchored.left,
    top: top ?? (anchored.top != null ? anchored.top : EDGE),
    maxHeight: `calc(100vh - ${2 * EDGE}px)`,
  }
  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-modal="false"
      aria-label={title}
      style={{ ...style, width }}
      className="card fixed z-50 flex flex-col border-edge p-2 shadow-raised"
    >
      {header}
      <div className="min-h-0 overflow-y-auto">{children}</div>
    </div>,
    document.body
  )
}

export default function ShiftMenu({
  entry, date, shiftCode, rosterStatus, anchorRect = null,
  entries, profiles, displayNames, leaveByProfile = {}, locums = [], contacts = [], adminId,
  nameOf, hasOpenAdvert = false, shiftType = null,
  // Doctors on approved leave who could still work this shift as a locum:
  // [{ profile, leaveType }]. onOpenSlot(mode): a new open slot on an
  // "Add to this shift" cell ('advertise' | 'open').
  onLeaveProfiles = [], onOpenSlot,
  onVacancy, onAssign, onRemoveEntry, onRemoveLocum, onAddCover, onRemoveSlot, onAdvertise, onUnadvertise, onReinstate, onNewLocum, onChangeTimes, onSwap,
  // For Swap: the shift code of any entry, the month's first/last day and
  // whether a doctor is on approved leave on a date.
  shiftCodeOf, monthStart, monthEnd, isOnLeave,
  // The leave behind this shift's absence (CancelLeaveModal's shape), when
  // there is any: offered as "Cancel …'s leave", for leave recorded in error.
  cancelLeaveRequest = null, onCancelLeave, onChangeLeaveDates,
  // The doctor holds this shift while on approved leave and is working it
  // as a locum: onWorkAsLocum(entry) keeps the leave and re-marks the shift.
  onWorkAsLocum,
  // The cover on a shift a doctor came off: take it off (reopen / close),
  // move it to another shift, or change why the doctor is off.
  // shiftsForDate(date) -> [{ code, label }] for that day's columns.
  onRemoveCover, onMoveCover, onChangeReason, shiftsForDate = () => [],
  // { exists } when a late arrival can be logged against this shift (see
  // the page's lateOptionFor), else null.
  lateArrival = null, onLateArrival,
  // Rearranging (not absences): Move to another shift and Remove from this
  // shift. occupants(date, code) / moveWarnings(date, code) feed the Move
  // picker (see MoveForm).
  onMove, onRemoveFromShift, occupants = () => '', moveWarnings = () => [],
  onClose,
}) {
  const wide = useIsDesktop(768)
  const kind = shiftMenuKind(entry, rosterStatus)
  const [step, setStep] = useState(null) // null | 'pick' | 'pick-cover' | 'confirm-*' | 'leave'
  const [search, setSearch] = useState('')
  // A doctor on leave who holds the shift: the menu opens folded into its
  // sections, and this is the one opened (its title), or null.
  const [section, setSection] = useState(null)
  const [addingLocum, setAddingLocum] = useState(false)
  // Put back from Replace (over the cover) rather than on an empty slot.
  const [putBackOver, setPutBackOver] = useState(false)
  // Move → "Fill it with someone": the chosen day and shift, while the
  // picker for the slot left behind is open.
  const [moveTarget, setMoveTarget] = useState(null)
  // The action waiting on its "Yes": { question, note, confirmLabel, danger,
  // action, run }. Every write goes through it (see ask below).
  const [pending, setPending] = useState(null)

  const vacatedName = entry?.vacated_profile_id ? nameOf(entry.vacated_profile_id) : null
  const holder = entry?.profile_id && !entry.is_locum ? nameOf(entry.profile_id) : null
  const locumName = entry?.is_locum ? locumDisplayName(entry.locum_name) : ''
  const reasonText = entry?.vacated_reason ? REASON_LABELS[entry.vacated_reason] || entry.vacated_reason : null
  // Someone (a doctor or a named locum) covering a doctor taken off this shift.
  const covered = Boolean(entry?.vacated_profile_id && (holder || locumName))
  const coverLabel = holder || (locumName ? `${locumName} (locum)` : '')

  const what = kind === 'add' ? 'Add to shift'
    : kind === 'no-cover' ? `${vacatedName || 'Doctor'} — no cover`
    : kind === 'locum' ? `${locumName || 'Locum'} (locum)`
    : kind === 'slot' || kind === 'slot-vacated' ? 'Open locum slot'
    : holder || 'Doctor'
  const timesNow = adjustedTimesLabel(entry)
  const title = `${what} · ${shortDate(date)} · ${labelForShiftCode(shiftCode)}${vacatedName && kind !== 'no-cover' ? ` · covering ${vacatedName} (${reasonText})` : ''}`
  // The header's top row: who this is, as the grid draws them.
  const colorOf = id => (profiles || []).find(p => p.id === id)?.color_code || '#4A90D9'
  const who = kind === 'add' ? { kind: 'add', text: 'Add to this shift' }
    : kind === 'no-cover' ? { kind: 'doctor', text: vacatedName || 'Doctor', color: colorOf(entry?.vacated_profile_id) }
    : kind === 'locum' ? { kind: 'locum', text: `[${locumName || 'Locum'}]` }
    : kind === 'slot' || kind === 'slot-vacated' ? { kind: 'open', text: 'Open locum slot' }
    : { kind: 'doctor', text: holder || 'Doctor', color: colorOf(entry?.profile_id) }
  const sub = `${shortDate(date)} · ${labelForShiftCode(shiftCode)}${kind === 'no-cover' ? ' · no cover' : vacatedName ? ` · covering ${vacatedName} (${reasonText})` : ''}`

  const close = () => onClose()

  // Every action ends on one confirm step: a sentence naming who and which
  // shift, then Yes / Back. `run` is the write; it happens on Yes only.
  const shiftText = `${shortDate(date)} ${labelForShiftCode(shiftCode)}`
  const shiftTextOf = (d, c) => `${shortDate(d)} ${labelForShiftCode(c)}`
  const ask = (question, confirmLabel, run, { note = null, danger = false, action = null } = {}) =>
    setPending({ question, confirmLabel, run, note, danger, action })
  const coverName = cover => (cover.kind === 'doctor' ? nameOf(cover.id) || 'this doctor' : cover.name || 'this locum')
  const SLOT_NOTES = {
    close: 'The slot left behind is closed; the shift runs one short.',
    advertise: 'The slot left behind opens as [ ] and is advertised to locums.',
    open: 'The slot left behind opens as [ ], to fill later.',
  }
  // The action named beside the name in the header, on every step after
  // the first menu.
  const pickAction = kind === 'locum' && !covered ? 'Change cover' : holder || locumName ? 'Replace with' : 'Add'
  const stepAction = {
    move: 'Move to', 'move-fill': 'Move to', 'move-cover': 'Move to', swap: 'Swap with',
    pick: pickAction, 'pick-cover': 'Replace with', replace: 'Replace with',
    remove: 'Remove from', 'remove-cover': 'Remove from', 'confirm-remove': 'Remove from', 'confirm-slot': 'Remove from',
    times: 'Adjust times', reason: 'Change reason', leave: 'Restore to',
  }[step] || null
  const action = pending?.action || stepAction
  const header = <MenuHeader who={who} action={action} sub={sub} onClose={close} />
  const fromPicker = step === 'pick' || step === 'pick-cover' || step === 'move-fill'

  // Move → fill: who takes the slot the doctor leaves.
  if (!pending && step === 'move-fill' && moveTarget) {
    const fill = cover => onMove(entry, { ...moveTarget, leave: 'fill', cover })
    // A doctor on leave was already asked about in the picker: no second ask.
    const done = (cover, opts) => (opts?.confirmed ? (fill(cover), close()) : ask(
      `Move ${holder} from ${shiftText} to ${shiftTextOf(moveTarget.date, moveTarget.code)}?`, 'Yes, move',
      () => fill(cover),
      { note: `${coverName(cover)} takes the slot left behind.` },
    ))
    return (
      <DoctorDropdown
        profiles={profiles.filter(p => p.id !== entry.profile_id)}
        displayNames={displayNames}
        search={search}
        onSearchChange={setSearch}
        onSelect={id => done({ kind: 'doctor', id })}
        locums={locums}
        contacts={contacts}
        onLeaveProfiles={onLeaveProfiles.filter(o => o.profile.id !== entry.profile_id)}
        onSelectCover={done}
        onNewLocum={null}
        onRemove={null}
        onBack={() => setStep('move')}
        cancelLabel="Back"
        header={header}
        onClose={close}
        date={date}
        shiftCode={labelForShiftCode(shiftCode)}
      />
    )
  }

  // The picker inside Replace / Fill: the existing list, with no remove.
  if (!pending && (step === 'pick' || step === 'pick-cover')) {
    const mode = step === 'pick-cover' ? 'replace' : null
    const apply = cover => { if (mode) onAddCover(entry, 'replace', cover); else onAssign(cover, entry) }
    const handleCover = (cover, opts) => {
      // A doctor on leave was already asked about in the picker: no second ask.
      if (opts?.confirmed) { apply(cover); close(); return }
      const n = coverName(cover)
      const off = mode ? null : holder || locumName
      ask(
        mode ? `Add ${n} to ${shiftText}, covering ${vacatedName}?`
          : off ? `Replace ${off} with ${n} on ${shiftText}?`
          : `Add ${n} to ${shiftText}?`,
        off ? 'Yes, replace' : 'Yes, add',
        () => apply(cover),
      )
    }
    const handleDoctor = id => handleCover({ kind: 'doctor', id })
    if (addingLocum) {
      return (
        <NewLocumModal
          adminId={adminId}
          onDone={cover => { apply(cover); close() }}
          onClose={() => setAddingLocum(false)}
        />
      )
    }
    return (
      <DoctorDropdown
        // Never the doctor already on the shift: they can't replace themselves.
        profiles={entry?.profile_id ? profiles.filter(p => p.id !== entry.profile_id) : profiles}
        displayNames={displayNames}
        search={search}
        onSearchChange={setSearch}
        onSelect={handleDoctor}
        locums={locums}
        contacts={contacts}
        onLeaveProfiles={onLeaveProfiles}
        onSelectCover={handleCover}
        onNewLocum={() => { if (onNewLocum) { onNewLocum(entry, mode); close() } else setAddingLocum(true) }}
        onRemove={null}
        onBack={() => setStep(null)}
        cancelLabel="Back"
        header={header}
        onClose={close}
        date={date}
        shiftCode={labelForShiftCode(shiftCode)}
      />
    )
  }

  let body
  if (step === 'confirm-remove') {
    const name = holder || (locumName ? `${locumName} (locum)` : 'this slot')
    body = (
      <Confirm
        question={kind === 'locum' && entry.vacated_profile_id
          ? `Remove ${locumName} from this shift? The slot opens again as [ ] and ${vacatedName} stays struck through.`
          : `Remove ${name} from ${shortDate(date)} ${labelForShiftCode(shiftCode)}?`}
        confirmLabel="Yes, remove"
        danger
        onConfirm={() => { (kind === 'locum' ? onRemoveLocum : onRemoveEntry)(entry); close() }}
        onBack={() => setStep(null)}
      />
    )
  } else if (step === 'confirm-slot') {
    body = (
      <Confirm
        question={`Remove the locum slot? ${vacatedName} stays struck through and the shift runs short.${hasOpenAdvert ? ' The advert is stopped.' : ''}`}
        confirmLabel="Yes, remove"
        danger
        onConfirm={() => { onRemoveSlot(entry); close() }}
        onBack={() => setStep(null)}
      />
    )
  } else if (step === 'leave') {
    const linked = describeLinkedLeave({ entry, leaveByProfile })
    body = (
      <LeaveChoice
        heading={linked ? `${linked.type.charAt(0).toUpperCase()}${linked.type.slice(1)}, ${linked.dates}` : 'Their leave'}
        name={vacatedName}
        onRestore={cancelLeave => { onReinstate(entry, { cancelLeave, overCover: putBackOver }); close() }}
        onBack={() => setStep(null)}
      />
    )
  } else if (step === 'replace' || step === 'remove-cover') {
    const covering = coverLabel
    const overBlocker = reinstateBlocker({ entry, entries, nameOf, overCover: true })
    const choices = step === 'replace'
      ? [
          {
            value: 'put-back-over', label: `Restore ${vacatedName}`,
            hint: overBlocker || `${covering} comes off; ${vacatedName} works the shift`, disabled: Boolean(overBlocker),
          },
          { value: 'pick', label: 'Another doctor or locum', hint: `Pick who covers instead of ${covering}` },
        ]
      : [
          { value: 'advertise', label: 'Reopen the slot and advertise it', hint: 'An open [ ] slot, offered to locums' },
          { value: 'open', label: "Reopen the slot, don't advertise", hint: 'An open [ ] slot, filled later by hand' },
          { value: 'close', label: 'Close the shift', hint: `No slot; the shift runs short and ${vacatedName} stays struck through`, danger: true },
        ]
    body = (
      <Options
        groups={[{ choices }]}
        closeLabel="Back"
        onClose={() => setStep(null)}
        onContinue={chosen => {
          if (chosen.value === 'pick') { setStep('pick'); return }
          if (chosen.value === 'put-back-over') {
            const linked = describeLinkedLeave({ entry, leaveByProfile })
            if (cancelLeaveRequest && linked?.multiDay) { setPutBackOver(true); setStep('leave'); return }
            ask(`Restore ${vacatedName} to ${shiftText}?`, 'Yes, restore',
              () => onReinstate(entry, { cancelLeave: Boolean(cancelLeaveRequest), overCover: true }),
              { note: `${covering} comes off the shift.`, action: 'Restore to' })
            return
          }
          ask(`Remove ${covering} from ${shiftText}?`, 'Yes, remove', () => onRemoveCover(entry, chosen.value), {
            danger: true,
            note: { advertise: 'The slot reopens as [ ] and is advertised to locums.', open: 'The slot reopens as [ ], to fill later.', close: `The shift runs short; ${vacatedName} stays struck through.` }[chosen.value],
          })
        }}
      />
    )
  } else if (step === 'move') {
    body = (
      <MoveForm
        entry={entry}
        shiftCode={shiftCode}
        who={holder}
        monthStart={monthStart}
        monthEnd={monthEnd}
        shiftsForDate={shiftsForDate}
        occupants={occupants}
        warnings={(d, c) => moveWarnings(entry, d, c)}
        onBack={() => setStep(null)}
        onSave={({ date: targetDate, code, leave }) => {
          if (leave === 'fill') { setMoveTarget({ date: targetDate, code }); setStep('move-fill'); return }
          ask(`Move ${holder} from ${shiftText} to ${shiftTextOf(targetDate, code)}?`, 'Yes, move',
            () => onMove(entry, { date: targetDate, code, leave }), { note: SLOT_NOTES[leave] })
        }}
      />
    )
  } else if (step === 'remove') {
    body = (
      <Options
        groups={[{ title: `Remove ${holder} — a reshuffle, not an absence`, choices: [
          { value: 'advertise', label: 'Advertise for a locum', hint: 'Opens a [ ] slot and offers it to locums' },
          { value: 'open', label: "Open slot, don't advertise", hint: 'Opens a [ ] slot to fill later' },
          { value: 'close', label: 'Close the slot', hint: 'Nobody replaces them; the shift runs one short', danger: true },
        ] }]}
        closeLabel="Back"
        onClose={() => setStep(null)}
        onContinue={chosen => ask(`Remove ${holder} from ${shiftText}?`, 'Yes, remove',
          () => onRemoveFromShift(entry, chosen.value), { danger: true, note: SLOT_NOTES[chosen.value] })}
      />
    )
  } else if (step === 'move-cover') {
    body = <MoveCoverForm entry={entry} shiftCode={shiftCode} who={coverLabel} shiftsForDate={shiftsForDate} onBack={() => setStep(null)} onSave={target => ask(`Move ${coverLabel} from ${shiftText} to ${shiftTextOf(target.date, target.code)}?`, 'Yes, move',
      () => onMoveCover(entry, target), { note: 'This slot reopens as [ ].' })} />
  } else if (step === 'reason') {
    body = (
      <ReasonForm
        entry={entry}
        name={vacatedName}
        activeLeave={cancelLeaveRequest}
        onBack={() => setStep(null)}
        onSave={opts => ask(
          `Change why ${vacatedName} is off ${shiftText} to ${(REASON_CHOICES.find(c => c.value === opts.reason)?.label || 'another reason').toLowerCase()}?`,
          'Yes, save', () => onChangeReason(entry, opts))}
      />
    )
  } else if (step === 'swap') {
    body = (
      <SwapPicker
        entry={entry}
        shiftCode={shiftCode}
        entries={entries}
        shiftCodeOf={shiftCodeOf}
        nameOf={nameOf}
        isOnLeave={isOnLeave}
        monthStart={monthStart}
        monthEnd={monthEnd}
        onConfirm={(other, otherCode) => ask(
          `Swap ${holder} (${shiftText}) with ${nameOf(other.profile_id) || 'this doctor'} (${shiftTextOf(other.date, otherCode)})?`,
          'Yes, swap', () => onSwap(entry, other, otherCode))}
        onBack={() => setStep(null)}
      />
    )
  } else if (step === 'times') {
    body = (
      <ShiftTimesForm
        entry={entry}
        shiftType={shiftType}
        holder={holder || (locumName ? `${locumName} (locum)` : 'they')}
        onSave={({ start, end }) => {
          const whoTimes = holder || locumName || 'this shift'
          ask(start && end ? `Change ${possessive(whoTimes)} times on ${shiftText} to ${start}–${end}?` : `Return ${whoTimes} to the standard times on ${shiftText}?`,
            'Yes, save', () => onChangeTimes(entry, { start, end }))
        }}
        onBack={() => setStep(null)}
      />
    )
  } else {
    const blocker = entry?.vacated_profile_id ? reinstateBlocker({ entry, entries, nameOf }) : null
    const linkedLeave = describeLinkedLeave({ entry, leaveByProfile })
    // The doctor taken off this shift, whatever now covers it: why they are
    // off (changeable — "sick leave" recorded in error that was really a
    // swap), their leave, and — when nobody covers the shift — Put back.
    // With a cover, restoring them is Replace → "Restore <name>".
    const absentGroup = entry?.vacated_profile_id && {
      title: `The absent doctor (${vacatedName})`,
      choices: [
        !covered && {
          value: 'put-back',
          label: `Restore ${vacatedName} to this shift`,
          hint: blocker || (linkedLeave && cancelLeaveRequest
            ? (linkedLeave.multiDay ? `Their ${linkedLeave.type} runs ${linkedLeave.dates}; you choose what happens to it` : `Their ${linkedLeave.type} for that day is cancelled too`)
            : 'Restores them and clears the absence'),
          disabled: Boolean(blocker),
        },
        onChangeReason && {
          value: 'reason',
          label: `Change why ${vacatedName} is off`,
          hint: `Now: ${absenceReasonText(entry, cancelLeaveRequest)}`,
        },
        cancelLeaveRequest && onCancelLeave && {
          value: 'cancel-leave',
          label: `Cancel ${possessive(vacatedName)} ${(LEAVE_TYPE_LABELS[cancelLeaveRequest.leave_type] || 'leave').toLowerCase()}`,
          hint: 'If it was recorded in error. You choose what happens to the shift.',
        },
      ].filter(Boolean),
    }
    const swapChoice = onSwap && holder && {
      value: 'swap', label: 'Swap with another doctor', hint: 'Each takes the other\'s shift — this day or another',
    }
    const timesChoice = {
      value: 'times',
      label: timesNow ? `Adjust start and/or end times (now ${timesNow})` : 'Adjust start and/or end times',
      hint: timesNow ? 'Set different hours, or return to the standard times' : 'They worked different hours to the standard shift',
    }
    // Not a roster edit: it opens the late-arrival form, and nothing here
    // joins the undo batches or the change log.
    const lateGroup = lateArrival && onLateArrival && {
      title: 'Attendance',
      choices: [{
        value: 'late',
        label: lateArrival.exists ? 'Edit late arrival' : 'Log late arrival',
        hint: lateArrival.exists ? 'Correct or delete the record for this shift' : 'Record the time they arrived',
      }],
    }
    // Whoever covers a doctor taken off this shift.
    const coverGroup = covered && {
      title: `The cover (${coverLabel})`,
      choices: [
        { value: 'replace', label: `Replace ${coverLabel}`, hint: `Restore ${vacatedName}, or pick someone else` },
        onRemoveCover && { value: 'remove-cover', label: `Remove ${coverLabel}`, hint: 'Reopen the slot, or close the shift' },
        entry.is_locum && onMoveCover && { value: 'move-cover', label: `Move ${coverLabel} to another shift`, hint: 'This slot reopens as [ ]' },
        holder && swapChoice,
        timesChoice,
      ].filter(Boolean),
    }
    // Rearranging a doctor's shift (never an absence: nobody is struck
    // through; the moved or changed name gets the hand-edit marker).
    const rearrangeGroup = holder && {
      title: 'Move, swap, replace, remove',
      choices: [
        onMove && { value: 'move', label: 'Move to another shift', hint: `To another time or day. Nobody takes ${possessive(holder)} place unless you choose` },
        swapChoice,
        { value: 'pick', label: 'Replace with someone else', hint: `Someone else works this shift; ${holder} comes off it` },
        onRemoveFromShift && { value: 'remove', label: 'Remove from this shift', hint: 'A reshuffle, not an absence: close the slot or open it to a locum' },
      ].filter(Boolean),
    }
    const timesGroup = {
      title: lateGroup ? 'Adjust times and attendance' : 'Adjust times',
      choices: [timesChoice, ...(lateGroup ? lateGroup.choices : [])],
    }
    const advertChoice = hasOpenAdvert
      ? { value: 'unadvertise', label: 'Stop advertising', hint: 'The advert is set to cancelled; the slot stays open' }
      : { value: 'advertise', label: 'Advertise to locums', hint: 'Locums with an account can claim it' }

    // Change dates is offered on a struck-through name too (the doctor is
    // back early, or part of the leave moved); Cancel only where the doctor
    // still holds the shift (a struck name has Put back for that).
    const cancelLeaveGroup = cancelLeaveRequest && {
      title: 'Adjust leave',
      choices: [
        // On leave but working this shift: say so, rather than cancel or
        // change the leave. The name is no longer struck through.
        !entry?.vacated_profile_id && holder && onWorkAsLocum && {
          value: 'work-as-locum',
          label: 'Keep leave, capture a locum shift',
          hint: `The leave stays as it is. Shown as a locum, [${holder.split(' ').pop()}]; these hours don't count towards their contract.`,
        },
        onChangeLeaveDates && {
          value: 'change-leave',
          label: 'Change leave dates',
          hint: 'End it early, start it later, or take days out of the middle',
        },
        !entry?.vacated_profile_id && onCancelLeave && {
          value: 'cancel-leave',
          label: 'Cancel leave',
          hint: 'Only the leave, if it was recorded in error. The shift stays as it is.',
        },
      ].filter(Boolean),
    }
    // The doctor still holds this shift while on approved leave.
    const onLeaveHolder = Boolean(cancelLeaveRequest && !entry?.vacated_profile_id)
    const baseGroups = {
      add: [{ choices: [
        { value: 'pick', label: 'Add a doctor or locum', hint: 'Pick who works this shift' },
        // The same two ways to open a slot as a shift with no cover has.
        onOpenSlot && { value: 'add-advertise', label: 'Advertise for a locum', hint: 'Opens a [ ] slot and offers it to locums' },
        onOpenSlot && { value: 'add-open', label: "Open slot, don't advertise", hint: 'Opens a [ ] slot to fill later' },
      ].filter(Boolean) }],
      vacancy: covered ? [coverGroup, lateGroup, absentGroup] : [
        rearrangeGroup,
        // Mark absent sits last, under the times and attendance choices.
        // (Not for a doctor already on leave: there is nothing to mark.)
        { title: 'Adjust times and attendance', choices: [
          ...timesGroup.choices,
          !onLeaveHolder && { value: 'vacancy', label: 'Mark absent', hint: 'Sick, on leave, no-show… Struck through, with cover' },
        ].filter(Boolean) },
      ],
      'draft-doctor': covered ? [coverGroup, absentGroup] : [rearrangeGroup, timesGroup],
      'slot-vacated': [
        { title: 'The locum slot', choices: [
          { value: 'pick', label: 'Fill with a doctor or locum', hint: `${vacatedName} stays struck through beside them` },
          advertChoice,
        ] },
        { choices: [{ value: 'confirm-slot', label: 'Remove the locum slot', hint: `${vacatedName} stays struck through; the shift runs short`, danger: true }] },
        absentGroup,
      ],
      slot: [
        { choices: [{ value: 'pick', label: 'Fill with a doctor or locum', hint: 'Pick who works this shift' }, advertChoice] },
        { choices: [{ value: 'confirm-remove', label: 'Remove this slot', hint: 'The empty slot is deleted; nothing else changes', danger: true }] },
      ],
      locum: covered ? [coverGroup, lateGroup, absentGroup] : [
        { choices: [{ value: 'pick', label: 'Change cover', hint: 'Pick someone else for this shift' }, timesChoice] },
        { choices: [{ value: 'confirm-remove', label: `Remove ${locumName}`, danger: true, hint: 'The shift is left empty' }] },
        lateGroup,
      ],
      'no-cover': [
        { title: 'Add cover', choices: [
          { value: 'pick-cover', label: 'Replace now', hint: 'A doctor or locum takes the shift' },
          { value: 'add-advertise', label: 'Advertise for a locum', hint: 'Opens a [ ] slot and offers it to locums' },
          { value: 'add-open', label: "Open slot, don't advertise", hint: 'Opens a [ ] slot to fill later' },
        ] },
        absentGroup,
      ],
    }[kind]
    // A doctor on leave who still holds the shift: the leave comes first,
    // since that is what the admin has come to sort out. Otherwise last.
    const leaveFirst = onLeaveHolder
    const groups = (kind === 'add' || kind === 'slot' ? baseGroups : leaveFirst ? [cancelLeaveGroup, ...baseGroups] : [...baseGroups, cancelLeaveGroup])
      .filter(g => g && g.choices.length > 0)

    const run = chosen => {
      switch (chosen.value) {
        case 'pick': case 'pick-cover': case 'confirm-remove': case 'confirm-slot': case 'times': case 'swap':
        case 'replace': case 'remove-cover': case 'move-cover': case 'reason': case 'move': case 'remove':
          setStep(chosen.value); break
        case 'vacancy': onVacancy(entry); close(); break
        case 'late': onLateArrival(entry); close(); break
        case 'cancel-leave': onCancelLeave(cancelLeaveRequest); close(); break
        case 'change-leave': onChangeLeaveDates(cancelLeaveRequest); close(); break
        case 'work-as-locum': ask(`Keep ${possessive(holder)} leave and show ${shiftText} as a locum shift?`, 'Yes, save', () => onWorkAsLocum(entry), { action: 'Locum shift' }); break
        case 'advertise': ask(`Advertise the open slot on ${shiftText} to locums?`, 'Yes, advertise', () => onAdvertise(entry), { action: 'Advertise' }); break
        case 'unadvertise': ask(`Stop advertising the open slot on ${shiftText}?`, 'Yes, stop', () => onUnadvertise(entry), { action: 'Stop advertising', note: 'The slot stays open.' }); break
        case 'add-advertise': ask(`Open a slot on ${shiftText} and advertise it to locums?`, 'Yes, advertise', () => { if (kind === 'add') onOpenSlot('advertise'); else onAddCover(entry, 'advertise') }, { action: 'Advertise' }); break
        case 'add-open': ask(`Open a slot on ${shiftText} without advertising it?`, 'Yes, open', () => { if (kind === 'add') onOpenSlot('open'); else onAddCover(entry, 'open') }, { action: 'Open slot' }); break
        case 'put-back':
          // A one-day leave goes with the put-back; a longer one asks.
          // Only leave still active is cancelled (one already cancelled,
          // in Team Leave say, is left alone).
          if (cancelLeaveRequest && linkedLeave?.multiDay) { setPutBackOver(false); setStep('leave') }
          else {
            ask(`Restore ${vacatedName} to ${shiftText}?`, 'Yes, restore', () => onReinstate(entry, { cancelLeave: Boolean(cancelLeaveRequest) }),
              { action: 'Restore to', note: cancelLeaveRequest ? 'Their leave for that day is cancelled too.' : null })
          }
          break
        default: break
      }
    }
    // Folded for a doctor on leave (the leave group makes the menu too tall
    // to show whole): one row per section, each opening its choices. Every
    // other menu shows its sections expanded.
    const folded = leaveFirst && groups.length > 1
    const openSection = folded ? groups.find(g => g.title === section) : null
    if (folded && !openSection) {
      body = (
        <div data-testid="shift-menu-sections">
          <div className="px-1 py-1">
            {groups.map(g => (
              <button
                key={g.title}
                type="button"
                onClick={() => setSection(g.title)}
                className="flex min-h-[44px] w-full items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-left text-sm font-medium text-ink transition-colors hover:bg-canvas-sunken active:bg-canvas-sunken"
              >
                <span>{g.title}</span>
                <ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" aria-hidden="true" />
              </button>
            ))}
          </div>
          <SheetFooter backLabel="Cancel" onBack={close} />
        </div>
      )
    } else if (openSection) {
      body = <Options groups={[openSection]} onContinue={run} onClose={() => setSection(null)} closeLabel="Back" />
    } else {
      body = <Options groups={groups} onContinue={run} onClose={close} />
    }
  }

  // The step stays mounted (hidden) under the confirm, so Back finds its
  // choices as they were.
  body = (
    <>
      {!(pending && fromPicker) && <div hidden={Boolean(pending)}>{body}</div>}
      {pending && (
        <Confirm
          question={pending.question}
          note={pending.note}
          confirmLabel={pending.confirmLabel}
          danger={pending.danger}
          onConfirm={() => { const { run } = pending; setPending(null); run(); close() }}
          onBack={() => setPending(null)}
        />
      )}
    </>
  )
  if (wide) {
    return <AnchoredPanel anchorRect={anchorRect} title={title} header={header} onClose={close}>{body}</AnchoredPanel>
  }
  return <ActionSheet title={title} header={header} onClose={close}>{body}</ActionSheet>
}
