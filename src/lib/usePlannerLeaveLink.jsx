import { useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from './supabase'
import { LEAVE_DETAIL_SELECT } from './leaveRequests'
import LeaveDetailsWindow from '../components/LeaveDetailsWindow'

// Planner rows that open the leave request behind them — the people listed
// in a planner's right-hand panel (Selected day, Selected weekend, the
// month's On leave list). Admin only: only an admin may open someone
// else's request.
//   - approved: the Leave details window (LeaveDetailsWindow), opened in
//     place over the planner, its name stepper walking everyone in the
//     same list (`entries`), headed by `heading` (the day, month or
//     weekend) with an "n/n on leave" count (`countLabel`: the weekend
//     planner's says "requests", its list being weekend-off requests)
//   - pending: Requests with that request's drawer open, `from=<planner>`
//     so Requests offers "‹ Special planner" back. Stepped onto from an
//     approved one, a pending request shows its details with a "Review in
//     Requests" button.
//
// usePlannerLeaveLink() returns { canOpen, open, modal }: render `modal`
// once, inside the panel (inside a phone sheet, so a tap in the window
// counts as inside the sheet and doesn't close it).
export function usePlannerLeaveLink({ onChanged, entries = [], heading, countLabel = 'on leave' } = {}) {
  const { isAdmin } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const [rows, setRows] = useState([])
  const [currentId, setCurrentId] = useState(null)

  const canOpen = entry => Boolean(isAdmin && entry?.id)

  function review(entry) {
    const sub = searchParams.get('sub')
    navigate(`/leave?tab=requests&request=${encodeURIComponent(entry.id)}${sub ? `&from=${encodeURIComponent(sub)}` : ''}`)
  }

  async function open(entry) {
    if (!canOpen(entry)) return
    if (entry.status === 'pending') { review(entry); return }
    const ids = [...new Set([entry.id, ...entries.map(e => e?.id).filter(Boolean)])]
    const { data } = await supabase
      .from('leave_requests')
      .select(LEAVE_DETAIL_SELECT)
      .in('id', ids)
    const byId = new Map((data || []).map(r => [r.id, r]))
    if (!byId.has(entry.id)) return
    // The list's own order, so the stepper walks it as it reads.
    const ordered = entries.length ? [...new Set(entries.map(e => e?.id))].map(id => byId.get(id)).filter(Boolean) : [byId.get(entry.id)]
    setRows(ordered.length ? ordered : [byId.get(entry.id)])
    setCurrentId(entry.id)
  }

  const current = rows.find(r => r.id === currentId) || null
  const close = () => { setCurrentId(null); setRows([]) }
  const modal = current && (
    <LeaveDetailsWindow
      requests={rows}
      current={current}
      onSelect={r => setCurrentId(r.id)}
      heading={heading || 'Leave details'}
      countLabel={countLabel}
      onClose={close}
      canCancel={r => r.status === 'approved'}
      onCancelled={() => { close(); onChanged?.() }}
      onReview={review}
    />
  )

  return { canOpen, open, modal }
}
