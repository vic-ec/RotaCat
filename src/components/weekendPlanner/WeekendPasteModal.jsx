import { useMemo, useState } from 'react'
import { Copy, Info } from 'lucide-react'
import Modal from '../Modal'
import { StepperShell } from '../DateStepper'
import {
  planWeekendPasteAcrossMonths, formatWeekendRange, isEvenWeekend, saturdaysInMonth, weekendCoverageSummary,
  leaveCoveringSaturdays, splitPasteOnLeave,
} from '../../lib/weekendPlanner'
import { LEAVE_TYPE_LABELS } from '../../lib/leaveRequests'
import { formatShortDateRange } from '../../lib/dateRange'
import { MONTH_LABELS } from './viewHelpers'
import WeekendMonthGrid from './WeekendMonthGrid'
import {
  monthsFrom, monthIndex, monthFromIndex, monthRangeLabel, isPastWeekend, clipboardWeekendCount, clipboardDoctorCount,
  useEntriesBySaturday, useApprovedLeaveFor,
} from './weekendClipboard'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
const INLINE_LEAVE_NAMES = 3

// Paste, for whatever is on the clipboard: a copied weekend chooses the
// weekend to paste into, copied months choose the month to start from.
// Nothing is written until Paste is pressed. Where it came from is rose,
// where it is going is the accent. The plan (planWeekendPasteAcrossMonths,
// the pure planner in weekendPlanner.js) is recomputed on every change, so
// the counts always match what Paste would do.
const parityWord = saturday => (isEvenWeekend(saturday) ? 'even' : 'odd')
const withParity = saturday => `${formatWeekendRange(saturday)} (${parityWord(saturday)})`

export default function WeekendPasteModal({
  clipboard, initialSaturday = null, viewYear, viewMonth, today, fetchedSet, byWeekend, activeDoctorIds,
  displayNames, saving, onConfirm, onClose,
}) {
  const isWeekend = clipboard.granularity === 'weekend'
  const [mode, setMode] = useState('fill-empty')
  // Off by default: repeating a weekend is a guess about the rota, and an
  // admin who wants the spare weekend left open should not have to notice
  // and untick something.
  const [fillExtra, setFillExtra] = useState(false)
  // On by default: a doctor on approved leave is not pasted onto it.
  const [leaveOut, setLeaveOut] = useState(true)
  const [showLeave, setShowLeave] = useState(false)
  const [showUnmatched, setShowUnmatched] = useState(false)

  // A copied weekend: the month whose weekends are listed, and the one chosen.
  const usable = s => s && s !== clipboard.sourceSaturday && !isPastWeekend(s, today)
  const [targetSaturday, setTargetSaturday] = useState(isWeekend && usable(initialSaturday) ? initialSaturday : null)
  const [list, setList] = useState(() => targetSaturday
    ? { year: Number(targetSaturday.slice(0, 4)), month: Number(targetSaturday.slice(5, 7)) }
    : { year: viewYear, month: viewMonth })
  const listSaturdays = useMemo(() => saturdaysInMonth(list.year, list.month), [list])

  // Copied months: the month to start from. The one on screen, unless that
  // is among the copied ones: then the month after them.
  const sourceMonths = clipboard.sourceMonths || []
  const [start, setStart] = useState(() => {
    const viewed = monthIndex({ year: viewYear, month: viewMonth })
    const indexes = sourceMonths.map(monthIndex)
    return indexes.includes(viewed) ? Math.max(...indexes) + 1 : viewed
  })
  const [gridYear, setGridYear] = useState(() => monthFromIndex(start).year)
  const targetMonthList = useMemo(() => monthsFrom(monthFromIndex(start).year, monthFromIndex(start).month, Math.max(sourceMonths.length, 1)), [start, sourceMonths.length])

  const targetMonths = useMemo(() => isWeekend
    ? (targetSaturday ? [[targetSaturday]] : [])
    : targetMonthList.map(m => saturdaysInMonth(m.year, m.month).filter(s => !isPastWeekend(s, today))),
  [isWeekend, targetSaturday, targetMonthList, today])
  const targetSaturdays = useMemo(() => targetMonths.flat(), [targetMonths])
  const overCount = isWeekend ? 0 : targetMonthList.reduce((n, m) => n + saturdaysInMonth(m.year, m.month).filter(s => isPastWeekend(s, today)).length, 0)
  const targetLabel = isWeekend ? (targetSaturday ? formatWeekendRange(targetSaturday) : '') : monthRangeLabel(targetMonthList)

  // Everything on screen needs its current entries: the weekends listed or
  // the year of months shown, and the ones being pasted into.
  const neededSaturdays = useMemo(() => {
    const shown = isWeekend ? listSaturdays : Array.from({ length: 12 }, (_, i) => saturdaysInMonth(gridYear, i + 1)).flat()
    return [...new Set([...shown, ...targetSaturdays])].sort()
  }, [isWeekend, listSaturdays, gridYear, targetSaturdays])
  const { entriesBySaturday, loading, error } = useEntriesBySaturday(neededSaturdays, { fetchedSet, byWeekend })
  const { leaveRows, loading: leaveLoading } = useApprovedLeaveFor(targetSaturdays)

  const result = useMemo(() => {
    const plan = planWeekendPasteAcrossMonths({
      sourceMonths: clipboard.months, targetMonths, existingByWeekend: entriesBySaturday, activeDoctorIds, mode, fillExtraTargets: fillExtra,
    })
    const { clear, onLeave } = splitPasteOnLeave(plan.toInsert, leaveCoveringSaturdays(leaveRows, targetSaturdays))
    return { plan, onLeave, toInsert: leaveOut ? clear : plan.toInsert }
  }, [clipboard, targetMonths, entriesBySaturday, activeDoctorIds, mode, fillExtra, leaveRows, targetSaturdays, leaveOut])
  const { plan, onLeave, toInsert } = result

  const inactiveCount = plan.skipped.filter(s => s.reason === 'inactive').length
  const alreadyAssignedCount = plan.skipped.filter(s => s.reason === 'already-assigned').length
  const sourceWeekendCount = clipboardWeekendCount(clipboard)
  const weekendCount = Math.min(sourceWeekendCount, targetSaturdays.length) + (fillExtra ? plan.unfilledTargets.length : 0)
  const mostLost = plan.unmatchedSourceCount * 2 > sourceWeekendCount
  // Why a copied weekend has nowhere to go, in plain words: the month it
  // lands in is over, partly over, or simply has no weekend left for it.
  const notPastedReason = saturday => {
    const i = (clipboard.months || []).findIndex(month => month.some(w => w.saturday === saturday))
    const target = targetMonthList[i]
    if (!target) return 'nowhere to paste it'
    const label = `${MONTH_LABELS[target.month - 1]} ${target.year}`
    const saturdays = saturdaysInMonth(target.year, target.month)
    const over = saturdays.filter(s => isPastWeekend(s, today)).length
    if (over === saturdays.length) return `${label} is already over`
    if (over > 0) return `part of ${label} is already over`
    return `no matching weekend left in ${label}`
  }
  const busy = loading || leaveLoading
  const ready = targetSaturdays.length > 0 && !busy
  const leaveName = item => `${displayNames.get(item.profileId) ?? 'A doctor'} (${(LEAVE_TYPE_LABELS[item.leave.leave_type] || 'Leave').toLowerCase()}, ${formatShortDateRange(item.leave.date_from, item.leave.date_to || item.leave.date_from)})`
  const leaveDoctorCount = new Set(onLeave.map(i => i.profileId)).size

  return (
    <Modal
      title={isWeekend ? 'Paste weekend' : sourceMonths.length > 1 ? 'Paste months' : 'Paste month'}
      onClose={onClose}
      footer={(
        <>
          <button
            type="button"
            onClick={() => onConfirm({ toInsert, toDelete: plan.toDelete }, targetLabel)}
            disabled={saving || !ready || (toInsert.length === 0 && plan.toDelete.length === 0)}
            className="btn-primary btn-sheet"
          >
            {saving ? 'Pasting…' : 'Paste'}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Cancel</button>
        </>
      )}
    >
      <div data-testid="paste-origin" className="flex items-center gap-2 rounded-lg border border-rose/40 bg-rose-tint px-3 py-2 text-sm font-medium text-rose-dark">
        <Copy className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
        <span>
          Copied: {clipboard.sourceLabel} · {isWeekend
            ? plural(clipboardDoctorCount(clipboard), 'doctor')
            : `${plural(sourceMonths.length, 'month')} · ${plural(sourceWeekendCount, 'weekend')}`}
        </span>
      </div>

      <p className="mb-2 mt-4 text-[10px] font-bold uppercase tracking-wide text-ink-muted">{isWeekend || sourceMonths.length <= 1 ? 'Paste into' : 'Paste into, starting from'}</p>
      {isWeekend ? (
        <>
          <StepperShell
            centered label={`${MONTH_LABELS[list.month - 1]} ${list.year}`}
            onPrev={() => setList(monthFromIndex(monthIndex(list) - 1))} onNext={() => setList(monthFromIndex(monthIndex(list) + 1))}
            prevLabel="Previous month" nextLabel="Next month"
          />
          <div className="mt-2 space-y-1.5" role="radiogroup" aria-label="Weekend to paste into">
            {listSaturdays.map(saturday => {
              const isSource = saturday === clipboard.sourceSaturday
              const past = isPastWeekend(saturday, today)
              const chosen = saturday === targetSaturday
              const coverage = weekendCoverageSummary(entriesBySaturday.get(saturday))
              return (
                <button
                  key={saturday} type="button" role="radio" aria-checked={chosen} disabled={isSource || past}
                  onClick={() => setTargetSaturday(saturday)}
                  className={`flex min-h-[44px] w-full items-center gap-3 rounded-lg border px-3 text-left text-sm transition-colors disabled:cursor-not-allowed ${
                    isSource ? 'border-rose/40 bg-rose-tint text-rose-dark'
                      : chosen ? 'border-accent bg-accent-tint text-ink'
                        : past ? 'border-slate-line text-ink-muted opacity-50' : 'border-slate-line text-ink hover:bg-canvas-sunken'
                  }`}
                >
                  {isSource ? <Copy className="h-4 w-4 flex-shrink-0" aria-hidden="true" /> : (
                    <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border ${chosen ? 'border-accent' : 'border-slate-line'}`}>
                      {chosen && <span className="h-2 w-2 rounded-full bg-accent" />}
                    </span>
                  )}
                  <span className="flex-1 font-medium">{formatWeekendRange(saturday)}</span>
                  <span className={`text-xs ${isSource ? '' : 'text-ink-muted'}`}>
                    {isSource ? 'Copied from here' : past ? 'Already over' : loading ? '' : `${coverage.filledGroups} of ${coverage.totalGroups} planned`}
                  </span>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <WeekendMonthGrid
            year={gridYear} onYearChange={setGridYear}
            onPick={month => setStart(monthIndex({ year: gridYear, month }))}
            cell={month => {
              const i = monthIndex({ year: gridYear, month })
              const name = `${MONTH_LABELS[month - 1]} ${gridYear}`
              const from = sourceMonths[i - start]
              if (from) return { tone: 'selected', sub: `← ${MONTH_LABELS[from.month - 1].slice(0, 3)}`, label: name }
              if (sourceMonths.some(m => monthIndex(m) === i)) return { tone: 'origin', sub: 'copied', label: name }
              const planned = loading ? 0 : saturdaysInMonth(gridYear, month).filter(s => Object.values(entriesBySaturday.get(s) || {}).flat().length > 0).length
              return { sub: planned > 0 ? `● ${planned} planned` : '', label: name }
            }}
          />
          <p className="mt-3 text-sm text-ink">Into <span className="font-semibold">{targetLabel}</span></p>
        </>
      )}

      <div className="seg-track mt-4 h-[36px] w-full" role="group" aria-label="What happens to weekends already planned">
        {[['fill-empty', 'Fill empty groups only'], ['overwrite', 'Overwrite instead']].map(([key, label]) => (
          <button
            key={key} type="button" onClick={() => setMode(key)} aria-pressed={mode === key}
            className={`flex-1 rounded text-sm font-semibold transition-colors ${mode === key ? 'seg-on' : 'text-ink-light hover:bg-canvas-sunken'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {mode === 'overwrite' && (
        <p className="mt-2 text-xs text-flagRed">
          This removes every existing assignment on {isWeekend && targetSaturday ? formatWeekendRange(targetSaturday) : 'each weekend pasted into'} before pasting.
        </p>
      )}
      {error && <p className="mt-3 text-sm text-flagRed">{error}</p>}

      {!ready ? (
        <p className="mt-3 text-sm text-ink-muted">
          {busy && targetSaturdays.length > 0 ? 'Checking…' : isWeekend ? 'Choose the weekend to paste into.' : 'Those weekends are already over. Choose a later month.'}
        </p>
      ) : (
        <>
          {plan.unmatchedSourceCount > 0 && (
            <div data-testid="paste-not-pasted" className={mostLost ? 'mt-3 rounded-lg border border-flagAmber/40 bg-flagAmber-bg/40 px-3 py-2 text-xs text-ink' : 'mt-3 text-xs text-ink-muted'}>
              <p className="flex items-start gap-1.5">
                <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-flagAmber" aria-hidden="true" />
                <span>
                  <span className="font-semibold text-ink">
                    {mostLost
                      ? `Only ${sourceWeekendCount - plan.unmatchedSourceCount} of ${plural(sourceWeekendCount, 'copied weekend')} will be pasted.`
                      : `${plan.unmatchedSourceCount} of ${plural(sourceWeekendCount, 'copied weekend')} won’t be pasted.`}
                  </span>{' '}
                  {mostLost && overCount > 0 && `Much of ${targetLabel} is already over. Choose a later month? `}
                  <button type="button" onClick={() => setShowUnmatched(v => !v)} aria-expanded={showUnmatched} className="font-medium text-accent-dark underline hover:no-underline">
                    {showUnmatched ? 'Hide details' : 'Details'}
                  </button>
                </span>
              </p>
              {showUnmatched && (
                <ul className="mt-1 max-h-28 overflow-y-auto pl-5">
                  {plan.unmatchedSourceSaturdays.map(s => <li key={s}>{formatWeekendRange(s)}: {notPastedReason(s)}</li>)}
                </ul>
              )}
            </div>
          )}
          {plan.unfilledTargets.length > 0 && (
            <div className="mt-3 rounded-lg border border-flagAmber/40 bg-flagAmber-bg/40 px-3 py-2 text-xs text-ink">
              <p>
                {plan.unfilledTargets.length <= 2
                  ? `${plan.unfilledTargets.map(t => withParity(t.saturday)).join(' and ')} will stay empty: the copied month has no matching odd or even weekend.`
                  : `${plan.unfilledTargets.length} weekends will stay empty: the copied months have no matching odd or even weekend.`}
              </p>
              <label className="mt-2 flex cursor-pointer items-start gap-2">
                <input type="checkbox" checked={fillExtra} onChange={e => setFillExtra(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-line text-accent focus:ring-accent" />
                <span>
                  {plan.unfilledTargets.length === 1
                    ? `Fill it with the same doctors as the ${parityWord(plan.unfilledTargets[0].saturday)} weekend before it (${formatWeekendRange(plan.unfilledTargets[0].repeatOf)})`
                    : 'Fill each with the same doctors as the odd or even weekend before it'}
                </span>
              </label>
            </div>
          )}
          {onLeave.length > 0 && (
            <div data-testid="paste-on-leave" className="mt-3 rounded-lg border border-flagAmber/40 bg-flagAmber-bg/40 px-3 py-2 text-xs text-ink">
              {isWeekend && onLeave.length <= INLINE_LEAVE_NAMES ? (
                <p>On leave that weekend: {onLeave.map(leaveName).join(', ')}.</p>
              ) : (
                <>
                  <p>
                    {plural(leaveDoctorCount, 'doctor')} {leaveDoctorCount === 1 ? 'is' : 'are'} on leave on a weekend they would be pasted into.{' '}
                    <button type="button" onClick={() => setShowLeave(v => !v)} aria-expanded={showLeave} className="font-medium text-accent-dark underline hover:no-underline">
                      {showLeave ? 'Hide' : 'Show'}
                    </button>
                  </p>
                  {showLeave && (
                    <ul className="mt-1 space-y-0.5">
                      {onLeave.map(item => <li key={`${item.weekendSaturday}-${item.profileId}`}>{formatWeekendRange(item.weekendSaturday)}: {leaveName(item)}</li>)}
                    </ul>
                  )}
                </>
              )}
              <label className="mt-2 flex cursor-pointer items-start gap-2">
                <input type="checkbox" checked={leaveOut} onChange={e => setLeaveOut(e.target.checked)} className="mt-0.5 h-4 w-4 rounded border-slate-line text-accent focus:ring-accent" />
                <span>Leave out doctors who are on leave</span>
              </label>
            </div>
          )}

          <p className="mt-3 text-sm text-ink" data-testid="paste-summary">
            Will add {plural(toInsert.length, 'assignment')} across {plural(weekendCount, 'weekend')}.
            {leaveOut && onLeave.length > 0 && ` ${onLeave.length} left out (on leave).`}
            {alreadyAssignedCount > 0 && ` ${plural(alreadyAssignedCount, 'assignment')} skipped (already assigned elsewhere that weekend).`}
            {inactiveCount > 0 && ` ${plural(inactiveCount, 'assignment')} skipped (no longer active).`}
            {mode === 'overwrite' && plan.toDelete.length > 0 && ` ${plural(plan.toDelete.length, 'existing assignment')} will be removed first.`}
          </p>
        </>
      )}
    </Modal>
  )
}
