import { LEAVE_CAPACITY_STATES } from '../lib/leaveYearGrid'

// The Annual and Special planners' legend body. Two parts, because the
// planners say two things: each month card's label (the chip a doctor
// reads first: Available, Limited, Some days full, Fully booked — see
// monthCapacityChip) and the colour of each day in the strip or calendar.
// The chip takes the colour of the worst kind of day it counts, so the two
// keys share one palette.
const byKey = key => LEAVE_CAPACITY_STATES.find(s => s.key === key)

const MONTH_LABELS = [
  { label: 'Available', state: 'available', meaning: 'Every day open' },
  { label: 'Limited', state: 'limited', meaning: 'Some days filling up, none full' },
  { label: 'Some days full', state: 'near_capacity', meaning: 'At least one day full' },
  { label: 'Fully booked', state: 'at_capacity', meaning: 'Every day full' },
]

const DAY_WORDS = ['Open', 'Filling up', 'Nearly full', 'Full']

export function MonthChip({ label, state, className = '' }) {
  const s = byKey(state)
  return (
    <span className={`inline-block flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-medium ${s.tint} ${s.text} ${className}`}>
      {label}
    </span>
  )
}

// special: the Special planner's version — one shared guideline of
// `softCap` doctors rather than a cap per category, so each day colour
// says how many that is, and a month can go past it ("Capacity exceeded").
export default function CapacityLegend({ showMonths = true, special = false, softCap = 3 }) {
  const months = special
    ? [{ label: 'Capacity exceeded', state: 'at_capacity', meaning: `A day with more than ${softCap} on leave` }, ...MONTH_LABELS]
    : MONTH_LABELS
  return (
    <div className="flex flex-col gap-4" data-testid="capacity-legend">
      {showMonths && (
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Months</p>
          <ul className="mt-2 flex flex-col gap-2">
            {months.map(m => (
              <li key={m.label} className="flex items-center gap-2 text-sm text-ink-muted">
                <span className="w-[7.5rem] flex-shrink-0"><MonthChip label={m.label} state={m.state} /></span>
                {m.meaning}
              </li>
            ))}
          </ul>
        </div>
      )}
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-muted">Days</p>
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-ink-muted">
          {LEAVE_CAPACITY_STATES.map((state, i) => (
            <span key={state.key} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-2.5 rounded-sm ${state.fill}`} />
              {special
                ? (i >= softCap ? `${softCap} or more on leave` : `${i} on leave`)
                : DAY_WORDS[i]}
            </span>
          ))}
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-ink/10 ring-1 ring-inset ring-ink-muted" /> Public holiday</span>
        </div>
      </div>
    </div>
  )
}
