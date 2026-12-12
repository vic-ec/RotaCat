import { useEffect, useState } from 'react'
import { formatWeekdayDateShort } from '../lib/dateRange'
import { ChevronLeft, X } from 'lucide-react'
import ClearableInput from './ClearableInput'
import { LEAVE_TYPE_LABELS } from '../lib/leaveRequests'
import { useIsDesktop } from '../lib/useIsDesktop'
import SheetFooter from './SheetFooter'
import { useKeyboardInset } from '../lib/useKeyboardInset'

// The row's check point: the same mark the swap list uses (SwapPicker), so
// every list of doctors reads alike. Decoration only — the row itself is
// the button, and a tap picks straight away.
function PickMark() {
  return <input type="radio" checked={false} readOnly tabIndex={-1} aria-hidden="true" className="pointer-events-none flex-shrink-0" />
}

// Doctor picker popover — search by name, pick to assign, optional remove
// footer whose label names what is removed (`removeLabel`; the roster's
// shift cells pass no onRemove at all — their removes live in ShiftMenu). Extracted from RosterGridPage so the Phase 5
// removal-workflow modal's "swap" step can reuse it as-is. `displayNames`
// (buildDoctorDisplayNames' Map<profileId, label>) is optional — pass it
// whenever `profiles` might contain a same-surname collision, so the row
// label disambiguates ("J. Nolan") instead of the bare surname.
//
// Locums are opt-in, for the roster only: pass `onSelectCover` and the list
// gains a Locums section (`locums` with an account, `contacts` without
// one yet) and, with `onNewLocum`, a "New locum" action. onSelectCover
// receives a cover object (see lib/locumCover.js) for a locum pick; a
// doctor pick still goes to onSelect(profileId), so every other caller is
// untouched. A doctor on leave is asked about here first, and that pick
// arrives with a second argument, { confirmed: true }, so a caller with a
// confirm step of its own (the shift menu) doesn't ask twice.
// `onSelectOnLeave` is the Weekend Planner's version of the same section:
// the doctors in `onLeaveProfiles` are listed under "On leave", and after
// the same question the pick arrives as onSelectOnLeave(profileId) — a
// plain assignment, nothing to do with locums.
// `onBack` puts a "‹ Back" before the title, returning to whatever opened
// the picker without closing it. The foot (SheetFooter) carries "+ New
// locum" on the left when there is one and the way out on the right:
// `cancelLabel` (the shift menu passes "Back"), else Cancel.
// `header` replaces the title row with the caller's own (the shift menu's:
// who, and the action being carried out).
export default function DoctorDropdown({ profiles, displayNames, search, onSearchChange, onSelect, onRemove, removeLabel = 'Remove', onClose, onBack = null, cancelLabel = null, header = null, date, shiftCode, locums = [], contacts = [], onSelectCover = null, onNewLocum = null, onLeaveProfiles = [], onSelectOnLeave = null, emptyLabel = 'No doctors found.' }) {
  const wide = useIsDesktop(768)
  const keyboardInset = useKeyboardInset()
  const matches = p => `${p.name} ${p.surname}`.toLowerCase().includes(search.toLowerCase())
  const filtered = profiles.filter(matches)
  // Doctors on approved leave that day (roster only, with onSelectCover):
  // listed apart, and picking one asks first. They go on as a locum — the
  // leave stays as it is and the hours don't count towards their contract.
  const onLeaveRows = (onSelectCover || onSelectOnLeave) ? onLeaveProfiles.filter(o => matches(o.profile)) : []
  const [confirmLeave, setConfirmLeave] = useState(null)
  const leaveWords = type => (type ? (LEAVE_TYPE_LABELS[type] || 'leave').toLowerCase() : 'approved leave')
  const locumRows = onSelectCover
    ? [
      ...locums.filter(matches).map(p => ({ key: p.id, cover: { kind: 'locum', id: p.id, name: `${p.name} ${p.surname}`.trim(), surname: p.surname }, hint: 'Locum' })),
      ...contacts.filter(matches).map(p => ({ key: p.id, cover: { kind: 'contact', id: p.id, name: `${p.name} ${p.surname}`.trim(), surname: p.surname }, hint: 'Locum · no account yet' })),
    ]
    : []

  const dateText = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? formatWeekdayDateShort(date) : date

  // Escape closes it, like every other dismissable layer in the app.
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose?.() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    // A bottom sheet on a phone, like the action menu that opens it
    // (ActionSheet), so going from the menu to the picker doesn't jump from
    // the bottom of the screen to the middle; a centred card from md. On a
    // phone the sheet keeps one height while the list is filtered (the
    // search box stays under the finger), the search box waits for a tap
    // rather than focusing itself (which would throw the keyboard up over
    // the list on open), and once the keyboard is up the sheet rests on top
    // of it — see useKeyboardInset.
    <div
      className="fixed inset-0 z-50 flex items-end justify-center scrim md:items-center md:px-4"
      style={wide ? undefined : keyboardInset}
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Assign doctor — ${shiftCode} on ${dateText}`}
        className={`card flex max-h-full w-full flex-col overflow-hidden rounded-b-none p-0 shadow-raised sm:max-w-sm md:block md:h-auto md:max-h-none md:rounded-b-lg ${confirmLeave ? '' : 'h-[70vh]'}`}
        onClick={e => e.stopPropagation()}
      >
        {header && <div className="px-2 pt-2">{header}</div>}
        <div className="border-b border-slate-line px-3 py-2.5">
          {/* Explicit close as well as the backdrop and Escape: on a phone
              the backdrop either side of a max-w-xs card is a thin strip,
              and there is nothing on screen that says tapping it does
              anything. */}
          {!header && (
          <div className="mb-1.5 flex items-center justify-between gap-2">
            {onBack && (
              <button type="button" onClick={onBack} className="-ml-1 flex min-h-[32px] items-center gap-0.5 text-xs font-semibold text-accent hover:underline">
                <ChevronLeft className="h-4 w-4" /> Back
              </button>
            )}
            <p className="min-w-0 flex-1 truncate text-xs font-medium text-ink-muted">
              Assign doctor — {shiftCode} on {dateText}
            </p>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              title={onBack ? 'Close, no change' : 'Close'}
              className="-mr-1 flex h-6 w-6 flex-shrink-0 items-center justify-center rounded text-ink-muted transition-colors hover:bg-canvas-sunken hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          )}
          {!confirmLeave && <ClearableInput
            autoFocus={wide}
            value={search}
            onChange={e => onSearchChange(e.target.value)}
            placeholder="Search by name…"
            className="input-field text-sm py-1.5"
            clearLabel="Clear search"
          />}
        </div>
        {confirmLeave && (() => {
          const p = confirmLeave.profile
          const full = `${p.name || ''} ${p.surname || ''}`.trim()
          return (
            <div className="space-y-3 px-3 py-3" role="alert" data-testid="on-leave-confirm">
              <p className="rounded-lg border border-flagAmber/45 bg-flagAmber-bg px-3 py-2 text-sm text-flagAmber-text">
                {full} is on {leaveWords(confirmLeave.leaveType)}. Are you sure you want to add them to {onSelectOnLeave ? 'this weekend' : 'the roster'}?
              </p>
              <p className="text-xs text-ink-muted">
                {onSelectOnLeave
                  ? 'The leave stays as it is.'
                  : <>They go on as a locum, [{p.surname}]. The leave stays as it is, and these hours don&apos;t count towards their contract.</>}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="btn-primary min-h-[44px] flex-1 whitespace-nowrap text-sm md:min-h-0"
                  onClick={() => (onSelectOnLeave
                    ? onSelectOnLeave(p.id)
                    : onSelectCover({ kind: 'locum', id: p.id, name: full, surname: p.surname }, { confirmed: true }))}
                >
                  {onSelectOnLeave ? 'Add to weekend' : 'Add to roster'}
                </button>
                <button type="button" className="btn-secondary min-h-[44px] flex-1 text-sm md:min-h-0" onClick={() => setConfirmLeave(null)}>Cancel</button>
              </div>
            </div>
          )
        })()}
        {!confirmLeave && <>
        <div className="min-h-0 flex-1 overflow-y-auto md:max-h-64 md:flex-none">
          {filtered.length === 0 && locumRows.length === 0 && onLeaveRows.length === 0 && (
            <p className="px-3 py-3 text-sm text-ink-muted">{emptyLabel}</p>
          )}
          {filtered.map(p => (
            <button
              key={p.id}
              onClick={() => onSelect(p.id)}
              className="flex min-h-[44px] w-full items-center gap-2.5 border-b border-slate-line px-3 py-2 text-left text-sm transition-colors last:border-b-0 hover:bg-canvas-sunken active:bg-canvas-sunken md:min-h-0"
            >
              <PickMark />
              <span className="font-medium text-ink">{`${p.name || ''} ${p.surname || ''}`.trim() || displayNames?.get(p.id)}</span>
              <span className="text-xs text-ink-muted capitalize">{p.category}</span>
            </button>
          ))}
          {onLeaveRows.length > 0 && (
            <p className="border-t border-slate-line bg-canvas-sunken px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">On leave</p>
          )}
          {onLeaveRows.map(({ profile: p, leaveType }) => (
            <button
              key={`leave-${p.id}`}
              onClick={() => setConfirmLeave({ profile: p, leaveType })}
              className="flex min-h-[44px] w-full items-center gap-2.5 border-b border-slate-line px-3 py-2 text-left text-sm transition-colors last:border-b-0 hover:bg-canvas-sunken active:bg-canvas-sunken md:min-h-0"
            >
              <PickMark />
              <span className="font-medium text-ink">{`${p.name || ''} ${p.surname || ''}`.trim() || displayNames?.get(p.id)}</span>
              <span className="text-xs text-ink-muted">On {leaveWords(leaveType)}</span>
            </button>
          ))}
          {locumRows.length > 0 && (
            <p className="border-t border-slate-line bg-canvas-sunken px-3 py-1 text-[11px] font-semibold uppercase tracking-wide text-ink-muted">Locums</p>
          )}
          {locumRows.map(row => (
            <button
              key={row.key}
              onClick={() => onSelectCover(row.cover)}
              className="flex min-h-[44px] w-full items-center gap-2.5 border-b border-slate-line px-3 py-2 text-left text-sm transition-colors last:border-b-0 hover:bg-canvas-sunken active:bg-canvas-sunken md:min-h-0"
            >
              <PickMark />
              <span className="font-medium text-ink">{row.cover.name}</span>
              <span className="text-xs text-ink-muted">{row.hint}</span>
            </button>
          ))}
        </div>
        {(onNewLocum || cancelLabel) && (
          // Padded to match ActionSheet (its p-2, with the safe-area strip
          // below), so the buttons sit where the shift menu's own do when
          // one sheet replaces the other.
          <div className="px-2 pb-2">
            <SheetFooter
              actionLabel={onNewLocum ? '+ New locum' : null}
              onAction={onNewLocum}
              backLabel={cancelLabel || 'Cancel'}
              onBack={onBack || onClose}
            />
          </div>
        )}
        {onRemove && (
          <div className="border-t border-slate-line px-3 py-2">
            <button
              onClick={onRemove}
              className="w-full rounded py-1.5 text-sm text-flagRed transition-colors hover:bg-flagRed-bg active:bg-flagRed-bg"
            >
              {removeLabel}
            </button>
          </div>
        )}
        </>}
        <div className="flex-shrink-0 pb-[max(env(safe-area-inset-bottom),8px)] md:pb-0" />
      </div>
    </div>
  )
}
