import { CircleHelp } from 'lucide-react'
import InfoPopover from './InfoPopover'
import SelectMenu from './SelectMenu'
import { COVER_CHOICES } from '../lib/leaveCover'
import { formatWeekdayDateShort } from '../lib/dateRange'
import { labelForShiftCode } from '../lib/shiftLabels'

// The capture-leave form's second panel (admins only): what happens to each
// shift the doctor is rostered on inside the leave. The same choices as the
// roster's Mark absent, plus "Decide later".
//
// One shift gets the full list with a (?) beside each choice, as Mark
// absent has it. Several shifts get one row each with a dropdown, and a
// "Set all" dropdown above them, so a week of leave is still one panel.
// "Replace now" opens a second dropdown under its shift to pick who.
const SHORT_OPTIONS = COVER_CHOICES.map(c => ({ value: c.value, label: c.short }))

function ReplacementPicker({ shift, candidates, value, onChange }) {
  if (!candidates) return <p className="text-xs text-ink-muted">Loading who is free…</p>
  if (candidates.length === 0) {
    return <p className="text-xs text-ink-light">Nobody is free to take this shift. Choose another option, or arrange it from the roster.</p>
  }
  return (
    <>
    <label htmlFor={`leave-cover-by-${shift.entryId}`} className="sr-only">Who takes the shift on {formatWeekdayDateShort(shift.date)}</label>
    <SelectMenu
      id={`leave-cover-by-${shift.entryId}`}
      value={value?.id || null}
      onChange={id => onChange(candidates.find(c => c.id === id) || null)}
      options={candidates.map(c => ({ value: c.id, label: c.label }))}
      placeholder="Replaced by…"
      searchable
      searchPlaceholder="Type a name…"
    />
    </>
  )
}

export default function LeaveCoverStep({
  heading, shifts, choices, onChoice, replacements, onReplacement, candidatesByDate,
  submitting, error, onBack, onConfirm, sheet = false,
}) {
  const single = shifts.length === 1
  const missingReplacement = shifts.some(s => choices[s.entryId] === 'replace' && !replacements[s.entryId])
  const shiftText = s => `${formatWeekdayDateShort(s.date)} · ${labelForShiftCode(s.shiftCode)}`

  return (
    <div className="card space-y-4 p-5" data-testid="leave-cover-step">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted">{heading}</p>
        <h3 className="text-base font-semibold text-ink">{single ? 'What happens to the shift' : 'What happens to the shifts'}</h3>
        {single && <p className="mt-0.5 text-sm text-ink-light">{shiftText(shifts[0])}</p>}
      </div>

      {single ? (
        <fieldset>
          <legend className="sr-only">What happens to the shift</legend>
          {COVER_CHOICES.map(opt => (
            <div key={opt.value} className="flex items-center gap-2">
              <label className="flex min-h-[44px] min-w-0 flex-1 items-center gap-2 text-sm text-ink md:min-h-[36px]">
                <input
                  type="radio"
                  name="leave-cover"
                  value={opt.value}
                  checked={choices[shifts[0].entryId] === opt.value}
                  onChange={() => onChoice(shifts[0].entryId, opt.value)}
                />
                <span className="min-w-0">{opt.label}</span>
              </label>
              <InfoPopover icon={<CircleHelp className="h-4 w-4" aria-hidden="true" />} title={opt.label} label={`About ${opt.label}`} hover>
                <p className="text-sm text-ink">{opt.hint}</p>
              </InfoPopover>
            </div>
          ))}
          {choices[shifts[0].entryId] === 'replace' && (
            <div className="mt-2">
              <ReplacementPicker shift={shifts[0]} candidates={candidatesByDate?.[shifts[0].date]} value={replacements[shifts[0].entryId]} onChange={c => onReplacement(shifts[0].entryId, c)} />
            </div>
          )}
        </fieldset>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="leave-cover-set-all" className="text-xs font-semibold text-ink-light">Set all {shifts.length} shifts to</label>
            <div className="w-40 flex-shrink-0">
              <SelectMenu
                id="leave-cover-set-all"
                value={null}
                onChange={v => shifts.forEach(s => onChoice(s.entryId, v))}
                options={SHORT_OPTIONS}
                placeholder="Choose…"
              />
            </div>
          </div>
          <ul className="space-y-2">
            {shifts.map(s => (
              <li key={s.entryId} className="rounded-lg border border-slate-line p-3" data-testid="leave-cover-shift">
                <div className="flex items-center justify-between gap-3">
                  <p className="min-w-0 text-sm font-semibold leading-tight text-ink">
                    {formatWeekdayDateShort(s.date)}
                    <span className="block text-xs font-normal text-ink-muted">{labelForShiftCode(s.shiftCode)}</span>
                  </p>
                  <div className="w-40 flex-shrink-0">
                    <label htmlFor={`leave-cover-${s.entryId}`} className="sr-only">What happens to the shift on {formatWeekdayDateShort(s.date)}</label>
                    <SelectMenu
                      id={`leave-cover-${s.entryId}`}
                      value={choices[s.entryId]}
                      onChange={v => onChoice(s.entryId, v)}
                      options={SHORT_OPTIONS}
                    />
                  </div>
                </div>
                {choices[s.entryId] === 'replace' && (
                  <div className="mt-2">
                    <ReplacementPicker shift={s} candidates={candidatesByDate?.[s.date]} value={replacements[s.entryId]} onChange={c => onReplacement(s.entryId, c)} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <p className="text-sm text-flagRed" role="alert">{error}</p>}

      <div className={sheet
        ? 'sticky bottom-0 z-10 -mx-5 !-mb-5 flex gap-2 rounded-b-lg border-t border-slate-line bg-canvas-raised px-5 py-3'
        : 'flex flex-wrap items-center gap-2'}
      >
        <button type="button" onClick={onConfirm} disabled={submitting || missingReplacement} className={sheet ? 'btn-primary btn-sheet' : 'btn-primary'}>
          {submitting ? 'Capturing…' : 'Capture leave'}
        </button>
        <button type="button" onClick={onBack} disabled={submitting} className={sheet ? 'btn-secondary btn-sheet' : 'btn-secondary'}>
          Back
        </button>
      </div>
    </div>
  )
}
