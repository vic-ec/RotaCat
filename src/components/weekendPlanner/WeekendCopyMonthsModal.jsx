import { useMemo, useState } from 'react'
import Modal from '../Modal'
import { saturdaysInMonth } from '../../lib/weekendPlanner'
import { MONTH_LABELS } from './viewHelpers'
import WeekendMonthGrid from './WeekendMonthGrid'
import { MAX_COPY_MONTHS, monthIndex, monthFromIndex, monthRangeLabel, monthsClipboard, useEntriesBySaturday } from './weekendClipboard'

const plannedWeekends = (year, month, entriesBySaturday) =>
  saturdaysInMonth(year, month).filter(s => Object.values(entriesBySaturday.get(s) || {}).flat().length > 0).length

// Copy → "Choose months…": any run of months off a year grid, in two
// steps the window asks for one at a time: the first month, then the last
// (the same month twice for one month). Once both are chosen the prompt
// goes and the summary takes its place; pressing a month again starts over.
export default function WeekendCopyMonthsModal({ viewYear, fetchedSet, byWeekend, onCopy, onClose }) {
  const [year, setYear] = useState(viewYear)
  const [range, setRange] = useState({ from: null, to: null, open: false })
  const step = range.from === null ? 'first' : range.open ? 'last' : 'done'
  const months = useMemo(
    () => range.from === null ? [] : Array.from({ length: range.to - range.from + 1 }, (_, i) => monthFromIndex(range.from + i)),
    [range.from, range.to]
  )
  // The year on screen (for each month's count) and the run chosen, which
  // may reach into another year.
  const saturdays = useMemo(() => {
    const shown = Array.from({ length: 12 }, (_, i) => ({ year, month: i + 1 }))
    return [...new Set([...shown, ...months].flatMap(m => saturdaysInMonth(m.year, m.month)))].sort()
  }, [year, months])
  const { entriesBySaturday, loading, error } = useEntriesBySaturday(saturdays, { fetchedSet, byWeekend })

  function pick(month) {
    const i = monthIndex({ year, month })
    setRange(prev => {
      if (!prev.open || prev.from === null) return { from: i, to: i, open: true }
      const from = Math.min(prev.from, i)
      const to = Math.min(Math.max(prev.from, i), from + MAX_COPY_MONTHS - 1)
      return { from, to, open: false }
    })
  }

  const clipboard = loading || step !== 'done' ? null : monthsClipboard(months, entriesBySaturday)
  const plannedCount = clipboard ? clipboard.months.flat().filter(w => w.entries.length > 0).length : 0
  const nothing = plannedCount === 0

  return (
    <Modal
      title="Copy months"
      onClose={onClose}
      footer={(
        <>
          <button type="button" disabled={nothing} onClick={() => onCopy(clipboard)} className="btn-primary btn-sheet">
            {step === 'done' ? `Copy ${monthRangeLabel(months)}` : 'Copy'}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Cancel</button>
        </>
      )}
    >
      {/* One slot above the grid, so the grid stays put under the pointer:
          the step's prompt, then (both months chosen) what is selected. */}
      <div className="mb-3" role="status">
        <p className="text-base font-semibold text-ink">
          {step === 'first' ? 'Choose the first month' : step === 'last' ? 'Now choose the last month'
            : `${months.length} month${months.length === 1 ? '' : 's'} selected · ${monthRangeLabel(months)}`}
        </p>
        <p className="mt-0.5 text-xs text-ink-muted">
          {step === 'first' ? 'Months with nothing planned can’t be chosen.' : step === 'last' ? 'For one month only, choose the same month again.'
            : clipboard ? `${plannedCount} planned weekend${plannedCount === 1 ? '' : 's'}` : ' '}
        </p>
      </div>
      <WeekendMonthGrid
        year={year} onYearChange={setYear} onPick={pick}
        cell={month => {
          const i = monthIndex({ year, month })
          const planned = loading ? null : plannedWeekends(year, month, entriesBySaturday)
          return {
            tone: range.from !== null && i >= range.from && i <= range.to ? 'selected' : undefined,
            sub: planned === null ? '' : planned === 0 ? 'empty' : `${planned} wknd${planned === 1 ? '' : 's'}`,
            disabled: planned === 0,
            label: `${MONTH_LABELS[month - 1]} ${year}`,
          }
        }}
      />
      {error && <p className="mt-3 text-sm text-flagRed">{error}</p>}
    </Modal>
  )
}
