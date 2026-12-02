import { useEffect, useMemo, useState } from 'react'
import { CircleHelp } from 'lucide-react'
import Modal from './Modal'
import InfoPopover from './InfoPopover'
import { useAuth } from '../context/AuthContext'
import { LEAVE_TYPE_LABELS, naturalLeavePeriodLabel } from '../lib/leaveRequests'
import { formatShortDateRange, parseLocalDate, todayStr } from '../lib/dateRange'
import { isValidCancelReason, CANCEL_REASON_MIN_LENGTH } from '../lib/leaveCancellation'
import { fetchLeaveShifts, afterLeaveCancelled, newBatchId } from '../lib/rosterEdits'
import { labelForShiftCode } from '../lib/shiftLabels'
import {
  CHANGE_MODES, autoLeaveDays, changeLeaveDates, daysBetween, fetchHolidaySet, fetchLeaveRequest, partsForChange, removedDates,
} from '../lib/leaveDateChange'

// "Change leave dates" (admins), beside "Cancel leave": approved leave ends
// early, starts later, or has days taken out of the middle (it splits into
// two requests). It only ever removes days; extra days are a new request.
//
// Step 1 is the dates. Step 2, only when the doctor was taken off shifts on
// the days removed, asks what happens to each (put them back, or keep the
// cover). Nothing is saved until Save on the last step; Cancel anywhere
// leaves the leave exactly as it was.
//
// `request` needs at least { id }; the full row is read here, since the
// callers hold different shapes of it. `onChanged()` fires after saving.
const dayLabel = d => parseLocalDate(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const fmtDays = n => `${n} ${n === 1 ? 'day' : 'days'}`

export default function ChangeLeaveDatesModal({ request: given, onClose, onChanged }) {
  const { user } = useAuth()
  const [request, setRequest] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [holidays, setHolidays] = useState(new Set())
  const [shifts, setShifts] = useState([])
  const [mode, setMode] = useState('end')
  const [lastDay, setLastDay] = useState('')
  const [firstDay, setFirstDay] = useState('')
  const [outFrom, setOutFrom] = useState('')
  const [outTo, setOutTo] = useState('')
  // Manual leave-day figures, keyed by the period ("from|to"); absent = auto.
  const [edited, setEdited] = useState({})
  const [reason, setReason] = useState('')
  const [step, setStep] = useState(1)
  const [pastConfirmed, setPastConfirmed] = useState(false)
  const [askPast, setAskPast] = useState(false)
  const [shiftChoice, setShiftChoice] = useState({})
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let live = true
    fetchLeaveRequest(given.id).then(row => {
      if (!live) return
      if (!row) { setLoadError('This leave could not be loaded.'); return }
      setRequest(row)
      fetchHolidaySet(row.date_from, row.date_to).then(h => { if (live) setHolidays(h) })
    })
    fetchLeaveShifts(given.id).then(rows => { if (live) setShifts(rows) }).catch(() => {})
    return () => { live = false }
  }, [given.id])

  const days = useMemo(() => (request ? daysBetween(request.date_from, request.date_to) : []), [request])
  const isAnnual = request?.leave_type === 'annual'
  const choice = request ? partsForChange(request, mode, { lastDay, firstDay, outFrom, outTo }) : { error: '' }
  const parts = choice.parts || null
  const removed = useMemo(() => (request && parts ? removedDates(request, parts) : []), [request, parts])
  const removedSet = new Set(removed)
  const partKey = p => `${p.from}|${p.to}`
  const partDays = p => (edited[partKey(p)] != null ? Number(edited[partKey(p)]) : autoLeaveDays(p.from, p.to, holidays))
  const oldDays = request ? Number(request.annual_leave_days ?? autoLeaveDays(request.date_from, request.date_to, holidays)) : 0
  const newDays = parts ? parts.reduce((sum, p) => sum + partDays(p), 0) : oldDays
  const daysValid = !isAnnual || !parts || parts.every(p => Number.isFinite(partDays(p)) && partDays(p) >= 0)
  // The shifts this leave took the doctor off, on the days being removed.
  const affected = shifts.filter(s => removedSet.has(s.entry.date))
  const twoSteps = affected.length > 0
  const who = request?.profiles ? `${request.profiles.name || ''} ${request.profiles.surname || ''}`.trim() : ''
  const firstName = request?.profiles?.name || who || 'the doctor'
  const hasPast = removed.some(d => d < todayStr())
  const stepOneReady = Boolean(parts) && daysValid && isValidCancelReason(reason)

  // Default for each shift: back on it where nobody covers, else keep the cover.
  const choiceFor = s => shiftChoice[s.entry.id] ?? (s.cover || s.blocker ? 'keep' : 'undo')

  async function save() {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await changeLeaveDates(request.id, parts.map(p => ({ ...p, leaveDays: isAnnual ? partDays(p) : null })), reason)
      if (affected.length > 0) {
        const batchId = newBatchId()
        for (const s of affected) {
          try {
            await afterLeaveCancelled({
              rosterMonthId: s.rosterMonthId, entry: s.entry, shiftCode: s.shiftCode, entries: [],
              undoShift: choiceFor(s) === 'undo', adminId: user?.id, nameOf: () => who || 'Doctor', batchId,
            })
          } catch { /* a shift that can't change stays for review on the roster */ }
        }
      }
      onChanged?.()
    } catch (err) {
      setError(err.message)
      setSaving(false)
    }
  }

  // Continue / Save on step 1: the historical warning first, when it applies.
  function proceed() {
    if (!stepOneReady) return
    if (hasPast && !pastConfirmed) { setAskPast(true); return }
    if (twoSteps) setStep(2)
    else save()
  }

  const close = saving ? () => {} : onClose
  const title = twoSteps
    ? (step === 1 ? 'Step 1 of 2: Change leave dates' : `Step 2 of 2: ${firstName}’s shifts on the removed days`)
    : 'Change leave dates'

  if (!request) {
    return (
      <Modal title="Change leave dates" onClose={onClose} centered maxWidthClassName="md:max-w-[480px]">
        <p className="text-sm text-ink-muted">{loadError || 'Loading…'}</p>
      </Modal>
    )
  }
  if (request.status !== 'approved') {
    return (
      <Modal title="Change leave dates" onClose={onClose} centered maxWidthClassName="md:max-w-[480px]">
        <p className="text-sm text-ink-muted">Only approved leave can have its dates changed.</p>
      </Modal>
    )
  }

  if (askPast) {
    return (
      <Modal
        title="Adjust historical leave?"
        onClose={close}
        centered
        maxWidthClassName="md:max-w-[480px]"
        footer={
          <>
            <button type="button" className="btn-primary text-sm" onClick={() => { setPastConfirmed(true); setAskPast(false); if (twoSteps) setStep(2); else save() }}>Continue</button>
            <button type="button" className="btn-secondary text-sm" onClick={() => setAskPast(false)}>Cancel</button>
          </>
        }
      >
        <p className="rounded-lg border border-flagAmber/40 bg-flagAmber-bg px-3 py-2 text-sm text-flagAmber" role="alert" data-testid="historical-leave-warning">
          Warning: you are adjusting historical leave dates. This will affect current and future leave balances. Do you want to continue?
        </p>
      </Modal>
    )
  }

  if (step === 2) {
    return (
      <Modal
        title={title}
        onClose={close}
        centered
        maxWidthClassName="md:max-w-[480px]"
        footer={
          <>
            <button type="button" className="btn-secondary text-sm" disabled={saving} onClick={() => setStep(1)}>‹ Back</button>
            <button type="button" className="btn-primary text-sm" disabled={saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
            <button type="button" className="btn-secondary text-sm" disabled={saving} onClick={onClose}>Cancel</button>
          </>
        }
      >
        <p className="text-sm text-ink-light">
          {firstName} was taken off {affected.length === 1 ? 'this shift' : 'these shifts'} when the leave was approved. Choose what happens to {affected.length === 1 ? 'it' : 'each'}.
        </p>
        <ul className="mt-3 space-y-2" data-testid="change-leave-shifts">
          {affected.map(s => (
            <li key={s.entry.id} className="rounded-lg border border-slate-line p-3">
              <p className="text-sm font-medium text-ink">{dayLabel(s.entry.date)} · {labelForShiftCode(s.shiftCode)}</p>
              <p className="text-xs text-ink-muted">{s.cover ? `Covered by ${s.cover}` : 'No cover arranged'}</p>
              {s.blocker && <p className="text-xs text-flagRed">{s.blocker}</p>}
              <select
                aria-label={`What happens to the shift on ${dayLabel(s.entry.date)}`}
                className="input-field mt-2 text-sm"
                value={choiceFor(s)}
                disabled={saving}
                onChange={e => setShiftChoice(c => ({ ...c, [s.entry.id]: e.target.value }))}
              >
                <option value="undo" disabled={Boolean(s.blocker)}>Put {firstName} back{s.cover ? ' (the cover is removed)' : ''}</option>
                <option value="keep">{s.cover ? 'Keep the cover' : 'Leave as it is'}</option>
              </select>
            </li>
          ))}
        </ul>
        {error && <p className="mt-2 text-sm text-flagRed" role="alert">{error}</p>}
      </Modal>
    )
  }

  const daySelect = (id, label, value, onChange, options) => (
    <div className="min-w-0 flex-1">
      <label className="label-text" htmlFor={id}>{label}</label>
      <select id={id} className="input-field mt-1 text-sm" value={value} onChange={e => { onChange(e.target.value); setPastConfirmed(false) }}>
        <option value="">Choose a day</option>
        {options.map(d => <option key={d} value={d}>{dayLabel(d)}</option>)}
      </select>
    </div>
  )

  return (
    <Modal
      title={title}
      onClose={close}
      centered
      maxWidthClassName="md:max-w-[480px]"
      footer={
        <>
          <button type="button" className="btn-primary text-sm" disabled={!stepOneReady || saving} onClick={proceed}>
            {twoSteps ? 'Continue' : saving ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn-secondary text-sm" disabled={saving} onClick={onClose}>Cancel</button>
        </>
      }
    >
      <p className="text-sm text-ink-light">
        <strong className="text-ink">{who || 'This doctor'}</strong> · {LEAVE_TYPE_LABELS[request.leave_type] || request.leave_type}
        <br />
        Now: {naturalLeavePeriodLabel(request.date_from, request.date_to)}{isAnnual ? ` · ${fmtDays(oldDays)} leave` : ''}
      </p>

      <div className="mt-3 grid grid-cols-3 overflow-hidden rounded-lg border border-slate-line text-xs font-semibold" role="radiogroup" aria-label="How the leave changes">
        {CHANGE_MODES.map(m => (
          <button
            key={m.value}
            type="button"
            role="radio"
            aria-checked={mode === m.value}
            onClick={() => { setMode(m.value); setPastConfirmed(false) }}
            className={`border-l border-slate-line px-1 py-2 first:border-l-0 ${mode === m.value ? 'bg-accent text-white' : 'text-ink-muted hover:bg-canvas-sunken'}`}
          >
            {m.label}
          </button>
        ))}
      </div>

      <div className="mt-3 flex gap-2">
        {mode === 'end' && daySelect('leave-last-day', 'Last day of leave', lastDay, setLastDay, days.slice(0, -1))}
        {mode === 'start' && daySelect('leave-first-day', 'First day of leave', firstDay, setFirstDay, days.slice(1))}
        {mode === 'out' && (
          <>
            {daySelect('leave-out-from', 'Take out from', outFrom, setOutFrom, days.slice(1, -1))}
            {daySelect('leave-out-to', 'To', outTo, setOutTo, days.slice(1, -1).filter(d => !outFrom || d >= outFrom))}
          </>
        )}
      </div>
      {days.length < 2 && <p className="mt-2 text-xs text-ink-muted">A one-day leave can only be cancelled, not shortened.</p>}
      {mode === 'out' && days.length < 3 && days.length >= 2 && <p className="mt-2 text-xs text-ink-muted">This leave is too short to take days out of the middle.</p>}

      {parts && (
        <>
          {days.length <= 42 && (
            <div className="mt-3">
              <div className="grid grid-cols-7 gap-1" data-testid="change-leave-strip">
                {days.map(d => {
                  const date = parseLocalDate(d)
                  const gone = removedSet.has(d)
                  return (
                    <span
                      key={d}
                      data-removed={gone || undefined}
                      className={`rounded-md py-1 text-center text-[10px] ${gone ? 'text-flagRed outline-dashed outline-1 -outline-offset-1 outline-flagRed' : 'bg-accent-tint text-ink-muted'}`}
                    >
                      {date.toLocaleDateString('en-GB', { weekday: 'short' })}
                      <b className={`block text-[13px] font-semibold ${gone ? 'line-through' : 'text-ink'}`}>{date.getDate()}</b>
                    </span>
                  )
                })}
              </div>
              <p className="mt-1.5 flex gap-4 text-[11px] text-ink-muted">
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm bg-accent-tint align-[-1px]" />Keep as leave</span>
                <span><i className="mr-1 inline-block h-2.5 w-2.5 rounded-sm align-[-1px] outline-dashed outline-1 outline-flagRed" />Removed leave</span>
              </p>
            </div>
          )}

          {isAnnual && (
            <div className="mt-3 flex gap-2">
              {parts.map(p => {
                const key = partKey(p)
                const isEdited = edited[key] != null
                return (
                  <div key={key} className="min-w-0 flex-1">
                    <label className="label-text flex items-center gap-1" htmlFor={`leave-days-${key}`}>
                      Leave days, {formatShortDateRange(p.from, p.to)}
                      <InfoPopover icon={<CircleHelp className="h-3.5 w-3.5" aria-hidden="true" />} title="Leave days" label="About leave days" hover>
                        Calculated automatically (weekdays, less public holidays). Click the number to adjust it manually.
                      </InfoPopover>
                    </label>
                    <div className="relative mt-1">
                      <input
                        id={`leave-days-${key}`}
                        type="number"
                        min="0"
                        step="0.5"
                        className={`input-field pr-20 text-sm ${isEdited ? 'border-flagAmber' : ''}`}
                        value={isEdited ? edited[key] : autoLeaveDays(p.from, p.to, holidays)}
                        onChange={e => setEdited(x => ({ ...x, [key]: e.target.value }))}
                      />
                      {isEdited ? (
                        <button
                          type="button"
                          className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-flagAmber-bg px-2 py-0.5 text-[10px] font-semibold text-flagAmber"
                          onClick={() => setEdited(x => { const { [key]: _drop, ...rest } = x; return rest })} // eslint-disable-line no-unused-vars
                          title="Back to the automatic figure"
                        >
                          Edited · reset
                        </button>
                      ) : (
                        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-canvas-sunken px-2 py-0.5 text-[10px] font-semibold text-ink-muted">Auto</span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <dl className="mt-3 divide-y divide-slate-line rounded-lg border border-slate-line text-sm" data-testid="change-leave-summary">
            <div className="flex justify-between gap-3 px-3 py-1.5">
              <dt className="text-ink-muted">New leave dates</dt>
              <dd className="text-right font-semibold text-ink">{parts.map(p => formatShortDateRange(p.from, p.to)).join(' and ')}</dd>
            </div>
            {isAnnual && (
              <>
                <div className="flex justify-between gap-3 px-3 py-1.5">
                  <dt className="text-ink-muted">Recalculated leave days</dt>
                  <dd className="font-semibold text-ink">{oldDays} to {newDays}</dd>
                </div>
                <div className="flex justify-between gap-3 px-3 py-1.5">
                  <dt className="text-ink-muted">Returned to annual leave balance</dt>
                  <dd className="font-semibold text-ink">{oldDays - newDays >= 0 ? '+' : ''}{fmtDays(oldDays - newDays)}</dd>
                </div>
              </>
            )}
          </dl>

          {twoSteps && (
            <p className="mt-3 rounded-lg border border-flagAmber/40 bg-flagAmber-bg px-3 py-2 text-sm text-flagAmber" role="note">
              {firstName} was taken off {affected.length === 1 ? 'a shift' : `${affected.length} shifts`} on the removed days when this leave was approved. Changing the dates does not put them back on {affected.length === 1 ? 'that shift' : 'those shifts'}. Please choose what happens to {affected.length === 1 ? 'it' : 'them'} on the next step.
            </p>
          )}
        </>
      )}

      <label className="label-text mt-4 block" htmlFor="change-leave-reason">Reason (required)</label>
      <textarea
        id="change-leave-reason"
        rows={2}
        value={reason}
        onChange={e => setReason(e.target.value)}
        disabled={saving}
        placeholder="e.g. Returned early, agreed by phone"
        className="input-field mt-1 resize-none"
      />
      {!isValidCancelReason(reason) && reason.length > 0 && (
        <p className="mt-1 text-xs text-ink-muted">Please write at least {CANCEL_REASON_MIN_LENGTH} characters.</p>
      )}
      {error && <p className="mt-2 text-sm text-flagRed" role="alert">{error}</p>}
    </Modal>
  )
}
