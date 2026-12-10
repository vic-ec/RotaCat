import { Clock, Hourglass, MessageCircleCheck, MessageCircleMore, MessageCircleX } from 'lucide-react'
import Tag from '../Tag'

const ICONS = { Clock, Hourglass, MessageCircleCheck, MessageCircleMore, MessageCircleX }

// A swap's status as the app's status pill, with its icon. `status` is
// { label, tone, icon } from requestStatus() / targetStatus().
export default function SwapStatusTag({ status }) {
  const Icon = status.icon ? ICONS[status.icon] : null
  return (
    <Tag variant="status" tone={status.tone} className="gap-1">
      {Icon && <Icon className="h-3.5 w-3.5" aria-hidden="true" data-icon={status.icon} />}
      {status.label}
    </Tag>
  )
}
