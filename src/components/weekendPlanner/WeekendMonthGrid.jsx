import { MONTH_ABBR } from '../../lib/dateRange'
import { StepperShell } from '../DateStepper'

// A year of months to pick from, under the shared stepper: Copy's "Choose
// months" and Paste's "starting from". `cell(month)` says how each month
// reads: { tone: 'selected' | 'origin' | undefined, sub, disabled, label }.
// The origin of a paste is rose, where it is going is the accent.
export default function WeekendMonthGrid({ year, onYearChange, cell, onPick }) {
  return (
    <div>
      <StepperShell
        centered label={String(year)}
        onPrev={() => onYearChange(year - 1)} onNext={() => onYearChange(year + 1)}
        prevLabel="Previous year" nextLabel="Next year"
      />
      <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
        {MONTH_ABBR.map((abbr, i) => {
          const { tone, sub, disabled = false, label } = cell(i + 1)
          return (
            <button
              key={abbr} type="button" disabled={disabled} onClick={() => onPick(i + 1)}
              aria-pressed={tone === 'selected'} aria-label={label}
              className={`flex h-[48px] flex-col items-center justify-center rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed ${
                tone === 'selected' ? 'bg-accent text-on-fill'
                  : tone === 'origin' ? 'border border-rose/40 bg-rose-tint text-rose-dark'
                    : disabled ? 'bg-canvas-sunken text-ink-muted opacity-50' : 'bg-canvas-sunken text-ink hover:bg-accent-tint'
              }`}
            >
              <span>{abbr}</span>
              {sub && <span className="text-[10px] font-normal opacity-90">{sub}</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
