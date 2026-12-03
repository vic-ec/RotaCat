import { ChevronLeft } from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'

// "‹ Back to Tayla's request": the way back from a planner to the Requests
// drawer it was opened from. The drawer's "View …’s request in the … planner" (and
// a request row's calendar icon) add `fromRequest=<id>` and
// `fromRequestName=<first name>` to the planner's address; this link reads
// them and opens Requests with that request's drawer open again
// (`request=<id>`). Nothing renders without them, so the same component
// sits safely at the top of the planner page, in a phone day sheet and in
// a phone bottom sheet: it only appears on a visit that came from a
// request. Picking a top-level Leave tab clears the params
// (LeavePlannerPage's setTab), so the link never outlives that visit.
export default function BackToRequestLink({ className = '' }) {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const requestId = searchParams.get('fromRequest')
  if (!requestId) return null
  const name = searchParams.get('fromRequestName')
  return (
    <button
      type="button"
      onClick={() => navigate(`/leave?tab=requests&request=${encodeURIComponent(requestId)}`)}
      className={`inline-flex items-center gap-1.5 text-sm font-medium text-ink-light hover:text-ink ${className}`}
    >
      <ChevronLeft className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
      {name ? `Back to ${name}’s request` : 'Back to request'}
    </button>
  )
}
