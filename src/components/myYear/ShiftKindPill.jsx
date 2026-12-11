import { SHIFT_BAND } from '../../lib/shiftBands'
import { SHIFT_KIND_LABELS } from '../../lib/myYear'

// "Day", "Midday", "Late" or "Night" as a filled pill in the shift's
// roster colour: light, mid and dark teal through the day, plum at night.
export default function ShiftKindPill({ start, kind, className = '' }) {
  const band = SHIFT_BAND[start]
  if (!kind) return null
  return (
    <span className={`inline-flex h-[20px] min-w-[52px] items-center justify-center rounded-full px-2 text-[11px] font-bold leading-none ${band ? `${band.fill} ${band.text}` : 'bg-accent-light text-accent-dark'} ${className}`}>
      {SHIFT_KIND_LABELS[kind]}
    </span>
  )
}
