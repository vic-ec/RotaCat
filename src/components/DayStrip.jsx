import { useRef } from 'react'
import { shortDate } from '../lib/reviewLog'

// A row of days to pick one from, scrolled sideways: the roster's month,
// opening on `scrollTo` (the shift's own day). Weekends are tinted. Shared
// by the shift menu's Move and Swap steps.
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function DayStrip({ days, value, onChange, scrollTo }) {
  const stripRef = useRef(null)
  return (
    <div ref={stripRef} className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1" role="radiogroup" aria-label="Day">
      {days.map(d => {
        const dt = new Date(`${d}T00:00:00`)
        const on = d === value
        const weekend = dt.getDay() === 0 || dt.getDay() === 6
        return (
          <button
            key={d}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={shortDate(d)}
            ref={el => { if (el && d === scrollTo && !stripRef.current?.dataset.scrolled) { el.scrollIntoView?.({ inline: 'center', block: 'nearest' }); if (stripRef.current) stripRef.current.dataset.scrolled = '1' } }}
            onClick={() => onChange(d)}
            className={`flex w-12 flex-shrink-0 flex-col items-center rounded-lg border py-1 text-[10px] ${
              on ? 'border-accent bg-accent text-on-fill' : `border-slate-line ${weekend ? 'bg-accent-tint' : 'bg-canvas-raised'} text-ink-muted`
            }`}
          >
            {WEEKDAY[dt.getDay()]}
            <span className={`text-sm font-semibold ${on ? 'text-on-fill' : 'text-ink'}`}>{dt.getDate()}</span>
          </button>
        )
      })}
    </div>
  )
}
