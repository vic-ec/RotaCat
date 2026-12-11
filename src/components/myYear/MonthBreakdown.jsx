import { useEffect, useRef, useState } from 'react'
import { ChevronDown, X } from 'lucide-react'
import { breakdownGroups } from '../../lib/myYear'
import { LEAVE_TYPE_LABELS } from '../../lib/leaveRequests'
import SlideOverPanel from '../SlideOverPanel'
import { ActionSheet } from '../ActionSheet'
import LeaveCodeBox from './LeaveCodeBox'
import ShiftKindPill from './ShiftKindPill'

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const BREAKDOWN_TABS = [
  { key: 'shifts', label: 'Shifts', sub: 'Shifts by day type and start time', total: 'Total shifts' },
  { key: 'nights', label: 'Nights', sub: 'Nights by day type', total: 'Total nights' },
  { key: 'leave', label: 'Leave', sub: 'Leave days by type', total: 'Total leave days' },
]

// "–" for nothing, in muted text, as the month rows show it.
const Count = ({ n, strong = false }) => (n
  ? <span className={strong ? 'font-semibold text-ink' : 'text-ink'}>{n}</span>
  : <span className="text-ink-muted">–</span>)

// One group: its heading (a button that folds it, with its total) and its
// lines. Every group starts open.
function Group({ group }) {
  const [open, setOpen] = useState(true)
  return (
    <section className="rounded-lg border border-slate-line" data-testid={`breakdown-group-${group.key}`}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        className="flex min-h-[44px] w-full items-center gap-2 px-3 text-left text-sm font-semibold text-ink md:min-h-[40px]"
      >
        <ChevronDown className={`h-4 w-4 flex-shrink-0 text-ink-muted transition-transform ${open ? '' : '-rotate-90'}`} aria-hidden="true" />
        <span className="min-w-0 flex-1">{group.label}</span>
        <Count n={group.total} strong />
      </button>
      {open && (
        <ul className="border-t border-slate-line px-3 py-1">
          {group.lines.map(line => (
            <li key={line.key} className="flex min-h-[28px] items-center gap-2 text-sm">
              {line.leaveType ? (
                <>
                  <LeaveCodeBox leaveType={line.leaveType} />
                  <span className={`min-w-0 flex-1 ${line.count ? 'text-ink' : 'text-ink-muted'}`}>{LEAVE_TYPE_LABELS[line.leaveType] || line.leaveType}</span>
                </>
              ) : (
                <>
                  <span className={`min-w-0 flex-1 tabular-nums ${line.count ? 'text-ink' : 'text-ink-muted'}`}>{line.label}</span>
                  <ShiftKindPill start={line.start} kind={line.kind} className={line.count ? '' : 'opacity-60'} />
                </>
              )}
              <span className="w-6 text-right"><Count n={line.count} /></span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

// The breakdown of one month: Shifts | Nights | Leave, its groups, the
// total and, for shifts, where public holidays are counted. The figures
// come from myYear.js (breakdownGroups); this only lays them out.
export function BreakdownBody({ tab, onTab, lines, tally, leave }) {
  const meta = BREAKDOWN_TABS.find(t => t.key === tab) || BREAKDOWN_TABS[0]
  const { groups, total } = breakdownGroups(meta.key, { lines, tally, leave })
  return (
    <div data-testid="month-breakdown">
      <div className="seg-track grid h-[36px] w-full grid-cols-3" role="group" aria-label="Breakdown">
        {BREAKDOWN_TABS.map(t => (
          <button
            key={t.key}
            type="button"
            aria-pressed={t.key === meta.key}
            onClick={() => onTab(t.key)}
            className={`rounded text-sm font-semibold transition-colors ${t.key === meta.key ? 'seg-on' : 'text-ink-light hover:bg-canvas-sunken'}`}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="mt-4 space-y-3">
        {groups.map(g => <Group key={`${meta.key}-${g.key}`} group={g} />)}
      </div>
      <p className="mt-4 flex items-center justify-between px-3 text-base font-semibold text-ink" data-testid="breakdown-total">
        <span>{meta.total}</span>
        <Count n={total} strong />
      </p>
      {meta.key !== 'leave' && (
        <p className="mt-3 px-3 text-xs text-ink-muted">
          Shifts on a public holiday are counted once, under Public holiday on a weekday or on a weekend, as on Hours Summary.
        </p>
      )}
    </div>
  )
}

const titleOf = (month, year) => `${MONTH_NAMES[month]} ${year}`

// Desktop: the breakdown in a panel at the right, beside the year (nothing
// dimmed). Closes with ×, a click outside or Escape; the caller returns
// focus to the total that opened it.
export function BreakdownPanel({ month, year, tab, onTab, onClose, ...body }) {
  const closeRef = useRef(null)
  useEffect(() => { closeRef.current?.focus() }, [])
  const meta = BREAKDOWN_TABS.find(t => t.key === tab) || BREAKDOWN_TABS[0]
  return (
    <SlideOverPanel onClose={onClose} scrim={false} footer={null} label={`${titleOf(month, year)} breakdown`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-ink">{titleOf(month, year)}</h2>
          <p className="text-xs text-ink-muted">{meta.sub}</p>
        </div>
        <button ref={closeRef} type="button" onClick={onClose} aria-label="Close" className="btn-close h-9 w-9 text-ink-muted">
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
      <BreakdownBody tab={tab} onTab={onTab} {...body} />
    </SlideOverPanel>
  )
}

// A phone: the same breakdown in a bottom sheet.
export function BreakdownSheet({ month, year, tab, onTab, onClose, ...body }) {
  return (
    <ActionSheet title={titleOf(month, year)} onClose={onClose}>
      <div className="px-2 pb-3">
        <BreakdownBody tab={tab} onTab={onTab} {...body} />
      </div>
    </ActionSheet>
  )
}
