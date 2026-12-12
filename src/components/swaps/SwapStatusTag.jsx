import { Clock, Hourglass, MessageCircleCheck, MessageCircleMore, MessageCircleX } from 'lucide-react'
import Tag from '../Tag'

const ICONS = { Clock, Hourglass, MessageCircleCheck, MessageCircleMore, MessageCircleX }

// A swap's status as the app's status pill, with its icon. `status` is
// { label, tone, icon } from requestStatus() / targetStatus().
// `compact` (list rows): on a phone the pill keeps its colour and icon and
// drops the words, so a row never wraps; the words stay for screen readers
// and as the pill's hint.
export default function SwapStatusTag({ status, compact = false }) {
  const Icon = status.icon ? ICONS[status.icon] : null
  const tag = (
    <Tag variant="status" tone={status.tone} className="gap-1">
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" data-icon={status.icon} />}
      {compact && Icon ? <span className="sr-only md:not-sr-only">{status.label}</span> : status.label}
    </Tag>
  )
  return compact ? <span title={status.label} className="inline-flex flex-shrink-0">{tag}</span> : tag
}
