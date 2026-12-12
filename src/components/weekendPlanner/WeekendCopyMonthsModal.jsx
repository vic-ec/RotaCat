import { useMemo, useState } from 'react'
import Modal from '../Modal'
import { saturdaysInMonth } from '../../lib/weekendPlanner'
import { MONTH_LABELS } from './viewHelpers'
import WeekendMonthGrid from './WeekendMonthGrid'
import { MAX_COPY_MONTHS, monthIndex, monthFromIndex, monthRangeLabel, monthsClipboard, useEntriesBySaturday } from './weekendClipboard'

const plannedWeekends = (year, month, entriesBySaturday) =>
  saturdaysInMonth(year, month).filter(s => Object.values(entriesBySaturday.get(s) || {}).flat().length > 0).length

// Copy → "Choose months…": any run of months off a year grid. The first
// press starts the run, the second ends it, a third starts over.
export default function WeekendCopyMonthsModal({ viewYear, viewMonth, fetchedSet, byWeekend, onCopy, onClose }) {
  const [year, setYear] = useState(viewYear)
  const viewed = monthIndex({ year: viewYear, month: viewMonth })
  const [range, setRange] = useState({ from: viewed, to: viewed, open: false })
  const months = useMemo(
    () => Array.from({ length: range.to - range.from + 1 }, (_, i) => monthFromIndex(range.from + i)),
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
      if (!prev.open) return { from: i, to: i, open: true }
      const from = Math.min(prev.from, i)
      const to = Math.min(Math.max(prev.from, i), from + MAX_COPY_MONTHS - 1)
      return { from, to, open: false }
    })
  }

  const clipboard = loading ? null : monthsClipboard(months, entriesBySaturday)
  const plannedCount = clipboard ? clipboard.months.flat().filter(w => w.entries.length > 0).length : 0
  const nothing = plannedCount === 0

  return (
    <Modal
      title="Copy months"
      onClose={onClose}
      footer={(
        <>
          <button type="button" disabled={nothing} onClick={() => onCopy(clipboard)} className="btn-primary btn-sheet">
            Copy {monthRangeLabel(months)}
          </button>
          <button type="button" onClick={onClose} className="btn-secondary btn-sheet">Cancel</button>
        </>
      )}
    >
      <WeekendMonthGrid
        year={year} onYearChange={setYear} onPick={pick}
        cell={month => {
          const i = monthIndex({ year, month })
          const planned = loading ? null : plannedWeekends(year, month, entriesBySaturday)
          return {
            tone: i >= range.from && i <= range.to ? 'selected' : undefined,
            sub: planned === null ? '' : planned === 0 ? 'empty' : `${planned} wknd${planned === 1 ? '' : 's'}`,
            disabled: planned === 0,
            label: `${MONTH_LABELS[month - 1]} ${year}`,
          }
        }}
      />
      {error && <p className="mt-3 text-sm text-flagRed">{error}</p>}
      <p className="mt-3 text-sm text-ink">
        {months.length} month{months.length === 1 ? '' : 's'} selected
        {clipboard && ` · ${plannedCount} planned weekend${plannedCount === 1 ? '' : 's'}`}
      </p>
      <p className="mt-1 text-xs text-ink-muted">
        {range.open ? 'Now choose the last month.' : 'Choose the first month, then the last.'} Months with nothing planned can’t be chosen.
      </p>
    </Modal>
  )
}
