import { useState } from 'react'
import { Copy, ClipboardPaste, Trash2, ChevronRight, Calendar, CalendarDays, CalendarRange } from 'lucide-react'
import { ActionSheet, ActionSheetButton } from '../ActionSheet'
import { formatWeekendRange } from '../../lib/weekendPlanner'

const Option = ({ title, detail }) => (
  <span className="min-w-0 flex-1">{title}<span className="block text-xs font-normal text-ink-muted">{detail}</span></span>
)

// A weekend card's ⋮ menu on a phone: Copy (which swaps the sheet for what
// to copy, rather than stacking a second one), Paste and Clear. The same
// actions the desktop's Selected weekend card carries.
export default function WeekendCardMenu({
  saturday, monthLabel, hasClipboard, canCopy, canCopyMonth, onCopyWeekend, onCopyMonth, onChooseMonths, onPaste, onClear, onClose,
}) {
  const [copying, setCopying] = useState(false)
  if (copying) {
    return (
      <ActionSheet title="Copy" onBack={() => setCopying(false)} onClose={onClose}>
        <ActionSheetButton icon={<Calendar className="h-4 w-4" />} disabled={!canCopy} onClick={onCopyWeekend}>
          <Option title="This weekend" detail={formatWeekendRange(saturday)} />
        </ActionSheetButton>
        <ActionSheetButton icon={<CalendarDays className="h-4 w-4" />} disabled={!canCopyMonth} onClick={onCopyMonth}>
          <Option title="This month" detail={monthLabel} />
        </ActionSheetButton>
        <ActionSheetButton icon={<CalendarRange className="h-4 w-4" />} onClick={onChooseMonths}>
          <Option title="Choose months…" detail="Any run of months, from a grid" />
        </ActionSheetButton>
      </ActionSheet>
    )
  }
  return (
    <ActionSheet title={formatWeekendRange(saturday)} onClose={onClose}>
      <ActionSheetButton icon={<Copy className="h-4 w-4" />} onClick={() => setCopying(true)} trailing={<ChevronRight className="h-4 w-4 flex-shrink-0 text-ink-muted" />}>Copy</ActionSheetButton>
      <ActionSheetButton icon={<ClipboardPaste className="h-4 w-4" />} disabled={!hasClipboard} onClick={onPaste}>Paste</ActionSheetButton>
      <ActionSheetButton danger icon={<Trash2 className="h-4 w-4" />} disabled={!canCopy} onClick={onClear}>Clear weekend</ActionSheetButton>
    </ActionSheet>
  )
}
